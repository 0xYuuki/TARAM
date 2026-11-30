import React, { useEffect, useRef, useState } from 'react';
import { Image, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { AudioModule, RecordingPresets, setAudioModeAsync, useAudioPlayer, useAudioPlayerStatus, useAudioRecorder } from 'expo-audio';
import { CORPUS, SCENARIOS } from './corpus';
import { SourceLinks } from './Dictionary';
import { useText } from './languageContext';
import { ReferenceAudio } from './Learn';
import { discardRecording, readRecording } from './recording';
import { cardMeaning, requestCorpus } from './reviewedCorpus';
import { API_URL } from './sync';
import { createTutor } from './tutor';
import { getTutorProfile, TUTOR_PROFILES } from './tutorProfiles';
import { Button, Heading, Icon, palette, styles } from './ui';

const tutor = createTutor(CORPUS, { includeDrafts: true });
const prompts = ['promptMorning', 'promptExcuse', 'promptMarket'];
const tutorArtwork = {
  bulan: require('../assets/bulan-avatar.png'),
  haliya: require('../assets/haliya-avatar.png'),
};
const avatarSize = 56;
// Each 1536 × 1024 avatar sheet has two 576 px portrait tiles on the same row.
const avatarScale = avatarSize / 576;

function Tutor({ track, tutorId, onTutorChange }) {
  const t = useText();
  const profile = getTutorProfile(tutorId);
  const [query, setQuery] = useState('');
  const [scenario, setScenario] = useState('general');
  const [answer, setAnswer] = useState(null);
  const [speaking, setSpeaking] = useState(false);
  const [pending, setPending] = useState(false);
  const [example, setExample] = useState(null);
  const requestVersion = useRef(0);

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
    if (API_URL) {
      setPending(true);
      setAnswer(null);
      try {
        const result = await requestCorpus('/v1/corpus/tutor', {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ track: track.id, message: value.trim() }),
        });
        if (version !== requestVersion.current) return;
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
    if (version === requestVersion.current) setAnswer(tutor.ask(value, track.id, scenario));
  }

  return (
    <View style={styles.card}>
      <View style={styles.row}>
        <View aria-hidden style={screen.avatarFrame}>
          <Image testID="tutor-avatar" source={tutorArtwork[profile.id]} style={[screen.avatarArtwork, speaking && screen.speakingArtwork]} />
        </View>
        <View style={styles.rowText}>
          <Text style={styles.eyebrow}>{t('conversationTutor')}</Text>
          <Heading title={profile.name} detail={t('tutorIntro', { track: track.name })} />
        </View>
      </View>
      <View accessibilityRole="radiogroup" accessibilityLabel={t('chooseTutor')} style={screen.tutorChoices}>
        {TUTOR_PROFILES.map(option => {
          const selected = option.id === profile.id;
          return (
            <Pressable key={option.id} accessibilityRole="radio" aria-checked={selected} onPress={() => onTutorChange(option.id)}
              style={({ pressed }) => [screen.tutorChoice, selected && styles.selected, pressed && styles.pressed]}>
              {selected && <Icon name="check" size={16} color={palette.green} />}
              <Text style={styles.strong}>{option.name}</Text>
            </Pressable>
          );
        })}
      </View>
      <View style={screen.chips}>
        {SCENARIOS.map(item => (
          <Pressable key={item.id} accessibilityRole="button" accessibilityState={{ selected: scenario === item.id }}
            onPress={() => { requestVersion.current += 1; setPending(false); setScenario(item.id); setAnswer(null); }}
            style={[screen.chip, scenario === item.id && styles.selected]}>
            <Text style={styles.caption}>{t(`scenario.${item.id}`)}</Text>
          </Pressable>
        ))}
      </View>
      <TextInput accessibilityLabel={t('tutorInput')} value={query} onChangeText={setQuery} onSubmitEditing={() => submit()}
        returnKeyType="search" maxLength={240} placeholder={t('tutorPlaceholder')} placeholderTextColor="#606A5D" style={screen.input} />
      <Button icon="search" disabled={!query.trim()} onPress={() => submit()}>{t('findExpression')}</Button>
      <View style={screen.chips}>
        {prompts.map(prompt => <Pressable key={prompt} accessibilityRole="button" onPress={() => submit(t(prompt))} style={screen.chip}>
          <Text style={styles.caption}>{t(prompt)}</Text>
        </Pressable>)}
        {example && <Pressable accessibilityRole="button" onPress={() => submit(example)} style={screen.chip}>
          <Text style={styles.caption}>{t('tutorWritingExample')}</Text>
        </Pressable>}
      </View>
      {pending && <Text accessibilityLiveRegion="polite" style={styles.caption}>{t('dictionaryLoading')}</Text>}
      {answer && <View style={screen.result} accessibilityLiveRegion="polite">
        {answer.kind === 'reviewed' && <>
          <Text style={styles.eyebrow}>{t(answer.entry.validationStatus === 'pending' ? 'importedPrototype' : 'reviewedCorpus')}</Text>
          <Text style={screen.phrase}>{answer.entry.expression}</Text>
          <Text style={styles.body}>{answer.entry.meaning}</Text>
          <SourceLinks sources={answer.entry.sources} />
        </>}
        {answer.kind === 'reviewedChoices' && <>
          <Text style={styles.strong}>{t('clarify')}</Text>
          {answer.choices.some(entry => entry.validationStatus === 'pending') && <Text style={styles.caption}>{t('importedPrototype')}</Text>}
          {answer.choices.map(entry => <Button key={entry.id} kind="secondary" onPress={() => setAnswer({ kind: 'reviewed', entry })}>
            {`${entry.expression} · ${entry.meaning}`}
          </Button>)}
        </>}
        {answer.kind === 'knowledge' && <>
          <Text style={styles.eyebrow}>{t(answer.prototype ? 'importedPrototype' : 'reviewedCorpus')}</Text>
          <Text style={styles.body}>{answer.answer}</Text>
          <SourceLinks sources={answer.sources} />
        </>}
        {answer.kind === 'answer' && <>
          <Text style={styles.eyebrow}>{track.name.toUpperCase()} · {t('sample').toUpperCase()}</Text>
          <Text style={screen.phrase}>{answer.entry.expression}</Text>
          {answer.entry.usage && <Text style={styles.body}>{t(`usage.${answer.entry.conceptId}`)}</Text>}
          <ReferenceAudio key={answer.entry.id} uri={answer.entry.audioUri} onPlayingChange={setSpeaking} />
        </>}
        {answer.kind === 'clarify' && <>
          <Text style={styles.strong}>{t('clarify')}</Text>
          {answer.choices.map(choice => <Button key={choice.id} kind="secondary" onPress={() => setAnswer(tutor.resolveConcept(choice.id, track.id))}>
            {t(`concept.${choice.id}`)}
          </Button>)}
        </>}
        {answer.kind === 'missing' && <Text style={styles.body}>{t('tutorMissing', {
          track: track.name, meaning: t(`concept.${answer.concept.id}`), lesson: t('lessonTitle'),
        })}</Text>}
        {answer.kind === 'unsupported' && <Text style={styles.body}>{t('tutorUnsupported')}</Text>}
      </View>}
    </View>
  );
}

