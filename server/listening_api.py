import json
import os
from pathlib import Path
from typing import Annotated

from fastapi import APIRouter, HTTPException, Query, Response
from fastapi.responses import FileResponse

from .corpus_ingest import PLD_EXPORT_AUDIO, PLD_EXPORT_REVISION, SOURCES
from .corpus_store import ID, source_result, vocabulary_preview_enabled
from .db import connect, query
from .pronunciation_audio import recorded_wav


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


def available_recordings(db, mark):
    root = clips_folder()
    if not root or not vocabulary_preview_enabled(db, mark):
        return
    records = query(db, mark, f'SELECT c.id, c.content {RECORDS} ORDER BY c.locator, c.id', (PLD_EXPORT_REVISION,)).fetchall()
    for key, data in records:
        item = json.loads(data)
        if clip_file(root, item):
            yield key, item


def recording_result(key, item):
    source = SOURCES['pld']
    reference = source_result((source['title'], source['url'], source['license'], source['license_url'], PLD_EXPORT_REVISION))
    return {'id': key, 'prompt': item['reference_text'], 'audioPath': f'/v1/corpus/listening/{key}', 'sources': [reference]}


@router.get('')
def listening(offset: Annotated[int, Query(ge=0, le=10_000)] = 0):
    with connect() as (db, mark):
        items = list(available_recordings(db, mark))
    return {'clip': recording_result(*items[offset]) if offset < len(items) else None, 'total': len(items)}


@router.get('/{clip_id}')
def audio(clip_id: str, clarity: bool = False):
    root = clips_folder()
    if root and ID.fullmatch(clip_id):
        with connect() as (db, mark):
            if vocabulary_preview_enabled(db, mark):
                row = query(db, mark, f'SELECT c.content {RECORDS} AND c.id = ?', (PLD_EXPORT_REVISION, clip_id)).fetchone()
                path = clip_file(root, json.loads(row[0])) if row else None
                if path:
                    headers = {'Cache-Control': 'no-store'}
                    if clarity:
                        try:
                            content = recorded_wav(path, path.stat().st_mtime_ns)
                        except (ImportError, OSError, RuntimeError, ValueError):
                            pass
                        else:
                            return Response(content, media_type='audio/wav', headers=headers)
                    return FileResponse(path, media_type='audio/flac', headers=headers)
    raise HTTPException(status_code=404, detail='Recording unavailable')
