import React, { useEffect, useEffectEvent, useRef, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { SCENARIOS } from './corpus';
import { SourceLinks } from './Dictionary';
import { NAGA_MEETING } from './guidedProgress';
import { useText } from './languageContext';
import { TUTOR_GUIDE_IDS } from './progress';
import { requestCorpus } from './reviewedCorpus';
import { API_URL } from './sync';
import { TutorGuide } from './TutorGuide';
import {
  isTutorRequest, lessonCards, practicePrompt, practiceResponse, replyToTutorMessage, resolveTutorConcept, voiceCoachingKey,
} from './tutorConversation';
import { usePracticeRecording, useSpeechAvailable } from './usePracticeRecording';
import { Button, Icon, IconButton, palette, serif, styles } from './ui';
import { TutorSpeech, useStopWordAudio, WordAudio } from './WordAudio';

const prompts = ['promptMorning', 'promptIntroduce', 'promptWell', 'promptExcuse', 'promptMarket'];
const availableGuideIds = TUTOR_GUIDE_IDS.slice(0, 1);
const maxMessageLength = 240;
const lookup = API_URL ? payload => requestCorpus('/v1/corpus/tutor', {
  method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload),
}) : undefined;

function TutorExplanation({ script, words, language, audioDisabled }) {
  const parts = script.split(/(\{\w+\})/).filter(Boolean).map(text => {
    const key = /^\{(\w+)\}$/.exec(text)?.[1];
    return key && Object.hasOwn(words, key) ? words[key] : { text };
  });
  return <>
    <Text style={styles.body}>{parts.map((part, index) => part.word
      ? <Text key={index} style={styles.strong}>{part.word}</Text> : part.text)}</Text>
    <TutorSpeech parts={parts} language={language} disabled={audioDisabled} />
  </>;
}

const coachingKeys = {
  'naga-meeting-greeting': 'tutorCoachMorning',
  'naga-meeting-introduction': 'tutorCoachIntroduction',
  'naga-meeting-response': 'tutorCoachCheckIn',
};

function LessonTutorAnswer({ card, showExample, onExample, onPractice, audioDisabled, language, talking }) {
  const t = useText();
  const words = { phrase: { word: card.expression }, good: { word: 'Marhay' }, morning: { word: 'aga' }, linker: { word: 'na' } };

  return <>
    <View style={styles.row}>
      <Text style={[screen.phrase, styles.rowText]}>{card.expression}</Text>
      <WordAudio text={card.expression} tutorSpeech disabled={audioDisabled} />
    </View>
    {talking ? <Text style={styles.body}>{t(card.meaningKey)}</Text>
      : <TutorExplanation script={t(coachingKeys[card.id])} words={words} language={language} audioDisabled={audioDisabled} />}
    <Text style={styles.caption}>{t('tutorLessonSource', { lesson: t(NAGA_MEETING.titleKey) })}</Text>
    <View style={screen.chips}>
      <Button kind="secondary" onPress={onExample}>{t(showExample ? 'tutorHideExample' : 'tutorShowExample')}</Button>
      <Button disabled={audioDisabled} onPress={() => onPractice(card.expression)}>{t('tutorTryIt')}</Button>
    </View>
    {showExample && <View style={[styles.card, styles.row]}>
      <Text style={[styles.strong, styles.rowText]}>{card.example}</Text>
      <WordAudio text={card.example} tutorSpeech disabled={audioDisabled} />
    </View>}
  </>;
}

function DictionaryAnswer({ entry, meaning, usage, language, audioDisabled, onPractice }) {
  const t = useText();
  return <>
    <View style={styles.row}>
      <Text style={[screen.phrase, styles.rowText]}>{entry.expression}</Text>
      <WordAudio text={entry.expression} uri={entry.audioUri} tutorSpeech disabled={audioDisabled} />
    </View>
    <TutorExplanation script={[t('tutorCoachDictionary', { meaning }), usage].filter(Boolean).join(' ')}
      language={language} words={{ phrase: { word: entry.expression, uri: entry.audioUri } }} audioDisabled={audioDisabled} />
    {entry.expression.length <= 200 && <Button disabled={audioDisabled} onPress={() => onPractice(entry.expression)}>
      {t('tutorTryIt')}
    </Button>}
  </>;
}

