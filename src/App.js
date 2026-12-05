import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, AppState, Image, Keyboard, Modal, Platform, Pressable, ScrollView, StatusBar, StyleSheet, Text, View } from 'react-native';
import { randomUUID } from 'expo-crypto';
import { useFonts } from 'expo-font';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { CORPUS, COURSE_TRACK, courseLessonId, getLesson, resolveLessonId, UNITS } from './corpus';
import { Dictionary } from './Dictionary';
import { GuidedLesson } from './GuidedLesson';
import { createGuidedSession, GUIDED_REVIEW_CARDS, guidedReviewResults, NAGA_MEETING } from './guidedProgress';
import { LanguageContext, useText } from './languageContext';
import { LearnHome, Lesson } from './Learn';
import { createTranslator, getLanguage, LANGUAGES } from './localization';
import { Practice, ReviewSession } from './Practice';
import { useReviewedLessons } from './reviewedCorpus';
import { acknowledge, addAttempt, compareReviewPriority, pendingAttempts, planCourseReviews, recordGuidedRetry, recordReview, restoreProgress } from './progress';
import { readProgress, writeProgress } from './storage';
import { syncConfigured, uploadAttempts } from './sync';
import { Button, Heading, Icon, palette, serif, styles } from './ui';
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
        <Icon name={turn.completed ? 'check-circle' : 'rotate-ccw'} color={turn.completed ? palette.accent : palette.status} size={16} />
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
                  <Icon name={checked ? 'check-circle' : 'circle'} color={checked ? palette.accent : palette.muted} size={19} />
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

