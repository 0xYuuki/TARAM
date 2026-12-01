import hashlib
import json
import math
import re
import unicodedata
from datetime import UTC, datetime
from pathlib import Path
from uuid import uuid4

from .corpus_ingest import (CONTACT, LOCATOR, PLD_EXPORT_AUDIO, PLD_EXPORT_REVISION, REVISION, SOURCES, clean,
                            fingerprint, normalize, pld_metadata, project)
from .db import query


TRACKS = ('canaman', 'naga', 'partido')
ID = re.compile(r'[0-9a-f]{32}')
LESSON_ID = re.compile(r'corpus-[a-z0-9]+(?:-[a-z0-9]+)*')
SCHEMA = [statement.strip() for statement in Path(__file__).with_name('corpus_schema.sql').read_text(encoding='utf-8').split(';')
          if statement.strip()]
AUDIO_SCHEMA = next(statement for statement in SCHEMA if statement.startswith('CREATE TABLE IF NOT EXISTS audio_recordings'))
PUBLIC_TRANSLATION = '''EXISTS (
    SELECT 1 FROM translation_provenance p
    JOIN corpus_candidates c ON c.id = p.candidate_id
    JOIN corpus_sources s ON s.id = c.source_id
    WHERE p.translation_id = t.id AND c.status = 'approved' AND c.track = v.track AND s.visibility = 'public'
)'''
TRANSLATION_FIELDS = 't.id, v.expression, t.meaning, t.language, v.track'


def initialize_corpus(db, mark):
    if mark == '%s':
        db.execute('SELECT pg_advisory_xact_lock(860121)')
    for statement in SCHEMA:
        db.execute(statement)
    for source_id, source in SOURCES.items():
        query(db, mark, 'INSERT INTO corpus_sources VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT (id) DO NOTHING',
              (source_id, source['title'], source['url'], source['license'], source['license_url'], source['visibility']))
    migrate_audio_recordings(db, mark)


def migrate_audio_recordings(db, mark):
    if mark == '%s':
        check = db.execute("""SELECT pg_get_constraintdef(oid) FROM pg_constraint
            WHERE conrelid = 'audio_recordings'::regclass AND conname = 'audio_recordings_speech_type_check'""").fetchone()
        if check and 'unspecified' not in check[0]:
            db.execute('ALTER TABLE audio_recordings DROP CONSTRAINT audio_recordings_speech_type_check')
            db.execute("""ALTER TABLE audio_recordings ADD CONSTRAINT audio_recordings_speech_type_check
                CHECK (speech_type IN ('read', 'isolated', 'digits', 'unspecified'))""")
        return
    sql = db.execute("SELECT sql FROM sqlite_master WHERE name = 'audio_recordings'").fetchone()[0]
    if 'unspecified' not in sql:
        db.execute('ALTER TABLE audio_recordings RENAME TO audio_recordings_previous')
        db.execute(AUDIO_SCHEMA)
        db.execute('INSERT INTO audio_recordings SELECT * FROM audio_recordings_previous')
        db.execute('DROP TABLE audio_recordings_previous')


