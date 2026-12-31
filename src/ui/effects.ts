/**
 * Draws an impression of the keyboard's own effects. The real ones run inside the
 * keyboard; only their names are known, so timing and shape here are approximate.
 */
import { KEYS, type KeySpec, LAYOUT_HEIGHT, LAYOUT_WIDTH } from '../protocol/layout.ts';
import type { Lighting } from '../protocol/tables.ts';

/** Effects that travel one way, so a direction makes sense. */
export const DIRECTED = new Set([10, 11, 16, 18, 19]);

/** How bright a dark key is drawn, and three small helpers: the part after the point, a repeatable random number, a wave. */
const UNLIT = 38;
const fract = (n: number) => n - Math.floor(n);
const noise = (seed: number) => fract(Math.sin(seed * 127.1) * 43758.5);
const wave = (n: number) => 0.5 + 0.5 * Math.cos(n * 2 * Math.PI);

/** Pretend key presses for the effects that answer typing. */
function pressAt(time: number, back: number) {
  const number = Math.floor(time / 0.7) - back;
  return { key: KEYS[Math.floor(noise(number + 3) * KEYS.length)]!, age: time - number * 0.7 };
}

/** A full colour of the rainbow, for a hue from 0 to 1. */
function hsv(hue: number): [number, number, number] {
  const part = (shift: number) => {
    const k = fract(hue + shift) * 6;
    return Math.round(255 * Math.min(1, Math.max(0, Math.abs(k - 3) - 1)));
  };
  return [part(0), part(2 / 3), part(1 / 3)];
}

/** The colour of one key at one moment. */
export function effectColor(light: Lighting, key: KeySpec, seconds: number): [number, number, number] {
  const time = seconds * (0.35 + light.speed * 0.22);
  const cx = key.x + key.w / 2 - LAYOUT_WIDTH / 2;
  const cy = key.y + 0.5 - LAYOUT_HEIGHT / 2;
  const across = (cx + LAYOUT_WIDTH / 2) / LAYOUT_WIDTH;
  const along = [across, 1 - (cy / LAYOUT_HEIGHT + 0.5), cy / LAYOUT_HEIGHT + 0.5, 1 - across][light.direction] ?? across;
  const far = Math.hypot(cx, cy) / (LAYOUT_WIDTH / 2);
  const own = noise(key.index);
  const presses = [0, 1, 2, 3].map((back) => pressAt(time, back));
  const distance = (p: { key: KeySpec }) => Math.hypot(p.key.x - key.x, p.key.y - key.y);

  let level = 1;
  let hue = across;
  switch (light.mode) {
    case 0: level = 0; break;
    case 1: break;
    case 2: level = Math.max(...presses.map((p) => (p.key === key ? 1 - p.age / 2 : 0))); hue = own; break;
    case 3: level = Math.min(...presses.map((p) => (p.key === key ? p.age / 2 : 1))); break;
    case 4: level = wave(time * 0.6 + own) ** 4; hue = own; break;
    case 5: { const y = fract(time * 0.5 + noise(Math.round(key.x))) * 9 - key.y; level = y > 0 ? 1 - y / 3 : 0; break; }
    case 6: hue = own + time * 0.25; break;
    case 7: level = wave(time * 0.4); hue = Math.floor(time * 0.4 + 0.5) * 0.19; break;
    case 8: hue = time * 0.15; break;
    case 9: level = wave(far - time * 0.6); hue = far - time * 0.3; break;
    case 10: level = wave(along * 1.2 + time * 0.5); hue = along + time * 0.3; break;
    case 11: level = 0.35 + 0.65 * wave(along + time * 0.5); hue = along + time * 0.4; break;
    case 12: { const turn = Math.atan2(cy * 2, cx) / (2 * Math.PI); level = wave(turn - time * 0.4); hue = turn - time * 0.3; break; }
    case 13: level = Math.max(...presses.map((p) => 1 - Math.abs(distance(p) - p.age * 6) / 2)) ; hue = own; break;
    case 14: level = Math.max(...presses.map((p) => (Math.abs(p.key.y - key.y) < 0.5 ? 1 - Math.abs(distance(p) - p.age * 8) / 2.5 : 0))); break;
    case 15: level = Math.max(...presses.map((p) => 1 - Math.abs(distance(p) - p.age * 4) / 1.1)); break;
    case 16: { const place = (Math.floor(key.y / 1.05) + across) / 6; level = 1 - fract(light.direction % 3 ? place + time * 0.25 : place - time * 0.25) * 2; break; }
    case 17: level = wave(time * 0.5) * (1.1 - far * wave(time * 0.5)); break;
    case 18: level = wave(along + cy / 8 + time * 0.5); hue = along + cy / 8 + time * 0.3; break;
    case 19: level = 1 - Math.abs(across - (0.5 - 0.5 * Math.cos(time * 1.6))) * 5; break;
  }
  const strength = Math.min(1, Math.max(0, level)) * (0.3 + 0.14 * light.brightness);
  const [r, g, b] = light.rainbow ? hsv(hue) : light.color;
  const mix = (value: number) => Math.round(UNLIT + (value - UNLIT) * strength);
  return [mix(r), mix(g), mix(b)];
}
