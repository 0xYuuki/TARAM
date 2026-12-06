import assert from 'node:assert/strict';
import test from 'node:test';
import { practicePrompt, practiceResponse, replyToTutorMessage, voiceCoachingKey } from '../src/tutorConversation.js';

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

test('a goodmorning request offers a practice target even without a server', async () => {
  const reply = await replyToTutorMessage({ trackId: 'naga', message: 'How to say goodmorning?' });
  assert.equal(reply.cardId, 'naga-meeting-greeting');
  assert.equal(practicePrompt(reply), 'Marhay na aga');
  assert.equal(practicePrompt(await replyToTutorMessage({ trackId: 'naga', message: 'Marhay na aga!' })), null);
});

test('phrase attempts continue, retry, or give way to a new question', () => {
  const target = 'Marhay na aga';
  assert.deepEqual(practiceResponse('Marháy na aga!', target, { status: 'close', referenceMatch: 86 }),
    { kind: 'practice_done', question: null });
  assert.equal(practiceResponse(target, target, null).question, 'Kumusta ka?');
  assert.equal(practiceResponse(target, target, { status: 'no_reference' }).kind, 'practice_done');
  for (const feedback of [{ status: 'inconclusive' }, { status: 'different' }, { status: 'words_differ' },
    { status: 'close', toneStatus: 'different' }]) {
    const response = practiceResponse(target, target, feedback);
    assert.equal(response.kind, 'practice_retry');
    assert.equal(practicePrompt(response), null);
  }
  assert.equal(practiceResponse('Marhay na hapon', target, { status: 'no_reference' }).kind, 'practice_retry');
  assert.equal(practiceResponse('How do you say thank you?', target, { status: 'words_differ' }), null);
});

test('coaching gives specific tone guidance and distinguishes transcription from sound', () => {
  assert.equal(voiceCoachingKey({ status: 'close', toneStatus: 'close' }), 'voiceClose');
  assert.equal(voiceCoachingKey({ status: 'close', toneStatus: 'different', pace: 'faster' }), 'voiceTipTone');
  assert.equal(voiceCoachingKey({ status: 'close', pace: 'faster' }), 'voiceTipSlower');
  assert.equal(voiceCoachingKey({ status: 'words_differ' }), 'voiceWordsDiffer');
  assert.equal(voiceCoachingKey({ status: 'no_reference' }), 'voiceTextMatchOnly');
});
