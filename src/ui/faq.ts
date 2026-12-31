import type { TextKey } from './i18n.ts';

/** The questions of the FAQ page, in reading order. An answer has its question's key with an A after it. */
export const FAQ = [
  { title: 'faqGroupStart', items: ['faqMac', 'faqBrowser', 'faqMissing', 'faqWireless', 'faqAgain', 'faqModels', 'faqPrivate'] },
  { title: 'faqGroupScreen', items: ['faqGif', 'faqGifShow', 'faqTheme', 'faqClock', 'faqSong'] },
  { title: 'faqGroupKeys', items: ['faqIso', 'faqSide', 'faqMacro', 'faqMacroApp', 'faqMacroWrong', 'faqMacroStop', 'faqMacroPassword'] },
  { title: 'faqGroupPower', items: ['faqPercent', 'faqCharge', 'faqPair'] },
  { title: 'faqGroupFirmware', items: ['faqWhat', 'faqInstall', 'faqRisk', 'faqBack', 'faqLost', 'faqJack'] },
] as const satisfies readonly { title: TextKey; items: readonly TextKey[] }[];

export type Question = (typeof FAQ)[number]['items'][number];
export const answerTo = (question: Question) => `${question}A` as const;

const plain = (text: string) => text.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '');
/** Whether every word looked for is in the question or its answer. */
export function matches(search: string, ...texts: string[]): boolean {
  const all = plain(texts.join(' '));
  return plain(search).split(/\s+/).every((word) => all.includes(word));
}
