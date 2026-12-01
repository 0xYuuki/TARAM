import { COURSE_TRACK, getLessonId, getTrack, TRACKS, UNITS } from './corpus.js';
import { getLanguage } from './localization.js';
import { restoreGuidedSession } from './guidedProgress.js';

const DAY = 24 * 60 * 60 * 1000;
const REVIEW_INTERVALS = [1, 3, 7, 14, 30];

export function createProgress() {
  return {
    appLanguage: getLanguage().id,
    trackId: null,
    offline: [],
    attempts: [],
    reviews: {},
    reviewedLessonTitles: {},
    guidedSession: null,
    guidedResults: {},
    acknowledged: [],
    syncToken: null,
  };
}

export function restoreProgress(stored) {
  const state = {
    ...createProgress(),
    ...stored,
    appLanguage: getLanguage(stored?.appLanguage).id,
    guidedSession: restoreGuidedSession(stored?.guidedSession),
  };
  // Older versions saved the first unit under its track ID.
  const offline = state.offline.map(id => getTrack(id) ? getLessonId(id, UNITS[0].id) : id);
  return { ...state, offline: [...new Set(offline)] };
}

export function recordReview(state, cardId, correct, now = Date.now()) {
  const previous = courseReview(state.reviews, cardId)?.streak ?? 0;
  const streak = correct ? previous + 1 : 0;
  const interval = correct ? DAY * REVIEW_INTERVALS[Math.min(streak - 1, REVIEW_INTERVALS.length - 1)] : 10 * 60 * 1000;
  return { ...state, reviews: { ...state.reviews, [cardId]: { streak, dueAt: now + interval } } };
}

export function courseReview(reviews, cardId) {
  const current = reviews[cardId];
  const prefix = `${COURSE_TRACK.id}-`;
  if (current || !cardId.startsWith(prefix) || cardId.startsWith(`${prefix}meeting-`)) return current;

  // The same bundled and imported vocabulary formerly had a separate ID per track.
  const suffix = cardId.slice(prefix.length);
  return TRACKS.map(track => reviews[`${track.id}-${suffix}`]).filter(Boolean)
    .sort((first, second) => first.dueAt - second.dueAt)[0];
}

export function addAttempt(state, attempt, results) {
  if (state.attempts.some(item => item.id === attempt.id)) return state;
  const next = { ...state, attempts: [...state.attempts, attempt] };
  const time = Date.parse(attempt.completedAt);
  return results.reduce((current, result) => recordReview(current, result.id, result.correct, time), next);
}

export function pendingAttempts(state) {
  const acknowledged = new Set(state.acknowledged);
  return state.attempts.filter(attempt => !acknowledged.has(attempt.id));
}

export function acknowledge(state, ids) {
  const local = new Set(state.attempts.map(attempt => attempt.id));
  return { ...state, acknowledged: [...new Set([...state.acknowledged, ...ids.filter(id => local.has(id))])] };
}
