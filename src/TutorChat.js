import React, { useEffect, useRef, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { SCENARIOS } from './corpus';
import { SourceLinks } from './Dictionary';
import { NAGA_MEETING } from './guidedProgress';
import { useText } from './languageContext';
import { TUTOR_GUIDE_IDS } from './progress';
import { requestCorpus } from './reviewedCorpus';
import { matchReply } from './roleplayMatcher';
import { API_URL } from './sync';
import { TutorGuide } from './TutorGuide';
import { lessonCards, replyToTutorMessage, resolveTutorConcept } from './tutorConversation';
import { usePracticeRecording, useSpeechAvailable } from './usePracticeRecording';
import { Button, Icon, IconButton, palette, serif, styles } from './ui';
import { useStopWordAudio, WordAudio } from './WordAudio';

const prompts = ['promptMorning', 'promptIntroduce', 'promptWell', 'promptExcuse', 'promptMarket'];
const availableGuideIds = TUTOR_GUIDE_IDS.slice(0, 1);
const maxMessageLength = 240;
const lookup = API_URL ? payload => requestCorpus('/v1/corpus/tutor', {
  method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload),
}) : undefined;

function LessonTutorAnswer({ card, showExample, onExample, audioDisabled }) {
  const t = useText();
  const turn = NAGA_MEETING.turns.find(item => item.cardId === card.id);
  const [practice, setPractice] = useState(false);
  const [reply, setReply] = useState('');
  const [feedback, setFeedback] = useState(null);
  const check = () => { if (reply.trim()) setFeedback(matchReply(turn, reply)); };

  return <>
    <View style={styles.row}>
      <Text style={[screen.phrase, styles.rowText]}>{card.expression}</Text>
      <WordAudio text={card.expression} tutorSpeech disabled={audioDisabled} />
    </View>
    <Text style={styles.strong}>{t(card.meaningKey)}</Text>
    <Text style={styles.body}>{t(card.usageKey)}</Text>
    <Text style={styles.caption}>{t('tutorLessonSource', { lesson: t(NAGA_MEETING.titleKey) })}</Text>
    <View style={screen.chips}>
      <Button kind="secondary" onPress={onExample}>{t(showExample ? 'tutorHideExample' : 'tutorShowExample')}</Button>
      <Button onPress={() => setPractice(value => !value)}>{t(practice ? 'tutorClosePractice' : 'tutorTryIt')}</Button>
    </View>
    {showExample && <View style={[styles.card, styles.row]}>
      <Text style={[styles.strong, styles.rowText]}>{card.example}</Text>
      <WordAudio text={card.example} tutorSpeech disabled={audioDisabled} />
    </View>}
    {practice && <View style={styles.card}>
      <Text style={styles.strong}>{t(turn.goalKey)}</Text>
      <TextInput accessibilityLabel={t('guidedReply')} placeholder={t('guidedReply')} placeholderTextColor={palette.muted}
        value={reply} maxLength={160} returnKeyType="send" onSubmitEditing={check} style={[screen.input, screen.replyInput]}
        onChangeText={value => { setReply(value); setFeedback(null); }} />
      <Button disabled={!reply.trim()} onPress={check}>{t('guidedSendReply')}</Button>
      <Button kind="secondary" onPress={() => setFeedback('hint')}>{t('guidedHint')}</Button>
      {feedback && <Text style={styles.body} accessibilityLiveRegion="polite">
        {t(feedback === 'next' || feedback === 'clarify' ? `guidedOutcome.${feedback}` : turn.hintKey)}
      </Text>}
    </View>}
  </>;
}

