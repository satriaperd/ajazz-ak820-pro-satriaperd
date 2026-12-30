// Pengirim GIF yang asli (src/protocol) lawan kode firmware yang asli (perintah memori, pemutar, pemilik layar, kenop),
// dengan chip memori tiruan di tingkat SPI. Tidak menyentuh keyboard.
//   node tes_gif.mjs <folder keyboard> <folder sementara>
import assert from 'node:assert/strict'; import { execFileSync, spawn } from 'node:child_process'; import { readFileSync, writeFileSync } from 'node:fs'; import { createInterface } from 'node:readline';
import { Jackrabbit } from '../../src/protocol/jackrabbit.ts';
import { GIF_FRAMES, pictureAt, headerAt } from '../../src/protocol/screen-memory.ts';
const [kb, tmp] = process.argv.slice(2);
const file = (f) => readFileSync(`${kb}/${f}`, 'utf8');
const cut = (s, a, b) => { const i = s.indexOf(a); assert.ok(i >= 0, a); const j = s.indexOf(b, i); assert.ok(j > i, b); return s.slice(i, j); };
const lcd = file('graphics/lcd_bus.c'), hid = file('hid_protocol.c'), ops = file('menu/menu_ops.c');
writeFileSync(`${tmp}/gif.c`, `#include <assert.h>
#include <stdbool.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include "menu/panel_owner.h"
#include "menu/menu_input.h"
enum { GIF_SLOTS = 3, GIF_FRAMES = 81 };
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
static uint16_t acts; static uint16_t ev(po_event_t e) { return acts = po_event(e, false, timer_read32()); }
bool display_anim_begin(void) { return !(ev(PO_EV_ANIM_START) & PO_ACT_REFUSED); } bool display_gif_begin(void) { return !(ev(PO_EV_GIF) & PO_ACT_REFUSED); } void display_anim_end(void) { assert(!(ev(PO_EV_ANIM_STOP) & PO_ACT_REFUSED)); }
#define FLASH_ASSET_BASE    0x0CE0000u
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
static bool menu_enabled(void) { return true; } static bool env_gif_many(void) { return anim_many(); } static void env_gif_turn(int8_t d) { anim_turn(d); } static void env_gif_stop(void) { anim_stop(); }
enum { MK_NONE, MK_FIXTURE, MK_MENU }; static bool armed; static uint8_t kind_for_new_session(uint8_t k) { return k; } static void kind_refused(uint8_t k) { (void)k; } static uint16_t env_po_event(po_event_t e) { return ev(e); }
${cut(ops, 'bool menu_physical(', 'static void screen_open(')}
/* perintah */
typedef uint32_t systime_t; static systime_t chVTGetSystemTimeX(void) { return us; }
#define chTimeDiffX(a, b) ((b) - (a))
#define TIME_MS2I(x) ((x) * 1000u)
enum { RTC_SET_VALUE = 7, RTC_UNHANDLED = 0xFF };
${cut(hid, 'enum {\n    FLASH_CHANNEL', 'static inline bool is_flash_cmd')}
static int in_pass;
static void pass(void) { us += 1460; if (!blit_done && (int32_t)(us - blit_end) >= 0) blit_done = true; if (blit_lost) { blit_lost = false; anim_lost(); } anim_task(); flash_channel_pass_end(); in_pass = 0; }
int main(void) {
    mem = malloc(1u << 24); memset(mem, 0, 1u << 24); po_init(); mi_init();
    (void)ev(PO_EV_STARTUP); while (po_restore_step()) po_restore_advance(); po_residual_in_t none = {0}; assert(po_residual_next(&none, 0) == PO_RES_DONE);
    char line[200];
    while (fgets(line, sizeof line, stdin)) {
        unsigned v, w; long n;
        if (line[0] == 'H') {   /* laporan HID: paling banyak 4 sekali putaran */
            uint8_t d[32]; for (int i = 0; i < 32; i++) { sscanf(line + 1 + i * 2, "%2x", &v); d[i] = (uint8_t)v; }
            if (in_pass++ == 4) { pass(); in_pass = 1; }
            flash_command(d, 32); printf("H"); for (int i = 0; i < 32; i++) printf("%02x", d[i]); printf("\\n");
            us += 250;
        } else if (sscanf(line, "R %x %u", &v, &w) == 2) { printf("R"); for (unsigned i = 0; i < w; i++) printf("%02x", mem[v + i]); printf("\\n"); }
        else if (sscanf(line, "X %x", &v) == 1) { mem[v] ^= 1; printf("X\\n"); }
        else if (sscanf(line, "M %ld", &n) == 1) { nshown = 0; for (uint32_t t = us; (long)((us - t) / 1000) < n;) pass(); printf("M"); for (int i = 0; i < nshown; i++) printf(" %x", shown[i]); printf("\\n"); }
        else if (line[0] == 'S') { nshown = 0; int r = anim_show(line[1] == 'm'); printf("S %d %x\\n", r, nshown ? shown[nshown - 1] : 0); }
        else if (line[0] == 'O') { assert(!(ev(PO_EV_OPENER) & PO_ACT_REFUSED)); printf("O\\n"); }
        else if (sscanf(line, "K %u %u", &v, &w) == 2) { nshown = 0; bool f = menu_physical((mi_control_t)v, w != 0, false, timer_read32()); printf("K %d %x\\n", f, nshown ? shown[nshown - 1] : 0); }
        else if (sscanf(line, "B %u", &v) == 1) { backlight = (uint8_t)v; printf("B\\n"); }
        else if (line[0] == 'L') { nshown = 0; blit_lost = true; pass(); printf("L %d %d\\n", nshown, anim_on); }
        else if (line[0] == 'P') { printf("P %d %d %d %d %u\\n", po_owner(), po_session(), po_phase(), anim_on, us / 1000); while (po_restore_step()) po_restore_advance(); if (po_phase() == RESTORE_RESIDUAL) (void)po_residual_next(&none, us / 1000 + 100000); }
        else if (line[0] == 'E') printf("E %d %d %d\\n", erases4, erases32, pages);
        fflush(stdout);
    }
}
`);
execFileSync('cc', ['-std=gnu11', '-g', '-O1', '-Wall', '-Wno-unused-variable', '-Wno-unused-function', '-fsanitize=address,undefined', '-fno-sanitize-recover=all', `-I${kb}`, `-I${kb}/menu`, `${tmp}/gif.c`, `${kb}/menu/panel_owner.c`, `${kb}/menu/menu_input.c`, '-o', `${tmp}/gif`], { stdio: 'inherit' });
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
const gif = (n, seed, ms = 100) => { let x = seed; return { pictures: Array.from({ length: n }, () => Uint8Array.from({ length: 32768 }, () => (x = (x * 1103515245 + 12345) & 0x7fffffff) >> 16)), delays: Array(n).fill(ms) }; };
const same = async (slot, g) => { for (const [i, p] of g.pictures.entries()) assert.equal(await ask(`R ${pictureAt(slot, i).toString(16)} 32768`), hex(p)); };
const at = (slot, frame) => pictureAt(slot, frame).toString(16);
const clean = async () => { await ask('P'); await ask('P'); };

