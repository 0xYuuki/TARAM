import assert from 'node:assert/strict';
import fixtures from '../test/fixtures/roleplay-evaluation.json' with { type: 'json' };
import { NAGA_MEETING } from '../src/guidedProgress.js';
import { exactReply, matchReply } from '../src/roleplayMatcher.js';

const outcomes = ['next', 'clarify', 'hint'];
const cases = NAGA_MEETING.turns.flatMap(turn => fixtures[turn.id].map(([text, expected]) => ({ turn, text, expected })));

function evaluate(match) {
  let correct = 0;
  let falseAdvances = 0;
  let missedAdvances = 0;
  const confusion = Object.fromEntries(outcomes.map(label => [label, Object.fromEntries(outcomes.map(outcome => [outcome, 0]))]));
  for (const { turn, text, expected } of cases) {
    const actual = match(turn, text);
    assert.ok(outcomes.includes(expected) && outcomes.includes(actual));
    confusion[expected][actual] += 1;
    correct += Number(actual === expected);
    falseAdvances += Number(expected !== 'next' && actual === 'next');
    missedAdvances += Number(expected === 'next' && actual !== 'next');
  }
  return { correct, accuracy: Number((correct / cases.length).toFixed(4)), falseAdvances, missedAdvances, confusion };
}

console.log(JSON.stringify({
  cases: cases.length,
  exactMatch: evaluate(exactReply),
  taram: evaluate(matchReply),
}, null, 2));
