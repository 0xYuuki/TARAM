import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Platform, Pressable, ScrollView, StatusBar, StyleSheet, Text, View } from 'react-native';
import { randomUUID } from 'expo-crypto';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { CORPUS, getLesson, getTrack, TRACKS } from './corpus';
import { Compare, LearnHome, Lesson } from './Learn';
import { Practice } from './Practice';
import { acknowledge, addAttempt, createProgress, pendingAttempts, recordReview } from './progress';
import { readProgress, writeProgress } from './storage';
import { syncConfigured, uploadAttempts } from './sync';
import { Button, Heading, Icon, palette, styles } from './ui';

const TABS = [
  { id: 'learn', label: 'Learn', icon: 'book-open' },
  { id: 'practice', label: 'Practice', icon: 'message-circle' },
  { id: 'progress', label: 'Progress', icon: 'bar-chart-2' },
];

function Progress({ progress, onSync, syncing, onRemove }) {
  const pending = pendingAttempts(progress).length;
  const completed = new Set(progress.attempts.map(attempt => attempt.lessonId)).size;
  const average = progress.attempts.length
    ? Math.round(progress.attempts.reduce((sum, attempt) => sum + attempt.correct / attempt.total, 0) / progress.attempts.length * 100)
    : 0;

  return (
    <>
      <Heading title="Your progress" detail="See your practice across all three tracks." />
      <View style={screen.statGrid}>
        <View style={[styles.card, screen.stat]}><Text style={screen.statValue}>{completed}</Text><Text style={styles.caption}>Lessons completed</Text></View>
        <View style={[styles.card, screen.stat]}><Text style={screen.statValue}>{progress.attempts.length ? `${average}%` : '—'}</Text><Text style={styles.caption}>Average score</Text></View>
      </View>
      <View style={styles.card}>
        <Text style={styles.strong}>Recent lessons</Text>
        {progress.attempts.length ? [...progress.attempts].reverse().slice(0, 5).map(attempt => (
          <View key={attempt.id} style={styles.row}>
            <View style={styles.rowText}>
              <Text style={styles.body}>First greetings · {getTrack(attempt.trackId)?.name ?? attempt.trackId}</Text>
              <Text style={styles.caption}>{new Date(attempt.completedAt).toLocaleDateString()}</Text>
            </View>
            <Text style={styles.strong}>{attempt.correct}/{attempt.total}</Text>
          </View>
        )) : <Text style={styles.body}>Complete a lesson to see your results here.</Text>}
      </View>
      <View style={styles.card}>
        <Text style={styles.strong}>Offline lessons</Text>
        {progress.offline.length ? progress.offline.map(trackId => (
          <View key={trackId} style={styles.row}>
            <Text style={[styles.body, styles.rowText]}>{getTrack(trackId)?.name} · First greetings</Text>
            <Button kind="secondary" onPress={() => onRemove(trackId)}>Remove</Button>
          </View>
        )) : <Text style={styles.body}>Saved lessons appear here.</Text>}
      </View>
      <View style={styles.card}>
        <Text style={styles.strong}>Progress sync</Text>
        <Text style={styles.body}>{syncConfigured ? `${pending} ${pending === 1 ? 'attempt' : 'attempts'} waiting to sync.` : 'Progress is saved on this device. Connect a Taram server to sync.'}</Text>
        {syncConfigured && <Button icon="refresh-cw" onPress={onSync} disabled={syncing || pending === 0}>{syncing ? 'Syncing…' : 'Sync now'}</Button>}
      </View>
    </>
  );
}

