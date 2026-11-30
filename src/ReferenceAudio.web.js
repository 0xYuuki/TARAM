import React, { useEffect, useRef, useState } from 'react';
import { Text, View } from 'react-native';
import { useText } from './languageContext';
import { Button, styles } from './ui';
import { usePronunciationRate } from './WordAudio';

export function ReferenceAudio({ uri, onPlayingChange }) {
  const t = useText();
  const media = useRef(null);
  const rate = usePronunciationRate();
  const [playing, setPlaying] = useState(false);
  const [error, setError] = useState(false);

  useEffect(() => {
    const audio = media.current;
    return () => audio?.pause();
  }, [uri]);

  useEffect(() => {
    const audio = media.current;
    if (audio) {
      audio.preservesPitch = true;
      audio.defaultPlaybackRate = rate;
      audio.playbackRate = rate;
    }
  }, [rate, uri]);

  useEffect(() => {
    onPlayingChange?.(playing);
    if (playing && onPlayingChange) return () => onPlayingChange(false);
  }, [onPlayingChange, playing]);

  if (!uri) return <Text style={styles.caption}>{t('referenceAudioPending')}</Text>;

  async function toggle() {
    const audio = media.current;
    setError(false);
    if (!audio.paused) {
      audio.pause();
      return;
    }
    try {
      if (audio.ended) audio.currentTime = 0;
      await audio.play();
    } catch (failure) {
      if (media.current === audio && failure.name !== 'AbortError') setError(true);
    }
  }

  return (
    <View style={styles.row}>
      <audio key={uri} ref={media} src={uri} preload="auto" hidden onPlaying={() => setPlaying(true)}
        onPause={() => setPlaying(false)} onEnded={() => setPlaying(false)} onError={() => setError(true)} />
      <Button kind="secondary" icon={playing ? 'pause' : 'volume-2'} onPress={toggle}>
        {t(playing ? 'pauseAudio' : 'playAudio')}
      </Button>
      {error && <Text style={styles.status} accessibilityLiveRegion="polite">{t('audioError')}</Text>}
    </View>
  );
}
