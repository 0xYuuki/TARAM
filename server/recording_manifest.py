import csv
import re
import unicodedata


SPLITS = ('train', 'validation', 'test')


def synthesis_text(text):
    # Keep vowel letters when a stress mark would otherwise be dropped by the voice tokenizer.
    base = unicodedata.normalize('NFKD', text.casefold()).replace('’', "'").replace('–', '—')
    base = ''.join(char for char in base if not unicodedata.combining(char))
    return ' '.join(re.sub(r"[^a-z'—-]+", ' ', base).split())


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
