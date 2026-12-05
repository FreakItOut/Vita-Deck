#include "ui.h"

#include <math.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <vita2d.h>
#include <psp2/io/fcntl.h>

#include "util.h"
#include "atlas_icons.h"

#define VD_PI 3.14159265f
#define VD_PVF_BASE_SIZE 10.125f

static void preview_free(vita2d_texture *texture);

static vita2d_pvf *font = NULL;
static vita2d_font *ttf = NULL;
static vita2d_texture *atlas = NULL;
static float text_scale = 1.0f;
static float shift_x = 0.0f;
static float shift_y = 0.0f;

void ui_set_shift(float x, float y) {
    shift_x = x;
    shift_y = y;
}
static int language_english = 0;

static const struct {
    const char *de;
    const char *en;
} TRANSLATIONS[] = {
    {"Einstellungen", "Settings"},
    {"Server-IP", "Server IP"},
    {"Noch nicht gewählt", "Not selected"},
    {"PIN eintragen", "Enter PIN"},
    {"ÄNDERN", "CHANGE"},
    {"SPEICHERN & VERBINDEN", "SAVE & CONNECT"},
    {"ZURÜCK", "BACK"},
    {"SERVER SUCHEN", "SEARCH SERVERS"},
    {"Suche läuft ...", "Searching ..."},
    {"Suche läuft …", "Searching ..."},
    {"GEFUNDENE SERVER", "FOUND SERVERS"},
    {"Suche im WLAN ...", "Searching network ..."},
    {"Suche im WLAN …", "Searching network ..."},
    {"Noch keine Suche. Alternativ IP manuell eintragen.", "No search yet. Enter the IP manually."},
    {"Benachrichtigungen", "Notifications"},
    {"Kreis = schließen", "Circle = close"},
    {"Noch keine Benachrichtigungen.", "No notifications yet."},
    {"Tippen oder Kreis schließt die Liste.", "Tap or Circle to close."},
    {"AKTION", "ACTION"},
    {"Ausführen", "Run"},
    {"Loadout-Details", "Loadout details"},
    {"Titel ändern", "Change title"},
    {"Untertitel ändern", "Change subtitle"},
    {"Abbrechen", "Cancel"},
    {"Titel bearbeiten", "Edit title"},
    {"Untertitel bearbeiten", "Edit subtitle"},
    {"Nur lokal auf dieser Vita", "Local to this Vita only"},
    {"LÖSCHEN", "DELETE"},
    {"SPEICHERN", "SAVE"},
    {"LEER", "SPACE"},
    {"Tippen = Zeichen  ·  X = speichern  ·  O = abbrechen", "Tap = character  ·  X = save  ·  O = cancel"},
    {"BESTÄTIGUNG", "CONFIRMATION"},
    {"Diese Aktion wird jetzt im Destiny 2 Tool ausgeführt.", "This action will now run in the Destiny 2 Tool."},
    {"O  NEIN", "O  NO"},
    {"X  AUSFÜHREN", "X  RUN"},
    {"DIAGNOSE", "DIAGNOSTICS"},
    {"CACHE LEEREN", "CLEAR CACHE"},
    {"NEU LADEN", "RELOAD"},
    {"SCHLIESSEN", "CLOSE"},
    {"Deck-Cache gelöscht.", "Deck cache cleared."},
    {"Daten werden neu geladen.", "Reloading data."},
    {"Daten werden aktualisiert ...", "Refreshing data ..."},
    {"Daten werden aktualisiert …", "Refreshing data ..."},
    {"Aktion wird gesendet ...", "Sending action ..."},
    {"Aktion wird gesendet …", "Sending action ..."},
    {"Aktion ausgeführt.", "Action completed."},
    {"Aktion fehlgeschlagen.", "Action failed."},
    {"Warteschlange ist voll.", "Queue is full."},
    {"Diese Taste hat noch keine Aktion.", "This button has no action yet."},
    {"Das Destiny 2 Tool ist im Lesemodus.", "The Destiny 2 Tool is read-only."},
    {"Keine Details verfügbar.", "No details available."},
    {"Lokale Änderung gespeichert.", "Local change saved."},
    {"Zu viele lokale Änderungen.", "Too many local changes."},
    {"Kein Loadout ausgewählt.", "No loadout selected."},
    {"Keine Daten für diese Anzeige.", "No data for this view."},
    {"Keine Daten vorhanden.", "No data available."},
    {"Bitte warten", "Please wait"},
    {"PC verbunden, D2 offline", "PC connected, D2 offline"},
    {"PC & D2 verbunden", "PC & D2 connected"},
    {"PC offline", "PC offline"},
    {"verbinde ...", "connecting ..."},
    {"verbinde …", "connecting ..."},
    {"WLAN: nicht verbunden", "Wi-Fi: not connected"},
    {"Gerät gekoppelt", "device paired"},
    {"Kein Server gefunden. IP manuell eintragen.", "No server found. Enter the IP manually."},
    {"O = ZURÜCK   ·   START = SPEICHERN   ·   △ DIAGNOSE", "O = BACK   ·   START = SAVE   ·   △ DIAGNOSTICS"},
    {"O = ZURÜCK  ·  START = SPEICHERN  ·  △ DIAGNOSE", "O = BACK  ·  START = SAVE  ·  △ DIAGNOSTICS"}
};

