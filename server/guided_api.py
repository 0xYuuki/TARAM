import json
from pathlib import Path
from urllib.parse import urlencode

from fastapi import APIRouter, HTTPException

from .corpus_ingest import normalize
from .db import connect, query
from .listening_api import available_recordings, recording_result
from .pronunciation_api import local_recording, recording_key


router = APIRouter(prefix='/v1/corpus/guided', tags=['guided lessons'])
CONTENT = Path(__file__).resolve().parent.parent / 'src' / 'data' / 'naga-meeting.json'


def initialize_guided_lessons(db, mark):
    payload = CONTENT.read_text(encoding='utf-8')
    query(db, mark, 'INSERT INTO guided_lessons VALUES (?, ?) ON CONFLICT (id) DO UPDATE SET payload = excluded.payload',
          (json.loads(payload)['id'], payload))


@router.get('/{lesson_id}')
def guided_lesson(lesson_id: str):
    with connect() as (db, mark):
        row = query(db, mark, 'SELECT payload FROM guided_lessons WHERE id = ?', (lesson_id,)).fetchone()
        if not row:
            raise HTTPException(status_code=404, detail='Guided unit unavailable')
        lesson = json.loads(row[0])
        prompt = lesson['listening']['prompt']
        if local_recording(recording_key(prompt)):
            query_string = urlencode({'text': prompt, 'recorded_only': 'true'})
            lesson['listening']['audio'] = {
                'id': 'local-reference', 'prompt': prompt, 'local': True, 'sources': [],
                'audioPath': '/v1/speech/pronunciation?' + query_string,
            }
            return lesson
        goal = normalize(prompt)
        for key, item in available_recordings(db, mark):
            if normalize(item['reference_text']) == goal:
                lesson['listening']['audio'] = recording_result(key, item)
                break
    return lesson
