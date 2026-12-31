// Runs the firmware's real graphics/theme.c on this computer, with a screen made of memory. Started by test.sh.
//
// theme.c only repaints what changed. The rule tested here: after any series of changes, the screen must look exactly
// as if it had been painted from scratch. It also saves the sample pictures in result-home.png.
#include <assert.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include "graphics/theme.h"
#include "graphics/lcd_bus.h"
#include "graphics/res/theme_title_font.h"
static uint32_t now_ms; uint32_t timer_read32(void) { return now_ms; }
static uint8_t blob[1 << 20]; static size_t blob_n;
static uint16_t fb[128][128];
static flash_asset_t tab[32]; static bool busy_now; static int tab_n, busy_rate, ops, inked_out;
static uint32_t rng = 1; static uint32_t rnd(uint32_t n) { rng ^= rng << 13; rng ^= rng >> 17; rng ^= rng << 5; return rng % n; }
const flash_asset_t *flash_asset(uint16_t id) { for (int i = 0; i < tab_n; i++) if (tab[i].id == id) return &tab[i]; return NULL; }
bool lcd_blit_busy(void) { return busy_now = busy_rate && rnd(100) < (uint32_t)busy_rate; }
bool lcd_clear_rect_ok(uint16_t x, uint16_t y, uint16_t w, uint16_t h) {
    assert(x + w <= 128 && y + h <= 128); ops++;
    for (int r = y; r < y + h; r++) memset(&fb[r][x], 0, w * 2);
    return true;
}
bool lcd_draw_flash_glyph_try(uint16_t f, char c, uint16_t x, uint16_t y) {
    if (lcd_blit_busy()) return false;
    const flash_asset_t *a = flash_asset(f); uint8_t ch = (uint8_t)c;
    assert(a && ch >= a->first && ch < a->first + a->count); assert(x + a->cell_w <= 128 && y + a->cell_h <= 128); ops++;
    const uint8_t *p = blob + a->off + (size_t)(ch - a->first) * a->cell_w * a->cell_h * 2;
    assert(p + a->cell_w * a->cell_h * 2 <= blob + blob_n);
    for (int r = 0; r < a->cell_h; r++) for (int k = 0; k < a->cell_w; k++, p += 2) {
        fb[y + r][x + k] = (uint16_t)(p[0] | p[1] << 8);
        if (fb[y + r][x + k] && (x + k < 5 || x + k > 122 || y + r < 5 || y + r > 122)) inked_out++;
    }
    return true;
}
bool lcd_blit_rows(uint16_t x, uint16_t y, uint16_t w, uint16_t h, lcd_row_fn fn, const void *ctx) {
    assert(!busy_now); assert(x + w <= 128 && y + h <= 128); ops++;
    for (int r = 0; r < h; r++) { uint16_t px[130]; px[w] = 0x1234; fn(ctx, (uint16_t)r, px, w); assert(px[w] == 0x1234);
        for (int k = 0; k < w; k++) fb[y + r][x + k] = (uint16_t)(px[k] >> 8 | px[k] << 8); }
    return true;
}
static void drain(void) { for (int i = 0; theme_pending(); i++) { assert(i < 100000); theme_step(); } }
static void fresh(const theme_in_t *in) { memset(fb, 0, sizeof fb); theme_forget(); theme_compose(in); theme_blank(); drain(); }
static void save(const char *dir, const char *name) {
    char p[1024]; snprintf(p, sizeof p, "%s/%s.ppm", dir, name); FILE *f = fopen(p, "wb"); assert(f); fprintf(f, "P6 128 128 255\n");
    for (int y = 0; y < 128; y++) for (int x = 0; x < 128; x++) { uint16_t v = fb[y][x]; fputc((v >> 11) * 255 / 31, f); fputc((v >> 5 & 63) * 255 / 63, f); fputc((v & 31) * 255 / 31, f); }
    fclose(f);
}
static theme_in_t any(void) {
    static const char *const msg[] = {NULL, "Connecting", "Link failed", "Hold Fn+Q 2s", "Pairing 2.4G", "Pair: ===   ", "AK820 5.1-1", "Clock 24h:ss", "Bright 25%", "X", ""};
    static const char *const song[] = {"Yellow", "Sixteen letters!", "Seventeen letters", "Everybody Wants To Rule The World", "X", "~!@#$%^&*()_+{}|:<>?[];',./`-=\\ and then some more"};
    static const char *const left[] = {"-2:47", "-0:00", "2:34", "-1:02:03", "1:02/3:45", "18:12:15/18:12:15"};
    theme_in_t t = {.mac = rnd(2), .winlock = rnd(2), .fn = rnd(2), .caps = rnd(2), .charging = rnd(2), .twelve = rnd(2), .conn = rnd(6), .clock = rnd(3), .date = rnd(2), .batt_icon = !rnd(4), .title = rnd(2) ? song[rnd(6)] : NULL, .time = left[rnd(6)],
        .batt = rnd(8) ? rnd(101) : 255, .h = rnd(24), .m = rnd(60), .s = rnd(60), .day = 1 + rnd(31), .month = rnd(13), .year = 2000 + rnd(100), .status = msg[rnd(11)]};
    return t;
}
int main(int c, char **v) {
    assert(c == 3); FILE *f = fopen(v[1], "rb"); assert(f); blob_n = fread(blob, 1, sizeof blob, f); fclose(f);
    for (int i = 0; i < blob[5]; i++) { const uint8_t *e = blob + 8 + i * 16; flash_asset_t *a = &tab[tab_n++];
        a->id = e[0] | e[1] << 8; a->off = e[2] | e[3] << 8 | e[4] << 16; a->fmt = e[5]; a->w = e[6] | e[7] << 8; a->h = e[8] | e[9] << 8; a->cell_w = e[10]; a->cell_h = e[11]; a->first = e[12]; a->count = e[13]; }
    tab_n = 12; assert(!theme_init()); tab_n = blob[5]; assert(theme_init());   // without our assets Jackrabbit's own screen is used

    theme_in_t t = {.mac = 1, .conn = THEME_CONN_WIRED, .charging = 1, .batt = 25, .h = 23, .m = 59, .s = 59, .day = 29, .month = 12, .year = 2026, .clock = THEME_CLOCK_SECONDS, .date = 1, .twelve = 1, .fn = 1, .caps = 1};
    fresh(&t); save(v[2], "1-seconds-date");
    t.date = 0; t.twelve = 0; t.fn = t.caps = 0; fresh(&t); save(v[2], "2-seconds");
    t.clock = THEME_CLOCK_LARGE; t.date = 1; t.twelve = 1; t.h = 9; t.charging = 0; t.batt = 68; fresh(&t); save(v[2], "3-large-date");
    t.date = 0; t.twelve = 0; t.h = 23; fresh(&t); save(v[2], "4-large");
    t.clock = THEME_CLOCK_SECONDS; t.date = 1; t.time = "-2:47"; t.title = "Yellow"; fresh(&t); save(v[2], "5-song-short");
    t.title = "Everybody Wants To Rule The World"; fresh(&t); save(v[2], "6-song-start");
    // The title scrolls: 2 seconds still, then 1 pixel every 40 ms, until the last letter meets the right edge.
    static uint16_t first[128][128], end[128][128]; memcpy(first, fb, sizeof fb);
    int last = 33 * TITLE_CELL_W - 112, frames = 0;
    now_ms += 1999; theme_step(); assert(!theme_pending()); now_ms += 1;
    for (int k = 1; k <= last; k++) { theme_step(); drain(); frames++;
        for (int y = 48; y < 48 + TITLE_CELL_H; y++) for (int x = 8; x + k < 120; x++) assert(fb[y][x] == first[y][x + k]);
        if (k == 60) save(v[2], "7-song-scrolling");
        now_ms += 40; }
    save(v[2], "8-song-end"); memcpy(end, fb, sizeof fb);
    theme_step(); assert(!theme_pending()); now_ms += 2000; theme_step(); drain(); assert(!memcmp(first, fb, sizeof fb));
    { theme_in_t e = t; static char tail[] = "To Rule The World"; e.title = tail + 1; fresh(&e); assert(!memcmp(&end[48], &fb[48], sizeof fb[0] * TITLE_CELL_H)); }
    fresh(&t); ops = 0; t.time = "-2:46"; theme_compose(&t); drain(); assert(ops == 1);   // a new time left doesn't repaint the title
    printf("title scrolls %d steps: correct\n", frames);
    t.title = NULL; t.conn = THEME_CONN_LOST; t.status = "Hold Fn+Q 2s"; t.fn = t.caps = t.winlock = 1; t.mac = 0; t.batt = 7; t.day = 30; t.month = 9; t.twelve = 1; t.h = 9; fresh(&t); save(v[2], "9-disconnected");

    // Battery "Icon only": the icon stays, the number goes, and comes back.
    { theme_in_t b = t; b.batt = 100; b.batt_icon = 1; theme_compose(&b); drain(); int ink = 0, icon = 0;
      for (int y = 8; y < 24; y++) { for (int x = 78; x < 104; x++) ink += fb[y][x] != 0; for (int x = 104; x < 120; x++) icon += fb[y][x] != 0; }
      assert(!ink && icon); b.batt_icon = 0; theme_compose(&b); drain(); for (int y = 8; y < 24; y++) for (int x = 78; x < 104; x++) ink += fb[y][x] != 0; assert(ink); theme_compose(&t); drain(); }

    // One second passes: only digits that changed are painted.
    ops = 0; t.s = 58; theme_compose(&t); drain(); assert(ops == 1);
    // Random changes, sometimes interrupted or with the menu taking the screen, must equal a picture from scratch.
    static uint16_t got[128][128];
    for (int i = 0; i < 60000; i++) {
        theme_in_t a = any(); busy_rate = rnd(3) * 30;
        if (rnd(3)) { a = t; switch (rnd(6)) { case 0: a.s = rnd(60); break; case 1: a.h = rnd(24); break; case 2: a.day = 1 + rnd(31); break; case 3: a.twelve = !a.twelve; break; case 4: a.clock = rnd(3); a.date = rnd(2); a.title = rnd(2) ? "Now a new title" : NULL; break; default: a.batt = rnd(101); } }
        t = a; theme_compose(&t);
        if (rnd(4) == 0) { for (uint32_t k = rnd(12); k; k--) theme_step(); continue; }
        if (rnd(20) == 0) { theme_forget(); assert(!theme_pending()); for (int k = 0; k < 500; k++) fb[rnd(128)][rnd(128)] = 0xF81F; theme_step(); memset(fb, 0, sizeof fb); theme_blank(); }
        drain(); memcpy(got, fb, sizeof fb); busy_rate = 0; fresh(&t);
        if (memcmp(got, fb, sizeof fb)) { fprintf(stderr, "DIFFERS at step %d\n", i); save(v[2], "differs-expected"); memcpy(fb, got, sizeof fb); save(v[2], "differs-result"); return 1; }
    }
    printf("60000 random changes: the same. Pixels outside the safe margin of 5 px: %d\n", inked_out);
}
