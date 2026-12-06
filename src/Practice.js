import React, { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useText } from './languageContext';
import { cardMeaning } from './reviewedCorpus';
import { TutorChat } from './TutorChat';
import { Button, Heading, IconButton, palette, serif, styles } from './ui';
import { PronunciationSpeed, WordAudio } from './WordAudio';

function Review({ cards, onReview, lessonReview = false }) {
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

export function ReviewSession({ cards, onReview, onBack, lessonReview = false }) {
  const t = useText();
  return <>
    <View style={styles.row}>
      {(!lessonReview || cards.length > 0) && <IconButton icon="arrow-left" label={t(lessonReview ? 'backToLessonResult' : 'backToLearn')} onPress={onBack} />}
      <View style={styles.rowText}><Heading title={t(lessonReview ? 'reviewMissed' : 'wordReview')} /></View>
      <PronunciationSpeed />
    </View>
    <Review cards={cards} onReview={onReview} lessonReview={lessonReview} />
    {lessonReview && cards.length === 0 && <Button onPress={onBack}>{t('backToLessonResult')}</Button>}
  </>;
}

export function Practice({ track, guideId, onGuideChange, language }) {
  const t = useText();
  return (
    <>
      <View style={styles.row}>
        <View style={styles.rowText}><Heading title={t('conversationTutor')} /></View>
        <PronunciationSpeed />
      </View>
      <TutorChat key={track.id} track={track} guideId={guideId} onGuideChange={onGuideChange} language={language} />
    </>
  );
}

const screen = StyleSheet.create({
  chips: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 7 },
  phrase: { color: palette.ink, fontFamily: serif, fontSize: 26, lineHeight: 31 },
});
