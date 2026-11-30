import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CORPUS, getLesson, TRACKS } from '../src/corpus.js';
import { addAttempt, acknowledge, createProgress, pendingAttempts } from '../src/progress.js';
import { createTutor } from '../src/tutor.js';

const corpus = {
  ...CORPUS,
  entries: CORPUS.entries.map(entry => ({
    ...entry,
    status: 'published',
    aliases: entry.id === 'naga-morning' ? ['example naga form'] : [],
  })),
};

test('the prototype includes one lesson for each track and keeps its entries marked draft', () => {
  for (const track of TRACKS) {
    const lesson = getLesson(track.id);
    assert.equal(lesson.cards.length, 3);
    assert.ok(lesson.cards.every(card => card.trackId === track.id && card.status === 'draft'));
  }
  assert.equal(createTutor(CORPUS).ask('good morning', 'naga').kind, 'missing');
});

test('direct and cross-track prompts return only the requested track’s published entry', () => {
  const tutor = createTutor(corpus);
  assert.equal(tutor.ask('How do I say GOOD MORNING?', 'canaman').entry.id, 'canaman-morning');
  assert.equal(tutor.ask('example naga form', 'partido').entry.id, 'partido-morning');
  assert.equal(tutor.ask('thanksxyz', 'canaman').kind, 'unsupported');
});

test('uses context to resolve ambiguity and distinguishes missing entries from unknown queries', () => {
  const tutor = createTutor(corpus);
  assert.equal(tutor.ask('Excuse me', 'canaman').kind, 'clarify');
  assert.equal(tutor.ask('Excuse me', 'canaman', 'apology').entry.id, 'canaman-apology');
  assert.equal(tutor.ask('Excuse me', 'canaman', 'attention').kind, 'missing');
  assert.equal(tutor.ask('where is the market?', 'naga').kind, 'missing');
  assert.equal(tutor.ask('unrelated query', 'naga').kind, 'unsupported');
});

test('an interrupted or repeated progress sync keeps each attempt and review once', () => {
  const attempt = { id: 'a1', completedAt: '2026-11-30T00:00:00.000Z' };
  const state = addAttempt(createProgress(), attempt, [{ id: 'naga-morning', correct: false }]);
  assert.equal(addAttempt(state, attempt, []), state);
  assert.equal(state.reviews['naga-morning'].dueAt, Date.parse(attempt.completedAt) + 600000);
  assert.deepEqual(pendingAttempts(state), [attempt]);
  assert.deepEqual(pendingAttempts(acknowledge(state, ['a1', 'unknown'])), []);
});