void ui_set_language(int english) {
    language_english = english == 1;
}

static const char *translate_text(const char *text) {
    if (!text || !language_english) return text;
    for (unsigned int i = 0; i < sizeof(TRANSLATIONS) / sizeof(TRANSLATIONS[0]); i++) {
        if (strcmp(text, TRANSLATIONS[i].de) == 0) return TRANSLATIONS[i].en;
    }
    return text;
}

static const int ATLAS_COUNT = VD_ATLAS_COUNT;

static int atlas_index(const char *name) {
    if (!name) return -1;
    for (int i = 0; i < ATLAS_COUNT; i++) {
        if (strcmp(name, VD_ATLAS_NAMES[i]) == 0) return i;
    }
    if (strcmp(name, "digest") == 0) return 1;
    return -1;
}

#define VD_ITEM_ICON_CACHE 32
static struct {
    char key[28];
    vita2d_texture *texture;
} item_icons[VD_ITEM_ICON_CACHE];
static int item_icon_count = 0;

static vita2d_texture *item_icon_texture(const char *name) {
    for (int i = 0; i < item_icon_count; i++) {
        if (strcmp(item_icons[i].key, name) == 0) return item_icons[i].texture;
    }
    const char *hash = name + 5;
    if (!*hash) return NULL;
    char path[96];
    snprintf(path, sizeof(path), "ux0:data/vitadeck/icons/%s.png", hash);
    vita2d_texture *texture = vita2d_load_PNG_file(path);
    if (!texture) return NULL;
    if (item_icon_count >= VD_ITEM_ICON_CACHE) {
        preview_free(item_icons[0].texture);
        for (int i = 1; i < VD_ITEM_ICON_CACHE; i++) item_icons[i - 1] = item_icons[i];
        item_icon_count = VD_ITEM_ICON_CACHE - 1;
    }
    vd_copy(item_icons[item_icon_count].key, sizeof(item_icons[item_icon_count].key), name);
    item_icons[item_icon_count].texture = texture;
    item_icon_count++;
    return texture;
}

void ui_set_text_scale(float scale) {
    if (scale < 0.8f) scale = 0.8f;
    if (scale > 1.5f) scale = 1.5f;
    text_scale = scale;
}

void ui_init(void) {
    vd_log("vita2d init begin");
    vita2d_init();
    vita2d_set_clear_color(0xFF07080B);
    vd_log("vita2d ready");
    /* Systemschrift der Vita: kein FreeType, keine externe TTF-Datei. */
    font = vita2d_load_default_pvf();
    if (!font) {
        vita2d_system_pvf_config config;
        config.code = SCE_PVF_LANGUAGE_LATIN;
        config.in_font_group = NULL;
        font = vita2d_load_system_pvf(1, &config);
    }
    vd_log("font pvf=%d", font ? 1 : 0);
    atlas = vita2d_load_PNG_file("app0:atlas.png");
    if (atlas) {
        vd_log("atlas %dx%d", vita2d_texture_get_width(atlas), vita2d_texture_get_height(atlas));
    }
    int font_fd = sceIoOpen("app0:font.ttf", SCE_O_RDONLY, 0);
    if (font_fd >= 0) {
        sceIoClose(font_fd);
        ttf = vita2d_load_font_file("app0:font.ttf");
    }
    vd_log("font ttf=%d", ttf ? 1 : 0);
}

#define VD_PREVIEW_CACHE 12
static struct {
    char path[128];
    vita2d_texture *texture;
} previews[VD_PREVIEW_CACHE];
static int preview_count = 0;

/* Verdrängte Texturen werden nur vorgemerkt: die GPU kann sie noch aus dem
 * Kommando-Puffer des laufenden Frames lesen. Abgearbeitet wird die Liste
 * einmal pro Frame in ui_present() (nach dem Swap) mit genau einem Sync.
 * Obergrenze 32 Texturen: Wird sie ueberschritten (oder laeuft ui_present
 * nicht, z. B. in einem Modus ohne Draw), wird sofort gewartet und geleert,
 * damit nichts unbegrenzt gehalten wird und nichts leckt. */
