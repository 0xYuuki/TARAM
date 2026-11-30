import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createGuidedSession, finishListening, finishQuizQuestion, finishTurn, guidedReviewResults, NAGA_MEETING } from '../src/guidedProgress.js';
import { restoreProgress } from '../src/progress.js';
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
  assert.deepEqual(guidedReviewResults(quiz.quiz, turns).map(item => item.correct), [false, false, false]);
});
