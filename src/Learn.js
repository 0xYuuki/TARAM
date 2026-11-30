import React, { useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { CORPUS, TRACKS, UNITS } from './corpus';
import { SourceLinks } from './Dictionary';
import { useText } from './languageContext';
import { cardMeaning } from './reviewedCorpus';
import { Button, Heading, Icon, IconButton, palette, styles } from './ui';
import { PronunciationSpeed, WordAudio } from './WordAudio';

export function LearnHome({ track, lesson, lessons, offline, completed, guided, onGuided, onTrack, onDownload, onStart, onCompare, onDictionary }) {
  const t = useText();
  const title = lesson.title ?? t(lesson.titleKey);

  return (
    <>
      {guided && <View style={screen.guided}>
        <View style={styles.row}>
          <View style={screen.guidedIcon}><Icon name="message-circle" color={palette.forest} /></View>
          <View style={styles.rowText}>
            <Text style={screen.heroLabel}>{t('guidedTrack')}</Text>
            <Text accessibilityRole="header" style={screen.guidedTitle}>{t(guided.lesson.titleKey)}</Text>
          </View>
        </View>
        <Text style={screen.heroDetail}>{t(guided.lesson.introKey)}</Text>
        <Button kind="bright" icon="arrow-right" onPress={onGuided}>{t(guided.label)}</Button>
      </View>}
      <Button kind="secondary" icon="search" onPress={onDictionary}>{t('dictionary')}</Button>

      {!guided && <View style={screen.hero}>
        <View pointerEvents="none" style={screen.heroArt}>
          <View style={[screen.halo, screen.haloOuter]} />
          <View style={[screen.halo, screen.haloInner]} />
          <View style={screen.heroGlyph}><Icon name={lesson.icon} size={44} color={palette.lime} /></View>
        </View>
        <Text style={screen.heroLabel}>{t('centralBikol').toUpperCase()} · {track.name.toUpperCase()}</Text>
        <Text accessibilityRole="header" style={screen.heroTitle}>{title}</Text>
        <Text style={screen.heroDetail}>{lesson.description ?? t(lesson.introKey)}</Text>
        <Button style={screen.heroButton} kind="bright" icon="arrow-right" onPress={() => onStart(lesson)}>{t(completed.has(lesson.id) ? 'practiceAgain' : 'startLesson')}</Button>
      </View>}

      <Heading title={t('yourTrack')} />
      <View style={screen.trackGrid}>
        {TRACKS.map(item => {
          const active = item.id === track.id;
          return (
            <Pressable key={item.id} accessibilityRole="button" accessibilityState={{ selected: active }} onPress={() => onTrack(item.id)}
              style={({ pressed }) => [screen.trackTile, active && screen.activeTile, pressed && styles.pressed]}>
              <View style={[screen.trackMark, { backgroundColor: item.color }]}><Text style={screen.trackLetter}>{item.mark}</Text></View>
              <Text style={screen.trackName}>{item.name}</Text>
              <Text style={styles.caption}>{item.id === 'partido' ? 'Goa' : t('centralBikol')}</Text>
            </Pressable>
          );
        })}
      </View>

      <Heading title={t('yourLessons')} />
      {lessons.map(item => {
        const itemTitle = item.title ?? t(item.titleKey);
        const saved = offline.includes(item.id);
        return (
          <View key={item.id} style={[styles.card, styles.row]}>
            <Pressable accessibilityRole="button" accessibilityLabel={t('openLesson', { lesson: itemTitle })}
              onPress={() => onStart(item)} style={({ pressed }) => [styles.row, screen.lessonLink, pressed && styles.pressed]}>
              <View style={screen.lessonIcon}><Icon name={item.icon} color={palette.green} /></View>
              <View style={styles.rowText}>
                <Text style={styles.strong}>{itemTitle}</Text>
                <Text style={styles.caption}>{t('expressions', { count: item.cards.length })}{completed.has(item.id) ? ` · ${t('completed')}` : ''}</Text>
                {item.prototype && <Text style={styles.caption}>{t('importedPrototype')}</Text>}
              </View>
            </Pressable>
            {item.cached !== false && <IconButton icon={saved ? 'check' : 'download'} label={t(saved ? 'savedOffline' : 'saveOffline', { lesson: itemTitle })}
              selected={saved} disabled={saved} onPress={() => onDownload(item)} />}
          </View>
        );
      })}
      <Button kind="secondary" icon="layers" onPress={onCompare}>{t('compareTracks')}</Button>
      <Text style={styles.caption}>{t('prototypeNotice')}</Text>
    </>
  );
}

function makeQuestions(cards) {
  return cards.map((card, index) => {
    const options = [cards[(index + 1) % cards.length], cards[(index + 2) % cards.length]];
    options.splice(index % 3, 0, card);
    return options;
  });
}

export function Lesson({ lesson, onClose, onComplete }) {
  const t = useText();
  const questions = useMemo(() => makeQuestions(lesson.cards), [lesson]);
  const [step, setStep] = useState(0);
  const [quiz, setQuiz] = useState(false);
  const [choice, setChoice] = useState(null);
  const [results, setResults] = useState([]);
  const card = lesson.cards[step];
  const meaning = cardMeaning(t, card);
  const last = step === lesson.cards.length - 1;
  const answered = choice !== null;
  const nextLabel = last ? (quiz ? 'finishLesson' : 'startPractice') : 'continue';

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
        <IconButton icon="arrow-left" label={t('backToLessons')} onPress={onClose} />
        <View style={styles.rowText}>
          <Text style={styles.eyebrow}>{lesson.track.name.toUpperCase()} · {t(quiz ? 'practice' : 'learn').toUpperCase()}</Text>
          <Text style={styles.caption}>{t('stepOfTotal', { step: step + 1, total: lesson.cards.length })}</Text>
        </View>
      </View>
      {lesson.prototype && <Text style={styles.caption}>{t('importedPrototype')}</Text>}
      <PronunciationSpeed />
      <View accessibilityRole="progressbar" accessibilityValue={{ min: 0, max: lesson.cards.length, now: step + 1 }} style={screen.bar}>
        <View style={[screen.barFill, { width: `${(step + 1) / lesson.cards.length * 100}%` }]} />
      </View>
      {quiz ? (
        <>
          <Heading title={t('howDoYouSay', { meaning })} />
          {questions[step].map(option => {
            const selected = choice === option.id;
            return (
              <View key={option.id} style={[styles.row, styles.card, selected && styles.selected]}>
                <Pressable accessibilityRole="button" accessibilityState={{ selected, disabled: answered }} disabled={answered}
                  onPress={() => setChoice(option.id)} style={[styles.rowText, screen.option]}>
                  <Text style={styles.strong}>{option.expression}</Text>
                </Pressable>
                <WordAudio text={option.expression} uri={option.audioUri} />
              </View>
            );
          })}
          {answered && <Text accessibilityLiveRegion="polite" style={choice === card.id ? styles.body : styles.status}>
            {choice === card.id ? t('correct') : t('answer', { expression: card.expression })}
          </Text>}
        </>
      ) : (
        <View style={styles.card}>
          <Text style={styles.eyebrow}>{meaning.toUpperCase()}</Text>
          <View style={styles.row}>
            <Text accessibilityRole="header" style={[screen.expression, styles.rowText]}>{card.expression}</Text>
            <WordAudio text={card.expression} uri={card.audioUri} />
          </View>
          {card.usage && <Text style={styles.body}>{t(`usage.${card.conceptId}`)}</Text>}
          {!!card.sources?.length && <SourceLinks sources={card.sources} />}
        </View>
      )}
      <Button icon="arrow-right" disabled={quiz && !answered} onPress={next}>
        {t(nextLabel)}
      </Button>
    </>
  );
}

