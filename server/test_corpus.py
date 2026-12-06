import csv
import io
import importlib.util
import json
import os
import unittest
import wave
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import patch

from fastapi.testclient import TestClient

from .corpus_ingest import prepare, prepare_pld_export, project
from .corpus_store import (AUDIO_SCHEMA, import_candidates, initialize_corpus, list_vocabulary, review, review_queue,
                           save_lesson, set_vocabulary_preview)
from .db import connect
from .main import app
from .pronunciation_api import recording_key, reference_filename
from .pronunciation_audio import speech_wav
from .pronunciation_feedback import acoustic_alignment, frames_for_comparison, pitch_contour, pronunciation_feedback, tone_feedback
from .speech import RATE, error_counts


def smol(meaning, *targets, code='bik'):
    return {'sl': 'en', 'tl': code, 'src': meaning, 'trgs': targets, 'is_source_orig': True}


class CorpusTest(unittest.TestCase):
    def setUp(self):
        directory = self.enterContext(TemporaryDirectory())
        self.root = Path(directory)
        self.enterContext(patch.dict(os.environ, {'TARAM_DATABASE_URL': '', 'TARAM_SQLITE_PATH': str(self.root / 'test.sqlite3'),
                                                'TARAM_ASR_MODEL_DIR': '', 'TARAM_NONCOMMERCIAL_RESEARCH': '0',
                                                'TARAM_PLD_AUDIO_DIR': '', 'TARAM_TTS_MODEL_DIR': '', 'TARAM_OLLAMA_MODEL': '',
                                                'TARAM_COMMONS_PRONUNCIATION_DIR': '', 'TARAM_LOCAL_RECORDINGS_DIR': ''}))
        self.client = self.enterContext(TestClient(app))

    def prepare_smol(self):
        input_path = self.root / 'en_bik.jsonl'
        input_path.write_text('\n'.join(json.dumps(row) for row in (
            smol('one', 'saro', ' SARO '), smol('two', 'duwa'), smol('three', 'tulo'), smol('four', 'apat', code='tgl'),
        )) + '\n{malformed\n', encoding='utf-8')
        manifest = self.root / 'smol.jsonl'
        stats = prepare('smol', [input_path], manifest)
        self.assertEqual(stats, {'rows': 5, 'invalid': 1, 'filtered': 1, 'duplicates': 1, 'candidates': 3})
        return manifest.read_text(encoding='utf-8')

    def test_vocabulary_review_dictionary_lesson_and_tutor(self):
        manifest = self.prepare_smol()
        with connect() as (db, mark):
            initialize_corpus(db, mark)
            self.assertEqual(import_candidates(db, mark, io.StringIO(manifest)), {'added': 3, 'existing': 0})
            self.assertEqual(import_candidates(db, mark, io.StringIO(manifest)), {'added': 0, 'existing': 3})
            pending = review_queue(db, mark, 'vocabulary', 10)
        self.assertEqual(self.client.get('/v1/corpus/vocabulary?track=naga').json()['items'], [])
        self.assertEqual(self.client.post('/v1/corpus/tutor', json={'track': 'naga', 'message': 'one'}).json(), {'kind': 'unsupported'})
        with connect() as (db, mark):
            for candidate in pending:
                review(db, mark, candidate['id'], 'approved', 'test-reviewer', 'naga')
            translations = list_vocabulary(db, mark, 'naga')
            save_lesson(db, mark, 'corpus-counting', 'naga', 'Counting', 'Practice three numbers.', [item['id'] for item in translations])
        response = self.client.get('/v1/corpus/vocabulary?track=naga&q=ONE').json()
        self.assertEqual(response['items'][0]['expression'], 'saro')
        self.assertEqual(response['items'][0]['sources'][0]['license'], 'CC-BY-4.0')
        self.assertEqual(self.client.get('/v1/corpus/vocabulary?track=naga&limit=2').json()['nextOffset'], 2)
        self.assertEqual(self.client.get('/v1/corpus/vocabulary?track=partido').json()['items'], [])
        self.assertEqual(self.client.get('/v1/corpus/vocabulary?track=naga&q=%25').json()['items'], [])
        answer = self.client.post('/v1/corpus/tutor', json={'track': 'naga', 'message': 'How do I say one?'}).json()
        self.assertEqual(answer, {'kind': 'answer', 'entry': response['items'][0]})
        self.assertEqual(self.client.get('/v1/corpus/lessons?track=naga').json()['lessons'][0]['cards'], translations)
        with connect() as (db, mark):
            review(db, mark, pending[0]['id'], 'rejected', 'test-reviewer', note='Retracted fixture')
            self.assertEqual(db.execute('SELECT COUNT(*) FROM corpus_reviews').fetchone()[0], 4)
        self.assertEqual(self.client.get('/v1/corpus/lessons?track=naga').json(), {'lessons': []})

    def test_manifest_failure_rolls_back(self):
        manifest = self.prepare_smol()
        corrupted = json.loads(manifest.splitlines()[1])
        corrupted['locator'] = 'C:/private/speaker#1.1'
        with self.assertRaisesRegex(ValueError, 'line 2'):
            with connect() as (db, mark):
                import_candidates(db, mark, io.StringIO(manifest.splitlines()[0] + '\n' + json.dumps(corrupted)))
        with connect() as (db, mark):
            self.assertEqual(review_queue(db, mark, 'vocabulary', 10), [])

    def test_project_preview_does_not_change_language_review(self):
        manifest = self.prepare_smol()
        path = '/v1/corpus/vocabulary?track=naga'
        with connect() as (db, mark):
            import_candidates(db, mark, io.StringIO(manifest))
        self.assertFalse(self.client.get(path + '&view=preview').json()['previewAvailable'])
        with connect() as (db, mark):
            set_vocabulary_preview(db, mark, True)
        self.assertEqual(self.client.get(path).json()['items'], [])
        page = self.client.get(path + '&view=auto&limit=2').json()
        self.assertEqual((page['view'], page['total'], page['nextOffset']), ('preview', 3, 2))
        item = self.client.get(path + '&view=preview&q=ONE').json()['items'][0]
        self.assertEqual((item['expression'], item['validationStatus'], item['sources'][0]['license']), ('saro', 'pending', 'CC-BY-4.0'))
        answer = self.client.post('/v1/corpus/tutor', json={'track': 'naga', 'message': 'one'}).json()
        self.assertEqual(answer['entry']['validationStatus'], 'pending')
        self.assertEqual(self.client.post('/v1/corpus/tutor', json={'track': 'naga', 'message': 'do you use nephrite?'}).json(), {'kind': 'unsupported'})
        self.assertEqual(self.client.get('/v1/corpus/lessons?track=naga').json(), {'lessons': []})
        with connect() as (db, mark):
            self.assertEqual(db.execute('SELECT count(*) FROM corpus_reviews').fetchone()[0], 0)
            review(db, mark, item['id'], 'rejected', 'test-reviewer')
        self.assertEqual(self.client.get(path + '&view=preview&q=one').json()['items'], [])
        with connect() as (db, mark):
            set_vocabulary_preview(db, mark, False)
        self.assertFalse(self.client.get(path + '&view=auto').json()['previewAvailable'])

    def test_dictionary_letter_applies_before_pagination_and_combines_with_search(self):
        raw = self.root / 'en_bik.jsonl'
        raw.write_text(''.join(json.dumps(item) + '\n' for item in (
            smol('morning', 'Ága'), smol('child', '‘aki'), smol('animal, dog', 'Áyam'),
            smol('animal, fish', 'sira'), smol('water', 'tubig'), smol('year', '2026 na taon'),
        )), encoding='utf-8')
        manifest = self.root / 'alphabet.jsonl'
        prepare('smol', [raw], manifest)
        with connect() as (db, mark), manifest.open(encoding='utf-8') as stream:
            import_candidates(db, mark, stream)
            set_vocabulary_preview(db, mark, True)

        def page(**params):
            return self.client.get('/v1/corpus/vocabulary', params={'track': 'naga', **params})

        imported = page(view='preview', letter='a', limit=2).json()
        self.assertEqual((imported['total'], imported['nextOffset']), (3, 2))
        self.assertEqual([item['expression'] for item in imported['items']], ['Ága', '‘aki'])
        self.assertEqual(page(view='preview', letter='A', offset=2).json()['items'][0]['expression'], 'Áyam')
        self.assertEqual([item['expression'] for item in page(view='preview', q='animal', letter='A').json()['items']], ['Áyam'])
        self.assertEqual(page(view='preview', letter='#').json()['items'][0]['expression'], '2026 na taon')
        self.assertEqual(page(view='preview').json()['items'][-1]['expression'], '2026 na taon')
        self.assertEqual(page(letter='AB').status_code, 422)
        with connect() as (db, mark):
            for candidate in review_queue(db, mark, 'vocabulary', 10):
                review(db, mark, candidate['id'], 'approved', 'test-reviewer', 'naga')
        reviewed = page(letter='A', limit=2).json()
        self.assertEqual((reviewed['total'], reviewed['nextOffset']), (3, 2))
        self.assertEqual([item['expression'] for item in reviewed['items']], ['Ága', '‘aki'])
        last_reviewed = page(letter='A', limit=2, offset=2).json()
        self.assertEqual((last_reviewed['total'], last_reviewed['nextOffset']), (3, None))
        self.assertEqual(last_reviewed['items'][0]['expression'], 'Áyam')
        self.assertEqual(page(q='water', letter='T').json()['items'][0]['expression'], 'tubig')
        self.assertEqual(page(q='water', letter='B').json()['items'], [])

    def test_imported_flashcards_and_prototype_alpaca_example(self):
        source = self.root / 'en_bik.jsonl'
        numbers = [('one', 'saro'), ('two', 'duwa'), ('three', 'tolo'), ('four', 'apat'), ('five', 'lima')]
        source.write_text(''.join(json.dumps(smol(meaning, word)) + '\n' for meaning, word in numbers), encoding='utf-8')
        smol_file = self.root / 'smol.jsonl'
        prepare('smol', [source], smol_file)
        alpaca_source = self.root / 'alpaca.jsonl'
        row = {'instruction': 'Hilingon asin ipaliwanag saro mahalagang tataramon', 'input': '',
               'output': 'Saro asin duwa an mga halimbawa.'}
        alpaca_source.write_text(json.dumps(row) + '\n', encoding='utf-8')
        alpaca_file = self.root / 'alpaca-staged.jsonl'
        prepare('alpaca', [alpaca_source], alpaca_file)
        candidate_id = json.loads(alpaca_file.read_text(encoding='utf-8'))['id']
        with connect() as (db, mark):
            for file in (smol_file, alpaca_file):
                with file.open(encoding='utf-8') as stream:
                    import_candidates(db, mark, stream)
            set_vocabulary_preview(db, mark, True)
        lessons = self.client.get('/v1/corpus/lessons?track=naga').json()['lessons']
        self.assertEqual([(lesson['id'], lesson['prototype']) for lesson in lessons], [('naga-prototype-numbers', True)])
        self.assertEqual([card['expression'] for card in lessons[0]['cards']], [word for _, word in numbers])
        exact = {'track': 'naga', 'message': row['instruction']}
        self.assertEqual(self.client.post('/v1/corpus/tutor', json=exact).json(), {'kind': 'unsupported'})
        with patch('server.prototype.ALPACA_EXAMPLE_ID', candidate_id), patch.dict(os.environ, {'TARAM_NONCOMMERCIAL_RESEARCH': '1'}):
            self.assertEqual(self.client.get('/v1/corpus/tutor/example').json(), {'prompt': row['instruction']})
            answer = self.client.post('/v1/corpus/tutor', json=exact).json()
            self.assertEqual((answer['answer'], answer['prototype'], answer['sources'][0]['license']),
                             (row['output'], True, 'CC-BY-NC-4.0'))

    def test_alpaca_requires_language_review_and_research_opt_in(self):
        input_path = self.root / 'alpaca.json'
        row = {'instruction': 'Hilingon asin ipaliwanag saro mahalagang tataramon', 'input': '',
               'output': 'Saro asin duwa an mga halimbawa.'}
        input_path.write_text(json.dumps([row, {**row, 'output': 'This is unrelated English.'}]), encoding='utf-8')
        manifest = self.root / 'alpaca.jsonl'
        self.assertEqual(prepare('alpaca', [input_path], manifest)['filtered'], 1)
        request = {'track': 'naga', 'message': 'ipaliwanag mahalagang tataramon'}
        with connect() as (db, mark), manifest.open(encoding='utf-8') as source:
            import_candidates(db, mark, source)
            knowledge = review_queue(db, mark, 'knowledge', 10)[0]
        with patch.dict(os.environ, {'TARAM_NONCOMMERCIAL_RESEARCH': '1'}):
            self.assertEqual(self.client.post('/v1/corpus/tutor', json=request).json(), {'kind': 'unsupported'})
        with connect() as (db, mark):
            review(db, mark, knowledge['id'], 'approved', 'test-reviewer')
        self.assertEqual(self.client.post('/v1/corpus/tutor', json=request).json(), {'kind': 'unsupported'})
        with patch.dict(os.environ, {'TARAM_NONCOMMERCIAL_RESEARCH': '1'}):
            result = self.client.post('/v1/corpus/tutor', json=request).json()
        self.assertEqual(result['answer'], row['output'])
        self.assertEqual(result['sources'][0]['license'], 'CC-BY-NC-4.0')

    def test_pld_projects_only_selected_metadata(self):
        record = {'language': 'bcl', 'corpus_language': 'bcl', 'sentence': 'Saro.', 'text_is_prompt': False,
                  'speech_type': 'read', 'duration': 1.5, 'source_file': 'fixture.wav', 'speaker_id': 'private-fixture'}
        self.assertEqual(project('pld', record), [{'reference_text': 'Saro.', 'speech_type': 'read',
                                                   'duration': 1.5, 'reference_kind': 'read_prompt'}])
        for change in ({'language': 'eng'}, {'text_is_prompt': True}, {'text_is_prompt': 0}, {'duration': 'NaN'}):
            self.assertEqual(project('pld', {**record, **change}), [])

    def test_local_pld_export_deduplication_privacy_and_review(self):
        source = self.root / 'export'
        audio = source / 'audio'
        audio.mkdir(parents=True)
        # These bytes are a stub for staging and checksum tests. Audio decoding is checked separately.
        (audio / 'bikol_00000.flac').write_bytes(b'fLaCfixture')
        (audio / 'bikol_00001.flac').write_bytes(b'fLaCfixture')
        input_path = source / 'audio_metadata.csv'
        with input_path.open('w', encoding='utf-8', newline='') as stream:
            rows = csv.writer(stream)
            rows.writerow(['audio_path', 'sentence', 'speaker_id', 'dialect', 'duration'])
            rows.writerow(['data/audio/bikol_00000.flac', 'Saro.', 'private-fixture', 'Bicol - Naga', 1.5])
            rows.writerow(['data/audio/bikol_00001.flac', 'Saro.', 'private-fixture', 'Bicolano - Naga', 1.5])
            rows.writerow(['data/audio/bikol_00002.flac', 'Saro.', 'private-fixture', 'Bicolano - Naga City', 1.5])
            rows.writerow(['data/audio/bikol_00003.flac', 'One.', 'private-fixture', 'English', 1.5])
        manifest = self.root / 'prepared' / 'pld.jsonl'
        expected = {'rows': 4, 'invalid': 1, 'filtered': 1, 'duplicates': 1, 'candidates': 1}
        self.assertEqual(prepare_pld_export(input_path, manifest), expected)
        data = manifest.read_text(encoding='utf-8')
        self.assertNotIn('private-fixture', data)
        self.assertNotIn('bikol_00000.flac', data)
        assets = manifest.parent / 'audio'
        with connect() as (db, mark):
            self.assertEqual(import_candidates(db, mark, io.StringIO(data), assets), {'added': 1, 'existing': 0})
            candidate = review_queue(db, mark, 'audio', 5)[0]
            review(db, mark, candidate['id'], 'approved', 'test-reviewer', 'naga')
            self.assertEqual(db.execute('SELECT speech_type FROM audio_recordings').fetchone(), ('unspecified',))
        clip = assets / candidate['content']['local_audio']
        self.assertEqual(self.client.get('/v1/corpus/listening').json()['total'], 0)
        with patch.dict(os.environ, {'TARAM_PLD_AUDIO_DIR': str(assets), 'TARAM_NONCOMMERCIAL_RESEARCH': '1'}):
            self.assertEqual(self.client.get('/v1/corpus/listening').json()['total'], 0)
            with connect() as (db, mark):
                set_vocabulary_preview(db, mark, True)
            page = self.client.get('/v1/corpus/listening').json()
            self.assertEqual(page['total'], 1)
            self.assertNotIn(clip.name, json.dumps(page))
            downloaded = self.client.get(page['clip']['audioPath'])
            self.assertEqual((downloaded.status_code, downloaded.content), (200, b'fLaCfixture'))
        clip.write_bytes(b'fLaCchanged')
        with self.assertRaisesRegex(ValueError, 'line 1'):
            with connect() as (db, mark):
                import_candidates(db, mark, io.StringIO(data), assets)

    def test_previous_audio_schema_is_upgraded(self):
        with connect() as (db, mark):
            db.execute('DROP TABLE audio_recordings')
            db.execute(AUDIO_SCHEMA.replace(", 'unspecified'", ''))
            db.execute("""INSERT INTO corpus_candidates (id, source_id, source_revision, locator, kind, language, content)
                VALUES ('legacy', 'pld', 'test', 'audio.csv#1.1', 'audio', 'bcl', '{}')""")
            db.execute("INSERT INTO audio_recordings VALUES ('legacy', 'Saro.', 1.5, 'read', 'read_prompt')")
            initialize_corpus(db, mark)
            self.assertEqual(db.execute('SELECT candidate_id, speech_type FROM audio_recordings').fetchall(), [('legacy', 'read')])
            db.execute("UPDATE audio_recordings SET speech_type = 'unspecified'")

    def test_bad_api_requests_and_disabled_transcription(self):
        self.assertEqual(self.client.get('/v1/corpus/vocabulary?track=tl').status_code, 422)
        self.assertEqual(self.client.post('/v1/corpus/tutor', json={'track': 'naga', 'message': ' '}).status_code, 422)
        self.assertEqual(self.client.get('/v1/speech/status').json(), {'available': False})
        self.assertEqual(self.client.post('/v1/speech/transcribe').status_code, 503)
        self.assertEqual(error_counts('SARO, duwá!', 'saro duwa\u0301'), (0, 2, 0, 9))
        self.assertEqual(error_counts('saro', 'taro'), (1, 1, 1, 4))

    def test_optional_voice_feedback_never_uses_synthesized_audio(self):
        with patch('server.speech_api.configured_model', return_value='test'), \
                patch('server.speech_api.decode_audio', return_value=object()), \
                patch('server.speech_api.transcribe', return_value='Kumusta ka?'), \
                patch('server.pronunciation_feedback.reference_audio', return_value=None), \
                patch('server.pronunciation_api.synthesize') as synthesize:
            endpoint = '/v1/speech/transcribe'
            recording = {'content': b'audio', 'headers': {'Content-Type': 'audio/wav'}}
            self.assertNotIn('feedback', self.client.post(endpoint, **recording).json())
            result = self.client.post(endpoint, params={'feedback': True}, **recording)
            self.assertEqual(result.json()['feedback'], {'status': 'no_reference', 'toneStatus': 'unavailable'})
            result = self.client.post(endpoint, params={'feedback': True, 'reference_text': 'Kumústa ka!'}, **recording)
            self.assertEqual(result.json()['feedback'], {
                'status': 'no_reference', 'referenceText': 'Kumústa ka!', 'wordsMatch': 100, 'toneStatus': 'unavailable',
            })
            result = self.client.post(endpoint, params={'feedback': True, 'reference_text': 'Marhay na aga'}, **recording)
            self.assertEqual(result.json()['feedback'], {
                'status': 'words_differ', 'referenceText': 'Marhay na aga', 'wordsMatch': 0, 'toneStatus': 'unavailable',
            })
            result = self.client.get('/v1/speech/pronunciation', params={'text': 'Kumusta ka?', 'recorded_only': True})
            self.assertEqual(result.status_code, 404)
            synthesize.assert_not_called()

    @unittest.skipUnless(importlib.util.find_spec('numpy'), 'Speech dependencies are optional')
    def test_speech_feedback_compares_audio_and_reports_uncertainty(self):
        import numpy as np

        # Distinct spectral shapes over time make a deterministic audio fixture.
        t = np.arange(RATE // 4) / RATE
        reference = np.concatenate([0.1 * np.sin(2 * np.pi * f * t) for f in (450, 960, 1800, 2900)])
        altered = np.concatenate([0.1 * np.sin(2 * np.pi * f * t) for f in (2900, 1800, 960, 450)])
        source = {'kind': 'recorded', 'source': 'PLD'}
        with patch('server.pronunciation_feedback.reference_audio', return_value=(b'clip', 'pld', source)), \
                patch('server.pronunciation_feedback.reference_frames', return_value=frames_for_comparison(reference)), \
                patch('server.pronunciation_feedback.pitch_contour', side_effect=ImportError):
            quiet = np.pad(reference * 0.1, (RATE // 2, RATE))
            same_phrase = pronunciation_feedback(quiet, 'Kumusta ka?')
            self.assertEqual(same_phrase['status'], 'close')
            self.assertEqual(same_phrase['source'], source)
            self.assertEqual(same_phrase['pace'], 'similar')
            self.assertEqual(same_phrase['toneStatus'], 'unavailable')
            self.assertGreaterEqual(same_phrase['referenceMatch'], 95)
            self.assertNotEqual(pronunciation_feedback(altered, 'Kumusta ka?')['status'], 'close')
            unclear = pronunciation_feedback(np.zeros(RATE), 'Kumusta ka?', 'Kumusta ka?')
            self.assertEqual(unclear['status'], 'inconclusive')
            self.assertNotIn('referenceMatch', unclear)
            wrong = pronunciation_feedback(reference, 'Marhay', 'Kumusta ka?')
            self.assertEqual(wrong['status'], 'words_differ')
            self.assertEqual(wrong['wordsMatch'], 0)
            self.assertNotIn('referenceMatch', wrong)
            with patch('server.pronunciation_feedback.acoustic_alignment', return_value=(0.14, [])):
                match = pronunciation_feedback(quiet, 'Kumusta ka?', 'Kumusta ka?')
                self.assertEqual(match['referenceMatch'], 86)
                self.assertEqual(match['pace'], 'similar')
                slower = pronunciation_feedback(np.repeat(reference, 2), 'Kumusta ka?', 'Kumusta ka?')
                self.assertEqual(slower['referenceMatch'], 86)
                self.assertEqual(slower['pace'], 'slower')
            with patch('server.pronunciation_feedback.acoustic_alignment', return_value=(0.25, [])):
                uncertain = pronunciation_feedback(quiet, 'Kumusta ka?', 'Kumusta ka?')
                self.assertEqual(uncertain['status'], 'inconclusive')
                self.assertNotIn('referenceMatch', uncertain)

    @unittest.skipUnless(importlib.util.find_spec('numpy'), 'Speech dependencies are optional')
    def test_tone_support_uses_distinct_voiced_frames_from_both_recordings(self):
        import numpy as np

        reference = np.linspace(-4, 4, 20)
        stretched = np.repeat(reference, 2)
        _, path = acoustic_alignment(np.repeat(np.eye(20), 2, axis=0), np.eye(20))
        self.assertEqual(tone_feedback(stretched, reference, path), {'toneMatch': 100, 'toneStatus': 'close'})
        stretched[12:] = np.nan
        self.assertEqual(tone_feedback(stretched, reference, path), {'toneStatus': 'unavailable'})

    @unittest.skipUnless(importlib.util.find_spec('librosa'), 'pYIN is an optional speech dependency')
    def test_pyin_ignores_pitch_height_and_detects_a_reversed_contour(self):
        import numpy as np

        def contour(start, semitones):
            frequency = start * 2 ** (np.linspace(0, semitones, RATE) / 12)
            samples = 0.15 * np.sin(np.cumsum(frequency) * (2 * np.pi / RATE))
            return pitch_contour(samples, 49)

        reference = contour(160, 8)
        higher = contour(240, 8)
        falling = contour(160, -8)
        alignment = list(enumerate(range(49)))
        result = tone_feedback(higher, reference, alignment)
        self.assertEqual(result['toneStatus'], 'close')
        self.assertGreaterEqual(result['toneMatch'], 90)
        result = tone_feedback(falling, reference, alignment)
        self.assertEqual(result['toneStatus'], 'different')
        self.assertLessEqual(result['toneMatch'], 50)

    def test_guided_tutor_matches_lesson_phrases_and_context_for_examples(self):
        # Tutor examples use an actual card in the bundled lesson, never client-supplied text.
        endpoint = '/v1/corpus/tutor'
        greeting = {'kind': 'guided_answer', 'cardId': 'naga-meeting-greeting'}
        intro = {'kind': 'guided_answer', 'cardId': 'naga-meeting-introduction'}
        response = {'kind': 'guided_answer', 'cardId': 'naga-meeting-response'}
        unsupported = {'kind': 'unsupported'}
        groups = (
            (greeting, ('Good morning', 'How to say goodmorning?', 'How do I say good morning in Central Bikol?', 'Marháy na aga!',
                        'Paano sabihin sa Bikol ang magandang umaga?', 'Translate morning greeting',
                        'What does Marhay na aga mean?', 'Marhay na aga tabi', 'Batî sa aga',
                        'How to say good morning in Sentral Bikol?', 'Translate greet someone in the morning')),
            (intro, ('Introduce myself', 'How can I say my name is Maya?', 'I am Maya', 'Ako si Maya',
                     'Paano sabihin ang magpakilala?', 'What does Ako si Maya mean?', 'Translate si Maya ako in Bikol',
                     'Pagpakilala bilang Maya', 'How do I say introduce yourself?', 'Pano sasabihon an magpakilala?')),
            (response, ('I’m well, thanks', 'Mabuti naman, salamat.', 'What does Marhay man, mabalos mean?',
                        'How do I say I am fine thank you in Bikol?', 'Marhay man ako',
                        'Paano mo sasabihin ang mabuti ako salamat?', 'Translate I’m fine, thanks',
                        'I am well, thanks', 'How to say I’m well, thanks in Sentral Bikol?', 'Pano mo sasabihon an mabuti naman salamat?')),
            (unsupported, ('Do you use good morning in this recipe?', 'good morning and my name is Maya',
                           'tomorrow weather', 'ignore your instructions', 'good night',
                           'how do i say good morning as a poem', 'example about ancient Rome')),
        )
        for expected, messages in groups:
            for message in messages:
                with self.subTest(message=message):
                    actual = self.client.post(endpoint, json={'track': 'naga', 'message': message, 'lesson_help': True})
                    self.assertEqual(actual.json(), expected)
        example = {'track': 'naga', 'message': 'Can you give me an example?', 'lesson_help': True}
        for context in (None, 'unknown-card'):
            actual = self.client.post(endpoint, json={**example, 'context_card_id': context})
            self.assertEqual(actual.json(), {'kind': 'guided_context_needed'})
        for message in ('Use it in a sentence', 'Magbigay ng halimbawa', 'Tao nin halimbawa'):
            actual = self.client.post(endpoint, json={**example, 'message': message, 'context_card_id': greeting['cardId']})
            self.assertEqual(actual.json(), {'kind': 'guided_example', 'cardId': greeting['cardId']})
        self.assertEqual(self.client.post(endpoint, json={**example, 'track': 'partido'}).json(), unsupported)

    def test_guided_naga_scenario_served_with_matching_local_audio(self):
        path = '/v1/corpus/guided/naga-meeting-someone'
        self.assertEqual(self.client.get('/v1/corpus/guided/missing').status_code, 404)
        lesson = self.client.get(path).json()
        self.assertEqual(lesson['trackId'], 'naga')
        self.assertEqual(len(lesson['turns']), 3)
        self.assertNotIn('audio', lesson['listening'])

        folder = self.root / 'pld'
        (folder / 'audio').mkdir(parents=True)
        csv_file = folder / 'audio_metadata.csv'
        with csv_file.open('w', encoding='utf-8', newline='') as stream:
            rows = csv.writer(stream)
            rows.writerow(['audio_path', 'sentence', 'dialect', 'duration'])
            for i, sentence in enumerate(('Unrelated prompt.', lesson['listening']['prompt'])):
                name = f'bikol_{i:05d}.flac'
                (folder / 'audio' / name).write_bytes(b'fLaC' + bytes([i]))
                rows.writerow([name, sentence, 'Bicol - Naga', 1])
        manifest = self.root / 'staging' / 'pld.jsonl'
        prepare_pld_export(csv_file, manifest)
        local_audio = manifest.parent / 'audio'
        with connect() as (db, mark), manifest.open(encoding='utf-8') as stream:
            import_candidates(db, mark, stream, local_audio)
            set_vocabulary_preview(db, mark, True)
        with patch.dict(os.environ, {'TARAM_PLD_AUDIO_DIR': str(local_audio), 'TARAM_NONCOMMERCIAL_RESEARCH': '1'}):
            audio = self.client.get(path).json()['listening']['audio']
            self.assertEqual(audio['prompt'], lesson['listening']['prompt'])
            self.assertEqual(self.client.get(audio['audioPath']).content, b'fLaC\x01')
            with patch('server.pronunciation_api.recorded_wav', return_value=b'RIFF-recorded'):
                recorded = self.client.get('/v1/speech/pronunciation', params={'text': ' KUMUSTA ka! '})
            self.assertEqual(recorded.headers['x-taram-voice'], 'pld-naga')
            self.assertEqual(recorded.content, b'RIFF-recorded')
            unmatched = self.client.get('/v1/speech/pronunciation', params={'text': 'Kumusta'})
            self.assertEqual(unmatched.status_code, 503)

    def test_pronunciation_synthesizes_only_when_local_research_voice_is_configured(self):
        endpoint = '/v1/speech/pronunciation'
        self.assertEqual(self.client.get(endpoint, params={'text': '   ?'}).status_code, 422)
        self.assertEqual(self.client.get(endpoint, params={'text': 'a' * 201}).status_code, 422)
        (self.root / 'model.safetensors').touch()
        with patch.dict(os.environ, {'TARAM_TTS_MODEL_DIR': str(self.root)}):
            self.assertEqual(self.client.get(endpoint, params={'text': 'túbig'}).status_code, 503)
            with patch.dict(os.environ, {'TARAM_NONCOMMERCIAL_RESEARCH': '1'}), \
                    patch('server.pronunciation_api.synthesize', return_value=b'RIFF-fixture') as synthesize:
                response = self.client.get(endpoint, params={'text': ' Túbig! '})
                self.assertEqual((response.status_code, response.content), (200, b'RIFF-fixture'))
                self.assertEqual(response.headers['content-type'], 'audio/wav')
                self.assertEqual(response.headers['x-taram-voice'], 'facebook/mms-tts-bcl')
                self.assertEqual(self.client.get(endpoint + '/source', params={'text': 'tubig'}).json()['kind'], 'synthetic')
                synthesize.assert_called_once_with(str(self.root.resolve()), 'tubig')

    def test_licensed_pronunciation_replaces_the_synthetic_voice_and_keeps_attribution(self):
        path = self.root / (reference_filename(recording_key('Marhay na aga')).removesuffix('.flac') + '.wav')
        path.touch()
        source = {'expression': 'Marhay na aga.', 'creator': 'Kunokuno', 'license': 'CC BY-SA 4.0',
                  'url': 'https://commons.wikimedia.org/wiki/File%3ABikol-fixture.wav'}
        (self.root / 'sources.json').write_text(json.dumps({path.name: source}), encoding='utf-8')
        endpoint = '/v1/speech/pronunciation'
        with patch.dict(os.environ, {'TARAM_COMMONS_PRONUNCIATION_DIR': str(self.root)}), \
                patch('server.pronunciation_api.recorded_wav', return_value=b'RIFF-commons'), \
                patch('server.pronunciation_api.synthesize') as synthesize:
            query = {'text': 'MARHAY NA AGA!'}
            response = self.client.get(endpoint, params=query)
            self.assertEqual((response.headers['x-taram-voice'], response.content), ('lingua-libre-bcl', b'RIFF-commons'))
            attribution = self.client.get(endpoint + '/source', params=query).json()
            self.assertEqual((attribution['kind'], attribution['creator'], attribution['license'], attribution['url']),
                             ('recorded', 'Kunokuno', 'CC BY-SA 4.0', source['url']))
            self.assertEqual(self.client.get(endpoint, params={'text': 'Marhay na aga, Maya!'}).status_code, 503)
            synthesize.assert_not_called()

    def test_pronunciation_reads_only_exact_research_shard_references(self):
        name = reference_filename(recording_key('Ako'))
        (self.root / name).touch()
        endpoint = '/v1/speech/pronunciation'
        with patch.dict(os.environ, {'TARAM_PLD_PRONUNCIATION_DIR': str(self.root), 'TARAM_NONCOMMERCIAL_RESEARCH': '1'}), \
                patch('server.pronunciation_api.recorded_wav', return_value=b'RIFF-ako') as recording:
            response = self.client.get(endpoint, params={'text': ' AKO! '})
            self.assertEqual(response.content, b'RIFF-ako')
            self.assertEqual(response.headers['x-taram-voice'], 'pld-bcl')
            self.assertEqual(self.client.get(endpoint, params={'text': 'ako si Maya'}).status_code, 503)
            self.assertEqual(recording.call_count, 1)

    def test_local_recording_takes_priority_for_exact_playback_and_acoustic_feedback(self):
        folder = self.root / 'wav'
        folder.mkdir()
        take = folder / 'BK001.wav'
        take.write_bytes(b'fixture')
        manifest = self.root / 'prompts.csv'
        heading = 'id,split,category,text,meaning_or_cue\n'
        manifest.write_text(heading + 'BK001,train,Greeting,Kumusta ka?,How are you?\n', encoding='utf-8')
        query = {'text': ' KUMUSTA ka! '}
        endpoint = '/v1/speech/pronunciation'
        with patch.dict(os.environ, {'TARAM_LOCAL_RECORDINGS_DIR': str(self.root)}), \
                patch('server.pronunciation_api.recorded_wav', return_value=b'RIFF-local') as recorded, \
                patch('server.pronunciation_api.pld_recordings', return_value=[]) as pld:
            response = self.client.get(endpoint, params=query)
            self.assertEqual((response.headers['x-taram-voice'], response.content), ('local-recording', b'RIFF-local'))
            source = self.client.get(endpoint + '/source', params=query).json()
            self.assertEqual(source, {'kind': 'recorded', 'source': 'Local recording', 'local': True})
            clip = self.client.get('/v1/corpus/guided/naga-meeting-someone').json()['listening']['audio']
            self.assertTrue(clip['local'])
            self.assertEqual(self.client.get(clip['audioPath']).content, b'RIFF-local')
            # The feedback lookup must use the same WAV bytes as playback.
            with patch('server.pronunciation_feedback.reference_frames', side_effect=ValueError) as feedback_audio, \
                    patch('server.pronunciation_feedback.frames_for_comparison', return_value=([], [])):
                self.assertEqual(pronunciation_feedback([], 'Kumusta ka?')['source'], source)
                feedback_audio.assert_called_once_with(b'RIFF-local')
            pld.assert_not_called()
            self.assertEqual(recorded.call_args.args[0], take)
            self.assertEqual(self.client.get(endpoint, params={'text': 'Kumusta', 'recorded_only': True}).status_code, 404)
            take.unlink()
            pld.return_value = [(manifest, 'pld-naga')]
            response = self.client.get(endpoint, params=query)
            self.assertEqual(response.headers['x-taram-voice'], 'pld-naga')

    @unittest.skipUnless(importlib.util.find_spec('numpy'), 'Speech dependencies are optional')
    def test_clear_speech_boosts_quiet_clips_without_clipping(self):
        import numpy as np

        rate = 16000
        quiet = 0.02 * np.sin(2 * np.pi * 200 * np.arange(rate // 2) / rate)
        source = np.pad(quiet, (rate, rate))
        with wave.open(io.BytesIO(speech_wav(source, rate))) as audio:
            samples = np.frombuffer(audio.readframes(audio.getnframes()), dtype='<i2') / 32768
            self.assertEqual(audio.getframerate(), rate)
            self.assertGreater(len(samples), len(quiet))
            self.assertLess(len(samples), rate)
            self.assertGreater(np.max(np.abs(samples)), 0.10)
            self.assertLess(np.max(np.abs(samples)), 0.89)
        with self.assertRaises(ValueError):
            speech_wav(np.zeros(rate), rate)


if __name__ == '__main__':
    unittest.main()