def validate_candidate(record):
    if not isinstance(record, dict):
        raise ValueError('Invalid candidate')
    source_id = record.get('source')
    source = SOURCES.get(source_id) if isinstance(source_id, str) else None
    if not source or record.get('language') != 'bcl' or record.get('kind') != source['kind']:
        raise ValueError('Unknown source, kind, or language')
    record_id, revision = record.get('id'), record.get('revision')
    if not isinstance(record_id, str) or not ID.fullmatch(record_id) or not isinstance(revision, str) or not REVISION.fullmatch(revision):
        raise ValueError('Invalid candidate ID or revision')
    locator = record.get('locator')
    if not isinstance(locator, str) or len(locator) > 180 or not LOCATOR.fullmatch(locator):
        raise ValueError('Invalid source row locator')
    content = record.get('content')
    if not isinstance(content, dict):
        raise ValueError('Missing record content')
    if source_id == 'smol':
        if (content.get('source_language') != 'en' or content.get('source_target') not in ('bik', 'bcl')
                or content.get('translation_language') != 'en' or not isinstance(content.get('source_original'), bool)):
            raise ValueError('Invalid bilingual source fields')
        content = {**{key: clean(content.get(key), 180) for key in ('expression', 'meaning')},
                   'translation_language': 'en', 'source_language': 'en', 'source_target': content['source_target'],
                   'source_original': content['source_original']}
    elif source_id == 'alpaca':
        screened = project(source_id, content)
        if not screened:
            raise ValueError('Knowledge record did not pass language screening')
        content = screened[0]
    elif revision == PLD_EXPORT_REVISION:
        asset = content.get('local_audio')
        duration = float(content.get('duration'))
        if (not isinstance(asset, str) or not PLD_EXPORT_AUDIO.fullmatch(asset)
                or not math.isfinite(duration) or not 0.3 <= duration <= 30
                or record_id != fingerprint(source_id, revision, asset)):
            raise ValueError('Invalid local audio export metadata')
        content = {'reference_text': clean(content.get('reference_text'), 750, digits=True), 'duration': duration,
                   'speech_type': 'unspecified', 'reference_kind': 'read_prompt', 'local_audio': asset}
    else:
        content = pld_metadata({'language': 'bcl', 'text_is_prompt': False, 'sentence': content.get('reference_text'),
                                'duration': content.get('duration'), 'speech_type': content.get('speech_type')})
        if not content:
            raise ValueError('Invalid audio metadata')
    if CONTACT.search(' '.join(value for value in content.values() if isinstance(value, str))):
        raise ValueError('Record contains a contact identifier or URL')
    if source_id == 'smol':
        identity = (content['expression'], content['meaning'])
    elif source_id == 'alpaca':
        identity = tuple(content.values())
    else:
        identity = None
    if identity and record_id != fingerprint(source_id, revision, *(normalize(value) for value in identity)):
        raise ValueError('Candidate ID does not match its source content')
    return record_id, source_id, revision, locator, source['kind'], 'bcl', json.dumps(content, ensure_ascii=False, sort_keys=True)


def import_candidates(db, mark, stream, audio_dir=None):
    added = existing = 0
    for line_number, line in enumerate(stream, start=1):
        try:
            parameters = validate_candidate(json.loads(line))
            asset = json.loads(parameters[-1]).get('local_audio') if parameters[4] == 'audio' else None
            if asset:
                verify_local_audio(audio_dir, asset)
        except (ValueError, TypeError, OverflowError) as error:
            raise ValueError(f'Invalid manifest record at line {line_number}') from error
        inserted = query(db, mark, '''INSERT INTO corpus_candidates (id, source_id, source_revision, locator, kind, language, content)
                          VALUES (?, ?, ?, ?, ?, ?, ?) ON CONFLICT (id) DO NOTHING''', parameters)
        if inserted.rowcount:
            added += 1
        else:
            previous = query(db, mark, '''SELECT source_id, source_revision, kind, language, content FROM corpus_candidates
                                         WHERE id = ?''', (parameters[0],)).fetchone()
            if previous != (parameters[1], parameters[2], *parameters[4:]):
                raise ValueError(f'Conflicting candidate ID at line {line_number}')
            existing += 1
    return {'added': added, 'existing': existing}


def verify_local_audio(audio_dir, asset):
    if audio_dir is None:
        raise ValueError('Local audio is required next to the PLD export manifest')
    try:
        root = audio_dir.resolve(strict=True)
        path = (root / asset).resolve(strict=True)
        if not path.is_relative_to(root) or not 4 < path.stat().st_size <= 6 * 1024 * 1024:
            raise ValueError('Invalid local audio path or size')
        data = path.read_bytes()
    except OSError as error:
        raise ValueError('Could not read the imported local audio clip') from error
    if not data.startswith(b'fLaC') or hashlib.sha256(data).hexdigest() != asset.removesuffix('.flac'):
        raise ValueError('Local audio does not match its manifest checksum')