function Pronunciation({ card }) {
  const t = useText();
  const recorder = useAudioRecorder(RecordingPresets.HIGH_QUALITY);
  const [recording, setRecording] = useState(false);
  const [uri, setUri] = useState(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [recognitionAvailable, setRecognitionAvailable] = useState(false);
  const [transcribing, setTranscribing] = useState(false);
  const [transcript, setTranscript] = useState(null);
  const player = useAudioPlayer(uri);
  const playerStatus = useAudioPlayerStatus(player);
  const recordedUri = useRef(null);
  const active = useRef(false);
  const mounted = useRef(false);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      if (active.current) {
        active.current = false;
        void Promise.resolve().then(() => recorder.stop()).then(() => discardRecording(recorder.uri)).catch(() => {});
      }
      discardRecording(recordedUri.current);
    };
  }, [recorder]);

  useEffect(() => {
    if (!API_URL) return;
    let active = true;
    requestCorpus('/v1/speech/status').then(result => {
      if (active) setRecognitionAvailable(result.available === true);
    }).catch(() => {});
    return () => { active = false; };
  }, []);

  async function toggleRecording() {
    if (busy) return;
    setBusy(true);
    setMessage('');
    try {
      if (recording) {
        active.current = false;
        await recorder.stop();
        if (!mounted.current) {
          discardRecording(recorder.uri);
          return;
        }
        setRecording(false);
        recordedUri.current = recorder.uri;
        setUri(recorder.uri);
        await setAudioModeAsync({ allowsRecording: false });
        if (!recorder.uri) setMessage('recordingEmpty');
        return;
      }

      const permission = await AudioModule.requestRecordingPermissionsAsync();
      if (!mounted.current) return;
      if (!permission.granted) {
        setMessage('microphoneRequired');
        return;
      }
      if (playerStatus.playing) player.pause();
      discardRecording(recordedUri.current);
      recordedUri.current = null;
      setUri(null);
      setTranscript(null);
      await setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true });
      await recorder.prepareToRecordAsync();
      if (!mounted.current) return;
      recorder.record();
      active.current = true;
      setRecording(true);
    } catch {
      setMessage('recordingUnavailable');
    } finally {
      setBusy(false);
    }
  }

  async function togglePlayback() {
    try {
      if (playerStatus.playing) {
        player.pause();
        return;
      }
      if (playerStatus.didJustFinish || (playerStatus.duration > 0 && playerStatus.currentTime >= playerStatus.duration)) await player.seekTo(0);
      player.play();
    } catch {
      setMessage('audioError');
    }
  }

  async function recognize() {
    if (!uri || transcribing) return;
    setTranscribing(true);
    setMessage('');
    setTranscript(null);
    try {
      const body = await readRecording(uri, 6 * 1024 * 1024);
      const result = await requestCorpus('/v1/speech/transcribe', {
        method: 'POST', headers: { 'Content-Type': 'application/octet-stream' }, body,
      }, 45000);
      if (typeof result.transcript !== 'string') throw new Error('Invalid transcript response');
      if (mounted.current) setTranscript(result.transcript);
    } catch {
      if (mounted.current) setMessage('speechError');
    } finally {
      if (mounted.current) setTranscribing(false);
    }
  }

  return (
    <View style={styles.card}>
      <Heading title={t('pronunciation')} detail={t('pronunciationIntro')} />
      <Text style={screen.phrase}>{card.expression}</Text>
      <ReferenceAudio uri={card.audioUri} />
      <View style={screen.chips}>
        <Button icon={recording ? 'square' : 'mic'} onPress={toggleRecording} disabled={busy || transcribing}>{t(recording ? 'stopRecording' : 'record')}</Button>
        {uri && !recording && <Button icon={playerStatus.playing ? 'pause' : 'play'} kind="secondary" onPress={togglePlayback}>
          {t(playerStatus.playing ? 'pause' : 'playMine')}
        </Button>}
      </View>
      {recognitionAvailable && uri && !recording && <Button icon="file-text" kind="secondary" onPress={recognize} disabled={transcribing}>
        {t(transcribing ? 'transcribing' : 'transcribe')}
      </Button>}
      {transcript !== null && <View accessibilityLiveRegion="polite" style={screen.result}>
        <Text style={styles.strong}>{t('speechTranscript')}</Text>
        <Text style={styles.body}>{transcript || t('speechEmpty')}</Text>
      </View>}
      <Text style={styles.caption}>{t(recognitionAvailable ? 'speechConsent' : 'recordingFootnote')}</Text>
      {!!message && <Text accessibilityLiveRegion="polite" style={styles.status}>{t(message)}</Text>}
    </View>
  );
}

