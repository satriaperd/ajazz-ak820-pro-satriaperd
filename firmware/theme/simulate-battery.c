/* A battery played on this computer: the firmware's real battery.c and power.c on a made-up board.
 * Every start runs in a process of its own, so RAM is lost as in the keyboard; only the settings memory survives.
 * Charging and use follow the firmware's own estimates, slightly varied, so this doesn't test how good those are. */
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/mman.h>
#include <sys/wait.h>
#include <unistd.h>
#include "quantum.h"
#include "battery.h"
#include "battery_tail.h"
#include "kb_eeconfig.h"
#include "power.h"
#ifndef SIM_OLD
#    define SIM_OLD 0
#endif
enum { UNSET = 0, MARKER = 179, UNKNOWN = 0xFFFF };
enum { C_NONE, C_UNKNOWN, C_FLAT, C_MODEL, C_LOST, C_FULL };

/* What survives a restart: the settings memory and the battery's true charge. */
static struct { uint8_t saved_p1; int writes, fails, shown, state, checks; double soc, rate, drain; } *keep;
struct fake_adc fake_adc;
static uint32_t now_ms, last_recv, idle_ms;
static bool     usb, seen;
static uint8_t  power_p1, light = 255;

uint32_t timer_read32(void) { return now_ms; }
uint32_t timer_elapsed32(uint32_t last) { return now_ms - last; }
uint32_t last_input_activity_elapsed(void) { return idle_ms; }
static bool charger_on(void) { return usb && keep->soc < 1000; }
bool gpio_read_pin(int pin) { return pin == CHARGE_CHRG_PIN ? !charger_on() : true; }
bool rgb_matrix_is_enabled(void) { return true; }
rgb_t hsv_to_rgb(hsv_t c) { rgb_t r = {c.v, c.v, c.v}; return r; }
uint8_t rgb_matrix_get_mode(void) { return 2; }
void rgb_matrix_mode_noeeprom(uint8_t m) { (void)m; }
void rgb_matrix_reinit_effect(void) {}
uint8_t ch582_get_battery(void) { return 0; }
uint32_t ch582_battery_age_ms(void) { return seen ? now_ms - last_recv : UINT32_MAX; }
uint16_t ch582_battery_reports(void) { return 0; }
bool ch582_is_usb(void) { return false; }
bool ch582_is_connected(void) { return true; }
bool battery_usb_configured(void) { return usb; }
void display_set_alert(const char *m) { (void)m; }
void display_clear_alert(const char *m) { (void)m; }
void display_debug_toggle(void) {}
bool display_owner_close(void) { return false; }
bool display_gif_showing(void) { return false; } void display_home(void) {}
void display_set_param_status(const char *s) { (void)s; }
bool display_message_recent(uint32_t ms) { (void)ms; return false; }
bool display_band_busy(void) { return false; }
bool display_debug_active(void) { return false; }
bool display_panel_lit_for_owner(void) { return false; }
void display_set_backlight_cap(uint8_t c) { (void)c; }
uint8_t display_backlight_effective(void) { return 60; }
uint8_t display_backlight_duty(void) { return 10; }
uint32_t sn32f2xx_led_load(void) { return 0; }
void sn32f2xx_set_power_scale(uint8_t s) { (void)s; }
uint64_t sn32f2xx_led_drive_take(uint32_t now, uint32_t *lit, uint64_t rgb[3]) {
    static uint32_t last;
    uint32_t dt = now - last; uint64_t sum = 81u * light; last = now;
    if (lit) *lit = light ? dt : 0;
    if (rgb) rgb[0] = rgb[1] = rgb[2] = sum * dt;
    return 3 * sum * dt;
}
bool kb_eeconfig_get_power_mode(uint8_t *m) { *m = (uint8_t)(power_p1 - 1); return power_p1; }
void kb_eeconfig_set_power_mode(uint8_t m) { power_p1 = (uint8_t)(m + 1); }
bool kb_eeconfig_get_batt_level(uint16_t *pm) {
    if (!keep->saved_p1 || keep->saved_p1 > 201) return false;
    *pm = (uint16_t)((keep->saved_p1 - 1u) * 5u);
    return true;
}
void kb_eeconfig_set_batt_level(uint16_t pm) {
    if (pm > 1000) return;
    uint8_t p1 = (uint8_t)(pm / 5u + 1u);
    if (p1 != keep->saved_p1) { keep->writes++; keep->saved_p1 = p1; }
}

#define CHECK(c, ...) do { keep->checks++; if (!(c) && ++keep->fails <= 25) { printf("  FAILED line %d (%u s, charge %.0f): ", __LINE__, now_ms / 1000, keep->soc); printf(__VA_ARGS__); puts(""); } } while (0)