def get_candidate(db, mark, candidate_id):
    row = query(db, mark, '''SELECT id, source_id, source_revision, locator, kind, language, content, status, track
                            FROM corpus_candidates WHERE id = ?''', (candidate_id,)).fetchone()
    if not row:
        return None
    keys = ('id', 'source', 'revision', 'locator', 'kind', 'language', 'content', 'status', 'track')
    return {**dict(zip(keys, row)), 'content': json.loads(row[6])}


def review_queue(db, mark, kind, limit, after=''):
    rows = query(db, mark, '''SELECT id FROM corpus_candidates WHERE kind = ? AND status = 'pending' AND id > ?
                             ORDER BY id LIMIT ?''', (kind, after, limit)).fetchall()
    return [get_candidate(db, mark, row[0]) for row in rows]


def review(db, mark, candidate_id, decision, reviewer, track='shared', note=''):
    if decision not in ('approved', 'rejected') or track not in (*TRACKS, 'shared'):
        raise ValueError('Invalid review decision or track')
    reviewer = clean(reviewer, 80)
    note = clean(note, 400, optional=True)
    candidate = get_candidate(db, mark, candidate_id)
    if not candidate:
        raise ValueError('Candidate not found')
    old_status = candidate['status']
    if old_status == decision and (decision == 'rejected' or candidate['track'] == track):
        return candidate
    updated = query(db, mark, '''UPDATE corpus_candidates SET status = ?, track = ? WHERE id = ? AND status = ?
                                 AND COALESCE(track, '') = ?''', (decision, track, candidate_id, old_status, candidate['track'] or ''))
    if not updated.rowcount:
        raise ValueError('Candidate changed during review. Reload it and retry.')

    if decision == 'approved':
        publish_projection(db, mark, candidate, track)
    query(db, mark, 'INSERT INTO corpus_reviews VALUES (?, ?, ?, ?, ?, ?)',
          (uuid4().hex, candidate_id, decision, reviewer, datetime.now(UTC).isoformat(), note))
    return get_candidate(db, mark, candidate_id)


def publish_projection(db, mark, candidate, track):
    content = candidate['content']
    candidate_id = candidate['id']
    if candidate['kind'] == 'vocabulary':
        expression = normalize(content['expression'])
        meaning = normalize(content['meaning'])
        vocabulary_id = fingerprint('bcl', track, expression)
        translation_id = fingerprint(vocabulary_id, content['translation_language'], meaning)
        query(db, mark, 'INSERT INTO vocabulary VALUES (?, ?, ?, ?, ?) ON CONFLICT (id) DO NOTHING',
              (vocabulary_id, 'bcl', track, content['expression'], expression))
        query(db, mark, 'INSERT INTO translations VALUES (?, ?, ?, ?, ?) ON CONFLICT (id) DO NOTHING',
              (translation_id, vocabulary_id, content['translation_language'], content['meaning'], meaning))
        query(db, mark, 'INSERT INTO translation_provenance VALUES (?, ?) ON CONFLICT DO NOTHING', (translation_id, candidate_id))
    elif candidate['kind'] == 'knowledge':
        question, context, answer = (content[key] for key in ('instruction', 'input', 'output'))
        query(db, mark, 'INSERT INTO tutor_knowledge VALUES (?, ?, ?, ?, ?) ON CONFLICT (candidate_id) DO NOTHING',
              (candidate_id, question, context, answer, normalize(' '.join((question, context)))))
    else:
        query(db, mark, 'INSERT INTO audio_recordings VALUES (?, ?, ?, ?, ?) ON CONFLICT (candidate_id) DO NOTHING',
              (candidate_id, content['reference_text'], content['duration'], content['speech_type'], content['reference_kind']))


