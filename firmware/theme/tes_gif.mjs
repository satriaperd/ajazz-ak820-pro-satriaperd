// Pengirim GIF yang asli (src/protocol) lawan kode firmware yang asli (perintah memori, pemutar, pemilik layar, kenop),
// dengan chip memori tiruan di tingkat SPI. Tidak menyentuh keyboard.
//   node tes_gif.mjs <folder keyboard> <folder sementara>
import assert from 'node:assert/strict'; import { execFileSync, spawn } from 'node:child_process'; import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'; import { createInterface } from 'node:readline';
import { Jackrabbit } from '../../src/protocol/jackrabbit.ts';
import { GIF_FRAMES, crc32, pictureAt, headerAt } from '../../src/protocol/screen-memory.ts';
import { BODY, buildOptions, DEFAULT_OPTIONS, OPTIONS_AT } from '../../src/protocol/light-options.ts';
import { bankAt, fromRecording } from '../../src/protocol/board-macros.ts';
const [kb, tmp] = process.argv.slice(2);
const file = (f) => readFileSync(`${kb}/${f}`, 'utf8');
const cut = (s, a, b) => { const i = s.indexOf(a); assert.ok(i >= 0, a); const j = s.indexOf(b, i); assert.ok(j > i, b); return s.slice(i, j); };
const lcd = file('graphics/lcd_bus.c'), hid = file('hid_protocol.c'), ops = file('menu/menu_ops.c'), disp = file('graphics/display.c');
// Pemutar macro yang asli (macro.c), dengan QMK, radio, dan USB tiruan. Setiap laporan ke komputer dicatat.
const qmk = readFileSync(`${kb}/../../../quantum/send_string/send_string.c`, 'utf8');
mkdirSync(`${tmp}/makro/bluetooth`, { recursive: true }); mkdirSync(`${tmp}/makro/graphics`, { recursive: true });
for (const f of ['macro.c', 'macro.h']) writeFileSync(`${tmp}/makro/${f}`, file(f));
for (const f of ['connection.h', 'ak820pro.h', 'battery.h', 'power.h', 'bluetooth/ch582f_ajazz.h', 'graphics/display.h', 'graphics/lcd_bus.h']) writeFileSync(`${tmp}/makro/${f}`, '#pragma once\n');
writeFileSync(`${tmp}/makro/quantum.h`, `#pragma once
#include <stdbool.h>
#include <stdint.h>
#include "${kb}/../../../quantum/keycodes.h"
#include "${kb}/../../../quantum/modifiers.h"
#define PARAM_OVERLAY
#define pgm_read_byte(p) (*(p))
#ifndef MOD_BIT
#define MOD_BIT(k) (1u << ((k) & 7))
#endif
extern const uint8_t ascii_to_shift_lut[16], ascii_to_keycode_lut[128];
uint32_t timer_read32(void); uint32_t timer_elapsed32(uint32_t t);
uint8_t get_mods(void); void register_mods(uint8_t m); void unregister_mods(uint8_t m); void register_code(uint8_t k); void unregister_code(uint8_t k);
enum { CONNECTION_HOST_USB = 1, CONNECTION_HOST_BLUETOOTH }; int connection_get_host(void); bool battery_usb_configured(void); bool power_reserve(void); bool ch582_tx_idle(void); void display_set_param_status(const char *s);
bool flash_busy(void); bool flash_host_writing(void); bool lcd_blit_busy(void); void flash_read_bytes(uint32_t a, uint8_t *d, uint32_t n); uint32_t flash_crc32_acc(uint32_t c, uint32_t a, uint32_t n);
`);
// Pilihan per efek yang asli (rgb_options.c); hitungan warnanya diuji di tes_led.mjs.
mkdirSync(`${tmp}/opsi/graphics`, { recursive: true }); mkdirSync(`${tmp}/opsi/lib/lib8tion`, { recursive: true });
for (const f of ['rgb_options.c', 'rgb_options.h', 'rgb_effects.h']) writeFileSync(`${tmp}/opsi/${f}`, file(f));
writeFileSync(`${tmp}/opsi/color.h`, `#include "${kb}/../../../quantum/color.h"\n`); writeFileSync(`${tmp}/opsi/graphics/lcd_bus.h`, '#pragma once\n');
for (const f of ['led_tables.h', 'progmem.h', 'util.h']) writeFileSync(`${tmp}/opsi/${f}`, '#pragma once\n'); writeFileSync(`${tmp}/opsi/lib/lib8tion/lib8tion.h`, '#pragma once\n');
writeFileSync(`${tmp}/opsi/quantum.h`, `#pragma once
#include <stdbool.h>
#include <stdint.h>
#include "color.h"
#define pgm_read_byte(p) (*(p))
enum { RGB_COLORS_RAINBOW, RGB_COLORS_ONE, RGB_COLORS_GRADIENT };
static const uint8_t CIE1931_CURVE[256]; static inline uint8_t scale8(uint8_t a, uint8_t b) { return a * b >> 8; }
uint8_t rgb_matrix_get_mode(void);
bool flash_busy(void); bool flash_host_writing(void); bool lcd_blit_busy(void); void flash_read_bytes(uint32_t a, uint8_t *d, uint32_t n); uint32_t flash_crc32_acc(uint32_t c, uint32_t a, uint32_t n);
`);
writeFileSync(`${tmp}/opsi/lain.c`, '#include "quantum.h"\n#include "rgb_effects.h"\nuint8_t rgb_matrix_get_mode(void) { return 1; } uint8_t rgb_effect_id(uint8_t m) { return m; } rgb_t hsv_to_rgb(hsv_t c) { return (rgb_t){c.v, c.v, c.v}; }\n');
writeFileSync(`${tmp}/makro/lut.c`, `#include "quantum.h"\n#define PROGMEM\n#define XXXXXXX 0\n#define KCLUT_ENTRY(a, b, c, d, e, f, g, h) (((a) ? 1 : 0) << 0 | ((b) ? 1 : 0) << 1 | ((c) ? 1 : 0) << 2 | ((d) ? 1 : 0) << 3 | ((e) ? 1 : 0) << 4 | ((f) ? 1 : 0) << 5 | ((g) ? 1 : 0) << 6 | ((h) ? 1 : 0) << 7)
${cut(qmk, '__attribute__((weak)) const uint8_t ascii_to_shift_lut[16]', '/* Bit-Packed look-up table')}
${cut(qmk, '__attribute__((weak)) const uint8_t ascii_to_keycode_lut[128]', '// clang-format on')}`);
writeFileSync(`${tmp}/gif.c`, `#include <assert.h>
#include <stdbool.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include "menu/panel_owner.h"
#include "menu/menu_input.h"
#include "makro/macro.h"
void rgb_options_task(void); void rgb_options_reload(void); bool rgb_options_read(uint8_t offset, uint8_t *out, uint8_t n);
static const struct { uint8_t mode, id; } rgb_effects[] = {{1, 1}, {2, 2}, {3, 3}, {4, 22}}; static const uint8_t rgb_effects_n = 4;
enum { GIF_SLOTS = 3, GIF_FRAMES = 81 };
#define GIF_FILLED_BUSY 0x80u
typedef enum { GIF_SHOWN = 0, GIF_NONE, GIF_BUSY } gif_show_t;
/* waktu dan chip */
static uint32_t us; static uint32_t busy_until; static bool wren; static uint8_t *mem; static uint8_t in[300]; static unsigned nin; static int slowbad;
static int erases4, erases32, pages;
uint32_t timer_read32(void) { return us / 1000; } uint32_t timer_elapsed32(uint32_t t) { return us / 1000 - t; }
#define FLASH_CS 13
#define WDT_SCOPE(x) ((void)0)
typedef int SPIDriver; static SPIDriver SPID1;
static bool chip_busy(void) { return (int32_t)(us - busy_until) < 0; }
static uint8_t clock_byte(uint8_t out) {
    uint8_t r = 0xFF; unsigned n = nin; if (n < sizeof in) in[n] = out; nin++;
    if (in[0] == 0x05 && n >= 1) return chip_busy() ? 1 : 0;
    if (in[0] == 0x9F && n >= 1 && n < 4) return (uint8_t[]){0x85, 0x20, 0x18}[n - 1];
    if (in[0] == 0x03 && n >= 4) { assert(!chip_busy()); uint32_t a = (uint32_t)in[1] << 16 | in[2] << 8 | in[3]; r = mem[a + n - 4]; }
    return r;
}
static void gpio_write_pin(int pin, int on) {
    if (pin != FLASH_CS) return;
    if (on && nin) {
        uint32_t a = (uint32_t)in[1] << 16 | in[2] << 8 | in[3];
        if (in[0] == 0x06) wren = true;
        else if (in[0] == 0x02 || in[0] == 0x20 || in[0] == 0x52) {
            assert(wren && !chip_busy()); wren = false; assert(a >= 0x540000 && a < 0xCE0000);
            if (in[0] == 0x02) { assert(nin > 4 && nin <= 260); for (unsigned i = 4; i < nin; i++) mem[(a & ~255u) | ((a + i - 4) & 255u)] &= in[i]; busy_until = us + 700; pages++; }
            else { uint32_t n = in[0] == 0x20 ? 4096 : 32768; memset(mem + (a & ~(n - 1)), 0xFF, n); busy_until = us + (n == 4096 ? 45000 : 120000); if (n == 4096) erases4++; else erases32++; }
        }
    }
    nin = 0;
}
static void spiSend(SPIDriver *d, size_t n, const void *p) { (void)d; for (size_t i = 0; i < n; i++) (void)clock_byte(((const uint8_t *)p)[i]); us += (uint32_t)n / 2; }
static void spiReceive(SPIDriver *d, size_t n, void *p) { (void)d; for (size_t i = 0; i < n; i++) ((uint8_t *)p)[i] = clock_byte(0); us += (uint32_t)n / 2; }
static void spiExchange(SPIDriver *d, size_t n, const void *o, void *p) { (void)d; for (size_t i = 0; i < n; i++) ((uint8_t *)p)[i] = clock_byte(((const uint8_t *)o)[i]); }
/* layar */
static bool blit_done = true, blit_lost; static uint32_t blit_end; static uint32_t shown[4096]; static int nshown; static uint8_t backlight = 50;
#define MADCTL_ANIM 1
#define MADCTL_DASH 1
#define cs(x) ((void)0)
static void bus_quiesce(void) {} static void set_madctl(uint8_t v) { (void)v; } static void lcd_flash_init(void) {}
static void lcd_blit_wait(void) { if (!blit_done) { us = blit_end; blit_done = true; } }
static void blit_arm(uint32_t a) { assert(!chip_busy()); lcd_blit_wait(); blit_done = false; blit_end = us + 12000; assert(nshown < 4096); shown[nshown++] = a; }
uint8_t display_backlight_effective(void) { return backlight; }
bool anim_active(void); uint32_t flash_crc32(uint32_t addr, uint32_t len); void flash_read_bytes(uint32_t a, uint8_t *d, uint32_t n); void anim_stop(void);
void menu_edit_rollback(void) {} 
bool display_anim_admissible(void) { return po_anim_admissible(); }
static uint16_t acts; static bool wake_held; static uint16_t ev(po_event_t e) { return acts = po_event(e, wake_held, timer_read32()); }
bool display_anim_begin(void) { return !(ev(PO_EV_ANIM_START) & PO_ACT_REFUSED); } bool display_gif_begin(void) { return !(ev(PO_EV_GIF) & PO_ACT_REFUSED); } void display_anim_end(void) { assert(!(ev(PO_EV_ANIM_STOP) & PO_ACT_REFUSED)); }
#define FLASH_ASSET_BASE    0x0CE0000u
/* layar upload */
static uint8_t up_pct, up_slot; static int up_first;
static void upload_set(uint8_t p, uint8_t s) { if (po_owner() != PANEL_UPLOAD) up_first = p; up_pct = p; up_slot = s; } static void ms_retarget(void) {}
#define OWNER_IS(o) (po_owner() == (o))
static uint16_t display_po_event(po_event_t e) { uint16_t a = ev(e); assert(!(a & PO_ACT_REFUSED)); return a; }
bool lcd_blit_busy(void) { return !blit_done; } bool flash_busy(void);
static bool reserve, splash_cleared; static int notes; static void note_message(void) { notes++; } bool power_reserve(void) { return reserve; }
static bool home_gif; static uint8_t home_slot; static int home_writes; bool kb_eeconfig_get_home_gif(void) { return home_gif; } void kb_eeconfig_set_home(bool g, uint8_t s) { if (g != home_gif || s != home_slot) home_writes++; home_gif = g; home_slot = s; }
void display_home(void); void display_gif_pause(void); gif_show_t anim_show(bool from_menu); uint8_t anim_picked(void); void anim_pick(uint8_t slot);
${cut(disp, '#define UPLOAD_DONE_MS', 'bool display_gif_showing(void)')}
${cut(lcd, '#define GIF_BASE', '\n\n')}
${cut(lcd, 'static bool spi1_xfer(', '// Bare-metal single byte')}
#define FLASH_CMD_READ 0x03
#define FLASH_CMD_WREN 0x06
${cut(lcd, '#define FLASH_CMD_RDSR', '// ---------------------------------------------------------------------------\n// Flash-resident asset index').replace(/#define FLASH_CMD_(READ|WREN) .*/g, '')}
${cut(lcd, 'static bool     anim_on = false;', '// True while the flash-animation player')}
bool anim_active(void) { return anim_on; }
${cut(lcd, 'static void anim_frame(void)', 'void anim_task(void) {')}
${lcd.slice(lcd.indexOf('void anim_task(void) {'), lcd.indexOf('\n}\n', lcd.indexOf('void anim_task(void) {')) + 3)}
/* kenop */
enum { ENV_GIF_SHOWN = 0 };
static bool menu_enabled(void) { return true; } static bool env_screen_next(void) { return display_screen_next(); }
enum { MK_NONE, MK_FIXTURE, MK_MENU }; static bool armed; static uint8_t kind_for_new_session(uint8_t k) { return k; } static void kind_refused(uint8_t k) { (void)k; } static uint16_t env_po_event(po_event_t e) { return ev(e); }
${cut(ops, 'bool menu_physical(', 'static void screen_open(')}
/* perintah */
typedef uint32_t systime_t; static systime_t chVTGetSystemTimeX(void) { return us; }
#define chTimeDiffX(a, b) ((b) - (a))
#define TIME_MS2I(x) ((x) * 1000u)
enum { RTC_SET_VALUE = 7, RTC_UNHANDLED = 0xFF };
${cut(hid, 'enum {\n    FLASH_CHANNEL', 'static inline bool is_flash_cmd')}
static int in_pass;
/* macro: papan ketik, radio, dan USB tiruan */
static uint8_t kmods; static uint8_t kheld[32]; static int host = 1; static bool usb_on = true; static uint32_t radio_until; static bool radio_stuck; static int reports, wakes; static char kept[1 << 18]; static size_t nkept;
#define KEEP(...) (nkept += (size_t)snprintf(kept + nkept, sizeof kept - nkept, __VA_ARGS__))
static void report(const char *what, unsigned k) { assert(host == 1 || (int32_t)(us - radio_until) >= 0); KEEP("y%u:%s%x:%x ", us / 1000, what, k, kmods); reports++; radio_until = us + 11000; }
uint8_t get_mods(void) { return kmods; } void register_mods(uint8_t m) { assert(m && !(kmods & m)); kmods |= m; report("m", 0); } void unregister_mods(uint8_t m) { assert(m && (kmods & m) == m); kmods &= (uint8_t)~m; report("m", 0); }
void register_code(uint8_t k) { assert(!kheld[k >> 3] || !(kheld[k >> 3] & 1 << (k & 7))); kheld[k >> 3] |= (uint8_t)(1 << (k & 7)); report("+", k); } void unregister_code(uint8_t k) { assert(kheld[k >> 3] & 1 << (k & 7)); kheld[k >> 3] &= (uint8_t)~(1 << (k & 7)); report("-", k); }
int connection_get_host(void) { return host; } bool battery_usb_configured(void) { return usb_on; } bool ch582_tx_idle(void) { return !radio_stuck && (int32_t)(us - radio_until) >= 0; }
void display_set_param_status(const char *s) { KEEP("s"); for (; *s; s++) KEEP("%c", *s == ' ' ? '_' : *s); KEEP(" "); } void last_matrix_activity_trigger(void) { wakes++; }
static void pass(void) { us += 1460; if (!blit_done && (int32_t)(us - blit_end) >= 0) blit_done = true; if (blit_lost) { blit_lost = false; anim_lost(); } display_upload_task(); display_home_task(); macro_task(); rgb_options_task(); anim_task(); flash_channel_pass_end(); in_pass = 0; }
int main(void) {
    mem = malloc(1u << 24); memset(mem, 0, 1u << 24); po_init(); mi_init(); po_residual_in_t none = {0};
    char line[200];
    while (fgets(line, sizeof line, stdin)) {
        unsigned v, w, q, m; long n;
        if (line[0] == 'H') {   /* laporan HID: paling banyak 4 sekali putaran */
            uint8_t d[32]; for (int i = 0; i < 32; i++) { sscanf(line + 1 + i * 2, "%2x", &v); d[i] = (uint8_t)v; }
            if (in_pass++ == 4) { pass(); in_pass = 1; }
            flash_command(d, 32); printf("H"); for (int i = 0; i < 32; i++) printf("%02x", d[i]); printf("\\n");
            us += 250;
        } else if (sscanf(line, "R %x %u", &v, &w) == 2) { printf("R"); for (unsigned i = 0; i < w; i++) printf("%02x", mem[v + i]); printf("\\n"); }
        else if (sscanf(line, "X %x", &v) == 1) { mem[v] ^= 1; printf("X\\n"); }
        else if (sscanf(line, "M %ld", &n) == 1) { nshown = 0; for (uint32_t t = us; (long)((us - t) / 1000) < n;) pass(); printf("M"); for (int i = 0; i < nshown; i++) printf(" %x", shown[i]); printf("\\n"); }
        else if (line[0] == 'S') { nshown = 0; int r = anim_show(line[1] == 'm'); printf("S %d %x\\n", r, nshown ? shown[nshown - 1] : 0); }
        else if (line[0] == 'Z') { anim_on = false; po_init(); home_armed = home_owed = splash_cleared = false; anim_slot = 0; anim_pick(home_slot); display_home(); pass(); assert(!anim_on); printf("Z\\n"); }   /* dinyalakan ulang, masih logo */
        else if (line[0] == 'T') { assert(!(ev(PO_EV_STARTUP) & PO_ACT_REFUSED)); nshown = 0; pass(); printf("T %d %x\\n", splash_cleared, nshown ? shown[0] : 0); }
        else if (line[0] == 'F') { nshown = 0; assert(!menu_physical(MI_KNOB, true, true, timer_read32())); assert(!menu_physical(MI_KNOB, false, true, timer_read32())); printf("F %d %d %x\\n", po_owner(), po_session(), nshown ? shown[nshown - 1] : 0); }
        else if (sscanf(line, "C %u", &v) == 1) { assert(!(ev(PO_EV_CLOSE) & PO_ACT_REFUSED)); if (v) display_screen_moved(); else display_home(); nshown = 0; pass(); printf("C %d %x\\n", po_owner(), nshown ? shown[0] : 0); }
        else if (sscanf(line, "G %u", &v) == 1) { anim_pick((uint8_t)v); nshown = 0; assert(anim_show(true) == GIF_SHOWN); display_screen_moved(); printf("G %x\\n", shown[0]); }
        else if (sscanf(line, "V %u", &v) == 1) { reserve = v; if (v && OWNER_IS(PANEL_ANIM)) { anim_stop(); display_home(); } printf("V\\n"); }
        else if (line[0] == 'N') printf("N %d %d %d\\n", home_gif, home_slot, home_writes);
        else if (line[0] == 'O') { assert(!(ev(PO_EV_OPENER) & PO_ACT_REFUSED)); printf("O\\n"); }
        else if (sscanf(line, "K %u %u", &v, &w) == 2) { nshown = 0; bool f = menu_physical((mi_control_t)v, w != 0, false, timer_read32()); printf("K %d %x\\n", f, nshown ? shown[nshown - 1] : 0); }
        else if (sscanf(line, "B %u", &v) == 1) { backlight = (uint8_t)v; printf("B\\n"); }
        else if (line[0] == 'L') { nshown = 0; blit_lost = true; pass(); printf("L %d %d\\n", nshown, anim_on); }
        else if (line[0] == 'P') { printf("P %d %d %d %d %u\\n", po_owner(), po_session(), po_phase(), anim_on, us / 1000); while (po_restore_step()) po_restore_advance(); if (po_phase() == RESTORE_RESIDUAL) (void)po_residual_next(&none, us / 1000 + 100000); }
        else if (line[0] == 'U') printf("U %d %d %d %d\\n", po_owner() == PANEL_UPLOAD, up_pct, up_slot, up_first);
        else if (sscanf(line, "J %x %u %ld", &v, &w, &n) == 3) { bool f = macro_key((uint16_t)v, w != 0); for (uint32_t t = us; (long)((us - t) / 1000) < n;) pass(); bool any = false; for (int i = 0; i < 32; i++) any |= kheld[i] != 0; printf("J%s|%d|%d|%d\\n", kept, f, macro_playing(), any); nkept = 0; kept[0] = 0; }
        else if (sscanf(line, "Q %u %u %u %u", &v, &w, &q, &m) == 4) { host = v; usb_on = w; radio_stuck = q; kmods = (uint8_t)m; printf("Q %d\\n", wakes); }
        else if (line[0] == 'E') printf("E %d %d %d\\n", erases4, erases32, pages);
        fflush(stdout);
    }
}
`);
execFileSync('cc', ['-std=gnu11', '-g', '-O1', '-Wall', '-Wno-unused-variable', '-Wno-unused-function', '-fsanitize=address,undefined', '-fno-sanitize-recover=all', `-I${tmp}/makro`, `-I${tmp}`, `-I${tmp}/opsi`, `-I${kb}`, `-I${kb}/menu`, `${tmp}/gif.c`, `${tmp}/makro/macro.c`, `${tmp}/makro/lut.c`, `${tmp}/opsi/rgb_options.c`, `${tmp}/opsi/lain.c`, `${kb}/menu/panel_owner.c`, `${kb}/menu/menu_input.c`, '-o', `${tmp}/gif`], { stdio: 'inherit' });
const child = spawn(`${tmp}/gif`, { stdio: ['pipe', 'pipe', 'inherit'] });
const waiting = []; createInterface({ input: child.stdout }).on('line', (l) => waiting.shift()?.(l.slice(1).trim()));
child.on('exit', (code) => { if (code) { console.error('simulasi berhenti', code); process.exit(1); } });
const ask = (l) => new Promise((r) => { waiting.push(r); child.stdin.write(l + '\n'); });
const nums = async (l) => (await ask(l)).split(' ');

