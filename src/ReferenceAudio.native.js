import React, { useEffect, useState } from 'react';
import { Text, View } from 'react-native';
import { useAudioPlayer, useAudioPlayerStatus } from 'expo-audio';
import { useText } from './languageContext';
import { Button, styles } from './ui';
import { usePronunciationRate } from './WordAudio';

export function ReferenceAudio({ uri, onPlayingChange, stream = false }) {
  const t = useText();
  const player = useAudioPlayer(uri, { downloadFirst: !stream });
  const status = useAudioPlayerStatus(player);
  const rate = usePronunciationRate();
  const [error, setError] = useState(false);
  const playing = Boolean(uri && status.playing);

  useEffect(() => {
    if (uri && status.isLoaded) {
      player.shouldCorrectPitch = true;
      player.setPlaybackRate(rate);
    }
  }, [player, rate, status.isLoaded, uri]);

  useEffect(() => {
    onPlayingChange?.(playing);
    if (playing && onPlayingChange) return () => onPlayingChange(false);
  }, [onPlayingChange, playing]);

  if (!uri) return <Text style={styles.caption}>{t('referenceAudioPending')}</Text>;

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
      <Button kind="secondary" icon={playing ? 'pause' : 'volume-2'} onPress={toggle}>
        {t(playing ? 'pauseAudio' : 'playAudio')}
      </Button>
      {error && <Text style={styles.status}>{t('audioError')}</Text>}
    </View>
  );
}
