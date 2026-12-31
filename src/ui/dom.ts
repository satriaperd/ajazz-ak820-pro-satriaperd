/** Shorthands for finding elements and for groups of radio buttons. */

/** The element with this id. index.html is part of the app, so it is taken to exist. */
export const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
/** Every element that matches, as a real array. */
export const all = <T extends HTMLElement>(selector: string) => [...document.querySelectorAll<T>(selector)];
/** The chosen value of a group of radio buttons, or '' if there is none. */
export const checked = (name: string) =>
  document.querySelector<HTMLInputElement>(`input[name='${name}']:checked`)?.value ?? '';
/** Chooses a value in a group of radio buttons. */
export function check(name: string, value: string) {
  for (const input of all<HTMLInputElement>(`input[name='${name}']`)) input.checked = input.value === value;
}
