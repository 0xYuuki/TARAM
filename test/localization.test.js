import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CORPUS, courseLessonId } from '../src/corpus.js';
import { createTranslator, LANGUAGES, MESSAGES } from '../src/localization.js';
import { courseReview, recordReview, restoreProgress } from '../src/progress.js';
import { createTutor } from '../src/tutor.js';

test('each language covers the interface keys and keeps their interpolation values', () => {
  const templateKeys = Object.keys(MESSAGES.en).sort();
  const placeholders = message => (message.match(/\{\w+\}/g) ?? []).sort();
  for (const { id } of LANGUAGES) {
    const messages = MESSAGES[id];
    assert.deepEqual(Object.keys(messages).sort(), templateKeys);
    for (const key of templateKeys) {
      assert.deepEqual(placeholders(messages[key]), placeholders(MESSAGES.en[key]), `${id}: ${key}`);
    }
  }
  assert.equal(createTranslator('tl')('lessonScore', { correct: 0, total: 3 }), '0 sa 3 ang tama');
  assert.equal(createTranslator('bcl')('appLanguage'), 'Tataramon kan app');
});

test('profiles keep their language, track, and progress and migrate older saves to English', () => {
  const existing = { trackId: 'partido', tutorId: 'haliya', offline: ['partido'], attempts: [{ id: 'example' }] };
  assert.equal(restoreProgress(existing).appLanguage, 'en');
  assert.equal(restoreProgress({ appLanguage: 'unsupported' }).appLanguage, 'en');
  const restored = restoreProgress(JSON.parse(JSON.stringify({ ...existing, appLanguage: 'bcl' })));
  assert.equal(restored.appLanguage, 'bcl');
  assert.equal(restored.trackId, existing.trackId);
  assert.deepEqual(restored.offline, ['partido-first-greetings']);
  assert.deepEqual(restored.attempts, existing.attempts);
});

test('the localized tutor prompts continue to use the selected Bikol track', () => {
  const tutor = createTutor(CORPUS, { includeDrafts: true });
  for (const { id } of LANGUAGES) {
    const t = createTranslator(id);
    assert.equal(tutor.ask(t('promptMorning'), 'partido').entry.id, 'partido-morning');
    assert.equal(tutor.ask(t('promptExcuse'), 'naga').kind, 'clarify');
    assert.equal(tutor.ask(t('promptMarket'), 'canaman').kind, 'missing');
  }
});

test('the Sentral Bikol course carries over shared lessons and review from older tracks', () => {
  assert.equal(courseLessonId('partido-first-greetings'), 'naga-first-greetings');
  assert.equal(courseLessonId('canaman-prototype-numbers'), 'naga-prototype-numbers');
  assert.equal(courseLessonId('canaman-local-lesson'), 'canaman-local-lesson');
  assert.equal(courseLessonId('naga-meeting-someone'), 'naga-meeting-someone');
  const state = restoreProgress({ reviews: { 'partido-morning': { streak: 2, dueAt: 100 } } });
  assert.equal(courseReview(state.reviews, 'naga-morning').dueAt, 100);
  const updated = recordReview(state, 'naga-morning', true, 100);
  assert.equal(courseReview(updated.reviews, 'naga-morning').streak, 3);
  assert.equal(courseReview(updated.reviews, 'naga-meeting-greeting'), undefined);
});