/* What the radio chip reports: in use, the voltage of the firmware's own curve; while charging, raised by the charger. */
static int lift = 110;
static int reading(void) {
    int mv = 3300;
    while (mv < 4200 && battery_curve_pm((uint16_t)mv) < keep->soc) mv++;
    if (charger_on()) mv += lift;
    double v = 114.22 * mv / 1000 - 361.04;
    return v < 0 ? 0 : v > 100 ? 100 : (int)(v + 0.5);
}
static void tick(void) {
    now_ms += 100;
    int mv = !usb ? 3900 : charger_on() ? 4200 : 4470;
    fake_adc.ADB = (2000u * 4096u + (unsigned)mv / 2u) / (unsigned)mv;
    if (now_ms % 1000 == 0) {
        double was = keep->soc;
        if (charger_on()) {
            double per_h = was < BATT_L_KNEE_PM ? BATT_K_CC_PM_PER_H : 0;
            if (!per_h) for (int i = 0; i < (int)BATT_TAIL_N; i++) if (batt_tail_x16[i + 1] / 16.0 >= was) { per_h = (batt_tail_x16[i + 1] - batt_tail_x16[i]) / 16.0 * 60; break; }
            keep->soc += (per_h > 20 ? per_h : 20) * keep->rate / 3600;
        } else if (!usb) keep->soc -= battery_power_uw() / 1000.0 / 3600 / 15579 * 1000 * keep->drain;   /* capacity: E_CAP_MWH in battery.c */
        if (keep->soc < 0) keep->soc = 0;
        if (keep->soc > 1000) keep->soc = 1000;
    }
    if (now_ms % 2500 == 0) { last_recv = now_ms; seen = true; battery_5c_report((uint8_t)reading()); }
    battery_task();
}
static void run(uint32_t s) { while (s--) for (int i = 0; i < 10; i++) tick(); }
static int level(void) { return battery_level_permille(); }

/* One start: a child process begins with clean RAM. */
static uint32_t arg; static int arg2;
static void boot(bool on_usb, void (*f)(void)) {
    fflush(stdout);
    pid_t p = fork();
    if (!p) { usb = on_usb; battery_init(); f(); fflush(stdout); _exit(0); }
    int st; waitpid(p, &st, 0);
    if (st) { keep->fails++; printf("  FAILED: the process stopped (%d)\n", st); }
}
static void set(double soc, int saved) { keep->soc = soc; keep->saved_p1 = (uint8_t)saved; keep->rate = keep->drain = 1; keep->writes = 0; }
#define P1(pm) ((pm) / 5 + 1)

static void use(void) { run(arg); keep->shown = level(); }
static void use_down(void) { while (keep->soc > arg) run(10); run(10); keep->shown = level(); }
/* Charging to full: the number never drops, isn't 100 before the charger stops, and isn't far above the true charge. */
static void charge_full(void) {
    int first = arg2, last = 0;
    double off = first > keep->soc ? first - keep->soc : 0;   /* the error there already was before the switch moved */
    run(20);
    CHECK(level() == first, "start %d, expected %d", level(), first);
    while (charger_on() && now_ms < 20u * 3600000u) {
        run(5);
        int l = level();
        if (l == UNKNOWN) { CHECK(0, "number lost (state %u)", battery_chg_state()); return; }
        CHECK(l >= last, "dropped from %d to %d", last, l);
        CHECK(l <= 990 || !charger_on(), "%d before full", l);
        CHECK(l <= keep->soc + off + 15, "%d is above the true charge", l);
        last = l;
    }
    run(120);
    CHECK(level() == 1000 && battery_state() == BATTERY_STATE_FULL, "full: %d", level());
}
static void charge_some(void) { run(arg); keep->shown = level(); keep->state = battery_chg_state(); }
static void charge_unknown(void) {
    run(300);
    CHECK(level() == UNKNOWN && battery_chg_state() == C_UNKNOWN, "should not know yet, got %d state %u", level(), battery_chg_state());
    keep->shown = level();
}
static void charge_flat(void) { run(120); CHECK(battery_chg_state() == C_FLAT && level() < 20, "flat: %d state %u", level(), battery_chg_state()); }
static void short_plug(void) {
    run(40); usb = false; run(60);
    int real = battery_curve_pm(battery_pack_mv());
    CHECK(abs(level() - real) <= 25, "plugged in briefly: %d, from the voltage %d", level(), real);
}
static void lose(void) {   /* the charger is on, but the true charge doesn't rise */
    keep->rate = 0; run(7u * 3600u);
    CHECK(battery_chg_state() == C_LOST && level() == UNKNOWN, "should be lost: %d state %u", level(), battery_chg_state());
}
static void trace(void) {   /* a trace of use on battery: must equal the original firmware's exactly */
    unsigned h = 2166136261u;
    for (int i = 0; i < 9 * 360; i++) { run(10); h = (h ^ (unsigned)level()) * 16777619u; }
    printf("trace %08x %d\n", h, level());
}
static void done(const char *name) { static int seen_fails; printf("%s %s\n", keep->fails > seen_fails ? "FAILED" : "ok   ", name); seen_fails = keep->fails; }

