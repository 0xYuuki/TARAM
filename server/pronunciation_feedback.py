from functools import lru_cache

from .pronunciation_api import recording_key, reference_audio
from .speech import RATE, decode_audio


@lru_cache(maxsize=1)
def acoustic_basis():
    import numpy as np

    bins = np.fft.rfftfreq(512, 1 / RATE)
    mel = lambda frequency: 2595 * np.log10(1 + frequency / 700)
    edges = np.linspace(mel(100), mel(7500), 28)
    left = (mel(bins)[:, None] - edges[:-2]) / (edges[1:-1] - edges[:-2])
    right = (edges[2:] - mel(bins)[:, None]) / (edges[2:] - edges[1:-1])
    filters = np.maximum(0, np.minimum(left, right))
    cepstrum = np.cos(np.pi * (np.arange(26)[:, None] + 0.5) * np.arange(1, 13) / 26)
    return filters, cepstrum


def frames_for_comparison(samples):
    import numpy as np

    width, hop = 400, 320
    frames = np.lib.stride_tricks.sliding_window_view(samples, width)[::hop]
    rms = np.sqrt(np.mean(frames ** 2, axis=1))
    signal = np.flatnonzero(rms >= max(0.001, np.max(rms) * 0.08))
    if len(signal) < 5 or signal[-1] - signal[0] >= 400:
        raise ValueError('Comparison requires a short clip with audible speech')
    frames = frames[signal[0]:signal[-1] + 1]
    filters, cepstrum = acoustic_basis()
    power = np.abs(np.fft.rfft(frames * np.hanning(width), n=512)) ** 2
    features = np.log(np.maximum(power @ filters, 1e-9)) @ cepstrum
    # Remove the average spectral shape and normalize energy so microphone gain and
    # some differences between speakers contribute less to the comparison.
    features -= features.mean(axis=0)
    return features / np.maximum(np.linalg.norm(features, axis=1, keepdims=True), 1e-9)


def acoustic_distance(spoken, reference):
    import numpy as np

    costs = (1 - (spoken @ reference.T).clip(-1, 1)) / 2
    previous = [0.0] + [float('inf')] * len(reference)
    # Diagonal steps carry twice the cost so a path has the same total weight
    # regardless of how many horizontal or vertical steps compensate for tempo.
    for row in costs.tolist():
        current = [float('inf')]
        for column, cost in enumerate(row):
            current.append(min(previous[column] + 2 * cost, previous[column + 1] + cost, current[-1] + cost))
        previous = current
    return previous[-1] / (len(spoken) + len(reference))


@lru_cache(maxsize=16)
def reference_frames(audio):
    return frames_for_comparison(decode_audio(audio))


def pronunciation_feedback(samples, transcript, target=None):
    text = target or transcript
    key = recording_key(text)
    if not key or len(text) > 200 or not (reference := reference_audio(key)):
        return {'status': 'no_reference'}
    audio, _, source = reference
    feedback = {'referenceText': text, 'source': source}
    if recording_key(transcript) != key:
        return {**feedback, 'status': 'words_differ'}
    try:
        spoken = frames_for_comparison(samples)
        expected = reference_frames(audio)
        distance = acoustic_distance(spoken, expected)
    except (ImportError, ValueError, OSError):
        return {**feedback, 'status': 'inconclusive'}

    ratio = len(spoken) / len(expected)
    pace = 'slower' if ratio > 1.4 else 'faster' if ratio < 1 / 1.4 else 'similar'
    # These are conservative similarity bands for a single recording. They are
    # coaching cues and have no calibration against expert Bikol correctness labels.
    status = 'close' if distance < 0.17 else 'different' if distance > 0.33 else 'inconclusive'
    if target and status != 'inconclusive':
        feedback['referenceMatch'] = round(100 * (1 - distance))
    return {**feedback, 'status': status, 'pace': pace}
