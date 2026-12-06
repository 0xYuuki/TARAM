import csv
import hashlib
import json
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
from .recording_manifest import read_prompts, synthesis_text


router = APIRouter(prefix='/v1/speech', tags=['pronunciation playback'])
logger = logging.getLogger(__name__)
VOICE = 'facebook/mms-tts-bcl'
inference = BoundedSemaphore(1)
COMMONS_LICENSES = {
    'CC BY-SA 4.0': 'https://creativecommons.org/licenses/by-sa/4.0/',
    'CC BY 4.0': 'https://creativecommons.org/licenses/by/4.0/',
}


def recording_key(text):
    canonical = unicodedata.normalize('NFC', text).casefold().replace('’', "'")
    return tuple(re.findall(r"[^\W_]+(?:['-][^\W_]+)*", canonical))


def reference_filename(key):
    return hashlib.sha256(' '.join(key).encode('utf-8')).hexdigest() + '.flac'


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


@lru_cache(maxsize=2)
def commons_index(path, modified):
    return json.loads(path.read_text(encoding='utf-8'))


def commons_recording(target):
    directory = os.getenv('TARAM_COMMONS_PRONUNCIATION_DIR')
    if not directory:
        return None
    root = Path(directory).resolve()
    manifest = root / 'sources.json'
    asset = reference_filename(target).removesuffix('.flac') + '.wav'
    try:
        metadata = commons_index(manifest, manifest.stat().st_mtime_ns).get(asset)
    except (OSError, ValueError, AttributeError):
        return None
    fields = ('expression', 'creator', 'license', 'url')
    if not isinstance(metadata, dict) or not all(isinstance(metadata.get(field), str) and metadata[field] for field in fields):
        return None
    if recording_key(metadata['expression']) != target:
        return None
    license_url = COMMONS_LICENSES.get(metadata['license'])
    source_url = metadata['url']
    audio = (root / asset).resolve()
    if (not license_url or not source_url.startswith(('https://commons.wikimedia.org/wiki/File:',
                                                     'https://commons.wikimedia.org/wiki/File%3A'))
            or not audio.is_relative_to(root) or not audio.is_file()):
        return None
    return audio, {'kind': 'recorded', 'source': 'Lingua Libre', 'creator': metadata['creator'],
                   'url': source_url, 'license': metadata['license'], 'licenseUrl': license_url}


@lru_cache(maxsize=2)
def local_pronunciation_index(root, modified):
    return {recording_key(row['text']): row['id'] for row in read_prompts(root)}


def local_recording(target):
    directory = os.getenv('TARAM_LOCAL_RECORDINGS_DIR')
    if not directory:
        return None
    try:
        root = Path(directory).resolve()
        manifest = (root / 'prompts.csv').resolve()
        folder = (root / 'wav').resolve()
        if not manifest.is_relative_to(root) or not folder.is_relative_to(root):
            return None
        clip_id = local_pronunciation_index(root, manifest.stat().st_mtime_ns).get(target)
        if clip_id is None:
            return None
        path = (folder / f'{clip_id}.wav').resolve()
        if not path.is_relative_to(folder):
            return None
        return recorded_wav(path, path.stat().st_mtime_ns)
    except (csv.Error, ImportError, ValueError, RuntimeError, OSError):
        # Missing, invalid, or unreadable local takes leave the other sources available.
        return None


def reference_audio(target):
    if audio := local_recording(target):
        return audio, 'local-recording', {'kind': 'recorded', 'source': 'Local recording', 'local': True}
    for path, voice in pld_recordings(target):
        try:
            content = recorded_wav(path, path.stat().st_mtime_ns)
            return content, voice, {'kind': 'recorded', 'source': 'PLD', 'url': 'https://huggingface.co/datasets/sapinsapin/pld'}
        except (ImportError, ValueError, RuntimeError, OSError):
            continue
    if entry := commons_recording(target):
        path, source = entry
        try:
            return recorded_wav(path, path.stat().st_mtime_ns), 'lingua-libre-bcl', source
        except (ImportError, ValueError, RuntimeError, OSError):
            pass
    return None


def tts_folder():
    folder = os.getenv('TARAM_TTS_MODEL_DIR')
    if os.getenv('TARAM_NONCOMMERCIAL_RESEARCH') == '1' and folder and (Path(folder) / 'model.safetensors').is_file():
        return str(Path(folder).resolve())
    return None


@router.get('/pronunciation/source')
def pronunciation_source(text: Annotated[str, Query(min_length=1, max_length=200)]):
    if reference := reference_audio(recording_key(text)):
        return reference[2]
    if tts_folder():
        return {'kind': 'synthetic', 'source': 'Meta MMS', 'url': 'https://huggingface.co/facebook/mms-tts-bcl'}
    return {'kind': 'unavailable'}


@router.get('/pronunciation')
def pronunciation(text: Annotated[str, Query(min_length=1, max_length=200)], recorded_only: bool = False):
    text = ' '.join(text.split())
    target = recording_key(text)
    spoken = synthesis_text(text)
    if not target or not re.search('[a-z]', spoken):
        raise HTTPException(status_code=422, detail='Provide a Bikol word or phrase')

    headers = {'Cache-Control': 'no-store'}
    if reference := reference_audio(target):
        audio, voice, _ = reference
        return Response(audio, media_type='audio/wav', headers={**headers, 'X-Taram-Voice': voice})
    if recorded_only:
        raise HTTPException(status_code=404, detail='Recorded reference unavailable')

    folder = tts_folder()
    if not folder:
        raise HTTPException(status_code=503, detail='Central Bikol speech is unavailable')

    if not inference.acquire(timeout=3):
        raise HTTPException(status_code=503, detail='Central Bikol speech is busy. Try again.')
    try:
        content = synthesize(folder, spoken)
    except Exception:
        logger.exception('Central Bikol voice could not run')
        raise HTTPException(status_code=503, detail='Central Bikol speech could not play') from None
    finally:
        inference.release()
    return Response(content, media_type='audio/wav', headers={**headers, 'X-Taram-Voice': VOICE})
