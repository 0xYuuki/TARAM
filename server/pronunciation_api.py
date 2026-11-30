import hashlib
import logging
import os
import re
import unicodedata
from functools import lru_cache
from pathlib import Path
from threading import BoundedSemaphore
from typing import Annotated

from fastapi import APIRouter, HTTPException, Query, Response

from .db import connect
from .listening_api import available_recordings, clip_file, clips_folder
from .pronunciation_audio import recorded_wav, speech_wav


router = APIRouter(prefix='/v1/speech', tags=['pronunciation playback'])
logger = logging.getLogger(__name__)
VOICE = 'facebook/mms-tts-bcl'
inference = BoundedSemaphore(1)


def recording_key(text):
    canonical = unicodedata.normalize('NFC', text).casefold().replace('’', "'")
    return tuple(re.findall(r"[^\W_]+(?:['-][^\W_]+)*", canonical))


def reference_filename(key):
    return hashlib.sha256(' '.join(key).encode('utf-8')).hexdigest() + '.flac'


def synthesis_text(text):
    # This checkpoint's alphabet is Latin a-z with a few separators. Keep vowel letters
    # when an import includes stress marks that the tokenizer would otherwise drop.
    base = unicodedata.normalize('NFKD', text.casefold()).replace('’', "'").replace('–', '—')
    base = ''.join(char for char in base if not unicodedata.combining(char))
    return ' '.join(re.sub(r"[^a-z'—-]+", ' ', base).split())


@lru_cache(maxsize=1)
def load_voice(folder):
    import torch
    from transformers import AutoTokenizer, VitsModel

    torch.set_num_threads(min(4, os.cpu_count() or 1))
    tokenizer = AutoTokenizer.from_pretrained(folder, local_files_only=True, trust_remote_code=False)
    model = VitsModel.from_pretrained(folder, local_files_only=True, use_safetensors=True, trust_remote_code=False)
    model.noise_scale_duration = 0.25
    return tokenizer, model.eval()


@lru_cache(maxsize=64)
def synthesize(folder, text):
    import torch

    tokenizer, model = load_voice(folder)
    with torch.inference_mode():
        waveform = model(**tokenizer(text, return_tensors='pt'), speaking_rate=0.92).waveform[0]
    return speech_wav(waveform.cpu().numpy(), model.config.sampling_rate)


def pld_recordings(target):
    if os.getenv('TARAM_NONCOMMERCIAL_RESEARCH') != '1':
        return
    if root := clips_folder():
        with connect() as (db, mark):
            for _, item in available_recordings(db, mark):
                if recording_key(item['reference_text']) == target:
                    path = clip_file(root, item)
                    if path:
                        yield path, 'pld-naga'
    if directory := os.getenv('TARAM_PLD_PRONUNCIATION_DIR'):
        root = Path(directory).resolve()
        path = (root / reference_filename(target)).resolve()
        if path.is_relative_to(root) and path.is_file():
            yield path, 'pld-bcl'


@router.get('/pronunciation')
def pronunciation(text: Annotated[str, Query(min_length=1, max_length=200)]):
    text = ' '.join(text.split())
    target = recording_key(text)
    spoken = synthesis_text(text)
    if not target or not re.search('[a-z]', spoken):
        raise HTTPException(status_code=422, detail='Provide a Bikol word or phrase')

    headers = {'Cache-Control': 'no-store'}
    for path, voice in pld_recordings(target):
        try:
            audio = recorded_wav(path, path.stat().st_mtime_ns)
        except (ImportError, ValueError, RuntimeError, OSError):
            continue
        return Response(audio, media_type='audio/wav', headers={**headers, 'X-Taram-Voice': voice})

    folder = os.getenv('TARAM_TTS_MODEL_DIR')
    if os.getenv('TARAM_NONCOMMERCIAL_RESEARCH') != '1' or not folder or not (Path(folder) / 'model.safetensors').is_file():
        raise HTTPException(status_code=503, detail='Central Bikol speech is unavailable')

    if not inference.acquire(timeout=3):
        raise HTTPException(status_code=503, detail='Central Bikol speech is busy. Try again.')
    try:
        content = synthesize(str(Path(folder).resolve()), spoken)
    except Exception:
        logger.exception('Central Bikol voice could not run')
        raise HTTPException(status_code=503, detail='Central Bikol speech could not play') from None
    finally:
        inference.release()
    return Response(content, media_type='audio/wav', headers={**headers, 'X-Taram-Voice': VOICE})
