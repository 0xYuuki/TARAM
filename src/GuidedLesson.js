import React, { useEffect, useState } from 'react';
import { StyleSheet, Text, TextInput, View } from 'react-native';
import { SourceLinks } from './Dictionary';
import { finishListening, finishQuizQuestion, finishTurn, NAGA_MEETING } from './guidedProgress';
import { useText } from './languageContext';
import { ReferenceAudio } from './ReferenceAudio';
import { requestCorpus } from './reviewedCorpus';
import { matchReply } from './roleplayMatcher';
import { API_URL } from './sync';
import { TutorAvatar, TutorPicker } from './TutorIdentity';
import { getTutorProfile } from './tutorProfiles';
import { Button, Heading, IconButton, palette, styles } from './ui';
import { usePracticeRecording, useSpeechAvailable } from './usePracticeRecording';
import { PronunciationSpeed, WordAudio } from './WordAudio';

const lesson = NAGA_MEETING;

function Choices({ options, onChoice, choice, answer }) {
  return <>{options.map(({ id, text, bikol }) => (
    <View key={id} style={styles.row}>
      <Button kind="secondary" disabled={choice !== null} onPress={() => onChoice(id)}
        style={[styles.rowText, choice !== null && id === answer && styles.selected]}>{text}</Button>
      {bikol && <WordAudio text={text} />}
    </View>
  ))}</>;
}

function ListeningQuestion({ state, onChange }) {
  const t = useText();
  const [clip, setClip] = useState(API_URL ? undefined : null);
  const [showText, setShowText] = useState(false);
  const { listening } = lesson;

  useEffect(() => {
    if (!API_URL) return;
    let active = true;
    requestCorpus(`/v1/corpus/guided/${lesson.id}`).then(data => {
      if (active && data.version === lesson.version && data.listening?.audio?.prompt === listening.prompt) {
        setClip(data.listening.audio);
      } else if (active) setClip(null);
    }).catch(() => { if (active) setClip(null); });
    return () => { active = false; };
  }, [listening]);

  return (
    <>
      <View style={styles.card}>
        <Heading title={t('guidedListening')} detail={t(listening.questionKey)} />
        {clip && <>
          <ReferenceAudio uri={`${API_URL}${clip.audioPath}?clarity=1`} stream />
          <SourceLinks sources={clip.sources} />
        </>}
        {clip === undefined && !showText && <Text style={styles.caption}>{t('loadingAudio')}</Text>}
        {clip !== null && !showText && <Button kind="secondary" onPress={() => setShowText(true)}>{t('guidedReadInstead')}</Button>}
        {(clip === null || showText) && <Text style={screen.phrase}>{listening.prompt}</Text>}
      </View>
      <Choices options={listening.choices.map(id => ({ id, text: t(id) }))} answer={listening.answer}
        choice={state.choice} onChoice={choice => onChange({ ...state, choice })} />
      {state.choice !== null && <Text accessibilityLiveRegion="polite" style={styles.body}>
        {t(state.choice === listening.answer ? 'correct' : 'guidedListeningFeedback')}
      </Text>}
      <Button disabled={state.choice === null} onPress={() => onChange(finishListening(state))}>{t('continue')}</Button>
    </>
  );
}

function QuizQuestion({ state, onChange }) {
  const t = useText();
  const card = lesson.cards[state.step];
  const last = state.step === lesson.cards.length - 1;
  const split = (state.step * 2 + 1) % lesson.cards.length;
  const options = [...lesson.cards.slice(split), ...lesson.cards.slice(0, split)];
  return (
    <>
      <Heading title={t('howDoYouSay', { meaning: t(card.meaningKey) })} />
      <Choices options={options.map(({ id, expression }) => ({ id, text: expression, bikol: true }))} answer={card.id}
        choice={state.choice} onChoice={choice => onChange({ ...state, choice })} />
      {state.choice !== null && <Text accessibilityLiveRegion="polite" style={styles.body}>
        {state.choice === card.id ? t('correct') : t(card.usageKey)}
      </Text>}
      <Button disabled={state.choice === null} onPress={() => onChange(finishQuizQuestion(state))}>
        {t(last ? 'guidedStartRoleplay' : 'continue')}
      </Button>
    </>
  );
}