export function Compare({ onClose }) {
  const t = useText();

  return (
    <>
      <IconButton icon="arrow-left" label={t('backToLessons')} onPress={onClose} />
      <Heading title={t('compareTracks')} detail={t('compareIntro')} />
      {UNITS.map(unit => (
        <React.Fragment key={unit.id}>
          <Heading title={t(unit.titleKey)} />
          {unit.conceptIds.map(conceptId => (
            <View key={conceptId} style={styles.card}>
              <Text style={styles.strong}>{t(`concept.${conceptId}`)}</Text>
              {TRACKS.map(track => {
                const entry = CORPUS.entries.find(item => item.trackId === track.id && item.conceptId === conceptId);
                return <View key={track.id} style={screen.comparisonRow}>
                  <Text style={styles.caption}>{track.name}</Text>
                  <Text style={screen.comparisonText}>{entry?.expression ?? t('unavailable')}</Text>
                  {entry && <WordAudio text={entry.expression} uri={entry.audioUri} />}
                </View>;
              })}
            </View>
          ))}
        </React.Fragment>
      ))}
      <Text style={styles.caption}>{t('compareNotice')}</Text>
    </>
  );
}

const screen = StyleSheet.create({
  option: { minHeight: 44, justifyContent: 'center' },
  guided: { backgroundColor: palette.forest, borderRadius: 24, padding: 19, gap: 14 },
  guidedIcon: { width: 44, height: 44, borderRadius: 13, backgroundColor: palette.lime, alignItems: 'center', justifyContent: 'center' },
  guidedTitle: { color: '#FFFFFF', fontSize: 25, lineHeight: 30, fontWeight: '800' },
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
  lessonLink: { flex: 1, minHeight: 48 },
  bar: { height: 8, borderRadius: 6, backgroundColor: '#DDE5DA', overflow: 'hidden' },
  barFill: { height: 8, borderRadius: 6, backgroundColor: palette.green },
  expression: { color: palette.forest, fontSize: 36, lineHeight: 42, fontWeight: '800', letterSpacing: -1.1 },
  comparisonRow: { flexDirection: 'row', justifyContent: 'space-between', gap: 9 },
  comparisonText: { color: palette.ink, fontSize: 15, flexShrink: 1, fontWeight: '600', textAlign: 'right' },
});
