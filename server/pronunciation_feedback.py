import unicodedata
from functools import lru_cache

from .pronunciation_api import recording_key, reference_audio
from .speech import RATE, decode_audio, distance, evaluation_text


FRAME_WIDTH = 400
FRAME_HOP = 320
PITCH_WINDOW = 1024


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

    frames = np.lib.stride_tricks.sliding_window_view(samples, FRAME_WIDTH)[::FRAME_HOP]
    rms = np.sqrt(np.mean(frames ** 2, axis=1))
    signal = np.flatnonzero(rms >= max(0.001, np.max(rms) * 0.08))
    if len(signal) < 5 or signal[-1] - signal[0] >= 400:
        raise ValueError('Comparison requires a short clip with audible speech')
    start, end = signal[0], signal[-1]
    frames = frames[start:end + 1]
    trimmed = samples[start * FRAME_HOP:end * FRAME_HOP + FRAME_WIDTH]
    filters, cepstrum = acoustic_basis()
    power = np.abs(np.fft.rfft(frames * np.hanning(FRAME_WIDTH), n=512)) ** 2
    features = np.log(np.maximum(power @ filters, 1e-9)) @ cepstrum
    # Remove the average spectral shape and normalize energy so microphone gain and
    # some differences between speakers contribute less to the comparison.
    features -= features.mean(axis=0)
    features /= np.maximum(np.linalg.norm(features, axis=1, keepdims=True), 1e-9)
    return features, trimmed


def acoustic_alignment(spoken, reference):
    import numpy as np

    costs = (1 - (spoken @ reference.T).clip(-1, 1)) / 2
    previous = [0.0] + [float('inf')] * len(reference)
    directions = np.empty(costs.shape, dtype=np.uint8)
    # Diagonal steps carry twice the cost so a path has the same total weight
    # regardless of how many horizontal or vertical steps compensate for tempo.
    for index, row in enumerate(costs.tolist()):
        current = [float('inf')]
        for column, cost in enumerate(row):
            diagonal = previous[column] + 2 * cost
            up = previous[column + 1] + cost
            left = current[-1] + cost
            if diagonal <= min(up, left):
                current.append(diagonal)
                directions[index, column] = 0
            elif up <= left:
                current.append(up)
                directions[index, column] = 1
            else:
                current.append(left)
                directions[index, column] = 2
        previous = current
    row, column = len(spoken) - 1, len(reference) - 1
    path = []
    while row >= 0 and column >= 0:
        path.append((row, column))
        step = directions[row, column]
        row -= step != 2
        column -= step != 1
    return previous[-1] / (len(spoken) + len(reference)), path[::-1]


def pitch_contour(samples, frame_count):
    import librosa
    import numpy as np

    # The pYIN frames use the same centers as the acoustic alignment frames.
    padded = np.pad(samples, (FRAME_HOP - FRAME_WIDTH // 2, 0))
    hz, voiced, probability = librosa.pyin(padded, sr=RATE, frame_length=PITCH_WINDOW, hop_length=FRAME_HOP,
                                           fmin=65, fmax=650, resolution=0.2)
    hz, voiced, probability = (values[1:frame_count + 1] for values in (hz, voiced, probability))
    candidates = np.flatnonzero(voiced & np.isfinite(hz) & (hz > 0) & (probability >= 0.15))
    windows = np.lib.stride_tricks.sliding_window_view(np.pad(padded, PITCH_WINDOW // 2), PITCH_WINDOW)
    reliable = []
    # Confirm periodicity at the estimated lag. pYIN's voicing probability alone
    # can be low even in usable speech because it sums over candidate thresholds.
    for index in candidates:
        window = windows[(index + 1) * FRAME_HOP]
        lag = round(RATE / hz[index])
        leading = window[:-lag] - window[:-lag].mean()
        trailing = window[lag:] - window[lag:].mean()
        energy = float(np.linalg.norm(leading) * np.linalg.norm(trailing))
        if energy > 0 and float(leading @ trailing) / energy >= 0.55:
            reliable.append(index)
    contour = np.full(frame_count, np.nan)
    if reliable:
        semitones = 12 * np.log2(hz[reliable])
        contour[reliable] = semitones - np.median(semitones)
    return contour


def tone_feedback(spoken, reference, alignment):
    import numpy as np

    pairs = np.asarray(alignment)
    spoken_indices, reference_indices = pairs.T
    valid = np.isfinite(spoken[spoken_indices]) & np.isfinite(reference[reference_indices])
    supported_spoken = np.unique(spoken_indices[valid])
    supported_reference = np.unique(reference_indices[valid])
    # Repeated alignment steps cannot count as additional voiced frames.
    if (len(supported_spoken) < max(10, np.isfinite(spoken).sum() / 2)
            or len(supported_reference) < max(10, np.isfinite(reference).sum() / 2)):
        return {'toneStatus': 'unavailable'}
    differences = np.abs(spoken[spoken_indices[valid]] - reference[reference_indices[valid]])
    # Give every voiced reference frame one vote, even when the learner stretches a sound.
    error = float(np.mean([np.median(differences[reference_indices[valid] == index]) for index in supported_reference]))
    status = 'close' if error <= 1.5 else 'different' if error >= 2.5 else 'inconclusive'
    return {'toneMatch': round(100 * max(0, 1 - error / 5)), 'toneStatus': status}


@lru_cache(maxsize=16)
def reference_frames(audio):
    return frames_for_comparison(decode_audio(audio))


@lru_cache(maxsize=16)
def reference_contour(audio):
    frames, samples = reference_frames(audio)
    return pitch_contour(samples, len(frames))


def words_heard(text):
    plain = ''.join(char for char in unicodedata.normalize('NFD', text) if not unicodedata.combining(char))
    return evaluation_text(plain).split()


def pronunciation_feedback(samples, transcript, target=None):
    text = target or transcript
    key = recording_key(text)
    feedback = {}
    if target and (expected_words := words_heard(target)):
        edits = distance(expected_words, words_heard(transcript))
        feedback = {'referenceText': target, 'wordsMatch': round(100 * max(0, 1 - edits / len(expected_words)))}
    reference = reference_audio(key) if key and len(text) <= 200 else None
    if reference:
        audio, _, source = reference
        feedback.update(referenceText=text, source=source)
    if target and feedback.get('wordsMatch', 0) < 100:
        return {**feedback, 'status': 'words_differ', 'toneStatus': 'unavailable'}
    if not reference:
        return {**feedback, 'status': 'no_reference', 'toneStatus': 'unavailable'}
    try:
        spoken, trimmed = frames_for_comparison(samples)
        expected, _ = reference_frames(audio)
        sound_distance, alignment = acoustic_alignment(spoken, expected)
    except (ImportError, ValueError, OSError):
        return {**feedback, 'status': 'inconclusive', 'toneStatus': 'unavailable'}

    ratio = len(spoken) / len(expected)
    pace = 'slower' if ratio > 1.4 else 'faster' if ratio < 1 / 1.4 else 'similar'
    # These are conservative similarity bands for a single recording. They are
    # coaching cues and have no calibration against expert Bikol correctness labels.
    status = 'close' if sound_distance < 0.17 else 'different' if sound_distance > 0.33 else 'inconclusive'
    if status != 'inconclusive':
        feedback['referenceMatch'] = round(100 * (1 - sound_distance))
    try:
        tone = tone_feedback(pitch_contour(trimmed, len(spoken)), reference_contour(audio), alignment)
    except (ImportError, ValueError, RuntimeError, OSError):
        tone = {'toneStatus': 'unavailable'}
    return {**feedback, 'status': status, 'pace': pace, **tone}
