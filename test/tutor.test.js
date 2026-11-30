import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CORPUS, getLesson, resolveLessonId, TRACKS, UNITS } from '../src/corpus.js';
import { createTranslator, LANGUAGES } from '../src/localization.js';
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

test('the prototype includes three lessons for each track and keeps its entries marked draft', () => {
  for (const track of TRACKS) {
    const lessons = UNITS.map(unit => getLesson(track.id, unit.id));
    assert.deepEqual(lessons.map(lesson => lesson.cards.length), [3, 6, 6]);
    assert.equal(new Set(lessons.flatMap(lesson => lesson.cards.map(card => card.id))).size, 15);
    for (const lesson of lessons) {
      assert.equal(resolveLessonId(lesson.id).track.id, track.id);
      assert.ok(lesson.cards.every(card => card.trackId === track.id && card.status === 'draft'));
      for (const { id } of LANGUAGES) {
        const t = createTranslator(id);
        assert.notEqual(t(lesson.titleKey), lesson.titleKey);
        assert.ok(lesson.cards.every(card => t(`concept.${card.conceptId}`) !== `concept.${card.conceptId}`));
      }
    }
  }
  assert.equal(createTutor(CORPUS).ask('good morning', 'naga').kind, 'missing');
});

test('the tutor finds added vocabulary by meaning and accented source spelling', () => {
  const tutor = createTutor(CORPUS, { includeDrafts: true });
  assert.equal(tutor.ask('How do you say key?', 'canaman').entry.id, 'canaman-key');
  assert.equal(tutor.ask('Ano ang pusa sa Bikol?', 'naga').entry.expression, 'ikos');
  assert.equal(tutor.ask('haróng', 'partido').entry.id, 'partido-house');
  assert.equal(tutor.ask('cooked rice', 'naga').entry.expression, 'maluto');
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
