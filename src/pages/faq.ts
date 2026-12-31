/** The help page: the questions of ui/faq.ts in groups that open and close, with a search. */
import type { App, PageView } from '../app.ts';
import { $ } from '../ui/dom.ts';
import type { TextKey } from '../ui/i18n.ts';
import { answerTo, FAQ, matches, STEPS } from '../ui/faq.ts';

/** Questions and answers. The only page that works without a keyboard. */
export function faqPage(app: App): PageView {
  const search = $<HTMLInputElement>('faq-search');
  let drawn = '';

  /** Built once; render() only writes the texts. */
  const groups = FAQ.map(({ title, icon, items }) => {
    const box = document.createElement('section');
    box.className = 'panel info faq';
    const head = document.createElement('header');
    head.className = 'head';
    head.innerHTML = `<span class="tile" aria-hidden="true"><svg class="icon"><use href="#i-${icon}" /></svg></span>`;
    const heading = document.createElement('h2');
    head.append(heading);
    const entries = items.map((question) => {
      const entry = document.createElement('details');
      const summary = document.createElement('summary');
      const answer = document.createElement('p');
      const texts: { el: HTMLElement; key: TextKey }[] = [{ el: answer, key: answerTo(question) }];
      entry.append(summary, answer);
      const more = STEPS[question];
      if (more) {
        const list = document.createElement('ol');
        const steps = more.steps.map((key) => ({ el: document.createElement('li'), key }));
        list.append(...steps.map(({ el }) => el));
        const note = { el: document.createElement('p'), key: more.note };
        entry.append(list, note.el);
        texts.push(...steps, note);
      }
      return { question, entry, summary, texts };
    });
    box.append(head, ...entries.map(({ entry }) => entry));
    return { title, box, heading, entries };
  });
  $('faq-list').append(...groups.map(({ box }) => box));

  /** Hides what doesn't match the search, and groups with nothing left. */
  function filter() {
    const wanted = search.value.trim();
    let found = 0;
    for (const { box, entries } of groups) {
      let here = 0;
      for (const { entry, summary, texts } of entries) {
        entry.hidden = !matches(wanted, summary.textContent!, ...texts.map(({ el }) => el.textContent!));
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
        for (const { question, summary, texts } of entries) {
          summary.textContent = app.t(question);
          for (const { el, key } of texts) el.textContent = app.t(key);
        }
      }
      filter();
    },
    show() {},
  };
}
