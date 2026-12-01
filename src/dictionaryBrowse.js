export const DICTIONARY_LETTERS = [...'ABCDEFGHIJKLMNOPQRSTUVWXYZ', '#'];

function sortHeadword(expression) {
  return expression.toLowerCase().normalize('NFKD').replace(/\p{M}/gu, '').replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '');
}

export function groupDictionaryEntries(entries, filter = '') {
  const groups = new Map();
  const sorted = entries.map(entry => ({ entry, headword: sortHeadword(entry.expression) }));
  sorted.sort((a, b) => a.headword < b.headword ? -1 : a.headword > b.headword ? 1 : 0);
  for (const { entry, headword } of sorted) {
    const initial = /^[a-z]/.test(headword) ? headword[0].toUpperCase() : '#';
    if (filter && initial !== filter) continue;
    if (!groups.has(initial)) groups.set(initial, []);
    groups.get(initial).push(entry);
  }
  return DICTIONARY_LETTERS.filter(letter => groups.has(letter)).map(letter => ({ letter, entries: groups.get(letter) }));
}