#define VD_DEFERRED_FREE_MAX 32
static vita2d_texture *deferred_free[VD_DEFERRED_FREE_MAX];
static int deferred_free_count = 0;

static void preview_flush_deferred(void) {
    if (deferred_free_count <= 0) return;
    char extra[24];
    snprintf(extra, sizeof(extra), "count=%d", deferred_free_count);
    vd_phase_now_extra("preview-flush", extra);
    vita2d_wait_rendering_done();
    for (int i = 0; i < deferred_free_count; i++) {
        if (deferred_free[i]) vita2d_free_texture(deferred_free[i]);
        deferred_free[i] = NULL;
    }
    deferred_free_count = 0;
}

static void preview_free(vita2d_texture *texture) {
    if (!texture) return;
    if (deferred_free_count >= VD_DEFERRED_FREE_MAX) {
        /* Sicherheitsnetz: einmal inline syncen statt unbegrenzt halten. */
        preview_flush_deferred();
    }
    deferred_free[deferred_free_count++] = texture;
}

static vita2d_texture *preview_texture(const char *path) {
    for (int i = 0; i < preview_count; i++) {
        if (strcmp(previews[i].path, path) == 0) return previews[i].texture;
    }
    vita2d_texture *texture = vita2d_load_PNG_file(path);
    if (!texture) return NULL;
    if (preview_count >= VD_PREVIEW_CACHE) {
        preview_free(previews[0].texture);
        for (int i = 1; i < VD_PREVIEW_CACHE; i++) previews[i - 1] = previews[i];
        preview_count = VD_PREVIEW_CACHE - 1;
    }
    vd_copy(previews[preview_count].path, sizeof(previews[preview_count].path), path);
    previews[preview_count].texture = texture;
    preview_count++;
    vd_log("image loaded %s", path);
    return texture;
}

void ui_clear_previews(const char *prefix) {
    if (!prefix || !prefix[0] || preview_count <= 0) return;
    int matches = 0;
    for (int i = 0; i < preview_count; i++) {
        if (strstr(previews[i].path, prefix)) {
            matches = 1;
            break;
        }
    }
    if (!matches) return;

    int keep = 0;
    for (int i = 0; i < preview_count; i++) {
        if (strstr(previews[i].path, prefix)) {
            preview_free(previews[i].texture);
        } else {
            if (keep != i) previews[keep] = previews[i];
            keep++;
        }
    }
    preview_count = keep;
}

void ui_image(const char *path, float x, float y, float w, float h) {
    if (!path || !*path || w <= 0.0f || h <= 0.0f) return;
    vita2d_texture *texture = preview_texture(path);
    if (!texture) return;
    float width = (float)vita2d_texture_get_width(texture);
    float height = (float)vita2d_texture_get_height(texture);
    if (width <= 0.0f || height <= 0.0f) return;
    float scale = w / width;
    if (h / height < scale) scale = h / height;
    float draw_w = width * scale;
    float draw_h = height * scale;
    vita2d_draw_texture_tint_scale(texture, x + (w - draw_w) * 0.5f, y + (h - draw_h) * 0.5f,
                                   scale, scale, 0xFFFFFFFFu);
}

void ui_image_cover(const char *path, float x, float y, float w, float h) {
    if (!path || !*path || w <= 0.0f || h <= 0.0f) return;
    vita2d_texture *texture = preview_texture(path);
    if (!texture) return;
    float width = (float)vita2d_texture_get_width(texture);
    float height = (float)vita2d_texture_get_height(texture);
    if (width <= 0.0f || height <= 0.0f) return;
    /* Bildformat füllen: skalieren und mittig zuschneiden (über die Ränder). */
    float scale = w / width;
    if (h / height > scale) scale = h / height;
    float draw_w = width * scale;
    float draw_h = height * scale;
    vita2d_draw_texture_tint_scale(texture, x + (w - draw_w) * 0.5f, y + (h - draw_h) * 0.5f,
                                   scale, scale, 0xFFFFFFFFu);
}

void ui_fini(void) {
    preview_flush_deferred();
    vita2d_wait_rendering_done();
    for (int i = 0; i < preview_count; i++) {
        if (previews[i].texture) vita2d_free_texture(previews[i].texture);
        previews[i].texture = NULL;
    }
    preview_count = 0;
    for (int i = 0; i < item_icon_count; i++) {
        if (item_icons[i].texture) vita2d_free_texture(item_icons[i].texture);
        item_icons[i].texture = NULL;
    }
    item_icon_count = 0;
    if (ttf) {
        vita2d_free_font(ttf);
        ttf = NULL;
    }
    if (atlas) {
        vita2d_free_texture(atlas);
        atlas = NULL;
    }
    if (font) {
        vita2d_free_pvf(font);
        font = NULL;
    }
    vita2d_fini();
}