function Review({ cards, onReview }) {
  const t = useText();
  const [revealed, setRevealed] = useState(false);
  const card = cards[0];

  function grade(correct) {
    setRevealed(false);
    onReview(card.id, correct);
  }

  return (
    <View style={styles.card}>
      <View style={styles.row}><Icon name="repeat" color={palette.green} /><Text style={styles.strong}>{t('wordReview')}</Text></View>
      {card ? <>
        <Text style={styles.body}>{t('reviewsDue', { count: cards.length, meaning: cardMeaning(t, card) })}</Text>
        {card.validationStatus === 'pending' && <Text style={styles.caption}>{t('importedPrototype')}</Text>}
        {revealed ? <>
          <Text style={screen.phrase}>{card.expression}</Text>
          <View style={screen.chips}>
            <Button kind="secondary" onPress={() => grade(false)}>{t('reviewAgain')}</Button>
            <Button onPress={() => grade(true)}>{t('remembered')}</Button>
          </View>
        </> : <Button kind="secondary" onPress={() => setRevealed(true)}>{t('showAnswer')}</Button>}
      </> : <Text style={styles.body}>{t('reviewsEmpty')}</Text>}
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
      <Heading title={t('listeningPractice')} detail={t('listeningPrompt')} />
      <Text style={styles.caption}>{t('importedPrototype')}</Text>
      {clip && <>
        <Text style={styles.body}>{clip.prompt}</Text>
        <ReferenceAudio key={clip.id} uri={`${API_URL}${clip.audioPath}`} stream />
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

export function Practice({ track, card, due, tutorId, onTutorChange, onReview }) {
  const t = useText();

  return (
    <>
      <Heading title={t('practice')} detail={t('practiceIntro')} />
      <Review cards={due} onReview={onReview} />
      <Tutor key={track.id} track={track} tutorId={tutorId} onTutorChange={onTutorChange} />
      <Listening />
      <Pronunciation key={card.id} card={card} />
    </>
  );
}

const screen = StyleSheet.create({
  avatarFrame: { width: avatarSize, height: avatarSize, borderRadius: 12, overflow: 'hidden', backgroundColor: '#F8E8CE' },
  avatarArtwork: { position: 'absolute', width: 1536 * avatarScale, height: 1024 * avatarScale, left: -169 * avatarScale, top: -240 * avatarScale },
  speakingArtwork: { left: -793 * avatarScale },
  tutorChoices: { flexDirection: 'row', gap: 7 },
  tutorChoice: { flex: 1, minHeight: 44, flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: 5, borderWidth: 1, borderColor: palette.line, borderRadius: 12, paddingHorizontal: 8 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 7 },
  chip: { minHeight: 44, borderWidth: 1, borderColor: palette.line, borderRadius: 12, paddingHorizontal: 11, justifyContent: 'center' },
  input: { paddingHorizontal: 12, paddingVertical: 10, borderWidth: 1, borderColor: '#A5B3A7', borderRadius: 12, minHeight: 49, fontSize: 16, color: palette.ink },
  result: { backgroundColor: palette.mint, padding: 13, borderRadius: 13, gap: 8 },
  phrase: { color: palette.forest, fontWeight: '800', fontSize: 24, lineHeight: 29 },
});
