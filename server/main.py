import hashlib
import json
import os
import re
from contextlib import asynccontextmanager
from typing import Literal
from uuid import UUID

from fastapi import FastAPI, Header, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from pydantic import AwareDatetime, BaseModel, ConfigDict, Field, model_validator

from .db import connect
from .corpus_api import router as corpus_router
from .corpus_store import initialize_corpus
from .guided_api import initialize_guided_lessons, router as guided_router
from .listening_api import router as listening_router
from .pronunciation_api import router as pronunciation_router
from .speech_api import router as speech_router


CREATE_ATTEMPTS = """
    CREATE TABLE IF NOT EXISTS attempts (
        profile_id TEXT NOT NULL,
        attempt_id TEXT NOT NULL,
        payload TEXT NOT NULL,
        PRIMARY KEY (profile_id, attempt_id)
    )
"""
TOKEN = re.compile(r"(?:[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}){2}")


class LessonAttempt(BaseModel):
    model_config = ConfigDict(extra="forbid")

    id: UUID
    trackId: Literal["canaman", "naga", "partido"]
    lessonId: str = Field(pattern=r"^[a-z0-9-]{1,80}$")
    corpusVersion: str = Field(pattern=r"^[a-z0-9.-]{1,40}$")
    correct: int = Field(strict=True, ge=0, le=500)
    total: int = Field(strict=True, gt=0, le=500)
    completedAt: AwareDatetime

    @model_validator(mode="after")
    def verify_score_and_track(self):
        if self.correct > self.total or not self.lessonId.startswith(f"{self.trackId}-"):
            raise ValueError("Invalid score or lesson track")
        return self


class SyncRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    attempts: list[LessonAttempt] = Field(min_length=1, max_length=100)


@asynccontextmanager
async def initialize(_app):
    with connect() as (db, placeholder):
        if placeholder == "%s":
            db.execute("SELECT pg_advisory_xact_lock(860121)")
        db.execute(CREATE_ATTEMPTS)
        initialize_corpus(db, placeholder)
        initialize_guided_lessons(db, placeholder)
    yield


app = FastAPI(title="Taram API", lifespan=initialize)
app.include_router(corpus_router)
app.include_router(guided_router)
app.include_router(listening_router)
app.include_router(pronunciation_router)
app.include_router(speech_router)
origins = [origin.strip() for origin in os.getenv("TARAM_CORS_ORIGINS", "").split(",") if origin.strip()]
if origins:
    app.add_middleware(
        CORSMiddleware,
        allow_origins=origins,
        allow_methods=["GET", "POST"],
        allow_headers=["Authorization", "Content-Type"],
    )


def profile_id(authorization: str | None) -> str:
    token = authorization.removeprefix("Bearer ") if authorization and authorization.startswith("Bearer ") else ""
    if not TOKEN.fullmatch(token):
        raise HTTPException(status_code=401, detail="Invalid sync token")
    return hashlib.sha256(token.encode("ascii")).hexdigest()


@app.get("/health")
def health():
    return {"status": "ok"}


@app.post("/v1/progress/sync")
def sync_progress(request: SyncRequest, authorization: str | None = Header(default=None)):
    profile = profile_id(authorization)
    acknowledged = []
    with connect() as (db, placeholder):
        insert_params = ", ".join([placeholder] * 3)
        for attempt in request.attempts:
            attempt_id = str(attempt.id)
            payload = json.dumps(attempt.model_dump(mode="json"), sort_keys=True, separators=(",", ":"))
            inserted = db.execute(
                f"INSERT INTO attempts VALUES ({insert_params}) ON CONFLICT (profile_id, attempt_id) DO NOTHING",
                (profile, attempt_id, payload),
            )
            if inserted.rowcount == 0:
                existing = db.execute(
                    f"SELECT payload FROM attempts WHERE profile_id = {placeholder} AND attempt_id = {placeholder}",
                    (profile, attempt_id),
                ).fetchone()
                if existing is None or payload != existing[0]:
                    raise HTTPException(status_code=409, detail="Conflicting attempt ID")
            acknowledged.append(attempt_id)

    return {"acknowledged": list(dict.fromkeys(acknowledged))}
