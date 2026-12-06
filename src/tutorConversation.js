import { CORPUS } from './corpus.js';
import { NAGA_MEETING } from './guidedProgress.js';
import { matchReply, replyWords } from './roleplayMatcher.js';
import { createTutor } from './tutor.js';

const tutor = createTutor(CORPUS, { includeDrafts: true });
const exampleRequests = new Set(NAGA_MEETING.tutor.exampleRequests.map(text => replyWords(text).join(' ')));
const [greeting, introduction, checkIn] = NAGA_MEETING.turns;
const lookupPrefixes = NAGA_MEETING.tutor.lookupPrefixes.map(text => replyWords(text).join(' ')).sort((a, b) => b.length - a.length);
const lookupSuffixes = NAGA_MEETING.tutor.lookupSuffixes.map(text => replyWords(text).join(' '));
const checkInWords = replyWords(checkIn.prompt).join(' ');

export const lessonCards = new Map(NAGA_MEETING.cards.map(card => [card.id, card]));
const lessonAliases = new Map([...lessonCards].flatMap(([id, card]) =>
  [card.expression, ...NAGA_MEETING.tutor.aliases[id]].map(alias => [replyWords(alias).join(' '), id])));

export function isTutorRequest(message) {
  const words = replyWords(message).join(' ');
  return exampleRequests.has(words) || lookupPrefixes.some(prefix => words.startsWith(prefix + ' '));
}

export function practicePrompt(answer) {
  if (answer.kind === 'guided_answer' && !answer.question) return lessonCards.get(answer.cardId)?.expression ?? null;
  return null;
}

export function practiceResponse(message, target, feedback) {
  if (!target || isTutorRequest(message)) return null;
  const words = replyWords(message).join(' ');
  const matches = words === replyWords(target).join(' ');
  if ((!matches && feedback) || ['words_differ', 'different', 'inconclusive'].includes(feedback?.status)
    || feedback?.toneStatus === 'different') {
    return { kind: 'practice_retry' };
  }
  if (!matches) return null;
  if (feedback) return { kind: 'practice_done', question: null };
  const question = target === lessonCards.get(greeting.cardId).expression ? checkIn.prompt
    : target === lessonCards.get(checkIn.cardId).expression ? introduction.prompt : null;
  return { kind: 'practice_done', question };
}

export function voiceCoachingKey({ status, toneStatus, pace }) {
  if (status === 'words_differ') return 'voiceWordsDiffer';
  if (status === 'no_reference') return 'voiceTextMatchOnly';
  if (status === 'inconclusive') return 'voiceInconclusive';
  if (status === 'different') return 'voiceTipRepeat';
  if (toneStatus === 'different') return 'voiceTipTone';
  if (pace === 'faster') return 'voiceTipSlower';
  if (pace === 'slower') return 'voiceTipPace';
  return status === 'close' ? 'voiceClose' : 'voiceFeedbackUnavailable';
}

export function resolveTutorConcept(conceptId, trackId) {
  return tutor.resolveConcept(conceptId, trackId);
}

export async function replyToTutorMessage({ message, trackId, scenario, contextCardId, question, lookup }) {
  const words = replyWords(message).join(' ');
  if (exampleRequests.has(words)) {
    return lessonCards.has(contextCardId)
      ? { kind: 'guided_answer', cardId: contextCardId, example: true }
      : { kind: 'guided_context_needed' };
  }
  if (trackId === NAGA_MEETING.trackId) {
    if (words === checkInWords) {
      return { kind: 'guided_answer', cardId: checkIn.cardId, question: checkIn.prompt };
    }
    if (question === checkIn.prompt && matchReply(checkIn, message) === 'next') {
      return { kind: 'conversation', expression: 'Mabalos!', question: introduction.prompt };
    }
    if (question === introduction.prompt && matchReply(introduction, message) === 'next') {
      return { kind: 'conversation', expression: 'Mabalos!', complete: true };
    }
    if (greeting.patterns.includes(words)) {
      return { kind: 'guided_answer', cardId: greeting.cardId, question: checkIn.prompt };
    }
  }

  const fallback = tutor.ask(message, trackId, scenario);
  if (fallback.kind === 'clarify' && fallback.choices.length === 2
    && fallback.choices.every(choice => ['attention', 'apology'].includes(choice.id))) return fallback;

  if (lookup) {
    try {
      const result = await lookup({
        track: trackId, message, lesson_help: true, context_card_id: contextCardId,
      });
      if (['guided_answer', 'guided_example'].includes(result.kind) && lessonCards.has(result.cardId)) {
        return { kind: 'guided_answer', cardId: result.cardId, example: result.kind === 'guided_example' };
      }
      if (result.kind === 'guided_clarify' && Array.isArray(result.cardIds)) {
        const cardIds = result.cardIds.filter(id => lessonCards.has(id));
        if (cardIds.length) return { kind: 'guided_clarify', cardIds };
      }
      if (result.kind === 'guided_context_needed') return result;
      if (result.kind === 'answer' && result.entry) return { kind: 'reviewed', entry: result.entry };
      if (result.kind === 'clarify' && Array.isArray(result.choices) && result.choices.length) {
        return { kind: 'reviewedChoices', choices: result.choices };
      }
      if (result.kind === 'knowledge' && typeof result.answer === 'string') return result;
    } catch { /* Use the labeled starter tutor when the server is unavailable. */ }
  }

  if (trackId === NAGA_MEETING.trackId) {
    const prefix = lookupPrefixes.find(item => words.startsWith(item + ' '));
    const subject = prefix ? words.slice(prefix.length + 1) : words;
    const suffix = lookupSuffixes.find(item => subject.endsWith(' ' + item));
    const cardId = lessonAliases.get(words) ?? lessonAliases.get(suffix ? subject.slice(0, -suffix.length - 1) : subject)
      ?? (fallback.kind === 'answer' && lessonAliases.get(replyWords(fallback.entry.expression).join(' ')));
    if (cardId) return { kind: 'guided_answer', cardId };
  }
  return fallback;
}