function StudyCard({ card }) {
  const t = useText();
  const [showWords, setShowWords] = useState(false);
  const words = [...new Set(card.expression.match(/\p{L}[\p{L}\p{M}'’-]*/gu) ?? [])];
  return (
    <View style={styles.card}>
      <Text style={styles.eyebrow}>{t('learn')}</Text>
      <View style={styles.row}>
        <View style={styles.rowText}><Heading title={card.expression} detail={t(card.meaningKey)} /></View>
        <WordAudio text={card.expression} />
      </View>
      <Text style={styles.body}>{t(card.usageKey)}</Text>
      <View style={styles.row}>
        <Text style={[styles.strong, styles.rowText]}>{card.example}</Text>
        <WordAudio text={card.example} />
      </View>
      {words.length > 1 && <Button kind="secondary" onPress={() => setShowWords(!showWords)}>
        {t(showWords ? 'hideIndividualWords' : 'playIndividualWords')}
      </Button>}
      {showWords && words.map(word => <View key={word} style={styles.row}>
        <Text style={[styles.strong, styles.rowText]}>{word}</Text><WordAudio text={word} />
      </View>)}
      <Text style={styles.caption}>{t('wordAudioNote')}</Text>
    </View>
  );
}

function RoleplayTurn({ state, tutorId, onTutorChange, onChange, onFinishTurn }) {
  const t = useText();
  const profile = getTutorProfile(tutorId);
  const [speaking, setSpeaking] = useState(false);
  const turn = lesson.turns[state.step];
  const last = state.step === lesson.turns.length - 1;
  const speechAvailable = useSpeechAvailable();
  const voice = usePracticeRecording();
  const [reply, setReply] = useState('');
  const [fromSpeech, setFromSpeech] = useState(false);
  const busy = voice.busy || voice.recording || voice.transcribing;
  const waiting = state.feedback !== null;

  function submit() {
    if (!reply.trim() || busy || waiting) return;
    const outcome = matchReply(turn, reply);
    onChange({ ...state, feedback: outcome, assisted: state.assisted || outcome !== 'next' });
  }

  async function transcribe() {
    const result = await voice.recognize();
    if (result !== null) {
      setReply(result.trim().slice(0, 160));
      setFromSpeech(Boolean(result.trim()));
    }
  }

  return (
    <>
      <Heading title={t('guidedRoleplay')} detail={t(turn.goalKey)} />
      <TutorPicker id={profile.id} onSelect={onTutorChange} />
      <View style={[styles.card, styles.row]}>
        <TutorAvatar id={profile.id} speaking={speaking} />
        <View style={styles.rowText}>
          <Text style={styles.caption}>{profile.name}</Text>
          <Text style={styles.strong}>{turn.prompt}</Text>
        </View>
        <WordAudio text={turn.prompt} onPlayingChange={setSpeaking} disabled={busy} />
      </View>
      {waiting ? <View style={styles.card} accessibilityLiveRegion="polite">
        <Text style={styles.strong}>{t(`guidedOutcome.${state.feedback}`)}</Text>
        {state.feedback !== 'next' && <Text style={styles.body}>{t(turn.hintKey)}</Text>}
        {state.feedback === 'next' ? <Button onPress={() => onFinishTurn(true)}>{t(last ? 'finishLesson' : 'continue')}</Button>
          : <Button onPress={() => onChange({ ...state, feedback: null })}>{t('retry')}</Button>}
      </View> : <View style={styles.card}>
        <TextInput accessibilityLabel={t('guidedReply')} editable={!busy} value={reply} onChangeText={setReply}
          onSubmitEditing={submit} returnKeyType="send" maxLength={160} placeholder={t('guidedReply')}
          placeholderTextColor={palette.muted} style={screen.input} />
        {fromSpeech && <Text style={styles.caption}>{t('guidedConfirmTranscript')}</Text>}
        <Button icon="arrow-up" onPress={submit} disabled={!reply.trim() || busy}>
          {t(fromSpeech ? 'guidedConfirmReply' : 'guidedSendReply')}
        </Button>
        {speechAvailable && <>
          <Button kind="secondary" icon={voice.recording ? 'square' : 'mic'} disabled={voice.busy || voice.transcribing}
            onPress={() => void voice.toggleRecording()}>{t(voice.recording ? 'stopRecording' : 'record')}</Button>
          {voice.uri && !voice.recording && <Button kind="secondary" disabled={busy} onPress={transcribe}>
            {t(voice.transcribing ? 'transcribing' : 'transcribe')}
          </Button>}
          <Text style={styles.caption}>{t('speechConsent')}</Text>
          {voice.transcript === '' && <Text style={styles.body} accessibilityLiveRegion="polite">{t('speechEmpty')}</Text>}
        </>}
        {voice.message && <Text style={styles.status} accessibilityLiveRegion="polite">{t(voice.message)}</Text>}
        <Button kind="secondary" disabled={busy} onPress={() => onChange({ ...state, assisted: true, feedback: 'hint' })}>
          {t('guidedHint')}
        </Button>
      </View>}
      {state.feedback !== 'next' && <Button kind="secondary" disabled={busy} onPress={() => onFinishTurn(false)}>{t('guidedSkip')}</Button>}
    </>
  );
}

export function GuidedLesson({ state, tutorId, onTutorChange, onClose, onChange, onComplete }) {
  const t = useText();
  const card = lesson.cards[state.step];
  const roleplay = state.phase === 'roleplay';
  const count = lesson.cards.length;
  const total = count * 2 + 1 + lesson.turns.length;
  const step = { study: state.step, listening: count, quiz: count + 1 + state.step, roleplay: count * 2 + 1 + state.step }[state.phase] + 1;

  function advanceTurn(completed) {
    const turns = finishTurn(state, completed);
    if (turns.length === lesson.turns.length) onComplete(state, turns);
    else onChange({ ...state, turns, step: state.step + 1, feedback: null, assisted: false });
  }

  return (
    <>
      <View style={styles.row}>
        <IconButton icon="arrow-left" label={t('backToLessons')} onPress={onClose} />
        <View style={styles.rowText}>
          <Text style={styles.strong}>{t(lesson.titleKey)}</Text>
          <Text style={styles.caption}>{t('stepOfTotal', { step, total })}</Text>
        </View>
      </View>
      <View style={screen.progress} accessibilityRole="progressbar" accessibilityValue={{ min: 0, max: total, now: step }}>
        <View style={[screen.filled, { width: `${step * 100 / total}%` }]} />
      </View>
      <PronunciationSpeed />
      {state.phase === 'study' && <>
        <StudyCard key={card.id} card={card} />
        <Button onPress={() => onChange(state.step + 1 === count
          ? { ...state, phase: 'listening', step: 0 } : { ...state, step: state.step + 1 })}>{t('continue')}</Button>
      </>}
      {state.phase === 'listening' && <ListeningQuestion state={state} onChange={onChange} />}
      {state.phase === 'quiz' && <QuizQuestion state={state} onChange={onChange} />}
      {roleplay && <RoleplayTurn key={state.step} state={state} tutorId={tutorId} onTutorChange={onTutorChange}
        onChange={onChange} onFinishTurn={advanceTurn} />}
    </>
  );
}

const screen = StyleSheet.create({
  progress: { height: 8, borderRadius: 4, overflow: 'hidden', backgroundColor: palette.mint },
  filled: { height: 8, backgroundColor: palette.green },
  phrase: { color: palette.forest, fontSize: 22, fontWeight: '800' },
  input: { minHeight: 49, padding: 12, fontSize: 16, color: palette.ink, borderRadius: 12, borderWidth: 1, borderColor: palette.line },
});
