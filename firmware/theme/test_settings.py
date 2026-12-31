"""Tests two small pieces of the firmware on this computer: how settings share a byte, and how a song title arrives.

    python3 test_settings.py <keyboard folder> <temporary folder>     (test.sh does this)

The real functions are cut out of kb_eeconfig.c and display.c, so the test can't drift away from the firmware.
"""
import pathlib, subprocess, sys
kb, tmp = pathlib.Path(sys.argv[1]), pathlib.Path(sys.argv[2])
def cut(name, a, b):   # the source from text a up to text b
    s = (kb / name).read_text(encoding="utf-8"); i = s.index(a); return s[i:s.index(b, i)]
(tmp / "pieces.c").write_text('''#include <assert.h>
#include <stdio.h>
#include <string.h>
#include "kb_eeconfig.h"
#include "graphics/playback.h"
#include "graphics/theme.h"
#define DISPLAY_CLOCK_MODE_COUNT 6
#define DISPLAY_CLOCK_DEFAULT 0
#define POWER_MODE_COUNT 4
static struct { uint8_t clock_mode_p1, power_mode_p1; } kb_config; static int writes; static void kb_mark_dirty(void) { writes++; }
''' + cut("kb_eeconfig.c", "static bool clock_byte_ok", "bool kb_eeconfig_get_batt_level(") + cut("kb_eeconfig.c", "#define PM_MODE", "static uint8_t *ind_field(")
    + cut("graphics/display.c", "static char song_title", "static void set_playback(") + cut("graphics/display.c", "void display_set_title(", "void display_set_playback(") + '''
int main(void) {
    uint8_t m;
    assert(!kb_eeconfig_get_clock_mode(&m) && kb_eeconfig_get_date() && kb_eeconfig_get_music_mode() == PLAYBACK_MUSIC_REMAINING);
    static const uint8_t order[6][3] = {{0,1,2},{0,2,1},{1,0,2},{1,2,0},{2,0,1},{2,1,0}};
    for (int start = 0; start < 256; start++) for (int c = 0; c < 6; c++) for (int k = 0; k < 4; k++) for (int d = 0; d < 2; d++) for (int o = 0; o < 6; o++) {
        kb_config.clock_mode_p1 = (uint8_t)start;   /* whatever was there before */
        for (int s = 0; s < 3; s++) { if (order[o][s] == 0) kb_eeconfig_set_clock_mode(c); else if (order[o][s] == 1) kb_eeconfig_set_music_mode(k); else kb_eeconfig_set_date(d); }
        assert(kb_eeconfig_get_clock_mode(&m) && m == c && kb_eeconfig_get_music_mode() == k && kb_eeconfig_get_date() == d && kb_clock_byte_ok(kb_config.clock_mode_p1));
        int w = writes; kb_eeconfig_set_date(d); kb_eeconfig_set_clock_mode(c); assert(w == writes);
    }
    assert(!kb_eeconfig_get_power_mode(&m) && !kb_eeconfig_get_home_gif() && kb_eeconfig_get_gif_slot() == 0);
    for (int start = 0; start < 256; start++) for (int p = 0; p < 4; p++) for (int s = 0; s < 3; s++) for (int g = 0; g < 2; g++) for (int o = 0; o < 2; o++) {
        kb_config.power_mode_p1 = (uint8_t)start; (void)kb_eeconfig_get_power_mode(&m); assert(kb_eeconfig_get_gif_slot() < 3);
        if (o) kb_eeconfig_set_home(g, (uint8_t)s); kb_eeconfig_set_power_mode((uint8_t)p); if (!o) kb_eeconfig_set_home(g, (uint8_t)s);
        assert(kb_eeconfig_get_power_mode(&m) && m == p && kb_eeconfig_get_home_gif() == g && kb_eeconfig_get_gif_slot() == s);
        int w = writes; kb_eeconfig_set_home(g, (uint8_t)s); kb_eeconfig_set_power_mode((uint8_t)p); kb_eeconfig_set_home(g, 3); kb_eeconfig_set_power_mode(4); assert(w == writes);
    }
    for (int p = 1; p <= 4; p++) { kb_config.power_mode_p1 = (uint8_t)p; assert(kb_eeconfig_get_power_mode(&m) && m == p - 1 && !kb_eeconfig_get_home_gif()); }   /* settings written by older firmware */
    const char *t = "Everybody Wants To Rule The World";
    display_set_title(0, 33, t, 27); assert(!song_title[0]); display_set_title(27, 33, t + 27, 27); assert(!strcmp(song_title, t));
    display_set_title(27, 40, t, 13); assert(!strcmp(song_title, t));            /* the first part got lost: the old title stays */
    display_set_title(0, 6, "Yellow\\0\\0", 27); assert(!strcmp(song_title, "Yellow"));
    display_set_title(0, 33, "Everybody Wants To Ru\\0\\0\\0\\0\\0\\0", 27); display_set_title(21, 33, "le The World\\0\\0\\0", 15); assert(!strcmp(song_title, t));   /* in parts as the dongle sends them */
    char big[255]; memset(big, 'x', sizeof big);
    display_set_title(0, 255, big, 27); display_set_title(27, 255, big, 27); assert(strlen(song_title) == THEME_TITLE_MAX);
    display_set_title(200, 255, big, 27); display_set_title(255, 0, big, 27); display_set_title(0, 2, "\\x01\\xff", 2); assert(!strcmp(song_title, "??"));
    puts("clock settings and title receiver: correct");
}
''', encoding="utf-8")
subprocess.run(["cc", "-std=gnu11", "-g", "-O1", "-Wall", "-fsanitize=address,undefined", f"-I{kb}", str(tmp / "pieces.c"), "-o", str(tmp / "pieces")], check=True)
subprocess.run([str(tmp / "pieces")], check=True)