// Laporan ke-n hilang di jalan kalau diminta.
let lose = 0, sent = 0; const ears = new Set(), hex = (b) => Buffer.from(b).toString('hex'), bytes = (s) => new Uint8Array(Buffer.from(s, 'hex'));
const link = {
  async exchange(r) { return bytes(await ask('H' + hex(r))); },
  async send(r) { if (lose && ++sent % lose === 0) return; void ask('H' + hex(r)).then((l) => { for (const e of ears) e(bytes(l)); }); },
  listen(e) { ears.add(e); return () => ears.delete(e); },
};
// Jackrabbit.open menanyakan versi; di sini hanya perintah memori yang ada.
const board = new Jackrabbit(link);
assert.deepEqual(await board.effects(), [1, 2, 3, 22]);                    // daftar efek dari tiruan di atas
const gif = (n, seed, ms = 100) => { let x = seed; return { pictures: Array.from({ length: n }, () => Uint8Array.from({ length: 32768 }, () => (x = (x * 1103515245 + 12345) & 0x7fffffff) >> 16)), delays: Array(n).fill(ms) }; };
const same = async (slot, g) => { for (const [i, p] of g.pictures.entries()) assert.equal(await ask(`R ${pictureAt(slot, i).toString(16)} 32768`), hex(p)); };
const at = (slot, frame) => pictureAt(slot, frame).toString(16);
const clean = async () => { await ask('P'); await ask('P'); };