function TutorAnswer({ answer, track, onAnswer, onPractice, audioDisabled, language }) {
  const t = useText();
  const [showLessonExample, setShowLessonExample] = useState(Boolean(answer.example));
  return (
    <View style={screen.answer} accessibilityLiveRegion="polite">
      <Text style={styles.eyebrow}>TARAM</Text>
      {answer.kind === 'conversation' && <View style={styles.row}>
        <Text style={[screen.phrase, styles.rowText]}>{answer.expression}</Text>
        <WordAudio text={answer.expression} tutorSpeech disabled={audioDisabled} />
      </View>}
      {answer.kind === 'guided_answer' && <LessonTutorAnswer key={answer.cardId} card={lessonCards.get(answer.cardId)}
        audioDisabled={audioDisabled} showExample={showLessonExample} onExample={() => setShowLessonExample(value => !value)}
        language={language} talking={Boolean(answer.question)} onPractice={onPractice} />}
      {answer.kind === 'guided_context_needed' && <Text style={styles.body}>{t('tutorChoosePhraseFirst')}</Text>}
      {answer.kind === 'guided_clarify' && <>
        <Text style={styles.strong}>{t('clarify')}</Text>
        {answer.cardIds.map(id => <Button key={id} kind="secondary" onPress={() => onAnswer({ kind: 'guided_answer', cardId: id })}>
          {t(lessonCards.get(id).meaningKey)}
        </Button>)}
      </>}
      {answer.kind === 'reviewed' && <>
        <Text style={styles.eyebrow}>{t(answer.entry.validationStatus === 'pending' ? 'importedPrototype' : 'reviewedCorpus')}</Text>
        <DictionaryAnswer entry={answer.entry} meaning={answer.entry.meaning} usage={answer.entry.usage}
          language={language} audioDisabled={audioDisabled} onPractice={onPractice} />
        <SourceLinks sources={answer.entry.sources} />
      </>}
      {answer.kind === 'reviewedChoices' && <>
        <Text style={styles.strong}>{t('clarify')}</Text>
        {answer.choices.some(entry => entry.validationStatus === 'pending') && <Text style={styles.caption}>{t('importedPrototype')}</Text>}
        {answer.choices.map(entry => <View key={entry.id} style={styles.row}>
          <Button style={styles.rowText} kind="secondary" onPress={() => onAnswer({ kind: 'reviewed', entry })}>
            {`${entry.expression} · ${entry.meaning}`}
          </Button>
          <WordAudio text={entry.expression} uri={entry.audioUri} tutorSpeech disabled={audioDisabled} />
        </View>)}
      </>}
      {answer.kind === 'knowledge' && <>
        <Text style={styles.eyebrow}>{t(answer.prototype ? 'importedPrototype' : 'reviewedCorpus')}</Text>
        <Text style={styles.body}>{answer.answer}</Text>
        <SourceLinks sources={answer.sources} />
      </>}
      {answer.kind === 'answer' && <>
        <Text style={styles.caption}>{t('sample')}</Text>
        <DictionaryAnswer entry={answer.entry} meaning={t(`concept.${answer.entry.conceptId}`)}
          usage={answer.entry.usage && t(`usage.${answer.entry.conceptId}`)} language={language}
          audioDisabled={audioDisabled} onPractice={onPractice} />
      </>}
      {answer.kind === 'clarify' && <>
        <Text style={styles.strong}>{t('clarify')}</Text>
        {answer.choices.map(choice => <Button key={choice.id} kind="secondary" onPress={() => onAnswer(resolveTutorConcept(choice.id, track.id))}>
          {t(`concept.${choice.id}`)}
        </Button>)}
      </>}
      {answer.kind === 'missing' && <Text style={styles.body}>{t('tutorMissing', {
        track: track.name, meaning: t(`concept.${answer.concept.id}`),
      })}</Text>}
      {answer.kind === 'unsupported' && <Text style={styles.body}>{t('tutorUnsupported')}</Text>}
      {answer.kind === 'practice_done' && <Text style={styles.body}>{t(answer.question ? 'tutorHeardPractice' : 'tutorAskAnother')}</Text>}
      {answer.question && <View style={styles.row}>
        <Text style={[styles.strong, styles.rowText]}>{answer.question}</Text>
        <WordAudio text={answer.question} tutorSpeech disabled={audioDisabled} />
      </View>}
      {answer.complete && <Text style={styles.body}>{t('tutorConversationComplete')}</Text>}
    </View>
  );
}

