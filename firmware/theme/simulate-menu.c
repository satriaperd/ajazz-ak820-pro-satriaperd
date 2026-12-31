// Runs the firmware's real menu/menu.c, menu_slots.c, menu_edit.c and profiles.c on this computer, with a made-up
// screen and settings. Started by test.sh. As in simulate-home.c: whatever happens, the screen must equal one painted from
// scratch. It also saves the sample pictures in result-menu.png.
#include <assert.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include "menu/menu.h"
#include "menu/menu_backend.h"
#include "menu/menu_edit.h"
#include "menu/menu_env.h"
#include "menu/menu_slots.h"
#include "menu/profiles.h"
static uint32_t now = 1000, last_in, rng = 1; static uint32_t rnd(uint32_t n) { rng ^= rng << 13; rng ^= rng >> 17; rng ^= rng << 5; return rng % n; }
static uint16_t fb[128][128]; static int pieces, fail_rate; static bool lost;

// The made-up screen
bool mb_clear_band(uint8_t b) { assert(b < MB_BANDS); memset(fb[b * MB_BAND_H], 0, sizeof fb[0] * MB_BAND_H); pieces++; return true; }
bool mb_rows(uint16_t x, uint16_t y, uint16_t w, uint16_t h, mb_row_fn fn, const void *ctx) {
    assert(w && h && x + w <= 128 && y + h <= 128 && w * h * 2 <= MB_PASS_BYTES); pieces++;
    if (fail_rate && !rnd(fail_rate)) { lost = true; for (int i = 0; i < w; i++) fb[y][x + i] = 0xF81F; return false; }
    for (int r = 0; r < h; r++) { uint16_t px[130]; px[w] = 0x1234; fn(ctx, (uint16_t)r, px, w); assert(px[w] == 0x1234);
        for (int i = 0; i < w; i++) fb[y + r][x + i] = MB_PANEL(px[i]); }
    return true;
}
bool mb_busy(void) { return false; } bool mb_lost_pending(void) { return lost; }
uint32_t mb_now_ticks(void) { return now; } uint32_t mb_dma_end_ticks(void) { return now; }