await ask('Z'); await ask('T'); await clean(); assert.deepEqual(await board.gifs(), [null, null, null]);
await ask('O'); assert.deepEqual(await nums('Sm'), ['1', '0']);            // menu terbuka, belum ada GIF: menu tetap
assert.equal((await nums('P'))[0], '2'); await ask('O'); await clean();
const a = gif(4, 1, 40), b = gif(1, 2), c = gif(2, 3, 2550);
const t0 = Number((await nums('P'))[4]); const ida = await board.saveGif(0, a); const spent = (Number((await nums('P'))[4]) - t0) / 4000;
await same(0, a); lose = 97; const idb = await board.saveGif(1, b); lose = 0; await same(1, b);
assert.deepEqual(await board.gifs(), [{ frames: 4, id: ida }, { frames: 1, id: idb }, null]);
// Dari menu: sesi menu tutup, layar dipegang pemutar, gambarnya berurutan dengan jedanya sendiri.
await ask('M 4000'); await ask('O'); assert.deepEqual(await nums('Sm'), ['0', at(0, 0)]);
assert.deepEqual((await nums('P')).slice(0, 4), ['3', '0', '1', '1']);
const film = await nums('M 1000'); assert.ok(film.length >= 22 && film.length <= 25, String(film.length)); film.forEach((x, i) => assert.equal(x, at(0, (i + 1) % 4)));
// Layar gelap menahan gambarnya di tempat, lalu lanjut; kiriman yang gagal diulang, lalu menyerah.
await ask('B 0'); assert.ok((await ask('M 3000')).split(' ').filter(Boolean).length <= 1); assert.equal((await nums('P'))[3], '1'); await ask('B 50'); assert.ok((await nums('M 1000')).length >= 20);
for (const on of [1, 1, 1, 0]) { const l = await nums('L'); assert.equal(l[1], String(on)); } await clean(); assert.equal((await nums('P'))[0], '0');
// Tiga layar: jam, GIF, konfigurasi, jam lagi. Selama GIF tampil kenop tetap volume dan mute.
const where = async () => (await nums('P'))[0], home = async () => (await nums('N')).slice(0, 2).join();
await ask('M 6000'); assert.equal(await home(), '0,0'); assert.deepEqual(await nums('F'), ['3', '0', at(0, 0)]);
for (const k of ['K 1 1', 'K 1 0', 'K 2 1', 'K 2 0', 'K 0 1', 'K 0 0']) assert.equal((await nums(k))[0], '1'); assert.equal(await where(), '3');
await ask('M 2000'); assert.deepEqual((await nums('F')).slice(0, 2), ['2', '2']); await ask('M 9000'); assert.equal(await home(), '0,0');   // GIF cuma dilewati: layar utama tetap jam
assert.equal((await nums('C 0'))[0], '0'); await clean(); await ask('M 9000'); assert.equal(await where(), '0');
// GIF didiamkan 5 detik: jadi layar utama. Konfigurasi yang didiamkan kembali ke GIF; yang ditutup sendiri kembali ke jam.
await ask('F'); await ask('M 4900'); assert.equal(await home(), '0,0'); await ask('M 200'); assert.equal(await home(), '1,0');
await ask('F'); await ask('M 60000'); assert.deepEqual(await nums('C 0'), ['3', at(0, 0)]); assert.equal(await home(), '1,0');
await ask('F'); assert.equal((await nums('C 1'))[0], '0'); await clean(); await ask('M 3000'); assert.equal(await where(), '0'); assert.equal(await home(), '1,0');
await ask('M 2100'); assert.equal(await home(), '0,0');
// Pilih dari daftar, lalu matikan dan nyalakan: logo dulu, sesudahnya langsung GIF itu tanpa jam.
await ask('O'); assert.deepEqual(await nums('G 1'), [at(1, 0)]); await ask('M 5100'); assert.equal(await home(), '1,1');
await ask('Z'); await ask('M 1500'); assert.equal(await where(), '0'); assert.deepEqual(await nums('T'), ['1', at(1, 0)]); assert.equal(await where(), '3');
// Baterai cadangan terakhir: GIF minggir, dan kembali sesudahnya.
await ask('V 1'); await clean(); await ask('M 9000'); assert.equal(await where(), '0'); assert.deepEqual((await nums('F')).slice(0, 2), ['2', '2']); await ask('C 0'); await clean(); await ask('V 0'); await ask('M 5'); assert.equal(await where(), '3'); assert.equal(await home(), '1,1');
// Web app membaca isi memori selagi GIF tampil.
assert.equal((await board.gifs())[0].frames, 4); assert.equal(await where(), '3');
// Menyimpan menutup GIF yang tampil, dan GIF tidak bisa dibuka selama itu.
let refused = 0; await board.saveGif(2, c, (d) => { if (d > 1 && !refused) { refused = 1; void clean(); void ask('P'); void nums('Sk').then((r) => { refused = Number(r[0]) + 10; }); } });
assert.equal(refused, 12); await same(2, c); await same(0, a); await ask('M 5000'); assert.equal(await where(), '3');   // sesudah upload, kembali ke GIF
await ask('F'); await ask('C 1'); await clean();
// Layar upload: tetap sebentar setelah selesai, langsung hilang kalau dihentikan, dan hilang sendiri kalau web app diam. Dari menu, sesinya tutup.
await ask('M 5000'); await clean();
await ask('O'); let during; await board.saveGif(1, b, () => { during ??= Promise.all([nums('U'), nums('P'), nums('Sk'), nums('K 1 1'), nums('K 1 0')]); });
const [u, p, s, turn] = await during; assert.deepEqual([u[0], u[2], u[3], p[0], p[1], s[0], turn[0]], ['1', '1', '0', '4', '0', '2', '1']);
assert.deepEqual((await nums('U')).slice(0, 3), ['1', '100', '1']); await ask('M 1300'); assert.equal((await nums('U'))[0], '1');
await ask('M 400'); assert.deepEqual((await nums('P')).slice(0, 3), ['0', '0', '2']); await clean();
const halt = new AbortController(); await assert.rejects(board.saveGif(1, a, (d) => { if (d >= 1) halt.abort(); }, halt.signal)); await ask('M 5');
assert.equal((await nums('U'))[0], '0'); await clean(); assert.equal((await board.gifs())[1], null); await board.saveGif(1, b);
await ask('M 3000'); await clean(); await link.exchange(Uint8Array.from([7, 0x11, 0x0d, 40, 2, ...Array(27).fill(0)])); await ask('M 5500'); assert.deepEqual((await nums('U')).slice(0, 3), ['1', '40', '2']);
await ask('M 1000'); assert.equal((await nums('U'))[0], '0'); await clean();
for (const bad of [[101, 0], [5, 3]]) assert.equal((await link.exchange(Uint8Array.from([7, 0x11, 0x0d, ...bad, ...Array(27).fill(0)])))[3], 3);
// Isi rusak dianggap kosong.
// GIF pilihan dihapus: yang tersisa menggantikannya. Tanpa GIF sama sekali, Fn dan kenop langsung ke konfigurasi.
await ask('F'); await ask('M 6000'); assert.equal(await home(), '1,1'); await board.saveGif(0, null); await board.saveGif(1, null); assert.equal(at(2, 0), (await nums('M 5000'))[0]); assert.equal(await where(), '3'); await ask('F'); await ask('C 1'); await clean();
await ask(`X ${(headerAt(2) + 20).toString(16)}`); assert.deepEqual(await board.gifs(), [null, null, null]); assert.equal((await nums('Sk'))[0], '1'); assert.deepEqual((await nums('F')).slice(0, 2), ['2', '2']); await ask('C 0'); await clean(); await ask('M 9000'); assert.equal(await where(), '0');
assert.equal((await board.saveGif(2, gif(1, 9))) > 0, true); assert.equal(pictureAt(2, GIF_FRAMES - 1) + 32768, 0xce0000);
// Macro. Yang diketik dibaca balik dari laporan seperti komputer membacanya.
await ask('M 4000'); const US = [...'abcdefghijklmnopqrstuvwxyz1234567890'], UP = [...'ABCDEFGHIJKLMNOPQRSTUVWXYZ!@#$%^&*()'], SY = [..."-=[]\\ ;'`,./"], SU = [...'_+{}| :"~<>?'];
const char = (k, m) => k === 0x28 ? '\n' : k === 0x2b ? '\t' : k === 0x2c ? ' ' : k < 0x28 ? (m & 0x22 ? UP : US)[k - 4] : (m & 0x22 ? SU : SY)[k - 0x2d];
const press = async (slot, down, ms) => { const [log, passed, playing, held] = (await ask(`J ${(0x7700 + slot).toString(16)} ${down} ${ms}`)).split('|'); assert.equal(passed, '0');
  const list = log.split(' ').filter(Boolean), sent = list.filter((x) => x[0] === 'y').map((x) => { const [t, what, m] = x.slice(1).split(':'); return { t: Number(t), what: what[0], key: parseInt(what.slice(1), 16), mods: parseInt(m, 16) }; });
  return { sent, said: list.filter((x) => x[0] === 's').map((x) => x.slice(1)).join(), typed: sent.filter((x) => x.what === '+').map((x) => char(x.key, x.mods) ?? `<${x.key.toString(16)}>`).join(''), playing: Number(playing), held: held !== '0' || (sent.at(-1)?.mods ?? 0) !== 0 }; };
