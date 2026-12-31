/** The languages: no text missing, no gap for a value forgotten, no text used that doesn't exist. */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { macroName, typable } from '../src/protocol/board-macros.ts';
import { CHOICES, shownAs } from '../src/ui/choices.ts';
import { answerTo, FAQ, matches } from '../src/ui/faq.ts';
import { DEFAULT_LANG, isLang, languages, translate } from '../src/ui/i18n.ts';

const base = languages[DEFAULT_LANG].texts;
const slots = (text: string) => [...text.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();

for (const [code, { texts }] of Object.entries(languages)) {
  test(`${code} has every text, with the same values as ${DEFAULT_LANG}`, () => {
    assert.deepEqual(Object.keys(texts).sort(), Object.keys(base).sort());
    for (const key of Object.keys(base) as (keyof typeof base)[]) {
      assert.ok(texts[key].trim(), `${key} is empty`);
      assert.deepEqual(slots(texts[key]), slots(base[key]), key);
    }
  });
}

test('ready-made macros can be typed and named in every language', () => {
  for (const [code, { texts }] of Object.entries(languages)) {
    assert.deepEqual(typable(texts.startTextSample).unknown, [], `${code}: the keyboard only types what is on the US layout`);
    for (const key of ['startTextName', 'startShot', 'startApp', 'startCopy', 'startSite', 'startEmoji', 'startLock', 'startRepeat', 'macroNew'] as const) {
      const name = texts[key].replace('{number}', '99');
      assert.equal(macroName(name), name, `${code}: ${key} is cut off`);
    }
  }
});

test('every text key used in index.html exists', () => {
  const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  const used = [...html.matchAll(/data-t(?:-label)?="(\w+)"/g)].map((m) => m[1]!);
  assert.ok(used.length > 20);
  for (const key of used) assert.ok(key in base, `${key} is missing`);
});

test('every choice for a Jackrabbit setting has a text', () => {
  for (const [field, values] of Object.entries(CHOICES)) {
    for (const value of values) assert.ok(`${field}${value}` in base, `${field}${value} is missing`);
  }
});

test('our own firmware shows a value it treats like another one as that one', () => {
  assert.equal(shownAs('readout', 3, true), 1);
  assert.equal(shownAs('music', 2, true), 3);
  assert.equal(shownAs('clock', 3, true), 0);
  assert.equal(shownAs('readout', 4, true), 4);
  for (const [field, values] of Object.entries(CHOICES)) {
    for (const value of values) {
      assert.equal(shownAs(field as keyof typeof CHOICES, value, false), value);
      const shown = shownAs(field as keyof typeof CHOICES, value, true);
      assert.ok((values as readonly number[]).includes(shown), `${field}${value}`);
      assert.equal(shownAs(field as keyof typeof CHOICES, shown, true), shown);
    }
  }
});

test('translate fills in values', () => {
  assert.equal(translate('en', 'statusOn', { name: 'AK820' }), 'AK820 connected');
  assert.ok(isLang('id') && !isLang('xx') && !isLang('toString') && !isLang(null));
});

test('every question of the FAQ is there once and has an answer', () => {
  const questions = FAQ.flatMap(({ items }) => [...items]);
  assert.equal(new Set(questions).size, questions.length);
  for (const question of questions) assert.ok(answerTo(question) in base, question);
  assert.ok(matches('BATERAI persen', base.faqPercent) && matches('', 'x') && !matches('kopi', base.faqPercent));
});