int main(void) {
    keep = mmap(NULL, sizeof *keep, PROT_READ | PROT_WRITE, MAP_SHARED | MAP_ANON, -1, 0);
    if (keep == MAP_FAILED) return 2;
    set(1000, P1(1000)); boot(false, trace); set(520, 0); boot(false, trace);
    if (SIM_OLD) return 0;

    set(1000, P1(1000)); arg = 450; boot(false, use_down);
    int before = keep->shown, w = keep->writes;
    CHECK(abs(before - 450) < 100, "before the switch %d", before);
    arg2 = before / 25 * 25; boot(true, charge_full);
    CHECK(w <= 45 && keep->writes - w <= 45, "writes %d then %d", w, keep->writes - w);
    CHECK(keep->saved_p1 == P1(1000), "stored at the end %d", keep->saved_p1);
    printf("     used down to %d, on the cable from %d; %d writes in use, %d while charging\n", before, arg2, w, keep->writes - w);
    done("use, switch to the cable, charge to full");

    for (int soc = 60; soc < 960; soc += 90) {
        set(soc, P1(soc / 25 * 25)); arg = 5400; boot(true, charge_some);
        int was = keep->shown;
        CHECK(was != UNKNOWN && was >= soc / 25 * 25 && was <= keep->soc + 15, "halfway through charging: %d", was);
        arg2 = was / 25 * 25; boot(true, charge_full);
    }
    done("restart halfway through charging");

    set(400, P1(400)); for (int i = 0; i < 30; i++) { arg = 90; boot(true, charge_some); }
    CHECK(keep->shown != UNKNOWN && keep->shown >= 400 && keep->shown <= keep->soc + 15, "30x: %d", keep->shown);
    done("30 restarts in a row");

    set(500, MARKER); boot(true, charge_unknown); CHECK(keep->saved_p1 == MARKER, "marker changed %d", keep->saved_p1);
    set(500, UNSET); boot(true, charge_unknown);
    set(500, 0xFF); boot(true, charge_unknown);
    done("old, empty or damaged store: stays unknown");
    set(30, P1(800)); boot(true, charge_unknown); CHECK(keep->saved_p1 == MARKER, "impossible value left in the store: %d", keep->saved_p1);
    done("store far above the voltage: refused");
    set(0, P1(500)); lift = -200; boot(true, charge_flat); lift = 110; done("flat battery: starts from 0");
    set(300, P1(450)); boot(true, short_plug); set(600, P1(200)); boot(true, short_plug); done("plugged in for less than a minute: read from the voltage");
    set(150, P1(150)); boot(true, lose); CHECK(keep->saved_p1 == MARKER, "store after it was lost: %d", keep->saved_p1);
    keep->rate = 1; boot(true, charge_unknown); done("estimate proven wrong: store thrown away");

    int in[] = {P1(1000), P1(975), P1(800), P1(300), MARKER, UNSET}, out[] = {1000, 975, 800, 890, 890, 950};
    for (int i = 0; i < 6; i++) { set(1000, in[i]); arg = 25; boot(false, use); CHECK(abs(keep->shown - out[i]) <= 1, "start on battery, store %d: %d, expected %d", in[i], keep->shown, out[i]); }
    done("start on a full battery");

    srand(7);
    for (int i = 0; i < 60; i++) {   /* random use: never stuck on "unknown", and never too optimistic */
        set(1000, P1(1000)); keep->drain = 0.9 + rand() % 21 / 100.0; arg = 1200 + (uint32_t)rand() % 20000; boot(false, use);
        for (int j = 0; j < 4; j++) {
            int s = keep->shown; keep->rate = 0.85 + rand() % 31 / 100.0; arg = 100 + (uint32_t)rand() % 9000; double from = keep->soc; boot(true, charge_some);
            CHECK(keep->shown != UNKNOWN, "random %d.%d: lost after %d (from %.0f, %u s, state %d)", i, j, s, from, arg, keep->state);
            CHECK(keep->shown == UNKNOWN || keep->shown <= keep->soc + 100, "random %d.%d: %d", i, j, keep->shown);
            arg = 100 + (uint32_t)rand() % 9000; boot(false, use);
        }
    }
    done("60 random uses with restarts");
    printf("%d checks, %d failed\n", keep->checks, keep->fails);
    return keep->fails ? 1 : 0;
}