// The made-up settings
static uint8_t power = 1, clk = 0, music = 1, view = 1, font = 2, link = ENV_LINK_BT | ENV_LINK_CONNECTED << 4, facts, lcd = 60, ind[2] = {20, 20}, eep[1024];
static bool date = true, flipped, reserve, recovering, restoring_ok = true; static env_rgb_t rgb = {9, 36, 51, 153, 230, 1, 255};
static int resets, pairs; static uint16_t typed; static bool keys_idle = true;
uint8_t env_power_mode(void) { return power; } void env_power_set(uint8_t m) { assert(m < 4); power = m; }
uint8_t env_clock_mode(void) { return clk; } void env_clock_set(uint8_t m) { assert(m < 6 && m != 3); clk = m; }
uint8_t env_music_mode(void) { return music; } void env_music_set(uint8_t m) { assert(m < 4); music = m; }
bool env_date(void) { return date; } void env_date_set(bool on) { date = on; }
void env_health_reset(void) { resets++; }
uint8_t env_batt_view(void) { return view; } void env_batt_view_set(uint8_t v) { assert(v >= 1 && v <= 4); view = v; }
uint8_t env_font(void) { return font; } void env_font_set(uint8_t f) { font = f; } void env_text_refont(void) {}
void menu_font_set(uint8_t f) { env_font_set(f); } void menu_font_shown(void) { menu_refont(); }
uint8_t env_orient(void) { return flipped ? 2 : 1; } bool env_flipped(void) { return flipped; }
void env_orient_set(uint8_t o) { flipped = o == ENV_ORIENT_FLIPPED; menu_reclear(); }
void env_set_shown(uint8_t f, uint8_t v) { (void)f; (void)v; } void env_prof_done(uint8_t o, uint8_t s, uint8_t t) { (void)o; (void)s; (void)t; }
void env_rgb_get(env_rgb_t *c) { *c = rgb; }
void env_rgb_mode(uint8_t m, bool s) { (void)s; if (rgb.enable) rgb.mode = m; }
void env_rgb_hsv(uint8_t h, uint8_t s, uint8_t v, bool save) { (void)save; if (rgb.enable) { rgb.h = h; rgb.s = s; rgb.v = v; } }
void env_rgb_speed(uint8_t v, bool s) { (void)s; rgb.speed = v; } void env_rgb_flags(uint8_t f) { rgb.flags = f; } void env_rgb_enable(bool on, bool s) { (void)s; rgb.enable = on; }
uint8_t env_lcd_level(void) { return lcd; } void env_lcd_set(uint8_t l, bool s) { (void)s; assert(l <= 100); lcd = l; }
uint8_t env_ind_level(uint8_t w) { return ind[w]; } void env_ind_set(uint8_t w, uint8_t l, bool s) { (void)s; assert(l <= 100); ind[w] = l; }
void env_ind_force(uint8_t w, bool on) { (void)w; (void)on; }
static const char *const fx[] = {"Solid", "Alphas/Mods", "Breathing", "Band", "Cycle All", "Cycle L-R", "Cycle U-D", "Chevron", "Pinwheel", "Cycle O-I", "Jellybean", "Starlight", "Pixel Flow", "Heatmap", "Key Light", "Cross", "Splash", "Digi Rain", "Rain", "Drift"};
static const uint8_t fxm[] = {1, 2, 3, 22, 4, 5, 6, 7, 8, 14, 9, 19, 21, 10, 15, 16, 17, 20, 13, 12};
uint8_t env_effect_current_id(uint8_t id) { return id == 18 ? 17 : id == 11 ? 13 : id; }   // effects that were merged
#define FX ((uint8_t)sizeof fxm)
uint8_t env_effects(void) { return FX; } uint8_t env_effect_mode(uint8_t i) { return i < FX ? fxm[i] : 0; } uint8_t env_effect_id(uint8_t i) { return i < FX ? fxm[i] : 0xFF; }
const char *env_effect_name(uint8_t i) { return i < FX ? fx[i] : ""; } bool env_effect_two_tone(uint8_t m) { return m == 2; }
bool env_reserve(void) { return reserve; }
void env_prof_read(uint16_t a, void *d, uint8_t n) { assert(a + n <= 1024); memcpy(d, eep + a, n); }
uint8_t env_prof_write(uint16_t a, const void *s, uint8_t n) { assert(a >= PROF_OWNER_ADDR && a + n <= 1024); memcpy(eep + a, s, n); return ENV_WR_OK; }
bool env_recovering(void) { return recovering; } bool env_settings_flush(void) { return restoring_ok; } bool env_store_failed(void) { return false; }
void env_settings_touch(void) {} bool env_settings_pending(void) { return false; } void env_prof_switched(uint8_t s, uint8_t st) { (void)s; (void)st; }
void env_defaults(env_defaults_t *d) { *d = (env_defaults_t){{1, 20, 100, 200, 128, 1, 255}, 80, 30, 30, 0, 1, 1}; }
bool env_keys_idle(void) { return keys_idle; } void env_clear_oneshots(void) {} uint16_t env_default_keycode(uint8_t r, uint8_t c) { (void)r; (void)c; return typed; } bool env_shift_held(void) { return false; }
void env_about(env_about_t *a) { *a = (env_about_t){93784, 853, 4012, 3120, power, link}; }
uint8_t env_link(void) { return link; }
static uint8_t slot_link(uint8_t s, uint8_t st) { return (uint8_t)(ENV_LINK_BT | s << 2 | st << 4); }
void env_bt_select(uint8_t s) { assert(s < 3); link = slot_link(s, ENV_LINK_LINKING); facts = 0; }
void env_bt_pair(uint8_t s) { assert(s < 3); pairs++; link = slot_link(s, ENV_LINK_PAIRING); facts = ENV_PF_WAITING; }
void env_bt_pair_stop(void) { link = slot_link(link >> 2 & 3, ENV_LINK_IDLE); facts = 0; } void env_bt_pair_cancel(void) {} uint8_t env_bt_pair_facts(void) { return facts; }
uint32_t env_build_hash(void) { return 0xebabf5f4; } bool env_build_dirty(void) { return true; } uint32_t env_build_token(void) { return 0x7304cdb5; }
static uint8_t gifs = 5, gif_slot = 2; static bool gif_busy;
uint8_t env_gifs(void) { return gif_busy ? ENV_GIFS_BUSY : gifs; } uint8_t env_gif_slot(void) { return gif_slot; }
void mi_note_input(uint32_t t) { last_in = t; }