void ui_begin(void) {
    vita2d_start_drawing();
    vita2d_clear_screen();
}

void ui_end_draw(void) {
    vita2d_end_drawing();
}

void ui_present(void) {
    vita2d_swap_buffers();
    /* Einmal pro Frame: jetzt ist der vorherige Frame abgeschlossen, die
     * vorgemerkten Texturen koennen gefahrlos freigegeben werden. */
    preview_flush_deferred();
}

void ui_end(void) {
    ui_end_draw();
    ui_present();
}

void ui_rect(float x, float y, float w, float h, unsigned int color) {
    if (w <= 0.0f || h <= 0.0f) return;
    vita2d_draw_rectangle(x + shift_x, y + shift_y, w, h, color);
}

void ui_round_rect(float x, float y, float w, float h, float radius, unsigned int color) {
    if (w <= 0.0f || h <= 0.0f) return;
    float r = radius;
    if (r > w * 0.5f) r = w * 0.5f;
    if (r > h * 0.5f) r = h * 0.5f;
    if (r <= 1.0f) {
        ui_rect(x, y, w, h, color);
        return;
    }
    unsigned int alpha = (color >> 24) & 0xFF;
    if (alpha < 255) {
        /* Halbtransparente FlÃ¤chen zeilenweise zeichnen, damit sich die
           Ecken nicht doppelt Ã¼berlagern und dunkle RÃ¤nder entstehen. */
        int rows = (int)h;
        int step = rows > 80 ? 4 : 2;
        for (int i = 0; i < rows; i += step) {
            float fy = (float)i;
            float inset = 0.0f;
            if (fy < r) {
                float d = r - fy;
                inset = r - sqrtf(r * r - d * d);
            } else if (fy > h - r) {
                float d = fy - (h - r);
                inset = r - sqrtf(r * r - d * d);
            }
            if (inset < 0.0f) inset = 0.0f;
            float row_h = (i + step <= rows) ? (float)step : (float)(rows - i);
            ui_rect(x + inset, y + fy, w - inset * 2.0f, row_h, color);
        }
        return;
    }
    ui_rect(x + r, y, w - 2.0f * r, h, color);
    ui_rect(x, y + r, w, h - 2.0f * r, color);
    vita2d_draw_fill_circle(x + r + shift_x, y + r + shift_y, r, color);
    vita2d_draw_fill_circle(x + w - r + shift_x, y + r + shift_y, r, color);
    vita2d_draw_fill_circle(x + r + shift_x, y + h - r + shift_y, r, color);
    vita2d_draw_fill_circle(x + w - r + shift_x, y + h - r + shift_y, r, color);
}

void ui_line(float x1, float y1, float x2, float y2, float thickness, unsigned int color) {
    if (thickness <= 1.0f) {
        vita2d_draw_line(x1, y1, x2, y2, color);
        return;
    }
    float dx = x2 - x1;
    float dy = y2 - y1;
    float length = sqrtf(dx * dx + dy * dy);
    if (length < 0.001f) return;
    float nx = -dy / length;
    float ny = dx / length;
    int steps = (int)(thickness);
    if (steps < 1) steps = 1;
    float start = -(thickness - 1.0f) * 0.5f;
    for (int i = 0; i < steps; i++) {
        float offset = start + (float)i;
        vita2d_draw_line(x1 + nx * offset, y1 + ny * offset, x2 + nx * offset, y2 + ny * offset, color);
    }
}

void ui_circle(float x, float y, float radius, unsigned int color) {
    if (radius <= 0.0f) return;
    vita2d_draw_fill_circle(x, y, radius, color);
}

void ui_arc(float cx, float cy, float radius, float start, float end, float thickness, unsigned int color) {
    int segments = 24;
    float step = (end - start) / (float)segments;
    float px = cx + cosf(start) * radius;
    float py = cy + sinf(start) * radius;
    for (int i = 1; i <= segments; i++) {
        float angle = start + step * (float)i;
        float nx = cx + cosf(angle) * radius;
        float ny = cy + sinf(angle) * radius;
        ui_line(px, py, nx, ny, thickness, color);
        px = nx;
        py = ny;
    }
}

void ui_circle_outline(float x, float y, float radius, float thickness, unsigned int color) {
    ui_arc(x, y, radius, 0.0f, VD_PI * 2.0f, thickness, color);
}

