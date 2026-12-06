"""Record and prepare local Sentral Bikol audio for TARAM's TTS trainer."""

import argparse
import csv
import hashlib
import json
import re
import shutil
import subprocess
from collections import Counter
from pathlib import Path
from tempfile import TemporaryDirectory

from .pronunciation_api import synthesis_text
from .speech import RATE
from .tts_pilot import read_quality_audio


ROOT = Path(__file__).resolve().parents[1]
SCRIPT = ROOT / 'docs/sentral-bikol-recording-script.csv'
SPLITS = ('train', 'validation', 'test')


def initialize(session):
    session.mkdir(parents=True, exist_ok=True)
    (session / 'wav').mkdir(exist_ok=True)
    try:
        with (session / 'prompts.csv').open('x', encoding='utf-8', newline='') as file:
            file.write(SCRIPT.read_text(encoding='utf-8'))
    except FileExistsError:
        pass
    print(f'Read-aloud script: {session / "prompts.csv"}')
    print(f'WAV files: {session / "wav"}')


def read_prompts(session):
    prompts = []
    ids, texts = set(), set()
    with (session / 'prompts.csv').open(encoding='utf-8-sig', newline='') as file:
        rows = csv.DictReader(file)
        columns = {'id', 'split', 'category', 'text', 'meaning_or_cue'}
        if not columns.issubset(rows.fieldnames or ()):
            raise ValueError('prompts.csv must include id, split, category, text, and meaning_or_cue.')
        for number, row in enumerate(rows, 2):
            if None in row or any(row.get(key) is None for key in columns):
                raise ValueError(f'Invalid CSV at line {number}. Put text with commas inside double quotes.')
            clip_id = row['id'].strip()
            text = row['text'].strip()
            key = synthesis_text(text)
            if not re.fullmatch(r'BK[0-9]{3,}', clip_id) or clip_id in ids:
                raise ValueError(f'Use a unique ID like BK001 at CSV line {number}.')
            if row['split'] not in SPLITS or not re.search('[a-z]', key) or re.search(r'\d', text):
                raise ValueError(f'Use a valid split and spell out any numbers at CSV line {number}.')
            if key in texts:
                raise ValueError(f'{clip_id} duplicates another prompt after text normalization.')
            ids.add(clip_id)
            texts.add(key)
            prompts.append({**row, 'id': clip_id, 'text': text})
    return prompts


def record(session, device, clip_id, limit):
    ffmpeg = shutil.which('ffmpeg')
    if not ffmpeg:
        raise ValueError('FFmpeg must be installed. You can also export named WAV files from an audio editor.')
    player = shutil.which('ffplay')
    wav_dir = session / 'wav'
    prompts = read_prompts(session)
    if clip_id:
        prompts = [prompt for prompt in prompts if prompt['id'] == clip_id]
        if not prompts:
            raise ValueError(f'No prompt named {clip_id}. See {session / "prompts.csv"}.')
    else:
        prompts = [prompt for prompt in prompts if not (wav_dir / f"{prompt['id']}.wav").is_file()][:limit]
    if not prompts:
        print('All prompts already have a WAV file.')
        return
    for prompt in prompts:
        target = wav_dir / f"{prompt['id']}.wav"
        print(f"\n{prompt['id']} · {prompt['category']} · {prompt['split']}")
        print(f"Read aloud: {prompt['text']}\nCue only: {prompt['meaning_or_cue']}")
        while True:
            command = input('Enter to record, s to skip, or x to exit: ').strip().lower()
            if command == 'x':
                return
            if command == 's':
                break
            if command:
                continue
            with TemporaryDirectory(dir=wav_dir, prefix='.take-') as pending:
                take = Path(pending) / target.name
                print('Speak after a short pause. Wait briefly after speaking, then press q to stop.', flush=True)
                result = subprocess.run([ffmpeg, '-hide_banner', '-loglevel', 'error', '-f', 'pulse',
                                         '-i', device, '-t', '9', '-ac', '1', '-ar', str(RATE),
                                         '-c:a', 'pcm_s16le', str(take)], check=False)
                if result.returncode:
                    raise ValueError('Could not record from that input. Check the microphone or set --device.')
                samples, reason = read_quality_audio(take)
                if samples is None:
                    print(f'Take rejected: {reason}. Try again with a short pause before and after speaking.')
                    continue
                if player:
                    subprocess.run([player, '-nodisp', '-autoexit', '-loglevel', 'error', str(take)], check=False)
                else:
                    print('Preview the temporary WAV in your audio player before saving:', take)
                while True:
                    choice = input('Save this take if it matches the line [y], retry [r], or skip [s]: ').strip().lower()
                    if choice == 'y':
                        take.replace(target)
                        print(f'Saved {target.name}')
                        break
                    if choice in ('r', 's'):
                        break
                if choice != 'r':
                    break


