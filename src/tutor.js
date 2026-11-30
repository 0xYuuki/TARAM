export const ALGORITHM_VERSION = '1.0.0';

function tokenize(text) {
  return text.normalize('NFC').toLowerCase().match(/[\p{L}\p{M}\p{N}]+/gu) ?? [];
}

function containsPhrase(tokens, phrase) {
  return tokens.some((_, index) => phrase.every((token, offset) => tokens[index + offset] === token));
}

function matchingEvidence(tokens, aliases) {
  const inputWords = new Set(tokens);
  let strongest = 0;
  for (const alias of aliases) {
    const phrase = tokenize(alias);
    if (!phrase.length) continue;
    if (containsPhrase(tokens, phrase)) {
      strongest = Math.max(strongest, 100 + Math.min(phrase.length, 10) * 5);
      continue;
    }
    const words = [...new Set(phrase)];
    const matches = words.filter(word => inputWords.has(word)).length;
    if (matches >= 2 && matches / words.length >= 0.75) {
      strongest = Math.max(strongest, Math.floor(40 * matches / words.length));
    }
  }
  return strongest;
}

export function createTutor(corpus, { includeDrafts = false } = {}) {
  const entries = corpus.entries.filter(entry => entry.status === 'published' || (includeDrafts && entry.status === 'draft'));
  const metadata = { algorithmVersion: ALGORITHM_VERSION, corpusVersion: corpus.version };
  const concepts = new Map(corpus.concepts.map(concept => [concept.id, concept]));

  function resolveConcept(conceptId, trackId) {
    const concept = concepts.get(conceptId);
    if (!concept) return { ...metadata, kind: 'unsupported', trackId };

    const entry = entries.find(item => item.conceptId === concept.id && item.trackId === trackId);
    return entry
      ? { ...metadata, kind: 'answer', trackId, concept, entry }
      : { ...metadata, kind: 'missing', trackId, concept };
  }

  function ask(query, trackId, scenarioId) {
    const tokens = tokenize(query);
    const ranked = [];

    for (const concept of corpus.concepts) {
      const forms = entries.filter(entry => entry.conceptId === concept.id);
      const aliases = [...concept.aliases, ...forms.flatMap(entry => [entry.expression, ...entry.aliases])];
      const evidence = matchingEvidence(tokens, aliases);
      if (!evidence) continue;
      const context = concept.scenarios.includes(scenarioId) ? 8 : 0;
      ranked.push({ concept, score: evidence + context });
    }

    ranked.sort((first, second) => second.score - first.score);
    if (!ranked.length) return { ...metadata, kind: 'unsupported', trackId };

    const plausible = ranked.filter(candidate => ranked[0].score - candidate.score < 6);
    if (plausible.length > 1) {
      return { ...metadata, kind: 'clarify', trackId, choices: plausible.map(candidate => candidate.concept) };
    }

    return resolveConcept(ranked[0].concept.id, trackId);
  }

  return { ask, resolveConcept };
}