function VoiceFeedback({ feedback, language, disabled, onPractice, onKeepChatting }) {
  const t = useText();
  const { status, referenceText, source, referenceMatch, toneMatch } = feedback;
  const audio = source?.kind === 'recorded' && `${API_URL}/v1/speech/pronunciation?recorded_only=true&text=${encodeURIComponent(referenceText)}`;
  const coaching = t(voiceCoachingKey(feedback));
  const soundScored = Number.isInteger(referenceMatch);
  const toneScored = Number.isInteger(toneMatch);
  return <View style={screen.feedback} accessibilityLiveRegion="polite">
    <Text style={styles.eyebrow}>{t('voiceFeedback')}</Text>
    {(soundScored || toneScored) && <View style={screen.chips}>
      {soundScored && <Text style={styles.strong}>{t('voiceReferenceMatch', { score: referenceMatch })}</Text>}
      {toneScored && <Text style={styles.strong}>{t('voiceToneMatch', { score: toneMatch })}</Text>}
    </View>}
    {status === 'words_differ' && referenceText
      ? <TutorExplanation script={coaching} words={{ phrase: { word: referenceText, uri: audio || undefined } }}
          language={language} audioDisabled={disabled} />
      : <>
          <Text style={styles.body}>{coaching}</Text>
          <TutorSpeech parts={[{ text: coaching }]} language={language} disabled={disabled} />
        </>}
    {audio && <View style={styles.row}>
      <Text style={[styles.strong, styles.rowText]}>{t('voiceReference', { phrase: referenceText })}</Text>
      <WordAudio text={referenceText} uri={audio} reference={source} disabled={disabled}
        playLabel={t('voicePlayReference', { phrase: referenceText })} />
    </View>}
    {referenceText && <View style={screen.chips}>
      <Button kind="secondary" disabled={disabled} onPress={() => onPractice(referenceText)}>{t('voicePracticeAgain')}</Button>
      <Button kind="secondary" disabled={disabled} onPress={onKeepChatting}>{t('tutorKeepChatting')}</Button>
    </View>}
  </View>;
}

