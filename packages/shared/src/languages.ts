/**
 * The languages of the chat. English is always on, because the search and all checks work in
 * English. This file has no imports, so the browser code can use it too.
 */
export const LANGUAGES = {
  en: { name: 'English', own: 'English', rightToLeft: false, script: 'the Latin alphabet' },
  ar: { name: 'Arabic', own: 'العربية', rightToLeft: true, script: 'the Arabic script' },
  es: { name: 'Spanish', own: 'Español', rightToLeft: false, script: 'the Latin alphabet' },
  fr: { name: 'French', own: 'Français', rightToLeft: false, script: 'the Latin alphabet' },
  de: { name: 'German', own: 'Deutsch', rightToLeft: false, script: 'the Latin alphabet' },
  it: { name: 'Italian', own: 'Italiano', rightToLeft: false, script: 'the Latin alphabet' },
  pt: { name: 'Portuguese', own: 'Português', rightToLeft: false, script: 'the Latin alphabet' },
  hi: {
    name: 'Hindi',
    own: 'हिन्दी',
    rightToLeft: false,
    script: 'the Devanagari script (देवनागरी)',
  },
  ru: { name: 'Russian', own: 'Русский', rightToLeft: false, script: 'the Cyrillic alphabet' },
} as const;

export type Language = keyof typeof LANGUAGES;
export const LANGUAGE_CODES = Object.keys(LANGUAGES) as Language[];
