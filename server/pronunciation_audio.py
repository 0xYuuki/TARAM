import io
import wave
from functools import lru_cache


def clear_speech(samples, rate):
    import numpy as np

    audio = np.asarray(samples, dtype=np.float32)
    if audio.ndim != 1 or not 0 < audio.size <= 40 * rate or not np.isfinite(audio).all():
        raise ValueError('Invalid pronunciation audio')
    audio = audio - audio.mean()
    frame = max(1, rate // 50)
    frames = np.pad(audio, (0, -audio.size % frame)).reshape(-1, frame)
    rms = np.sqrt(np.mean(frames ** 2, axis=1))
    voiced = np.flatnonzero(rms >= max(0.0001, float(rms.max()) * 0.033))
    if not voiced.size:
        raise ValueError('Pronunciation audio contains no signal')

    # Keep a margin around the quieter consonants and a brief pause at each end.
    start = max(0, int(voiced[0] * frame - 0.08 * rate))
    end = min(audio.size, int((voiced[-1] + 1) * frame + 0.12 * rate))
    audio = audio[start:end].copy()
    peak = float(np.max(np.abs(audio)))
    level = float(np.sqrt(np.mean(rms[voiced] ** 2)))
    audio *= min(0.12 / level, 0.89 / peak, 6.0)
    fade = min(rate // 200, audio.size // 2)
    if fade:
        ramp = np.linspace(0, 1, fade, dtype=audio.dtype)
        audio[:fade] *= ramp
        audio[-fade:] *= ramp[::-1]
    return np.pad(audio, (rate // 12, rate // 7))


def speech_wav(samples, rate):
    audio = clear_speech(samples, rate)
    output = io.BytesIO()
    with wave.open(output, 'wb') as wav:
        wav.setparams((1, 2, rate, 0, 'NONE', 'not compressed'))
        wav.writeframes((audio * 32767).astype('<i2').tobytes())
    return output.getvalue()


@lru_cache(maxsize=64)
def recorded_wav(path, modified):
    """Reuse processed audio until the source file's timestamp changes."""
    import soundfile as sf

    with path.open('rb') as stream:
        samples, rate = sf.read(stream, dtype='float32')
    return speech_wav(samples, rate)
