import assert from 'node:assert/strict';
import { test } from 'node:test';
import { dictionaryPageNumbers, groupDictionaryEntries } from '../src/dictionaryBrowse.js';

test('dictionary sections order headwords by their Bikol letter and keep accents in the spelling', () => {
  const entries = ['tubig', 'Áyam', '“Ága”', '2026 na taon', 'aki', 'ñ', 'Ága'].map((expression, id) => ({ id, expression }));
  assert.deepEqual(groupDictionaryEntries(entries).map(section => section.letter), ['A', 'N', 'T', '#']);
  assert.deepEqual(groupDictionaryEntries(entries, 'A')[0].entries.map(item => item.expression), ['“Ága”', 'Ága', 'aki', 'Áyam']);
  assert.deepEqual(groupDictionaryEntries(entries, '#')[0].entries.map(item => item.expression), ['2026 na taon']);
  assert.deepEqual(groupDictionaryEntries(entries, 'Z'), []);
});

test('numbered pages show nearby pages and keep the first and last reachable', () => {
  assert.deepEqual(dictionaryPageNumbers(1, 0), []);
  assert.deepEqual(dictionaryPageNumbers(2, 4), [1, 2, 3, 4]);
  assert.deepEqual(dictionaryPageNumbers(1, 142), [1, 2, 3, 'later', 142]);
  assert.deepEqual(dictionaryPageNumbers(72, 142), [1, 'earlier', 72, 'later', 142]);
  assert.deepEqual(dictionaryPageNumbers(142, 142), [1, 'earlier', 140, 141, 142]);
});