def escaped_contains(text):
    return '%' + normalize(text).replace('!', '!!').replace('%', '!%').replace('_', '!_') + '%'


def dictionary_order(expression, meaning, identifier):
    folded = ''.join(char for char in unicodedata.normalize('NFKD', expression.lower())
                     if not unicodedata.category(char).startswith('M'))
    headword = re.sub(r'^[\W_]+|[\W_]+$', '', folded)
    letter = headword[0].upper() if headword and 'a' <= headword[0] <= 'z' else '#'
    return letter, headword, meaning.lower(), identifier


def dictionary_page(rows, key, letter, limit, offset):
    entries = [(key(row), row) for row in rows]
    entries = [entry for entry in entries if not letter or entry[0][0] == letter]
    entries.sort(key=lambda entry: (entry[0][0] == '#', entry[0]))
    return [row for _, row in entries[offset:offset + limit]], len(entries)


def translation_result(db, mark, row):
    translation_id, expression, meaning, language, track = row
    references = query(db, mark, '''SELECT DISTINCT s.title, s.url, s.license, s.license_url, c.source_revision
                  FROM translation_provenance p JOIN corpus_candidates c ON c.id = p.candidate_id
                  JOIN corpus_sources s ON s.id = c.source_id
                  WHERE p.translation_id = ? AND c.status = 'approved' AND c.track = ? AND s.visibility = 'public'
                  ORDER BY s.title, c.source_revision''', (translation_id, track)).fetchall()
    return {'id': translation_id, 'expression': expression, 'meaning': meaning, 'meaningLanguage': language,
            'track': track, 'sources': [source_result(reference) for reference in references]}


def source_result(row):
    return dict(zip(('title', 'url', 'license', 'licenseUrl', 'revision'), row))


def list_vocabulary(db, mark, track, term='', limit=50, offset=0, *, letter=''):
    return list_reviewed_vocabulary_page(db, mark, track, term, limit, offset, letter=letter)[0]


def list_reviewed_vocabulary_page(db, mark, track, term, limit, offset, *, letter=''):
    term = escaped_contains(term)
    rows = query(db, mark, f'''SELECT {TRANSLATION_FIELDS} FROM translations t JOIN vocabulary v ON v.id = t.vocabulary_id
        WHERE v.track IN ('shared', ?) AND {PUBLIC_TRANSLATION}
        AND (v.search_text LIKE ? ESCAPE '!' OR t.search_text LIKE ? ESCAPE '!')''', (track, term, term))
    page, total = dictionary_page(rows, lambda row: dictionary_order(row[1], row[2], row[0]), letter, limit, offset)
    return [translation_result(db, mark, row) for row in page], total


def set_vocabulary_preview(db, mark, enabled):
    if enabled:
        query(db, mark, '''INSERT INTO corpus_vocabulary_preview VALUES ('smol', ?, ?)
            ON CONFLICT (source_id) DO UPDATE SET source_revision = excluded.source_revision, enabled_at = excluded.enabled_at
            WHERE corpus_vocabulary_preview.source_revision <> excluded.source_revision''',
              (SOURCES['smol']['revision'], datetime.now(UTC).isoformat()))
    else:
        query(db, mark, "DELETE FROM corpus_vocabulary_preview WHERE source_id = 'smol'")


def vocabulary_preview_enabled(db, mark):
    return query(db, mark, "SELECT 1 FROM corpus_vocabulary_preview WHERE source_id = 'smol' AND source_revision = ?",
                 (SOURCES['smol']['revision'],)).fetchone() is not None


