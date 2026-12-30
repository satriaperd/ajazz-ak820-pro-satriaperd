import { en } from './locales/en.ts';
import { id } from './locales/id.ts';

export type TextKey = keyof typeof id;
export type Texts = Record<TextKey, string>;
export type Values = Record<string, string | number>;

/** To add a language: create locales/<code>.ts, then add one line here. */
export const languages = {
  id: { name: 'Indonesia', locale: 'id-ID', texts: id as Texts },
  en: { name: 'English', locale: 'en-GB', texts: en },
} as const;

export type Lang = keyof typeof languages;
export const DEFAULT_LANG: Lang = 'id';

export const isLang = (value: unknown): value is Lang =>
  typeof value === 'string' && Object.hasOwn(languages, value);

export function translate(lang: Lang, key: TextKey, values: Values = {}): string {
  return languages[lang].texts[key].replace(/\{(\w+)\}/g, (whole, name: string) => String(values[name] ?? whole));
}