void ui_round_outline(float x, float y, float w, float h, float radius, float thickness, unsigned int color) {
    float r = radius;
    if (r > w * 0.5f) r = w * 0.5f;
    if (r > h * 0.5f) r = h * 0.5f;
    ui_line(x + r, y, x + w - r, y, thickness, color);
    ui_line(x + r, y + h, x + w - r, y + h, thickness, color);
    ui_line(x, y + r, x, y + h - r, thickness, color);
    ui_line(x + w, y + r, x + w, y + h - r, thickness, color);
    ui_arc(x + r, y + r, r, VD_PI, VD_PI * 1.5f, thickness, color);
    ui_arc(x + w - r, y + r, r, VD_PI * 1.5f, VD_PI * 2.0f, thickness, color);
    ui_arc(x + w - r, y + h - r, r, 0.0f, VD_PI * 0.5f, thickness, color);
    ui_arc(x + r, y + h - r, r, VD_PI * 0.5f, VD_PI, thickness, color);
}

void ui_poly(const float *points, int count, unsigned int color) {
    if (!points || count < 3) return;
    float min_y = points[1];
    float max_y = points[1];
    for (int i = 1; i < count; i++) {
        float y = points[i * 2 + 1];
        if (y < min_y) min_y = y;
        if (y > max_y) max_y = y;
    }
    int start = (int)floorf(min_y);
    int end = (int)ceilf(max_y);
    for (int y = start; y <= end; y++) {
        float intersections[32];
        int found = 0;
        for (int i = 0; i < count; i++) {
            int next = (i + 1) % count;
            float x1 = points[i * 2];
            float y1 = points[i * 2 + 1];
            float x2 = points[next * 2];
            float y2 = points[next * 2 + 1];
            if ((y1 <= (float)y && y2 > (float)y) || (y2 <= (float)y && y1 > (float)y)) {
                float t = ((float)y - y1) / (y2 - y1);
                if (found < 32) intersections[found++] = x1 + t * (x2 - x1);
            }
        }
        for (int a = 0; a < found; a++) {
            for (int b = a + 1; b < found; b++) {
                if (intersections[b] < intersections[a]) {
                    float temp = intersections[a];
                    intersections[a] = intersections[b];
                    intersections[b] = temp;
                }
            }
        }
        for (int a = 0; a + 1 < found; a += 2) {
            float xa = intersections[a];
            float xb = intersections[a + 1];
            if (xb > xa) ui_rect(xa, (float)y, xb - xa, 1.0f, color);
        }
    }
}

void ui_text(float x, float baseline, float size, unsigned int color, const char *text) {
    if (!text || !*text) return;
    text = translate_text(text);
    if (ttf) {
        unsigned int pixels = (unsigned int)(size * text_scale + 0.5f);
        if (pixels < 8) pixels = 8;
        vita2d_font_draw_text(ttf, (int)(x + shift_x + 0.5f), (int)(baseline + shift_y + 0.5f), color, pixels, text);
        return;
    }
    if (!font) return;
    float scale = (size * text_scale) / VD_PVF_BASE_SIZE;
    if (scale < 0.5f) scale = 0.5f;
    if (scale > 9.0f) scale = 9.0f;
    vita2d_pvf_draw_text(font, (int)(x + shift_x + 0.5f), (int)(baseline + shift_y + 0.5f), color, scale, text);
}

float ui_text_width(float size, const char *text) {
    if (!text || !*text) return 0.0f;
    text = translate_text(text);
    if (ttf) {
        unsigned int pixels = (unsigned int)(size * text_scale + 0.5f);
        if (pixels < 8) pixels = 8;
        return (float)vita2d_font_text_width(ttf, pixels, text);
    }
    if (!font) return 0.0f;
    float scale = (size * text_scale) / VD_PVF_BASE_SIZE;
    if (scale < 0.5f) scale = 0.5f;
    if (scale > 9.0f) scale = 9.0f;
    return (float)vita2d_pvf_text_width(font, scale, text);
}

void ui_text_center(float cx, float baseline, float size, unsigned int color, const char *text) {
    float width = ui_text_width(size, text);
    ui_text(cx - width * 0.5f, baseline, size, color, text);
}

void ui_text_right(float right, float baseline, float size, unsigned int color, const char *text) {
    float width = ui_text_width(size, text);
    ui_text(right - width, baseline, size, color, text);
}

static int utf8_char_length(unsigned char c) {
    if ((c & 0x80) == 0) return 1;
    if ((c & 0xE0) == 0xC0) return 2;
    if ((c & 0xF0) == 0xE0) return 3;
    if ((c & 0xF8) == 0xF0) return 4;
    return 1;
}

