from threading import BoundedSemaphore

from fastapi import APIRouter, HTTPException, Request
from starlette.concurrency import run_in_threadpool

from .speech import MAX_AUDIO_BYTES, MODEL_ID, configured_model, decode_audio, transcribe


router = APIRouter(prefix='/v1/speech', tags=['speech transcription'])
inference = BoundedSemaphore(1)


@router.get('/status')
def status():
    return {'available': configured_model() is not None}


@router.post('/transcribe')
async def recognize(request: Request):
    model = configured_model()
    if not model:
        raise HTTPException(503, 'Speech recognition is unavailable')
    if request.headers.get('content-type', '').split(';')[0] not in ('application/octet-stream', 'audio/wav', 'audio/flac', 'audio/webm', 'audio/mp4'):
        raise HTTPException(415, 'Send an audio recording as the request body')
    if not inference.acquire(blocking=False):
        raise HTTPException(429, 'Transcription is busy. Try again shortly.')
    try:
        audio = bytearray()
        async for chunk in request.stream():
            if len(audio) + len(chunk) > MAX_AUDIO_BYTES:
                raise HTTPException(413, 'Audio recording is too large')
            audio.extend(chunk)
        try:
            samples = await run_in_threadpool(decode_audio, bytes(audio))
        except ValueError as error:
            raise HTTPException(422, str(error)) from error
        try:
            text = await run_in_threadpool(transcribe, samples, model)
        except (OSError, RuntimeError, ImportError, ValueError) as error:
            raise HTTPException(503, 'Speech recognition could not run') from error
        return {'transcript': text, 'language': 'bcl', 'model': MODEL_ID, 'task': 'transcription'}
    finally:
        inference.release()