const tap = async (slot, ms) => { await press(slot, 1, 0); return press(slot, 0, ms); };
const M = (slot, actions, more = {}) => ({ slot, name: `Macro ${slot}`, actions, play: 'once', times: 2, pace: 15, pause: 0, ...more });
assert.deepEqual(await board.macros(), []); assert.equal((await tap(0, 50)).said, 'No_macro');       // "No macro"
const every = Array.from({ length: 95 }, (_, i) => String.fromCharCode(32 + i)).join(''), long = every.repeat(12) + '\n\tHalo, Dunia!';
let set = [M(0, [{ do: 'text', text: long }], { pace: 5 }), M(1, [{ do: 'tap', mods: 9, key: 6 }, { do: 'wait', ms: 500 }, { do: 'tap', mods: 0, key: 0xae }, { do: 'tap', mods: 0, key: 0xe3 }]),
  M(2, [{ do: 'text', text: 'ab' }], { play: 'times', times: 3, pause: 200 }), M(3, [{ do: 'text', text: 'x' }], { play: 'toggle', pause: 100 }), M(4, [{ do: 'down', key: 0x1a }, { do: 'wait', ms: 60000 }, { do: 'up', key: 0x1a }], { play: 'hold' }),
  M(5, [{ do: 'down', key: 0xe1 }, { do: 'down', key: 4 }, { do: 'tap', mods: 2, key: 5 }, { do: 'text', text: 'C' }]), M(7, [], { name: 'Ünïcode — nama panjang sekali ya' }), M(15, [{ do: 'text', text: 'z' }])];
