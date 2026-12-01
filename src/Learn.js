import React, { useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { SourceLinks } from './Dictionary';
import { useText } from './languageContext';
import { cardMeaning } from './reviewedCorpus';
import { Button, Heading, Icon, IconButton, palette, styles } from './ui';
import { PronunciationSpeed, WordAudio } from './WordAudio';

export function LearnHome({ lessons, offline, completed, nextAction, reviewCount, onReview, guidedReplay, onGuided, onDownload, onStart, onDictionary }) {
  const t = useText();
  const mainTitle = nextAction.lesson.title ?? t(nextAction.lesson.titleKey);
  const listedLessons = guidedReplay ? [{ ...guidedReplay, icon: 'message-circle' }, ...lessons] : lessons;

  return (
    <>
      <View style={screen.featured}>
        <Text accessibilityRole="header" style={screen.featuredTitle}>{mainTitle}</Text>
        <Button kind="bright" icon="arrow-right" style={screen.featuredAction} onPress={nextAction.onPress}>{t(nextAction.label)}</Button>
      </View>
      {reviewCount > 0 && <Button kind="secondary" icon="repeat" onPress={onReview}>
        {t(reviewCount === 1 ? 'reviewOneWord' : 'reviewWords', { count: reviewCount })}
      </Button>}
      <Button kind="secondary" icon="search" onPress={onDictionary}>{t('dictionary')}</Button>
      <Heading title={t('yourLessons')} detail={t('courseName')} />
      <View style={styles.list}>{listedLessons.map((item, index) => {
        const itemTitle = item.title ?? t(item.titleKey);
        const saved = offline.includes(item.id);
        const guided = item.id === guidedReplay?.id;
        return (
          <View key={item.id} style={[styles.row, styles.listRow, index > 0 && styles.divider]}>
            <Pressable accessibilityRole="button" accessibilityLabel={t('openLesson', { lesson: itemTitle })}
              onPress={guided ? onGuided : () => onStart(item)} style={({ pressed }) => [styles.row, screen.lessonLink, pressed && styles.pressed]}>
              <View style={screen.lessonIcon}><Icon name={item.icon} color={palette.green} /></View>
              <View style={styles.rowText}>
                <Text style={styles.strong}>{itemTitle}</Text>
                <Text style={styles.caption}>{[t('expressions', { count: item.cards.length }), item.prototype && t('importedPrototype'),
                  completed.has(item.id) && t('completed')].filter(Boolean).join(' · ')}</Text>
              </View>
            </Pressable>
            {!guided && item.cached !== false && <IconButton icon={saved ? 'check' : 'download'} label={t(saved ? 'savedOffline' : 'saveOffline', { lesson: itemTitle })}
              selected={saved} disabled={saved} onPress={() => onDownload(item)} />}
          </View>
        );
      })}</View>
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
          <Text style={styles.strong}>{lesson.title ?? t(lesson.titleKey)}</Text>
          <Text style={styles.caption}>{t('stepOfTotal', { step: step + 1, total: lesson.cards.length })}
            {lesson.prototype ? ` · ${t('importedPrototype')}` : ''}</Text>
        </View>
        <PronunciationSpeed />
      </View>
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

const screen = StyleSheet.create({
  option: { minHeight: 44, justifyContent: 'center' },
  featured: { backgroundColor: palette.forest, borderRadius: 22, padding: 20, gap: 16 },
  featuredTitle: { color: palette.surface, fontSize: 29, lineHeight: 34, fontWeight: '800', letterSpacing: -0.7 },
  featuredAction: { alignSelf: 'flex-start' },
  lessonIcon: { width: 36, height: 36, borderRadius: 10, alignItems: 'center', justifyContent: 'center', backgroundColor: palette.mint },
  lessonLink: { flex: 1, minHeight: 48 },
  bar: { height: 8, borderRadius: 6, backgroundColor: '#DDE5DA', overflow: 'hidden' },
  barFill: { height: 8, borderRadius: 6, backgroundColor: palette.green },
  expression: { color: palette.forest, fontSize: 36, lineHeight: 42, fontWeight: '800', letterSpacing: -1.1 },
});
