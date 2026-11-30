import json
import os
from pathlib import Path
from typing import Annotated

from fastapi import APIRouter, HTTPException, Query
from fastapi.responses import FileResponse

from .corpus_ingest import PLD_EXPORT_AUDIO, PLD_EXPORT_REVISION, SOURCES
from .corpus_store import ID, source_result, vocabulary_preview_enabled
from .db import connect, query


router = APIRouter(prefix='/v1/corpus/listening', tags=['prototype listening'])
RECORDS = '''FROM corpus_candidates c WHERE c.source_id = 'pld' AND c.source_revision = ?
    AND c.kind = 'audio' AND c.status IN ('pending', 'approved')'''


def clips_folder():
    path = os.getenv('TARAM_PLD_AUDIO_DIR')
    return Path(path).resolve() if path and os.getenv('TARAM_NONCOMMERCIAL_RESEARCH') == '1' else None


def clip_file(root, item):
    asset = item.get('local_audio', '')
    if not PLD_EXPORT_AUDIO.fullmatch(asset):
        return None
    path = (root / asset).resolve()
    return path if path.is_relative_to(root) and path.is_file() else None


@router.get('')
def listening(offset: Annotated[int, Query(ge=0, le=10_000)] = 0):
    root = clips_folder()
    if not root:
        return {'clip': None, 'total': 0}
    with connect() as (db, mark):
        if not vocabulary_preview_enabled(db, mark):
            return {'clip': None, 'total': 0}
        records = query(db, mark, f'SELECT c.id, c.content {RECORDS} ORDER BY c.locator, c.id', (PLD_EXPORT_REVISION,)).fetchall()
    items = [(key, json.loads(data)) for key, data in records]
    items = [(key, item) for key, item in items if clip_file(root, item)]
    if offset >= len(items):
        return {'clip': None, 'total': len(items)}
    key, item = items[offset]
    source = SOURCES['pld']
    reference = source_result((source['title'], source['url'], source['license'], source['license_url'], PLD_EXPORT_REVISION))
    return {'clip': {'id': key, 'prompt': item['reference_text'], 'audioPath': f'/v1/corpus/listening/{key}',
                     'sources': [reference]}, 'total': len(items)}


@router.get('/{clip_id}')
def audio(clip_id: str):
    root = clips_folder()
    if root and ID.fullmatch(clip_id):
        with connect() as (db, mark):
            if vocabulary_preview_enabled(db, mark):
                row = query(db, mark, f'SELECT c.content {RECORDS} AND c.id = ?', (PLD_EXPORT_REVISION, clip_id)).fetchone()
                path = clip_file(root, json.loads(row[0])) if row else None
                if path:
                    return FileResponse(path, media_type='audio/flac', headers={'Cache-Control': 'no-store'})
    raise HTTPException(status_code=404, detail='Recording unavailable')
