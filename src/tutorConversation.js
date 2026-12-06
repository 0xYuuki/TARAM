import { CORPUS } from './corpus.js';
import { NAGA_MEETING } from './guidedProgress.js';
import { matchReply, replyWords } from './roleplayMatcher.js';
import { createTutor } from './tutor.js';

const tutor = createTutor(CORPUS, { includeDrafts: true });
const exampleRequests = new Set(NAGA_MEETING.tutor.exampleRequests.map(text => replyWords(text).join(' ')));
const [greeting, introduction, checkIn] = NAGA_MEETING.turns;

export const lessonCards = new Map(NAGA_MEETING.cards.map(card => [card.id, card]));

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
    if (words === replyWords(checkIn.prompt).join(' ')) {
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

  const card = trackId === NAGA_MEETING.trackId && fallback.kind === 'answer'
    && NAGA_MEETING.cards.find(item => item.expression === fallback.entry.expression);
  return card ? { kind: 'guided_answer', cardId: card.id } : fallback;
}
