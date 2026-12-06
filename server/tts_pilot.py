"""Prepare and compare the local Central Bikol text-to-speech pilot."""

import argparse
import csv
import hashlib
import html
import json
import random
import sqlite3
from contextlib import closing
from math import gcd
from pathlib import Path

from .corpus_ingest import CONTACT, PLD_EXPORT_REVISION
from .corpus_store import list_vocabulary_preview
from .listening_api import RECORDS, clip_file
from .pronunciation_api import load_voice, recording_key, reference_filename, synthesis_text, synthesize
from .prototype import list_prototype_lessons
from .speech import RATE, error_counts


ROOT = Path(__file__).resolve().parents[1]
SEED = 42
# The app uses unaccented spellings. These source spellings give reviewers stress cues.
STARTER_WORDS = dict(zip(
    ('tawo', 'aki', 'tugang', 'ina', 'ayam', 'ikos', 'harong', 'lyabe', 'tubig', 'maluto', 'sira', 'sabaw'),
    ('táwo', 'áki’', 'túgang', 'iná’', 'áyam', 'ikós', 'haróng', 'lyábe', 'túbig', 'malúto’', 'sirá’', 'sabáw'),
))


def read_database(path):
    return sqlite3.connect(path.resolve().as_uri() + '?mode=ro', uri=True)


def pld_clips(db, folder):
    for clip_id, data in db.execute(f'SELECT c.id, c.content {RECORDS} ORDER BY c.id', (PLD_EXPORT_REVISION,)):
        item = json.loads(data)
        if (path := clip_file(folder, item)) and item.get('reference_kind') == 'read_prompt':
            yield clip_id, path, item['reference_text']


def evaluation_items(db, data, clips):
    guided = json.loads((ROOT / 'src/data/naga-meeting.json').read_text(encoding='utf-8'))
    candidates = [(card[key], 'beginner phrase', '') for card in guided['cards'] for key in ('expression', 'example')]
    candidates += [(item, 'beginner phrase', '') for item in ('Marhay na aga', 'Marhay na banggi', 'Dios mabalos', 'Pasensya na po')]
    candidates += [(word, 'beginner word', stress) for word, stress in STARTER_WORDS.items()]
    for lesson in list_prototype_lessons(db, '?', 'naga'):
        candidates.extend((card['expression'], 'imported lesson', '') for card in lesson['cards'])
    # Add stress-marked dictionary words if the course alone cannot fill the list.
    for word, in db.execute("SELECT DISTINCT expression FROM vocabulary WHERE language='bcl' ORDER BY expression"):
        spoken = synthesis_text(word)
        if len(spoken.split()) == 1 and word.casefold() != spoken and not CONTACT.search(word):
            candidates.append((spoken, 'dictionary stress', word))
    for word in ('maurag', 'maugma', 'pasalamat', 'ngonyan', 'harani', 'duman', 'igwa', 'asi'):
        entries, _ = list_vocabulary_preview(db, '?', word, 20, 0)
        if any(synthesis_text(entry['expression']) == word for entry in entries):
            candidates.append((word, 'dictionary', ''))

    commons_path = data / 'commons-pronunciation/sources.json'
    commons = json.loads(commons_path.read_text(encoding='utf-8')) if commons_path.is_file() else {}
    recorded = {synthesis_text(reference) for _, _, reference in clips}
    recorded.update(synthesis_text(item['expression']) for name, item in commons.items()
                    if (commons_path.parent / name).is_file())
    items = []
    for text, group, stress in candidates:
        key = synthesis_text(text)
        isolated = data / 'pld/pronunciation' / reference_filename(recording_key(text))
        if not key or key in recorded or isolated.is_file():
            continue
        items.append({'id': f'{len(items) + 1:02}', 'text': text, 'group': group, 'stress': stress})
        recorded.add(key)
        if len(items) == 30:
            return items
    raise ValueError(f'Only found {len(items)} eligible review items. Add more app expressions without recordings.')


def load_screening_voice(folder):
    import torch
    from transformers import AutoModelForSpeechSeq2Seq, AutoProcessor

    torch.set_num_threads(4)
    device = 'cuda' if torch.cuda.is_available() else 'cpu'
    dtype = torch.float16 if device == 'cuda' else torch.float32
    processor = AutoProcessor.from_pretrained(folder, local_files_only=True, trust_remote_code=False)
    model = AutoModelForSpeechSeq2Seq.from_pretrained(
        folder, local_files_only=True, use_safetensors=True, trust_remote_code=False, torch_dtype=dtype
    ).to(device).eval()
    return processor, model, device, dtype