await board.saveMacros(set); const back = await board.macros(); set = set.map((m) => ({ ...m, name: [...m.name].slice(0, 24).join('') })); assert.deepEqual(back, set);
let g = await tap(0, 40000); assert.equal(g.typed, long); assert.equal(g.playing, 255); assert.equal(g.held, false);
g.sent.slice(1).forEach((x, i) => assert.ok(x.t - g.sent[i].t >= 5, 'jeda'));
g = await tap(1, 1000); assert.deepEqual(g.sent.map((x) => `${x.what}${x.key.toString(16)}:${x.mods}`), ['m0:9', '+6:9', '-6:9', 'm0:0', '+ae:0', '-ae:0', 'm0:8', 'm0:0']); assert.ok(g.sent[4].t - g.sent[3].t >= 500);
g = await tap(2, 3000); assert.equal(g.typed, 'ababab'); assert.ok(g.sent[4].t - g.sent[3].t >= 200);
// Menyala sampai ditekan lagi; Esc juga menghentikan dan tetap sampai ke komputer; macro lain menggantikan.
g = await tap(3, 2000); assert.ok(g.typed.length > 10); assert.equal(g.playing, 3); assert.equal(g.said, 'Macro_on'); g = await tap(3, 300); assert.equal(g.playing, 255); assert.ok(g.typed.length <= 1); assert.equal(g.held, false);
await tap(3, 500); const esc = (await ask('J 29 1 100')).split('|'); assert.deepEqual(esc.slice(1), ['1', '255', '0']); await tap(3, 500); g = await tap(15, 500); assert.ok(g.typed.endsWith('z')); assert.equal(g.playing, 255);
// Selama ditahan: tombol W ikut lepas begitu tombol macro dilepas, walau jedanya masih panjang.
g = await press(4, 1, 3000); assert.equal(g.typed, 'w'); assert.equal(g.playing, 4); assert.equal(g.held, true); g = await press(4, 0, 50); assert.equal(g.held, false); assert.equal(g.playing, 255);
// Tombol yang lupa dilepas dilepas di akhir; Shift yang ditahan macro sendiri tidak lepas di tengah.
g = await tap(5, 1000); assert.equal(g.typed, 'ABC'); assert.equal(g.held, false); assert.ok(g.sent.filter((x) => x.what === '+').every((x) => x.mods === 2));
assert.equal((await tap(7, 50)).said, 'No_macro'); assert.equal((await tap(9, 50)).said, 'No_macro');
// Shift yang ditahan jari tetap milik jari.
await ask('Q 1 1 0 2'); g = await tap(5, 1000); assert.ok(g.sent.every((x) => x.mods === 2)); await ask('Q 1 1 0 0');
// Radio: satu laporan sekali jalan (dicek di report()), dan menyerah kalau tidak ada yang sampai. Komputer tidur: berhenti.
await ask('Q 2 1 0 0'); g = await tap(2, 3000); assert.equal(g.typed, 'ababab'); await tap(3, 300); await ask('Q 2 1 1 0'); g = await tap(15, 7000); assert.equal(g.playing, 255); await ask('Q 1 1 0 0');
await tap(3, 300); await ask('Q 1 0 0 0'); g = await press(9, 0, 50); assert.equal(g.playing, 255); assert.equal(g.held, false); await ask('Q 1 1 0 0');
await tap(3, 300); await ask('V 1'); g = await press(9, 0, 500); assert.equal(g.playing, 255); await ask('V 0');   // cadangan terakhir baterai
// Menyimpan menghentikan yang jalan. Simpanan yang terputus atau rusak: macro lama tetap jalan. Dua tempat bergantian.
await tap(3, 300); let two = [M(0, [{ do: 'text', text: 'dua' }])]; lose = 9; await board.saveMacros(two); lose = 0; g = await press(9, 0, 100); assert.equal(g.playing, 255); assert.equal(g.held, false); assert.equal((await tap(0, 500)).typed, 'dua'); assert.equal((await tap(2, 100)).said, 'No_macro');
const cutAt = async (n) => { let left = n; const real = link.exchange; link.exchange = async (r) => { if (r[1] === 0x11 && r[2] === 3 && !left--) throw new Error('kabel'); return real(r); }; await assert.rejects(board.saveMacros(set)); link.exchange = real; };
await cutAt(0); await link.exchange(Uint8Array.from([7, 0x11, 8, 0, ...Array(28).fill(0)])); assert.deepEqual(await board.macros(), two); assert.equal((await tap(0, 500)).typed, 'dua');
await board.saveMacros(set); assert.deepEqual(await board.macros(), set); await ask(`X ${(bankAt(0) + 230).toString(16)}`); await link.exchange(Uint8Array.from([7, 0x11, 8, 0, ...Array(28).fill(0)]));
assert.deepEqual(await board.macros(), two);   // yang baru rusak: yang lama dipakai
await board.saveMacros([]); assert.deepEqual(await board.macros(), []); assert.equal((await tap(0, 50)).said, 'No_macro');
// Langsung ditekan sesudah menyala: menunggu isinya dicek, lalu jalan. GIF yang main tidak mengganggu.
await board.saveMacros(set); await link.exchange(Uint8Array.from([7, 0x11, 8, 0, ...Array(28).fill(0)])); assert.equal((await tap(2, 3000)).typed, 'ababab');
await board.saveGif(0, a); await ask('M 5000'); await clean(); if ((await where()) !== '3') await ask('F'); assert.equal(await where(), '3'); assert.equal((await tap(2, 3000)).typed, 'ababab'); assert.deepEqual(await board.macros(), set); assert.equal(await where(), '3');
// Rekaman dari web app menghasilkan ketikan yang sama.
const typedKeys = [[0xe1, 1], [0x0b, 1], [0x0b, 0], [0xe1, 0], [0x08, 1], [0x0f, 1], [0x08, 0], [0x0f, 0], [0xe3, 1], [0x06, 1], [0x06, 0], [0xe3, 0], [0xe2, 1], [0xe2, 0]].map(([key, d], i) => ({ key, down: !!d, at: i * 60 }));
assert.deepEqual(fromRecording(typedKeys, false, 15), [{ do: 'text', text: 'Hel' }, { do: 'tap', mods: 8, key: 6 }, { do: 'tap', mods: 0, key: 0xe2 }]);
await board.saveMacros([M(0, fromRecording(typedKeys, true, 15))]);   // GIF sedang jadi layar utama: menunggu, lalu main lagi
await ask('M 5000'); assert.equal(await where(), '3'); g = await tap(0, 2000); assert.equal(g.sent.length, typedKeys.length); g.sent.slice(1).forEach((x, i) => assert.ok(Math.abs(x.t - g.sent[i].t - 60) <= 4, `${x.t - g.sent[i].t}`));
// Isi acak dengan tanda cek yang benar: tidak membaca di luar tempatnya, selalu bisa dihentikan, tidak ada tombol tertinggal.
const flash = async (...c) => { for (;;) { const x = await link.exchange(Uint8Array.from([7, 0x11, ...c, ...Array(30 - c.length).fill(0)])); if (x[3] === 0) return x; assert.equal(x[3], 1); } }, u24 = (n) => [n >> 16 & 255, n >> 8 & 255, n & 255];
let seedR = 7; const rnd = (n) => (seedR = (Math.imul(seedR, 1103515245) + 12345) >>> 0, (seedR >>> 8) % n);
for (let round = 0; round < 24; round++) { const size = 204 + 1 + rnd(200), x = new Uint8Array(Math.ceil((size + 4) / 28) * 28), v = new DataView(x.buffer); for (let i = 12; i < size; i++) x[i] = i < 204 || rnd(3) ? rnd(256) : 1 + rnd(5);
  x.set([0x41, 0x4b, 0x4d, 0x31]); v.setUint32(4, 1000 + round, true); v.setUint16(8, size, true); x[10] = 16; x[11] = 0; for (let i = 0; i < 16; i++) if (rnd(4)) { const o = 204 + rnd(size - 204); v.setUint16(12 + i * 12, o, true); v.setUint16(14 + i * 12, rnd(size - o + 1), true); v.setUint16(16 + i * 12, 204, true); x[18 + i * 12] = 0; x[19 + i * 12] = rnd(4); }
  v.setUint32(size, crc32(x.subarray(0, size)), true); const to = bankAt(round & 1); await flash(8, 1); await flash(2, ...u24(to)); await flash(3, ...u24(to)); for (let o = 0; o < x.length; o += 26) await flash(4, Math.min(26, x.length - o), ...x.subarray(o, o + 26)); await flash(5); await flash(8, 0);
  for (let i = 0; i < 16; i++) await press(i, 1, 40 + rnd(200)), await press(i, 0, rnd(60)); await ask('J 29 1 900'); g = await press(9, 0, 20);   /* ketukan yang sudah mulai diselesaikan dulu, paling lama 3 x 255 ms */ assert.equal(g.playing, 255); assert.equal(g.held, false); await ask('Q 1 1 0 0'); }
