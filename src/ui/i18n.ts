/**
 * The nine languages. A text has one key in every file under locales/; id.ts decides which keys there are,
 * so TypeScript reports a language that misses one. `{name}` in a text is filled in by translate().
 */
import { en } from './locales/en.ts';
import { fil } from './locales/fil.ts';
import { id } from './locales/id.ts';
import { ja } from './locales/ja.ts';
import { ms } from './locales/ms.ts';
import { ru } from './locales/ru.ts';
import { th } from './locales/th.ts';
import { vi } from './locales/vi.ts';
import { zh } from './locales/zh.ts';

/** The keys, a full set of texts, and the values that fill the gaps. */
export type TextKey = keyof typeof id;
export type Texts = Record<TextKey, string>;
export type Values = Record<string, string | number>;

/** To add a language: create locales/<code>.ts, then add one line here. */
export const languages = {
  id: { name: 'Indonesia', locale: 'id-ID', texts: id as Texts },
  en: { name: 'English', locale: 'en-GB', texts: en },
  ms: { name: 'Bahasa Melayu', locale: 'ms-MY', texts: ms },
  fil: { name: 'Tagalog', locale: 'fil-PH', texts: fil },
  vi: { name: 'Tiếng Việt', locale: 'vi-VN', texts: vi },
  th: { name: 'ไทย', locale: 'th-TH', texts: th },
  ja: { name: '日本語', locale: 'ja-JP', texts: ja },
  zh: { name: '简体中文', locale: 'zh-CN', texts: zh },
  ru: { name: 'Русский', locale: 'ru-RU', texts: ru },
} as const;

/** The language codes, and the one used on a first visit. */
export type Lang = keyof typeof languages;
export const DEFAULT_LANG: Lang = 'id';

/** Whether a stored value is a language we have. */
export const isLang = (value: unknown): value is Lang =>
  typeof value === 'string' && Object.hasOwn(languages, value);

/** A text in this language, with its gaps filled in. */
export function translate(lang: Lang, key: TextKey, values: Values = {}): string {
  return languages[lang].texts[key].replace(/\{(\w+)\}/g, (whole, name: string) => String(values[name] ?? whole));
}
