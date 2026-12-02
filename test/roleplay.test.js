import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createGuidedSession, finishListening, finishQuizQuestion, finishTurn, guidedReviewResults, NAGA_MEETING } from '../src/guidedProgress.js';
import { addAttempt, compareReviewPriority, planCourseReviews, recordGuidedRetry, restoreProgress } from '../src/progress.js';
import { exactReply, matchReply } from '../src/roleplayMatcher.js';

test('matching uses the turn goal, permits listed variants, and checks ambiguity and negation', () => {
  const [greeting, introduction, response] = NAGA_MEETING.turns;
  assert.equal(matchReply(greeting, '  MARHÁY NA AGA, TABI! '), 'next');
  assert.equal(exactReply(greeting, 'Marhay na aga tabi'), 'hint');
  assert.equal(matchReply(introduction, 'An ngaran ko si Lea.'), 'next');
  assert.equal(matchReply(introduction, 'Ako si'), 'hint');
  assert.equal(matchReply(introduction, 'Dai ako si Mira'), 'hint');
  assert.equal(matchReply(response, 'Marhay man ako'), 'next');
  assert.equal(matchReply(response, 'Marhay na aga'), 'hint');
  assert.equal(matchReply(greeting, 'Marhay na aag'), 'clarify');
  assert.equal(matchReply(greeting, 'Marhay na banggi'), 'hint');
});

test('guided review prioritizes repeated mistakes and keeps immediate retries separate from the due timer', () => {
  const [greeting, introduction, response] = NAGA_MEETING.cards;
  const quiz = [{ id: greeting.id, correct: false }, { id: introduction.id, correct: true }, { id: response.id, correct: true }];
  const turns = [
    { cardId: greeting.id, completed: true, needsReview: true, mistakes: 2 },
    { cardId: introduction.id, completed: true, needsReview: true, mistakes: 0 },
    { cardId: response.id, completed: true, needsReview: false, mistakes: 0 },
  ];
  const outcomes = guidedReviewResults(quiz, turns);
  assert.deepEqual(outcomes.map(item => item.misses), [3, 0, 0]);
  const retryCardIds = outcomes.filter(item => !item.correct).sort(compareReviewPriority).map(item => item.id);
  assert.deepEqual(retryCardIds, [greeting.id, introduction.id]);
  const initial = restoreProgress({ guidedResults: { sample: { retryCardIds } } });
  const state = addAttempt(initial, { id: 'sample', completedAt: new Date(0).toISOString() }, outcomes);
  const reviewAt = 10 * 60 * 1000;
  assert.deepEqual(planCourseReviews(NAGA_MEETING.cards, state.reviews, reviewAt - 1), { due: [], nextDueAt: reviewAt });
  assert.deepEqual(planCourseReviews([response, introduction, greeting], state.reviews, reviewAt).due, [greeting, introduction]);

  const updated = recordGuidedRetry(state, 'sample', greeting.id, true, 3000);
  assert.deepEqual(updated.guidedResults.sample.retryCardIds, [introduction.id]);
  assert.equal(updated.reviews[greeting.id].streak, 1);
  assert.equal(updated.reviews[greeting.id].misses, 0);
  assert.equal(recordGuidedRetry(updated, 'sample', greeting.id, false), updated);
  const finished = recordGuidedRetry(updated, 'sample', introduction.id, false, 3000);
  assert.deepEqual(finished.guidedResults.sample.retryCardIds, []);
  assert.equal(finished.reviews[introduction.id].dueAt, reviewAt + 3000);
  assert.equal(finished.reviews[introduction.id].misses, 1);
  assert.equal(finished.attempts.length, 1);
});

test('a saved guided checkpoint survives reload and retains skipped and assisted review results', () => {
  const lesson = NAGA_MEETING;
  const initial = createGuidedSession('sample');
  const listening = { ...initial, phase: 'listening', choice: lesson.listening.choices[0] };
  const quiz = lesson.cards.reduce((current, card) => finishQuizQuestion({ ...current, choice: card.id }), finishListening(listening));
  assert.equal(quiz.phase, 'roleplay');
  const firstTurn = finishTurn({ ...quiz, assisted: true }, true);
  const saved = { ...quiz, step: 1, turns: firstTurn };
  assert.deepEqual(restoreProgress({ guidedSession: JSON.parse(JSON.stringify(saved)) }).guidedSession, saved);
  assert.equal(restoreProgress({ guidedSession: { ...saved, version: 'obsolete' } }).guidedSession, null);
  assert.equal(restoreProgress({ guidedSession: { ...saved, step: 7 } }).guidedSession, null);
  const skipped = finishTurn(saved, false);
  const turns = finishTurn({ ...saved, step: 2, turns: skipped }, true);
  assert.deepEqual(turns.map(turn => turn.completed), [true, false, true]);
  const review = guidedReviewResults(quiz.quiz, turns);
  assert.deepEqual(review.map(item => item.correct), [false, false, false, true]);
  assert.equal(review[0].id, lesson.listening.reviewCardId);
  const legacyQuiz = [{ ...quiz.quiz[0], id: 'naga-meeting-response' }, ...quiz.quiz.slice(1)];
  assert.deepEqual(guidedReviewResults(legacyQuiz, turns), review);
});
