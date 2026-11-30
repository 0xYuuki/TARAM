const NEGATION = new Set(['dai', 'day', 'di', 'dili', 'indi', 'bako', 'habo', 'hindi']);
const NAME_STOP_WORDS = new Set(['ako', 'si', 'ko', 'an', 'ngaran', 'po', 'tabi', 'ka', 'marhay', 'mabalos', 'salamat']);

export function replyWords(text) {
  return text.normalize('NFKD').replace(/\p{M}+/gu, '').toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
}

function nameWords(words) {
  return words.length >= 1 && words.length <= 3 && words.every(word => (
    /^\p{L}{2,25}$/u.test(word) && !NAME_STOP_WORDS.has(word) && !NEGATION.has(word)
  ));
}

function fits(words, pattern) {
  if (pattern.endsWith(' {name}')) {
    const prefix = replyWords(pattern.slice(0, -7));
    return prefix.every((word, index) => words[index] === word) && nameWords(words.slice(prefix.length));
  }
  const target = replyWords(pattern);
  return words.length === target.length && target.every((word, index) => words[index] === word);
}

function oneEdit(left, right) {
  if (Math.abs(left.length - right.length) > 1) return false;
  if (left.length > right.length) return oneEdit(right, left);
  let i = 0;
  while (i < left.length && left[i] === right[i]) i += 1;
  if (left.length < right.length) return left.slice(i) === right.slice(i + 1);
  return left.slice(i + 1) === right.slice(i + 1)
    || (left[i] === right[i + 1] && left[i + 1] === right[i] && left.slice(i + 2) === right.slice(i + 2));
}

export function exactReply(turn, text) {
  return fits(replyWords(text), turn.patterns[0]) ? 'next' : 'hint';
}

export function matchReply(turn, text) {
  const words = replyWords(text);
  if (!words.length || words.length > 14) return 'hint';
  if (words.some(word => NEGATION.has(word) || turn.conflicts.includes(word))) return 'hint';
  if (turn.patterns.some(pattern => fits(words, pattern))) return 'next';

  const missing = turn.required.filter(word => !words.includes(word));
  if (missing.length === 1 && missing[0].length >= 3
      && words.some(word => word.length >= 3 && !turn.required.includes(word) && oneEdit(word, missing[0]))) {
    return 'clarify';
  }
  if (missing.length === 0 && !turn.patterns[0].endsWith('{name}') && words.length > 1) {
    return 'clarify';
  }
  return 'hint';
}
