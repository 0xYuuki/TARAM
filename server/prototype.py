import json

from .corpus_ingest import SOURCES, fingerprint, normalize
from .corpus_store import escaped_contains, prototype_vocabulary, source_result
from .db import query


LESSONS = (
    ('numbers', 'Counting to five', 'Learn the Central Bikol words for one through five.',
     (('saro', 'one'), ('duwa', 'two'), ('tolo', 'three'), ('apat', 'four'), ('lima', 'five'))),
    ('greetings', 'Everyday greetings', 'Practice greetings and a way to say thank you.',
     (('marhay na aga', 'good morning'), ('marhay na banggi', 'good evening'), ('mabalos', 'thank you'))),
    ('food', 'Food and drinks', 'Practice words for everyday food and drinks.',
     (('tubig', 'water'), ('tinapay', 'bread'), ('gatas', 'milk'), ('kape', 'coffee'), ('asin', 'salt'))),
)

# A short creative-writing prompt in the pinned Alpaca snapshot for demonstrating retrieval.
ALPACA_EXAMPLE_ID = '9a434b169cdc420da673af417d9a3eff'


def list_prototype_lessons(db, mark, track):
    words = {(normalize(item['expression']), normalize(item['meaning'])): item for item in prototype_vocabulary(db, mark, track)}
    lessons = []
    for key, title, description, pairs in LESSONS:
        cards = [words[pair] for pair in pairs if pair in words]
        if len(cards) == len(pairs):
            lessons.append({'id': f'{track}-prototype-{key}', 'track': track, 'title': title, 'description': description,
                            'prototype': True, 'version': f'prototype-{fingerprint(cards)[:16]}', 'cards': cards})
    return lessons


def alpaca_candidates(db, mark, conditions, params):
    return query(db, mark, f'''SELECT c.content, s.title, s.url, s.license, s.license_url, c.source_revision
        FROM corpus_candidates c JOIN corpus_sources s ON s.id = c.source_id
        WHERE c.source_id = 'alpaca' AND c.status = 'pending' AND c.source_revision = ?
        AND s.visibility = 'noncommercial' AND {conditions} ORDER BY c.id LIMIT 48''',
                 (SOURCES['alpaca']['revision'], *params))


def prototype_knowledge(db, mark, message):
    term = normalize(message)
    if len(term) < 18:
        return None
    field = "CAST(c.content AS JSON)->>'instruction'" if mark == '%s' else "json_extract(c.content, '$.instruction')"
    rows = alpaca_candidates(db, mark, f"LOWER({field}) LIKE ? ESCAPE '!'", (escaped_contains(term),))
    for data, *reference in rows:
        item = json.loads(data)
        if not item['input'] and normalize(item['instruction']) == term:
            return {'kind': 'knowledge', 'answer': item['output'], 'prototype': True, 'sources': [source_result(reference)]}
    return None


def prototype_tutor_example(db, mark):
    row = alpaca_candidates(db, mark, 'c.id = ?', (ALPACA_EXAMPLE_ID,)).fetchone()
    return json.loads(row[0])['instruction'] if row else None