void ui_text_fit(char *out, size_t out_size, const char *text, float size, float max_width) {
    if (!out || out_size == 0) return;
    out[0] = '\0';
    if (!text) return;
    if (ui_text_width(size, text) <= max_width) {
        vd_copy(out, out_size, text);
        return;
    }

    char temp[256];
    vd_copy(temp, sizeof(temp), text);
    size_t offsets[256];
    int chars = 0;
    size_t length = strlen(temp);
    for (size_t i = 0; i < length && chars < 255; ) {
        offsets[chars++] = i;
        i += (size_t)utf8_char_length((unsigned char)temp[i]);
    }
    offsets[chars] = length;
    if (chars == 0) {
        vd_copy(out, out_size, "...");
        return;
    }

    int low = 0;
    int high = chars;
    char candidate[260];
    while (low < high) {
        int mid = (low + high + 1) / 2;
        temp[offsets[mid]] = '\0';
        snprintf(candidate, sizeof(candidate), "%s...", temp);
        if (ui_text_width(size, candidate) <= max_width) {
            low = mid;
        } else {
            high = mid - 1;
        }
    }
    temp[offsets[low]] = '\0';
    if (low == 0) {
        vd_copy(out, out_size, "...");
    } else {
        snprintf(out, out_size, "%s...", temp);
    }
}

void ui_text_wrap2(char *line1, size_t line1_size, char *line2, size_t line2_size,
                   const char *text, float size, float max_width) {
    if (!line1 || line1_size == 0 || !line2 || line2_size == 0) return;
    line1[0] = '\0';
    line2[0] = '\0';
    if (!text || !text[0]) return;
    if (ui_text_width(size, text) <= max_width) {
        vd_copy(line1, line1_size, text);
        return;
    }

    char temp[256];
    vd_copy(temp, sizeof(temp), text);
    for (int i = (int)strlen(temp) - 1; i > 0; i--) {
        if (temp[i] != ' ') continue;
        temp[i] = '\0';
        const char *rest = temp + i + 1;
        if (rest[0] && ui_text_width(size, temp) <= max_width) {
            ui_text_fit(line1, line1_size, temp, size, max_width);
            ui_text_fit(line2, line2_size, rest, size, max_width);
            return;
        }
        temp[i] = ' ';
    }
    ui_text_fit(line1, line1_size, text, size, max_width);
}

void ui_spinner(float cx, float cy, float radius, float angle, unsigned int color) {
    ui_arc(cx, cy, radius, angle, angle + VD_PI * 1.35f, 3.0f, color);
}

void ui_background(VdColor bg, VdColor panel, VdColor accent) {
    int bands = 68;
    float height = 544.0f / (float)bands;
    for (int i = 0; i < bands; i++) {
        int mix = i * 150 / bands;
        VdColor color = vd_mix(panel, bg, mix);
        ui_rect(0.0f, height * (float)i, 960.0f, height + 1.0f, vd_rgba(color, 255));
    }
    for (int i = 0; i < 16; i++) {
        float radius = 120.0f + (float)i * 42.0f;
        ui_circle(80.0f, -30.0f, radius, vd_rgba(accent, 3 + (15 - i) / 3));
    }
    unsigned int grid = vd_rgba(vd_mix(panel, (VdColor){255, 255, 255, 255}, 30), 18);
    for (int x = 0; x <= 960; x += 64) {
        ui_line((float)x, 54.0f, (float)x, 544.0f, 1.0f, grid);
    }
    for (int y = 58; y <= 544; y += 64) {
        ui_line(0.0f, (float)y, 960.0f, (float)y, 1.0f, grid);
    }
    ui_rect(0.0f, 0.0f, 960.0f, 1.0f, vd_rgba(accent, 45));
}

static void draw_poly_icon(const char *name, float ox, float oy, float s, unsigned int color) {
    (void)name;
    (void)ox;
    (void)oy;
    (void)s;
    (void)color;
}

