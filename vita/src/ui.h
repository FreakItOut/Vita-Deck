#ifndef VITA_DECK_UI_H
#define VITA_DECK_UI_H

#include <stddef.h>
#include "app.h"

void ui_init(void);
void ui_fini(void);
void ui_set_text_scale(float scale);
void ui_set_language(int english);
void ui_set_shift(float x, float y);
void ui_begin(void);
void ui_end_draw(void);
void ui_present(void);
void ui_end(void);

void ui_background(VdColor bg, VdColor panel, VdColor accent);
void ui_rect(float x, float y, float w, float h, unsigned int color);
void ui_round_rect(float x, float y, float w, float h, float radius, unsigned int color);
void ui_round_outline(float x, float y, float w, float h, float radius, float thickness, unsigned int color);
void ui_line(float x1, float y1, float x2, float y2, float thickness, unsigned int color);
void ui_circle(float x, float y, float radius, unsigned int color);
void ui_circle_outline(float x, float y, float radius, float thickness, unsigned int color);
void ui_arc(float cx, float cy, float radius, float start, float end, float thickness, unsigned int color);
void ui_poly(const float *points, int count, unsigned int color);

void ui_text(float x, float baseline, float size, unsigned int color, const char *text);
void ui_text_center(float cx, float baseline, float size, unsigned int color, const char *text);
void ui_text_right(float right, float baseline, float size, unsigned int color, const char *text);
float ui_text_width(float size, const char *text);
void ui_text_fit(char *out, size_t out_size, const char *text, float size, float max_width);
void ui_text_wrap2(char *line1, size_t line1_size, char *line2, size_t line2_size,
                   const char *text, float size, float max_width);
void ui_icon(const char *name, float x, float y, float size, unsigned int color);
void ui_image(const char *path, float x, float y, float w, float h);
void ui_image_cover(const char *path, float x, float y, float w, float h);
/* Gibt gecachte Bild-Texturen frei, deren Pfad `prefix` enthaelt. Wird beim
 * Schliessen der Galerie genutzt, damit die vielen Screenshot-Texturen nicht
 * den Deck-Hintergrund verdraengen. Die Texturen werden nur vorgemerkt und
 * in ui_present() nach dem Frame freigegeben (kein Warten im Zeichenpfad). */
void ui_clear_previews(const char *prefix);
void ui_spinner(float cx, float cy, float radius, float angle, unsigned int color);

#endif
