import assert from 'node:assert/strict';
import test from 'node:test';
import { replyToTutorMessage } from '../src/tutorConversation.js';

test('the tutor answers a Bikol check-in and can give an example as the next chat turn', async () => {
  const greeting = await replyToTutorMessage({ trackId: 'naga', message: 'Kumusta ka?' });
  assert.deepEqual(greeting, { kind: 'guided_answer', cardId: 'naga-meeting-response', question: 'Kumusta ka?' });
  const followUp = await replyToTutorMessage({
    trackId: 'naga', message: 'Show me an example', contextCardId: greeting.cardId,
  });
  assert.deepEqual(followUp, { kind: 'guided_answer', cardId: greeting.cardId, example: true });
  assert.equal((await replyToTutorMessage({
    trackId: 'naga', message: 'Show me an example',
  })).kind, 'guided_context_needed');
});

test('Bikol greetings lead to a check-in and then an introduction', async () => {
  const greeting = await replyToTutorMessage({ trackId: 'naga', message: 'Marhay na aga tabi' });
  assert.equal(greeting.question, 'Kumusta ka?');
  const checkIn = await replyToTutorMessage({ trackId: 'naga', message: 'Marhay man, mabalos', question: greeting.question });
  assert.deepEqual(checkIn, { kind: 'conversation', expression: 'Mabalos!', question: 'Ano an ngaran mo?' });
  const introduction = await replyToTutorMessage({ trackId: 'naga', message: 'Ako si Maya.', question: checkIn.question });
  assert.deepEqual(introduction, { kind: 'conversation', expression: 'Mabalos!', complete: true });
});

test('chat requests carry lesson context and display the sources returned by the tutor', async () => {
  const entry = { expression: 'tubig', meaning: 'water', sources: [{ title: 'Bikol Dictionary' }] };
  const reply = await replyToTutorMessage({
    trackId: 'naga', message: 'What is tubig?', contextCardId: 'naga-meeting-greeting',
    lookup: async payload => {
      assert.deepEqual(payload, {
        track: 'naga', message: 'What is tubig?', lesson_help: true, context_card_id: 'naga-meeting-greeting',
      });
      return { kind: 'answer', entry };
    },
  });
  assert.deepEqual(reply, { kind: 'reviewed', entry });
});

test('chat falls back to lesson phrases without inventing an answer when lookup fails', async () => {
  const lookup = async () => { throw new Error('offline'); };
  assert.equal((await replyToTutorMessage({ trackId: 'naga', message: 'Good morning', lookup })).cardId,
    'naga-meeting-greeting');
  assert.equal((await replyToTutorMessage({ trackId: 'naga', message: 'zzzz', lookup })).kind, 'unsupported');
});
