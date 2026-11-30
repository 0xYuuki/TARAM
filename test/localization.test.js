import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CORPUS } from '../src/corpus.js';
import { createTranslator, LANGUAGES, MESSAGES } from '../src/localization.js';
import { restoreProgress } from '../src/progress.js';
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
  assert.equal(createTranslator('tl')('lessonScore', { correct: 0, total: 3, track: 'Naga' }), '0 sa 3 ang tama · Naga');
  assert.equal(createTranslator('bcl')('appLanguage'), 'Tataramon kan app');
});

test('profiles keep their language, track, and progress and migrate older saves to English', () => {
  const existing = { trackId: 'partido', offline: ['partido'], attempts: [{ id: 'example' }] };
  assert.equal(restoreProgress(existing).appLanguage, 'en');
  assert.equal(restoreProgress({ appLanguage: 'unsupported' }).appLanguage, 'en');
  const restored = restoreProgress(JSON.parse(JSON.stringify({ ...existing, appLanguage: 'bcl' })));
  assert.equal(restored.appLanguage, 'bcl');
  assert.equal(restored.trackId, existing.trackId);
  assert.deepEqual(restored.offline, ['partido-first-greetings']);
  assert.deepEqual(restored.attempts, existing.attempts);
});

test('the tutor choice persists independently of track and language, with Bulan as the fallback', () => {
  const existing = { trackId: 'partido', appLanguage: 'tl' };
  assert.equal(restoreProgress(existing).tutorId, 'bulan');
  assert.equal(restoreProgress({ ...existing, tutorId: 'unknown' }).tutorId, 'bulan');
  const restored = restoreProgress(JSON.parse(JSON.stringify({ ...existing, tutorId: 'haliya' })));
  assert.equal(restored.tutorId, 'haliya');
  assert.equal(restored.trackId, 'partido');
  assert.equal(restored.appLanguage, 'tl');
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
