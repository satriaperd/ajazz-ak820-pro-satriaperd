// The keyboard drawn by the web app (src/ui/board-effects.ts) against the firmware's real light code, picture by
// picture: every light must have exactly the same colour. Doesn't touch the keyboard.
//   node test_led.mjs <keyboard folder> <temporary folder>     (test.sh does this)
import assert from 'node:assert/strict'; import { execFileSync } from 'node:child_process'; import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { BoardLights } from '../../src/ui/board-effects.ts';
import { BODY, buildOptions, COLORS_OF, DEFAULT_OPTIONS, REVERSIBLE } from '../../src/protocol/light-options.ts';
const [kb, tmp] = process.argv.slice(2);
const file = (f) => readFileSync(`${kb}/${f}`, 'utf8'), Q = `${kb}/../../..`;
const cut = (s, a, b) => { const i = s.indexOf(a); assert.ok(i >= 0, a); const j = s.indexOf(b, i); assert.ok(j > i, b); return s.slice(i, j); };
const { layout, animations } = JSON.parse(file('keyboard.json')).rgb_matrix;
const on = Object.keys(animations).filter((name) => animations[name]);
const table = [...file('rgb_effects.c').matchAll(/\{RGB_MATRIX_([A-Z_]+), (\d+), "/g)].map(([, name, id]) => ({ name, id: Number(id) }));
assert.equal(table.length, on.length + 3 - 2, 'every effect that is built in has a number, except the two that were merged');
const matrix = Array(90).fill(255); layout.forEach((led, i) => (matrix[led.matrix[0] * 15 + led.matrix[1]] = i));
const core = readFileSync(`${Q}/quantum/rgb_matrix/rgb_matrix.c`, 'utf8'), power = file('power.c');

mkdirSync(tmp, { recursive: true });
writeFileSync(`${tmp}/quantum.h`, `#pragma once
#include <stdbool.h>
#include <stdint.h>
#include <stdlib.h>
#include <string.h>
#define USE_CIE1931_CURVE
#define PROGMEM
#define pgm_read_byte(p) (*(p))
#define PACKED __attribute__((packed))
#include "${Q}/quantum/color.h"
${on.map((name) => `#define ENABLE_RGB_MATRIX_${name.toUpperCase()}`).join('\n')}
#define RGB_MATRIX_CUSTOM_KB
#define RGB_MATRIX_LED_COUNT 81
#define RGB_MATRIX_LED_PROCESS_LIMIT ((RGB_MATRIX_LED_COUNT + 4) / 5)
#define MATRIX_ROWS 6
#define MATRIX_COLS 15
#define LED_HITS_TO_REMEMBER 8
#define LED_FLAG_MODIFIER 1
#define HAS_FLAGS(bits, flags) ((bits & flags) == flags)
#define HAS_ANY_FLAGS(bits, flags) ((bits & flags) != 0x00)
#define NO_LED 255
#define RGB_MATRIX_TEST_LED_FLAGS() if (!HAS_ANY_FLAGS(g_led_config.flags[i], params->flags)) continue
#include "${Q}/quantum/rgb_matrix/post_config.h"
#define RGB_MATRIX_KEYREACTIVE_ENABLED
${file('config.h').match(/#define RGB_MATRIX_TYPING_HEATMAP_VAL .*\n|#define RGB_MATRIX_EFFECT_HSV .*\n/g).join('')}
typedef uint8_t led_flags_t;
typedef struct { uint8_t x, y; } led_point_t;
typedef struct { uint8_t matrix_co[MATRIX_ROWS][MATRIX_COLS]; led_point_t point[81]; uint8_t flags[81]; } led_config_t;
typedef struct { uint8_t count, x[8], y[8], index[8]; uint16_t tick[8]; } last_hit_t;
typedef struct { uint8_t iter; led_flags_t flags; bool init; } effect_params_t;
typedef struct { uint8_t enable, mode; hsv_t hsv; uint8_t speed; } rgb_config_t;
extern rgb_config_t rgb_matrix_config; extern uint32_t g_rgb_timer; extern last_hit_t g_last_hit_tracker; extern const led_config_t g_led_config;
#define RGB_MATRIX_EFFECT(name) RGB_MATRIX_##name,
#define RGB_MATRIX_CUSTOM_RAINFALL RGB_MATRIX_RAINFALL
#define RGB_MATRIX_CUSTOM_DRIFT RGB_MATRIX_DRIFT
#define RGB_MATRIX_CUSTOM_RAIN RGB_MATRIX_RAIN
enum { RGB_MATRIX_NONE,
#include "rgb_matrix_effects.inc"
#include "${kb}/rgb_matrix_kb.inc"
};
#undef RGB_MATRIX_EFFECT
static inline uint8_t rgb_matrix_get_mode(void) { return rgb_matrix_config.mode; } static inline bool rgb_matrix_is_enabled(void) { return true; }
enum { RGB_COLORS_RAINBOW, RGB_COLORS_ONE, RGB_COLORS_GRADIENT };
uint8_t rgb_matrix_effect_colors(void); uint8_t rgb_matrix_effect_time(uint8_t time); uint8_t rgb_matrix_effect_level(void); bool rgb_matrix_second_color(uint8_t led); hsv_t rgb_matrix_two_colors(bool second, uint8_t v); void rgb_matrix_mode(uint8_t mode);
void rgb_matrix_reinit_effect(void); uint8_t rgb_matrix_runner_i_time(void); bool rgb_matrix_jellybean_drop(void); uint8_t rgb_matrix_jellybean_sat(void); rgb_t rgb_matrix_hsv_to_rgb(hsv_t hsv);
void rgb_matrix_set_color(int i, uint8_t r, uint8_t g, uint8_t b); void rgb_matrix_set_color_all(uint8_t r, uint8_t g, uint8_t b); uint8_t rgb_matrix_map_row_column_to_led(uint8_t row, uint8_t col, uint8_t *led);
uint32_t timer_read(void); uint32_t timer_elapsed(uint16_t t);
`);
const anim = (f) => readFileSync(`${Q}/quantum/rgb_matrix/animations/${f}`, 'utf8');
writeFileSync(`${tmp}/rgb_matrix_effects.inc`, anim('rgb_matrix_effects.inc'));
// Functions inside functions: GCC takes them, clang on the Mac doesn't. What they do stays the same.
const flow = anim('pixel_flow_anim.h'), nested = /inline uint32_t interval\(void\) \{\s*return (.*);\s*\}/;
assert.match(flow, nested); writeFileSync(`${tmp}/pixel_flow_anim.h`, flow.replace(nested, '').replace('interval()', `(${flow.match(nested)[1]})`));
// This chip doesn't use the AVR version of sin8, and clang refuses it.
mkdirSync(`${tmp}/lib/lib8tion`, { recursive: true });
for (const f of ['lib8tion.h', 'math8.h', 'scale8.h', 'random8.h']) writeFileSync(`${tmp}/lib/lib8tion/${f}`, readFileSync(`${Q}/lib/lib8tion/${f}`));
const trig = readFileSync(`${Q}/lib/lib8tion/trig8.h`, 'utf8');
writeFileSync(`${tmp}/lib/lib8tion/trig8.h`, trig.replace(cut(trig, 'LIB8STATIC uint8_t  sin8_avr', '/// Fast 8-bit approximation of sin(x)'), ''));
writeFileSync(`${tmp}/rgb_options.c`, file('rgb_options.c'));
for (const f of ['color.h', 'led_tables.h']) writeFileSync(`${tmp}/${f}`, `#pragma once\n#include "${Q}/quantum/${f}"\n`);
mkdirSync(`${tmp}/graphics`, { recursive: true });
// The screen's memory is empty here; the choices are put in directly.
writeFileSync(`${tmp}/graphics/lcd_bus.h`, 'static bool flash_host_writing(void) { return false; } static bool lcd_blit_busy(void) { return false; } static bool flash_busy(void) { return false; } static void flash_read_bytes(uint32_t a, uint8_t *p, uint32_t n) { memset(p, 255, n); } static uint32_t flash_crc32_acc(uint32_t c, uint32_t a, uint32_t n) { return c; }\n');
for (const f of ['progmem.h', 'util.h']) writeFileSync(`${tmp}/${f}`, '#pragma once\n#include "quantum.h"\n');
writeFileSync(`${tmp}/led.c`, `#include <stdio.h>
#include "quantum.h"
#include "${Q}/quantum/led_tables.h"
#include "${Q}/quantum/led_tables.c"
#include "${Q}/quantum/color.c"
uint16_t rand16seed;
#include <lib/lib8tion/lib8tion.h>
rgb_config_t rgb_matrix_config;
#include "${kb}/rgb_speed.c"
#include "${kb}/rgb_effects.c"
void rgb_matrix_mode(uint8_t mode) { rgb_matrix_config.mode = mode; }
#include "rgb_options.c"
uint32_t g_rgb_timer; last_hit_t g_last_hit_tracker; static uint8_t g_rgb_frame_buffer[MATRIX_ROWS][MATRIX_COLS];
const led_config_t g_led_config = {{${matrix.join()}}, {${layout.map((l) => `{${l.x},${l.y}}`).join()}}, {${layout.map((l) => l.flags).join()}}};
static const led_point_t k_rgb_matrix_center = {112, 32};
static uint8_t out[81][3], val_cap = 255; static uint32_t lcg = 1; static uint8_t last_effect = 255;
#undef RAND_MAX
#define RAND_MAX 0x7fffffff
#define rand() ((int)(lcg = (lcg * 1103515245u + 12345u) & 0x7fffffffu))
void rgb_matrix_set_color(int i, uint8_t r, uint8_t g, uint8_t b) { out[i][0] = r; out[i][1] = g; out[i][2] = b; }
void rgb_matrix_set_color_all(uint8_t r, uint8_t g, uint8_t b) { for (int i = 0; i < 81; i++) rgb_matrix_set_color(i, r, g, b); }
uint8_t rgb_matrix_map_row_column_to_led(uint8_t row, uint8_t col, uint8_t *led) { uint8_t i = g_led_config.matrix_co[row][col]; if (i == NO_LED) return 0; led[0] = i; return 1; }
uint32_t timer_read(void) { return g_rgb_timer; } uint32_t timer_elapsed(uint16_t t) { return (uint16_t)(g_rgb_timer - t); }
void rgb_matrix_reinit_effect(void) { last_effect = 255; }
struct rgb_matrix_limits_t { uint8_t led_min_index, led_max_index; };
static struct rgb_matrix_limits_t rgb_matrix_get_limits(uint8_t iter) { int a = 17 * iter, b = a + 17; return (struct rgb_matrix_limits_t){a, b > 81 ? 81 : b}; }
#define RGB_MATRIX_USE_LIMITS(min, max) struct rgb_matrix_limits_t limits = rgb_matrix_get_limits(params->iter); uint8_t min = limits.led_min_index, max = limits.led_max_index; (void)min; (void)max
static bool rgb_matrix_check_finished_leds(uint8_t i) { return i < 81; }
${cut(power, 'bool power_wide_mode(void)', '\nuint8_t power_val_cap')}
#include "${Q}/quantum/rgb_matrix/animations/runners/rgb_matrix_runners.inc"
#define RGB_MATRIX_EFFECT(name)
#define RGB_MATRIX_CUSTOM_EFFECT_IMPLS
#include "rgb_matrix_effects.inc"
#include "${kb}/rgb_matrix_kb.inc"
#undef RGB_MATRIX_EFFECT
static bool draw(effect_params_t *p) {
    switch (rgb_matrix_config.mode) {
#define RGB_MATRIX_EFFECT(name) case RGB_MATRIX_##name: return name(p);
#undef RGB_MATRIX_CUSTOM_EFFECT_IMPLS
#include "rgb_matrix_effects.inc"
#include "${kb}/rgb_matrix_kb.inc"
    }
    return false;
}
static void press(uint8_t led) {
    last_hit_t *h = &g_last_hit_tracker;
    if (h->count == 8) { memmove(h->x, h->x + 1, 7); memmove(h->y, h->y + 1, 7); memmove(h->index, h->index + 1, 7); memmove(h->tick, h->tick + 1, 14); h->count = 7; }
    h->x[h->count] = g_led_config.point[led].x; h->y[h->count] = g_led_config.point[led].y; h->index[h->count] = led; h->tick[h->count++] = 0;
    for (int r = 0; r < 6; r++) for (int c = 0; c < 15; c++) if (g_led_config.matrix_co[r][c] == led && rgb_matrix_config.mode == RGB_MATRIX_TYPING_HEATMAP) process_rgb_matrix_typing_heatmap(r, c);
}
int main(void) {
    int id, h, s, v, sp, led;
    rgb_options_task();
    while (scanf("%d %d %d %d %d %d", &id, &h, &s, &v, &sp, &led) == 6) {   /* one picture per line; led -1: no key */
        if (id == -1) { rand16seed = led; fwrite(use, 1, sizeof *use, stdout); continue; }
        if (id == -2) {   /* new choices, as if read from memory */
            for (unsigned i = 0; i < sizeof stored; i++) { int b; if (scanf("%d", &b) != 1) return 1; ((uint8_t *)&stored)[i] = b; }
            if (!good()) return 2;
            use = &stored; for_mode = 0;
            continue;
        }
        for (int i = 0; i < rgb_effects_n; i++) if (rgb_effects[i].id == id) rgb_matrix_config.mode = rgb_effects[i].mode;
        rgb_matrix_config.hsv = (hsv_t){h, s, v}; rgb_matrix_config.speed = sp; rgb_effects_task();
        if (led >= 0) press(led);
        g_rgb_timer += 16;
        for (int i = 0; i < g_last_hit_tracker.count; i++) { if (g_last_hit_tracker.tick[i] > 65535 - 16) g_last_hit_tracker.count--; else g_last_hit_tracker.tick[i] += 16; }
        effect_params_t p = {0, 255, last_effect != rgb_matrix_config.mode};
        while (draw(&p)) p.iter++;
        last_effect = rgb_matrix_config.mode;
        fwrite(out, 1, sizeof out, stdout);
    }
}
`);
execFileSync('cc', ['-std=gnu11', '-g', '-O1', '-w', '-fsanitize=address,undefined', '-fno-sanitize=alignment', '-fno-sanitize-recover=all', `-I${tmp}`, `-I${kb}`, `-I${Q}`, `-I${Q}/quantum/rgb_matrix/animations`, `-I${Q}/quantum/rgb_matrix/animations/runners`, `${tmp}/led.c`, '-o', `${tmp}/led`], { stdio: 'inherit' });

// All effects with several colours, speeds and choices, a key now and then, and settings that change on the way.
let seed = 7; const pick = (n) => (seed = (Math.imul(seed, 48271) >>> 0) % 0x7fffffff) % n;
const steps = [], bytes = (options) => buildOptions(options).subarray(8, 8 + BODY);
/** Random choices; the first round uses the firmware's defaults. */
const chance = (round) => round === 0 ? DEFAULT_OPTIONS : {
  second: Array.from({ length: 81 }, (_, i) => i).filter(() => pick(2)), own: Array.from({ length: 81 }, (_, i) => i).filter(() => pick(2)),
  tab: round % 5, pairs: Array.from({ length: 5 }, () => [0, 1].map(() => [pick(256), [255, 0, 140][pick(3)]])),
  of: Object.fromEntries([...COLORS_OF].map(([id, colors]) => [id, {
    colors: colors[(round - 1) % colors.length], reverse: REVERSIBLE.has(id) && pick(2) === 1, level: [0, 255, 90][pick(3)],
    stops: Array.from({ length: 2 + pick(4) }, () => [pick(256), [255, 0, 140][pick(3)]]),
  }])),
};
for (const [round, speed] of [128, 0, 255, 40, 90, 200, 128].entries()) for (const { id } of table) {
  const set = { options: chance(round), effect: id, hue: pick(256), saturation: [255, 0, 180][pick(3)], brightness: pick(256), speed };
  for (let n = 0; n < 220; n++) {
    if (n === 150) Object.assign(set, { hue: pick(256), saturation: pick(256), speed: pick(256) });
    steps.push([{ ...set }, pick(12) ? -1 : pick(81)]);
  }
}
const START = 4242;
let before = DEFAULT_OPTIONS;
const lines = [`-1 0 0 0 0 ${START}`, ...steps.map(([s, led]) => {
  const change = s.options === before ? '' : `-2 0 0 0 0 0 ${bytes(before = s.options).join(' ')}\n`;
  return `${change}${s.effect} ${s.hue} ${s.saturation} ${s.brightness} ${s.speed} ${led}`;
})];
const said = execFileSync(`${tmp}/led`, { input: lines.join('\n'), maxBuffer: 1 << 28 }), want = said.subarray(BODY);
assert.deepEqual([...said.subarray(0, BODY)], [...bytes(DEFAULT_OPTIONS)], 'the defaults are the same');
assert.equal(want.length, steps.length * 243);
const lights = new BoardLights(START), wrong = new Map();
steps.forEach(([set, led], n) => {
  if (led >= 0) lights.press(led, set.effect);
  const got = lights.step(set), at = want.subarray(n * 243, n * 243 + 243);
  if (Buffer.compare(got, at) && !wrong.has(set.effect)) wrong.set(set.effect, `picture ${n % 220}, ${JSON.stringify({ ...set, options: set.options.of[set.effect] })}: web ${got.subarray(0, 9)}, firmware ${[...at.subarray(0, 9)]}`);
});
for (const [id, what] of wrong) console.log(`DIFFERS  ${table.find((e) => e.id === id).name}: ${what}`);
assert.equal(wrong.size, 0);
const lit = table.filter(({ id }) => !steps.some(([s], n) => s.effect === id && want.subarray(n * 243, n * 243 + 243).some(Boolean)));
assert.deepEqual(lit, [], 'every effect lights up');
console.log(`led: ${table.length} effects, ${steps.length} pictures exactly the firmware's`);
