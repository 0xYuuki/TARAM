import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Image, Keyboard, Modal, Platform, Pressable, ScrollView, StatusBar, StyleSheet, Text, View } from 'react-native';
import { randomUUID } from 'expo-crypto';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { CORPUS, getLesson, getTrack, resolveLessonId, TRACKS, UNITS } from './corpus';
import { Dictionary } from './Dictionary';
import { GuidedLesson } from './GuidedLesson';
import { createGuidedSession, guidedReviewResults, NAGA_MEETING } from './guidedProgress';
import { LanguageContext, useText } from './languageContext';
import { Compare, LearnHome, Lesson } from './Learn';
import { createTranslator, getLanguage, LANGUAGES } from './localization';
import { Practice } from './Practice';
import { useReviewedLessons } from './reviewedCorpus';
import { acknowledge, addAttempt, pendingAttempts, recordReview, restoreProgress } from './progress';
import { readProgress, writeProgress } from './storage';
import { syncConfigured, uploadAttempts } from './sync';
import { Button, Heading, Icon, palette, styles } from './ui';
import { WordAudioProvider } from './WordAudio';

const TABS = [
  { id: 'learn', icon: 'book-open' },
  { id: 'practice', icon: 'message-circle' },
  { id: 'progress', icon: 'bar-chart-2' },
];

const wordmark = require('../assets/taram-wordmark.png');

function GuidedResults({ details }) {
  const t = useText();
  return <>
    <Text style={styles.strong}>{t('guidedQuizResult', { correct: details.quizCorrect, total: details.quizTotal })}</Text>
    {details.turns.map(turn => {
      const goal = NAGA_MEETING.turns.find(item => item.id === turn.id);
      if (!goal) return null;
      return <View key={turn.id} style={styles.row}>
        <Icon name={turn.completed ? 'check-circle' : 'rotate-ccw'} color={turn.completed ? palette.green : palette.rust} size={16} />
        <Text style={[styles.body, styles.rowText]}>{t(goal.goalKey)}</Text>
        <Text style={styles.caption}>{t(!turn.completed ? 'guidedGoalSkipped' : turn.needsReview ? 'guidedGoalAssisted' : 'guidedGoalMet')}</Text>
      </View>;
    })}
  </>;
}

function LanguagePicker({ visible, current, onSelect, onClose }) {
  const t = useText();

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <View style={screen.modalBackdrop}>
        <View accessibilityViewIsModal style={[styles.card, screen.languagePanel]}>
          <Heading title={t('appLanguage')} />
          <View accessibilityRole="radiogroup" accessibilityLabel={t('appLanguage')} style={screen.languageList}>
            {LANGUAGES.map(language => {
              const checked = current === language.id;
              return (
                <Pressable key={language.id} accessibilityRole="radio" accessibilityLabel={language.label}
                  aria-checked={checked} onPress={() => onSelect(language.id)}
                  style={({ pressed }) => [screen.languageOption, checked && styles.selected, pressed && styles.pressed]}>
                  <Text style={[styles.strong, styles.rowText]}>{language.label}</Text>
                  <Icon name={checked ? 'check-circle' : 'circle'} color={checked ? palette.green : palette.muted} size={19} />
                </Pressable>
              );
            })}
          </View>
          <Button onPress={onClose}>{t('done')}</Button>
        </View>
      </View>
    </Modal>
  );
}

