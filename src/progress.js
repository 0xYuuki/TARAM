const DAY = 24 * 60 * 60 * 1000;
const REVIEW_INTERVALS = [1, 3, 7, 14, 30];

export function createProgress() {
  return { trackId: null, offline: [], attempts: [], reviews: {}, acknowledged: [], syncToken: null };
}

export function recordReview(state, cardId, correct, now = Date.now()) {
  const previous = state.reviews[cardId]?.streak ?? 0;
  const streak = correct ? previous + 1 : 0;
  const interval = correct ? DAY * REVIEW_INTERVALS[Math.min(streak - 1, REVIEW_INTERVALS.length - 1)] : 10 * 60 * 1000;
  return { ...state, reviews: { ...state.reviews, [cardId]: { streak, dueAt: now + interval } } };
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
