#ifndef VITA_DECK_UTIL_H
#define VITA_DECK_UTIL_H

#include <stddef.h>
#include <stdint.h>
#include "app.h"

void vd_copy(char *dst, size_t size, const char *src);
void vd_copy_len(char *dst, size_t size, const char *src, int len);
int vd_clamp(int value, int min, int max);
VdColor vd_color_hex(const char *hex, VdColor fallback);
unsigned int vd_rgba(VdColor color, int alpha);
unsigned int vd_rgba_hex(const char *hex, int alpha, unsigned int fallback);
VdColor vd_mix(VdColor a, VdColor b, int amount);
uint64_t vd_time_ms(void);
int vd_streq(const char *a, const char *b);
int vd_starts_with(const char *text, const char *prefix);
void vd_trim(char *text);
int vd_parse_int(const char *text, int fallback);
void vd_format_ago(uint64_t then_ms, char *out, size_t out_size);
void vd_log_init(void);
void vd_log_mark_clean(void);
void vd_log(const char *format, ...);

/* Absturz-Diagnose: phase.txt haelt immer die zuletzt erreichte Phase.
 * vd_phase() schreibt hoechstens alle 200 ms; der Aufrufer schiebt einen
 * ausstehenden Marker mit vd_phase_flush() (z. B. einmal pro Frame) nach.
 * vd_phase_now() erzwingt das Schreiben fuer kritische Uebergaenge. */
void vd_phase(const char *name);
void vd_phase_extra(const char *name, const char *extra);
void vd_phase_now(const char *name);
void vd_phase_now_extra(const char *name, const char *extra);
void vd_phase_context(int page, const char *mode);
void vd_phase_flush(void);
void vd_heap_info(int *free_bytes, int *max_block);

/* Separater UI-Heartbeat (ui-phase.txt), ca. 1x/s aus dem UI-Loop.
 * Zeigt nach einem Haenger, ob der UI-Thread noch Frames macht. */
void vd_ui_phase(int frame, int page, const char *mode);

#endif
