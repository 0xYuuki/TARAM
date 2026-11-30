import React, { useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useAudioPlayer, useAudioPlayerStatus } from 'expo-audio';
import { CORPUS, TRACKS } from './corpus';
import { Button, Heading, Icon, IconButton, palette, styles } from './ui';

export function ReferenceAudio({ uri }) {
  const player = useAudioPlayer(uri, { downloadFirst: true });
  const status = useAudioPlayerStatus(player);
  const [error, setError] = useState(false);

  if (!uri) return <Text style={styles.caption}>Reference audio is awaiting review.</Text>;

  async function toggle() {
    setError(false);
    try {
      if (status.playing) {
        player.pause();
        return;
      }
      if (status.didJustFinish || (status.duration > 0 && status.currentTime >= status.duration)) await player.seekTo(0);
      player.play();
    } catch {
      setError(true);
    }
  }

  return (
    <View style={styles.row}>
      <Button kind="secondary" icon={status.playing ? 'pause' : 'volume-2'} onPress={toggle}>
        {status.playing ? 'Pause audio' : 'Play audio'}
      </Button>
      {error && <Text style={styles.status}>Could not play this recording.</Text>}
    </View>
  );
}

export function LearnHome({ track, lesson, offline, completed, onTrack, onDownload, onStart, onCompare }) {
  return (
    <>
      <View style={screen.hero}>
        <View pointerEvents="none" style={screen.heroArt}>
          <View style={[screen.halo, screen.haloOuter]} />
          <View style={[screen.halo, screen.haloInner]} />
          <View style={screen.heroGlyph}><Icon name="message-circle" size={44} color={palette.lime} /></View>
        </View>
        <Text style={screen.heroLabel}>CENTRAL BIKOL · {track.name.toUpperCase()}</Text>
        <Text accessibilityRole="header" style={screen.heroTitle}>First greetings</Text>
        <Text style={screen.heroDetail}>Learn how to greet someone and say thank you.</Text>
        <Button style={screen.heroButton} kind="bright" icon="arrow-right" onPress={onStart}>{completed ? 'Practice again' : 'Start lesson'}</Button>
      </View>

      <Heading title="Your track" />
      <View style={screen.trackGrid}>
        {TRACKS.map(item => {
          const active = item.id === track.id;
          return (
            <Pressable key={item.id} accessibilityRole="button" accessibilityState={{ selected: active }} onPress={() => onTrack(item.id)}
              style={({ pressed }) => [screen.trackTile, active && screen.activeTile, pressed && styles.pressed]}>
              <View style={[screen.trackMark, { backgroundColor: item.color }]}><Text style={screen.trackLetter}>{item.mark}</Text></View>
              <Text style={screen.trackName}>{item.name}</Text>
              <Text style={styles.caption}>{item.id === 'partido' ? 'Goa' : 'Central Bikol'}</Text>
            </Pressable>
          );
        })}
      </View>

      <Heading title="Your lesson" />
      <Pressable accessibilityRole="button" accessibilityLabel="Open First greetings" onPress={onStart} style={({ pressed }) => [styles.card, styles.row, pressed && styles.pressed]}>
        <View style={screen.lessonIcon}><Icon name="book-open" color={palette.green} /></View>
        <View style={styles.rowText}>
          <Text style={styles.strong}>{lesson.title}</Text>
          <Text style={styles.caption}>{lesson.cards.length} expressions{completed ? ' · Completed' : ''}</Text>
        </View>
        <Icon name="chevron-right" color={palette.muted} />
      </Pressable>
      <View style={screen.actions}>
        <Button kind="secondary" style={screen.flexButton} icon={offline ? 'check' : 'download'} disabled={offline} onPress={onDownload}>
          {offline ? 'Saved offline' : 'Save offline'}
        </Button>
        <Button kind="secondary" style={screen.flexButton} icon="layers" onPress={onCompare}>Compare tracks</Button>
      </View>
      <Text style={styles.caption}>Prototype lesson. Expressions are samples awaiting native-speaker review.</Text>
    </>
  );
}

function makeQuestions(cards) {
  return cards.map((card, index) => ({
    card,
    options: cards.map((_, offset) => cards[(2 * index + offset + 1) % cards.length]),
  }));
}

