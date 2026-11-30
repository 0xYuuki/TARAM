import React, { createContext, useCallback, useContext, useEffect, useId, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { useText } from './languageContext';
import { playPronunciation } from './pronunciationPlayer';
import { API_URL } from './sync';
import { Icon, palette, styles } from './ui';

const Context = createContext(null);

export function WordAudioProvider({ children }) {
  const [status, setStatus] = useState(null);
  const [slow, setSlow] = useState(false);
  const current = useRef(null);
  const rate = slow ? 0.78 : 1;

  const release = useCallback(id => {
    const playback = current.current;
    if (!playback || (id !== undefined && playback.id !== id)) return;
    current.current = null;
    clearTimeout(playback.timeout);
    playback.stop?.();
    setStatus(null);
  }, []);

  const toggle = useCallback((id, text, uri) => {
    const cancelling = current.current?.id === id;
    release();
    if (cancelling) return;
    const url = uri || (API_URL && `${API_URL}/v1/speech/pronunciation?text=${encodeURIComponent(text)}`);
    if (!url) {
      setStatus({ id, state: 'offline' });
      return;
    }

    const playback = { id };
    current.current = playback;
    setStatus({ id, state: 'loading' });
    const failed = () => {
      if (current.current !== playback) return;
      release(id);
      setStatus({ id, state: 'error' });
    };
    playback.timeout = setTimeout(failed, 20000);
    try {
      const stop = playPronunciation(url, rate, {
        playing() {
          if (current.current !== playback) return;
          clearTimeout(playback.timeout);
          setStatus(previous => previous?.id === id && previous.state === 'playing' ? previous : { id, state: 'playing' });
        },
        ended() { if (current.current === playback) release(id); },
        failed,
      });
      if (current.current === playback) playback.stop = stop;
      else stop();
    } catch {
      failed();
    }
  }, [rate, release]);

  const toggleSpeed = useCallback(() => {
    release();
    setSlow(previous => !previous);
  }, [release]);

  useEffect(() => () => release(), [release]);
  const controls = useMemo(() => ({ status, toggle, release, rate, toggleSpeed }), [status, toggle, release, rate, toggleSpeed]);
  return <Context.Provider value={controls}>{children}</Context.Provider>;
}

export function usePronunciationRate() {
  return useContext(Context)?.rate ?? 1;
}

export function PronunciationSpeed() {
  const t = useText();
  const { rate, toggleSpeed } = useContext(Context);
  const slow = rate < 1;
  return <Pressable accessibilityRole="switch" accessibilityLabel={t('slowPronunciation')} aria-checked={slow}
    accessibilityState={{ checked: slow }} onPress={toggleSpeed}
    style={({ pressed }) => [screen.speed, slow && styles.selected, pressed && styles.pressed]}>
    <Icon name="clock" size={16} color={palette.green} />
    <Text style={styles.strong}>{t('slowPronunciation')}</Text>
    <Text style={styles.caption}>{t(slow ? 'speedOn' : 'speedOff')}</Text>
  </Pressable>;
}

export function WordAudio({ text, uri, onPlayingChange, disabled = false }) {
  const t = useText();
  const id = useId();
  const { status, toggle, release } = useContext(Context);
  const state = status?.id === id ? status.state : null;
  const playing = state === 'playing';
  const loading = state === 'loading';
  useEffect(() => () => release(id), [id, release, text, uri]);
  useEffect(() => {
    if (disabled) release(id);
  }, [disabled, id, release]);
  useEffect(() => {
    if (playing && onPlayingChange) {
      onPlayingChange(true);
      return () => onPlayingChange(false);
    }
  }, [onPlayingChange, playing]);
  return (
    <View>
      <Pressable accessibilityRole="button" accessibilityLabel={t(loading || playing ? 'stopWordAudio' : 'playWordAudio', { word: text })}
        accessibilityState={{ busy: loading, disabled }} disabled={disabled} onPress={() => toggle(id, text, uri)}
        style={({ pressed }) => [styles.iconButton, screen.control, (loading || playing) && styles.selected,
          disabled && styles.disabled, pressed && styles.pressed]}>
        {loading ? <ActivityIndicator size="small" color={palette.green} />
          : <Icon name={playing ? 'square' : 'volume-2'} color={palette.forest} size={19} />}
      </Pressable>
      {(state === 'error' || state === 'offline') && <Text style={screen.message} accessibilityLiveRegion="polite">
        {t(state === 'offline' ? 'wordAudioOffline' : 'wordAudioUnavailable')}
      </Text>}
    </View>
  );
}

const screen = StyleSheet.create({
  control: { alignSelf: 'flex-end' },
  message: { color: palette.rust, width: 100, alignSelf: 'flex-end', textAlign: 'right', fontSize: 12, marginTop: 4 },
  speed: { alignSelf: 'flex-start', flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 44,
    paddingHorizontal: 12, borderRadius: 13, borderColor: palette.line, borderWidth: 1, backgroundColor: palette.surface },
});
