import argparse
import io
import json
from pathlib import Path

from .corpus_ingest import parquet_rows
from .db import connect
from .pronunciation_api import recording_key, reference_filename
from .pronunciation_audio import clear_speech


def prepare(shard, output, vocabulary):
    import soundfile as sf

    output.mkdir(parents=True, exist_ok=True)
    count = 0
    columns = {'audio', 'duration', 'language', 'sentence', 'speech_type', 'text_is_prompt', 'prompt_category'}
    for row in parquet_rows(shard, columns):
        category = (row['prompt_category'] or '').casefold()
        if (row['language'] != 'bcl' or row['speech_type'] != 'isolated' or row['text_is_prompt'] is not False
                or category.startswith('names') or category in {'cities', 'landmarks', 'companies'}
                or not 0.3 <= (row['duration'] or 0) <= 10):
            continue
        key = recording_key(row['sentence'] or '')
        if len(key) != 1 or key not in vocabulary:
            continue
        payload = (row['audio'] or {}).get('bytes')
        if not payload or not payload.startswith(b'fLaC'):
            continue
        path = output / reference_filename(key)
        if path.exists():
            continue
        try:
            samples, rate = sf.read(io.BytesIO(payload), dtype='float32')
            clear_speech(samples, rate)
        except (ValueError, RuntimeError):
            continue
        path.write_bytes(payload)
        count += 1
    return count


def main():
    parser = argparse.ArgumentParser(description='Extract exact-match Central Bikol words from a local PLD research shard')
    parser.add_argument('shard', type=Path)
    parser.add_argument('output', type=Path)
    args = parser.parse_args()
    with connect() as (db, _):
        rows = db.execute("SELECT content FROM corpus_candidates WHERE source_id = 'smol' AND status <> 'rejected'")
        vocabulary = {recording_key(json.loads(content)['expression']) for content, in rows}
    print(json.dumps({'added': prepare(args.shard, args.output, vocabulary)}))


if __name__ == '__main__':
    main()
