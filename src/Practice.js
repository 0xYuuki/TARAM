import React, { useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useAudioPlayer, useAudioPlayerStatus } from 'expo-audio';
import { useText } from './languageContext';
import { cardMeaning } from './reviewedCorpus';
import { TutorChat } from './TutorChat';
import { usePracticeRecording, useSpeechAvailable } from './usePracticeRecording';
import { Button, Heading, IconButton, palette, serif, styles } from './ui';
import { PronunciationSpeed, useStopWordAudio, WordAudio } from './WordAudio';

function Pronunciation({ card, voice, ownsRecording, onRecord, recognitionAvailable }) {
  const t = useText();
  const { busy, transcribing, recognize } = voice;
  const { uri = null, message, transcript = null } = ownsRecording ? voice : {};
  const recording = ownsRecording && voice.recording;
  const blocked = busy || transcribing || (voice.recording && !recording);
  const [playbackError, setPlaybackError] = useState(false);
  const player = useAudioPlayer(uri);
  const playerStatus = useAudioPlayerStatus(player);

  useEffect(() => {
    if (voice.recording && playerStatus.playing) player.pause();
  }, [voice.recording, playerStatus.playing, player]);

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
        <WordAudio text={card.expression} uri={card.audioUri} disabled={blocked || recording} />
      </View>
      <View style={screen.chips}>
        <Button icon={recording ? 'square' : 'mic'} onPress={() => {
          setPlaybackError(false);
          onRecord(() => { if (playerStatus.playing) player.pause(); });
        }} disabled={blocked}>{t(recording ? 'stopRecording' : 'record')}</Button>
        {uri && !recording && <Button disabled={blocked} icon={playerStatus.playing ? 'pause' : 'play'} kind="secondary" onPress={togglePlayback}>
          {t(playerStatus.playing ? 'pause' : 'playMine')}
        </Button>}
      </View>
      {uri && !recording && (recognitionAvailable ? <>
        <Text style={styles.caption}>{t('speechConsent')}</Text>
        <Button icon="file-text" kind="secondary" onPress={recognize} disabled={blocked}>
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

export function Practice({ track, card, guideId, onGuideChange }) {
  const t = useText();
  const voice = usePracticeRecording({ limitMs: 25000 });
  const speechAvailable = useSpeechAvailable();
  const stopWordAudio = useStopWordAudio();
  const [owner, setOwner] = useState(null);

  function recordFor(nextOwner, beforeStart) {
    if (voice.busy || voice.transcribing || (voice.recording && owner !== nextOwner)) return;
    if (!voice.recording) {
      voice.clearTake();
      setOwner(nextOwner);
    }
    void voice.toggleRecording(() => {
      stopWordAudio?.();
      beforeStart?.();
    });
  }

  return (
    <>
      <View style={styles.row}>
        <View style={styles.rowText}><Heading title={t('conversationTutor')} /></View>
        <PronunciationSpeed />
      </View>
      <TutorChat key={track.id} track={track} guideId={guideId} onGuideChange={onGuideChange}
        voice={voice} ownsRecording={owner === 'chat'} onRecord={() => recordFor('chat')} speechAvailable={speechAvailable} />
      <Pronunciation key={card.id} card={card} voice={voice} ownsRecording={owner === 'practice'}
        onRecord={beforeStart => recordFor('practice', beforeStart)} recognitionAvailable={speechAvailable} />
    </>
  );
}

const screen = StyleSheet.create({
  chips: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 7 },
  result: { backgroundColor: palette.tint, padding: 13, borderRadius: 13, gap: 8 },
  phrase: { color: palette.ink, fontFamily: serif, fontSize: 26, lineHeight: 31 },
});