def prototype_vocabulary(db, mark, track=None):
    rows = query(db, mark, '''SELECT c.id, c.content, c.status, s.title, s.url, s.license, s.license_url, c.source_revision
        FROM corpus_candidates c JOIN corpus_sources s ON s.id = c.source_id
        JOIN corpus_vocabulary_preview p ON p.source_id = c.source_id AND p.source_revision = c.source_revision
        WHERE c.source_id = 'smol' AND c.kind = 'vocabulary' AND s.visibility = 'public'
        AND (c.status = 'pending' OR (? <> '' AND c.status = 'approved' AND c.track IN ('shared', ?)))''',
                 (track or '', track or '')).fetchall()
    for candidate_id, data, status, *reference in rows:
        item = json.loads(data)
        yield {'id': candidate_id, 'expression': item['expression'], 'meaning': item['meaning'],
               'meaningLanguage': item['translation_language'], 'validationStatus': status,
               'sources': [source_result(reference)]}


def list_vocabulary_preview(db, mark, term, limit, offset, *, letter=''):
    term = normalize(term)
    items = [item for item in prototype_vocabulary(db, mark)
             if term in normalize(item['expression']) or term in normalize(item['meaning'])]
    return dictionary_page(items, lambda item: dictionary_order(item['expression'], item['meaning'], item['id']), letter, limit, offset)


def save_lesson(db, mark, key, track, title, description, item_ids):
    if not LESSON_ID.fullmatch(key) or len(key) > 65 or track not in ('shared', *TRACKS):
        raise ValueError('Invalid lesson ID or track')
    if not 3 <= len(item_ids) <= 50 or len(set(item_ids)) != len(item_ids):
        raise ValueError('A lesson needs 3–50 unique reviewed translations')
    title, description = clean(title, 120), clean(description, 400)
    expressions = set()
    for item in item_ids:
        entry = query(db, mark, f'''SELECT v.search_text FROM translations t JOIN vocabulary v ON v.id = t.vocabulary_id
                      WHERE t.id = ? AND v.track IN ('shared', ?) AND {PUBLIC_TRANSLATION}''', (item, track)).fetchone()
        if not entry:
            raise ValueError('Every lesson entry must be approved and eligible for this track')
        if entry[0] in expressions:
            raise ValueError('A lesson cannot ask about the same expression twice')
        expressions.add(entry[0])
    query(db, mark, '''INSERT INTO corpus_lessons VALUES (?, ?, ?, ?) ON CONFLICT (id) DO UPDATE SET
                      track = excluded.track, title = excluded.title, description = excluded.description''',
          (key, track, title, description))
    query(db, mark, 'DELETE FROM corpus_lesson_items WHERE lesson_id = ?', (key,))
    for position, item in enumerate(item_ids):
        query(db, mark, 'INSERT INTO corpus_lesson_items VALUES (?, ?, ?)', (key, position, item))


def list_lessons(db, mark, track):
    lessons = []
    rows = query(db, mark, '''SELECT id, title, description FROM corpus_lessons WHERE track IN ('shared', ?)
                            ORDER BY id''', (track,)).fetchall()
    for lesson_id, title, description in rows:
        items = query(db, mark, f'''SELECT {TRANSLATION_FIELDS} FROM corpus_lesson_items i
              JOIN translations t ON t.id = i.translation_id JOIN vocabulary v ON v.id = t.vocabulary_id
              WHERE i.lesson_id = ? AND v.track IN ('shared', ?) AND {PUBLIC_TRANSLATION} ORDER BY i.position''',
                      (lesson_id, track)).fetchall()
        count = query(db, mark, 'SELECT COUNT(*) FROM corpus_lesson_items WHERE lesson_id = ?', (lesson_id,)).fetchone()[0]
        if count != len(items) or count < 3:
            continue
        cards = [translation_result(db, mark, item) for item in items]
        revision = fingerprint(title, description, cards)[:16]
        lessons.append({'id': f'{track}-{lesson_id}', 'title': title, 'description': description,
                        'track': track, 'version': f'reviewed-{revision}', 'cards': cards})
    return lessons