function Progress({ progress, onSync, syncing, onRemove }) {
  const t = useText();
  const pending = pendingAttempts(progress).length;
  const completed = new Set(progress.attempts.map(attempt => attempt.lessonId)).size;
  const offlineLessons = progress.offline.map(id => {
    const bundled = resolveLessonId(id);
    if (bundled) return { id, track: bundled.track, title: t(bundled.unit.titleKey) };
    const track = TRACKS.find(item => id.startsWith(`${item.id}-`));
    return track && { id, track, title: progress.reviewedLessonTitles[id] ?? id };
  }).filter(Boolean);
  const average = progress.attempts.length
    ? Math.round(progress.attempts.reduce((sum, attempt) => sum + attempt.correct / attempt.total, 0) / progress.attempts.length * 100)
    : 0;

  return (
    <>
      <Heading title={t('yourProgress')} />
      <View style={screen.statGrid}>
        <View style={[styles.card, screen.stat]}><Text style={screen.statValue}>{completed}</Text><Text style={styles.caption}>{t('lessonsCompleted')}</Text></View>
        <View style={[styles.card, screen.stat]}><Text style={screen.statValue}>{progress.attempts.length ? `${average}%` : '—'}</Text><Text style={styles.caption}>{t('averageScore')}</Text></View>
      </View>
      <View style={styles.card}>
        <Text style={styles.strong}>{t('recentLessons')}</Text>
        {progress.attempts.length ? [...progress.attempts].reverse().slice(0, 5).map(attempt => {
          const lesson = resolveLessonId(attempt.lessonId);
          const guided = progress.guidedResults[attempt.id];
          const title = attempt.lessonId === NAGA_MEETING.id ? t(NAGA_MEETING.titleKey)
            : lesson ? t(lesson.unit.titleKey) : progress.reviewedLessonTitles[attempt.lessonId] ?? attempt.lessonId;
          return (
            <View key={attempt.id} style={styles.row}>
              <View style={styles.rowText}>
                <Text style={styles.body}>{title} · {getTrack(attempt.trackId)?.name ?? attempt.trackId}</Text>
                <Text style={styles.caption}>{new Date(attempt.completedAt).toLocaleDateString()}</Text>
                {guided && <GuidedResults details={guided} />}
              </View>
              <Text style={styles.strong}>{attempt.correct}/{attempt.total}</Text>
            </View>
          );
        }) : <Text style={styles.body}>{t('emptyResults')}</Text>}
      </View>
      {offlineLessons.length > 0 && <View style={styles.card}>
        <Text style={styles.strong}>{t('offlineLessons')}</Text>
        {offlineLessons.map(({ id, track, title }) => (
          <View key={id} style={styles.row}>
            <Text style={[styles.body, styles.rowText]}>{track.name} · {title}</Text>
            <Button kind="secondary" onPress={() => onRemove(id)}>{t('remove')}</Button>
          </View>
        ))}
      </View>}
      {syncConfigured && pending > 0 && <View style={[styles.card, styles.row]}>
        <Text style={[styles.body, styles.rowText]}>{t(pending === 1 ? 'syncPendingOne' : 'syncPending', { count: pending })}</Text>
        <Button kind="secondary" icon="refresh-cw" onPress={onSync} disabled={syncing}>{t(syncing ? 'syncing' : 'syncNow')}</Button>
      </View>}
    </>
  );
}

