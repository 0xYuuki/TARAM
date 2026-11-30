import importlib.util
import os
import re
import subprocess
from functools import lru_cache
from pathlib import Path

from .corpus_ingest import normalize


RATE = 16000
MAX_AUDIO_SECONDS = 30
MAX_AUDIO_BYTES = 6 * 1024 * 1024
MODEL_ID = 'sapinsapin/whisper-small-pld-bcl'


def decode_audio(content):
    import imageio_ffmpeg
    import numpy as np

    if not content or len(content) > MAX_AUDIO_BYTES:
        raise ValueError('Invalid audio size')
    command = [imageio_ffmpeg.get_ffmpeg_exe(), '-nostdin', '-loglevel', 'error', '-protocol_whitelist', 'pipe',
               '-threads', '1', '-i', 'pipe:0', '-map', '0:a:0', '-t', str(MAX_AUDIO_SECONDS + 1),
               '-f', 's16le', '-ac', '1', '-ar', str(RATE), 'pipe:1']
    try:
        result = subprocess.run(command, input=content, capture_output=True, timeout=15, check=True)
    except (subprocess.SubprocessError, OSError) as error:
        raise ValueError('Could not decode the audio') from error
    samples = np.frombuffer(result.stdout, dtype='<i2')
    if not RATE * 0.3 <= len(samples) <= RATE * MAX_AUDIO_SECONDS:
        raise ValueError('Audio must be between 0.3 and 30 seconds long')
    return samples.astype('float32') / 32768


def configured_model():
    folder = os.getenv('TARAM_ASR_MODEL_DIR')
    if not folder or not (Path(folder) / 'model.safetensors').is_file():
        return None
    required = ('torch', 'transformers', 'imageio_ffmpeg')
    return str(Path(folder).resolve()) if all(importlib.util.find_spec(name) for name in required) else None


@lru_cache(maxsize=1)
def load_model(folder):
    # Transformers imports optional audio backends. The pipeline uses FFmpeg separately.
    os.environ.setdefault('HF_HUB_OFFLINE', '1')
    import torch
    from transformers import AutoModelForSpeechSeq2Seq, AutoProcessor

    torch.set_num_threads(min(4, os.cpu_count() or 1))
    processor = AutoProcessor.from_pretrained(folder, local_files_only=True, trust_remote_code=False)
    model = AutoModelForSpeechSeq2Seq.from_pretrained(folder, local_files_only=True, use_safetensors=True, trust_remote_code=False)
    model.eval()
    return processor, model


def transcribe(samples, folder):
    import torch

    processor, model = load_model(folder)
    features = processor(samples, sampling_rate=RATE, return_tensors='pt', return_attention_mask=True)
    with torch.inference_mode():
        ids = model.generate(input_features=features.input_features, attention_mask=features.get('attention_mask'), max_new_tokens=160)
    return processor.batch_decode(ids, skip_special_tokens=True)[0].strip()


def evaluation_text(text):
    return ' '.join(re.findall(r'[^\W_]+', normalize(text)))


def distance(reference, hypothesis):
    previous = list(range(len(hypothesis) + 1))
    for i, expected in enumerate(reference, start=1):
        current = [i]
        for j, actual in enumerate(hypothesis, start=1):
            current.append(min(current[-1] + 1, previous[j] + 1, previous[j - 1] + (expected != actual)))
        previous = current
    return previous[-1]


def error_counts(reference, hypothesis):
    reference = evaluation_text(reference)
    hypothesis = evaluation_text(hypothesis)
    reference_words, hypothesis_words = reference.split(), hypothesis.split()
    return distance(reference_words, hypothesis_words), len(reference_words), distance(reference, hypothesis), len(reference)
