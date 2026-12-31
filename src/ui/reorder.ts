/** Dragging rows of a list into another order, by mouse, touch or keyboard. */
import { play } from './motion.ts';

/** Where a row lands: the last row whose middle its leading edge has passed. Tops and heights are those before the drag. */
export function landing(rows: readonly { top: number; height: number }[], from: number, by: number): number {
  const top = rows[from]!.top + by;
  const bottom = top + rows[from]!.height;
  let to = from;
  for (let i = from + 1; i < rows.length && bottom > rows[i]!.top + rows[i]!.height / 2; i++) to = i;
  for (let i = from - 1; i >= 0 && top < rows[i]!.top + rows[i]!.height / 2; i--) to = i;
  return to;
}

/** Closer than this to the edge of the list it scrolls, at most this many pixels per frame. */
const EDGE = 48;
const FASTEST = 12;

/**
 * Lets a row be dragged by its grip, with a mouse, pen or finger; the arrow keys do the same from the keyboard.
 * `drop` changes the order and draws the list again.
 */
export function draggable(list: HTMLElement, grip: HTMLElement, index: number, drop: (from: number, to: number) => void) {
  const landed = (to: number) => list.children[to] as HTMLElement | undefined;
  const focus = (to: number) => landed(to)?.querySelector<HTMLElement>('.grip')?.focus({ preventScroll: true });

  grip.addEventListener('keydown', (event) => {
    const to = index + (event.key === 'ArrowUp' ? -1 : event.key === 'ArrowDown' ? 1 : 0);
    if (to === index) return;
    event.preventDefault();
    if (to < 0 || to >= list.children.length || list.classList.contains('sorting')) return;
    drop(index, to);
    focus(to);
    landed(to)?.scrollIntoView({ block: 'nearest' });
  });

  grip.addEventListener('pointerdown', (event) => {
    if (event.button !== 0 || list.classList.contains('sorting')) return;
    event.preventDefault();
    grip.focus({ preventScroll: true });
    const rows = [...list.children] as HTMLElement[];
    const row = rows[index]!;
    // Measured inside the list, so scrolling it or the page while dragging changes nothing.
    const inside = (y: number) => y - list.getBoundingClientRect().top + list.scrollTop;
    const places = rows.map((el) => ({ top: inside(el.getBoundingClientRect().top), height: el.offsetHeight }));
    const last = places.at(-1)!;
    const lowest = places[0]!.top - places[index]!.top;
    const highest = last.top + last.height - places[index]!.top - places[index]!.height;
    const gap = rows.length > 1 ? places[1]!.top - places[0]!.top - places[0]!.height : 0;
    const start = inside(event.clientY);
    let y = event.clientY;
    let by = 0;
    let to = index;
    let frame = 0;

    const place = () => {
      by = Math.min(highest, Math.max(lowest, inside(y) - start));
      to = landing(places, index, by);
      row.style.transform = `translateY(${by}px)`;
      rows.forEach((el, i) => {
        if (i === index) return;
        const step = i > index && i <= to ? -1 : i < index && i >= to ? 1 : 0;
        el.style.transform = step ? `translateY(${step * (places[index]!.height + gap)}px)` : '';
      });
    };
    /** Near the edge of what is visible, the list moves along; if it can't, the page does. */
    const follow = () => {
      if (!row.isConnected) return end(false);
      const box = list.getBoundingClientRect();
      const above = Math.max(box.top, 0) + EDGE - y;
      const below = y - Math.min(box.bottom, innerHeight) + EDGE;
      const speed = above > 0 ? -Math.min(FASTEST, above / 4) : below > 0 ? Math.min(FASTEST, below / 4) : 0;
      if (speed) {
        const was = list.scrollTop;
        list.scrollTop += speed;
        if (list.scrollTop === was && (speed < 0 ? box.top < 0 : box.bottom > innerHeight)) scrollBy({ top: speed, behavior: 'instant' });
        place();
      }
      frame = requestAnimationFrame(follow);
    };
    const move = (e: PointerEvent) => { if (e.pointerId === event.pointerId) { y = e.clientY; place(); } };
    const up = (e: PointerEvent) => { if (e.pointerId === event.pointerId) end(true); };
    const stop = (e: PointerEvent) => { if (e.pointerId === event.pointerId) end(false); };
    const escape = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.preventDefault();
      e.stopPropagation();
      end(false);
    };
    const end = (keep: boolean) => {
      cancelAnimationFrame(frame);
      grip.removeEventListener('pointermove', move);
      grip.removeEventListener('pointerup', up);
      grip.removeEventListener('pointercancel', stop);
      grip.removeEventListener('lostpointercapture', stop);
      removeEventListener('keydown', escape, true);
      list.classList.remove('sorting');
      row.classList.remove('dragging');
      for (const el of rows) el.style.transform = '';
      if (!row.isConnected) return;
      const seen = row.getBoundingClientRect().top + by;
      const moved = keep && to !== index;
      if (moved) {
        drop(index, to);
        focus(to);
      }
      const now = moved ? landed(to) : row;
      if (now && by) play(now, [{ transform: `translateY(${seen - now.getBoundingClientRect().top}px)` }, { transform: 'none' }], 180);
    };

    list.classList.add('sorting');
    row.classList.add('dragging');
    grip.setPointerCapture(event.pointerId);
    grip.addEventListener('pointermove', move);
    grip.addEventListener('pointerup', up);
    grip.addEventListener('pointercancel', stop);
    grip.addEventListener('lostpointercapture', stop);
    addEventListener('keydown', escape, true);
    frame = requestAnimationFrame(follow);
  });
}
