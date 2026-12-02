import os
from typing import Annotated, Literal

from fastapi import APIRouter, Query
from pydantic import BaseModel, ConfigDict, StringConstraints

from .corpus_store import list_lessons, list_reviewed_vocabulary_page, list_vocabulary_preview, vocabulary_preview_enabled
from .db import connect
from .guided_tutor import retrieve_lesson_reply
from .prototype import list_prototype_lessons, prototype_tutor_example
from .rag import generate, retrieve


Track = Literal['canaman', 'naga', 'partido']
router = APIRouter(prefix='/v1/corpus', tags=['reviewed corpus'])


class TutorRequest(BaseModel):
    model_config = ConfigDict(extra='forbid')
    track: Track
    message: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=240)]
    lesson_help: bool = False
    context_card_id: Annotated[str, StringConstraints(max_length=80)] | None = None


@router.get('/vocabulary')
def vocabulary(track: Track, q: Annotated[str, Query(max_length=160)] = '',
               limit: Annotated[int, Query(ge=1, le=100)] = 30,
               offset: Annotated[int, Query(ge=0, le=20_000)] = 0,
               view: Literal['auto', 'reviewed', 'preview'] = 'reviewed',
               letter: Annotated[str, Query(pattern=r'^[a-zA-Z#]?$')] = ''):
    letter = letter.upper()
    with connect() as (db, mark):
        available = vocabulary_preview_enabled(db, mark)
        preview = available and view in ('auto', 'preview')
        if preview:
            items, total = list_vocabulary_preview(db, mark, q, limit, offset, letter=letter)
        else:
            items, total = list_reviewed_vocabulary_page(db, mark, track, q, limit, offset, letter=letter)
    return {'items': items, 'nextOffset': offset + limit if offset + limit < total else None,
            'view': 'preview' if preview else 'reviewed', 'previewAvailable': available, 'total': total}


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
        if request.lesson_help:
            lesson_answer = retrieve_lesson_reply(db, mark, request.track, request.message, request.context_card_id)
            if lesson_answer:
                return lesson_answer
        result = retrieve(db, mark, request.message, request.track, research, vocabulary_preview_enabled(db, mark))
    return generate(request.message, result)