def prepare(session, output):
    import soundfile as sf

    if output.exists():
        raise ValueError(f'{output} already exists. Choose a new output directory for this run.')
    prompts = read_prompts(session)
    held_out = [prompt for prompt in prompts if prompt['split'] == 'test']
    if len(held_out) < 5:
        raise ValueError('Keep at least five separate test prompts for the listening comparison.')
    batches = {'train': [], 'validation': []}
    errors = []
    fingerprints = {}
    counts = Counter()
    for prompt in prompts:
        clip_id = prompt['id']
        path = session / 'wav' / f'{clip_id}.wav'
        if not path.is_file():
            continue
        samples, reason = read_quality_audio(path)
        if samples is None:
            errors.append(f'{path.name}: {reason}')
            continue
        fingerprint = hashlib.sha256(samples.tobytes()).digest()
        if fingerprint in fingerprints:
            errors.append(f'{path.name}: same audio as {fingerprints[fingerprint]}.wav')
            continue
        fingerprints[fingerprint] = clip_id
        split = prompt['split']
        counts[split] += 1
        if split in batches:
            batches[split].append((path.name, synthesis_text(prompt['text']), samples))
    if errors:
        raise ValueError('Re-record or remove rejected WAV files:\n' + '\n'.join(errors))
    if counts['train'] < 25 or counts['validation'] < 5:
        raise ValueError(f"Found {counts['train']} train and {counts['validation']} validation recordings. "
                         'Record at least 25 train and 5 validation lines before starting this pilot.')
    output.mkdir(parents=True)
    for split, examples in batches.items():
        folder = output / 'audiofolder' / split
        folder.mkdir(parents=True)
        with (folder / 'metadata.jsonl').open('w', encoding='utf-8') as manifest:
            for name, text, samples in examples:
                sf.write(folder / name, samples, RATE, subtype='PCM_16')
                manifest.write(json.dumps({'file_name': name, 'text': text}, ensure_ascii=False) + '\n')
    evaluation = [{'id': prompt['id'][2:], 'text': prompt['text'], 'group': prompt['category'], 'stress': ''}
                  for prompt in held_out]
    (output / 'evaluation.json').write_text(json.dumps(evaluation, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
    print(f"Prepared {counts['train']} train and {counts['validation']} validation WAVs in {output / 'audiofolder'}.")
    print(f"Kept {len(evaluation)} test prompts and {counts['test']} recorded test takes outside training.")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--session', type=Path, default=ROOT / 'local-data/tts-recordings')
    commands = parser.add_subparsers(dest='command', required=True)
    commands.add_parser('init', help='Copy the editable read-aloud script into the session folder.')
    capture = commands.add_parser('record', help='Record WAV files using the default Linux microphone.')
    capture.add_argument('--id', help='Record or replace one named prompt, such as BK001.')
    capture.add_argument('--device', default='default', help='PulseAudio input source.')
    capture.add_argument('--limit', type=int, default=10, help='Maximum prompts to offer from the next unrecorded batch.')
    export = commands.add_parser('prepare', help='Check the recordings and build a separate training run.')
    export.add_argument('--output', type=Path, required=True)
    args = parser.parse_args()
    try:
        if args.command == 'init':
            initialize(args.session)
        elif args.command == 'record':
            if args.limit < 1:
                raise ValueError('--limit must be at least 1.')
            record(args.session, args.device, args.id, args.limit)
        else:
            prepare(args.session, args.output)
    except (FileNotFoundError, ValueError) as error:
        parser.error(str(error))
    except (EOFError, KeyboardInterrupt):
        print('\nSession ended. Saved takes are still in the WAV folder.')


if __name__ == '__main__':
    main()
