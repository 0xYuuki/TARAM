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
  const useSamples = !remote || current?.error || (!preview && data?.items.length === 0 && search.offset === 0);
  const term = search.term.normalize('NFC').toLowerCase();
  const samples = CORPUS.entries.filter(entry => entry.trackId === track.id).map(entry => ({
    ...entry, meaning: t(`concept.${entry.conceptId}`), gloss: CORPUS.concepts.find(concept => concept.id === entry.conceptId)?.label,
  })).filter(entry => [entry.expression, entry.meaning, entry.gloss].some(value => value?.normalize('NFC').toLowerCase().includes(term)));
  const rows = useSamples ? samples : data?.items ?? [];

  function submit() { setSearch({ ...search, term: input.trim(), offset: 0 }); }

  function openView(view) { setSearch({ ...search, offset: 0, view }); }

  return (
    <>
      <IconButton icon="arrow-left" label={t('backToLessons')} onPress={onClose} />
      <Heading title={t('dictionary')} detail={t('dictionaryIntro')} />
      {data?.previewAvailable && <View style={screen.views}>
        <Button kind={preview ? undefined : 'secondary'} onPress={() => openView('preview')}>{t('dictionaryImported')}</Button>
        <Button kind={preview ? 'secondary' : undefined} onPress={() => openView('reviewed')}>{t('dictionaryReviewed')}</Button>
      </View>}
      {preview && <Text style={styles.body}>{t('dictionaryPreviewNotice')}</Text>}
      <Text style={styles.caption}>{t('wordAudioNote')}</Text>
      <PronunciationSpeed />
      <TextInput value={input} onChangeText={setInput} accessibilityLabel={t('dictionaryQuery')}
        maxLength={160} placeholder={t('dictionaryQuery')} placeholderTextColor={palette.muted}
        returnKeyType="search" onSubmitEditing={submit} style={screen.input} />
      <Button icon="search" onPress={submit}>{t('findExpression')}</Button>
      {remote && !current && <Text style={styles.caption}>{t('dictionaryLoading')}</Text>}
      {current?.error && <Text style={styles.caption}>{t('dictionaryOffline')}</Text>}
      {useSamples && data && !search.term && <Text style={styles.body}>{t('dictionaryReviewPending')}</Text>}
      {useSamples && rows.length > 0 && <Text style={styles.caption}>{t('prototypeNotice')}</Text>}
      {(useSamples || data) && !rows.length && <Text style={styles.body}>{t('dictionaryEmpty')}</Text>}
      {rows.map(entry => <View key={entry.id} style={styles.card}>
        <View style={styles.row}>
          <View style={styles.rowText}>
            <Text style={styles.strong}>{entry.expression}</Text>
            <Text style={styles.body}>{entry.meaning}</Text>
          </View>
          <WordAudio text={entry.expression} uri={entry.audioUri} />
        </View>
        {!!entry.sources?.length && <SourceLinks sources={entry.sources} />}
      </View>)}
      {search.offset > 0 && <Button kind="secondary" onPress={() => setSearch({ ...search, offset: Math.max(0, search.offset - 30) })}>{t('dictionaryPrevious')}</Button>}
      {data?.nextOffset !== null && data?.nextOffset !== undefined && <Button kind="secondary" onPress={() => setSearch({ ...search, offset: data.nextOffset })}>{t('dictionaryNext')}</Button>}
    </>
  );
}

const screen = StyleSheet.create({
  input: { minHeight: 49, borderWidth: 1, borderColor: palette.line, borderRadius: 12, paddingHorizontal: 12, fontSize: 16, color: palette.ink, backgroundColor: palette.surface },
  source: { color: palette.green, fontSize: 13, textDecorationLine: 'underline' },
  views: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
});
