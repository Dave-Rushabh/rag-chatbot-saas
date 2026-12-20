/**
 * The languages of the chat. English is always on, because the search and all checks work in
 * English. This file has no imports, so the browser code can use it too.
 */
export const LANGUAGES = {
  en: { name: 'English', own: 'English', rightToLeft: false },
  ar: { name: 'Arabic', own: 'العربية', rightToLeft: true },
  es: { name: 'Spanish', own: 'Español', rightToLeft: false },
  fr: { name: 'French', own: 'Français', rightToLeft: false },
  de: { name: 'German', own: 'Deutsch', rightToLeft: false },
  it: { name: 'Italian', own: 'Italiano', rightToLeft: false },
  pt: { name: 'Portuguese', own: 'Português', rightToLeft: false },
  hi: { name: 'Hindi', own: 'हिन्दी', rightToLeft: false },
  ru: { name: 'Russian', own: 'Русский', rightToLeft: false },
} as const;

export type Language = keyof typeof LANGUAGES;
export const LANGUAGE_CODES = Object.keys(LANGUAGES) as Language[];
