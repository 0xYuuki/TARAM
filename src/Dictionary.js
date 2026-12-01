import React, { useEffect, useState } from 'react';
import { Linking, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { CORPUS } from './corpus';
import { DICTIONARY_LETTERS, groupDictionaryEntries } from './dictionaryBrowse';
import { useText } from './languageContext';
import { requestCorpus } from './reviewedCorpus';
import { API_URL } from './sync';
import { Button, Heading, Icon, IconButton, palette, styles } from './ui';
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

function AlphabetFilter({ letter, onSelect }) {
  const t = useText();
  const [open, setOpen] = useState(false);
  const label = letter === '#' ? t('dictionaryOtherLetters') : letter;
  return <View style={screen.filter}>
    <View style={styles.row}>
      <Pressable accessibilityRole="button" accessibilityLabel={t('dictionaryLetterFilter')}
        aria-expanded={open} accessibilityState={{ expanded: open }} onPress={() => setOpen(!open)}
        style={({ pressed }) => [styles.row, screen.filterButton, pressed && styles.pressed]}>
        <Text style={styles.strong}>{letter ? `${t('dictionaryAlphabet')} · ${label}` : t('dictionaryAlphabet')}</Text>
        <Icon name={open ? 'chevron-up' : 'chevron-down'} size={16} color={palette.green} />
      </Pressable>
      {!!letter && <IconButton icon="x" label={t('dictionaryClearLetter')} onPress={() => { onSelect(''); setOpen(false); }} />}
    </View>
    {open && <View style={[styles.list, screen.letters]} accessibilityRole="radiogroup" accessibilityLabel={t('dictionaryLetterFilter')}>
      {['', ...DICTIONARY_LETTERS].map(initial => {
        const checked = initial === letter;
        const choice = initial === '#' ? t('dictionaryOtherLetters') : initial || t('dictionaryAllLetters');
        return <Pressable key={initial || 'all'} accessibilityRole="radio" accessibilityLabel={choice}
          aria-checked={checked} accessibilityState={{ checked }} onPress={() => { onSelect(initial); setOpen(false); }}
          style={({ pressed }) => [screen.letter, checked && styles.selected, pressed && styles.pressed]}>
          <Text style={styles.strong}>{choice}</Text>
        </Pressable>;
      })}
    </View>}
  </View>;
}

export function Dictionary({ track, onClose, onPageChange }) {
  const t = useText();
  const [input, setInput] = useState('');
  const [search, setSearch] = useState({ term: '', letter: '', offset: 0, view: 'auto' });
  const [result, setResult] = useState(null);
  const remote = Boolean(API_URL);

  useEffect(() => {
    if (!remote) return;
    let active = true;
    const path = `/v1/corpus/vocabulary?track=${track.id}&q=${encodeURIComponent(search.term)}&letter=${encodeURIComponent(search.letter)}&offset=${search.offset}&view=${search.view}`;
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
  const sections = groupDictionaryEntries(useSamples ? samples : data?.items ?? [], search.letter);
  const sharedSources = preview ? sections[0]?.entries[0].sources ?? [] : [];
  const notice = current?.error ? 'dictionaryOffline' : useSamples && data && sections.length ? 'dictionaryReviewPending'
    : useSamples && sections.length ? 'prototypeNotice' : null;

  function submit() { setSearch({ ...search, term: input.trim(), offset: 0 }); }

  function openView(view) { setSearch({ ...search, offset: 0, view }); }

  function openPage(offset) {
    setSearch({ ...search, offset });
    onPageChange();
  }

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
      <AlphabetFilter letter={search.letter} onSelect={letter => setSearch({ ...search, letter, offset: 0 })} />
      {remote && !current && <Text accessibilityLiveRegion="polite" style={styles.caption}>{t('dictionaryLoading')}</Text>}
      {notice && <Text style={styles.caption}>{t(notice)}</Text>}
      {!!sharedSources.length && <View style={screen.attribution}>
        <Text style={styles.caption}>{t('importedPrototype')}</Text>
        <SourceLinks sources={sharedSources} />
      </View>}
      {(useSamples || data) && !sections.length && <Text style={styles.body} accessibilityLiveRegion="polite">{t('dictionaryEmpty')}</Text>}
      {sections.map(({ letter, entries }) => <View key={letter} style={screen.section}>
        <Text accessibilityRole="header" style={screen.sectionTitle}>{letter === '#' ? t('dictionaryOtherLetters') : letter}</Text>
        <View style={styles.list}>{entries.map((entry, index) => <View key={entry.id} style={[styles.listRow, index > 0 && styles.divider]}>
          <View style={styles.row}>
            <View style={styles.rowText}>
              <Text style={styles.strong}>{entry.expression}</Text>
              <Text style={styles.body}>{entry.meaning}</Text>
            </View>
            <WordAudio text={entry.expression} uri={entry.audioUri} />
          </View>
          {!preview && !!entry.sources?.length && <SourceLinks sources={entry.sources} />}
        </View>)}</View>
      </View>)}
      {(search.offset > 0 || data?.nextOffset != null) && <View style={styles.row}>
        {search.offset > 0 && <Button style={styles.rowText} kind="secondary" onPress={() => openPage(Math.max(0, search.offset - 30))}>{t('dictionaryPrevious')}</Button>}
        {data?.nextOffset != null && <Button style={styles.rowText} kind="secondary" onPress={() => openPage(data.nextOffset)}>{t('dictionaryNext')}</Button>}
      </View>}
    </>
  );
}

const screen = StyleSheet.create({
  input: { flex: 1, minHeight: 46, borderWidth: 1, borderColor: palette.line, borderRadius: 12, paddingHorizontal: 12, fontSize: 16, color: palette.ink, backgroundColor: palette.surface },
  source: { color: palette.green, fontSize: 13, textDecorationLine: 'underline' },
  attribution: { gap: 2 },
  filter: { gap: 6 },
  filterButton: { minHeight: 46, backgroundColor: palette.surface, borderColor: palette.line, borderWidth: 1, borderRadius: 12,
    paddingHorizontal: 12, justifyContent: 'space-between', flex: 1 },
  letters: { flexDirection: 'row', flexWrap: 'wrap', padding: 5, gap: 3 },
  letter: { minWidth: 44, minHeight: 44, borderRadius: 10, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 8 },
  section: { gap: 5 },
  sectionTitle: { color: palette.forest, fontSize: 17, fontWeight: '800', paddingLeft: 4 },
});
