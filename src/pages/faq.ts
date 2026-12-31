import type { App, PageView } from '../app.ts';
import { $ } from '../ui/dom.ts';
import { answerTo, FAQ, matches } from '../ui/faq.ts';

/** Questions and answers. The only page that works without a keyboard. */
export function faqPage(app: App): PageView {
  const search = $<HTMLInputElement>('faq-search');
  let drawn = '';

  const groups = FAQ.map(({ title, items }) => {
    const box = document.createElement('section');
    box.className = 'panel faq';
    const heading = document.createElement('h2');
    const entries = items.map((question) => {
      const entry = document.createElement('details');
      const summary = document.createElement('summary');
      const answer = document.createElement('p');
      entry.append(summary, answer);
      return { question, entry, summary, answer };
    });
    box.append(heading, ...entries.map(({ entry }) => entry));
    return { title, box, heading, entries };
  });
  $('faq-list').append(...groups.map(({ box }) => box));

  function filter() {
    const wanted = search.value.trim();
    let found = 0;
    for (const { box, entries } of groups) {
      let here = 0;
      for (const { entry, summary, answer } of entries) {
        entry.hidden = !matches(wanted, summary.textContent!, answer.textContent!);
        if (!entry.hidden) here++;
      }
      box.hidden = here === 0;
      found += here;
    }
    $('faq-nothing').hidden = found > 0;
  }
  search.addEventListener('input', filter);

  return {
    render() {
      const now = app.t('faqTitle');
      search.placeholder = app.t('faqSearch');
      if (now === drawn) return;
      drawn = now;
      for (const { title, heading, entries } of groups) {
        heading.textContent = app.t(title);
        for (const { question, summary, answer } of entries) {
          summary.textContent = app.t(question);
          answer.textContent = app.t(answerTo(question));
        }
      }
      filter();
    },
    show() {},
  };
}