def read_quality_audio(path):
    import numpy as np
    import soundfile as sf
    from scipy.signal import resample_poly
    try:
        samples, rate = sf.read(path, dtype='float32')
    except (OSError, RuntimeError, ValueError):
        return None, 'could not decode'
    if samples.ndim != 1 or not rate * 0.4 <= len(samples) <= rate * 9 or not np.isfinite(samples).all():
        return None, 'invalid format or duration'
    if float(np.sqrt(np.mean(samples ** 2))) < 0.008 or float(np.mean(np.abs(samples) >= 0.995)) > 0.001:
        return None, 'too quiet or clipped'
    frame = max(1, rate // 50)
    rms = np.sqrt(np.mean(samples[:len(samples) // frame * frame].reshape(-1, frame) ** 2, axis=1))
    quiet, voiced = np.percentile(rms, (10, 90))
    if quiet > 0.012 and voiced < quiet * 2.5:
        return None, 'poor speech-to-background contrast'
    if rate != RATE:
        factor = gcd(rate, RATE)
        samples = resample_poly(samples, RATE // factor, rate // factor).astype('float32')
    return samples, ''


def screen_clip(path, reference, voice):
    import torch

    samples, reason = read_quality_audio(path)
    if samples is None:
        return None, reason
    processor, model, device, dtype = voice
    features = processor(samples, sampling_rate=RATE, return_tensors='pt', return_attention_mask=True)
    with torch.inference_mode():
        ids = model.generate(input_features=features.input_features.to(device, dtype=dtype),
                             attention_mask=features.attention_mask.to(device), max_new_tokens=72)
    heard = processor.batch_decode(ids, skip_special_tokens=True)[0]
    words, word_total, letters, letter_total = error_counts(reference, heard)
    if not word_total or not letter_total or words / word_total > 0.3 or letters / letter_total > 0.2:
        return None, 'weak transcript agreement'
    return samples, ''


def evaluation_manifest(data, output):
    with closing(read_database(data / 'corpus.sqlite3')) as db:
        clips = list(pld_clips(db, (data / 'downloads/audio').resolve()))
        items = evaluation_items(db, data, clips)
    output.mkdir(parents=True, exist_ok=True)
    (output / 'evaluation.json').write_text(json.dumps(items, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
    return clips, items


def prepare(data, output, asr):
    import soundfile as sf

    audiofolder = output / 'audiofolder'
    if audiofolder.exists():
        raise ValueError(f'{audiofolder} already exists. Use a fresh output folder for a new data split.')
    clips, items = evaluation_manifest(data, output)
    seen = {synthesis_text(item['text']) for item in items}
    waveforms = set()
    accepted = []
    audit = []
    voice = load_screening_voice(asr)
    for index, (clip_id, path, reference) in enumerate(clips, 1):
        text = synthesis_text(reference)
        digest = hashlib.sha256(path.read_bytes()).digest()
        if not text or text in seen or digest in waveforms or CONTACT.search(reference):
            audit.append((clip_id, 'excluded text or duplicate'))
            continue
        samples, reason = screen_clip(path, reference, voice)
        audit.append((clip_id, reason or 'passed provisional screening'))
        if samples is not None:
            accepted.append((clip_id, text, samples))
            seen.add(text)
            waveforms.add(digest)
        if index % 10 == 0:
            print(f'Screened {index}/{len(clips)} clips. Kept {len(accepted)} so far.', flush=True)
    with (output / 'screening.csv').open('w', newline='', encoding='utf-8') as file:
        writer = csv.writer(file)
        writer.writerow(('id', 'result'))
        writer.writerows(audit)
    if len(accepted) < 25:
        raise ValueError(f'Only {len(accepted)} clips passed. Review the excluded pairs before training.')
    random.Random(SEED).shuffle(accepted)
    holdout = max(5, len(accepted) // 6)
    for split, examples in (('train', accepted[holdout:]), ('validation', accepted[:holdout])):
        folder = audiofolder / split
        folder.mkdir(parents=True)
        with (folder / 'metadata.jsonl').open('w', encoding='utf-8') as manifest:
            for clip_id, text, samples in examples:
                name = f'{clip_id}.wav'
                sf.write(folder / name, samples, RATE, subtype='PCM_16')
                manifest.write(json.dumps({'file_name': name, 'text': text}, ensure_ascii=False) + '\n')
        seconds = sum(len(samples) / RATE for _, _, samples in examples)
        print(f'{split}: {len(examples)} clips, {seconds:.1f} seconds of speech')


def render_review(items_file, baseline, output, candidate=None):
    import torch

    items = json.loads(items_file.read_text(encoding='utf-8'))
    clips = output / 'audio'
    clips.mkdir(parents=True, exist_ok=True)
    randomizer = random.Random(SEED)
    entries = []
    pairs = []
    jobs = {'baseline': [], 'candidate': []}
    for item in items:
        labels = ['baseline', 'candidate'] if candidate else ['baseline']
        randomizer.shuffle(labels)
        media = []
        pairs.append([item['id'], *labels])
        for letter, model in zip('AB', labels):
            name = f"{item['id']}-{letter}.wav"
            jobs[model].append((item, name))
            media.append(f'<label>{letter} <audio aria-label="Sample {letter}" controls preload="none" src="audio/{name}"></audio></label>')
        stress = f" · Stress reference: {html.escape(item['stress'])}" if item['stress'] else ''
        entries.append(f"<li><strong>{html.escape(item['text'])}</strong>"
                       f"<p>{html.escape(item['group'])}{stress}</p>{''.join(media)}</li>")
    for model, model_path in (('baseline', baseline), ('candidate', candidate)):
        if not model_path:
            continue
        folder = str(model_path.resolve())
        load_voice(folder)
        for item, name in jobs[model]:
            torch.manual_seed(SEED + int(item['id']))
            (clips / name).write_bytes(synthesize(folder, synthesis_text(item['text'])))
    title = 'Bikol pronunciation comparison' if candidate else 'Original Bikol voice samples'
    guide = ('For each item, choose A, B, or tie for clarity. Note any incorrect sounds, stress, or missing or repeated syllables.'
             if candidate else 'Play the original model samples. Note any words with unclear sounds, stress, or incomplete syllables.')
    (output / 'index.html').write_text(
        f'<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">'
        f'<title>{title}</title><style>body{{font:1rem/1.5 system-ui;max-width:48rem;margin:2rem auto;padding:0 1rem}}'
        'li{border-top:1px solid #ddd;padding:1rem 0}p{margin:.25rem 0}label{display:inline-flex;align-items:center;gap:.5rem;margin:.25rem .75rem .25rem 0}'
        'audio{width:14rem}</style>'
        f'<h1>{title}</h1><p>{guide}</p><ol>{"".join(entries)}</ol></html>', encoding='utf-8')
    if candidate:
        for name, headings, rows in (
            ('answer-key.csv', ('item', 'A', 'B'), pairs),
            ('review-scores.csv', ('item', 'clearer (A/B/tie)', 'A errors', 'B errors', 'notes'),
             ([item['id'], '', '', '', ''] for item in items)),
        ):
            with (output / name).open('w', newline='', encoding='utf-8') as file:
                writer = csv.writer(file)
                writer.writerow(headings)
                writer.writerows(rows)
    print(f'Wrote {len(items)} items to {output / "index.html"}')


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    commands = parser.add_subparsers(dest='command', required=True)
    prep = commands.add_parser('prepare')
    prep.add_argument('--data', type=Path, default=ROOT / 'local-data')
    prep.add_argument('--output', type=Path, required=True)
    prep.add_argument('--asr', type=Path, required=True)
    manifest = commands.add_parser('manifest')
    manifest.add_argument('--data', type=Path, default=ROOT / 'local-data')
    manifest.add_argument('--output', type=Path, required=True)
    review = commands.add_parser('review')
    review.add_argument('--items', type=Path, required=True)
    review.add_argument('--baseline', type=Path, required=True)
    review.add_argument('--candidate', type=Path)
    review.add_argument('--output', type=Path, required=True)
    args = parser.parse_args()
    if args.command == 'prepare':
        prepare(args.data, args.output, args.asr)
    elif args.command == 'manifest':
        evaluation_manifest(args.data, args.output)
    else:
        render_review(args.items, args.baseline, args.output, args.candidate)


if __name__ == '__main__':
    main()
