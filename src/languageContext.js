import { createContext, useContext } from 'react';
import { createTranslator } from './localization';

export const LanguageContext = createContext(createTranslator('en'));

export function useText() {
  return useContext(LanguageContext);
}
