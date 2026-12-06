import React, { createContext, useCallback, useContext, useEffect, useId, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Linking, Pressable, StyleSheet, Text, View } from 'react-native';
import { useText } from './languageContext';
import { playPronunciation } from './pronunciationPlayer';
import { requestCorpus } from './reviewedCorpus';
import { API_URL } from './sync';
import { playTutorNarration } from './tutorNarration';
import { Button, Icon, palette, styles } from './ui';

const Context = createContext(null);

export function WordAudioProvider({ children }) {
  const [status, setStatus] = useState(null);
  const [slow, setSlow] = useState(false);
  const current = useRef(null);
  const rate = slow ? 0.78 : 1;

  const release = useCallback((id, keepSource = false) => {
    const playback = current.current;
    if (!playback || (id !== undefined && playback.id !== id)) return;
    current.current = null;
    clearTimeout(playback.timeout);
    playback.stop?.();
    if (!keepSource) setStatus(null);
    else setStatus(previous => previous?.id === playback.id ? { ...previous, state: 'ready', audible: false } : previous);
  }, []);

  const togglePlayback = useCallback((id, tutorSpeech, source, start) => {
    const cancelling = current.current?.id === id;
    release();
    if (cancelling) return;
    if (!start) {
      setStatus({ id, state: 'offline' });
      return;
    }

    const playback = { id };
    current.current = playback;
    setStatus({ id, state: 'loading', playback, tutorSpeech, audible: false, source });
    const failed = () => {
      if (current.current !== playback) return;
      release(id);
      setStatus({ id, state: 'error' });
    };
    playback.timeout = setTimeout(failed, 20000);
    try {
      const stop = start(rate, {
        playing() {
          if (current.current !== playback) return;
          clearTimeout(playback.timeout);
          setStatus(previous => previous?.playback === playback && !previous.audible
            ? { ...previous, state: 'playing', audible: true } : previous);
        },
        waiting() {
          if (current.current !== playback) return;
          setStatus(previous => previous?.playback === playback && previous.audible
            ? { ...previous, audible: false } : previous);
        },
        ended() { if (current.current === playback) release(id, true); },
        reportSource(source) {
          setStatus(previous => previous?.playback === playback ? { ...previous, source } : previous);
        },
        failed,
      });
      if (current.current === playback) playback.stop = stop;
      else stop();
    } catch {
      failed();
    }
  }, [rate, release]);

  const toggle = useCallback((id, text, uri, tutorSpeech, reference) => {
    const query = `?text=${encodeURIComponent(text)}`;
    const url = uri || (API_URL && `${API_URL}/v1/speech/pronunciation${query}`);
    togglePlayback(id, tutorSpeech, reference ?? (uri ? { kind: 'recorded' } : null), url && ((rate, events) => {
      if (!uri) requestCorpus(`/v1/speech/pronunciation/source${query}`).then(events.reportSource).catch(() => {});
      return playPronunciation(url, rate, events);
    }));
  }, [togglePlayback]);

  const toggleSpeed = useCallback(() => {
    release();
    setSlow(previous => !previous);
  }, [release]);

  useEffect(() => () => release(), [release]);
  const controls = useMemo(() => ({ status, toggle, togglePlayback, release, rate, toggleSpeed }),
    [status, toggle, togglePlayback, release, rate, toggleSpeed]);
  return <Context.Provider value={controls}>{children}</Context.Provider>;
}

export function usePronunciationRate() {
  return useContext(Context)?.rate ?? 1;
}

export function useStopWordAudio() {
  return useContext(Context)?.release;
}

export function useTutorSpeechPlaying() {
  const status = useContext(Context)?.status;
  return Boolean(status?.tutorSpeech && status.audible);
}

