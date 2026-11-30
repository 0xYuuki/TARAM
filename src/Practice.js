import React, { useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { AudioModule, RecordingPresets, setAudioModeAsync, useAudioPlayer, useAudioPlayerStatus, useAudioRecorder } from 'expo-audio';
import { CORPUS, SCENARIOS } from './corpus';
import { ReferenceAudio } from './Learn';
import { discardRecording } from './recording';
import { createTutor } from './tutor';
import { Button, Heading, Icon, palette, styles } from './ui';

const tutor = createTutor(CORPUS, { includeDrafts: true });
const prompts = ['Good morning', 'Excuse me', 'Where is the market?'];

function Tutor({ track }) {
  const [query, setQuery] = useState('');
  const [scenario, setScenario] = useState('general');
  const [answer, setAnswer] = useState(null);

  function submit(value = query) {
    if (!value.trim()) return;
    setQuery(value);
    setAnswer(tutor.ask(value, track.id, scenario));
  }

  return (
    <View style={styles.card}>
      <Heading title="Conversation tutor" detail={`Find an expression in ${track.name}.`} />
      <View style={screen.chips}>
        {SCENARIOS.map(item => (
          <Pressable key={item.id} accessibilityRole="button" accessibilityState={{ selected: scenario === item.id }}
            onPress={() => { setScenario(item.id); setAnswer(null); }} style={[screen.chip, scenario === item.id && styles.selected]}>
            <Text style={styles.caption}>{item.title}</Text>
          </Pressable>
        ))}
      </View>
      <TextInput accessibilityLabel="Expression or question" value={query} onChangeText={setQuery} onSubmitEditing={() => submit()}
        returnKeyType="search" maxLength={240} placeholder="How do I say good morning?" placeholderTextColor="#606A5D" style={screen.input} />
      <Button icon="search" disabled={!query.trim()} onPress={() => submit()}>Find expression</Button>
      <View style={screen.chips}>
        {prompts.map(prompt => <Pressable key={prompt} accessibilityRole="button" onPress={() => submit(prompt)} style={screen.chip}>
          <Text style={styles.caption}>{prompt}</Text>
        </Pressable>)}
      </View>
      {answer && <View style={screen.result} accessibilityLiveRegion="polite">
        {answer.kind === 'answer' && <>
          <Text style={styles.eyebrow}>{track.name.toUpperCase()} · SAMPLE</Text>
          <Text style={screen.phrase}>{answer.entry.expression}</Text>
          <Text style={styles.body}>{answer.entry.usage}</Text>
          <ReferenceAudio key={answer.entry.id} uri={answer.entry.audioUri} />
        </>}
        {answer.kind === 'clarify' && <>
          <Text style={styles.strong}>Which meaning do you intend?</Text>
          {answer.choices.map(choice => <Button key={choice.id} kind="secondary" onPress={() => setAnswer(tutor.resolveConcept(choice.id, track.id))}>
            {choice.label}
          </Button>)}
        </>}
        {answer.kind === 'missing' && <Text style={styles.body}>{track.name} has no entry for “{answer.concept.label}” in this prototype. Try a greeting or use the First greetings lesson.</Text>}
        {answer.kind === 'unsupported' && <Text style={styles.body}>Taram couldn’t find a matching meaning. Try one of the sample prompts.</Text>}
      </View>}
    </View>
  );
}

function Pronunciation({ card }) {
  const recorder = useAudioRecorder(RecordingPresets.HIGH_QUALITY);
  const [recording, setRecording] = useState(false);
  const [uri, setUri] = useState(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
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
        if (!recorder.uri) setMessage('No recording was saved. Try again.');
        return;
      }

      const permission = await AudioModule.requestRecordingPermissionsAsync();
      if (!mounted.current) return;
      if (!permission.granted) {
        setMessage('Microphone access is needed to record your practice.');
        return;
      }
      if (playerStatus.playing) player.pause();
      discardRecording(recordedUri.current);
      recordedUri.current = null;
      setUri(null);
      await setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true });
      await recorder.prepareToRecordAsync();
      if (!mounted.current) return;
      recorder.record();
      active.current = true;
      setRecording(true);
    } catch {
      setMessage('Recording is unavailable on this device right now.');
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
      setMessage('Could not play this recording.');
    }
  }

  return (
    <View style={styles.card}>
      <Heading title="Pronunciation practice" detail="Say the sample phrase, then play back your recording." />
      <Text style={screen.phrase}>{card.expression}</Text>
      <ReferenceAudio uri={card.audioUri} />
      <View style={screen.chips}>
        <Button icon={recording ? 'square' : 'mic'} onPress={toggleRecording} disabled={busy}>{recording ? 'Stop recording' : 'Record'}</Button>
        {uri && !recording && <Button icon={playerStatus.playing ? 'pause' : 'play'} kind="secondary" onPress={togglePlayback}>
          {playerStatus.playing ? 'Pause' : 'Play mine'}
        </Button>}
      </View>
      <Text style={styles.caption}>Practice recordings stay on this device and are temporary.</Text>
      {!!message && <Text accessibilityLiveRegion="polite" style={styles.status}>{message}</Text>}
    </View>
  );
}

function Review({ cards, onReview }) {
  const [revealed, setRevealed] = useState(false);
  const card = cards[0];

  function grade(correct) {
    setRevealed(false);
    onReview(card.id, correct);
  }

  return (
    <View style={styles.card}>
      <View style={styles.row}><Icon name="repeat" color={palette.green} /><Text style={styles.strong}>Word review</Text></View>
      {card ? <>
        <Text style={styles.body}>{cards.length} due · How do you say “{card.meaning}”?</Text>
        {revealed ? <>
          <Text style={screen.phrase}>{card.expression}</Text>
          <View style={screen.chips}>
            <Button kind="secondary" onPress={() => grade(false)}>Review again</Button>
            <Button onPress={() => grade(true)}>I remembered</Button>
          </View>
        </> : <Button kind="secondary" onPress={() => setRevealed(true)}>Show answer</Button>}
      </> : <Text style={styles.body}>You’re caught up. Complete a lesson to schedule a review.</Text>}
    </View>
  );
}

export function Practice({ track, cards, due, onReview }) {
  return (
    <>
      <Heading title="Practice" detail="Review words, find expressions, and practice speaking." />
      <Review cards={due} onReview={onReview} />
      <Tutor key={track.id} track={track} />
      <Pronunciation key={cards[0].id} card={cards[0]} />
    </>
  );
}

const screen = StyleSheet.create({
  chips: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 7 },
  chip: { minHeight: 44, borderWidth: 1, borderColor: palette.line, borderRadius: 12, paddingHorizontal: 11, justifyContent: 'center' },
  input: { paddingHorizontal: 12, paddingVertical: 10, borderWidth: 1, borderColor: '#A5B3A7', borderRadius: 12, minHeight: 49, fontSize: 16, color: palette.ink },
  result: { backgroundColor: palette.mint, padding: 13, borderRadius: 13, gap: 8 },
  phrase: { color: palette.forest, fontWeight: '800', fontSize: 24, lineHeight: 29 },
});
