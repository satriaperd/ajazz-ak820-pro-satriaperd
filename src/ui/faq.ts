/**
 * The questions on the help page, and the search through them. The texts are in the locale files:
 * `faqClock` is a question and `faqClockA` its answer.
 */
import type { TextKey } from './i18n.ts';

/** The questions of the FAQ page, in reading order. An answer has its question's key with an A after it. */
export const FAQ = [
  { title: 'faqGroupStart', icon: 'link', items: ['faqMac', 'faqBrowser', 'faqMissing', 'faqWireless', 'faqAgain', 'faqModels', 'faqPrivate'] },
  { title: 'faqGroupScreen', icon: 'image', items: ['faqGif', 'faqGifShow', 'faqTheme', 'faqClock', 'faqSong'] },
  { title: 'faqGroupKeys', icon: 'keys', items: ['faqIso', 'faqSide', 'faqMacro', 'faqMacroApp', 'faqMacroWrong', 'faqMacroStop', 'faqMacroPassword'] },
  { title: 'faqGroupPower', icon: 'battery', items: ['faqPercent', 'faqCharge', 'faqPair'] },
  { title: 'faqGroupFirmware', icon: 'system', items: ['faqWhat', 'faqInstall', 'faqRisk', 'faqBack', 'faqLost', 'faqJack'] },
] as const satisfies readonly { title: TextKey; icon: string; items: readonly TextKey[] }[];

/** The key of a question, and the key of its answer. */
export type Question = (typeof FAQ)[number]['items'][number];
export const answerTo = (question: Question) => `${question}A` as const;
/** Answers that go on with numbered steps and a closing note. */
export const STEPS: { readonly [Q in Question]?: { readonly steps: readonly TextKey[]; readonly note: TextKey } } = {
  faqIso: { steps: ['iso1', 'iso2', 'iso3'], note: 'isoNote' },
};

/** Without accents and capitals, so a search finds a word however it is written. */
const plain = (text: string) => text.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '');
/** Whether every word looked for is in the question or its answer. */
export function matches(search: string, ...texts: string[]): boolean {
  const all = plain(texts.join(' '));
  return plain(search).split(/\s+/).every((word) => all.includes(word));
}
