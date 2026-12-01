import os
from typing import Annotated, Literal

from fastapi import APIRouter, Query
from pydantic import BaseModel, ConfigDict, StringConstraints

from .corpus_store import list_lessons, list_vocabulary, list_vocabulary_preview, vocabulary_preview_enabled
from .db import connect
from .prototype import list_prototype_lessons, prototype_tutor_example
from .rag import generate, retrieve


Track = Literal['canaman', 'naga', 'partido']
router = APIRouter(prefix='/v1/corpus', tags=['reviewed corpus'])


class TutorRequest(BaseModel):
    model_config = ConfigDict(extra='forbid')
    track: Track
    message: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=240)]


@router.get('/vocabulary')
def vocabulary(track: Track, q: Annotated[str, Query(max_length=160)] = '',
               limit: Annotated[int, Query(ge=1, le=100)] = 30,
               offset: Annotated[int, Query(ge=0, le=20_000)] = 0,
               view: Literal['auto', 'reviewed', 'preview'] = 'reviewed',
               letter: Annotated[str, Query(pattern=r'^[a-zA-Z#]?$')] = ''):
    letter = letter.upper()
    with connect() as (db, mark):
        available = vocabulary_preview_enabled(db, mark)
        if available and view in ('auto', 'preview'):
            items, total = list_vocabulary_preview(db, mark, q, limit, offset, letter=letter)
            return {'items': items, 'nextOffset': offset + limit if offset + limit < total else None,
                    'view': 'preview', 'previewAvailable': True, 'total': total}
        items = list_vocabulary(db, mark, track, q, limit + 1, offset, letter=letter)
    return {'items': items[:limit], 'nextOffset': offset + limit if len(items) > limit else None,
            'view': 'reviewed', 'previewAvailable': available}


@router.get('/lessons')
def lessons(track: Track):
    with connect() as (db, mark):
        lessons = list_lessons(db, mark, track)
        if vocabulary_preview_enabled(db, mark):
            lessons.extend(list_prototype_lessons(db, mark, track))
        return {'lessons': lessons}


@router.get('/tutor/example')
def tutor_example():
    if os.getenv('TARAM_NONCOMMERCIAL_RESEARCH') == '1':
        with connect() as (db, mark):
            if vocabulary_preview_enabled(db, mark):
                return {'prompt': prototype_tutor_example(db, mark)}
    return {'prompt': None}


@router.post('/tutor')
def tutor(request: TutorRequest):
    research = os.getenv('TARAM_NONCOMMERCIAL_RESEARCH') == '1'
    with connect() as (db, mark):
        result = retrieve(db, mark, request.message, request.track, research, vocabulary_preview_enabled(db, mark))
    return generate(request.message, result)
