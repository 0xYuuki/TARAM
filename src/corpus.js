import { VOCABULARY } from './vocabulary.js';

export const TRACKS = [
  { id: 'canaman', name: 'Canaman', locality: 'Canaman, Camarines Sur', mark: 'C', color: '#175740' },
  { id: 'naga', name: 'Naga', locality: 'Naga City, Camarines Sur', mark: 'N', color: '#985235' },
  { id: 'partido', name: 'Partido', locality: 'Goa, Camarines Sur', mark: 'P', color: '#544778' },
];

// Reuse the IDs for the Naga lessons and audio when serving the single course.
export const COURSE_TRACK = TRACKS.find(track => track.id === 'naga');

export const SCENARIOS = [
  { id: 'general', title: 'Any situation' },
  { id: 'greetings', title: 'Meeting someone' },
  { id: 'attention', title: 'Getting attention' },
  { id: 'apology', title: 'Apologizing' },
];

const concepts = [
  { id: 'morning', label: 'Good morning', aliases: ['good morning', 'magandang umaga'], scenarios: ['greetings'] },
  { id: 'evening', label: 'Good evening', aliases: ['good evening', 'magandang gabi'], scenarios: ['greetings'] },
  { id: 'thanks', label: 'Thank you', aliases: ['thank you', 'thanks', 'salamat'], scenarios: ['greetings'] },
  { id: 'apology', label: 'Apologize', aliases: ['excuse me', 'i am sorry', 'pasensya na', 'paumanhin po', 'dispensa tabi'], scenarios: ['apology'] },
  { id: 'attention', label: 'Get someone’s attention', aliases: ['excuse me', 'get attention', 'paumanhin po', 'dispensa tabi'], scenarios: ['attention'] },
  { id: 'market', label: 'Ask where the market is', aliases: ['where is the market', 'saan ang palengke', 'hain an merkado'], scenarios: [] },
  ...VOCABULARY.map(({ id, meanings }) => ({ id, label: meanings.en, aliases: [meanings.en, meanings.tl], scenarios: [] })),
];

// Shared prototype fixtures. Replace them with per-track reviewed entries for study use.
const sampleExpressions = [
  ['morning', 'Marhay na aga', 'A greeting for the morning.'],
  ['evening', 'Marhay na banggi', 'A greeting for the evening.'],
  ['thanks', 'Dios mabalos', 'An expression of thanks.'],
  ['apology', 'Pasensya na po', 'An example to practice apologizing.'],
];

const sharedEntries = [
  ...sampleExpressions.map(([conceptId, expression, usage]) => ({ conceptId, expression, usage, aliases: [] })),
  ...VOCABULARY.map(word => ({ conceptId: word.id, expression: word.expression, aliases: [word.sourceForm] })),
];

export const CORPUS = {
  version: 'prototype-3',
  concepts,
  entries: TRACKS.flatMap(track => sharedEntries.map(entry => ({
    ...entry,
    id: `${track.id}-${entry.conceptId}`,
    trackId: track.id,
    audioUri: null,
    status: 'draft',
  }))),
};

export const UNITS = [
  { id: 'first-greetings', titleKey: 'lessonTitle', introKey: 'lessonIntro', icon: 'message-circle', conceptIds: ['morning', 'evening', 'thanks'] },
  { id: 'people-and-pets', titleKey: 'peopleAndPets', introKey: 'peopleAndPetsIntro', icon: 'users', conceptIds: ['person', 'child', 'sibling', 'mother', 'dog', 'cat'] },
  { id: 'at-home', titleKey: 'atHome', introKey: 'atHomeIntro', icon: 'home', conceptIds: ['house', 'key', 'water', 'cooked-rice', 'fish', 'broth'] },
];

export function getTrack(trackId) {
  return TRACKS.find(track => track.id === trackId);
}

export function getLessonId(trackId, unitId) {
  return `${trackId}-${unitId}`;
}

export function resolveLessonId(lessonId) {
  if (typeof lessonId !== 'string') return undefined;
  const track = TRACKS.find(item => lessonId.startsWith(`${item.id}-`));
  const unit = track && UNITS.find(item => lessonId === getLessonId(track.id, item.id));
  return unit ? { id: lessonId, track, unit } : undefined;
}

export function courseLessonId(lessonId) {
  const bundled = resolveLessonId(lessonId);
  if (bundled) return getLessonId(COURSE_TRACK.id, bundled.unit.id);
  return typeof lessonId === 'string'
    ? lessonId.replace(/^(canaman|partido)-(prototype-(?:numbers|greetings|food))$/, `${COURSE_TRACK.id}-$2`)
    : lessonId;
}

export function getLesson(trackId, unitId = UNITS[0].id) {
  const track = getTrack(trackId);
  const unit = UNITS.find(item => item.id === unitId);
  return {
    ...unit,
    unitId: unit.id,
    id: getLessonId(track.id, unit.id),
    track,
    cards: unit.conceptIds.map(conceptId => ({
      ...CORPUS.entries.find(entry => entry.trackId === track.id && entry.conceptId === conceptId),
      meaning: CORPUS.concepts.find(concept => concept.id === conceptId).label,
    })),
  };
}