static menu_result_t last;
static void tick(void) {
    now += 10; if (lost) { lost = false; menu_invalidate(); }
    prof_tick(); menu_rename_task(true, now); menu_tick(now, now - last_in); (void)ms_step();
}
static void settle(void) { int i = 0; do { tick(); assert(++i < 3000); } while (!ms_settled()); }
static void rest(void) { for (int i = 0; i < 150; i++) tick(); settle(); }   // lets a short message in the title go away
static menu_result_t in(int8_t t, mi_latch_t l) { last_in = now; return last = menu_input(t, l, now); }
static void save(const char *dir, const char *name) {
    char p[1024]; snprintf(p, sizeof p, "%s/%s.ppm", dir, name); FILE *f = fopen(p, "wb"); assert(f); fprintf(f, "P6 128 128 255\n");
    for (int y = 0; y < 128; y++) for (int x = 0; x < 128; x++) { uint16_t v = fb[y][x]; fputc((v >> 11) * 255 / 31, f); fputc((v >> 5 & 63) * 255 / 63, f); fputc((v & 31) * 255 / 31, f); }
    fclose(f);
}
static uint8_t at(void) { return menu_screen_id() == 16 + 51 ? menu_cursor() & 15 : menu_cursor(); }   // 51: the page of one profile, with its slot in the upper bits
static void row(uint8_t i) { in((int8_t)(i - at()), MI_LATCH_NONE); settle(); }
static void click(void) { in(0, MI_LATCH_CLICK); settle(); }
static void back(void) { in(0, MI_LATCH_BACK); rest(); }
static void open(uint8_t i) { row(i); click(); rest(); }
static void home(void) { menu_open(now); last_in = now; settle(); }
static void type(uint16_t kc) { typed = kc; assert(menu_key(0, 0, true, now)); tick(); }
enum { GIF, LIGHT, SCREEN, CONN, POWER, INDIC, CLOCK, BATT, PROF, MUSIC, RESET, DIAG, EXIT };