assert.deepEqual(await board.gifs(), [null, null, null]);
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
// Kenop: putar ganti GIF dan volume tidak ikut, klik menutup, lepasannya tidak menjadi Mute.
assert.deepEqual(await nums('K 1 1'), ['0', at(1, 0)]); assert.equal((await nums('K 1 0'))[0], '0'); assert.equal(await ask('M 5000'), '');
assert.deepEqual(await nums('K 1 1'), ['0', at(0, 0)]); await ask('K 1 0'); await ask('K 2 1'); await ask('K 2 0');
assert.equal((await nums('K 0 1'))[0], '0'); assert.deepEqual((await nums('P')).slice(0, 4), ['0', '0', '2', '0']); assert.equal((await nums('K 0 0'))[0], '0');
await clean(); assert.equal((await nums('K 0 1'))[0], '1'); assert.equal((await nums('K 0 0'))[0], '1');   // sesudahnya kenop biasa lagi
// Tersisa GIF yang terakhir dilihat; layar gelap menutupnya; kiriman yang gagal diulang, lalu menyerah.
assert.deepEqual(await nums('Sk'), ['0', at(1, 0)]); for (const on of [1, 1, 1, 0]) assert.deepEqual(await nums('L'), [on ? '1' : '0', String(on)]); await clean();
await ask('Sk'); await ask('B 0'); await ask('M 5'); assert.equal((await nums('P'))[3], '0'); await ask('B 50'); await clean();
// Menyimpan menutup GIF yang tampil, dan GIF tidak bisa dibuka selama itu.
await ask('Sk'); let refused = 0; await board.saveGif(2, c, (d) => { if (d > 1 && !refused) { refused = 1; void clean(); void ask('P'); void nums('Sk').then((r) => { refused = Number(r[0]) + 10; }); } });
assert.equal(refused, 12); await same(2, c); await same(0, a);
// Satu GIF saja: putaran kenop tetap volume. Isi rusak dianggap kosong.
await board.saveGif(0, null); await board.saveGif(1, null); await ask('M 4000'); assert.deepEqual(await nums('Sk'), ['0', at(2, 0)]);
assert.equal((await nums('K 1 1'))[0], '1'); await ask('K 1 0'); await ask('K 0 1'); await ask('K 0 0'); await clean();
await ask(`X ${(headerAt(2) + 20).toString(16)}`); assert.deepEqual(await board.gifs(), [null, null, null]); assert.equal((await nums('Sk'))[0], '1');
assert.equal((await board.saveGif(2, gif(1, 9))) > 0, true); assert.equal(pictureAt(2, GIF_FRAMES - 1) + 32768, 0xce0000);
const [e4, e32, pages] = await nums('E');
console.log(`gif: tersimpan utuh, pemutar dan kenop benar. ${e4} hapus 4K, ${e32} hapus 32K, ${pages} halaman, sekitar ${spent.toFixed(2)} detik tiruan per gambar`);
child.stdin.end();
