#!/bin/zsh
# Tes ingatan isi baterai di komputer. Tidak menyentuh keyboard.
set -euo pipefail
here="${0:A:h}"; qmk="$here/../build/qmk_firmware-ak820pro"; rel=keyboards/a_jazz/ak820pro; kb="$qmk/$rel"
tmp="$(mktemp -d "${TMPDIR:-/tmp}/ak820-baterai.XXXXXX")"; trap 'rm -rf "${tmp:?}"' EXIT
mkdir -p "$tmp"/{baru,lama}/{bluetooth,graphics,rgb}
for d in baru lama; do
  cp "$kb"/{battery.c,battery.h,power.c,power.h,battery_tail.h,kb_eeconfig.h} "$tmp/$d/"
  cat > "$tmp/$d/quantum.h" <<'H'
#pragma once
#include <stdint.h>
#include <stdbool.h>
#include <string.h>
struct fake_adc { uint32_t ADM, ADB; };
extern struct fake_adc fake_adc;
static inline struct fake_adc *fake_adc_ptr(void) { fake_adc.ADM |= 1u << 6; return &fake_adc; }
#define SN_ADC (fake_adc_ptr())
#define sys1SelectADCPRE(x) ((void)(x))
#define sys1EnableADC() ((void)0)
#define sys1ResetADC() ((void)0)
#define wait_us(x) ((void)(x))
#define chSysLock() ((void)0)
#define chSysUnlock() ((void)0)
uint32_t timer_read32(void);
uint32_t timer_elapsed32(uint32_t last);
uint32_t last_input_activity_elapsed(void);
#define CHARGE_CHRG_PIN 16
#define CHARGE_STDBY_PIN 17
bool gpio_read_pin(int pin);
bool rgb_matrix_is_enabled(void);
typedef struct { uint8_t r, g, b; } rgb_t;
typedef struct { uint8_t h, s, v; } hsv_t;
rgb_t hsv_to_rgb(hsv_t hsv);
enum { RGB_MATRIX_SOLID_COLOR = 1, RGB_MATRIX_TYPING_HEATMAP = 7, RGB_MATRIX_CUSTOM_RAINFALL, RGB_MATRIX_CUSTOM_DRIFT, RGB_MATRIX_CUSTOM_RAIN };
uint8_t rgb_matrix_get_mode(void);
void rgb_matrix_mode_noeeprom(uint8_t mode);
void rgb_matrix_reinit_effect(void);
#define RGB_MATRIX_LED_COUNT 81
H
  cat > "$tmp/$d/rgb_options.h" <<'H'
#pragma once
#include "quantum.h"
/* pilihan warna per efek: di sini selalu pelangi */
enum { RGB_COLORS_RAINBOW, RGB_COLORS_ONE, RGB_COLORS_GRADIENT };
static inline uint8_t rgb_matrix_effect_colors(void) { return RGB_COLORS_RAINBOW; }
static inline rgb_t rgb_options_blend(uint8_t at, uint8_t v) { return (rgb_t){at, v, 0}; }
H
  cat > "$tmp/$d/bluetooth/ch582f_ajazz.h" <<'H'
#pragma once
uint8_t ch582_get_battery(void);
uint32_t ch582_battery_age_ms(void);
uint16_t ch582_battery_reports(void);
bool ch582_is_usb(void);
bool ch582_is_connected(void);
H
  cat > "$tmp/$d/rgb/rowisr.h" <<'H'
#pragma once
uint32_t sn32f2xx_led_load(void);
void sn32f2xx_set_power_scale(uint8_t scale);
uint64_t sn32f2xx_led_drive_take(uint32_t now_ms, uint32_t *lit_ms, uint64_t rgb_ms[3]);
H
  cat > "$tmp/$d/graphics/display.h" <<'H'
#pragma once
void display_set_alert(const char *msg);
void display_clear_alert(const char *msg);
void display_debug_toggle(void);
bool display_owner_close(void);
bool display_gif_showing(void); void display_home(void);
void display_set_param_status(const char *s);
bool display_message_recent(uint32_t ms);
bool display_band_busy(void);
bool display_debug_active(void);
bool display_panel_lit_for_owner(void);
void display_set_backlight_cap(uint8_t cap);
uint8_t display_backlight_effective(void);
uint8_t display_backlight_duty(void);
H
done
git -C "$qmk" show "HEAD:$rel/battery.c" > "$tmp/lama/battery.c"
f=(-std=gnu11 -O2 -Wall -Wextra -Wno-unused-parameter)
cc $f -DSIM_OLD=1 -I"$tmp/lama" "$here/simulasi-baterai.c" "$tmp"/lama/{battery,power}.c -o "$tmp/sim-lama" & a=$!
cc $f -g -fsanitize=address,undefined -fno-sanitize-recover=all -I"$tmp/baru" "$here/simulasi-baterai.c" "$tmp"/baru/{battery,power}.c -o "$tmp/sim-baru"
wait $a
"$tmp/sim-lama" > "$tmp/lama.txt" & a=$!
"$tmp/sim-baru" > "$tmp/baru.txt" || { cat "$tmp/baru.txt"; exit 1; }
wait $a
grep -v '^jejak' "$tmp/baru.txt"
diff "$tmp/lama.txt" <(grep '^jejak' "$tmp/baru.txt") && echo "ok    pemakaian di baterai sama persis dengan firmware lama"
