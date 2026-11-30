import scenario from './data/naga-meeting.json' with { type: 'json' };

export const NAGA_MEETING = scenario;

export function createGuidedSession(id) {
  return { id, version: scenario.version, phase: 'study', step: 0, quiz: [], turns: [], choice: null, feedback: null, assisted: false };
}

export function restoreGuidedSession(session) {
  if (!session || session.version !== scenario.version || typeof session.id !== 'string'
      || !['study', 'listening', 'quiz', 'roleplay'].includes(session.phase)
      || !Number.isInteger(session.step) || session.step < 0 || !Array.isArray(session.quiz) || !Array.isArray(session.turns)) return null;
  const { phase, step, quiz, turns } = session;
  const counts = { study: scenario.cards.length, listening: 1, quiz: scenario.cards.length, roleplay: scenario.turns.length };
  const quizCount = { study: 0, listening: 0, quiz: 1 + step, roleplay: 1 + scenario.cards.length };
  if (step >= counts[phase] || quiz.length !== quizCount[phase] || turns.length !== (phase === 'roleplay' ? step : 0)) return null;
  return session;
}

export function finishListening(session) {
  return { ...session, phase: 'quiz', step: 0, choice: null,
    quiz: [{ id: scenario.listening.reviewCardId, correct: session.choice === scenario.listening.answer }] };
}

export function finishQuizQuestion(session) {
  const card = scenario.cards[session.step];
  const quiz = [...session.quiz, { id: card.id, correct: session.choice === card.id }];
  return { ...session, quiz, choice: null,
    ...(quiz.length > scenario.cards.length ? { phase: 'roleplay', step: 0 } : { step: session.step + 1 }) };
}

export function finishTurn(session, completed) {
  const turn = scenario.turns[session.step];
  return [...session.turns, { id: turn.id, cardId: turn.cardId, completed, needsReview: !completed || session.assisted }];
}

export function guidedReviewResults(quiz, turns) {
  const byCard = new Map();
  const results = [...quiz, ...turns.map(turn => ({ id: turn.cardId, correct: !turn.needsReview }))];
  for (const { id, correct } of results) byCard.set(id, (byCard.get(id) ?? true) && correct);
  return [...byCard].map(([id, correct]) => ({ id, correct }));
}