function TutorAnswer({ answer, track, onAnswer, audioDisabled }) {
  const t = useText();
  const [showLessonExample, setShowLessonExample] = useState(Boolean(answer.example));
  return (
    <View style={screen.answer} accessibilityLiveRegion="polite">
      <Text style={styles.eyebrow}>TARAM</Text>
      {answer.kind === 'guided_answer' && <LessonTutorAnswer key={answer.cardId} card={lessonCards.get(answer.cardId)}
        audioDisabled={audioDisabled} showExample={showLessonExample} onExample={() => setShowLessonExample(value => !value)} />}
      {answer.kind === 'guided_context_needed' && <Text style={styles.body}>{t('tutorChoosePhraseFirst')}</Text>}
      {answer.kind === 'guided_clarify' && <>
        <Text style={styles.strong}>{t('clarify')}</Text>
        {answer.cardIds.map(id => <Button key={id} kind="secondary" onPress={() => onAnswer({ kind: 'guided_answer', cardId: id })}>
          {t(lessonCards.get(id).meaningKey)}
        </Button>)}
      </>}
      {answer.kind === 'reviewed' && <>
        <Text style={styles.eyebrow}>{t(answer.entry.validationStatus === 'pending' ? 'importedPrototype' : 'reviewedCorpus')}</Text>
        <View style={styles.row}>
          <Text style={[screen.phrase, styles.rowText]}>{answer.entry.expression}</Text>
          <WordAudio text={answer.entry.expression} uri={answer.entry.audioUri} tutorSpeech disabled={audioDisabled} />
        </View>
        <Text style={styles.body}>{answer.entry.meaning}</Text>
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
        <View style={styles.row}>
          <Text style={[screen.phrase, styles.rowText]}>{answer.entry.expression}</Text>
          <WordAudio text={answer.entry.expression} uri={answer.entry.audioUri} tutorSpeech disabled={audioDisabled} />
        </View>
        {answer.entry.usage && <Text style={styles.body}>{t(`usage.${answer.entry.conceptId}`)}</Text>}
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
    </View>
  );
}

export function TutorChat({ track, guideId, onGuideChange }) {
  const t = useText();
  const voice = usePracticeRecording({ limitMs: 25000 });
  const speechAvailable = useSpeechAvailable();
  const stopWordAudio = useStopWordAudio();
  const activeGuideId = availableGuideIds.includes(guideId) ? guideId : availableGuideIds[0];
  const [draft, setDraft] = useState('');
  const [turns, setTurns] = useState([]);
  const [scenario, setScenario] = useState('general');
  const [example, setExample] = useState(null);
  const [tools, setTools] = useState(null);
  const [fromSpeech, setFromSpeech] = useState(false);
  const revision = useRef(0);
  const sending = useRef(false);
  const scrollOnResize = useRef(false);
  const conversation = useRef(null);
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

  async function send(value = draft) {
    const message = value.trim().slice(0, maxMessageLength);
    if (!message || sending.current || voiceBusy) return;

    sending.current = true;
    const id = ++revision.current;
    const contextCardId = latestReply?.kind === 'guided_answer' ? latestReply.cardId : null;
    scrollOnResize.current = true;
    setTurns(previous => [...previous.slice(-23), { id, message, reply: null }]);
    setDraft('');
    setFromSpeech(false);
    setTools(null);
    try {
      const reply = await replyToTutorMessage({ message, trackId: track.id, scenario, contextCardId, lookup });
      if (revision.current === id) {
        scrollOnResize.current = true;
        replaceReply(id, reply);
      }
    } catch {
      if (revision.current === id) replaceReply(id, { kind: 'unsupported' });
    } finally {
      sending.current = false;
    }
  }

  async function transcribe() {
    const text = (await voice.recognize())?.trim().slice(0, maxMessageLength);
    if (!text) return;
    setDraft(text);
    setFromSpeech(true);
    voice.clearTake();
  }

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
          {turns.map(({ id, message, reply }) => <View key={id} style={screen.messages}>
            <View style={screen.message}>
              <Text style={styles.eyebrow}>{t('tutorYou')}</Text>
              <Text style={screen.messageText}>{message}</Text>
            </View>
            {reply ? <TutorAnswer answer={reply} track={track} audioDisabled={voiceBusy}
              onAnswer={value => replaceReply(id, value)} />
              : <Text style={styles.caption} accessibilityLiveRegion="polite">{t('tutorReplyPending')}</Text>}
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
        <View style={styles.row}>
          <TextInput accessibilityLabel={t('tutorInput')} value={draft} onChangeText={setDraft}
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
        {recording && <Text style={styles.status} accessibilityLiveRegion="polite">{t('tutorRecording')}</Text>}
        {voice.uri && !recording && <>
          <Text style={styles.caption}>{t('speechConsent')}</Text>
          <Button kind="secondary" icon="file-text" disabled={waiting || voiceBusy} onPress={() => void transcribe()}>
            {t(voice.transcribing ? 'transcribing' : 'transcribe')}
          </Button>
        </>}
        {fromSpeech && <Text style={styles.caption}>{t('guidedConfirmTranscript')}</Text>}
        {voice.transcript !== null && !voice.transcript.trim() &&
          <Text style={styles.status} accessibilityLiveRegion="polite">{t('speechEmpty')}</Text>}
        {voice.message && <Text style={styles.status} accessibilityLiveRegion="polite">{t(voice.message)}</Text>}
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
  chips: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 7 },
  chip: { minHeight: 44, borderWidth: 1, borderColor: palette.line, borderRadius: 12, paddingHorizontal: 11, justifyContent: 'center' },
  disclosure: { minHeight: 44, paddingHorizontal: 8, flexDirection: 'row', alignItems: 'center', gap: 4 },
  input: { flex: 1, minWidth: 0, paddingHorizontal: 12, paddingVertical: 9, borderWidth: 1, borderColor: palette.line,
    borderRadius: 12, minHeight: 46, maxHeight: 100, fontSize: 16, color: palette.ink },
  replyInput: { flex: 0 },
  phrase: { color: palette.ink, fontFamily: serif, fontSize: 26, lineHeight: 31 },
});