int main(int c, char **v) {
    assert(c == 4); const char *d = v[1]; const int steps = atoi(v[3]); ms_init(); memset(eep, 0xFF, sizeof eep); prof_switch(true);
    home(); save(d, "01-top-1"); pieces = 0; row(1); int step = pieces; pieces = 0; row(4); int page = pieces; row(5); save(d, "02-top-2"); row(9); save(d, "03-top-3"); row(EXIT); save(d, "04-exit");
    in(0, MI_LATCH_CLICK); assert(last == MENU_CLOSE);
    home(); const uint8_t TOP = menu_screen_id(); gifs = 0; row(GIF); click(); assert(last == MENU_NONE && menu_screen_id() == TOP); save(d, "04b-no-gif-yet"); rest(); gif_busy = true; click(); assert(menu_screen_id() == TOP); save(d, "04c-gif-busy"); rest(); gif_busy = false;
    gifs = 5; open(GIF); assert(menu_cursor() == 2); save(d, "04d-gif-list"); in(0, MI_LATCH_CLICK); assert(last == MENU_SHOW_GIF && menu_gif_pick() == 2);   // GIF 1 and 3; the last one has the check mark
    row(1); in(0, MI_LATCH_CLICK); assert(last == MENU_SHOW_GIF && menu_gif_pick() == 0); menu_gif_refused(true, now); settle(); assert(menu_screen_id() == TOP); rest();
    gifs = 7; gif_slot = 1; open(GIF); assert(menu_cursor() == 2); save(d, "04e-gif-list-3"); row(0); click(); assert(menu_screen_id() == TOP); rest();
    gifs = 2; gif_slot = 0; open(GIF); assert(menu_cursor() == 1); in(0, MI_LATCH_CLICK); assert(menu_gif_pick() == 1); back();
    printf("pieces painted: next row %d, next page %d\n", step, page);
    home(); open(LIGHT); row(0); save(d, "05-lighting-1"); row(4); save(d, "06-lighting-2");
    row(1); pieces = 0; click(); rest(); row(7); save(d, "07-effect"); row(FX - 2); save(d, "07b-effect-last"); assert(rgb.mode == 20); row(FX); assert(rgb.mode == 12); back(); assert(rgb.mode == 9);
    row(2); click(); rest(); save(d, "08-brightness"); in(1, 0); settle(); assert(rgb.v == 156); back(); assert(rgb.v == 153);
    row(3); click(); rest(); save(d, "09-hue"); in(-2, 0); settle(); click(); assert(rgb.h != 36); save(d, "10-saved"); rgb.h = 36;
    // Two colours: no Hue, Saturation or Speed; a cursor on a row that goes away moves to the last row.
    row(5); menu_edit_external(ME_DOM_RGB); rgb.mode = 2; rest(); assert(menu_cursor() == 3); save(d, "11-two-colours"); row(4); assert(menu_cursor() == 0); menu_edit_external(ME_DOM_RGB); rgb.mode = 9; rest();
    row(5); click(); rest(); save(d, "12-speed"); back();
    row(6); click(); rest(); save(d, "13-lights"); back(); back();
    open(SCREEN); save(d, "14-screen"); in(5, 0); settle(); lcd = 100; settle(); save(d, "15-screen-full"); lcd = 60; back();
    open(CONN); row(0); save(d, "16-connection"); link = slot_link(1, ENV_LINK_REJECTED); row(2); save(d, "17-failed");
    click(); save(d, "18-trying"); link = slot_link(1, ENV_LINK_CONNECTED); rest(); row(4); save(d, "19-pair"); click(); rest(); save(d, "20-pairing-start");
    facts = ENV_PF_CONFIRMED; rest(); save(d, "21-pairing"); link = slot_link(1, ENV_LINK_CONNECTED); rest(); save(d, "22-pairing-done"); click(); rest(); facts = 0; back();
    link = 0; rest(); open(CONN); save(d, "23-not-bt"); click(); rest(); link = slot_link(0, ENV_LINK_CONNECTED);
    open(POWER); row(0); save(d, "24-power"); row(4); save(d, "25-power-2"); back();
    open(INDIC); row(1); save(d, "26-indicators"); back();
    open(CLOCK); row(1); save(d, "27-clock"); click(); assert(clk == 1); click(); assert(clk == 0); row(2); click(); assert(clk == 4); row(1); click(); assert(clk == 5); row(2); click(); assert(clk == 1);
    row(3); click(); assert(!date); save(d, "28-clock-12"); clk = 2; rest(); row(1); click(); assert(clk == 4); clk = 2; rest(); row(2); click(); assert(clk == 0); date = true; back();
    open(BATT); row(2); save(d, "29-battery"); click(); assert(view == 4); rest(); save(d, "30-top-icon"); row(BATT); open(BATT); row(1); click(); assert(view == 1); rest();
    open(PROF); save(d, "31-profile-empty"); row(1); click(); rest(); row(2); click(); rest(); save(d, "32-profile"); row(1); click(); rest(); save(d, "33-profile-filled");
    row(3); click(); rest(); for (int i = 0; menu_cursor() >> 4 != 2; i++) { assert(i < 100); tick(); }
    for (int i = 0; i < 12; i++) type(MENU_KC_BSPC); type(MENU_KC_A + 6); type(MENU_KC_A); type(MENU_KC_A + 12); type(MENU_KC_A + 4); settle(); save(d, "34-rename"); type(MENU_KC_ENTER); settle(); save(d, "35-renamed"); rest();
    row(2); click(); rest(); save(d, "36-overwrite"); back(); row(4); click(); rest(); save(d, "37-delete-ask"); back(); row(4); save(d, "38-delete"); back(); save(d, "39-profile-name"); back();
    open(MUSIC); save(d, "40-music"); row(3); click(); assert(music == 3); music = 2; rest(); row(MUSIC); save(d, "41-music-off"); music = 1; rest();
    open(RESET); save(d, "42-reset"); click(); rest(); save(d, "43-reset-done"); click(); rest(); assert(rgb.mode == 1 && lcd == 80); rgb = (env_rgb_t){9, 36, 51, 153, 230, 1, 255}; lcd = 60;
    open(DIAG); row(1); save(d, "44-diagnostics"); click(); rest(); save(d, "45-info"); in(1, 0); settle(); save(d, "46-info-2"); click(); rest();
    row(2); in(0, MI_LATCH_CLICK); assert(last == MENU_DIAG_HEALTH); menu_return_from_diag(now); settle(); assert(menu_cursor() == 2);
    row(3); click(); rest(); save(d, "47-counters"); click(); assert(resets == 1); rest(); click(); rest();
    row(4); save(d, "48-diagnostics-2"); click(); assert(flipped); click(); assert(!flipped);
    row(5); click(); rest(); save(d, "49-help"); row(1); click(); rest(); save(d, "50-shortcuts"); in(1, 0); settle(); save(d, "51-shortcuts-2"); back(); row(2); click(); rest(); save(d, "52-credits"); back(); back();
    row(6); click(); rest(); save(d, "53-bootloader"); reserve = true; click(); rest(); save(d, "54-battery-low"); reserve = false; click(); rest(); row(6); click(); in(0, MI_LATCH_CLICK); assert(last == MENU_BOOTLOADER);

    // An old profile with a merged effect loads the effect that replaced it, and doesn't count as changed.
    { const env_rgb_t kept = rgb; for (int i = 0; i < 2; i++) { uint8_t rec[PROF_REC]; prof_capture(rec, 0xFF); rec[PR_EFFECT] = i ? 11 : 18; assert(prof_apply(rec, false) == PROF_OK && rgb.mode == (i ? 13 : 17) && !prof_differs(rec)); } rgb = kept; }

    // The upload screen: every percentage must equal a picture from scratch, also when it changes while being painted.
    static uint16_t want_fb[128][128]; memset(fb, 0x77, sizeof fb); upload_set(0, 1); upload_open(); settle(); save(d, "55-upload-start");
    for (int i = 0, p = 0; p <= 100; i++) {
        upload_set((uint8_t)p, (uint8_t)(i % 3)); ms_retarget(); if (i % 2) { (void)ms_step(); p++; continue; } settle(); memcpy(want_fb, fb, sizeof fb);
        if (p == 42) save(d, "56-upload"); if (p == 100) save(d, "57-upload-done");
        memset(fb, 0xAA, sizeof fb); upload_open(); settle(); assert(!memcmp(want_fb, fb, sizeof fb)); p++;
    }

    // Random input, changes from outside and failed transfers to the screen: the result must equal a picture from scratch.
    static uint16_t got[128][128]; static bool seen[64]; int n = 0, opens = 0;
    rng = (uint32_t)atoi(v[2]) * 2654435761u + 1; home(); int stops = 0, gifs = 0;
    for (int i = 0; i < steps; i++) {
        fail_rate = rnd(4) ? 0 : 60;
        switch (rnd(24)) {
            case 0: power = (uint8_t)rnd(4); break;
            case 1: clk = (uint8_t[]){0, 1, 2, 4, 5}[rnd(5)]; break;
            case 2: link = rnd(3) ? slot_link((uint8_t)rnd(3), (uint8_t)rnd(5)) : (uint8_t)(rnd(2) * 2 | rnd(5) << 4); facts = (uint8_t)rnd(16); break;
            case 3: menu_edit_external(ME_DOM_RGB); rgb.h = (uint8_t)rnd(256); rgb.mode = fxm[rnd(10)]; rgb.enable = rnd(4) != 0; break;
            case 4: menu_edit_external(ME_DOM_LCD); lcd = (uint8_t)rnd(101); break;
            case 14: gifs = (uint8_t)rnd(8); gif_slot = (uint8_t)rnd(3); gif_busy = !rnd(5); break;
            case 5: music = (uint8_t)rnd(4); view = (uint8_t)(1 + rnd(4)); break;
            case 6: if (menu_renaming() && menu_cursor() >> 4 == 2) type((uint16_t)(MENU_KC_A + rnd(54))); break;
            case 7: case 8: case 9: case 10: case 11: in(0, MI_LATCH_CLICK); break;
            case 12: if (!rnd(3)) in(0, MI_LATCH_BACK); break;
            case 13: now += rnd(2000); break;
            default: in((int8_t)(rnd(9) - 4), MI_LATCH_NONE); break;
        }
        if (last == MENU_CLOSE) { menu_edit_rollback(); home(); last = MENU_NONE; opens++; }
        if (last == MENU_SHOW_GIF) { assert(menu_gif_pick() < 3); if (rnd(2)) menu_gif_refused(rnd(2), now); else { menu_edit_rollback(); memset(fb, 0x33, sizeof fb); home(); } gifs++; }
        if (last == MENU_DIAG_HEALTH) { memset(fb, 0x55, sizeof fb); menu_return_from_diag(now); last = MENU_NONE; }
        last = MENU_NONE;
        uint8_t id = menu_screen_id(); assert(id >= 16 && id < 80); seen[id - 16] = true;
        for (uint32_t k = rnd(30); k; k--) tick();
        if (rnd(4)) continue;
        fail_rate = 0; settle(); memcpy(got, fb, sizeof fb);
        // don't let a short message or a preview change between the two pictures
        uint32_t t0 = now; memset(fb, 0xAA, sizeof fb); menu_reclear(); int g = 0;
        do { if (lost) { lost = false; menu_invalidate(); } (void)ms_step(); assert(++g < 3000); } while (!ms_settled()); now = t0;
        n++;
        if (memcmp(got, fb, sizeof fb)) { fprintf(stderr, "DIFFERS at step %d, screen %d\n", i, id - 16); save(d, "differs-expected"); memcpy(fb, got, sizeof fb); save(d, "differs-result"); return 1; }
    }
    for (int i = 0; i < 64; i++) stops += seen[i];
    printf("%d random steps, %d comparisons: the same. %d kinds of screen visited, reopened %d times, paired %d times, Show GIF %d times\n", steps, n, stops, opens, pairs, gifs);
}
