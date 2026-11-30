export const TRACKS = [
  { id: 'canaman', name: 'Canaman', locality: 'Canaman, Camarines Sur', mark: 'C', color: '#175740' },
  { id: 'naga', name: 'Naga', locality: 'Naga City, Camarines Sur', mark: 'N', color: '#985235' },
  { id: 'partido', name: 'Partido', locality: 'Goa, Camarines Sur', mark: 'P', color: '#544778' },
];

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
  { id: 'apology', label: 'Apologize', aliases: ['excuse me', 'i am sorry', 'pasensya na'], scenarios: ['apology'] },
  { id: 'attention', label: 'Get someone’s attention', aliases: ['excuse me', 'get attention'], scenarios: ['attention'] },
  { id: 'market', label: 'Ask where the market is', aliases: ['where is the market', 'saan ang palengke'], scenarios: [] },
];

// Shared prototype fixtures. Replace them with per-track reviewed entries for study use.
const sampleExpressions = [
  ['morning', 'Marhay na aga', 'A greeting for the morning.'],
  ['evening', 'Marhay na banggi', 'A greeting for the evening.'],
  ['thanks', 'Dios mabalos', 'An expression of thanks.'],
  ['apology', 'Pasensya na po', 'An example to practice apologizing.'],
];

export const CORPUS = {
  version: 'prototype-1',
  concepts,
  entries: TRACKS.flatMap(track => sampleExpressions.map(([conceptId, expression, usage]) => ({
    id: `${track.id}-${conceptId}`,
    trackId: track.id,
    conceptId,
    expression,
    usage,
    aliases: [],
    audioUri: null,
    status: 'draft',
  }))),
};

export const UNIT = {
  id: 'first-greetings',
  title: 'First greetings',
  description: 'Learn simple greetings and how to thank someone.',
  conceptIds: ['morning', 'evening', 'thanks'],
};

export function getTrack(trackId) {
  return TRACKS.find(track => track.id === trackId);
}

export function getLesson(trackId) {
  const track = getTrack(trackId);
  return {
    ...UNIT,
    id: `${track.id}-${UNIT.id}`,
    track,
    cards: UNIT.conceptIds.map(conceptId => ({
      ...CORPUS.entries.find(entry => entry.trackId === track.id && entry.conceptId === conceptId),
      meaning: CORPUS.concepts.find(concept => concept.id === conceptId).label,
    })),
  };
}
