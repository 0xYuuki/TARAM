import argparse
import io
import json
import time
from pathlib import Path

from .corpus_ingest import CONTACT, PLD_COLUMNS, parquet_rows, pld_metadata
from .speech import MODEL_ID, RATE, decode_audio, error_counts, transcribe


def pld_examples(paths):
    import soundfile as sf

    speakers = set()
    for path in paths:
        if not path.name.startswith('test-'):
            raise ValueError('Use a PLD test shard for the smoke evaluation')
        for row in parquet_rows(path, PLD_COLUMNS | {'audio', 'speaker_id'}):
            metadata = pld_metadata(row)
            speaker = row['speaker_id']
            if (not metadata or metadata['speech_type'] != 'read' or not speaker or speaker in speakers
                    or CONTACT.search(metadata['reference_text'])):
                continue
            content = (row.get('audio') or {}).get('bytes')
            if not content:
                continue
            try:
                audio, rate = sf.read(io.BytesIO(content), dtype='float32')
            except (ValueError, RuntimeError):
                continue
            if rate != RATE or audio.ndim != 1 or not RATE * 0.3 <= len(audio) <= RATE * 30:
                continue
            speakers.add(speaker)
            yield audio, metadata['reference_text']


def reviewed_examples(path):
    root = path.resolve().parent
    with path.open(encoding='utf-8') as stream:
        for line in stream:
            row = json.loads(line)
            if row.get('language') != 'bcl' or row.get('reviewed') is not True:
                continue
            audio_path = (root / row['audio']).resolve()
            if not audio_path.is_relative_to(root):
                raise ValueError('Reviewed audio must be in the manifest directory')
            yield decode_audio(audio_path.read_bytes()), row['reference']


def main():
    parser = argparse.ArgumentParser(description='Evaluate the configured Central Bikol Whisper checkpoint')
    parser.add_argument('--model-dir', required=True, type=Path)
    data = parser.add_mutually_exclusive_group(required=True)
    data.add_argument('--pld', type=Path, nargs='+')
    data.add_argument('--reviewed-manifest', type=Path)
    parser.add_argument('--limit', type=int, default=12)
    args = parser.parse_args()
    if args.limit < 1 or not (args.model_dir / 'model.safetensors').is_file():
        parser.error('Limit must be positive and model-dir must contain the checkpoint')
    examples = pld_examples(args.pld) if args.pld else reviewed_examples(args.reviewed_manifest)
    started = time.monotonic()
    totals = [0, 0, 0, 0]
    count = 0
    from itertools import islice

    for audio, reference in islice(examples, args.limit):
        transcript = transcribe(audio, str(args.model_dir.resolve()))
        totals = [value + found for value, found in zip(totals, error_counts(reference, transcript))]
        count += 1
    if not count or not totals[1] or not totals[3]:
        parser.error('No eligible Central Bikol audio and reference text found')
    revision_file = args.model_dir / 'revision.txt'
    print(json.dumps({'model': MODEL_ID, 'revision': revision_file.read_text().strip() if revision_file.is_file() else None,
                      'reference_kind': 'PLD read prompts, weak references' if args.pld else 'reviewed transcripts',
                      'clips': count, 'word_errors': totals[0], 'reference_words': totals[1], 'wer': totals[0] / totals[1],
                      'character_errors': totals[2], 'reference_characters': totals[3], 'cer': totals[2] / totals[3],
                      'seconds': round(time.monotonic() - started, 2)}, indent=2))


if __name__ == '__main__':
    main()
