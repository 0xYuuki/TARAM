import en from './locales/en.js';
import tl from './locales/tl.js';
import bcl from './locales/bcl.js';
import { VOCABULARY } from './vocabulary.js';

export const LANGUAGES = [
  { id: 'en', label: 'English', shortLabel: 'EN' },
  { id: 'tl', label: 'Tagalog', shortLabel: 'TL' },
  { id: 'bcl', label: 'Bikol', shortLabel: 'BIK' },
];

export const MESSAGES = Object.fromEntries(Object.entries({ en, tl, bcl }).map(([id, messages]) => {
  const meanings = Object.fromEntries(VOCABULARY.map(word => [`concept.${word.id}`, word.meanings[id]]));
  return [id, { ...messages, ...meanings }];
}));

export function getLanguage(id) {
  return LANGUAGES.find(language => language.id === id) ?? LANGUAGES[0];
}

export function createTranslator(id) {
  const messages = MESSAGES[getLanguage(id).id];
  return (key, values = {}) => (messages[key] ?? en[key] ?? key).replace(
    /\{(\w+)\}/g, (placeholder, name) => values[name] ?? placeholder,
  );
}