void ui_icon(const char *name, float ox, float oy, float size, unsigned int color) {
    if (!name) name = "bolt";
    if (size <= 0.0f) return;
    if (strncmp(name, "item:", 5) == 0) {
        vita2d_texture *texture = item_icon_texture(name);
        if (texture) {
            float width = (float)vita2d_texture_get_width(texture);
            float height = (float)vita2d_texture_get_height(texture);
            if (width > 0.0f && height > 0.0f) {
                float scale = size / (width > height ? width : height);
                float draw_w = width * scale;
                float draw_h = height * scale;
                vita2d_draw_texture_tint_scale(texture, ox + (size - draw_w) * 0.5f,
                                               oy + (size - draw_h) * 0.5f,
                                               scale, scale, 0xFFFFFFFFu);
                return;
            }
        }
        name = "weapon";
    }
    int atlas_slot = atlas_index(name);
    if (atlas && atlas_slot >= 0) {
        float tex_x = (float)(atlas_slot % VD_ATLAS_COLUMNS) * 64.0f;
        float tex_y = (float)(atlas_slot / VD_ATLAS_COLUMNS) * 64.0f;
        float scale = size / 64.0f;
        unsigned int tint = atlas_slot < VD_ATLAS_BUILTIN ? color : 0xFFFFFFFFu;
        vita2d_draw_texture_tint_part_scale(atlas, ox, oy, tex_x, tex_y, 64.0f, 64.0f,
                                            scale, scale, tint);
        return;
    }
    float s = size / 24.0f;
    float thick = size * 0.075f;
    if (thick < 1.4f) thick = 1.4f;

#define X(v) (ox + (v) * s)
#define Y(v) (oy + (v) * s)

    if (strcmp(name, "postmaster") == 0 || strcmp(name, "digest") == 0) {
        ui_round_outline(X(3), Y(5), X(18) - X(3), Y(14) - Y(5), 2.0f * s, thick, color);
        ui_line(X(4), Y(9), X(12), Y(15), thick, color);
        ui_line(X(20), Y(9), X(12), Y(15), thick, color);
        if (strcmp(name, "digest") == 0) {
            const float arrow[] = { X(14), Y(9), X(22), Y(12), X(14), Y(15) };
            ui_poly(arrow, 3, color);
        }
    } else if (strcmp(name, "vault") == 0) {
        ui_round_outline(X(3), Y(4), X(18) - X(3), Y(17) - Y(4), 2.0f * s, thick, color);
        ui_line(X(9), Y(8), X(9), Y(17), thick * 0.8f, color);
        ui_line(X(15), Y(8), X(15), Y(17), thick * 0.8f, color);
        ui_line(X(9), Y(12.5f), X(15), Y(12.5f), thick * 0.8f, color);
    } else if (strcmp(name, "star") == 0) {
        float points[20];
        for (int i = 0; i < 10; i++) {
            float angle = -VD_PI * 0.5f + (float)i * VD_PI / 5.0f;
            float radius = (i % 2 == 0) ? 9.5f : 4.0f;
            points[i * 2] = X(12.0f + cosf(angle) * radius);
            points[i * 2 + 1] = Y(12.0f + sinf(angle) * radius);
        }
        ui_poly(points, 10, color);
    } else if (strcmp(name, "calendar") == 0) {
        ui_round_outline(X(3), Y(5), X(18) - X(3), Y(16) - Y(5), 2.0f * s, thick, color);
        /* Kopfleiste: Hoehe als Vielfaches von s, nicht als absolute Y-Koordinate. */
        ui_rect(X(3), Y(5), X(18) - X(3), 4.0f * s, color);
        ui_line(X(7), Y(2), X(7), Y(7), thick, color);
        ui_line(X(17), Y(2), X(17), Y(7), thick, color);
        ui_circle(X(7.5f), Y(12.5f), 1.1f * s, color);
        ui_circle(X(12.0f), Y(12.5f), 1.1f * s, color);
        ui_circle(X(16.5f), Y(12.5f), 1.1f * s, color);
        ui_circle(X(7.5f), Y(16.5f), 1.1f * s, color);
        ui_circle(X(12.0f), Y(16.5f), 1.1f * s, color);
    } else if (strcmp(name, "xur") == 0) {
        ui_circle_outline(X(12), Y(12), 9.0f * s, thick, color);
        ui_text_center(X(12), Y(16.2f), size * 0.55f, color, "?");
    } else if (strcmp(name, "flag") == 0) {
        ui_line(X(6), Y(3), X(6), Y(21), thick, color);
        const float flag[] = { X(8), Y(4), X(20), Y(4), X(17), Y(8.5f), X(20), Y(13), X(8), Y(13) };
        ui_poly(flag, 5, color);
    } else if (strcmp(name, "loadout") == 0) {
        ui_line(X(3), Y(6.5f), X(21), Y(6.5f), thick * 0.8f, color);
        ui_line(X(3), Y(12), X(21), Y(12), thick * 0.8f, color);
        ui_line(X(3), Y(17.5f), X(21), Y(17.5f), thick * 0.8f, color);
        ui_circle(X(7), Y(6.5f), 2.4f * s, color);
        ui_circle(X(15), Y(12), 2.4f * s, color);
        ui_circle(X(10), Y(17.5f), 2.4f * s, color);
    } else if (strcmp(name, "grid") == 0) {
        ui_round_rect(X(3), Y(3), 8.0f * s, 8.0f * s, 1.4f * s, color);
        ui_round_rect(X(13), Y(3), 8.0f * s, 8.0f * s, 1.4f * s, color);
        ui_round_rect(X(3), Y(13), 8.0f * s, 8.0f * s, 1.4f * s, color);
        ui_round_rect(X(13), Y(13), 8.0f * s, 8.0f * s, 1.4f * s, color);
    } else if (strcmp(name, "overlay") == 0) {
        ui_round_outline(X(3), Y(3), 13.0f * s, 13.0f * s, 2.0f * s, thick, color);
        ui_round_outline(X(8), Y(8), 13.0f * s, 13.0f * s, 2.0f * s, thick, color);
    } else if (strcmp(name, "refresh") == 0) {
        ui_arc(X(12), Y(12), 8.5f * s, -VD_PI * 0.15f, VD_PI * 1.35f, thick, color);
        const float arrow[] = { X(19), Y(5), X(20.5f), Y(11), X(14.5f), Y(8.5f) };
        ui_poly(arrow, 3, color);
    } else if (strcmp(name, "pulse") == 0) {
        float points[] = {
            X(2), Y(12), X(6), Y(12), X(8.5f), Y(5), X(12), Y(19), X(15), Y(9),
            X(17.5f), Y(12), X(22), Y(12)
        };
        for (int i = 0; i + 3 < 14; i += 2) {
            ui_line(points[i], points[i + 1], points[i + 2], points[i + 3], thick, color);
        }
    } else if (strcmp(name, "build") == 0) {
        ui_line(X(4), Y(20), X(14), Y(10), thick, color);
        ui_circle_outline(X(16.5f), Y(7.5f), 4.5f * s, thick, color);
        ui_line(X(19), Y(5), X(21), Y(3), thick, color);
    } else if (strcmp(name, "back") == 0) {
        ui_line(X(15), Y(5), X(8), Y(12), thick, color);
        ui_line(X(8), Y(12), X(15), Y(19), thick, color);
    } else if (strcmp(name, "collection") == 0) {
        ui_round_rect(X(4), Y(4), 16.0f * s, 4.2f * s, 1.0f * s, color);
        ui_round_rect(X(4), Y(10), 16.0f * s, 4.2f * s, 1.0f * s, color);
        ui_round_rect(X(4), Y(16), 16.0f * s, 4.2f * s, 1.0f * s, color);
    } else if (strcmp(name, "vendor") == 0) {
        ui_round_rect(X(3), Y(4), 18.0f * s, 5.0f * s, 1.2f * s, color);
        ui_round_outline(X(4), Y(9), 16.0f * s, 11.0f * s, 1.2f * s, thick, color);
        ui_line(X(4), Y(13), X(20), Y(13), thick * 0.7f, color);
        ui_rect(X(10), Y(15), 4.0f * s, 5.0f * s, color);
    } else if (strcmp(name, "week") == 0) {
        ui_round_outline(X(3), Y(4), 18.0f * s, 17.0f * s, 2.0f * s, thick, color);
        ui_line(X(3), Y(9), X(21), Y(9), thick * 0.7f, color);
        for (int row = 0; row < 3; row++) {
            for (int col = 0; col < 3; col++) {
                ui_circle(X(8.0f + col * 4.0f), Y(12.5f + row * 3.0f), 1.0f * s, color);
            }
        }
    } else if (strcmp(name, "settings") == 0) {
        ui_circle_outline(X(12), Y(12), 7.0f * s, thick, color);
        for (int i = 0; i < 8; i++) {
            float angle = (float)i * VD_PI * 0.25f;
            ui_line(X(12 + cosf(angle) * 8.2f), Y(12 + sinf(angle) * 8.2f),
                    X(12 + cosf(angle) * 10.5f), Y(12 + sinf(angle) * 10.5f), thick, color);
        }
    } else if (strcmp(name, "check") == 0) {
        ui_line(X(4), Y(12), X(9.5f), Y(18), thick + 1.0f, color);
        ui_line(X(9.5f), Y(18), X(20), Y(5), thick + 1.0f, color);
    } else {
        /* Neutrales Plus statt des alten Blitz-Polygons. Das Polygon lÃ¶ste
           auf Vita3K/Hardware einen GXM-Fehler beim Zeichnen leerer Tasten aus. */
        ui_line(X(12), Y(4), X(12), Y(20), thick, color);
        ui_line(X(4), Y(12), X(20), Y(12), thick, color);
        draw_poly_icon(name, ox, oy, size, color);
    }

#undef X
#undef Y
}