function Shell() {
  const [progress, setProgress] = useState(null);
  const [loadError, setLoadError] = useState(false);
  const [tab, setTab] = useState('learn');
  const [view, setView] = useState('home');
  const [result, setResult] = useState(null);
  const [notice, setNotice] = useState('');
  const [saveError, setSaveError] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const stateRef = useRef(null);
  const writes = useRef(Promise.resolve());
  const working = useRef(false);
  const session = useRef(null);
  const scroller = useRef(null);

  const load = useCallback(async () => {
    setLoadError(false);
    try {
      const stored = await readProgress();
      stateRef.current = { ...createProgress(), ...stored };
      setProgress(stateRef.current);
    } catch {
      setLoadError(true);
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  const update = useCallback(transform => {
    const value = transform(stateRef.current);
    stateRef.current = value;
    setProgress(value);
    writes.current = writes.current.then(() => writeProgress(value)).then(() => {
      setSaveError(false);
      return true;
    }).catch(() => {
      setSaveError(true);
      return false;
    });
    return writes.current;
  }, []);

  const syncNow = useCallback(async (showStatus = true) => {
    if (!syncConfigured || working.current || !stateRef.current) return;
    if (!pendingAttempts(stateRef.current).length) return;

    working.current = true;
    setSyncing(true);
    try {
      if (!stateRef.current.syncToken) {
        await update(value => ({ ...value, syncToken: `${randomUUID()}${randomUUID()}` }));
      }
      if (!await writes.current) return;

      const { syncToken } = stateRef.current;
      const attempts = pendingAttempts(stateRef.current);
      const ids = await uploadAttempts(syncToken, attempts.slice(0, 100));
      const saved = await update(value => acknowledge(value, ids));
      if (showStatus && saved) setNotice('Progress synced.');
    } catch {
      if (showStatus) setNotice('Could not sync. Your attempts are still available on this device.');
    } finally {
      working.current = false;
      setSyncing(false);
    }
  }, [update]);

  const ready = progress !== null;
  useEffect(() => {
    if (!syncConfigured || !ready) return;
    const retry = setInterval(() => { void syncNow(false); }, 15000);
    return () => clearInterval(retry);
  }, [ready, syncNow]);

  useEffect(() => { scroller.current?.scrollTo({ y: 0, animated: false }); }, [tab, view]);

  const track = getTrack(progress?.trackId) ?? TRACKS[0];
  const lesson = useMemo(() => getLesson(track.id), [track.id]);

  function changeTab(next) {
    setNotice('');
    setView('home');
    setTab(next);
  }

  function startLesson() {
    session.current = randomUUID();
    if (!progress.trackId) void update(value => ({ ...value, trackId: track.id }));
    setNotice('');
    setView('lesson');
  }

  function completeLesson(results) {
    if (!session.current) return;
    const correct = results.filter(item => item.correct).length;
    const attempt = {
      id: session.current, trackId: track.id, lessonId: lesson.id,
      corpusVersion: CORPUS.version, correct, total: results.length, completedAt: new Date().toISOString(),
    };
    session.current = null;
    void update(value => addAttempt(value, attempt, results)).then(saved => {
      if (saved) void syncNow(false);
    });
    setResult(attempt);
    setView('result');
  }

  function saveOffline() {
    void update(value => ({ ...value, trackId: track.id, offline: [...new Set([...value.offline, track.id])] })).then(saved => {
      if (saved) setNotice('First greetings is available offline.');
    });
  }

  if (!progress) {
    return <SafeAreaView style={screen.loading}>
      {loadError ? <>
        <Text style={styles.body}>Taram couldn’t load your saved progress.</Text>
        <Button onPress={load}>Try again</Button>
      </> : <ActivityIndicator color={palette.green} size="large" accessibilityLabel="Loading Taram" />}
    </SafeAreaView>;
  }

  const completed = progress.attempts.some(attempt => attempt.lessonId === lesson.id);
  const due = lesson.cards.filter(card => progress.reviews[card.id]?.dueAt <= Date.now());

  return (
    <SafeAreaView style={screen.safe} edges={['top', 'bottom', 'left', 'right']}>
      <View style={screen.shell}>
        <View style={screen.header}>
          <View style={screen.brandMark}><Icon name="message-square" size={20} color="#F6F7DE" /></View>
          <Text style={screen.brand}>Taram</Text>
          <View style={screen.headerTrack}><Icon name="map-pin" size={14} color={palette.green} /><Text style={screen.headerTrackText}>{track.name}</Text></View>
        </View>
        <ScrollView ref={scroller} style={screen.scroll} contentContainerStyle={screen.content} keyboardShouldPersistTaps="handled">
          {!!notice && <Text accessibilityLiveRegion="polite" style={screen.notice}>{notice}</Text>}
          {saveError && <Text accessibilityLiveRegion="polite" style={styles.status}>Could not save progress on this device. Keep the app open and try another action.</Text>}
          {tab === 'learn' && view === 'home' && <LearnHome track={track} lesson={lesson} offline={progress.offline.includes(track.id)} completed={completed}
            onStart={startLesson} onDownload={saveOffline} onCompare={() => { setNotice(''); setView('compare'); }}
            onTrack={id => { setNotice(''); void update(value => ({ ...value, trackId: id })); }} />}
          {tab === 'learn' && view === 'lesson' && <Lesson key={session.current} lesson={lesson} onClose={() => setView('home')} onComplete={completeLesson} />}
          {tab === 'learn' && view === 'compare' && <Compare onClose={() => setView('home')} />}
          {tab === 'learn' && view === 'result' && <View style={styles.card}>
            <Icon name="check-circle" size={36} color={palette.green} />
            <Heading title="Lesson complete" detail={`${result.correct} of ${result.total} correct · ${track.name}`} />
            <Text style={styles.body}>Word reviews are scheduled from your answers.</Text>
            <Button onPress={() => setView('home')}>Back to Learn</Button>
          </View>}
          {tab === 'practice' && <Practice track={track} cards={lesson.cards} due={due} onReview={(id, correct) => { void update(value => recordReview(value, id, correct)); }} />}
          {tab === 'progress' && <Progress progress={progress} syncing={syncing} onSync={() => { void syncNow(); }}
            onRemove={id => { void update(value => ({ ...value, offline: value.offline.filter(item => item !== id) })); }} />}
        </ScrollView>
        <View style={screen.navigation}>
          {TABS.map(item => {
            const selected = tab === item.id;
            return <Pressable key={item.id} accessibilityRole="tab" accessibilityState={{ selected }} onPress={() => changeTab(item.id)} style={screen.tab}>
              <View style={[screen.tabIcon, selected && screen.activeTab]}><Icon name={item.icon} size={19} color={selected ? palette.green : palette.muted} /></View>
              <Text style={[screen.tabLabel, selected && screen.activeLabel]}>{item.label}</Text>
            </Pressable>;
          })}
        </View>
      </View>
    </SafeAreaView>
  );
}

export default function App() {
  return <SafeAreaProvider><StatusBar barStyle="dark-content" /><Shell /></SafeAreaProvider>;
}

const screen = StyleSheet.create({
  safe: { flex: 1, backgroundColor: Platform.OS === 'web' ? '#E9ECE4' : palette.canvas },
  loading: { alignItems: 'center', justifyContent: 'center', gap: 12, padding: 20, flex: 1, backgroundColor: palette.canvas },
  shell: { width: '100%', maxWidth: 560, alignSelf: 'center', flex: 1, backgroundColor: palette.canvas },
  header: { height: 68, paddingHorizontal: 19, alignItems: 'center', flexDirection: 'row', gap: 9 },
  brandMark: { width: 37, height: 37, borderRadius: 11, backgroundColor: palette.forest, alignItems: 'center', justifyContent: 'center' },
  brand: { color: palette.ink, flex: 1, fontWeight: '900', fontSize: 26, letterSpacing: -0.9 },
  headerTrack: { flexDirection: 'row', gap: 5, alignItems: 'center', backgroundColor: palette.mint, borderRadius: 16, paddingHorizontal: 10, paddingVertical: 6 },
  headerTrackText: { color: palette.green, fontWeight: '700', fontSize: 13 },
  scroll: { flex: 1 },
  content: { paddingHorizontal: 17, paddingTop: 5, paddingBottom: 24, gap: 14 },
  navigation: { minHeight: 66, borderTopWidth: 1, borderTopColor: palette.line, backgroundColor: palette.surface, flexDirection: 'row', alignItems: 'center', paddingVertical: 4 },
  tab: { minHeight: 54, flex: 1, gap: 2, alignItems: 'center', justifyContent: 'center' },
  tabIcon: { height: 31, width: 54, borderRadius: 13, justifyContent: 'center', alignItems: 'center' },
  activeTab: { backgroundColor: palette.mint },
  tabLabel: { fontSize: 12, color: palette.muted, fontWeight: '600' },
  activeLabel: { color: palette.green, fontWeight: '800' },
  notice: { borderRadius: 12, backgroundColor: palette.mint, color: palette.forest, padding: 10, fontSize: 14 },
  statGrid: { flexDirection: 'row', gap: 9 },
  stat: { flex: 1 },
  statValue: { color: palette.green, fontSize: 31, fontWeight: '800' },
});