function Shell() {
  const [progress, setProgress] = useState(null);
  const [loadError, setLoadError] = useState(false);
  const [tab, setTab] = useState('learn');
  const [view, setView] = useState('home');
  const [unitId, setUnitId] = useState(UNITS[0].id);
  const [result, setResult] = useState(null);
  const [notice, setNotice] = useState('');
  const [saveError, setSaveError] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [languageOpen, setLanguageOpen] = useState(false);
  const stateRef = useRef(null);
  const writes = useRef(Promise.resolve());
  const working = useRef(false);
  const session = useRef(null);
  const scroller = useRef(null);
  const language = getLanguage(progress?.appLanguage);
  const t = useMemo(() => createTranslator(language.id), [language.id]);

  const load = useCallback(async () => {
    setLoadError(false);
    try {
      const stored = await readProgress();
      stateRef.current = restoreProgress(stored);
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
      if (showStatus && saved) setNotice('syncSuccess');
    } catch {
      if (showStatus) setNotice('syncError');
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

  useEffect(() => { scroller.current?.scrollTo({ y: 0, animated: false }); }, [tab, view, progress?.guidedSession?.phase, progress?.guidedSession?.step]);

  useEffect(() => {
    if (Platform.OS === 'web') document.documentElement.lang = language.id;
  }, [language.id]);

  const track = getTrack(progress?.trackId) ?? TRACKS[0];
  const reviewed = useReviewedLessons(track);
  const lessons = useMemo(() => [...UNITS.map(unit => getLesson(track.id, unit.id)), ...reviewed], [track.id, reviewed]);
  const lesson = lessons.find(item => item.unitId === unitId) ?? lessons[0];

  function changeTab(next) {
    setNotice('');
    setView('home');
    setTab(next);
  }

  function chooseTutor(id) {
    if (id !== stateRef.current.tutorId) void update(value => ({ ...value, tutorId: id }));
  }

  function startGuided() {
    const id = stateRef.current.guidedSession?.id ?? randomUUID();
    void update(value => ({ ...value, trackId: NAGA_MEETING.trackId, guidedSession: value.guidedSession ?? createGuidedSession(id) }));
    setNotice('');
    setView('guided');
  }

  function changeGuided(next) {
    void update(value => value.guidedSession?.id === next.id ? { ...value, guidedSession: next } : value);
  }

  function completeGuided(active, turns) {
    if (stateRef.current.guidedSession?.id !== active.id) return;
    const details = { quizCorrect: active.quiz.filter(item => item.correct).length, quizTotal: active.quiz.length, turns };
    const attempt = {
      id: active.id, trackId: NAGA_MEETING.trackId, lessonId: NAGA_MEETING.id, corpusVersion: NAGA_MEETING.version,
      correct: details.quizCorrect + turns.filter(turn => turn.completed).length,
      total: details.quizTotal + turns.length, completedAt: new Date().toISOString(),
    };
    void update(value => addAttempt({ ...value, guidedSession: null, guidedResults: { ...value.guidedResults, [attempt.id]: details } },
      attempt, guidedReviewResults(active.quiz, turns))).then(saved => { if (saved) void syncNow(false); });
    setResult(attempt);
    setView('result');
  }

  function startLesson(item) {
    session.current = { id: randomUUID(), lesson: item };
    if (!progress.trackId) void update(value => ({ ...value, trackId: track.id }));
    setUnitId(item.unitId);
    setNotice('');
    setView('lesson');
  }

  function completeLesson(results) {
    const active = session.current;
    if (!active) return;
    const correct = results.filter(item => item.correct).length;
    const attempt = {
      id: active.id, trackId: active.lesson.track.id, lessonId: active.lesson.id,
      corpusVersion: active.lesson.version ?? CORPUS.version, correct, total: results.length, completedAt: new Date().toISOString(),
    };
    session.current = null;
    void update(value => addAttempt(rememberLesson(value, active.lesson), attempt, results)).then(saved => {
      if (saved) void syncNow(false);
    });
    setResult(attempt);
    setView('result');
  }

  function saveOffline(item) {
    void update(value => ({ ...rememberLesson(value, item), trackId: item.track.id, offline: [...new Set([...value.offline, item.id])] })).then(saved => {
      if (saved) setNotice('offlineAvailable');
    });
  }

  if (!progress) {
    return <SafeAreaView style={screen.loading}>
      {loadError ? <>
        <Text style={styles.body}>{t('loadError')}</Text>
        <Button onPress={load}>{t('retry')}</Button>
      </> : <ActivityIndicator color={palette.green} size="large" accessibilityLabel={t('loading')} />}
    </SafeAreaView>;
  }

  const completed = new Set(progress.attempts.map(attempt => attempt.lessonId));
  const now = Date.now();
  const uniqueCards = new Map(lessons.flatMap(item => item.cards.map(card => [card.id, card])));
  if (track.id === NAGA_MEETING.trackId) for (const card of NAGA_MEETING.cards) uniqueCards.set(card.id, card);
  const due = [...uniqueCards.values()].filter(card => progress.reviews[card.id]?.dueAt <= now);
  const guided = { lesson: NAGA_MEETING, label: progress.guidedSession ? 'guidedContinue'
    : completed.has(NAGA_MEETING.id) ? 'practiceAgain' : 'guidedStart' };
  const guidedResult = result && progress.guidedResults[result.id];

  const content = (
    <SafeAreaView style={screen.safe} edges={['top', 'bottom', 'left', 'right']}>
      <View style={screen.shell}>
        <View style={screen.header}>
          <View style={screen.brand}>
            <View style={screen.wordmarkFrame}>
              <Image source={wordmark} accessible accessibilityLabel="Taram" style={screen.wordmarkImage} />
            </View>
          </View>
          {(tab === 'practice' || (tab === 'learn' && view === 'dictionary')) && <View style={screen.headerTrack}>
            <Icon name="map-pin" size={14} color={palette.green} /><Text style={screen.headerTrackText}>{track.name}</Text>
          </View>}
          <Pressable accessibilityRole="button" accessibilityLabel={t('currentLanguage', { language: language.label })}
            aria-expanded={languageOpen} onPress={() => { Keyboard.dismiss(); setLanguageOpen(true); }}
            style={({ pressed }) => [screen.languageButton, pressed && styles.pressed]}>
            <Icon name="globe" size={16} color={palette.green} />
            <Text style={screen.headerTrackText}>{language.shortLabel}</Text>
          </Pressable>
        </View>
        <ScrollView ref={scroller} style={screen.scroll} contentContainerStyle={screen.content} keyboardShouldPersistTaps="handled">
          {!!notice && <Text accessibilityLiveRegion="polite" style={screen.notice}>{t(notice)}</Text>}
          {saveError && <Text accessibilityLiveRegion="polite" style={styles.status}>{t('saveError')}</Text>}
          {tab === 'learn' && view === 'home' && <LearnHome track={track} lessons={lessons} offline={progress.offline} completed={completed}
            guided={guided} onGuided={startGuided}
            onStart={startLesson} onDownload={saveOffline} onCompare={() => { setNotice(''); setView('compare'); }}
            onDictionary={() => { setNotice(''); setView('dictionary'); }}
            onTrack={id => { setNotice(''); void update(value => ({ ...value, trackId: id })); }} />}
          {tab === 'learn' && view === 'lesson' && session.current && <Lesson key={session.current.id} lesson={session.current.lesson} onClose={() => setView('home')} onComplete={completeLesson} />}
          {tab === 'learn' && view === 'guided' && progress.guidedSession && <GuidedLesson state={progress.guidedSession} tutorId={progress.tutorId}
            onTutorChange={chooseTutor} onClose={() => setView('home')} onChange={changeGuided} onComplete={completeGuided} />}
          {tab === 'learn' && view === 'dictionary' && <Dictionary track={track} onClose={() => setView('home')}
            onPageChange={() => scroller.current?.scrollTo({ y: 0, animated: false })} />}
          {tab === 'learn' && view === 'compare' && <Compare onClose={() => setView('home')} />}
          {tab === 'learn' && view === 'result' && <View style={styles.card}>
            <Icon name="check-circle" size={36} color={palette.green} />
            <Heading title={t('lessonComplete')} detail={t('lessonScore', { correct: result.correct, total: result.total, track: track.name })} />
            {guidedResult && <GuidedResults details={guidedResult} />}
            <Text style={styles.body}>{t('reviewsScheduled')}</Text>
            <Button onPress={() => setView('home')}>{t('backToLearn')}</Button>
          </View>}
          {tab === 'practice' && <Practice track={track} card={lesson.cards[0]} due={due} tutorId={progress.tutorId}
            onTutorChange={chooseTutor}
            onReview={(id, correct) => { void update(value => recordReview(value, id, correct)); }} />}
          {tab === 'progress' && <Progress progress={progress} syncing={syncing} onSync={() => { void syncNow(); }}
            onRemove={id => { void update(value => ({ ...value, offline: value.offline.filter(item => item !== id) })); }} />}
        </ScrollView>
        <View style={screen.navigation}>
          {TABS.map(item => {
            const selected = tab === item.id;
            return <Pressable key={item.id} accessibilityRole="tab" accessibilityState={{ selected }} onPress={() => changeTab(item.id)} style={screen.tab}>
              <View style={[screen.tabIcon, selected && screen.activeTab]}><Icon name={item.icon} size={19} color={selected ? palette.green : palette.muted} /></View>
              <Text style={[screen.tabLabel, selected && screen.activeLabel]}>{t(item.id)}</Text>
            </Pressable>;
          })}
        </View>
      </View>
      <LanguagePicker visible={languageOpen} current={language.id} onClose={() => setLanguageOpen(false)}
        onSelect={id => { if (id !== language.id) void update(value => ({ ...value, appLanguage: id })); }} />
    </SafeAreaView>
  );
  return <LanguageContext.Provider value={t}><WordAudioProvider>{content}</WordAudioProvider></LanguageContext.Provider>;
}

function rememberLesson(progress, lesson) {
  if (!lesson.title) return progress;
  return { ...progress, reviewedLessonTitles: { ...progress.reviewedLessonTitles, [lesson.id]: lesson.title } };
}

export default function App() {
  return <SafeAreaProvider><StatusBar barStyle="dark-content" /><Shell /></SafeAreaProvider>;
}

const screen = StyleSheet.create({
  safe: { flex: 1, backgroundColor: Platform.OS === 'web' ? '#E9ECE4' : palette.canvas },
  loading: { alignItems: 'center', justifyContent: 'center', gap: 12, padding: 20, flex: 1, backgroundColor: palette.canvas },
  shell: { width: '100%', maxWidth: 560, alignSelf: 'center', flex: 1, backgroundColor: palette.canvas },
  header: { height: 68, paddingHorizontal: 19, alignItems: 'center', flexDirection: 'row', gap: 9, backgroundColor: '#FDF7F0' },
  brand: { flex: 1, minWidth: 0 },
  // The approved square artwork has a wide cream margin around the lettering.
  wordmarkFrame: { width: 109, height: 28, overflow: 'hidden' },
  wordmarkImage: { width: 124, height: 124, left: -8, top: -49, position: 'absolute' },
  headerTrack: { flexDirection: 'row', gap: 5, alignItems: 'center', backgroundColor: palette.mint, borderRadius: 16, paddingHorizontal: 10, paddingVertical: 6 },
  headerTrackText: { color: palette.green, fontWeight: '700', fontSize: 13 },
  languageButton: { minHeight: 44, flexDirection: 'row', gap: 5, alignItems: 'center', paddingHorizontal: 8, borderRadius: 12, borderWidth: 1, borderColor: palette.line },
  modalBackdrop: { flex: 1, backgroundColor: '#163E3270', alignItems: 'center', justifyContent: 'center', padding: 20 },
  languagePanel: { width: '100%', maxWidth: 360, gap: 14 },
  languageList: { gap: 7 },
  languageOption: { minHeight: 48, flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 11, borderRadius: 12, borderWidth: 1, borderColor: palette.line },
  scroll: { flex: 1 },
  content: { paddingHorizontal: 17, paddingTop: 10, paddingBottom: 24, gap: 12 },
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
