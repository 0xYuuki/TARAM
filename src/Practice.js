import React, { useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { useAudioPlayer, useAudioPlayerStatus } from 'expo-audio';
import { CORPUS, SCENARIOS } from './corpus';
import { SourceLinks } from './Dictionary';
import { NAGA_MEETING } from './guidedProgress';
import { useText } from './languageContext';
import { TUTOR_GUIDE_IDS } from './progress';
import { ReferenceAudio } from './ReferenceAudio';
import { cardMeaning, requestCorpus } from './reviewedCorpus';
import { matchReply, replyWords } from './roleplayMatcher';
import { API_URL } from './sync';
import { createTutor } from './tutor';
import { TutorGuide } from './TutorGuide';
import { usePracticeRecording, useSpeechAvailable } from './usePracticeRecording';
import { Button, Heading, Icon, IconButton, palette, serif, styles } from './ui';
import { PronunciationSpeed, WordAudio } from './WordAudio';

const tutor = createTutor(CORPUS, { includeDrafts: true });
const prompts = ['promptMorning', 'promptIntroduce', 'promptWell', 'promptExcuse', 'promptMarket'];
const lessonCards = new Map(NAGA_MEETING.cards.map(card => [card.id, card]));
const exampleRequests = new Set(NAGA_MEETING.tutor.exampleRequests.map(text => replyWords(text).join(' ')));

function LessonTutorAnswer({ card, showExample, onExample }) {
  const t = useText();
  const turn = NAGA_MEETING.turns.find(item => item.cardId === card.id);
  const [practice, setPractice] = useState(false);
  const [reply, setReply] = useState('');
  const [feedback, setFeedback] = useState(null);
  const check = () => { if (reply.trim()) setFeedback(matchReply(turn, reply)); };

  return <>
    <View style={styles.row}>
      <Text style={[screen.phrase, styles.rowText]}>{card.expression}</Text>
      <WordAudio text={card.expression} tutorSpeech />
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
      <WordAudio text={card.example} tutorSpeech />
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

function Tutor({ track, guideId, onGuideChange }) {
  const t = useText();
  const [query, setQuery] = useState('');
  const [scenario, setScenario] = useState('general');
  const [answer, setAnswer] = useState(null);
  const [pending, setPending] = useState(false);
  const [example, setExample] = useState(null);
  const [showLessonExample, setShowLessonExample] = useState(false);
  const [tools, setTools] = useState(null);
  const requestVersion = useRef(0);
  const disclosures = [['examples', t('tutorExamples')]];
  if (!API_URL) disclosures.unshift(['scenarios', t(`scenario.${scenario}`)]);

  useEffect(() => () => { requestVersion.current += 1; }, []);
  useEffect(() => {
    if (!API_URL) return;
    let active = true;
    requestCorpus('/v1/corpus/tutor/example').then(({ prompt }) => {
      if (active && typeof prompt === 'string') setExample(prompt);
    }).catch(() => {});
    return () => { active = false; };
  }, []);

  async function submit(value = query) {
    if (!value.trim()) return;
    const version = ++requestVersion.current;
    setQuery(value);
    const contextCardId = answer?.kind === 'guided_answer' ? answer.cardId : null;
    if (exampleRequests.has(replyWords(value).join(' '))) {
      setPending(false);
      if (contextCardId) setShowLessonExample(true);
      else setAnswer({ kind: 'guided_context_needed' });
      return;
    }
    setShowLessonExample(false);
    const fallback = tutor.ask(value, track.id, scenario);
    if (fallback.kind === 'clarify' && fallback.choices.length === 2
      && fallback.choices.every(choice => ['attention', 'apology'].includes(choice.id))) {
      setPending(false);
      setAnswer(fallback);
      return;
    }
    if (API_URL) {
      setPending(true);
      setAnswer(null);
      try {
        const result = await requestCorpus('/v1/corpus/tutor', {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ track: track.id, message: value.trim(), lesson_help: true, context_card_id: contextCardId }),
        });
        if (version !== requestVersion.current) return;
        if (['guided_answer', 'guided_example'].includes(result.kind) && lessonCards.has(result.cardId)) {
          setAnswer({ kind: 'guided_answer', cardId: result.cardId });
          setShowLessonExample(result.kind === 'guided_example');
          return;
        }
        if (result.kind === 'guided_clarify' && Array.isArray(result.cardIds)) {
          setAnswer({ kind: result.kind, cardIds: result.cardIds.filter(id => lessonCards.has(id)) });
          return;
        }
        if (result.kind === 'guided_context_needed') {
          setAnswer(result);
          return;
        }
        if (result.kind === 'answer' && result.entry) {
          setAnswer({ kind: 'reviewed', entry: result.entry });
          return;
        }
        if (result.kind === 'clarify' && Array.isArray(result.choices)) {
          setAnswer({ kind: 'reviewedChoices', choices: result.choices });
          return;
        }
        if (result.kind === 'knowledge' && typeof result.answer === 'string') {
          setAnswer(result);
          return;
        }
      } catch { /* The existing labeled starter tutor works offline. */ }
      finally { if (version === requestVersion.current) setPending(false); }
    }
    if (version === requestVersion.current) {
      const card = track.id === NAGA_MEETING.trackId && fallback.kind === 'answer'
        && NAGA_MEETING.cards.find(item => item.expression === fallback.entry.expression);
      setAnswer(card ? { kind: 'guided_answer', cardId: card.id } : fallback);
    }
  }

  return (
    <View style={screen.tutor}>
      <View style={screen.guide}>
        <TutorGuide guideId={guideId} />
        <View style={screen.guideChoices}>
          {TUTOR_GUIDE_IDS.map((id, index) => {
            const selected = id === guideId;
            return (
              <Pressable key={id} accessibilityRole="radio" aria-checked={selected}
                onPress={() => { if (!selected) onGuideChange(id); }}
                style={({ pressed }) => [screen.chip, selected && styles.selected, pressed && styles.pressed]}>
                <Text style={selected ? styles.strong : styles.body}>{t('tutorGuide', { number: index + 1 })}</Text>
              </Pressable>
            );
          })}
        </View>
      </View>
      <View style={styles.card}>
        {!answer && !pending && <Text style={styles.body}>{t('tutorWelcome')}</Text>}
        <View style={styles.row}>
          <TextInput accessibilityLabel={t('tutorInput')} value={query} onChangeText={setQuery} onSubmitEditing={() => submit()}
            returnKeyType="search" maxLength={240} placeholder={t('tutorPlaceholder')} placeholderTextColor={palette.muted} style={screen.input} />
          <IconButton icon="search" label={t('findExpression')} disabled={!query.trim()} onPress={() => submit()} />
        </View>
        <View style={screen.chips}>
          {disclosures.map(([key, label]) => (
            <Pressable key={key} accessibilityRole="button" aria-expanded={tools === key}
              onPress={() => setTools(tools === key ? null : key)} style={screen.disclosure}>
              <Text style={styles.caption}>{label}</Text><Icon name={tools === key ? 'chevron-up' : 'chevron-down'} size={15} />
            </Pressable>
          ))}
        </View>
        {tools === 'scenarios' && <View style={screen.chips}>
          {SCENARIOS.map(item => (
            <Pressable key={item.id} accessibilityRole="button" accessibilityState={{ selected: scenario === item.id }}
              onPress={() => { requestVersion.current += 1; setPending(false); setScenario(item.id); setAnswer(null); setTools(null); }}
              style={[screen.chip, scenario === item.id && styles.selected]}>
              <Text style={styles.caption}>{t(`scenario.${item.id}`)}</Text>
            </Pressable>
          ))}
        </View>}
        {tools === 'examples' && <View style={screen.chips}>
          {prompts.map(prompt => <Pressable key={prompt} accessibilityRole="button" onPress={() => { setTools(null); void submit(t(prompt)); }} style={screen.chip}>
            <Text style={styles.caption}>{t(prompt)}</Text>
          </Pressable>)}
          {example && <Pressable accessibilityRole="button" onPress={() => { setTools(null); void submit(example); }} style={screen.chip}>
            <Text style={styles.caption}>{t('tutorWritingExample')}</Text>
          </Pressable>}
        </View>}
        {pending && <Text accessibilityLiveRegion="polite" style={styles.caption}>{t('dictionaryLoading')}</Text>}
        {answer && <View style={screen.result} accessibilityLiveRegion="polite">
          {answer.kind === 'guided_answer' && <LessonTutorAnswer key={answer.cardId} card={lessonCards.get(answer.cardId)}
            showExample={showLessonExample} onExample={() => setShowLessonExample(value => !value)} />}
          {answer.kind === 'guided_context_needed' && <Text style={styles.body}>{t('tutorChoosePhraseFirst')}</Text>}
          {answer.kind === 'guided_clarify' && <>
            <Text style={styles.strong}>{t('clarify')}</Text>
            {answer.cardIds.map(id => <Button key={id} kind="secondary" onPress={() => setAnswer({ kind: 'guided_answer', cardId: id })}>
              {t(lessonCards.get(id).meaningKey)}
            </Button>)}
          </>}
          {answer.kind === 'reviewed' && <>
            <Text style={styles.eyebrow}>{t(answer.entry.validationStatus === 'pending' ? 'importedPrototype' : 'reviewedCorpus')}</Text>
            <View style={styles.row}>
              <Text style={[screen.phrase, styles.rowText]}>{answer.entry.expression}</Text>
              <WordAudio text={answer.entry.expression} uri={answer.entry.audioUri} tutorSpeech />
            </View>
            <Text style={styles.body}>{answer.entry.meaning}</Text>
            <SourceLinks sources={answer.entry.sources} />
          </>}
          {answer.kind === 'reviewedChoices' && <>
            <Text style={styles.strong}>{t('clarify')}</Text>
            {answer.choices.some(entry => entry.validationStatus === 'pending') && <Text style={styles.caption}>{t('importedPrototype')}</Text>}
            {answer.choices.map(entry => <View key={entry.id} style={styles.row}>
              <Button style={styles.rowText} kind="secondary" onPress={() => setAnswer({ kind: 'reviewed', entry })}>
                {`${entry.expression} · ${entry.meaning}`}
              </Button>
              <WordAudio text={entry.expression} uri={entry.audioUri} tutorSpeech />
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
              <WordAudio text={answer.entry.expression} uri={answer.entry.audioUri} tutorSpeech />
            </View>
            {answer.entry.usage && <Text style={styles.body}>{t(`usage.${answer.entry.conceptId}`)}</Text>}
          </>}
          {answer.kind === 'clarify' && <>
            <Text style={styles.strong}>{t('clarify')}</Text>
            {answer.choices.map(choice => <Button key={choice.id} kind="secondary" onPress={() => setAnswer(tutor.resolveConcept(choice.id, track.id))}>
              {t(`concept.${choice.id}`)}
            </Button>)}
          </>}
          {answer.kind === 'missing' && <Text style={styles.body}>{t('tutorMissing', {
            track: track.name, meaning: t(`concept.${answer.concept.id}`),
          })}</Text>}
          {answer.kind === 'unsupported' && <Text style={styles.body}>{t('tutorUnsupported')}</Text>}
        </View>}
      </View>
    </View>
  );
}

function Pronunciation({ card }) {
  const t = useText();
  const recognitionAvailable = useSpeechAvailable();
  const { recording, uri, busy, message, transcribing, transcript, toggleRecording, recognize } = usePracticeRecording();
  const [playbackError, setPlaybackError] = useState(false);
  const player = useAudioPlayer(uri);
  const playerStatus = useAudioPlayerStatus(player);

  async function togglePlayback() {
    setPlaybackError(false);
    try {
      if (playerStatus.playing) {
        player.pause();
        return;
      }
      if (playerStatus.didJustFinish || (playerStatus.duration > 0 && playerStatus.currentTime >= playerStatus.duration)) await player.seekTo(0);
      player.play();
    } catch {
      setPlaybackError(true);
    }
  }

  return (
    <View style={styles.card}>
      <Heading title={t('pronunciation')} />
      <View style={styles.row}>
        <Text style={[screen.phrase, styles.rowText]}>{card.expression}</Text>
        <WordAudio text={card.expression} uri={card.audioUri} disabled={recording || busy} />
      </View>
      <View style={screen.chips}>
        <Button icon={recording ? 'square' : 'mic'} onPress={() => {
          setPlaybackError(false);
          void toggleRecording(() => { if (playerStatus.playing) player.pause(); });
        }} disabled={busy || transcribing}>{t(recording ? 'stopRecording' : 'record')}</Button>
        {uri && !recording && <Button icon={playerStatus.playing ? 'pause' : 'play'} kind="secondary" onPress={togglePlayback}>
          {t(playerStatus.playing ? 'pause' : 'playMine')}
        </Button>}
      </View>
      {uri && !recording && (recognitionAvailable ? <>
        <Text style={styles.caption}>{t('speechConsent')}</Text>
        <Button icon="file-text" kind="secondary" onPress={recognize} disabled={transcribing}>
          {t(transcribing ? 'transcribing' : 'transcribe')}
        </Button>
      </> : <Text style={styles.caption}>{t('recordingFootnote')}</Text>)}
      {transcript !== null && <View accessibilityLiveRegion="polite" style={screen.result}>
        <Text style={styles.strong}>{t('speechTranscript')}</Text>
        <Text style={styles.body}>{transcript || t('speechEmpty')}</Text>
      </View>}
      {(message || playbackError) && <Text accessibilityLiveRegion="polite" style={styles.status}>{t(message || 'audioError')}</Text>}
    </View>
  );
}

function Review({ cards, onReview, showTitle = true, lessonReview = false }) {
  const t = useText();
  const [revealedId, setRevealedId] = useState(null);
  const card = cards.find(item => item.id === revealedId) ?? cards[0];
  const revealed = card && card.id === revealedId;

  function grade(correct) {
    setRevealedId(null);
    onReview(card.id, correct);
  }

  return (
    <View style={styles.card}>
      {showTitle && <View style={styles.row}><Icon name="repeat" color={palette.accent} /><Text style={styles.strong}>{t('wordReview')}</Text></View>}
      {card ? <>
        <Text style={styles.body}>{t(lessonReview ? 'lessonReviewPrompt' : 'reviewsDue', { count: cards.length, meaning: cardMeaning(t, card) })}</Text>
        {card.validationStatus === 'pending' && <Text style={styles.caption}>{t('importedPrototype')}</Text>}
        {revealed ? <>
          <View style={styles.row}>
            <Text style={[screen.phrase, styles.rowText]}>{card.expression}</Text>
            <WordAudio text={card.expression} uri={card.audioUri} />
          </View>
          <View style={screen.chips}>
            <Button kind="secondary" onPress={() => grade(false)}>{t('reviewAgain')}</Button>
            <Button onPress={() => grade(true)}>{t('remembered')}</Button>
          </View>
        </> : <Button kind="secondary" onPress={() => setRevealedId(card.id)}>{t('showAnswer')}</Button>}
      </> : <Text accessibilityLiveRegion="polite" style={styles.body}>{t(lessonReview ? 'lessonReviewComplete' : 'reviewsEmpty')}</Text>}
    </View>
  );
}

function Listening() {
  const t = useText();
  const [offset, setOffset] = useState(0);
  const [result, setResult] = useState(null);

  useEffect(() => {
    if (!API_URL) return;
    let active = true;
    requestCorpus(`/v1/corpus/listening?offset=${offset}`).then(data => {
      if (active) setResult({ ...data, offset });
    }).catch(() => { if (active) setResult({ offset, error: true }); });
    return () => { active = false; };
  }, [offset]);

  if (!result || (!result.clip && offset === 0)) return null;
  const clip = result.offset === offset ? result.clip : null;
  return (
    <View style={styles.card}>
      <Heading title={t('listeningPractice')} />
      {clip && <>
        <Text style={styles.body}>{t('listeningPrompt', { prompt: clip.prompt })}</Text>
        <ReferenceAudio key={clip.id} uri={`${API_URL}${clip.audioPath}?clarity=1`} stream />
        <SourceLinks sources={clip.sources} />
      </>}
      {!clip && <Text style={styles.caption}>{t(result.offset === offset ? 'audioError' : 'loading')}</Text>}
      <View style={screen.chips}>
        <Button kind="secondary" disabled={offset === 0} onPress={() => setOffset(offset - 1)}>{t('listeningPrevious')}</Button>
        <Button kind="secondary" disabled={!clip || offset + 1 >= result.total} onPress={() => setOffset(offset + 1)}>{t('listeningNext')}</Button>
      </View>
    </View>
  );
}

export function ReviewSession({ cards, onReview, onBack, lessonReview = false }) {
  const t = useText();
  return <>
    <View style={styles.row}>
      {(!lessonReview || cards.length > 0) && <IconButton icon="arrow-left" label={t(lessonReview ? 'backToLessonResult' : 'backToLearn')} onPress={onBack} />}
      <View style={styles.rowText}><Heading title={t(lessonReview ? 'reviewMissed' : 'wordReview')} /></View>
      <PronunciationSpeed />
    </View>
    <Review cards={cards} onReview={onReview} showTitle={false} lessonReview={lessonReview} />
    {lessonReview && cards.length === 0 && <Button onPress={onBack}>{t('backToLessonResult')}</Button>}
  </>;
}

export function Practice({ track, card, due, onReview, guideId, onGuideChange }) {
  const t = useText();
  return (
    <>
      <View style={styles.row}>
        <View style={styles.rowText}><Heading title={t('conversationTutor')} /></View>
        <PronunciationSpeed />
      </View>
      <Tutor key={track.id} track={track} guideId={guideId} onGuideChange={onGuideChange} />
      <Review cards={due} onReview={onReview} />
      <Listening />
      <Pronunciation key={card.id} card={card} />
    </>
  );
}

const screen = StyleSheet.create({
  tutor: { gap: 14 },
  guide: { alignItems: 'center', gap: 8 },
  guideChoices: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: 8 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 7 },
  chip: { minHeight: 44, borderWidth: 1, borderColor: palette.line, borderRadius: 12, paddingHorizontal: 11, justifyContent: 'center' },
  disclosure: { minHeight: 44, paddingHorizontal: 8, flexDirection: 'row', alignItems: 'center', gap: 4 },
  input: { flex: 1, paddingHorizontal: 12, paddingVertical: 9, borderWidth: 1, borderColor: palette.line, borderRadius: 12, minHeight: 46, fontSize: 16, color: palette.ink },
  replyInput: { flex: 0 },
  result: { backgroundColor: palette.tint, padding: 13, borderRadius: 13, gap: 8 },
  phrase: { color: palette.ink, fontFamily: serif, fontSize: 26, lineHeight: 31 },
});