export function TutorSpeech({ parts, language, disabled }) {
  const t = useText();
  const id = useId();
  const { status, release, togglePlayback } = useContext(Context);
  const current = status?.id === id ? status : null;
  const active = current?.state === 'loading' || current?.state === 'playing';
  useEffect(() => () => release(id), [id, release, language]);
  return <View>
    <Button kind="secondary" icon={active ? 'square' : 'volume-2'} disabled={disabled}
      onPress={() => togglePlayback(id, true, null, (rate, events) => playTutorNarration(parts, language, rate, events))}>
      {t(active ? 'stopTutorSpeech' : 'hearTutor')}
    </Button>
    {current?.state === 'error' && <Text style={styles.caption} accessibilityLiveRegion="polite">{t('tutorSpeechUnavailable')}</Text>}
    {current?.source?.kind === 'synthetic' && <Text style={styles.caption}>{t('tutorSyntheticExamples')}</Text>}
  </View>;
}

export function PronunciationSpeed() {
  const t = useText();
  const { rate, toggleSpeed } = useContext(Context);
  const slow = rate < 1;
  return <Pressable accessibilityRole="switch" accessibilityLabel={t('slowPronunciation')} aria-checked={slow}
    accessibilityState={{ checked: slow }} onPress={toggleSpeed}
    style={({ pressed }) => [screen.speed, slow && styles.selected, pressed && styles.pressed]}>
    <Icon name="clock" size={16} color={palette.accent} />
    <Text style={styles.strong}>{t('slowPronunciation')}</Text>
    {slow && <Icon name="check" size={14} color={palette.accent} />}
  </Pressable>;
}

export function WordAudio({ text, uri, disabled = false, tutorSpeech = false, reference, playLabel }) {
  const t = useText();
  const id = useId();
  const { status, toggle, release } = useContext(Context);
  const state = status?.id === id ? status.state : null;
  const source = status?.id === id ? status.source : null;
  const playing = state === 'playing';
  const loading = state === 'loading';
  const label = loading || playing ? t('stopWordAudio', { word: text }) : playLabel ?? t('playWordAudio', { word: text });
  useEffect(() => () => release(id), [id, release, text, uri]);
  useEffect(() => {
    if (disabled) release(id);
  }, [disabled, id, release]);
  return (
    <View>
      <Pressable accessibilityRole="button" accessibilityLabel={label}
        accessibilityState={{ busy: loading, disabled }} disabled={disabled} onPress={() => toggle(id, text, uri, tutorSpeech, reference)}
        style={({ pressed }) => [styles.iconButton, screen.control, (loading || playing) && styles.selected,
          disabled && styles.disabled, pressed && styles.pressed]}>
        {loading ? <ActivityIndicator size="small" color={palette.accent} />
          : <Icon name={playing ? 'square' : 'volume-2'} color={palette.ink} size={19} />}
      </Pressable>
      {(state === 'error' || state === 'offline') && <Text style={screen.message} accessibilityLiveRegion="polite">
        {t(state === 'offline' ? 'wordAudioOffline' : 'wordAudioUnavailable')}
      </Text>}
      {source?.kind === 'synthetic' && <Text style={screen.source} accessibilityLiveRegion="polite">{t('approximateWordAudio')}</Text>}
      {source?.kind === 'recorded' && (source.url ? <Pressable accessibilityRole="link"
        accessibilityLabel={[t('recordedWordAudio'), source.source, source.creator, source.license].filter(Boolean).join(' · ')}
        onPress={() => { if (source.url.startsWith('https://')) void Linking.openURL(source.url).catch(() => {}); }}>
        <Text style={[screen.source, screen.link]}>
          {[t('recordedWordAudio'), source.creator || source.source, source.license].filter(Boolean).join(' · ')}
        </Text>
      </Pressable> : <Text style={screen.source}>{t(source.local ? 'localWordAudio' : 'recordedWordAudio')}</Text>)}
    </View>
  );
}

const screen = StyleSheet.create({
  control: { alignSelf: 'flex-end' },
  message: { color: palette.status, width: 100, alignSelf: 'flex-end', textAlign: 'right', fontSize: 12, marginTop: 4 },
  source: { color: palette.muted, maxWidth: 116, alignSelf: 'flex-end', textAlign: 'right', fontSize: 11, marginTop: 4 },
  link: { color: palette.accent, textDecorationLine: 'underline' },
  speed: { alignSelf: 'center', flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 44,
    paddingHorizontal: 9, borderRadius: 12, borderColor: palette.line, borderWidth: 1, backgroundColor: palette.surface },
});
