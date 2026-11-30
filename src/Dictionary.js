import React, { useEffect, useState } from 'react';
import { Linking, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { CORPUS } from './corpus';
import { useText } from './languageContext';
import { requestCorpus } from './reviewedCorpus';
import { API_URL } from './sync';
import { Button, Heading, IconButton, palette, styles } from './ui';
import { PronunciationSpeed, WordAudio } from './WordAudio';

export function SourceLinks({ sources }) {
  return sources.map(source => (
    <Pressable key={`${source.url}:${source.revision}`} accessibilityRole="link" onPress={() => {
      if (source.url.startsWith('https://')) void Linking.openURL(source.url).catch(() => {});
    }}>
      <Text style={screen.source}>{source.title} · {source.license}</Text>
    </Pressable>
  ));
}

export function Dictionary({ track, onClose }) {
  const t = useText();
  const [input, setInput] = useState('');
  const [search, setSearch] = useState({ term: '', offset: 0, view: 'auto' });
  const [result, setResult] = useState(null);
  const remote = Boolean(API_URL);

  useEffect(() => {
    if (!remote) return;
    let active = true;
    const path = `/v1/corpus/vocabulary?track=${track.id}&q=${encodeURIComponent(search.term)}&offset=${search.offset}&view=${search.view}`;
    requestCorpus(path).then(data => {
      if (!Array.isArray(data.items)) throw new Error('Invalid dictionary response');
      if (active) setResult({ search, data });
    }).catch(() => {
      if (active) setResult({ search, error: true });
    });
    return () => { active = false; };
  }, [remote, search, track.id]);

  const current = result?.search === search ? result : null;
  const data = current?.data;
  const preview = data?.view === 'preview';
  const previewAvailable = result?.data?.previewAvailable;
  const selectedView = search.view === 'auto' ? 'preview' : search.view;
  const useSamples = !remote || current?.error || (!preview && data?.items.length === 0 && search.offset === 0);
  const term = search.term.normalize('NFC').toLowerCase();
  const samples = CORPUS.entries.filter(entry => entry.trackId === track.id).map(entry => ({
    ...entry, meaning: t(`concept.${entry.conceptId}`), gloss: CORPUS.concepts.find(concept => concept.id === entry.conceptId)?.label,
  })).filter(entry => [entry.expression, entry.meaning, entry.gloss].some(value => value?.normalize('NFC').toLowerCase().includes(term)));
  const rows = useSamples ? samples : data?.items ?? [];
  const sharedSources = preview ? rows[0]?.sources ?? [] : [];
  const notice = current?.error ? 'dictionaryOffline' : useSamples && data && rows.length ? 'dictionaryReviewPending'
    : useSamples && rows.length ? 'prototypeNotice' : null;

  function submit() { setSearch({ ...search, term: input.trim(), offset: 0 }); }

  function openView(view) { setSearch({ ...search, offset: 0, view }); }

  return (
    <>
      <View style={styles.row}>
        <IconButton icon="arrow-left" label={t('backToLessons')} onPress={onClose} />
        <View style={styles.rowText}><Heading title={t('dictionary')} /></View>
        <PronunciationSpeed />
      </View>
      <View style={styles.row}>
        <TextInput value={input} onChangeText={setInput} accessibilityLabel={t('dictionaryQuery')}
          maxLength={160} placeholder={t('dictionaryQuery')} placeholderTextColor={palette.muted}
          returnKeyType="search" onSubmitEditing={submit} style={screen.input} />
        <IconButton icon="search" label={t('findExpression')} onPress={submit} />
      </View>
      {previewAvailable && <View style={styles.row}>
        <Button style={styles.rowText} kind={selectedView === 'preview' ? 'primary' : 'secondary'} onPress={() => openView('preview')}>{t('dictionaryImported')}</Button>
        <Button style={styles.rowText} kind={selectedView === 'reviewed' ? 'primary' : 'secondary'} onPress={() => openView('reviewed')}>{t('dictionaryReviewed')}</Button>
      </View>}
      {remote && !current && <Text accessibilityLiveRegion="polite" style={styles.caption}>{t('dictionaryLoading')}</Text>}
      {notice && <Text style={styles.caption}>{t(notice)}</Text>}
      {!!sharedSources.length && <View style={screen.attribution}>
        <Text style={styles.caption}>{t('importedPrototype')}</Text>
        <SourceLinks sources={sharedSources} />
      </View>}
      {(useSamples || data) && !rows.length && <Text style={styles.body}>{t('dictionaryEmpty')}</Text>}
      {!!rows.length && <View style={styles.list}>{rows.map((entry, index) => <View key={entry.id} style={[styles.listRow, index > 0 && styles.divider]}>
        <View style={styles.row}>
          <View style={styles.rowText}>
            <Text style={styles.strong}>{entry.expression}</Text>
            <Text style={styles.body}>{entry.meaning}</Text>
          </View>
          <WordAudio text={entry.expression} uri={entry.audioUri} />
        </View>
        {!preview && !!entry.sources?.length && <SourceLinks sources={entry.sources} />}
      </View>)}</View>}
      {(search.offset > 0 || data?.nextOffset != null) && <View style={styles.row}>
        {search.offset > 0 && <Button style={styles.rowText} kind="secondary" onPress={() => setSearch({ ...search, offset: Math.max(0, search.offset - 30) })}>{t('dictionaryPrevious')}</Button>}
        {data?.nextOffset != null && <Button style={styles.rowText} kind="secondary" onPress={() => setSearch({ ...search, offset: data.nextOffset })}>{t('dictionaryNext')}</Button>}
      </View>}
    </>
  );
}

const screen = StyleSheet.create({
  input: { flex: 1, minHeight: 46, borderWidth: 1, borderColor: palette.line, borderRadius: 12, paddingHorizontal: 12, fontSize: 16, color: palette.ink, backgroundColor: palette.surface },
  source: { color: palette.green, fontSize: 13, textDecorationLine: 'underline' },
  attribution: { gap: 2 },
});