// Pilihan per efek: bawaan dulu, tersimpan utuh, yang rusak kembali ke bawaan, dan macro serta GIF di sebelahnya tidak tersentuh.
await board.saveMacros(set);
{ const lock = () => link.exchange(Uint8Array.from([7, 0x11, 8, 0, ...Array(28).fill(0)])), beside = await board.macros(), own = structuredClone(DEFAULT_OPTIONS);
  assert.deepEqual(await board.lightOptions(), DEFAULT_OPTIONS);
  Object.assign(own.of[5], { colors: 'gradient', reverse: true, stops: [[1, 200], [80, 255], [160, 90], [255, 0], [40, 255]] }); own.of[12].level = 255; own.second = [0, 40, 80]; own.tab = 4; own.own = [7]; own.pairs[4] = [[9, 8], [7, 6]];
  await board.saveLightOptions(own); assert.deepEqual(await board.lightOptions(), own); assert.deepEqual(await board.macros(), beside); await same(0, a);
  await ask(`X ${(OPTIONS_AT + 60).toString(16)}`); await lock(); assert.deepEqual(await board.lightOptions(), DEFAULT_OPTIONS);
  await board.saveLightOptions(own); assert.deepEqual(await board.lightOptions(), own);
  // Tanda ceknya benar tapi isinya bukan pilihan: juga bawaan.
  for (const [at, value] of [[11, 9], [12, 6], [13, 3], [15, 1], [15, 6], [172, 4], [173, 5]]) { const x = buildOptions(own); x[8 + at] = value; new DataView(x.buffer).setUint32(8 + BODY, crc32(x.subarray(0, 8 + BODY)), true);
    await flash(8, 1); await flash(2, ...u24(OPTIONS_AT)); await flash(3, ...u24(OPTIONS_AT)); for (let o = 0; o < x.length; o += 26) await flash(4, Math.min(26, x.length - o), ...x.subarray(o, o + 26)); await flash(5); await flash(8, 0); assert.deepEqual(await board.lightOptions(), DEFAULT_OPTIONS); }
}
await same(0, a);
const [e4, e32, pages] = await nums('E');
console.log('pilihan efek: tersimpan utuh, yang rusak kembali ke bawaan');
console.log('macro: tersimpan utuh dan bergantian tempat; ketikan, jeda, ulangan, tahan, berhenti, radio, simpanan terputus, dan isi acak benar');
console.log(`gif: tersimpan utuh, pemutar dan kenop benar. ${e4} hapus 4K, ${e32} hapus 32K, ${pages} halaman, sekitar ${spent.toFixed(2)} detik tiruan per gambar`);
child.stdin.end();
