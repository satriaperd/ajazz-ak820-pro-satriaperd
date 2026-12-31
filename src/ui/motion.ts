/** The page's small animations, all of them off for people who asked their system for less motion. */

/** Asked every time, because the setting can change while the page is open. */
const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

/** Runs a short animation, or nothing if the user asked for less motion. */
export function play(el: Element, frames: Keyframe[], duration: number, easing = 'cubic-bezier(.2,.8,.3,1)') {
  return reduced() ? null : el.animate(frames, { duration, easing });
}

/** Something didn't work. */
export const shake = (el: Element) =>
  play(el, [0, -7, 6, -4, 2, 0].map((x) => ({ transform: `translateX(${x}px)` })), 360, 'ease-out');

/** Something worked. */
export const pop = (el: Element) =>
  play(el, [{ transform: 'scale(1)' }, { transform: 'scale(1.025)', offset: 0.35 }, { transform: 'scale(1)' }], 420);