export function Lesson({ lesson, onClose, onComplete }) {
  const questions = useMemo(() => makeQuestions(lesson.cards), [lesson]);
  const [step, setStep] = useState(0);
  const [quiz, setQuiz] = useState(false);
  const [choice, setChoice] = useState(null);
  const [results, setResults] = useState([]);
  const card = lesson.cards[step];
  const last = step === lesson.cards.length - 1;
  const answered = choice !== null;

  function next() {
    if (!quiz) {
      if (last) {
        setQuiz(true);
        setStep(0);
      } else {
        setStep(step + 1);
      }
      return;
    }

    const nextResults = [...results, { id: card.id, correct: choice === card.id }];
    if (last) {
      onComplete(nextResults);
      return;
    }
    setResults(nextResults);
    setChoice(null);
    setStep(step + 1);
  }

  return (
    <>
      <View style={styles.row}>
        <IconButton icon="arrow-left" label="Back to lessons" onPress={onClose} />
        <View style={styles.rowText}>
          <Text style={styles.eyebrow}>{lesson.track.name.toUpperCase()} · {quiz ? 'PRACTICE' : 'LEARN'}</Text>
          <Text style={styles.caption}>{step + 1} of {lesson.cards.length}</Text>
        </View>
      </View>
      <View accessibilityRole="progressbar" accessibilityValue={{ min: 0, max: lesson.cards.length, now: step + 1 }} style={screen.bar}>
        <View style={[screen.barFill, { width: `${(step + 1) / lesson.cards.length * 100}%` }]} />
      </View>
      {quiz ? (
        <>
          <Heading title={`How do you say “${card.meaning}”?`} />
          {questions[step].options.map(option => {
            const selected = choice === option.id;
            return (
              <Pressable key={option.id} accessibilityRole="button" accessibilityState={{ selected, disabled: answered }} disabled={answered}
                onPress={() => setChoice(option.id)} style={[styles.card, selected && styles.selected]}>
                <Text style={styles.strong}>{option.expression}</Text>
              </Pressable>
            );
          })}
          {answered && <Text accessibilityLiveRegion="polite" style={choice === card.id ? styles.body : styles.status}>
            {choice === card.id ? 'Correct.' : `Answer: ${card.expression}`}
          </Text>}
        </>
      ) : (
        <View style={styles.card}>
          <Text style={styles.eyebrow}>{card.meaning.toUpperCase()}</Text>
          <Text accessibilityRole="header" style={screen.expression}>{card.expression}</Text>
          <Text style={styles.body}>{card.usage}</Text>
          <ReferenceAudio key={card.id} uri={card.audioUri} />
        </View>
      )}
      <Button icon="arrow-right" disabled={quiz && !answered} onPress={next}>
        {last ? quiz ? 'Finish lesson' : 'Start practice' : 'Continue'}
      </Button>
    </>
  );
}

export function Compare({ onClose }) {
  return (
    <>
      <IconButton icon="arrow-left" label="Back to lessons" onPress={onClose} />
      <Heading title="Compare tracks" detail="See how the same meaning is expressed across the three tracks." />
      {CORPUS.concepts.slice(0, 3).map(concept => (
        <View key={concept.id} style={styles.card}>
          <Text style={styles.strong}>{concept.label}</Text>
          {TRACKS.map(track => {
            const entry = CORPUS.entries.find(item => item.trackId === track.id && item.conceptId === concept.id);
            return <View key={track.id} style={screen.comparisonRow}>
              <Text style={styles.caption}>{track.name}</Text>
              <Text style={screen.comparisonText}>{entry?.expression ?? 'Unavailable'}</Text>
            </View>;
          })}
        </View>
      ))}
      <Text style={styles.caption}>Sample entries are shared across the three tracks until locally reviewed material is added.</Text>
    </>
  );
}

const screen = StyleSheet.create({
  hero: { minHeight: 218, backgroundColor: palette.forest, borderRadius: 24, padding: 22, gap: 10, overflow: 'hidden' },
  heroLabel: { alignSelf: 'flex-start', color: '#EAEDA6', fontSize: 12, fontWeight: '800', letterSpacing: 0.8 },
  heroTitle: { color: '#FFFDF1', fontSize: 35, lineHeight: 41, letterSpacing: -1.3, fontWeight: '800', maxWidth: '85%' },
  heroDetail: { color: '#E1E9DE', fontSize: 15, lineHeight: 21, maxWidth: 230 },
  heroButton: { alignSelf: 'flex-start', marginTop: 6 },
  heroArt: { position: 'absolute', width: 201, height: 209, right: -52, bottom: -34, opacity: 0.8 },
  halo: { position: 'absolute', borderRadius: 120, borderWidth: 1, borderColor: '#83AD8B' },
  haloOuter: { width: 186, height: 186, top: 1, left: 1 },
  haloInner: { width: 156, height: 156, top: 16, left: 16 },
  heroGlyph: { position: 'absolute', width: 88, height: 88, top: 50, left: 48, transform: [{ rotate: '-14deg' }], borderRadius: 27, alignItems: 'center', justifyContent: 'center', backgroundColor: '#2C6952' },
  trackGrid: { flexDirection: 'row', gap: 8 },
  trackTile: { flex: 1, borderWidth: 1, borderColor: palette.line, backgroundColor: palette.surface, borderRadius: 16, paddingHorizontal: 8, paddingVertical: 10, alignItems: 'center', gap: 4 },
  activeTile: { borderColor: palette.green, backgroundColor: palette.mint },
  trackMark: { width: 31, height: 31, borderRadius: 10, justifyContent: 'center', alignItems: 'center', marginBottom: 3 },
  trackLetter: { color: '#FFFFFF', fontWeight: '800', fontSize: 15 },
  trackName: { color: palette.ink, fontSize: 14, fontWeight: '800' },
  lessonIcon: { width: 46, height: 46, borderRadius: 14, alignItems: 'center', justifyContent: 'center', backgroundColor: palette.peach },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 9 },
  flexButton: { flexGrow: 1 },
  bar: { height: 8, borderRadius: 6, backgroundColor: '#DDE5DA', overflow: 'hidden' },
  barFill: { height: 8, borderRadius: 6, backgroundColor: palette.green },
  expression: { color: palette.forest, fontSize: 36, lineHeight: 42, fontWeight: '800', letterSpacing: -1.1 },
  comparisonRow: { flexDirection: 'row', justifyContent: 'space-between', gap: 9 },
  comparisonText: { color: palette.ink, fontSize: 15, flexShrink: 1, fontWeight: '600', textAlign: 'right' },
});