export function TutorChat({ track, guideId, onGuideChange, language }) {
  const t = useText();
  const voice = usePracticeRecording({ limitMs: 25000, silenceMs: 1500 });
  const speechAvailable = useSpeechAvailable();
  const stopWordAudio = useStopWordAudio();
  const activeGuideId = availableGuideIds.includes(guideId) ? guideId : availableGuideIds[0];
  const [draft, setDraft] = useState('');
  const [turns, setTurns] = useState([]);
  const [scenario, setScenario] = useState('general');
  const [example, setExample] = useState(null);
  const [tools, setTools] = useState(null);
  const [referenceText, setReferenceText] = useState(null);
  const revision = useRef(0);
  const sending = useRef(false);
  const scrollOnResize = useRef(false);
  const conversation = useRef(null);
  const composer = useRef(null);
  const handledUri = useRef(null);
  const recording = voice.recording;
  const voiceBusy = voice.busy || voice.recording || voice.transcribing;
  const latestReply = turns.at(-1)?.reply;
  const waiting = latestReply === null;

  useEffect(() => () => { revision.current += 1; }, []);
  useEffect(() => {
    if (!API_URL) return;
    let active = true;
    requestCorpus('/v1/corpus/tutor/example').then(({ prompt }) => {
      if (active && typeof prompt === 'string') setExample(prompt);
    }).catch(() => {});
    return () => { active = false; };
  }, []);

  function replaceReply(id, reply) {
    setTurns(previous => previous.map(turn => turn.id === id ? { ...turn, reply } : turn));
  }

  async function send(value = draft, voiceResult = null) {
    const message = value.trim().slice(0, maxMessageLength);
    if (!message || sending.current || (!voiceResult && voiceBusy)) return;
    const newRequest = isTutorRequest(message);
    const feedback = !newRequest && (referenceText || voiceResult?.source?.kind === 'recorded')
      ? voiceResult : null;

    sending.current = true;
    const id = ++revision.current;
    const contextCardId = latestReply?.kind === 'guided_answer' ? latestReply.cardId : null;
    scrollOnResize.current = true;
    setTurns(previous => [...previous.slice(-23), { id, message, reply: null, feedback, spoken: Boolean(voiceResult) }]);
    if (!voiceResult) setDraft('');
    setTools(null);
    try {
      const reply = practiceResponse(message, referenceText, feedback)
        ?? await replyToTutorMessage({ message, trackId: track.id, scenario, contextCardId, question: latestReply?.question, lookup });
      if (revision.current === id) {
        scrollOnResize.current = true;
        replaceReply(id, reply);
        setReferenceText(practicePrompt(reply));
      }
    } catch {
      if (revision.current === id) replaceReply(id, { kind: 'unsupported' });
    } finally {
      sending.current = false;
    }
  }

  async function transcribe() {
    const result = await voice.recognizeWithFeedback(referenceText);
    const text = result?.transcript.trim();
    if (!text) return;
    voice.clearTake();
    await send(text, result.feedback ?? { status: 'unavailable', referenceText });
  }

  function keepChatting() {
    setReferenceText(null);
    composer.current?.focus();
  }

  const transcribeOnStop = useEffectEvent(transcribe);
  useEffect(() => {
    if (!voice.uri) handledUri.current = null;
    if (!voice.uri || voiceBusy || handledUri.current === voice.uri) return;
    handledUri.current = voice.uri;
    void transcribeOnStop();
  }, [voice.uri, voiceBusy]);

  return (
    <View style={screen.tutor}>
      <View style={screen.guide}>
        <TutorGuide guideId={activeGuideId} />
        {availableGuideIds.length > 1 && <View style={screen.chips}>
          {availableGuideIds.map((id, index) => {
            const selected = id === activeGuideId;
            return (
              <Pressable key={id} accessibilityRole="radio" aria-checked={selected}
                onPress={() => { if (!selected) onGuideChange(id); }}
                style={({ pressed }) => [screen.chip, selected && styles.selected, pressed && styles.pressed]}>
                <Text style={selected ? styles.strong : styles.body}>{t('tutorGuide', { number: index + 1 })}</Text>
              </Pressable>
            );
          })}
        </View>}
      </View>
      <View style={styles.card}>
        {turns.length ? <ScrollView ref={conversation} style={screen.history} contentContainerStyle={screen.messages}
          nestedScrollEnabled keyboardShouldPersistTaps="handled" onContentSizeChange={() => {
            if (!scrollOnResize.current) return;
            scrollOnResize.current = false;
            conversation.current?.scrollToEnd({ animated: false });
          }}>
          {turns.map(({ id, message, reply, feedback, spoken }) => <View key={id} style={screen.messages}>
            <View style={screen.message}>
              <Text style={styles.eyebrow}>{t(spoken ? 'tutorYouVoice' : 'tutorYou')}</Text>
              <Text style={screen.messageText}>{message}</Text>
            </View>
            {feedback && <VoiceFeedback feedback={feedback} disabled={waiting || voiceBusy} onPractice={setReferenceText}
              language={language} onKeepChatting={keepChatting} />}
            {reply && !(feedback && ['practice_done', 'practice_retry'].includes(reply.kind)) && <TutorAnswer
              answer={reply} track={track} audioDisabled={voiceBusy || waiting} language={language}
              onPractice={setReferenceText} onAnswer={value => {
                replaceReply(id, value);
                if (id === turns.at(-1)?.id) setReferenceText(practicePrompt(value));
              }} />}
            {!reply && <Text style={styles.caption} accessibilityLiveRegion="polite">{t('tutorReplyPending')}</Text>}
          </View>)}
        </ScrollView> : <Text style={styles.body}>{t('tutorWelcome')}</Text>}

        <View style={screen.chips}>
          {!API_URL && <Pressable accessibilityRole="button" aria-expanded={tools === 'scenarios'}
            onPress={() => setTools(tools === 'scenarios' ? null : 'scenarios')} style={screen.disclosure}>
            <Text style={styles.caption}>{t(`scenario.${scenario}`)}</Text><Icon name={tools === 'scenarios' ? 'chevron-up' : 'chevron-down'} size={15} />
          </Pressable>}
          <Pressable accessibilityRole="button" aria-expanded={tools === 'examples'}
            onPress={() => setTools(tools === 'examples' ? null : 'examples')} style={screen.disclosure}>
            <Text style={styles.caption}>{t('tutorExamples')}</Text><Icon name={tools === 'examples' ? 'chevron-up' : 'chevron-down'} size={15} />
          </Pressable>
        </View>
        {tools === 'scenarios' && <View style={screen.chips}>
          {SCENARIOS.map(item => (
            <Pressable key={item.id} accessibilityRole="button" aria-pressed={scenario === item.id}
              onPress={() => { setScenario(item.id); setTools(null); }}
              style={[screen.chip, scenario === item.id && styles.selected]}>
              <Text style={styles.caption}>{t(`scenario.${item.id}`)}</Text>
            </Pressable>
          ))}
        </View>}
        {tools === 'examples' && <View style={screen.chips}>
          {prompts.map(prompt => <Button key={prompt} kind="secondary" disabled={waiting || voiceBusy}
            onPress={() => void send(t(prompt))}>{t(prompt)}</Button>)}
          {example && <Button kind="secondary" disabled={waiting || voiceBusy}
            onPress={() => void send(example)}>{t('tutorWritingExample')}</Button>}
        </View>}
        {referenceText && <View style={styles.row}>
          <Text style={[styles.strong, styles.rowText]}>{t('voicePracticeTarget', { phrase: referenceText })}</Text>
          <Button kind="secondary" disabled={waiting || voiceBusy} onPress={keepChatting}>{t('tutorKeepChatting')}</Button>
        </View>}
        <View style={styles.row}>
          <TextInput ref={composer} accessibilityLabel={t('tutorInput')} value={draft} onChangeText={setDraft}
            editable={!voiceBusy} multiline submitBehavior="submit" onSubmitEditing={() => void send()}
            returnKeyType="send" maxLength={maxMessageLength} placeholder={t('tutorPlaceholder')}
            placeholderTextColor={palette.muted} style={screen.input} />
          <IconButton icon={recording ? 'square' : 'mic'} label={t(recording ? 'stopRecording' : 'recordTutorMessage')}
            disabled={!speechAvailable || waiting || voice.busy || voice.transcribing}
            selected={recording} onPress={() => void voice.toggleRecording(stopWordAudio)} />
          <IconButton icon="arrow-up" label={t('sendTutorMessage')} disabled={!draft.trim() || waiting || voiceBusy}
            onPress={() => void send()} />
        </View>
        {!speechAvailable && <Text style={styles.caption}>{t('tutorVoiceUnavailable')}</Text>}
        {speechAvailable && !recording && !voice.transcribing && <Text style={styles.caption}>{t('voiceAutoProcess')}</Text>}
        {recording && <Text style={styles.status} accessibilityLiveRegion="polite">{t('tutorRecording')}</Text>}
        {voice.transcribing && <Text style={styles.status} accessibilityLiveRegion="polite">{t('transcribing')}</Text>}
        {voice.transcript !== null && !voice.transcript.trim() &&
          <Text style={styles.status} accessibilityLiveRegion="polite">{t('speechEmpty')}</Text>}
        {voice.message && <Text style={styles.status} accessibilityLiveRegion="polite">{t(voice.message)}</Text>}
        {voice.uri && voice.message === 'speechError' && <Button kind="secondary" disabled={waiting || voiceBusy}
          onPress={() => void transcribe()}>{t('retry')}</Button>}
      </View>
    </View>
  );
}

