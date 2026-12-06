import * as Speech from 'expo-speech';
import { playPronunciation } from './pronunciationPlayer';
import { requestCorpus } from './reviewedCorpus';
import { API_URL } from './sync';

const narrationLanguages = { en: ['en'], tl: ['fil', 'tl'], bcl: ['bcl'] };

export function playTutorNarration(parts, language, rate, { playing, waiting, ended, failed, reportSource }) {
  let active = true;
  let stopPart;
  let timeout;
  let index = 0;
  let voice;

  function stop() {
    active = false;
    clearTimeout(timeout);
    stopPart?.();
  }

  function next() {
    if (!active) return;
    clearTimeout(timeout);
    const dispose = stopPart;
    stopPart = null;
    dispose?.();
    const part = parts[index++];
    if (!part) {
      ended();
      return;
    }

    if (part.word) {
      const query = `?text=${encodeURIComponent(part.word)}`;
      const uri = part.uri || (API_URL && `${API_URL}/v1/speech/pronunciation${query}`);
      if (!uri) {
        next();
        return;
      }
      if (!part.uri) {
        requestCorpus(`/v1/speech/pronunciation/source${query}`).then(source => {
          if (active && source.kind === 'synthetic') reportSource(source);
        }).catch(() => {});
      }
      waiting();
      timeout = setTimeout(next, 20000);
      try {
        stopPart = playPronunciation(uri, rate, { playing, waiting, ended: next, failed: next });
      } catch {
        next();
      }
      return;
    }

    const text = part.text.trim();
    if (!/[\p{L}\p{N}]/u.test(text)) {
      next();
      return;
    }
    waiting();
    timeout = setTimeout(failed, 25000);
    stopPart = () => { void Speech.stop().catch(() => {}); };
    try {
      Speech.speak(text, {
        voice: voice.identifier, language: voice.language, rate,
        onStart: () => { if (active) playing(); },
        onDone: () => { stopPart = null; next(); },
        onError: () => { if (active) failed(); },
      });
    } catch {
      failed();
    }
  }

  timeout = setTimeout(failed, 3500);
  Speech.getAvailableVoicesAsync().then(voices => {
    if (!active) return;
    const matching = voices.filter(candidate =>
      (narrationLanguages[language] ?? narrationLanguages.en).includes(candidate.language.toLowerCase().split(/[-_]/)[0]));
    voice = matching.find(candidate => candidate.localService) ?? matching[0];
    if (voice) next();
    else failed();
  }).catch(() => { if (active) failed(); });
  return stop;
}
