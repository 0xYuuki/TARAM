import { useEffect, useState } from 'react';
import { readCorpusCache, writeCorpusCache } from './storage';
import { API_URL } from './sync';

export function cardMeaning(t, card) {
  if (card.meaningKey) return t(card.meaningKey);
  return card.conceptId ? t(`concept.${card.conceptId}`) : card.meaning;
}

const empty = [];

export async function requestCorpus(path, options, timeoutMs = 6000) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(`${API_URL}${path}`, { ...options, signal: controller.signal });
    if (!response.ok) throw new Error(`Corpus request failed (${response.status})`);
    return await response.json();
  } finally {
    clearTimeout(timeout);
  }
}

function reviewedLessons(data, track, cached) {
  return data.lessons.map(lesson => ({
    ...lesson,
    track,
    unitId: lesson.id,
    icon: 'book-open',
    cached,
    cards: lesson.cards.map(card => ({ ...card, id: `${track.id}-review-${card.id}` })),
  }));
}

export function useReviewedLessons(track) {
  const [result, setResult] = useState(null);
  useEffect(() => {
    if (!API_URL) return;
    let active = true;
    const key = `${API_URL}:${track.id}`;
    const show = (data, cached) => {
      if (active && Array.isArray(data?.lessons)) setResult({ trackId: track.id, lessons: reviewedLessons(data, track, cached) });
    };
    async function load() {
      try { show(await readCorpusCache(key), true); } catch { /* The bundled lessons remain available. */ }
      if (!active) return;
      try {
        const data = await requestCorpus(`/v1/corpus/lessons?track=${track.id}`);
        if (!Array.isArray(data.lessons)) throw new Error('Invalid lesson catalog');
        if (!active) return;
        try {
          await writeCorpusCache(key, data);
          show(data, true);
        } catch {
          show(data, false);
        }
      } catch { /* Keep the last cached reviewed lessons during outages. */ }
    }
    void load();
    return () => { active = false; };
  }, [track]);
  return result?.trackId === track.id ? result.lessons : empty;
}