const screen = StyleSheet.create({
  tutor: { gap: 14 },
  guide: { alignItems: 'center', gap: 8 },
  history: { flexGrow: 0, maxHeight: 360 },
  messages: { gap: 12 },
  message: { alignSelf: 'flex-end', maxWidth: '88%', borderRadius: 14, padding: 12, gap: 4,
    backgroundColor: palette.tint, borderWidth: 1, borderColor: palette.line },
  messageText: { color: palette.ink, fontSize: 16, lineHeight: 21 },
  answer: { backgroundColor: palette.canvas, borderWidth: 1, borderColor: palette.line, padding: 13, borderRadius: 13, gap: 8 },
  feedback: { backgroundColor: palette.tint, borderRadius: 13, padding: 12, gap: 8 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 7 },
  chip: { minHeight: 44, borderWidth: 1, borderColor: palette.line, borderRadius: 12, paddingHorizontal: 11, justifyContent: 'center' },
  disclosure: { minHeight: 44, paddingHorizontal: 8, flexDirection: 'row', alignItems: 'center', gap: 4 },
  input: { flex: 1, minWidth: 0, paddingHorizontal: 12, paddingVertical: 9, borderWidth: 1, borderColor: palette.line,
    borderRadius: 12, minHeight: 46, maxHeight: 100, fontSize: 16, color: palette.ink },
  phrase: { color: palette.ink, fontFamily: serif, fontSize: 26, lineHeight: 31 },
});