function Progress({ progress, onSync, syncing, onRemove, onReviewMissed }) {
  const t = useText();
  const pending = pendingAttempts(progress).length;
  const completed = new Set(progress.attempts.map(attempt => courseLessonId(attempt.lessonId))).size;
  const offlineLessons = new Map(progress.offline.map(id => {
    const bundled = resolveLessonId(id);
    return [courseLessonId(id), bundled ? t(bundled.unit.titleKey) : progress.reviewedLessonTitles[id] ?? id];
  }));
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
                <Text style={styles.body}>{title}</Text>
                <Text style={styles.caption}>{new Date(attempt.completedAt).toLocaleDateString()}</Text>
                {guided && <GuidedResults details={guided} />}
                {!!guided?.retryCardIds?.length && <Button kind="secondary" onPress={() => onReviewMissed(attempt)}>{t('reviewMissed')}</Button>}
              </View>
              <Text style={styles.strong}>{attempt.correct}/{attempt.total}</Text>
            </View>
          );
        }) : <Text style={styles.body}>{t('emptyResults')}</Text>}
      </View>
      {offlineLessons.size > 0 && <View style={styles.card}>
        <Text style={styles.strong}>{t('offlineLessons')}</Text>
        {[...offlineLessons].map(([id, title]) => (
          <View key={id} style={styles.row}>
            <Text style={[styles.body, styles.rowText]}>{title}</Text>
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
  const [reviewClock, setReviewClock] = useState(0);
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

  const track = COURSE_TRACK;
  const reviewed = useReviewedLessons(track);
  const lessons = useMemo(() => [...UNITS.map(unit => getLesson(track.id, unit.id)), ...reviewed], [track.id, reviewed]);
  const lesson = lessons.find(item => item.unitId === unitId) ?? lessons[0];
  const uniqueCards = useMemo(() => new Map([...lessons.flatMap(item => item.cards), ...GUIDED_REVIEW_CARDS].map(card => [card.id, card])), [lessons]);
  const { due, nextDueAt } = planCourseReviews(uniqueCards.values(), progress?.reviews ?? {}, Date.now());

  useEffect(() => {
    const subscription = AppState.addEventListener('change', state => {
      if (state === 'active') setReviewClock(value => value + 1);
    });
    return () => subscription?.remove();
  }, []);

  useEffect(() => {
    if (nextDueAt === null) return;
    const delay = Math.min(2_147_483_647, Math.max(1, nextDueAt - Date.now()));
    const timer = setTimeout(() => setReviewClock(value => value + 1), delay);
    return () => clearTimeout(timer);
  }, [nextDueAt, reviewClock]);

  function changeTab(next, nextView = 'home') {
    setNotice('');
    setView(nextView);
    setTab(next);
  }

  function startGuided() {
    const id = stateRef.current.guidedSession?.id ?? randomUUID();
    void update(value => ({ ...value, guidedSession: value.guidedSession ?? createGuidedSession(id) }));
    setNotice('');
    setView('guided');
  }

  function changeGuided(next) {
    void update(value => value.guidedSession?.id === next.id ? { ...value, guidedSession: next } : value);
  }

  function completeGuided(active, turns) {
    if (stateRef.current.guidedSession?.id !== active.id) return;
    const reviews = guidedReviewResults(active.quiz, turns);
    const retryCardIds = reviews.filter(item => !item.correct).sort(compareReviewPriority).map(item => item.id);
    const details = { quizCorrect: active.quiz.filter(item => item.correct).length, quizTotal: active.quiz.length, turns, retryCardIds };
    const attempt = {
      id: active.id, trackId: NAGA_MEETING.trackId, lessonId: NAGA_MEETING.id, corpusVersion: NAGA_MEETING.version,
      correct: details.quizCorrect + turns.filter(turn => turn.completed).length,
      total: details.quizTotal + turns.length, completedAt: new Date().toISOString(),
    };
    void update(value => addAttempt({ ...value, guidedSession: null, guidedResults: { ...value.guidedResults, [attempt.id]: details } },
      attempt, reviews)).then(saved => { if (saved) void syncNow(false); });
    setResult(attempt);
    setView('result');
  }

  function startLesson(item) {
    session.current = { id: randomUUID(), lesson: item };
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
    void update(value => ({ ...rememberLesson(value, item), offline: [...new Set([...value.offline, item.id])] })).then(saved => {
      if (saved) setNotice('offlineAvailable');
    });
  }

  if (!progress) {
    return <SafeAreaView style={screen.loading}>
      {loadError ? <>
        <Text style={styles.body}>{t('loadError')}</Text>
        <Button onPress={load}>{t('retry')}</Button>
      </> : <ActivityIndicator color={palette.accent} size="large" accessibilityLabel={t('loading')} />}
    </SafeAreaView>;
  }

  const completed = new Set(progress.attempts.map(attempt => courseLessonId(attempt.lessonId)));
  const guidedCompleted = completed.has(NAGA_MEETING.id);
  const nextLesson = guidedCompleted && !progress.guidedSession && lessons.find(item => !completed.has(item.id));
  const nextAction = nextLesson
    ? { lesson: nextLesson, label: 'startNextLesson', onPress: () => startLesson(nextLesson) }
    : { lesson: NAGA_MEETING, label: progress.guidedSession ? 'guidedContinue' : guidedCompleted ? 'practiceAgain' : 'guidedStart',
      onPress: startGuided };
  const guidedResult = result && progress.guidedResults[result.id];
  const retryCards = guidedResult?.retryCardIds?.map(id => uniqueCards.get(id)).filter(Boolean) ?? [];
  const reviewWord = (id, correct) => { void update(value => recordReview(value, id, correct)); };

  const content = (
    <SafeAreaView style={screen.safe} edges={['top', 'bottom', 'left', 'right']}>
      <View style={screen.shell}>
        <View style={screen.header}>
          <View style={screen.brand}>
            <View style={screen.wordmarkFrame}>
              <Image source={wordmark} accessible accessibilityLabel="Taram" style={screen.wordmarkImage} />
            </View>
          </View>
          <Pressable accessibilityRole="button" accessibilityLabel={t('currentLanguage', { language: language.label })}
            aria-expanded={languageOpen} onPress={() => { Keyboard.dismiss(); setLanguageOpen(true); }}
            style={({ pressed }) => [screen.languageButton, pressed && styles.pressed]}>
            <Icon name="globe" size={16} color={palette.accent} />
            <Text style={screen.languageLabel}>{language.shortLabel}</Text>
          </Pressable>
        </View>
        <ScrollView ref={scroller} style={screen.scroll} contentContainerStyle={screen.content} keyboardShouldPersistTaps="handled">
          {!!notice && <Text accessibilityLiveRegion="polite" style={screen.notice}>{t(notice)}</Text>}
          {saveError && <Text accessibilityLiveRegion="polite" style={styles.status}>{t('saveError')}</Text>}
          {tab === 'learn' && view === 'home' && <LearnHome lessons={lessons} offline={progress.offline.map(courseLessonId)} completed={completed}
            nextAction={nextAction} reviewCount={due.length} onReview={() => changeTab('practice', 'review')}
            guidedReplay={nextLesson ? NAGA_MEETING : null} onGuided={startGuided}
            onStart={startLesson} onDownload={saveOffline}
            onDictionary={() => { setNotice(''); setView('dictionary'); }} />}
          {tab === 'learn' && view === 'lesson' && session.current && <Lesson key={session.current.id} lesson={session.current.lesson} onClose={() => setView('home')} onComplete={completeLesson} />}
          {tab === 'learn' && view === 'guided' && progress.guidedSession && <GuidedLesson state={progress.guidedSession}
            onClose={() => setView('home')} onChange={changeGuided} onComplete={completeGuided} />}
          {tab === 'learn' && view === 'dictionary' && <Dictionary track={track} onClose={() => setView('home')}
            onPageChange={() => scroller.current?.scrollTo({ y: 0, animated: false })} />}
          {tab === 'learn' && view === 'result' && <View style={styles.card}>
            <Icon name="check-circle" size={36} color={palette.accent} />
            <Heading title={t('lessonComplete')} detail={t('lessonScore', { correct: result.correct, total: result.total })} />
            {guidedResult && <GuidedResults details={guidedResult} />}
            <Text style={styles.body}>{t('reviewsScheduled')}</Text>
            {retryCards.length > 0 && <Button icon="repeat" onPress={() => setView('lesson-review')}>{t('reviewMissed')}</Button>}
            <Button kind={retryCards.length > 0 ? 'secondary' : 'primary'} onPress={() => setView('home')}>{t('backToLearn')}</Button>
          </View>}
          {tab === 'learn' && view === 'lesson-review' && <ReviewSession cards={retryCards} lessonReview onBack={() => setView('result')}
            onReview={(id, correct) => { void update(value => recordGuidedRetry(value, result.id, id, correct)); }} />}
          {tab === 'practice' && (view === 'review'
            ? <ReviewSession cards={due} onReview={reviewWord} onBack={() => changeTab('learn')} />
            : <Practice track={track} card={lesson.cards[0]} due={due} onReview={reviewWord}
                guideId={progress.tutorGuideId}
                onGuideChange={id => { void update(value => ({ ...value, tutorGuideId: id })); }} />)}
          {tab === 'progress' && <Progress progress={progress} syncing={syncing} onSync={() => { void syncNow(); }}
            onReviewMissed={attempt => { setResult(attempt); changeTab('learn', 'lesson-review'); }}
            onRemove={id => { void update(value => ({ ...value, offline: value.offline.filter(item => courseLessonId(item) !== id) })); }} />}
        </ScrollView>
        <View style={screen.navigation}>
          {TABS.map(item => {
            const selected = tab === item.id;
            return <Pressable key={item.id} accessibilityRole="tab" accessibilityState={{ selected }} onPress={() => changeTab(item.id)} style={screen.tab}>
              <View style={[screen.tabIcon, selected && screen.activeTab]}><Icon name={item.icon} size={19} color={selected ? palette.accent : palette.muted} /></View>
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
  const [fontsLoaded, fontError] = useFonts({ [serif]: require('../assets/DMSerifText-Regular.ttf') });
  return <SafeAreaProvider>
    <StatusBar barStyle="dark-content" />
    {fontsLoaded || fontError ? <Shell /> : <View style={screen.loading}><ActivityIndicator color={palette.accent} /></View>}
  </SafeAreaProvider>;
}

const screen = StyleSheet.create({
  safe: { flex: 1, backgroundColor: Platform.OS === 'web' ? '#EEE8DE' : palette.canvas },
  loading: { alignItems: 'center', justifyContent: 'center', gap: 12, padding: 20, flex: 1, backgroundColor: palette.canvas },
  shell: { width: '100%', maxWidth: 560, alignSelf: 'center', flex: 1, backgroundColor: palette.canvas },
  header: { height: 68, paddingHorizontal: 19, alignItems: 'center', flexDirection: 'row', gap: 9, backgroundColor: palette.surface, borderBottomWidth: 1, borderBottomColor: palette.line },
  brand: { flex: 1, minWidth: 0 },
  // The approved square artwork has a wide cream margin around the lettering.
  wordmarkFrame: { width: 109, height: 28, overflow: 'hidden' },
  wordmarkImage: { width: 124, height: 124, left: -8, top: -49, position: 'absolute' },
  languageLabel: { color: palette.accent, fontWeight: '700', fontSize: 13 },
  languageButton: { minHeight: 44, flexDirection: 'row', gap: 5, alignItems: 'center', paddingHorizontal: 8, borderRadius: 12, borderWidth: 1, borderColor: palette.line },
  modalBackdrop: { flex: 1, backgroundColor: '#302E2870', alignItems: 'center', justifyContent: 'center', padding: 20 },
  languagePanel: { width: '100%', maxWidth: 360, gap: 14 },
  languageList: { gap: 7 },
  languageOption: { minHeight: 48, flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 11, borderRadius: 12, borderWidth: 1, borderColor: palette.line },
  scroll: { flex: 1 },
  content: { paddingHorizontal: 17, paddingTop: 10, paddingBottom: 24, gap: 12 },
  navigation: { minHeight: 66, borderTopWidth: 1, borderTopColor: palette.line, backgroundColor: palette.surface, flexDirection: 'row', alignItems: 'center', paddingVertical: 4 },
  tab: { minHeight: 54, flex: 1, gap: 2, alignItems: 'center', justifyContent: 'center' },
  tabIcon: { height: 31, width: 54, borderRadius: 13, justifyContent: 'center', alignItems: 'center' },
  activeTab: { backgroundColor: palette.tint },
  tabLabel: { fontSize: 12, color: palette.muted, fontWeight: '600' },
  activeLabel: { color: palette.accent, fontWeight: '800' },
  notice: { borderRadius: 12, backgroundColor: palette.tint, color: palette.ink, padding: 10, fontSize: 14 },
  statGrid: { flexDirection: 'row', gap: 9 },
  stat: { flex: 1 },
  statValue: { color: palette.accent, fontSize: 31, fontWeight: '800' },
});
