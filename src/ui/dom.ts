export const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
export const all = <T extends HTMLElement>(selector: string) => [...document.querySelectorAll<T>(selector)];
export const checked = (name: string) =>
  document.querySelector<HTMLInputElement>(`input[name='${name}']:checked`)?.value ?? '';
export function check(name: string, value: string) {
  for (const input of all<HTMLInputElement>(`input[name='${name}']`)) input.checked = input.value === value;
}
