#include <ctype.h>
#include <math.h>
#include <setjmp.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <time.h>

#include <png.h>
#include <psp2/ctrl.h>
#include <psp2/touch.h>
#include <psp2/power.h>
#include <psp2/ime_dialog.h>
#include <psp2/sysmodule.h>
#include <psp2/kernel/threadmgr.h>
#include <psp2/kernel/processmgr.h>
#include <psp2/kernel/sysmem.h>
#include <psp2/io/fcntl.h>
#include <psp2/io/stat.h>
#include <psp2/io/dirent.h>
#include <vita2d.h>

#include "app.h"
#include "http.h"
#include "icons.h"
#include "version.h"
#include "json.h"
#include "parse.h"
#include "qr.h"
#include "settings.h"
#include "ui.h"
#include "util.h"

#define SCREEN_W 960.0f
#define SCREEN_H 544.0f
#define HEADER_H 52.0f
#define GRID_X 19.0f
#define GRID_Y 58.0f
#define TILE_W 223.0f
#define TILE_H 192.0f
#define TILE_GAP 10.0f
#define FOOTER_Y 462.0f

#define SETTINGS_X 90.0f
#define SETTINGS_Y 58.0f
#define SETTINGS_W 780.0f
#define SETTINGS_H 456.0f
#define FIELD_X 120.0f
#define FIELD_W 720.0f
#define FIELD_H 50.0f
#define FIELD_Y0 158.0f
#define FIELD_GAP 60.0f

#define KEYPAD_X 300.0f
#define KEYPAD_Y 62.0f
#define KEYPAD_W 360.0f
#define KEYPAD_H 452.0f
#define KEY_X 320.0f
#define KEY_Y 172.0f
#define KEY_W 100.0f
#define KEY_H 54.0f
#define KEY_GAP 8.0f

#define MAX_JSON_TOKENS 8192
#define QR_PREVIEW_W 320
#define QR_PREVIEW_H 240

/* Remote-Eingaben kommen aus dem Status-Request des Workers. Zwei Antworten
 * koennen in kurzer Folge eintreffen (z. B. DOWN, 500 ms spaeter SELECT),
 * bevor der UI-Thread den einen shared.status-Slot liest. Ein einzelner Slot
 * verschluckt dann die aeltere Eingabe. Deshalb ein kleiner Ringpuffer:
 * der Worker schreibt jede neue remote_id hinein, die UI leert ihn pro Frame. */
#define VD_REMOTE_QUEUE_MAX 8
typedef struct {
    long long id;
    long long at;
    long long server_time;
    int buttons;
    int touch;
    int touch_x;
    int touch_y;
} VdRemoteInput;

typedef struct {
    VdSettings settings;
    VdConfig config;
    VdStatus status;
    VdRemoteInput remote_queue[VD_REMOTE_QUEUE_MAX];
    int remote_read;
    int remote_write;
    int remote_count;
    int remote_dropped;
    /* Bridge-Zeit, ab der Remote-Eingaben angenommen werden. Wird beim
     * ersten Status nach dem App-Start gesetzt; aeltere Eintraege stammen
     * aus der Queue einer vorherigen Sitzung und werden verworfen. */
    long long remote_min_at;
    int config_ready;
    int status_ready;
    int online;
    int connected;
    int connecting;
    char last_error[192];
    char toast[VD_MAX_TOAST];
    uint64_t toast_until;
    uint64_t status_at;
    int latency_ms;
    int action_pending;
    char action_id[VD_MAX_BUTTON_ID];
    char row_op[24];
    char row_target[160];
    char row_label[64];
    long long action_started_at;
    int action_total;
    int last_action_ok;
    uint64_t last_action_at;
    char last_action_text[128];
    int discovering;
    int discovery_count;
    VdDiscover discovery[VD_MAX_DISCOVER];
    int version;
} Shared;

static Shared shared;
static SceUID mutex = -1;
static volatile int running = 1;
/* Request-Watchdog: Zeitpunkt/Kind des laufenden Status-/Config-Requests. */
static volatile uint64_t worker_request_at = 0;
static volatile int worker_request_active = 0;
static volatile int worker_request_kind = 0; /* 0=status, 1=config */
static SceUID worker_watchdog = -1;
static volatile int req_config = 0;
static volatile int req_status = 0;
static volatile int req_action = 0;
static volatile int req_row_action = 0;
static volatile int req_discover = 0;
static volatile int req_cancel = 0;
static volatile int req_log = 0;
static volatile int req_device_remove = 0;
static char device_remove_id[24];
static volatile int req_deck_move = 0;
static int deck_move_page = 0;
static int deck_move_from = 0;
static int deck_move_to = 0;
static volatile int req_deck_page = 0;
static int deck_page_index = 0;
static int deck_page_op = 0;
static int deck_page_to = 0;
static char deck_page_name[24];
static int move_page = -1;
static int move_from = -1;
static JsonDoc json_doc;
static char http_body[VD_HTTP_BODY_MAX];

static VdSettings view_settings;
static VdConfig view_config;
static VdStatus view_status;
static int view_config_ready = 0;
static int view_status_ready = 0;
static int view_online = 0;
static int view_connected = 0;
static int view_connecting = 0;
static int view_action_pending = 0;
static long long view_action_started_at = 0;
static uint64_t last_action_poll = 0;
static int last_action_current = -1;
static uint64_t last_power_tick = 0;
static volatile int screenshot_upload_pending = 0;
static volatile int screenshot_upload_retry = 0;
static uint64_t screenshot_retry_at = 0;
static volatile int req_screenshot_upload = 0;
static volatile int screenshot_upload_thread_run = 1;
static void upload_screenshot_worker(const VdSettings *settings);
static int screenshot_upload_thread(SceSize args, void *argp);
static long long last_screenshot_request = 0;
static long long last_screenshot_clear = 0;
static long long last_log_request = 0;
static long long last_remote_id = 0;
static long long last_remote_at = 0;
static int log_uploaded = 0;
static uint64_t view_status_at = 0;
static int view_latency = 0;
static char view_error[192];
static int view_last_action_ok = 0;
static uint64_t view_last_action_at = 0;
static char view_last_action_text[128];
static int view_discovering = 0;
static int view_discovery_count = 0;
static VdDiscover view_discovery[VD_MAX_DISCOVER];
static int seen_version = -1;

/* Schriftgroesse ist ein reines Laufzeit-Setting: uiScale vom PC wird nur
 * beim ersten Status uebernommen, lokale Aenderungen gelten bis zum Neustart. */
static int runtime_font_percent = 100;
static int text_scale_override = 0;
static int pc_ui_scale_applied = 0;
static void set_runtime_text_scale(int percent, const char *source);

static int screen_settings = 0;
static VdSettings draft;
static int edit_index = 0;
static int keypad_open = 0;
static int keypad_field = 0;
static int keypad_focus = 0;
static char keypad_buffer[32];

static int selected_page = 0;
static int selected_button = 0;
static int pages_open = 0;

#define VD_PALETTE_MAX 160
typedef struct {
    int kind;
    int page;
    int button;
    int view;
    int action;
    char label[64];
    char hint[48];
} VdPaletteItem;
static VdPaletteItem palette_items[VD_PALETTE_MAX];
static VdPaletteItem palette_recent[5];
static int palette_recent_count = 0;
static int palette_item_count = 0;
static int palette_order[VD_PALETTE_MAX];
static int palette_result_count = 0;
static int palette_selected = 0;
static int palette_first = 0;
static int palette_filter = 0;
static char palette_query[64];
static SceWChar16 palette_ime_buffer[64];
static SceWChar16 palette_ime_title[32];
static int palette_keys_open = 0;
static int palette_key_focus = 0;
static int gallery_open = 0;
/* Nach dem Galerie-Schliessen einmal bg-load/bg-loaded und
 * gallery-close-drawn markieren: zeigt, ob das Clearing oder das
 * anschliessende Deck-Zeichnen haengt. */
static int gallery_close_probe = 0;
static int gallery_index = 0;
static int gallery_count = 0;
static int gallery_marked_count = 0;
static uint64_t gallery_clear_at = 0;
static char gallery_names[24][48];
static unsigned int gallery_sizes[24];
static long long gallery_stamps[24];
static unsigned char gallery_marked[24];
static char gallery_favorites[24][48];
static int gallery_favorite_count = 0;
static int gallery_sort_mode = 0;
static int gallery_slideshow = 0;
static uint64_t gallery_slide_at = 0;
static char recent_actions[3][56];
static int recent_action_count = 0;
typedef struct {
    float x, y, w, h;
} VdTileRect;
static VdTileRect tile_layout[VD_BUTTONS_PER_PAGE];
static int tile_layout_page = -1;
static int pressed_page = -1;
static int pressed_button = -1;
static uint64_t pressed_until = 0;
static int settings_selected_server = -1;
static int detail_view = -1;
static int detail_scroll = 0;
static int detail_row = 0;
static int detail_stack[6];
static int detail_stack_depth = 0;
static int detail_filter = 0;
static int detail_sort = 0;
static char detail_search[48];
static int detail_row_visible(int index);
static long long last_page_request_at = 0;
static int detail_visible_rows(void);
static void detail_move_filtered(int direction);
static long long state_boot_epoch = 0;
static unsigned int state_shot_seq = 0;
static int state_shot_page = -1;
static int detail_can_apply = 0;
static char detail_loadout_id[VD_MAX_TARGET];
static char detail_button_id[VD_MAX_BUTTON_ID];
static int confirm_page = -1;
static int confirm_button = -1;
static uint64_t confirm_at = 0;
static int context_page = -1;
static int context_button = -1;
static int context_index = 0;
static VdButton action_queue[3];
static int action_queue_count = 0;
static VdButton offline_queue[8];
static unsigned char offline_queue_attempts[8];
static int offline_queue_count = 0;
static VdButton offline_inflight;
static int offline_inflight_active = 0;
static int offline_inflight_attempts = 0;
static uint64_t offline_retry_at = 0;
static void offline_flush(void);
static void offline_note_failure(const char *id);
static void offline_note_success(const char *id);
static void ui_toast(const char *message);
static void lock_shared(void);
static void unlock_shared(void);
static void bump_version(void);
static void close_context(void);

#define VD_MAX_OVERRIDES 16
typedef struct {
    char id[VD_MAX_BUTTON_ID];
    char label[VD_MAX_LABEL];
    char sub[VD_MAX_SUB];
    char icon[24];
    VdColor color;
    int has_icon;
    int has_color;
    int hidden;
} VdOverride;
static VdOverride overrides[VD_MAX_OVERRIDES];
static int override_count = 0;
static int quick_edit_open = 0;
static int quick_edit_page = -1;
static int quick_edit_button = -1;
static int quick_edit_field = 0;
static char quick_edit_buffer[VD_MAX_SUB];
static char quick_edit_original[VD_MAX_SUB];
static size_t quick_edit_cursor = 0;
static int quick_edit_shift = 1;
static int qr_scan_requested = 0;

static void overrides_load(void) {
    override_count = 0;
    int fd = sceIoOpen("ux0:data/vitadeck/overrides.txt", SCE_O_RDONLY, 0);
    if (fd < 0) return;
    char buffer[16384];
    int length = sceIoRead(fd, buffer, sizeof(buffer) - 1);
    sceIoClose(fd);
    if (length <= 0) return;
    buffer[length] = '\0';
    char *line = buffer;
    while (line && *line && override_count < VD_MAX_OVERRIDES) {
        char *next = strchr(line, '\n');
        if (next) *next = '\0';
        char *cols[6];
        int col_count = 0;
        char *token = strtok(line, "\t");
        while (token && col_count < 6) {
            cols[col_count++] = token;
            token = strtok(NULL, "\t");
        }
        if (col_count >= 1 && cols[0][0]) {
            VdOverride *entry = &overrides[override_count++];
            memset(entry, 0, sizeof(*entry));
            vd_copy(entry->id, sizeof(entry->id), cols[0]);
            if (col_count >= 2) vd_copy(entry->label, sizeof(entry->label), cols[1]);
            if (col_count >= 3) vd_copy(entry->sub, sizeof(entry->sub), cols[2]);
            if (col_count >= 4 && cols[3][0]) {
                vd_copy(entry->icon, sizeof(entry->icon), cols[3]);
                entry->has_icon = 1;
            }
            if (col_count >= 5 && strlen(cols[4]) >= 6) {
                entry->color = vd_color_hex(cols[4], (VdColor){255, 70, 85, 255});
                entry->has_color = 1;
            }
            if (col_count >= 6) entry->hidden = vd_parse_int(cols[5], 0) ? 1 : 0;
        }
        line = next ? next + 1 : NULL;
    }
}

static void overrides_save(void) {
    sceIoMkdir("ux0:data/vitadeck", 0777);
    int fd = sceIoOpen("ux0:data/vitadeck/overrides.txt", SCE_O_WRONLY | SCE_O_CREAT | SCE_O_TRUNC, 0777);
    if (fd < 0) return;
    char buffer[16384];
    size_t used = 0;
    for (int i = 0; i < override_count; i++) {
        int written = snprintf(buffer + used, sizeof(buffer) - used, "%s\t%s\t%s\t%s\t%02X%02X%02X\t%d\n",
                               overrides[i].id, overrides[i].label, overrides[i].sub,
                               overrides[i].has_icon ? overrides[i].icon : "",
                               overrides[i].color.r, overrides[i].color.g, overrides[i].color.b,
                               overrides[i].hidden);
        if (written <= 0 || used + (size_t)written >= sizeof(buffer)) break;
        used += (size_t)written;
    }
    if (used > 0) sceIoWrite(fd, buffer, (SceSize)used);
    sceIoClose(fd);
}

static void overrides_apply(VdConfig *config) {
    if (!config) return;
    for (int p = 0; p < config->page_count; p++) {
        for (int b = 0; b < VD_BUTTONS_PER_PAGE; b++) {
            VdButton *button = &config->pages[p].buttons[b];
            for (int i = 0; i < override_count; i++) {
                if (vd_streq(button->id, overrides[i].id)) {
                    vd_copy(button->label, sizeof(button->label), overrides[i].label);
                    vd_copy(button->sub, sizeof(button->sub), overrides[i].sub);
                    if (overrides[i].has_icon) vd_copy(button->icon, sizeof(button->icon), overrides[i].icon);
                    if (overrides[i].has_color) button->color = overrides[i].color;
                    button->hidden = overrides[i].hidden;
                    break;
                }
            }
        }
    }
}

static VdOverride *override_for(const char *id) {
    for (int i = 0; i < override_count; i++) {
        if (vd_streq(overrides[i].id, id)) return &overrides[i];
    }
    return NULL;
}

static int edit_more_open = 0;
static int edit_more_index = 0;
static int edit_more_page = -1;
static int edit_more_button = -1;
static VdOverride last_override;
static int last_override_valid = 0;

static void override_snapshot(const char *id) {
    memset(&last_override, 0, sizeof(last_override));
    last_override_valid = 0;
    VdOverride *entry = override_for(id);
    if (entry) {
        last_override = *entry;
        last_override_valid = 1;
    } else {
        vd_copy(last_override.id, sizeof(last_override.id), id);
    }
}

static VdOverride *override_ensure(const VdButton *button) {
    VdOverride *entry = override_for(button->id);
    if (entry) return entry;
    if (override_count >= VD_MAX_OVERRIDES) {
        ui_toast("Zu viele lokale Änderungen.");
        return NULL;
    }
    entry = &overrides[override_count++];
    memset(entry, 0, sizeof(*entry));
    vd_copy(entry->id, sizeof(entry->id), button->id);
    vd_copy(entry->label, sizeof(entry->label), button->label);
    vd_copy(entry->sub, sizeof(entry->sub), button->sub);
    return entry;
}

static void override_remove(const char *id) {
    for (int i = 0; i < override_count; i++) {
        if (vd_streq(overrides[i].id, id)) {
            for (int j = i + 1; j < override_count; j++) overrides[j - 1] = overrides[j];
            override_count--;
            return;
        }
    }
}

static void override_restore(void) {
    if (!last_override.id[0]) return;
    override_remove(last_override.id);
    if (last_override_valid && override_count < VD_MAX_OVERRIDES) {
        overrides[override_count++] = last_override;
    }
    overrides_save();
    overrides_apply(&view_config);
    lock_shared();
    bump_version();
    unlock_shared();
}

static const char *EDIT_ICONS[] = {
    "bolt", "postmaster", "vault", "star", "calendar", "xur", "flag", "loadout",
    "grid", "overlay", "refresh", "pulse", "build", "back", "collection", "vendor",
    "week", "settings", "check", "weapon", "armor", "engram", "material"
};
static const int EDIT_ICON_COUNT = (int)(sizeof(EDIT_ICONS) / sizeof(EDIT_ICONS[0]));
static const char *EDIT_COLORS[] = {
    "#e11b22", "#f3c66a", "#7cc7ff", "#b58cff", "#5fe0a0", "#f29b6b", "#67e0a3", "#8d9ab2"
};
static const int EDIT_COLOR_COUNT = (int)(sizeof(EDIT_COLORS) / sizeof(EDIT_COLORS[0]));

static void edit_more_close(void) {
    edit_more_open = 0;
    edit_more_page = -1;
    edit_more_button = -1;
    edit_more_index = 0;
}

static void edit_more_apply(VdButton *button) {
    (void)button;
    overrides_save();
    overrides_apply(&view_config);
    lock_shared();
    bump_version();
    unlock_shared();
}

static void edit_more_action(int index) {
    if (edit_more_page < 0 || edit_more_button < 0) return;
    if (edit_more_page >= view_config.page_count) return;
    VdButton *button = &view_config.pages[edit_more_page].buttons[edit_more_button];
    override_snapshot(button->id);
    if (index == 0) {
        VdOverride *entry = override_ensure(button);
        if (!entry) return;
        int current = -1;
        for (int i = 0; i < EDIT_ICON_COUNT; i++) {
            if (vd_streq(entry->has_icon ? entry->icon : button->icon, EDIT_ICONS[i])) {
                current = i;
                break;
            }
        }
        int next = current < 0 ? 0 : (current + 1) % EDIT_ICON_COUNT;
        vd_copy(entry->icon, sizeof(entry->icon), EDIT_ICONS[next]);
        entry->has_icon = 1;
        edit_more_apply(button);
        ui_toast("Icon geändert.");
    } else if (index == 1) {
        VdOverride *entry = override_ensure(button);
        if (!entry) return;
        VdColor current = entry->has_color ? entry->color : button->color;
        int next = 0;
        for (int i = 0; i < EDIT_COLOR_COUNT; i++) {
            VdColor candidate = vd_color_hex(EDIT_COLORS[i], current);
            if (candidate.r == current.r && candidate.g == current.g && candidate.b == current.b) {
                next = (i + 1) % EDIT_COLOR_COUNT;
                break;
            }
        }
        entry->color = vd_color_hex(EDIT_COLORS[next], current);
        entry->has_color = 1;
        edit_more_apply(button);
        ui_toast("Farbe geändert.");
    } else if (index == 2) {
        VdOverride *entry = override_ensure(button);
        if (!entry) return;
        entry->hidden = !entry->hidden;
        edit_more_apply(button);
        ui_toast(entry->hidden ? "Taste lokal ausgeblendet." : "Taste wieder sichtbar.");
    } else if (index == 3) {
        override_remove(button->id);
        overrides_save();
        overrides_apply(&view_config);
        lock_shared();
        bump_version();
        unlock_shared();
        ui_toast("Lokale Änderungen zurückgesetzt.");
    } else if (index == 4) {
        override_restore();
        ui_toast("Letzte Änderung rückgängig gemacht.");
    } else {
        edit_more_close();
        return;
    }
    edit_more_close();
}

static void quick_edit_store(void) {
    if (quick_edit_page < 0 || quick_edit_button < 0) return;
    const VdButton *button = &view_config.pages[quick_edit_page].buttons[quick_edit_button];
    override_snapshot(button->id);
    VdOverride *entry = override_for(button->id);
    if (!entry) {
        if (override_count >= VD_MAX_OVERRIDES) {
            ui_toast("Zu viele lokale Änderungen.");
            return;
        }
        entry = &overrides[override_count++];
        memset(entry, 0, sizeof(*entry));
        vd_copy(entry->id, sizeof(entry->id), button->id);
        vd_copy(entry->label, sizeof(entry->label), button->label);
        vd_copy(entry->sub, sizeof(entry->sub), button->sub);
    }
    if (quick_edit_field == 0) {
        vd_copy(entry->label, sizeof(entry->label), quick_edit_buffer);
    } else {
        vd_copy(entry->sub, sizeof(entry->sub), quick_edit_buffer);
    }
    overrides_save();
    overrides_apply(&view_config);
    lock_shared();
    bump_version();
    unlock_shared();
    ui_toast("Lokale Änderung gespeichert.");
}

static void quick_edit_open_for(int page, int button, int field) {
    if (page < 0 || page >= view_config.page_count) return;
    if (button < 0 || button >= VD_BUTTONS_PER_PAGE) return;
    quick_edit_page = page;
    quick_edit_button = button;
    quick_edit_field = field;
    const VdButton *target = &view_config.pages[page].buttons[button];
    vd_copy(quick_edit_buffer, sizeof(quick_edit_buffer), field == 0 ? target->label : target->sub);
    vd_copy(quick_edit_original, sizeof(quick_edit_original), quick_edit_buffer);
    quick_edit_cursor = strlen(quick_edit_buffer);
    quick_edit_shift = 1;
    quick_edit_open = 1;
    close_context();
}

static void activate_button(int page_index, int button_index);
static int open_loadout_detail(const VdButton *button);
static void close_context(void);
static void ui_toast(const char *message);
static void lock_shared(void);
static void bump_version(void);
static void open_settings(void);
static void palette_open_with_query(const char *query);
static void palette_close(void);
static void palette_ime_poll(void);
static int palette_keys_touch(float tx, float ty);

static char toast_text[VD_MAX_TOAST];
static char toast_history[8][80];
static int toast_history_count = 0;
static int toast_history_open = 0;
static uint64_t toast_until = 0;
static char wifi_ip[64];

static uint64_t last_auto_refresh = 0;
static uint64_t reconnect_delay_ms = 12000;
static int reconnect_attempts = 0;
static uint64_t last_watchdog_at = 0;
static volatile uint64_t last_input_at = 0;
static int screen_dimmed = 0;
static unsigned int fps_frames = 0;
static uint64_t fps_at = 0;
static int fps_value = 0;
static uint64_t last_network_check = 0;
static char last_network_ip[64];
static char last_activity_key[24];
static int stream_capture = 0;
static int touch_down = 0;
static uint64_t select_hold_at = 0;
static int select_hold_used = 0;
static unsigned int prev_buttons = 0;
static unsigned int last_raw_buttons = 0;
static unsigned int last_pressed_buttons = 0;
static uint64_t page_flash_until = 0;
static float spinner_angle = 0.0f;
static int capture_pending = 0;
static int diagnostic_open = 0;
static uint64_t page_fade_at = 0;
static uint64_t splash_at = 0;
static int palette_open = 0;
static int palette_ime_open = 0;
static int palette_ime_ready = 0;
static int page_ime_open = 0;
static int page_ime_index = 0;
static SceWChar16 page_ime_buffer[64];
static SceWChar16 page_ime_title[32];
static int text_ime_open = 0;
static int text_ime_kind = 0;
static SceWChar16 text_ime_buffer[128];
static SceWChar16 text_ime_title[32];
static int notices_open = 0;
static long long notices_seen_at = 0;
static int safe_mode = 0;
static int touch_waiting = 0;
static int touch_consumed = 0;
static int touch_start_page = -1;
static int touch_start_button = -1;
static uint64_t touch_start_at = 0;
static float touch_start_x = 0.0f;
static float touch_start_y = 0.0f;
static float touch_last_x = 0.0f;
static float touch_last_y = 0.0f;
static int back_down = 0;
static int back_points = 0;
static float back_start_x = 0.0f;
static float back_start_y = 0.0f;
static float back_last_x = 0.0f;
static float back_last_y = 0.0f;

static const char *OP_HINTS[][2] = {
    {"stat", "ANZEIGE"},
    {"collect-postmaster", "AKTION"},
    {"digest", "AKTION"},
    {"overlay", "OVERLAY"},
    {"refresh", "AKTION"},
    {"refresh-inventory", "LADEN"},
    {"refresh-wishlist", "LADEN"},
    {"view", "TOOL"},
    {"view-next", "TOOL"},
    {"view-prev", "TOOL"},
    {"loadout", "LOADOUT"},
    {"loadout-missing", "LOADOUT"},
    {"loadout-detail", "DETAIL"},
    {"loadout-next", "LOADOUT"},
    {"loadout-prev", "LOADOUT"},
    {"focus", "FOKUS"},
    {"toast", "MELDUNG"},
    {"vendor", "HAENDLER"},
    {"collection", "SAMMLUNG"},
    {"week", "WOCHE"},
    {"vendors", "HAENDLER"},
    {"picker", "PICKER"},
    {"postmaster-counter", "POST"},
    {"xur-remind", "XUR"},
    {"batch", "BATCH"},
    {"workflow", "WORKFLOW"},
    {"webhook-test", "WEBHOOK"},
    {"job-cancel", "JOB"},
    {"checklist", "CHECK"},
    {"checklist-toggle", "CHECK"},
    {"checklist-add", "CHECK"},
    {"checklist-reset", "RESET"},
    {"checklist-delete", "CHECK"},
    {"reminder-delete", "ERINNER"},
    {"reminder-add", "ERINNER"},
    {"click-through", "MAUS"},
    {"inventory", "TOOL"},
    {"postmaster", "TOOL"},
    {"dashboard", "TOOL"},
    {"settings", "TOOL"},
    {"notes", "TOOL"},
    {"notes-view", "ANSICHT"},
    {"reminders-view", "ANSICHT"},
    {"queue-view", "ANSICHT"},
    {"digest-view", "ANSICHT"},
    {"search", "SUCHE"},
    {"mini", "MINI"},
    {"xur-window", "XUR"},
    {"game-launch", "START"},
    {"macro", "MAKRO"},
    {"page", "SEITE"},
    {"custom", "API"},
    {"none", "LEER"}
};

static void lock_shared(void) {
    if (mutex >= 0) sceKernelLockMutex(mutex, 1, NULL);
}

static void unlock_shared(void) {
    if (mutex >= 0) sceKernelUnlockMutex(mutex, 1);
}

/* Nur unter lock_shared() aufrufen: legt eine neue Remote-Eingabe in den
 * Ringpuffer. Bei vollem Puffer wird die aelteste verworfen und der Zaehler
 * erhoeht; der Aufrufer loggt das nach dem Entsperren.
 * Lock-Ordnung: Der Push kopiert nur Felder, ruft keine UI-/Shared-Funktion
 * auf. Die Stale-Pruefung (remote_min_at) passiert ausserhalb (remote_is_stale). */
static int remote_queue_push_locked(const VdStatus *status) {
    if (!status || status->remote_id <= 0) return 0;
    int dropped = 0;
    if (shared.remote_count >= VD_REMOTE_QUEUE_MAX) {
        shared.remote_read = (shared.remote_read + 1) % VD_REMOTE_QUEUE_MAX;
        shared.remote_count--;
        shared.remote_dropped++;
        dropped = 1;
    }
    VdRemoteInput *slot = &shared.remote_queue[shared.remote_write];
    slot->id = status->remote_id;
    slot->at = status->remote_at;
    slot->server_time = status->server_time;
    slot->buttons = status->remote_buttons;
    slot->touch = status->remote_touch;
    slot->touch_x = status->remote_touch_x;
    slot->touch_y = status->remote_touch_y;
    shared.remote_write = (shared.remote_write + 1) % VD_REMOTE_QUEUE_MAX;
    shared.remote_count++;
    return dropped;
}

/* Prueft ohne gehaltenen Lock, ob eine Statusantwort eine Remote-Eingabe
 * aus einer frueheren Sitzung traegt. Die eigentliche Queue-Arbeit macht
 * danach remote_queue_push_locked unter dem Mutex. */
static int remote_is_stale(const VdStatus *status) {
    if (!status || status->remote_id <= 0 || status->remote_at <= 0) return 0;
    int stale = 0;
    lock_shared();
    stale = shared.remote_min_at > 0 && status->remote_at < shared.remote_min_at;
    unlock_shared();
    return stale;
}

/* Nimmt bis zu `max` Eintraege unter EINEM Lock in ein lokales Array und
 * gibt den Lock danach frei. Der Aufrufer (UI-Thread) ruft erst nach dem
 * Unlock handle_pad/handle_touch auf; diese duerfen selbst lock_shared
 * verwenden. Keine UI-Funktion darf innerhalb dieses Blocks laufen. */
static int remote_queue_take(VdRemoteInput *out, int max) {
    if (!out || max <= 0) return 0;
    int count = 0;
    lock_shared();
    while (count < max && shared.remote_count > 0) {
        out[count++] = shared.remote_queue[shared.remote_read];
        shared.remote_read = (shared.remote_read + 1) % VD_REMOTE_QUEUE_MAX;
        shared.remote_count--;
    }
    unlock_shared();
    return count;
}

static void bump_version(void) {
    shared.version++;
}

static void set_error_locked(const char *message) {
    vd_copy(shared.last_error, sizeof(shared.last_error), message ? message : "");
}

static void set_toast_locked(const char *message) {
    vd_copy(shared.toast, sizeof(shared.toast), message ? message : "");
    shared.toast_until = vd_time_ms() + 5000;
}

static void ui_toast(const char *message) {
    vd_copy(toast_text, sizeof(toast_text), message ? message : "");
    toast_until = vd_time_ms() + 4500;
    if (message && message[0]) {
        if (toast_history_count < 8) toast_history_count++;
        for (int i = toast_history_count - 1; i > 0; i--) {
            vd_copy(toast_history[i], sizeof(toast_history[i]), toast_history[i - 1]);
        }
        vd_copy(toast_history[0], sizeof(toast_history[0]), message);
    }
}

static const char *http_error_text(int code) {
    switch (code) {
        case -3: return "WLAN ist nicht verbunden.";
        case -2: return "Keine Antwort vom PC (Zeitüberschreitung).";
        case -1: return "PC nicht erreichbar. IP und Port prüfen.";
        case 401: return "PIN ungültig. START → PIN prüfen.";
        case 403: return "Aktion im Destiny 2 Tool gesperrt (Lesemodus).";
        case 426: return "Vita-App ist zu alt. Bitte die VPK aktualisieren.";
        case 429: return "Zu viele Versuche. Bitte eine Minute warten.";
        default:
            if (code > 0) return "Der PC hat die Anfrage abgelehnt.";
            return "Verbindung fehlgeschlagen.";
    }
}

static void update_wifi_ip(void) {
    wifi_ip[0] = '\0';
    vd_net_ip(wifi_ip, sizeof(wifi_ip));
}

static void update_telemetry(void) {
    int battery = scePowerGetBatteryLifePercent();
    int charging = scePowerIsBatteryCharging() ? 1 : 0;
    int free_mb = -1;
    SceKernelFreeMemorySizeInfo mem;
    memset(&mem, 0, sizeof(mem));
    mem.size = sizeof(mem);
    if (sceKernelGetFreeMemorySize(&mem) == 0) {
        free_mb = (int)(mem.size_user / (1024 * 1024));
    }
    int uptime = (int)(vd_time_ms() / 1000ULL);
    vd_http_set_telemetry(battery, charging, free_mb, uptime, vd_net_connected() ? 1 : 0);
}

static int api_request(VdSettings *settings, const char *method, const char *path, const char *body,
                       char *out, size_t out_size, int timeout_ms) {
    update_telemetry();
    int code = vd_http_request(settings, method, path, body, out, out_size, timeout_ms);
    if (code == 401 && strstr(out, "\"pairRequired\"")) {
        settings->device_id[0] = '\0';
        settings->device_token[0] = '\0';
        vd_log("pair required, re-pairing");
        if (vd_pair_device(settings)) {
            vd_settings_save(settings);
            lock_shared();
            shared.settings = *settings;
            bump_version();
            unlock_shared();
            code = vd_http_request(settings, method, path, body, out, out_size, timeout_ms);
            vd_log("re-pair response code=%d", code);
        }
    }
    return code;
}

static void upload_vita_logs(VdSettings *settings) {
    if (!settings || !settings->ip[0]) return;
    const char *files[] = {
        "ux0:data/vitadeck/boot.log",
        "ux0:data/vitadeck/boot-prev.log",
        "ux0:data/vitadeck/crash-info.txt"
    };
    const char *names[] = { "boot.log", "boot-prev.log", "crash-info.txt" };
    int uploaded = 0;
    for (unsigned int i = 0; i < sizeof(files) / sizeof(files[0]); i++) {
        char path[128];
        snprintf(path, sizeof(path), "/api/vita/log?name=%s", names[i]);
        char response[256];
        int code = vd_http_upload_file_type(settings, path, files[i], "text/plain; charset=utf-8",
                                            response, sizeof(response), 12000);
        if (code == 200) uploaded++;
        else if (code == -2) uploaded++;
        vd_log("log upload %s code=%d", names[i], code);
    }
    if (uploaded > 0) {
        log_uploaded = 1;
        lock_shared();
        set_toast_locked("Vita-Logs an den PC gesendet.");
        bump_version();
        unlock_shared();
    }
}

static void worker_request_begin(int kind) {
    vd_http_watchdog_clear();
    worker_request_kind = kind;
    worker_request_at = vd_time_ms();
    worker_request_active = 1;
}

static void worker_request_end(const char *done_phase, const char *timeout_phase) {
    worker_request_active = 0;
    if (vd_http_watchdog_fired()) vd_phase_now(timeout_phase);
    else vd_phase_now(done_phase);
}

/* Laeuft alle 2 s: blockiert ein Status-/Config-Request laenger als 12 s,
 * wird der aktuelle Socket hart geschlossen. Damit kann recv/connect nicht
 * ewig haengen, unabhaengig vom Netzwerkzustand. */
static int worker_watchdog_thread(SceSize args, void *argp) {
    (void)args;
    (void)argp;
    while (running) {
        sceKernelDelayThread(2 * 1000 * 1000);
        if (!worker_request_active) continue;
        uint64_t at = worker_request_at;
        if (at == 0 || vd_time_ms() - at <= 12000ULL) continue;
        int fd = vd_http_watchdog_close();
        if (fd < 0) continue;
        if (worker_request_kind == 1) {
            vd_log("worker-config-watchdog fd=%d", fd);
            vd_phase_now("worker-config-timeout");
        } else {
            vd_log("worker-status-watchdog fd=%d", fd);
            vd_phase_now("worker-status-timeout");
        }
    }
    return sceKernelExitDeleteThread(0);
}

static int worker_thread(SceSize args, void *argp) {
    (void)args;
    (void)argp;
    int auth_blocked = 0;
    int icons_sync_pending = 0;
    /* Nur der Worker schreibt hier: zuletzt in die Queue gelegte Remote-ID,
     * damit dieselbe Statusantwort nicht mehrfach eingereiht wird. */
    long long queued_remote_id = 0;
    long long queued_remote_at = 0;
    vd_log("worker start");

    VdSettings boot_settings;
    lock_shared();
    boot_settings = shared.settings;
    unlock_shared();
    if (!boot_settings.console_id[0]) {
        vd_console_id(boot_settings.console_id, sizeof(boot_settings.console_id));
    }
    if (boot_settings.pin[0] && !boot_settings.device_token[0]) {
        vd_log("pair start");
        if (vd_pair_device(&boot_settings)) {
            vd_settings_save(&boot_settings);
            vd_log("pair ok device=%s", boot_settings.device_id);
            lock_shared();
            shared.settings = boot_settings;
            bump_version();
            unlock_shared();
        } else {
            vd_log("pair failed");
        }
    }
    vd_http_sync_time(&boot_settings);
    if (boot_settings.console_id[0]) {
        vd_settings_save(&boot_settings);
        lock_shared();
        shared.settings = boot_settings;
        bump_version();
        unlock_shared();
    }

    while (running) {
        int do_config = req_config;
        int do_status = req_status;
        int do_action = req_action;
        int do_discover = req_discover;
        int do_device_remove = req_device_remove;
        int do_deck_move = req_deck_move;
        req_config = 0;
        req_status = 0;
        req_action = 0;
        req_discover = 0;
        req_device_remove = 0;
        req_deck_move = 0;
        int do_deck_page = req_deck_page;
        req_deck_page = 0;
        int do_row_action = req_row_action;
        req_row_action = 0;
        char row_op[24] = "";
        char row_target[160] = "";
        char row_label[64] = "";
        if (do_row_action) {
            lock_shared();
            vd_copy(row_op, sizeof(row_op), shared.row_op);
            vd_copy(row_target, sizeof(row_target), shared.row_target);
            vd_copy(row_label, sizeof(row_label), shared.row_label);
            unlock_shared();
        }

        VdSettings settings;
        lock_shared();
        settings = shared.settings;
        unlock_shared();

        if (do_config) {
            lock_shared();
            shared.connecting = 1;
            bump_version();
            unlock_shared();
            vd_phase_now("config-req");
            vd_log("config request");

            vd_phase_now("worker-config-send");
            worker_request_begin(1);
            int code = api_request(&settings, "GET", "/api/config", NULL, http_body, sizeof(http_body), 8000);
            worker_request_end("worker-config-done", "worker-config-timeout");
            vd_log("config response code=%d", code);
            if (code == 200) {
                static VdConfig parsed;
                vd_phase_now("config-parse");
                if (vd_parse_config(http_body, &json_doc, &parsed)) {
                    vd_phase_now("config-ok");
                    vd_log("config parsed pages=%d hash=%.12s", parsed.page_count, parsed.hash);
                    vd_phase_now("deck-cache-save");
                    /* Nur schreiben, wenn sich der Deck-Cache wirklich
                     * aendert. Ein unveraenderter ~200-KB-Config-Write bei
                     * jedem Refresh (z. B. SELECT im Detail) ist der Pfad,
                     * auf dem die App nach config-ok stehen bleibt. */
                    int cache_same = 0;
                    lock_shared();
                    cache_same = shared.config_ready && shared.config.hash[0] &&
                                 vd_streq(shared.config.hash, parsed.hash);
                    unlock_shared();
                    if (cache_same) {
                        vd_log("deck cache unchanged %.12s", parsed.hash);
                    } else {
                        vd_deck_cache_save(http_body);
                    }
                    vd_phase("deck-save");
                    vd_phase_now("icons-sync-queued");
                    icons_sync_pending = 1;
                    vd_http_set_timezone(parsed.tz_offset_minutes);
                    vd_log("timezone offset=%d", parsed.tz_offset_minutes);
                    long long config_base = vd_http_now_ms() - 1000;
                    lock_shared();
                    if (shared.remote_min_at == 0) {
                        shared.remote_min_at = config_base;
                    }
                    shared.config = parsed;
                    shared.config_ready = 1;
                    shared.online = 1;
                    shared.connected = 1;
                    shared.connecting = 0;
                    shared.last_error[0] = '\0';
                    bump_version();
                    unlock_shared();
                    auth_blocked = 0;
                    req_status = 1;
                    if (!log_uploaded) req_log = 1;
                } else {
                    lock_shared();
                    shared.connecting = 0;
                    shared.online = 0;
                    shared.connected = 1;
                    set_error_locked("Antwort des PCs ist ungültig.");
                    bump_version();
                    unlock_shared();
                    ui_toast("Antwort des PCs ist ungültig.");
                }
            } else {
                if (code == 401 || code == 426 || code == 429) auth_blocked = 1;
                lock_shared();
                shared.connecting = 0;
                shared.online = 0;
                shared.connected = code > 0 && code != 401 && code != 403 && code != 426;
                set_error_locked(http_error_text(code));
                bump_version();
                unlock_shared();
            }
        }

        if (do_status && !auth_blocked) {
            vd_phase("status");
            {
                static uint64_t last_heap_log = 0;
                uint64_t heap_now = vd_time_ms();
                if (last_heap_log == 0 || heap_now - last_heap_log >= 10000ULL) {
                    last_heap_log = heap_now;
                    int free_bytes = 0;
                    int max_block = 0;
                    vd_heap_info(&free_bytes, &max_block);
                    vd_log("heap free=%d maxblock=%d", free_bytes, max_block);
                }
            }
            int action_pending = 0;
            lock_shared();
            action_pending = shared.action_pending;
            unlock_shared();
            uint64_t now_input = vd_time_ms();
            int idle = last_input_at == 0 || now_input - last_input_at > 30000;
            int wait_seconds = idle ? 10 : 2;
            char status_path[208];
            const char *state_mode = screen_settings ? "settings" : (detail_view >= 0 ? "detail" : "deck");
            const char *state_overlay = (palette_ime_open || page_ime_open || text_ime_open) ? "ime"
                : (palette_keys_open ? "keys"
                : (palette_open ? "palette"
                : (gallery_open ? "gallery"
                : (pages_open ? "pages"
                : (edit_more_open ? "more"
                : (keypad_open ? "keypad"
                : (context_page >= 0 ? "context"
                : (confirm_page >= 0 ? "confirm" : "none"))))))));
            int page = selected_page + 1;
            int pages = view_config.page_count;
            if (action_pending) {
                snprintf(status_path, sizeof(status_path),
                         "/api/status?page=%d&pages=%d&mode=%s&overlay=%s&palette=%d&started=%lld&shot=%u&shot_page=%d",
                         page, pages, state_mode, state_overlay, palette_result_count,
                         state_boot_epoch, state_shot_seq, state_shot_page + 1);
            } else {
                snprintf(status_path, sizeof(status_path),
                         "/api/status?wait=%d&page=%d&pages=%d&mode=%s&overlay=%s&palette=%d&started=%lld&shot=%u&shot_page=%d",
                         wait_seconds, page, pages, state_mode, state_overlay, palette_result_count,
                         state_boot_epoch, state_shot_seq, state_shot_page + 1);
            }
            vd_phase_now("worker-status-send");
            worker_request_begin(0);
            int code = api_request(&settings, "GET", status_path, NULL, http_body, sizeof(http_body),
                                   action_pending ? 10000 : (idle ? 16000 : 6000));
            worker_request_end("worker-status-done", "worker-status-timeout");
            if (code != 200 && !vd_http_watchdog_fired()) {
                char status_extra[32];
                snprintf(status_extra, sizeof(status_extra), "code=%d", code);
                vd_phase_now_extra("worker-status-error", status_extra);
            }
            lock_shared();
            shared.latency_ms = (int)(vd_time_ms() - (now_input > 0 ? now_input : vd_time_ms()));
            unlock_shared();
            if (code != 200) vd_log("status response code=%d", code);
            if (code == 200) {
                static VdStatus parsed;
                if (vd_parse_status(http_body, &json_doc, &parsed)) {
                    vd_log("status parsed views=%d online=%d", parsed.view_count, parsed.online);
                    vd_status_cache_save(http_body);
                    vd_phase_now("icons-view-begin");
                    for (int v = 0; v < parsed.view_count; v++) {
                        for (int k = 0; k < parsed.views[v].icon_count && k < 4; k++) {
                            if (strncmp(parsed.views[v].icons[k], "item:", 5) == 0) {
                                vd_phase_extra("icons-view-icon", parsed.views[v].icons[k]);
                                vd_icon_ensure(&settings, parsed.views[v].icons[k]);
                            }
                        }
                    }
                    vd_phase_now("icons-view-end");
                    if (icons_sync_pending) {
                        vd_phase_now("icons-sync-begin");
                        char icon_queue[32][24];
                        int icon_count = 0;
                        lock_shared();
                        if (shared.config_ready) {
                            for (int p = 0; p < shared.config.page_count; p++) {
                                for (int b = 0; b < VD_BUTTONS_PER_PAGE; b++) {
                                    const char *icon = shared.config.pages[p].buttons[b].icon;
                                    if (strncmp(icon, "item:", 5) == 0 && icon_count < 32) {
                                        vd_copy(icon_queue[icon_count], sizeof(icon_queue[icon_count]), icon);
                                        icon_count++;
                                    }
                                }
                            }
                        }
                        unlock_shared();
                        int fetched = 0;
                        for (int i = 0; i < icon_count; i++) {
                            vd_phase_extra("icons-sync-icon", icon_queue[i]);
                            if (vd_icon_ensure(&settings, icon_queue[i])) fetched++;
                        }
                        if (icon_count > 0) vd_log("icons ready=%d/%d", fetched, icon_count);
                        if (fetched < icon_count) {
                            char sync_extra[48];
                            snprintf(sync_extra, sizeof(sync_extra), "%d/%d", fetched, icon_count);
                            vd_phase_now_extra("icons-sync-error", sync_extra);
                        } else {
                            vd_phase_now("icons-sync-end");
                        }
                        icons_sync_pending = 0;
                    }
                    if (parsed.server_time > 0) vd_http_set_server_time(parsed.server_time);
                    vd_http_set_timezone(parsed.tz_offset_minutes);
                    vd_log("timezone offset=%d", parsed.tz_offset_minutes);
                    int need_config = 0;
                    int remote_result = 0;
                    int remote_stale = 0;
                    int remote_new = parsed.remote_id > 0 &&
                        (parsed.remote_id != queued_remote_id || parsed.remote_at != queued_remote_at);
                    if (remote_new) remote_stale = remote_is_stale(&parsed);
                    long long status_base = parsed.server_time > 0 ? parsed.server_time : vd_http_now_ms();
                    lock_shared();
                    if (shared.config_ready && shared.config.hash[0] && parsed.config_hash[0]) {
                        need_config = !vd_streq(shared.config.hash, parsed.config_hash);
                    }
                    if (shared.remote_min_at == 0) {
                        /* Alles, was vor dem ersten Status dieser Sitzung in
                         * der Bridge-Queue lag, ist ein Rest der vorherigen
                         * Sitzung (z. B. eine Galerie-Kombination) und darf
                         * die neue Sitzung nicht mehr steuern. */
                        shared.remote_min_at = status_base - 1000;
                    }
                    /* Jede neue Remote-Eingabe in den Ringpuffer legen. Der
                     * einzelne shared.status-Slot wuerde bei zwei schnellen
                     * Antworten die aeltere Eingabe verschlucken. */
                    if (remote_new) {
                        if (!remote_stale) remote_result = remote_queue_push_locked(&parsed);
                        queued_remote_id = parsed.remote_id;
                        queued_remote_at = parsed.remote_at;
                    }
                    shared.status = parsed;
                    shared.status_ready = 1;
                    shared.online = parsed.online;
                    shared.connected = 1;
                    shared.connecting = 0;
                    shared.status_at = vd_time_ms();
                    if (parsed.online) {
                        shared.last_error[0] = '\0';
                    } else {
                        set_error_locked(parsed.error[0] ? parsed.error : "Destiny 2 Tool nicht erreichbar.");
                    }
                    bump_version();
                    unlock_shared();
                    if (remote_stale) {
                        vd_log("remote stale pre-boot id=%lld", parsed.remote_id);
                    } else if (remote_result > 0) {
                        vd_log("remote queue overflow (neu id=%lld): aelteste Eingabe verworfen",
                               parsed.remote_id);
                    }
                    if (need_config) {
                        vd_phase("deck-merge");
                        req_config = 1;
                    }
                    lock_shared();
                    int still_pending = shared.action_pending;
                    unlock_shared();
                    if (!still_pending) req_status = 1;
                } else {
                    lock_shared();
                    shared.connecting = 0;
                    shared.online = 0;
                    shared.connected = 1;
                    set_error_locked("Statusantwort ist ungültig.");
                    bump_version();
                    unlock_shared();
                }
            } else {
                if (code == 401 || code == 426 || code == 429) auth_blocked = 1;
                lock_shared();
                int was_online = shared.online;
                shared.connecting = 0;
                shared.online = 0;
                shared.connected = code > 0 && code != 401 && code != 403 && code != 426;
                set_error_locked(http_error_text(code));
                if (was_online) set_toast_locked(http_error_text(code));
                bump_version();
                unlock_shared();
            }
        }

        if (do_action) {
            char id[VD_MAX_BUTTON_ID];
            lock_shared();
            vd_copy(id, sizeof(id), shared.action_id);
            unlock_shared();

            char path[VD_MAX_BUTTON_ID + 48];
            snprintf(path, sizeof(path), "/api/action?id=%s&async=1", id);
            int code = api_request(&settings, "GET", path, NULL, http_body, sizeof(http_body), 10000);
            vd_log("action start code=%d", code);
            char message[VD_MAX_TOAST];
            message[0] = '\0';
            int accepted = 0;
            long long started = 0;
            int total = 1;
            if (json_parse(&json_doc, http_body)) {
                int root = 0;
                int ok_token = json_obj_get(&json_doc, http_body, root, "ok");
                accepted = json_bool(&json_doc, http_body, ok_token, 0);
                int action_token = json_obj_get(&json_doc, http_body, root, "action");
                if (action_token >= 0 && json_is_object(&json_doc, action_token)) {
                    int started_token = json_obj_get(&json_doc, http_body, action_token, "startedAt");
                    started = json_long(&json_doc, http_body, started_token, 0);
                    int total_token = json_obj_get(&json_doc, http_body, action_token, "total");
                    total = json_int(&json_doc, http_body, total_token, 1);
                    int label_token = json_obj_get(&json_doc, http_body, action_token, "label");
                    json_string(&json_doc, http_body, label_token, message, sizeof(message));
                }
                if (!accepted) {
                    int message_token = json_obj_get(&json_doc, http_body, root, "error");
                    if (!json_string(&json_doc, http_body, message_token, message, sizeof(message))) {
                        message_token = json_obj_get(&json_doc, http_body, root, "message");
                        json_string(&json_doc, http_body, message_token, message, sizeof(message));
                    }
                }
            }
            if (code != 200) {
                accepted = 0;
                if (!message[0]) vd_copy(message, sizeof(message), http_error_text(code));
            } else if (accepted && !message[0]) {
                vd_copy(message, sizeof(message), "Aktion gestartet.");
            } else if (!accepted && !message[0]) {
                vd_copy(message, sizeof(message), "Aktion abgelehnt.");
            }
            if (accepted && started <= 0) started = vd_http_now_ms();
            if (total < 1) total = 1;
            lock_shared();
            if (accepted && code == 200) {
                shared.action_pending = 1;
                shared.action_started_at = started;
                shared.action_total = total;
                set_toast_locked(message[0] ? message : "Aktion gestartet.");
            } else {
                shared.action_pending = 0;
                shared.action_started_at = 0;
                shared.last_action_ok = 0;
                shared.last_action_at = vd_time_ms();
                vd_copy(shared.last_action_text, sizeof(shared.last_action_text), message);
                set_toast_locked(message);
            }
            bump_version();
            unlock_shared();
            if (accepted && code == 200) offline_note_success(id);
            else if (code <= 0) offline_note_failure(id);
            req_status = 1;
        }

        if (req_cancel) {
            req_cancel = 0;
            char cancel_body[] = "{}";
            int code = api_request(&settings, "POST", "/api/action/cancel", cancel_body,
                                   http_body, sizeof(http_body), 6000);
            vd_log("action cancel code=%d", code);
            lock_shared();
            if (code == 200 && strstr(http_body, "\"ok\":true")) {
                set_toast_locked("Aktion wird abgebrochen …");
            } else {
                set_toast_locked("Abbruch nicht möglich.");
            }
            bump_version();
            unlock_shared();
            req_status = 1;
        }

        if (req_log) {
            req_log = 0;
            upload_vita_logs(&settings);
        }

        if (do_discover) {
            VdDiscover results[VD_MAX_DISCOVER];
            vd_log("discovery start");
            int count = vd_udp_discover(results, VD_MAX_DISCOVER, 1800);
            vd_log("discovery done count=%d", count);
            lock_shared();
            shared.discovery_count = count;
            if (count > 0) {
                memcpy(shared.discovery, results, sizeof(VdDiscover) * (size_t)count);
            }
            shared.discovering = 0;
            if (count == 0) set_toast_locked("Kein Server gefunden. IP manuell eintragen.");
            bump_version();
            unlock_shared();
        }

        if (do_deck_move) {
            char body[128];
            snprintf(body, sizeof(body), "{\"page\":%d,\"from\":%d,\"to\":%d}",
                     deck_move_page, deck_move_from, deck_move_to);
            char out[512];
            int code = vd_http_request(&settings, "POST", "/api/deck/move", body,
                                       out, sizeof(out), 8000);
            vd_log("deck move page=%d %d->%d code=%d", deck_move_page, deck_move_from, deck_move_to, code);
            lock_shared();
            set_toast_locked(code == 200 ? "Tasten getauscht." : "Tausch fehlgeschlagen.");
            bump_version();
            unlock_shared();
            req_config = 1;
        }

        if (do_deck_page) {
            static const char *ops[] = {"add", "delete", "duplicate", "rename", "move"};
            const char *op = deck_page_op >= 0 && deck_page_op < 5 ? ops[deck_page_op] : "add";
            char body[160];
            snprintf(body, sizeof(body), "{\"op\":\"%s\",\"index\":%d,\"to\":%d,\"name\":\"%s\"}",
                     op, deck_page_index, deck_page_to, deck_page_name);
            char out[512];
            int code = vd_http_request(&settings, "POST", "/api/deck/page", body,
                                       out, sizeof(out), 8000);
            vd_log("deck page %s index=%d to=%d code=%d", op, deck_page_index, deck_page_to, code);
            lock_shared();
            if (code == 200) {
                set_toast_locked(deck_page_op == 1 ? "Seite gelöscht."
                                 : deck_page_op == 3 ? "Seite umbenannt."
                                 : deck_page_op == 4 ? "Seite verschoben."
                                 : "Seite angelegt.");
            } else {
                set_toast_locked("Seitenänderung fehlgeschlagen.");
            }
            bump_version();
            unlock_shared();
            req_config = 1;
        }

        if (do_row_action) {
            char body[320];
            snprintf(body, sizeof(body), "{\"op\":\"%s\",\"target\":\"%s\",\"label\":\"%s\"}",
                     row_op, row_target, row_label);
            char out[512];
            int code = vd_http_request(&settings, "POST", "/api/action/row", body,
                                       out, sizeof(out), 8000);
            vd_log("row action op=%s target=%.32s code=%d", row_op, row_target, code);
            lock_shared();
            if (code == 200) {
                set_toast_locked(row_label[0] ? row_label : "Aktion ausgeführt.");
            } else {
                set_toast_locked("Aktion fehlgeschlagen.");
            }
            bump_version();
            unlock_shared();
            req_status = 1;
        }

        if (do_device_remove) {
            char id[24];
            vd_copy(id, sizeof(id), device_remove_id);
            char body[96];
            snprintf(body, sizeof(body), "{\"id\":\"%s\"}", id);
            char out[512];
            int code = vd_http_request(&settings, "POST", "/api/devices/remove", body,
                                       out, sizeof(out), 8000);
            vd_log("device remove id=%s code=%d", id, code);
            lock_shared();
            set_toast_locked(code == 200 ? "Gerät entfernt." : "Gerät konnte nicht entfernt werden.");
            bump_version();
            unlock_shared();
            req_status = 1;
        }

        sceKernelDelayThread(80 * 1000);
    }
    return 0;
}

static int page_matches_activity(const char *name, const char *key) {
    if (!name || !key || !key[0]) return 0;
    char lower[64];
    size_t length = strlen(name);
    if (length >= sizeof(lower)) length = sizeof(lower) - 1;
    for (size_t i = 0; i < length; i++) lower[i] = (char)tolower((unsigned char)name[i]);
    lower[length] = '\0';
    if (vd_streq(key, "raid")) return strstr(lower, "raid") != NULL;
    if (vd_streq(key, "nightfall")) return strstr(lower, "nightfall") != NULL || strstr(lower, "nf") != NULL;
    if (vd_streq(key, "dungeon")) return strstr(lower, "dungeon") != NULL || strstr(lower, "verlies") != NULL;
    if (vd_streq(key, "pvp")) return strstr(lower, "pvp") != NULL || strstr(lower, "crucible") != NULL || strstr(lower, "gambit") != NULL || strstr(lower, "prüfung") != NULL;
    return 0;
}

static void apply_display_preferences(VdConfig *config) {
    if (!config) return;
    if (view_settings.contrast) {
        config->text = (VdColor){255, 255, 255, 255};
        config->muted = (VdColor){196, 208, 230, 255};
        config->panel = (VdColor){5, 6, 8, 255};
        config->bg = (VdColor){0, 0, 0, 255};
    }
    switch (view_settings.palette) {
        case 1:
            config->accent = (VdColor){74, 168, 255, 255};
            config->accent2 = (VdColor){255, 179, 71, 255};
            break;
        case 2:
            config->accent = (VdColor){111, 179, 255, 255};
            config->accent2 = (VdColor){255, 210, 74, 255};
            break;
        case 3:
            config->accent = (VdColor){255, 122, 182, 255};
            config->accent2 = (VdColor){70, 224, 192, 255};
            break;
        case 4:
            config->accent = (VdColor){255, 255, 255, 255};
            config->accent2 = (VdColor){208, 216, 230, 255};
            break;
        default:
            break;
    }
}

static void sync_shared(void) {
    lock_shared();
    if (shared.version != seen_version) {
        seen_version = shared.version;
        view_settings = shared.settings;
        view_config = shared.config;
        overrides_apply(&view_config);
        apply_display_preferences(&view_config);
        tile_layout_page = -1;
        view_status = shared.status;
        if (view_status.page_at > 0 && view_status.page_at != last_page_request_at &&
            view_status.page_target >= 0 && view_status.page_target < view_config.page_count) {
            last_page_request_at = view_status.page_at;
            if (detail_view < 0 && !screen_settings && confirm_page < 0) {
                selected_page = view_status.page_target;
                selected_button = 0;
                vd_log("page request=%d", selected_page + 1);
            }
        }
        view_config_ready = shared.config_ready;
        view_status_ready = shared.status_ready;
        if (!text_scale_override && !pc_ui_scale_applied && view_status_ready &&
            shared.connected && view_status.ui_scale >= 1.0f) {
            set_runtime_text_scale((int)(view_status.ui_scale * 100.0f + 0.5f), "pc-uiscale");
            pc_ui_scale_applied = 1;
        }
        view_online = shared.online;
        view_connected = shared.connected;
        view_connecting = shared.connecting;
        view_action_pending = shared.action_pending;
        view_action_started_at = shared.action_started_at;
        view_status_at = shared.status_at;
        view_latency = shared.latency_ms;
        vd_copy(view_error, sizeof(view_error), shared.last_error);
        view_last_action_ok = shared.last_action_ok;
        view_last_action_at = shared.last_action_at;
        vd_copy(view_last_action_text, sizeof(view_last_action_text), shared.last_action_text);
        view_discovering = shared.discovering;
        view_discovery_count = shared.discovery_count;
        if (view_discovery_count > VD_MAX_DISCOVER) view_discovery_count = VD_MAX_DISCOVER;
        for (int i = 0; i < view_discovery_count; i++) view_discovery[i] = shared.discovery[i];
        if (shared.toast_until > toast_until) {
            vd_copy(toast_text, sizeof(toast_text), shared.toast);
            toast_until = shared.toast_until;
        }
    }
    unlock_shared();

    if (view_config.server_mac[0] && !vd_streq(view_settings.server_mac, view_config.server_mac)) {
        vd_copy(view_settings.server_mac, sizeof(view_settings.server_mac), view_config.server_mac);
        vd_settings_save(&view_settings);
        lock_shared();
        vd_copy(shared.settings.server_mac, sizeof(shared.settings.server_mac), view_config.server_mac);
        bump_version();
        unlock_shared();
    }

    if (view_config.auto_page && view_status.activity_key[0] &&
        !vd_streq(last_activity_key, view_status.activity_key)) {
        int profile_index = vd_streq(view_status.activity_key, "raid") ? 0
            : vd_streq(view_status.activity_key, "nightfall") ? 1
            : vd_streq(view_status.activity_key, "pvp") ? 2
            : vd_streq(view_status.activity_key, "dungeon") ? 3 : -1;
        int found = 0;
        if (profile_index >= 0 && view_config.activity_pages[profile_index][0]) {
            for (int i = 0; i < view_config.page_count; i++) {
                if (vd_streq(view_config.pages[i].name, view_config.activity_pages[profile_index])) {
                    selected_page = i;
                    selected_button = 0;
                    found = 1;
                    break;
                }
            }
        }
        if (!found) {
            for (int i = 0; i < view_config.page_count; i++) {
                if (page_matches_activity(view_config.pages[i].name, view_status.activity_key)) {
                    selected_page = i;
                    selected_button = 0;
                    break;
                }
            }
        }
        vd_copy(last_activity_key, sizeof(last_activity_key), view_status.activity_key);
    }

    if (selected_page >= view_config.page_count) selected_page = view_config.page_count > 0 ? view_config.page_count - 1 : 0;
    if (selected_button < 0) selected_button = 0;
    if (selected_button > 7) selected_button = 7;
    if (detail_view >= view_status.view_count) detail_view = -1;
    if (detail_view < 0) detail_can_apply = 0;
    if (detail_view >= 0 && detail_view < view_status.view_count) {
        int max_scroll = view_status.views[detail_view].row_count - 9;
        if (max_scroll < 0) max_scroll = 0;
        if (detail_scroll > max_scroll) detail_scroll = max_scroll;
        if (detail_scroll < 0) detail_scroll = 0;
    }
    if (confirm_page >= view_config.page_count) {
        confirm_page = -1;
        confirm_button = -1;
    }
}

/* Farbenblind-sichere Statusfarben: Blau/Orange statt Gruen/Rot.
 * Der Markenakzent (view_config.accent) bleibt unveraendert. */
static VdColor status_success_color(void) {
    return view_status.colorblind ? (VdColor){86, 156, 255, 255}
                                  : (VdColor){103, 224, 163, 255};
}

static VdColor status_warn_color(void) {
    return view_status.colorblind ? (VdColor){255, 184, 72, 255} : view_config.accent;
}

static VdColor status_error_color(void) {
    return view_status.colorblind ? (VdColor){255, 138, 64, 255}
                                  : (VdColor){255, 112, 136, 255};
}

static const char *tone_color_name(const char *tone) {
    if (!tone) return "normal";
    if (vd_streq(tone, "good") || vd_streq(tone, "warn") || vd_streq(tone, "bad") ||
        vd_streq(tone, "accent") || vd_streq(tone, "muted") ||
        vd_streq(tone, "missing") || vd_streq(tone, "exotic") ||
        vd_streq(tone, "legendary") || vd_streq(tone, "rare") ||
        vd_streq(tone, "uncommon") || vd_streq(tone, "common")) {
        return tone;
    }
    return "normal";
}

static unsigned int tone_color(const char *tone) {
    const char *name = tone_color_name(tone);
    if (vd_streq(name, "good")) return vd_rgba(status_success_color(), 255);
    if (vd_streq(name, "warn")) return vd_rgba(status_warn_color(), 255);
    if (vd_streq(name, "bad")) return vd_rgba(status_error_color(), 255);
    if (vd_streq(name, "accent")) return vd_rgba(view_config.accent2, 255);
    if (vd_streq(name, "muted")) return vd_rgba(view_config.muted, 210);
    if (vd_streq(name, "missing")) return vd_rgba(status_error_color(), 255);
    if (vd_streq(name, "exotic")) return vd_rgba((VdColor){243, 198, 106, 255}, 255);
    if (vd_streq(name, "legendary")) return vd_rgba((VdColor){181, 140, 255, 255}, 255);
    if (vd_streq(name, "rare")) return vd_rgba((VdColor){124, 199, 255, 255}, 255);
    if (vd_streq(name, "uncommon")) return vd_rgba((VdColor){103, 224, 163, 255}, 255);
    if (vd_streq(name, "common")) return vd_rgba((VdColor){200, 206, 220, 255}, 255);
    return vd_rgba(view_config.text, 255);
}

/* Nur Textskalierung, nie Layout: drei Stufen wie vom PC (1.0/1.15/1.3). */
static int normalize_font_percent(int percent) {
    if (percent >= 123) return 130;
    if (percent >= 108) return 115;
    return 100;
}

static const char *font_percent_name(int percent) {
    if (percent >= 130) return "Groß";
    if (percent >= 115) return "Mittel";
    return "Klein";
}

static void set_runtime_text_scale(int percent, const char *source) {
    int normalized = normalize_font_percent(percent);
    runtime_font_percent = normalized;
    ui_set_text_scale((float)normalized / 100.0f);
    vd_log("text scale %d%% source=%s runtime-only", normalized, source ? source : "local");
}

static const char *op_hint(const char *op) {
    if (!op) return "LEER";
    for (unsigned int i = 0; i < sizeof(OP_HINTS) / sizeof(OP_HINTS[0]); i++) {
        if (vd_streq(op, OP_HINTS[i][0])) return OP_HINTS[i][1];
    }
    return "AKTION";
}

static const char *badge_for(const VdButton *button) {
    if (button->badge_mode[0] && vd_streq(button->badge_mode, "none")) return "";
    if (vd_streq(button->badge_mode, "text")) return button->badge_text;
    if (!view_status_ready) return "";
    for (int i = 0; i < view_status.badge_count; i++) {
        if (vd_streq(view_status.badges[i].id, button->id)) return view_status.badges[i].value;
    }
    return "";
}

static int find_view(const char *key) {
    if (!key) return -1;
    for (int i = 0; i < view_status.view_count; i++) {
        if (vd_streq(view_status.views[i].key, key)) return i;
    }
    return -1;
}

static void layout_tiles(int page_index) {
    int has_large = 0;
    int cols = 4;
    int rows = 2;
    if (view_config_ready && page_index >= 0 && page_index < view_config.page_count) {
        cols = view_config.pages[page_index].cols >= 4 ? view_config.pages[page_index].cols : 4;
        rows = view_config.pages[page_index].rows >= 2 ? view_config.pages[page_index].rows : 2;
        if (cols > 5) cols = 5;
        if (rows > 3) rows = 3;
        if (cols == 5 && rows == 3) rows = 2;
        for (int i = 0; i < VD_BUTTONS_PER_PAGE; i++) {
            const VdButton *button = &view_config.pages[page_index].buttons[i];
            if (button->wide || button->span > 1 || button->rows > 1) {
                has_large = 1;
                break;
            }
        }
    }
    if (has_large && (cols != 4 || rows != 2)) has_large = 0;
    if (!has_large) {
        float grid_w = SCREEN_W - GRID_X * 2.0f;
        float grid_h = 394.0f;
        float tile_w = (grid_w - (float)(cols - 1) * TILE_GAP) / (float)cols;
        float tile_h = (grid_h - (float)(rows - 1) * TILE_GAP) / (float)rows;
        int slots = cols * rows;
        if (slots > VD_BUTTONS_PER_PAGE) slots = VD_BUTTONS_PER_PAGE;
        for (int i = 0; i < VD_BUTTONS_PER_PAGE; i++) {
            if (i >= slots) {
                tile_layout[i].x = tile_layout[i].y = tile_layout[i].w = tile_layout[i].h = 0.0f;
                continue;
            }
            int column = i % cols;
            int row = i / cols;
            tile_layout[i].x = GRID_X + (float)column * (tile_w + TILE_GAP);
            tile_layout[i].y = GRID_Y + (float)row * (tile_h + TILE_GAP);
            tile_layout[i].w = tile_w;
            tile_layout[i].h = tile_h;
        }
    } else {
        int occupied[2][4] = {{0, 0, 0, 0}, {0, 0, 0, 0}};
        for (int i = 0; i < VD_BUTTONS_PER_PAGE; i++) {
            tile_layout[i].w = 0.0f;
            tile_layout[i].h = 0.0f;
            const VdButton *button = &view_config.pages[page_index].buttons[i];
            if (vd_streq(button->op, "none") && !button->label[0]) continue;
            int span = button->span > 0 ? button->span : (button->wide ? 2 : 1);
            int rows = button->rows > 0 ? button->rows : 1;
            if (span < 1) span = 1;
            if (span > 4) span = 4;
            if (rows < 1) rows = 1;
            if (rows > 2) rows = 2;
            int placed = 0;
            for (int row = 0; row <= 2 - rows && !placed; row++) {
                for (int column = 0; column <= 4 - span && !placed; column++) {
                    int free = 1;
                    for (int r = 0; r < rows && free; r++) {
                        for (int c = 0; c < span; c++) {
                            if (occupied[row + r][column + c]) {
                                free = 0;
                                break;
                            }
                        }
                    }
                    if (!free) continue;
                    for (int r = 0; r < rows; r++) {
                        for (int c = 0; c < span; c++) occupied[row + r][column + c] = 1;
                    }
                    tile_layout[i].x = GRID_X + (float)column * (TILE_W + TILE_GAP);
                    tile_layout[i].y = GRID_Y + (float)row * (TILE_H + TILE_GAP);
                    tile_layout[i].w = (float)span * TILE_W + (float)(span - 1) * TILE_GAP;
                    tile_layout[i].h = (float)rows * TILE_H + (float)(rows - 1) * TILE_GAP;
                    placed = 1;
                }
            }
        }
    }
    tile_layout_page = page_index;
}

static void tile_rect(int index, float *x, float *y, float *w, float *h) {
    if (tile_layout_page != selected_page) layout_tiles(selected_page);
    if (index < 0 || index >= VD_BUTTONS_PER_PAGE) {
        *x = *y = *w = *h = 0.0f;
        return;
    }
    *x = tile_layout[index].x;
    *y = tile_layout[index].y;
    *w = tile_layout[index].w;
    *h = tile_layout[index].h;
}

static int active_cols(void) {
    if (view_config_ready && selected_page >= 0 && selected_page < view_config.page_count) {
        if (view_config.pages[selected_page].cols == 5) return 5;
    }
    return 4;
}

static int active_rows(void) {
    if (view_config_ready && selected_page >= 0 && selected_page < view_config.page_count) {
        if (view_config.pages[selected_page].rows == 3) return 3;
    }
    return 2;
}

static int active_slots(void) {
    int slots = active_cols() * active_rows();
    if (slots > VD_BUTTONS_PER_PAGE) slots = VD_BUTTONS_PER_PAGE;
    if (slots < 1) slots = 1;
    return slots;
}

static int grid_touch_button(float tx, float ty, int *page, int *button) {
    if (tx < GRID_X || ty < GRID_Y) return 0;
    for (int i = 0; i < VD_BUTTONS_PER_PAGE; i++) {
        float x, y, w, h;
        tile_rect(i, &x, &y, &w, &h);
        if (w <= 0.0f || h <= 0.0f) continue;
        if (tx >= x && tx <= x + w && ty >= y && ty <= y + h) {
            if (page) *page = selected_page;
            if (button) *button = i;
            return 1;
        }
    }
    return 0;
}

static int notice_bit(const char *type) {
    if (!type) return 0;
    if (vd_streq(type, "postmaster")) return 1;
    if (vd_streq(type, "xur")) return 2;
    if (vd_streq(type, "reset")) return 4;
    if (vd_streq(type, "battery")) return 8;
    if (vd_streq(type, "activity")) return 16;
    if (vd_streq(type, "action")) return 32;
    if (vd_streq(type, "plugin")) return 64;
    return 0;
}

static int notice_muted(const VdNotice *notice) {
    int bit = notice_bit(notice->type);
    if (bit != 0 && (view_settings.notice_mute & bit) != 0) return 1;
    int quiet = view_settings.quiet_mode;
    if (quiet > 0) {
        time_t stamp = time(NULL) + (time_t)view_config.tz_offset_minutes * 60;
        struct tm *tmv = gmtime(&stamp);
        if (tmv) {
            int hour = tmv->tm_hour;
            if (quiet == 3) return 1;
            if (quiet == 1 && (hour >= 22 || hour < 6)) return 1;
            if (quiet == 2 && (hour >= 23 || hour < 7)) return 1;
        }
    }
    return 0;
}

static void notice_toggle_mute(const VdNotice *notice) {
    int bit = notice_bit(notice->type);
    if (!bit) return;
    view_settings.notice_mute ^= bit;
    vd_settings_save(&view_settings);
    lock_shared();
    shared.settings.notice_mute = view_settings.notice_mute;
    bump_version();
    unlock_shared();
    ui_toast((view_settings.notice_mute & bit) ? "Typ stummgeschaltet." : "Typ wieder aktiv.");
}

static void notice_activate(const VdNotice *notice) {
    if (!notice || !notice->action[0]) return;
    if (vd_streq(notice->action, "page")) {
        for (int i = 0; i < view_config.page_count; i++) {
            if (vd_streq(view_config.pages[i].name, notice->target) ||
                vd_parse_int(notice->target, 0) == i + 1) {
                selected_page = i;
                selected_button = 0;
                break;
            }
        }
        notices_open = 0;
    }
}

static int unseen_notices(void) {
    int count = 0;
    for (int i = 0; i < view_status.notice_count; i++) {
        if (view_status.notices[i].at > notices_seen_at && !notice_muted(&view_status.notices[i])) count++;
    }
    return count;
}

static void draw_header(void) {
    unsigned int gold = vd_rgba(view_config.accent, 255);
    unsigned int muted = vd_rgba(view_config.muted, 255);
    const char *title = view_config_ready ? view_config.title : "VITA DECK";
    ui_text(20.0f, 33.0f, 20.0f, gold, title);
    float title_width = ui_text_width(20.0f, title);
    if (view_config_ready && view_config.page_count > 0) {
        ui_rect(28.0f + title_width, 15.0f, 1.0f, 18.0f, vd_rgba(view_config.muted, 70));
        const char *page_name = screen_settings ? "Einstellungen" : view_config.pages[selected_page].name;
        char fitted[64];
        ui_text_fit(fitted, sizeof(fitted), page_name, 15.0f, 210.0f);
        ui_text(40.0f + title_width, 33.0f, 15.0f, muted, fitted);
    }

    /* Benachrichtigungen */
    int unseen = unseen_notices();
    ui_round_rect(544.0f, 12.0f, 34.0f, 28.0f, 8.0f, vd_rgba(view_config.panel, 220));
    ui_icon("digest", 553.0f, 18.0f, 18.0f, unseen > 0 ? gold : muted);
    if (unseen > 0) {
        char count_text[8];
        snprintf(count_text, sizeof(count_text), "%d", unseen > 9 ? 9 : unseen);
        ui_circle(572.0f, 20.0f, 8.0f, vd_rgba(view_config.accent, 255));
        ui_text_center(572.0f, 23.0f, 9.0f, vd_rgba((VdColor){255, 255, 255, 255}, 255), count_text);
    }

    /* Einstellungen */
    ui_round_rect(586.0f, 12.0f, 34.0f, 28.0f, 8.0f, vd_rgba(view_config.panel, 220));
    ui_icon("settings", 595.0f, 18.0f, 18.0f, muted);

    /* WLAN + Akku */
    int battery = scePowerGetBatteryLifePercent();
    if (battery < 0) battery = 0;
    if (battery > 100) battery = 100;
    ui_round_outline(646.0f, 17.0f, 30.0f, 16.0f, 4.0f, 1.4f, vd_rgba(view_config.muted, 150));
    ui_rect(676.0f, 21.0f, 3.0f, 8.0f, vd_rgba(view_config.muted, 150));
    unsigned int battery_color = battery <= 20 ? vd_rgba(status_error_color(), 255)
                                                : vd_rgba(status_success_color(), 255);
    ui_rect(649.0f, 20.0f, 24.0f * (float)battery / 100.0f, 10.0f, battery_color);
    char battery_text[16];
    snprintf(battery_text, sizeof(battery_text), "%d%%%s", battery, scePowerIsBatteryCharging() ? "+" : "");
    ui_text(686.0f, 30.0f, 11.0f, muted, battery_text);

    /* Uhr – PC-Zeitzone, nicht die Vita-Zeitzone. */
    time_t now = (time_t)((vd_http_now_ms() + (long long)vd_http_timezone() * 60000LL) / 1000);
    struct tm *local = gmtime(&now);
    char clock_text[16] = "--:--";
    if (local) strftime(clock_text, sizeof(clock_text), "%H:%M", local);
    ui_text_right(944.0f, 33.0f, 16.0f, vd_rgba(view_config.text, 235), clock_text);

    /* Verbindung */
    float pill_x = 778.0f;
    float pill_w = 96.0f;
    unsigned int pill_bg;
    unsigned int dot_color;
    const char *label;
    if (view_connecting) {
        pill_bg = vd_rgba(view_config.accent, 26);
        dot_color = vd_rgba(view_config.accent, 255);
        label = "VERBINDE";
    } else if (view_connected) {
        pill_bg = vd_rgba(status_success_color(), 24);
        dot_color = vd_rgba(status_success_color(), 255);
        label = "PC";
        if (!view_online) {
            label = "D2 OFF";
            pill_bg = vd_rgba(view_config.accent, 24);
            dot_color = vd_rgba(view_config.accent, 255);
        }
    } else if (screen_settings && !view_settings.ip[0]) {
        pill_bg = vd_rgba(view_config.muted, 18);
        dot_color = vd_rgba(view_config.muted, 220);
        label = "SETUP";
    } else {
        pill_bg = vd_rgba(status_error_color(), 24);
        dot_color = vd_rgba(status_error_color(), 255);
        label = "OFFLINE";
    }
    ui_round_rect(pill_x, 14.0f, pill_w, 26.0f, 13.0f, pill_bg);
    ui_circle(pill_x + 16.0f, 27.0f, 4.0f, dot_color);
    ui_text(pill_x + 28.0f, 32.0f, 11.0f, dot_color, label);
    if (view_connecting || view_discovering) {
        ui_spinner(pill_x - 18.0f, 27.0f, 8.0f, spinner_angle, vd_rgba(view_config.accent, 255));
    }
}

static void draw_badge(const VdButton *button, float x, float y, float w) {
    const char *badge = badge_for(button);
    if (!badge || !badge[0]) return;
    float width = ui_text_width(13.0f, badge) + 16.0f;
    if (width > 72.0f) width = 72.0f;
    float badge_x = x + w - width - 14.0f;
    ui_round_rect(badge_x, y, width, 22.0f, 7.0f, vd_rgba(button->color, 46));
    char fitted[32];
    ui_text_fit(fitted, sizeof(fitted), badge, 12.0f, width - 10.0f);
    ui_text_center(badge_x + width * 0.5f, y + 16.0f, 12.0f, vd_rgba(button->color, 255), fitted);
}

static void draw_live_tile(const VdButton *button, int page_index, int button_index, int selected) {
    float x, y, w, h;
    tile_rect(button_index, &x, &y, &w, &h);
    if (h <= 0.0f) return;
    int compact = h < 160.0f;
    float icon_box = compact ? 34.0f : 46.0f;
    float icon_size = compact ? 18.0f : 24.0f;
    float veil_h = compact ? 54.0f : 74.0f;
    VdColor base = vd_mix(view_config.panel, button->color, 24);
    if (selected) base = vd_mix(base, button->color, 16);
    int pressed = (pressed_page == page_index && pressed_button == button_index && vd_time_ms() < pressed_until);
    ui_round_rect(x + 1.0f, y + 4.0f, w, h, 15.0f, vd_rgba((VdColor){0, 0, 0, 255}, 90));
    ui_round_rect(x, y, w, h, 15.0f, vd_rgba(base, 255));
    ui_round_rect(x + 1.0f, y + 1.0f, w - 2.0f, veil_h, 14.0f, vd_rgba(button->color, 28));
    if (selected) {
        ui_round_outline(x, y, w, h, 15.0f, 2.0f, vd_rgba(view_config.accent, 235));
    } else {
        ui_round_outline(x, y, w, h, 15.0f, 1.0f, vd_rgba((VdColor){255, 255, 255, 255}, 24));
    }
    if (pressed) ui_round_rect(x + 2.0f, y + 2.0f, w - 4.0f, h - 4.0f, 13.0f, vd_rgba((VdColor){255, 255, 255, 255}, 26));
    ui_round_rect(x + (compact ? 12.0f : 16.0f), y + (compact ? 10.0f : 16.0f), icon_box, icon_box, 12.0f,
                  vd_rgba(button->color, 38));
    ui_icon(button->icon, x + (compact ? 20.0f : 27.0f), y + (compact ? 18.0f : 27.0f), icon_size,
            vd_rgba(button->color, 255));

    char value[48] = "—";
    char label[40] = "LIVE";
    char sub[64] = "";
    const char *target = button->target;
    if (vd_streq(target, "postmaster")) {
        snprintf(value, sizeof(value), "%d", view_status.postmaster_count);
        vd_copy(label, sizeof(label), "POSTFACH");
        vd_copy(sub, sizeof(sub), view_status.postmaster_count >= 30 ? "VOLL" : "frei");
    } else if (vd_streq(target, "vault")) {
        snprintf(value, sizeof(value), "%d", view_status.vault_count);
        vd_copy(label, sizeof(label), "TRESOR");
        vd_copy(sub, sizeof(sub), view_status.vault_count >= 500 ? "FAST VOLL" : "Platz");
    } else if (vd_streq(target, "xur")) {
        vd_copy(value, sizeof(value), view_status.xur_active ? "AKTIV" : "WEG");
        vd_copy(label, sizeof(label), "XÛR");
        vd_copy(sub, sizeof(sub), view_status.xur_active ? "Angebote da" : "nicht da");
    } else if (vd_streq(target, "reset")) {
        long long now = (long long)time(NULL) * 1000LL;
        long long left = view_status.reset_at > now ? view_status.reset_at - now : 0;
        long long hours = left / 3600000LL;
        long long days = hours / 24;
        snprintf(value, sizeof(value), "%lldd %02lldh", days, hours % 24);
        vd_copy(label, sizeof(label), "RESET");
        vd_copy(sub, sizeof(sub), left > 0 ? "bis Weekly" : "jetzt");
    } else if (vd_streq(target, "nightfall")) {
        ui_text_fit(value, sizeof(value), view_status.nightfall[0] ? view_status.nightfall : "—", 22.0f, w - 32.0f);
        vd_copy(label, sizeof(label), "NIGHTFALL");
        vd_copy(sub, sizeof(sub), "aktuelle Aktivität");
    }
    ui_text(x + 16.0f, y + (compact ? 58.0f : 108.0f), compact ? 9.0f : 11.0f,
            vd_rgba(view_config.muted, 210), label);
    char value_fit[48];
    float value_size = compact ? 20.0f : (vd_streq(target, "nightfall") ? 22.0f : 30.0f);
    ui_text_fit(value_fit, sizeof(value_fit), value, value_size, w - 32.0f);
    ui_text(x + 16.0f, y + (compact ? 82.0f : 146.0f), value_size,
            vd_rgba(view_config.text, 250), value_fit);
    char sub_fit[64];
    ui_text_fit(sub_fit, sizeof(sub_fit), sub, compact ? 9.0f : 10.0f, w - 32.0f);
    ui_text(x + 16.0f, y + h - (compact ? 13.0f : 18.0f), compact ? 9.0f : 10.0f,
            vd_rgba(button->color, 220), sub_fit);
}

static const VdView *tile_loadout_view(const VdButton *button) {
    if (!view_status_ready || !button) return 0;
    if (!vd_streq(button->op, "loadout") && !vd_streq(button->op, "loadout-detail")) return 0;
    char key[96];
    snprintf(key, sizeof(key), "loadout:%.87s", button->target);
    int index = find_view(key);
    if (index < 0) return 0;
    return &view_status.views[index];
}

static void draw_tile(int page_index, int button_index, int selected) {
    if (page_index < 0 || page_index >= view_config.page_count) return;
    const VdButton *button = &view_config.pages[page_index].buttons[button_index];
    if (vd_streq(button->op, "live")) {
        draw_live_tile(button, page_index, button_index, selected);
        return;
    }
    float x, y, w, h;
    tile_rect(button_index, &x, &y, &w, &h);
    if (h <= 0.0f) return;
    int compact = h < 160.0f;
    float icon_box = compact ? 34.0f : 46.0f;
    float icon_size = compact ? 18.0f : 24.0f;
    float veil_h = compact ? 54.0f : 74.0f;
    if (button->hidden) {
        ui_round_rect(x, y, w, h, 15.0f, vd_rgba(view_config.panel, 120));
        ui_round_outline(x, y, w, h, 15.0f, 1.0f, vd_rgba(view_config.muted, 35));
        ui_text_center(x + w * 0.5f, y + h * 0.5f + 4.0f, 10.0f,
                       vd_rgba(view_config.muted, 100), "AUSGEBLENDET");
        return;
    }

    int empty = vd_streq(button->op, "none") && !button->label[0];
    const VdView *loadout_view = empty ? 0 : tile_loadout_view(button);
    int icon_strip = loadout_view && loadout_view->icon_count > 1;
    VdColor base = vd_mix(view_config.panel, button->color, empty ? 6 : 18);
    if (selected) base = vd_mix(base, button->color, 16);
    int pressed = (pressed_page == page_index && pressed_button == button_index && vd_time_ms() < pressed_until);

    /* Schatten */
    ui_round_rect(x + 1.0f, y + 4.0f, w, h, 15.0f, vd_rgba((VdColor){0, 0, 0, 255}, 90));
    ui_round_rect(x, y, w, h, 15.0f, vd_rgba(base, 255));
    /* Farbschleier oben */
    ui_round_rect(x + 1.0f, y + 1.0f, w - 2.0f, veil_h, 14.0f, vd_rgba(button->color, empty ? 8 : 22));
    if (selected) {
        ui_round_outline(x, y, w, h, 15.0f, 2.0f, vd_rgba(view_config.accent, 235));
        ui_round_outline(x - 2.0f, y - 2.0f, w + 4.0f, h + 4.0f, 17.0f, 1.0f, vd_rgba(view_config.accent, 55));
    } else {
        ui_round_outline(x, y, w, h, 15.0f, 1.0f, vd_rgba((VdColor){255, 255, 255, 255}, 24));
    }

    /* Icon */
    unsigned int icon_color = vd_rgba(button->color, empty ? 120 : 255);
    if (icon_strip) {
        for (int slot = 0; slot < loadout_view->icon_count && slot < 4; slot++) {
            if (!loadout_view->icons[slot][0]) continue;
            int column = slot % 2;
            int row = slot / 2;
            float ix = x + (compact ? 12.0f : 15.0f) + (float)column * (compact ? 23.0f : 31.0f);
            float iy = y + (compact ? 8.0f : 14.0f) + (float)row * (compact ? 23.0f : 31.0f);
            float box = compact ? 20.0f : 28.0f;
            float glyph = compact ? 15.0f : 22.0f;
            ui_round_rect(ix - 2.0f, iy - 2.0f, box, box, compact ? 6.0f : 8.0f,
                          vd_rgba(button->color, 34));
            ui_icon(loadout_view->icons[slot], ix, iy, glyph, icon_color);
            if (loadout_view->icon_missing & (1 << slot)) {
                ui_circle(ix + box - 4.0f, iy + 4.0f, 3.0f,
                          vd_rgba(status_warn_color(), 255));
            }
        }
    } else {
        ui_round_rect(x + (compact ? 12.0f : 16.0f), y + (compact ? 10.0f : 16.0f), icon_box, icon_box, 12.0f,
                      vd_rgba(button->color, empty ? 12 : 38));
        ui_icon(button->icon, x + (compact ? 20.0f : 27.0f), y + (compact ? 18.0f : 27.0f), icon_size, icon_color);
    }

    if (pressed) {
        ui_round_rect(x + 2.0f, y + 2.0f, w - 4.0f, h - 4.0f, 13.0f,
                      vd_rgba((VdColor){255, 255, 255, 255}, 26));
    }

    draw_badge(button, x, y + (compact ? 8.0f : 12.0f), w);

    char label1[VD_MAX_LABEL];
    char label2[VD_MAX_LABEL];
    char sub1[VD_MAX_SUB];
    char sub2[VD_MAX_SUB];
    float label_size = compact ? 15.0f : 20.0f;
    const char *label_text = button->label[0] ? button->label : "Leer";
    ui_text_wrap2(label1, sizeof(label1), label2, sizeof(label2), label_text, label_size, w - (compact ? 24.0f : 32.0f));
    if (label2[0] || strstr(label1, "…")) {
        label_size = compact ? 13.0f : 18.0f;
        ui_text_wrap2(label1, sizeof(label1), label2, sizeof(label2), label_text, label_size, w - (compact ? 24.0f : 32.0f));
    }
    if (strstr(label2, "…") || strstr(label1, "…")) {
        label_size = compact ? 12.0f : 16.0f;
        ui_text_wrap2(label1, sizeof(label1), label2, sizeof(label2), label_text, label_size, w - (compact ? 24.0f : 32.0f));
    }
    ui_text_wrap2(sub1, sizeof(sub1), sub2, sizeof(sub2), button->sub, compact ? 10.0f : 13.0f,
                  w - (compact ? 24.0f : 32.0f));

    float label_y = compact ? y + (label2[0] ? 56.0f : 62.0f) : y + (label2[0] ? 101.0f : 110.0f);
    ui_text(x + 17.0f, label_y, label_size, vd_rgba(view_config.text, empty ? 130 : 255), label1);
    if (label2[0]) {
        ui_text(x + 17.0f, label_y + label_size + 2.0f, label_size, vd_rgba(view_config.text, empty ? 120 : 245), label2);
    }
    if (sub1[0]) {
        float sub_y = compact ? y + (label2[0] ? 82.0f : 88.0f) : (label2[0] ? y + 143.0f : y + 134.0f);
        ui_text(x + 17.0f, sub_y, compact ? 10.0f : 13.0f, vd_rgba(view_config.muted, 235), sub1);
        if (sub2[0]) {
            ui_text(x + 17.0f, sub_y + (compact ? 11.0f : 14.0f), compact ? 9.0f : 12.0f,
                    vd_rgba(view_config.muted, 205), sub2);
        }
    }

    ui_text(x + 17.0f, compact ? y + h - 20.0f : y + 170.0f, compact ? 8.0f : 10.0f,
            vd_rgba(button->color, 210), op_hint(button->op));
    ui_rect(x + 15.0f, y + h - 3.0f, w - 30.0f, 2.0f, vd_rgba(button->color, empty ? 70 : 190));
}

static int notice_groups(int *out, int max) {
    int count = 0;
    for (int i = 0; i < view_status.notice_count && count < max; i++) {
        const char *title = view_status.notices[i].title[0] ? view_status.notices[i].title : view_status.notices[i].type;
        int duplicate = 0;
        for (int j = 0; j < i; j++) {
            const char *other = view_status.notices[j].title[0] ? view_status.notices[j].title : view_status.notices[j].type;
            if (vd_streq(title, other)) {
                duplicate = 1;
                break;
            }
        }
        if (!duplicate) out[count++] = i;
    }
    return count;
}

static int notice_group_size(int index) {
    const VdNotice *notice = &view_status.notices[index];
    const char *title = notice->title[0] ? notice->title : notice->type;
    int count = 0;
    for (int i = 0; i < view_status.notice_count; i++) {
        const VdNotice *other = &view_status.notices[i];
        const char *other_title = other->title[0] ? other->title : other->type;
        if (vd_streq(title, other_title)) count++;
    }
    return count;
}

static void draw_notices(void) {
    ui_rect(0.0f, 0.0f, SCREEN_W, SCREEN_H, vd_rgba((VdColor){0, 0, 0, 255}, 190));
    float x = 100.0f;
    float y = 70.0f;
    float w = 760.0f;
    float h = 404.0f;
    ui_round_rect(x, y, w, h, 18.0f, vd_rgba(view_config.panel, 250));
    ui_round_outline(x, y, w, h, 18.0f, 1.0f, vd_rgba(view_config.accent, 70));
    ui_text(x + 28.0f, y + 38.0f, 22.0f, vd_rgba(view_config.accent, 255), "Benachrichtigungen");
    char head[48];
    snprintf(head, sizeof(head), "%d neu · Kreis = schließen", unseen_notices());
    ui_text_right(x + w - 28.0f, y + 38.0f, 11.0f, vd_rgba(view_config.muted, 220), head);
    if (view_status.notice_count <= 0) {
        ui_text_center(x + w * 0.5f, y + 180.0f, 15.0f, vd_rgba(view_config.muted, 220), "Noch keine Benachrichtigungen.");
    } else {
        int groups[6];
        int shown = notice_groups(groups, 6);
        for (int g = 0; g < shown; g++) {
            int i = groups[g];
            const VdNotice *notice = &view_status.notices[i];
            int muted = notice_muted(notice);
            int repeats = notice_group_size(i);
            float row_y = y + 62.0f + (float)g * 52.0f;
            ui_round_rect(x + 18.0f, row_y, w - 36.0f, 44.0f, 8.0f,
                          vd_rgba(view_config.bg, muted ? 150 : 210));
            char title[80];
            if (repeats > 1) {
                snprintf(title, sizeof(title), "%s ×%d", notice->title[0] ? notice->title : notice->type, repeats);
            } else {
                ui_text_fit(title, sizeof(title), notice->title[0] ? notice->title : notice->type, 13.0f, 380.0f);
            }
            ui_text(x + 30.0f, row_y + 18.0f, 13.0f,
                    vd_rgba(view_config.text, muted ? 130 : 245), title);
            char body[128];
            ui_text_fit(body, sizeof(body), notice->body, 11.0f, w - 330.0f);
            ui_text(x + 30.0f, row_y + 34.0f, 11.0f,
                    vd_rgba(view_config.muted, muted ? 120 : 225), body);
            ui_round_rect(x + w - 112.0f, row_y + 10.0f, 78.0f, 24.0f, 6.0f,
                          muted ? vd_rgba(view_config.muted, 70) : vd_rgba(view_config.accent, 55));
            ui_text_center(x + w - 73.0f, row_y + 26.0f, 9.0f,
                           muted ? vd_rgba(view_config.text, 180) : vd_rgba(view_config.accent, 230),
                           muted ? "STUMM" : "AKTIV");
            if (notice->action[0]) {
                ui_text_right(x + w - 128.0f, row_y + 26.0f, 10.0f,
                              vd_rgba(view_config.accent, 190), "›");
            }
            if (notice->at > notices_seen_at && !muted) {
                ui_circle(x + w - 130.0f, row_y + 22.0f, 4.0f, vd_rgba(view_config.accent, 255));
            }
        }
    }
    ui_text_center(x + w * 0.5f, y + h - 18.0f, 10.0f, vd_rgba(view_config.muted, 160),
                   "Zeile = öffnen  ·  AKTIV/STUMM = umschalten  ·  Kreis = schließen");
}

static void draw_diagnostics(void) {
    if (!diagnostic_open) return;
    ui_rect(0.0f, 0.0f, SCREEN_W, SCREEN_H, vd_rgba((VdColor){0, 0, 0, 255}, 190));
    float x = 150.0f;
    float y = 70.0f;
    float w = 660.0f;
    float h = 448.0f;
    ui_round_rect(x, y, w, h, 20.0f, vd_rgba(view_config.panel, 252));
    ui_round_outline(x, y, w, h, 20.0f, 1.0f, vd_rgba(view_config.accent, 80));
    ui_rect(x + 24.0f, y + 28.0f, 3.0f, 40.0f, vd_rgba(view_config.accent, 235));
    ui_text(x + 38.0f, y + 52.0f, 25.0f, vd_rgba(view_config.text, 255), "Diagnose");
    ui_text(x + 38.0f, y + 74.0f, 12.0f, vd_rgba(view_config.muted, 220), "Vita Deck – System- und Verbindungsstatus");

    SceKernelFreeMemorySizeInfo mem;
    memset(&mem, 0, sizeof(mem));
    mem.size = sizeof(mem);
    int mem_ok = sceKernelGetFreeMemorySize(&mem) == 0;
    int ram_mb = mem_ok ? (int)(mem.size_user / (1024 * 1024)) : -1;
    int vram_mb = mem_ok ? (int)(mem.size_cdram / (1024 * 1024)) : -1;
    static uint64_t last_mem_log = 0;
    uint64_t mem_now = vd_time_ms();
    if (mem_now - last_mem_log > 5000ULL) {
        last_mem_log = mem_now;
        if (mem_ok) {
            vd_log("free memory ram=%d MB vram=%d MB", ram_mb, vram_mb);
        } else {
            vd_log("free memory unavailable");
        }
    }

    char lines[11][160];
    int count = 0;
    snprintf(lines[count++], sizeof(lines[0]), "Version|%s", VD_APP_VERSION);
    snprintf(lines[count++], sizeof(lines[0]), "Deck|%d Seiten · %d Tasten", view_config.page_count,
             view_config.page_count * VD_BUTTONS_PER_PAGE);
    snprintf(lines[count++], sizeof(lines[0]), "Status|%d Ansichten · %s", view_status.view_count,
             view_online ? "D2 online" : "D2 offline");
    if (ram_mb >= 0) snprintf(lines[count++], sizeof(lines[0]), "RAM frei|%d MB", ram_mb);
    else snprintf(lines[count++], sizeof(lines[0]), "RAM frei|unbekannt");
    if (vram_mb >= 0) snprintf(lines[count++], sizeof(lines[0]), "VRAM frei|%d MB", vram_mb);
    else snprintf(lines[count++], sizeof(lines[0]), "VRAM frei|unbekannt");
    snprintf(lines[count++], sizeof(lines[0]), "Server|%s:%d",
             view_settings.ip[0] ? view_settings.ip : "—", view_settings.port);
    if (count < 11 && view_status.server_fingerprint[0]) {
        snprintf(lines[count++], sizeof(lines[0]), "Fingerprint|%s", view_status.server_fingerprint);
    }
    if (count < 11) {
        snprintf(lines[count++], sizeof(lines[0]), "Latenz|%d ms", view_latency);
    }
    snprintf(lines[count++], sizeof(lines[0]), "Cache|%s · %d fps",
             safe_mode ? "ignoriert (Safe Mode)" : "aktiv", fps_value);
    if (count < 11) {
        snprintf(lines[count++], sizeof(lines[0]), "Eingabe|0x%08X · 0x%08X",
                 last_raw_buttons, last_pressed_buttons);
    }
    if (count < 11 && view_last_action_at > 0) {
        snprintf(lines[count++], sizeof(lines[0]), "Letzte Aktion|%s", view_last_action_ok ? "OK" : "Fehler");
    }
    if (count < 11 && (offline_queue_count > 0 || offline_inflight_active)) {
        snprintf(lines[count++], sizeof(lines[0]), "Offline-Warteschlange|%d",
                 offline_queue_count + (offline_inflight_active ? 1 : 0));
    }
    if (count < 11 && recent_action_count > 0) {
        snprintf(lines[count++], sizeof(lines[0]), "Verlauf 1|%.80s", recent_actions[0]);
    }
    if (count < 11 && recent_action_count > 1) {
        snprintf(lines[count++], sizeof(lines[0]), "Verlauf 2|%.80s", recent_actions[1]);
    }
    if (count < 11 && view_error[0]) {
        snprintf(lines[count++], sizeof(lines[0]), "Letzter Fehler|%.120s", view_error);
    }
    if (count > 11) count = 11;

    float row_y = y + 104.0f;
    for (int i = 0; i < count; i++) {
        char *sep = strchr(lines[i], '|');
        if (!sep) continue;
        *sep = '\0';
        char value[128];
        ui_text_fit(value, sizeof(value), sep + 1, 13.0f, 390.0f);
        ui_text(x + 38.0f, row_y + (float)i * 25.5f, 12.0f, vd_rgba(view_config.muted, 220), lines[i]);
        ui_text_right(x + w - 38.0f, row_y + (float)i * 25.5f, 13.0f, vd_rgba(view_config.text, 240), value);
    }

    float button_y = y + h - 62.0f;
    ui_round_rect(x + 38.0f, button_y, 140.0f, 42.0f, 10.0f, vd_rgba(view_config.bg, 235));
    ui_round_outline(x + 38.0f, button_y, 140.0f, 42.0f, 10.0f, 1.0f, vd_rgba(view_config.accent, 100));
    ui_text_center(x + 108.0f, button_y + 26.0f, 11.0f, vd_rgba(view_config.text, 235), "CACHE");

    ui_round_rect(x + 186.0f, button_y, 140.0f, 42.0f, 10.0f, vd_rgba(view_config.bg, 235));
    ui_round_outline(x + 186.0f, button_y, 140.0f, 42.0f, 10.0f, 1.0f, vd_rgba(view_config.accent, 100));
    ui_text_center(x + 256.0f, button_y + 26.0f, 11.0f, vd_rgba(view_config.text, 235), "NEU LADEN");

    ui_round_rect(x + 334.0f, button_y, 140.0f, 42.0f, 10.0f, vd_rgba(view_config.bg, 235));
    ui_round_outline(x + 334.0f, button_y, 140.0f, 42.0f, 10.0f, 1.0f, vd_rgba(view_config.accent, 100));
    ui_text_center(x + 404.0f, button_y + 26.0f, 11.0f, vd_rgba(view_config.text, 235), "LOGS");

    ui_round_rect(x + 482.0f, button_y, 140.0f, 42.0f, 10.0f, vd_rgba(view_config.bg, 235));
    ui_round_outline(x + 482.0f, button_y, 140.0f, 42.0f, 10.0f, 1.0f, vd_rgba(view_config.muted, 90));
    ui_text_center(x + 552.0f, button_y + 26.0f, 11.0f, vd_rgba(view_config.text, 235), "SCHLIESSEN");
}

static void apply_pixel_shift(void) {
    static const int offsets[4][2] = {{0, 0}, {1, 0}, {0, 1}, {-1, 0}};
    int phase = (int)((vd_time_ms() / 1800000ULL) % 4ULL);
    ui_set_shift((float)offsets[phase][0], (float)offsets[phase][1]);
}

static void draw_footer(void) {
    float label_y = 484.0f;
    float value_y = 508.0f;
    float starts[4] = {22.0f, 190.0f, 358.0f, 526.0f};
    if (view_status_ready && view_status.chip_count > 0) {
        for (int i = 0; i < view_status.chip_count && i < 4; i++) {
            const VdChip *chip = &view_status.chips[i];
            ui_text(starts[i], label_y, 10.0f, vd_rgba(view_config.muted, 190), chip->label);
            ui_text(starts[i], value_y, 15.0f, tone_color(chip->tone), chip->value);
        }
    } else {
        const char *labels[4] = {"POSTSTELLE", "TRESOR", "XÛR", "RESET"};
        const char *values[4] = {"—", "—", "—", "—"};
        for (int i = 0; i < 4; i++) {
            ui_text(starts[i], label_y, 10.0f, vd_rgba(view_config.muted, 150), labels[i]);
            ui_text(starts[i], value_y, 15.0f, vd_rgba(view_config.muted, 150), values[i]);
        }
    }

    int pages = view_config_ready ? view_config.page_count : 0;
    if (pages > 0) {
        float nav_y = 502.0f;
        unsigned int nav_color = vd_rgba(view_config.muted, 200);
        ui_line(708.0f, nav_y, 698.0f, nav_y + 7.0f, 2.4f, nav_color);
        ui_line(698.0f, nav_y + 7.0f, 708.0f, nav_y + 14.0f, 2.4f, nav_color);
        ui_line(898.0f, nav_y, 908.0f, nav_y + 7.0f, 2.4f, nav_color);
        ui_line(908.0f, nav_y + 7.0f, 898.0f, nav_y + 14.0f, 2.4f, nav_color);
        char indicator[32];
        snprintf(indicator, sizeof(indicator), "%d / %d", selected_page + 1, pages);
        ui_text_center(803.0f, 513.0f, 13.0f, vd_rgba(view_config.text, 220), indicator);
    }

    if (view_action_pending && view_status.action_running && view_status.action_total > 0) {
        char line[140];
        snprintf(line, sizeof(line), "AKTION: %s · %d/%d",
                 view_status.action_label[0] ? view_status.action_label : "LÄUFT",
                 view_status.action_current, view_status.action_total);
        ui_text(22.0f, 532.0f, 10.0f, vd_rgba(view_config.accent2, 235), line);
    } else if (view_status.read_only) {
        ui_text(22.0f, 532.0f, 10.0f, vd_rgba(view_config.accent, 235),
                "NUR LESEN · DESTINY 2 TOOL");
    } else if (!view_connected) {
        if (view_connecting) {
            ui_text(22.0f, 532.0f, 10.0f, vd_rgba(view_config.accent, 230),
                    "VERBINDE MIT DEM PC …");
        } else if (!view_settings.ip[0]) {
            ui_text(22.0f, 532.0f, 10.0f, vd_rgba(view_config.muted, 190),
                    "SETUP  ·  START = EINSTELLUNGEN");
        } else {
            ui_text(22.0f, 532.0f, 10.0f, vd_rgba(status_error_color(), 235),
                    "OFFLINE  ·  SELECT = VERBINDEN");
        }
    } else if (view_last_action_at > 0 && vd_time_ms() - view_last_action_at < 60000) {
        char line[120];
        char ago[32];
        char message[80];
        vd_format_ago(view_last_action_at, ago, sizeof(ago));
        ui_text_fit(message, sizeof(message), view_last_action_text, 10.0f, 430.0f);
        snprintf(line, sizeof(line), "AKTION %s  ·  %s", view_last_action_ok ? "OK" : "FEHLER", message);
        ui_text(22.0f, 532.0f, 10.0f,
                view_last_action_ok ? vd_rgba(status_success_color(), 230)
                                    : vd_rgba(status_error_color(), 235),
                line);
    } else if (view_status_at > 0) {
        char ago[48];
        char line[80];
        vd_format_ago(view_status_at, ago, sizeof(ago));
        snprintf(line, sizeof(line), "AKTUALISIERT %s", ago);
        ui_text(22.0f, 532.0f, 10.0f, vd_rgba(view_config.muted, 150), line);
    }

    if (pages > 1) {
        ui_text_right(944.0f, 532.0f, 10.0f, vd_rgba(view_config.muted, 110),
                      "L/R SEITE  ·  △ DIAG  ·  START EINSTELLUNGEN");
    } else {
        ui_text_right(944.0f, 532.0f, 10.0f, vd_rgba(view_config.muted, 110),
                      "△ DIAG  ·  START EINSTELLUNGEN");
    }
}

static void draw_onboarding(void) {
    float x = 160.0f;
    float y = 88.0f;
    float w = 640.0f;
    float h = 372.0f;
    ui_round_rect(x, y, w, h, 20.0f, vd_rgba(view_config.panel, 245));
    ui_round_outline(x, y, w, h, 20.0f, 1.0f, vd_rgba(view_config.accent, 60));
    ui_image("app0:logo.png", x + w * 0.5f - 46.0f, y + 16.0f, 92.0f, 92.0f);
    ui_text_center(x + w * 0.5f, y + 140.0f, 28.0f, vd_rgba(view_config.accent, 255), "VITA DECK");
    ui_text_center(x + w * 0.5f, y + 168.0f, 14.0f, vd_rgba(view_config.muted, 230), "Dein Destiny-2-Tool auf der PlayStation Vita.");
    if (view_error[0]) {
        char fitted[160];
        ui_text_fit(fitted, sizeof(fitted), view_error, 13.0f, w - 60.0f);
        ui_text_center(x + w * 0.5f, y + 200.0f, 13.0f, vd_rgba((VdColor){255, 99, 99, 255}, 255), fitted);
    } else if (view_connecting) {
        ui_text_center(x + w * 0.5f, y + 200.0f, 13.0f, vd_rgba(view_config.accent, 255), "Verbinde mit dem PC …");
    } else {
        ui_text_center(x + w * 0.5f, y + 200.0f, 13.0f, vd_rgba(view_config.muted, 220), "Noch keine Verbindung eingerichtet.");
    }

    ui_round_rect(x + 60.0f, y + 230.0f, 240.0f, 48.0f, 12.0f, vd_rgba(view_config.accent, 235));
    ui_text_center(x + 180.0f, y + 260.0f, 15.0f, vd_rgba((VdColor){255, 255, 255, 255}, 255),
                   view_settings.ip[0] ? "ERNEUT VERSUCHEN" : "SERVER SUCHEN");
    ui_round_rect(x + 340.0f, y + 230.0f, 240.0f, 48.0f, 12.0f, vd_rgba(view_config.panel, 255));
    ui_round_outline(x + 340.0f, y + 230.0f, 240.0f, 48.0f, 12.0f, 1.0f, vd_rgba(view_config.muted, 80));
    ui_text_center(x + 460.0f, y + 260.0f, 15.0f, vd_rgba(view_config.text, 240), "EINSTELLUNGEN");
    if (view_settings.server_mac[0]) {
        ui_round_rect(x + 200.0f, y + 294.0f, 240.0f, 40.0f, 10.0f, vd_rgba(view_config.bg, 240));
        ui_round_outline(x + 200.0f, y + 294.0f, 240.0f, 40.0f, 10.0f, 1.0f, vd_rgba(view_config.accent2, 90));
        ui_text_center(x + 320.0f, y + 320.0f, 13.0f, vd_rgba(view_config.accent2, 240), "PC AUFWECKEN");
        ui_text_center(x + w * 0.5f, y + 352.0f, 11.0f, vd_rgba(view_config.muted, 150), "Sendet ein Wake-on-LAN-Paket an den zuletzt gekoppelten PC.");
    } else {
        ui_text_center(x + w * 0.5f, y + 322.0f, 11.0f, vd_rgba(view_config.muted, 150), "Tippe auf „Server suchen“ – PC und Vita müssen im selben WLAN sein.");
    }
}

static void draw_skeleton(void) {
    float pulse = 0.5f + 0.5f * sinf(spinner_angle * 1.4f);
    for (int i = 0; i < VD_BUTTONS_PER_PAGE; i++) {
        float x, y, w, h;
        tile_rect(i, &x, &y, &w, &h);
        if (h <= 0.0f) continue;
        VdColor base = vd_mix(view_config.panel, view_config.muted, 10 + (int)(16.0f * pulse));
        ui_round_rect(x, y, w, h, 15.0f, vd_rgba(base, (int)(150.0f + 70.0f * pulse)));
        ui_round_outline(x, y, w, h, 15.0f, 1.0f, vd_rgba(view_config.muted, 40));
    }
}

/* Seiten-Hintergruende: ux0:data/vitadeck/backgrounds/page<N>.png (1-basiert).
   Wird einmal pro Seite geprueft und nur bei Treffer als Vollbild gezeichnet. */
static unsigned char page_bg_state[VD_MAX_PAGES];
static char page_bg_path[VD_MAX_PAGES][80];

static int page_background_probe(int page) {
    if (page < 0 || page >= VD_MAX_PAGES) return 0;
    if (page_bg_state[page]) return page_bg_state[page] == 2;
    snprintf(page_bg_path[page], sizeof(page_bg_path[page]),
             "ux0:data/vitadeck/backgrounds/page%d.png", page + 1);
    int fd = sceIoOpen(page_bg_path[page], SCE_O_RDONLY, 0);
    if (fd >= 0) {
        sceIoClose(fd);
        page_bg_state[page] = 2;
        vd_log("page background page=%d %s", page + 1, page_bg_path[page]);
    } else {
        page_bg_state[page] = 1;
    }
    return page_bg_state[page] == 2;
}

static void draw_page_background(int page) {
    if (page < 0 || page >= VD_MAX_PAGES) return;
    if (!page_background_probe(page)) return;
    if (gallery_close_probe) vd_phase_now("bg-load");
    ui_image_cover(page_bg_path[page], 0.0f, 0.0f, SCREEN_W, SCREEN_H);
    if (gallery_close_probe) vd_phase_now("bg-loaded");
    /* Dezente Abdunklung, damit Kacheln und Text lesbar bleiben. */
    ui_rect(0.0f, 0.0f, SCREEN_W, SCREEN_H, vd_rgba((VdColor){8, 8, 10, 255}, 105));
}

static void draw_deck(void) {
    ui_background(view_config.bg, view_config.panel, view_config.accent);
    draw_page_background(selected_page);
    draw_header();

    if (!view_config_ready) {
        if (view_connecting || view_connected) draw_skeleton();
        else draw_onboarding();
        draw_footer();
        return;
    }

    for (int i = 0; i < VD_BUTTONS_PER_PAGE; i++) {
        draw_tile(selected_page, i, i == selected_button);
    }
    draw_footer();
}

static void draw_settings(void) {
    ui_background(view_config.bg, view_config.panel, view_config.accent);
    draw_header();

    float x = SETTINGS_X;
    float y = SETTINGS_Y;
    float w = SETTINGS_W;
    float h = SETTINGS_H;
    ui_round_rect(x, y, w, h, 20.0f, vd_rgba(view_config.panel, 248));
    ui_round_outline(x, y, w, h, 20.0f, 1.0f, vd_rgba(view_config.accent, 55));
    ui_text(x + 30.0f, y + 38.0f, 24.0f, vd_rgba(view_config.accent, 255), "Einstellungen");
    float profile_x = x + w - 360.0f;
    float profile_y = y + 18.0f;
    ui_round_rect(profile_x, profile_y, 150.0f, 34.0f, 9.0f, vd_rgba(view_config.bg, 225));
    ui_round_outline(profile_x, profile_y, 150.0f, 34.0f, 9.0f, 1.0f, vd_rgba(view_config.accent, 110));
    char profile_text[40];
    snprintf(profile_text, sizeof(profile_text), "‹  PROFIL %d/3  ›", draft.profile);
    ui_text_center(profile_x + 75.0f, profile_y + 22.0f, 11.0f, vd_rgba(view_config.text, 235), profile_text);
    float font_x = profile_x + 158.0f;
    ui_round_rect(font_x, profile_y, 110.0f, 34.0f, 9.0f, vd_rgba(view_config.bg, 225));
    ui_round_outline(font_x, profile_y, 110.0f, 34.0f, 9.0f, 1.0f, vd_rgba(view_config.muted, 80));
    char font_text[32];
    snprintf(font_text, sizeof(font_text), "Aa  %d%%", runtime_font_percent);
    ui_text_center(font_x + 55.0f, profile_y + 22.0f, 10.0f, vd_rgba(view_config.text, 225), font_text);
    float lang_x = font_x + 118.0f;
    ui_round_rect(lang_x, profile_y, 84.0f, 34.0f, 9.0f, vd_rgba(view_config.bg, 225));
    ui_round_outline(lang_x, profile_y, 84.0f, 34.0f, 9.0f, 1.0f, vd_rgba(view_config.muted, 80));
    ui_text_center(lang_x + 42.0f, profile_y + 22.0f, 11.0f, vd_rgba(view_config.text, 225),
                   draft.language ? "EN" : "DE");
    char subtitle[160];
    const char *profile_label = draft.profile_name[0] ? draft.profile_name : "Profil";
    if (draft.ip[0]) {
        if (draft.pin[0]) {
            snprintf(subtitle, sizeof(subtitle), "%s %d/3 · Server: %s:%d · PIN: %d Ziffern%s",
                     profile_label, draft.profile, draft.ip, draft.port, (int)strlen(draft.pin),
                     draft.device_token[0] ? " · Gerät gekoppelt" : "");
        } else {
            snprintf(subtitle, sizeof(subtitle), "%s %d/3 · Server: %s:%d · PIN fehlt",
                     profile_label, draft.profile, draft.ip, draft.port);
        }
    } else {
        vd_copy(subtitle, sizeof(subtitle), "Server-IP, Port und PIN der Vita-Deck-Brücke.");
    }
    ui_text(x + 30.0f, y + 62.0f, 13.0f, vd_rgba(view_config.muted, 220), subtitle);
    if (view_error[0]) {
        char error_line[160];
        ui_text_fit(error_line, sizeof(error_line), view_error, 9.0f, 720.0f);
        ui_text(x + 30.0f, y + 78.0f, 9.0f, vd_rgba(status_error_color(), 235), error_line);
    }

    const char *labels[3] = {"Server-IP", "Port", "PIN/Code"};
    for (int i = 0; i < 3; i++) {
        float fy = y + FIELD_Y0 - SETTINGS_Y + (float)i * FIELD_GAP;
        float fx = FIELD_X;
        ui_round_rect(fx, fy, FIELD_W, FIELD_H, 11.0f, vd_rgba(view_config.bg, 220));
        if (i == edit_index) {
            ui_round_outline(fx, fy, FIELD_W, FIELD_H, 11.0f, 1.6f, vd_rgba(view_config.accent, 200));
        } else {
            ui_round_outline(fx, fy, FIELD_W, FIELD_H, 11.0f, 1.0f, vd_rgba(view_config.muted, 50));
        }
        ui_text(fx + 18.0f, fy + 31.0f, 13.0f, vd_rgba(view_config.muted, 220), labels[i]);
        char value[64];
        if (i == 0) {
            vd_copy(value, sizeof(value), draft.ip[0] ? draft.ip : "Noch nicht gewählt");
        } else if (i == 1) {
            snprintf(value, sizeof(value), "%d", draft.port);
        } else {
            if (draft.pin[0]) {
                size_t pin_len = strlen(draft.pin);
                for (size_t p = 0; p < pin_len && p < sizeof(value) - 1; p++) value[p] = '*';
                value[pin_len < sizeof(value) ? pin_len : sizeof(value) - 1] = '\0';
            } else {
                vd_copy(value, sizeof(value), "PIN eintragen");
            }
        }
        ui_text(fx + 210.0f, fy + 31.0f, 16.0f, vd_rgba(view_config.text, 245), value);
        ui_text_right(fx + FIELD_W - 18.0f, fy + 31.0f, 12.0f, vd_rgba(view_config.accent, 180), "ÄNDERN");
    }

    float button_y = y + 292.0f;
    /* Suchen */
    ui_round_rect(FIELD_X, button_y, 220.0f, 44.0f, 11.0f, vd_rgba(view_config.bg, 235));
    ui_round_outline(FIELD_X, button_y, 220.0f, 44.0f, 11.0f, 1.0f, vd_rgba(view_config.muted, 70));
    if (view_discovering) {
        ui_spinner(FIELD_X + 38.0f, button_y + 22.0f, 8.0f, spinner_angle, vd_rgba(view_config.accent, 255));
        ui_text(FIELD_X + 58.0f, button_y + 27.0f, 13.0f, vd_rgba(view_config.text, 230), "Suche läuft …");
    } else {
        ui_text_center(FIELD_X + 110.0f, button_y + 27.0f, 13.0f, vd_rgba(view_config.text, 230), "SERVER SUCHEN");
    }

    /* Speichern */
    ui_round_rect(FIELD_X + 232.0f, button_y, 300.0f, 44.0f, 11.0f, vd_rgba(view_config.accent, 235));
    ui_text_center(FIELD_X + 382.0f, button_y + 27.0f, 14.0f, vd_rgba((VdColor){20, 15, 5, 255}, 255), "SPEICHERN & VERBINDEN");

    /* Zurück */
    ui_round_rect(FIELD_X + 544.0f, button_y, 176.0f, 44.0f, 11.0f, vd_rgba(view_config.bg, 235));
    ui_round_outline(FIELD_X + 544.0f, button_y, 176.0f, 44.0f, 11.0f, 1.0f, vd_rgba(view_config.muted, 70));
    ui_text_center(FIELD_X + 632.0f, button_y + 27.0f, 13.0f, vd_rgba(view_config.text, 230), "ZURÜCK");

    /* Gefundene Server */
    float list_y = y + 356.0f;
    ui_text(FIELD_X, list_y, 10.0f, vd_rgba(view_config.muted, 180), "GEFUNDENE SERVER");
    ui_text_right(FIELD_X + FIELD_W, list_y, 10.0f, vd_rgba(view_config.accent, 230), "QR-CODE SCANNEN");
    ui_text_right(FIELD_X + FIELD_W - 190.0f, list_y, 10.0f, vd_rgba(view_config.accent, 230), "ANZEIGE");
    if (view_discovery_count == 0) {
        ui_text(FIELD_X, list_y + 24.0f, 11.0f, vd_rgba(view_config.muted, 130),
                view_discovering ? "Suche im WLAN …" : "Noch keine Suche. Alternativ IP manuell eintragen.");
    } else {
        int rows = view_discovery_count > 3 ? 3 : view_discovery_count;
        for (int i = 0; i < rows; i++) {
            float ry = list_y + 6.0f + (float)i * 27.0f;
            int is_selected = i == settings_selected_server;
            ui_round_rect(FIELD_X, ry, FIELD_W, 24.0f, 7.0f,
                          is_selected ? vd_rgba(view_config.accent, 32) : vd_rgba(view_config.bg, 210));
            if (is_selected) {
                ui_round_outline(FIELD_X, ry, FIELD_W, 24.0f, 7.0f, 1.2f, vd_rgba(view_config.accent, 180));
            }
            char line[128];
            snprintf(line, sizeof(line), "%s", view_discovery[i].name[0] ? view_discovery[i].name : "Vita-Deck-PC");
            ui_text(FIELD_X + 12.0f, ry + 17.0f, 12.0f, vd_rgba(view_config.text, 235), line);
            snprintf(line, sizeof(line), "%.63s:%d", view_discovery[i].ip, view_discovery[i].port);
            ui_text_right(FIELD_X + FIELD_W - 12.0f, ry + 17.0f, 11.0f, vd_rgba(view_config.accent, 220), line);
        }
        if (view_discovery_count > 3) {
            char more[48];
            snprintf(more, sizeof(more), "+%d weitere", view_discovery_count - 3);
            ui_text_right(FIELD_X + FIELD_W, list_y, 10.0f, vd_rgba(view_config.muted, 150), more);
        }
    }

    update_wifi_ip();
    char wifi[96];
    if (wifi_ip[0]) {
        snprintf(wifi, sizeof(wifi), "WLAN: %s  ·  %s", wifi_ip,
                 view_connected ? (view_online ? "PC & D2 verbunden" : "PC verbunden, D2 offline") : (view_connecting ? "verbinde …" : "PC offline"));
    } else {
        vd_copy(wifi, sizeof(wifi), "WLAN: nicht verbunden");
    }
    ui_text(20.0f, 526.0f, 11.0f, vd_rgba(view_config.muted, 170), wifi);
    ui_text_right(944.0f, 526.0f, 10.0f, vd_rgba(view_config.muted, 120),
                  "O = ZURÜCK   ·   START = SPEICHERN   ·   △ DIAGNOSE");
}

static int display_open = 0;
static int display_index = 0;
static int devices_open = 0;
static int plugins_open = 0;

static void display_close(void) {
    display_open = 0;
    display_index = 0;
}

static void display_apply(void) {
    vd_settings_save(&draft);
    view_settings = draft;
    lock_shared();
    shared.settings = draft;
    bump_version();
    unlock_shared();
}

static void display_action(int index) {
    if (index == 0) {
        int next = runtime_font_percent >= 130 ? 100 : (runtime_font_percent >= 115 ? 130 : 115);
        text_scale_override = 1;
        set_runtime_text_scale(next, "display-overlay");
        return;
    } else if (index == 1) {
        draft.contrast = draft.contrast ? 0 : 1;
    } else if (index == 2) {
        draft.palette = (draft.palette + 1) % 5;
    } else if (index == 3) {
        draft.rear_mode = (draft.rear_mode + 1) % 4;
    } else if (index == 4) {
        draft.quiet_mode = (draft.quiet_mode + 1) % 4;
    } else if (index == 5) {
        draft.oled_mode = (draft.oled_mode + 1) % 4;
    } else if (index == 6) {
        draft.swipe_pages = draft.swipe_pages ? 0 : 1;
        vd_log("gesture swipe_pages=%d", draft.swipe_pages);
    } else if (index == 7) {
        draft.hold_confirm = draft.hold_confirm ? 0 : 1;
        vd_log("gesture hold_confirm=%d", draft.hold_confirm);
    } else if (index == 8) {
        display_close();
        devices_open = 1;
        return;
    } else if (index == 9) {
        display_close();
        plugins_open = 1;
        return;
    } else {
        display_close();
        return;
    }
    display_apply();
}

static void draw_display_options(void) {
    if (!display_open) return;
    ui_rect(0.0f, 0.0f, SCREEN_W, SCREEN_H, vd_rgba((VdColor){0, 0, 0, 255}, 190));
    float x = 230.0f;
    float y = 14.0f;
    float w = 500.0f;
    float h = 516.0f;
    ui_round_rect(x, y, w, h, 18.0f, vd_rgba(view_config.panel, 252));
    ui_round_outline(x, y, w, h, 18.0f, 1.0f, vd_rgba(view_config.accent, 85));
    ui_text(x + 24.0f, y + 30.0f, 18.0f, vd_rgba(view_config.accent, 250), "Anzeige & Eingabe");
    const char *palette_names[5] = {"Standard", "Deuteranopie", "Protanopie", "Tritanopie", "Monochrom"};
    const char *rear_names[4] = {"Scrollen + Seite", "Nur Seite", "Nur Scrollen", "Aus"};
    const char *quiet_names[4] = {"Aus", "22–6 Uhr", "23–7 Uhr", "Immer"};
    const char *oled_names[4] = {"Immer an", "30 s dimmen", "60 s dimmen", "2 min dimmen"};
    char rows[11][96];
    snprintf(rows[0], sizeof(rows[0]), "Schrift: %s (%d %%)", font_percent_name(runtime_font_percent), runtime_font_percent);
    snprintf(rows[1], sizeof(rows[1]), "Hoher Kontrast: %s", draft.contrast ? "AN" : "AUS");
    snprintf(rows[2], sizeof(rows[2]), "Farbpalette: %s", palette_names[draft.palette]);
    snprintf(rows[3], sizeof(rows[3]), "Rear-Touch: %s", rear_names[draft.rear_mode]);
    snprintf(rows[4], sizeof(rows[4]), "Ruhezeit: %s", quiet_names[draft.quiet_mode]);
    snprintf(rows[5], sizeof(rows[5]), "OLED-Schoner: %s", oled_names[draft.oled_mode]);
    snprintf(rows[6], sizeof(rows[6]), "Wischen = Seite: %s", draft.swipe_pages ? "AN" : "AUS");
    snprintf(rows[7], sizeof(rows[7]), "Langdruck = Bestätigung: %s", draft.hold_confirm ? "AN" : "AUS");
    snprintf(rows[8], sizeof(rows[8]), "Geräte: %d gekoppelt", view_status.device_count);
    snprintf(rows[9], sizeof(rows[9]), "Plugins: %d installiert", view_status.plugin_count);
    vd_copy(rows[10], sizeof(rows[10]), "Schließen");
    for (int i = 0; i < 11; i++) {
        float row_y = y + 46.0f + (float)i * 40.5f;
        unsigned int fill = i == display_index ? vd_rgba(view_config.accent, 38) : vd_rgba(view_config.bg, 230);
        ui_round_rect(x + 18.0f, row_y, w - 36.0f, 36.0f, 8.0f, fill);
        if (i == display_index) ui_round_outline(x + 18.0f, row_y, w - 36.0f, 36.0f, 8.0f, 1.2f, vd_rgba(view_config.accent, 170));
        ui_text(x + 34.0f, row_y + 24.0f, 11.0f, vd_rgba(view_config.text, 240), rows[i]);
    }
    ui_text_center(x + w * 0.5f, y + h - 10.0f, 9.0f, vd_rgba(view_config.muted, 150),
                   "X = ändern  ·  O = schließen");
}

static int handle_display_touch(float tx, float ty) {
    if (!display_open) return 0;
    float x = 230.0f;
    float y = 14.0f;
    float w = 500.0f;
    for (int i = 0; i < 11; i++) {
        float row_y = y + 46.0f + (float)i * 40.5f;
        if (ty >= row_y && ty <= row_y + 36.0f && tx >= x + 18.0f && tx <= x + w - 18.0f) {
            display_index = i;
            display_action(i);
            return 1;
        }
    }
    if (tx < x || tx > x + w || ty < y || ty > y + 516.0f) display_close();
    return 1;
}

static int pages_index = 0;

static void draw_pages_overlay(void) {
    if (!pages_open) return;
    ui_rect(0.0f, 0.0f, SCREEN_W, SCREEN_H, vd_rgba((VdColor){0, 0, 0, 255}, 185));
    float x = 270.0f;
    float y = 84.0f;
    float w = 420.0f;
    float h = 380.0f;
    ui_round_rect(x, y, w, h, 18.0f, vd_rgba(view_config.panel, 252));
    ui_round_outline(x, y, w, h, 18.0f, 1.0f, vd_rgba(view_config.accent, 80));
    ui_text(x + 22.0f, y + 34.0f, 17.0f, vd_rgba(view_config.accent, 245), "Seiten");
    ui_text_right(x + w - 22.0f, y + 34.0f, 10.0f, vd_rgba(view_config.muted, 180), "X öffnen · O zu");
    int count = view_config.page_count > 8 ? 8 : view_config.page_count;
    if (pages_index >= count) pages_index = count > 0 ? count - 1 : 0;
    for (int i = 0; i < count; i++) {
        float row_y = y + 56.0f + (float)i * 38.0f;
        unsigned int fill = i == pages_index ? vd_rgba(view_config.accent, 38) : vd_rgba(view_config.bg, 230);
        ui_round_rect(x + 18.0f, row_y, w - 36.0f, 32.0f, 7.0f, fill);
        if (i == pages_index) ui_round_outline(x + 18.0f, row_y, w - 36.0f, 32.0f, 7.0f, 1.2f, vd_rgba(view_config.accent, 170));
        char name[64];
        snprintf(name, sizeof(name), "%d  %s", i + 1, view_config.pages[i].name[0] ? view_config.pages[i].name : "Seite");
        const VdPage *page = &view_config.pages[i];
        int cols = page->cols > 0 ? page->cols : 4;
        int rows = page->rows > 0 ? page->rows : 2;
        if (cols > 5) cols = 5;
        if (rows > 3) rows = 3;
        float cell = 5.0f;
        float gap = 1.0f;
        float pw = (float)cols * cell + (float)(cols - 1) * gap;
        float ph = (float)rows * cell + (float)(rows - 1) * gap;
        float px = x + w - 70.0f - pw;
        float py = row_y + (32.0f - ph) * 0.5f;
        for (int r = 0; r < rows; r++) {
            for (int c = 0; c < cols; c++) {
                int index = r * cols + c;
                if (index >= VD_BUTTONS_PER_PAGE) break;
                const VdButton *button = &page->buttons[index];
                int empty = vd_streq(button->op, "none") && !button->label[0];
                unsigned int tone = empty ? vd_rgba(view_config.muted, 55) : vd_rgba(button->color, 220);
                ui_rect(px + (float)c * (cell + gap), py + (float)r * (cell + gap), cell, cell, tone);
            }
        }
        ui_round_outline(px - 2.0f, py - 2.0f, pw + 4.0f, ph + 4.0f, 3.0f, 0.8f,
                         vd_rgba(view_config.accent, i == pages_index ? 150 : 45));
        char name_fit[64];
        ui_text_fit(name_fit, sizeof(name_fit), name, 11.0f, px - (x + 30.0f) - 10.0f);
        ui_text(x + 30.0f, row_y + 21.0f, 11.0f, vd_rgba(view_config.text, 235), name_fit);
        if (i == selected_page) {
            ui_text_right(x + w - 28.0f, row_y + 21.0f, 9.0f, vd_rgba(view_config.accent, 220), "AKTIV");
        }
    }
    ui_text_center(x + w * 0.5f, y + h - 14.0f, 9.0f, vd_rgba(view_config.muted, 150),
                   "□ Neu  ·  △ Löschen  ·  START Name  ·  L/R Verschieben");
}

static int handle_pages_touch(float tx, float ty) {
    if (!pages_open) return 0;
    float x = 270.0f;
    float y = 84.0f;
    float w = 420.0f;
    int count = view_config.page_count > 8 ? 8 : view_config.page_count;
    for (int i = 0; i < count; i++) {
        float row_y = y + 56.0f + (float)i * 38.0f;
        if (tx >= x + 18.0f && tx <= x + w - 18.0f && ty >= row_y && ty <= row_y + 32.0f) {
            selected_page = i;
            selected_button = 0;
            pages_open = 0;
            return 1;
        }
    }
    if (tx < x || tx > x + w || ty < y || ty > y + 380.0f) pages_open = 0;
    return 1;
}

static void draw_devices_overlay(void) {
    if (!devices_open) return;
    ui_rect(0.0f, 0.0f, SCREEN_W, SCREEN_H, vd_rgba((VdColor){0, 0, 0, 255}, 190));
    float x = 150.0f;
    float y = 80.0f;
    float w = 660.0f;
    float h = 390.0f;
    ui_round_rect(x, y, w, h, 18.0f, vd_rgba(view_config.panel, 252));
    ui_round_outline(x, y, w, h, 18.0f, 1.0f, vd_rgba(view_config.accent, 80));
    ui_text(x + 24.0f, y + 36.0f, 20.0f, vd_rgba(view_config.accent, 250), "Gekoppelte Geräte");
    ui_text_right(x + w - 24.0f, y + 36.0f, 10.0f, vd_rgba(view_config.muted, 180), "O = schließen");
    if (view_status.device_count <= 0) {
        ui_text_center(x + w * 0.5f, y + 170.0f, 14.0f, vd_rgba(view_config.muted, 220), "Keine Geräte gekoppelt.");
    } else {
        for (int i = 0; i < view_status.device_count && i < 8; i++) {
            const VdDevice *device = &view_status.devices[i];
            float row_y = y + 58.0f + (float)i * 38.0f;
            ui_round_rect(x + 18.0f, row_y, w - 36.0f, 32.0f, 7.0f, vd_rgba(view_config.bg, 220));
            char title[64];
            snprintf(title, sizeof(title), "%s%s", device->name[0] ? device->name : "PS Vita",
                     device->console_bound ? " · gebunden" : "");
            ui_text(x + 30.0f, row_y + 21.0f, 11.0f, vd_rgba(view_config.text, 235), title);
            ui_text_right(x + w - 160.0f, row_y + 21.0f, 9.0f, vd_rgba(view_config.muted, 180), device->id);
            ui_round_rect(x + w - 140.0f, row_y + 5.0f, 112.0f, 22.0f, 6.0f, vd_rgba((VdColor){255, 70, 85, 255}, 140));
            ui_text_center(x + w - 84.0f, row_y + 21.0f, 9.0f, vd_rgba(view_config.text, 240), "ENTFERNEN");
        }
    }
    ui_text_center(x + w * 0.5f, y + h - 16.0f, 9.0f, vd_rgba(view_config.muted, 150),
                   "ENTFERNEN antippen  ·  eigenes Gerät bleibt geschützt");
}

static int handle_devices_touch(float tx, float ty) {
    if (!devices_open) return 0;
    float x = 150.0f;
    float y = 80.0f;
    float w = 660.0f;
    for (int i = 0; i < view_status.device_count && i < 8; i++) {
        float row_y = y + 58.0f + (float)i * 38.0f;
        if (tx >= x + w - 140.0f && tx <= x + w - 28.0f && ty >= row_y + 5.0f && ty <= row_y + 27.0f) {
            vd_copy(device_remove_id, sizeof(device_remove_id), view_status.devices[i].id);
            req_device_remove = 1;
            devices_open = 0;
            ui_toast("Gerät wird entfernt …");
            return 1;
        }
    }
    if (tx < x || tx > x + w || ty < y || ty > y + 390.0f) devices_open = 0;
    return 1;
}

static void draw_plugins_overlay(void) {
    if (!plugins_open) return;
    ui_rect(0.0f, 0.0f, SCREEN_W, SCREEN_H, vd_rgba((VdColor){0, 0, 0, 255}, 190));
    float x = 170.0f;
    float y = 90.0f;
    float w = 620.0f;
    float h = 360.0f;
    ui_round_rect(x, y, w, h, 18.0f, vd_rgba(view_config.panel, 252));
    ui_round_outline(x, y, w, h, 18.0f, 1.0f, vd_rgba(view_config.accent, 80));
    ui_text(x + 24.0f, y + 36.0f, 20.0f, vd_rgba(view_config.accent, 250), "Plugins");
    ui_text_right(x + w - 24.0f, y + 36.0f, 10.0f, vd_rgba(view_config.muted, 180), "O = schließen");
    if (view_status.plugin_count <= 0) {
        ui_text_center(x + w * 0.5f, y + 160.0f, 14.0f, vd_rgba(view_config.muted, 220), "Keine Plugins installiert.");
    } else {
        for (int i = 0; i < view_status.plugin_count && i < 8; i++) {
            const VdPlugin *plugin = &view_status.plugins[i];
            float row_y = y + 58.0f + (float)i * 36.0f;
            ui_round_rect(x + 18.0f, row_y, w - 36.0f, 30.0f, 7.0f, vd_rgba(view_config.bg, 220));
            ui_text(x + 30.0f, row_y + 20.0f, 11.0f, vd_rgba(view_config.text, 235), plugin->name[0] ? plugin->name : plugin->id);
            char meta[64];
            snprintf(meta, sizeof(meta), "%s · %d Aktion(en)", plugin->version, plugin->actions);
            ui_text_right(x + w - 30.0f, row_y + 20.0f, 9.0f, vd_rgba(view_config.muted, 190), meta);
        }
    }
    ui_text_center(x + w * 0.5f, y + h - 16.0f, 9.0f, vd_rgba(view_config.muted, 150),
                   "Plugins werden auf dem PC unter Verbindung verwaltet.");
}

static void draw_qr_scan_overlay(void) {
    ui_rect(0.0f, 0.0f, SCREEN_W, SCREEN_H, vd_rgba((VdColor){0, 0, 0, 255}, 225));
    float x = 210.0f;
    float y = 170.0f;
    float w = 540.0f;
    float h = 204.0f;
    ui_round_rect(x, y, w, h, 18.0f, vd_rgba(view_config.panel, 252));
    ui_round_outline(x, y, w, h, 18.0f, 1.0f, vd_rgba(view_config.accent, 90));
    ui_text_center(x + w * 0.5f, y + 46.0f, 20.0f, vd_rgba(view_config.accent, 250), "QR-CODE SCANNEN");
    ui_text_center(x + w * 0.5f, y + 88.0f, 13.0f, vd_rgba(view_config.text, 240),
                   "Kamera auf den Kopplungscode am PC richten.");
    ui_text_center(x + w * 0.5f, y + 116.0f, 11.0f, vd_rgba(view_config.muted, 210),
                   "Der Scan läuft bis zu 20 Sekunden.");
    ui_spinner(x + w * 0.5f, y + 158.0f, 12.0f, spinner_angle, vd_rgba(view_config.accent, 255));
}

static vita2d_texture *qr_preview_texture = NULL;
static int qr_preview_cancelled = 0;

static int qr_preview_draw(const unsigned char *gray, int width, int height) {
    qr_preview_cancelled = 0;
    if (!qr_preview_texture) {
        qr_preview_texture = vita2d_create_empty_texture_format(QR_PREVIEW_W, QR_PREVIEW_H,
                                                               SCE_GXM_TEXTURE_FORMAT_U8_RRRR);
        if (qr_preview_texture) {
            vita2d_texture_set_filters(qr_preview_texture, SCE_GXM_TEXTURE_FILTER_LINEAR,
                                       SCE_GXM_TEXTURE_FILTER_LINEAR);
        }
    }
    if (qr_preview_texture && width == QR_PREVIEW_W && height == QR_PREVIEW_H) {
        unsigned char *dst = (unsigned char *)vita2d_texture_get_datap(qr_preview_texture);
        unsigned int stride = vita2d_texture_get_stride(qr_preview_texture);
        for (int y = 0; y < height; y++) {
            memcpy(dst + (size_t)y * stride, gray + (size_t)y * width, (size_t)width);
        }
    }
    SceCtrlData pad;
    memset(&pad, 0, sizeof(pad));
    if (sceCtrlPeekBufferPositive(0, &pad, 1) > 0 && (pad.buttons & SCE_CTRL_CIRCLE)) {
        qr_preview_cancelled = 1;
        return 1;
    }
    ui_begin();
    ui_rect(0.0f, 0.0f, SCREEN_W, SCREEN_H, vd_rgba((VdColor){5, 6, 10, 255}, 255));
    if (qr_preview_texture) {
        float draw_w = 480.0f;
        float draw_h = 360.0f;
        vita2d_draw_texture_scale(qr_preview_texture, (SCREEN_W - draw_w) * 0.5f, 62.0f,
                                  draw_w / (float)QR_PREVIEW_W, draw_h / (float)QR_PREVIEW_H);
        float frame_x = (SCREEN_W - 260.0f) * 0.5f;
        float frame_y = 112.0f;
        ui_round_outline(frame_x, frame_y, 260.0f, 260.0f, 14.0f, 2.0f, vd_rgba(view_config.accent, 220));
    }
    ui_text_center(SCREEN_W * 0.5f, 38.0f, 18.0f, vd_rgba(view_config.accent, 250), "QR-CODE SCANNEN");
    ui_text_center(SCREEN_W * 0.5f, 452.0f, 12.0f, vd_rgba(view_config.text, 235),
                   "Code in den Rahmen halten");
    ui_text_center(SCREEN_W * 0.5f, 478.0f, 10.0f, vd_rgba(view_config.muted, 190),
                   "Kreis = abbrechen");
    ui_end();
    return 0;
}

static void draw_keypad(void) {
    ui_rect(0.0f, 0.0f, SCREEN_W, SCREEN_H, vd_rgba((VdColor){0, 0, 0, 255}, 170));
    float x = KEYPAD_X;
    float y = KEYPAD_Y;
    float w = KEYPAD_W;
    float h = KEYPAD_H;
    ui_round_rect(x, y, w, h, 18.0f, vd_rgba(view_config.panel, 252));
    ui_round_outline(x, y, w, h, 18.0f, 1.0f, vd_rgba(view_config.accent, 60));

    const char *titles[3] = {"Server-IP", "Port", "PIN/Code"};
    char title[64];
    snprintf(title, sizeof(title), "%s eingeben", titles[keypad_field < 3 ? keypad_field : 0]);
    ui_text_center(x + w * 0.5f, y + 38.0f, 18.0f, vd_rgba(view_config.accent, 255), title);
    ui_round_rect(x + 20.0f, y + 54.0f, w - 40.0f, 46.0f, 9.0f, vd_rgba(view_config.bg, 235));
    ui_round_outline(x + 20.0f, y + 54.0f, w - 40.0f, 46.0f, 9.0f, 1.0f, vd_rgba(view_config.muted, 60));
    ui_text_center(x + w * 0.5f, y + 84.0f, 21.0f, vd_rgba(view_config.text, 255), keypad_buffer[0] ? keypad_buffer : "—");

    const char *keys[12] = {"1", "2", "3", "4", "5", "6", "7", "8", "9", ".", "0", "DEL"};
    for (int i = 0; i < 12; i++) {
        int col = i % 3;
        int row = i / 3;
        float kx = x + 20.0f + (float)col * (KEY_W + KEY_GAP);
        float ky = y + 112.0f + (float)row * (KEY_H + KEY_GAP);
        int disabled = (i == 9 && keypad_field != 0);
        ui_round_rect(kx, ky, KEY_W, KEY_H, 9.0f, vd_rgba(view_config.bg, disabled ? 120 : 235));
        ui_round_outline(kx, ky, KEY_W, KEY_H, 9.0f, keypad_focus == i ? 2.0f : 1.0f,
                         keypad_focus == i ? vd_rgba(view_config.accent, 220) : vd_rgba(view_config.muted, disabled ? 25 : 60));
        ui_text_center(kx + KEY_W * 0.5f, ky + 34.0f, 20.0f,
                       vd_rgba(view_config.text, disabled ? 60 : 245), keys[i]);
    }

    ui_round_rect(x + 20.0f, y + 362.0f, 150.0f, 46.0f, 9.0f, vd_rgba(view_config.bg, 235));
    ui_round_outline(x + 20.0f, y + 362.0f, 150.0f, 46.0f, 9.0f, keypad_focus == 12 ? 2.0f : 1.0f,
                     keypad_focus == 12 ? vd_rgba(view_config.accent, 220) : vd_rgba(view_config.muted, 70));
    ui_text_center(x + 95.0f, y + 392.0f, 13.0f, vd_rgba(view_config.text, 235), "ABBRECHEN");

    ui_round_rect(x + 190.0f, y + 362.0f, 150.0f, 46.0f, 9.0f, vd_rgba(view_config.accent, 235));
    ui_round_outline(x + 190.0f, y + 362.0f, 150.0f, 46.0f, 9.0f, keypad_focus == 13 ? 2.0f : 1.0f,
                     keypad_focus == 13 ? vd_rgba((VdColor){255, 255, 255, 255}, 230) : vd_rgba(view_config.accent, 235));
    ui_text_center(x + 265.0f, y + 392.0f, 14.0f, vd_rgba((VdColor){20, 15, 5, 255}, 255), "ÜBERNEHMEN");
    ui_text_center(x + w * 0.5f, y + 432.0f, 10.0f, vd_rgba(view_config.muted, 150),
                   "Touch oder Steuerkreuz + X   ·   O = Abbrechen");
}

static void draw_detail(void) {
    if (detail_view < 0 || detail_view >= view_status.view_count) return;
    const VdView *view = &view_status.views[detail_view];
    ui_rect(0.0f, 0.0f, SCREEN_W, SCREEN_H, vd_rgba((VdColor){0, 0, 0, 255}, 185));
    float x = 150.0f;
    float y = 64.0f;
    float w = 660.0f;
    float h = 420.0f;
    ui_round_rect(x, y, w, h, 20.0f, vd_rgba(view_config.panel, 252));
    ui_round_outline(x, y, w, h, 20.0f, 1.0f, vd_rgba(view_config.accent, 65));
    ui_rect(x + 24.0f, y + 30.0f, 3.0f, 44.0f, vd_rgba(view_config.accent, 235));
    char title[VD_MAX_TITLE];
    char sub[160];
    ui_text_fit(title, sizeof(title), view->title, 26.0f, 500.0f);
    ui_text_fit(sub, sizeof(sub), view->sub, 13.0f, 560.0f);
    ui_text(x + 38.0f, y + 54.0f, 26.0f, vd_rgba(view_config.text, 255), title);
    if (sub[0]) ui_text(x + 38.0f, y + 78.0f, 13.0f, vd_rgba(view_config.muted, 220), sub);
    ui_round_rect(x + w - 94.0f, y + 30.0f, 64.0f, 30.0f, 9.0f, vd_rgba(view_config.bg, 225));
    ui_text_center(x + w - 62.0f, y + 50.0f, 12.0f, vd_rgba(view_config.accent, 235), "O  ZURÜCK");

    float row_y = y + 104.0f;
    float row_h = 27.0f;
    int visible = 9;
    int filtered = detail_filter != 0;
    int sorted = detail_sort != 0;
    int searching = detail_search[0] != 0;
    int restricted = filtered || sorted || searching;
    int order[VD_MAX_ROWS];
    int order_count = 0;
    if (restricted) {
        for (int i = 0; i < view->row_count; i++) {
            if (!detail_row_visible(i)) continue;
            order[order_count++] = i;
        }
        if (sorted) {
            for (int i = 1; i < order_count; i++) {
                int current = order[i];
                int j = i - 1;
                while (j >= 0 && strcmp(view->rows[order[j]].value, view->rows[current].value) > 0) {
                    order[j + 1] = order[j];
                    j--;
                }
                order[j + 1] = current;
            }
        }
    }
    int total_rows = restricted ? order_count : view->row_count;
    int max_scroll = (!restricted && total_rows > visible) ? total_rows - visible : 0;
    if (restricted) detail_scroll = 0;
    if (detail_scroll > max_scroll) detail_scroll = max_scroll;
    if (detail_scroll < 0) detail_scroll = 0;
    if (detail_row >= view->row_count) detail_row = view->row_count > 0 ? view->row_count - 1 : 0;
    if (detail_row < 0) detail_row = 0;
    int rows = restricted ? total_rows : view->row_count - detail_scroll;
    if (rows > visible) rows = visible;
    for (int pass = 0; pass < rows; pass++) {
        int index = restricted ? order[pass] : (detail_scroll + pass);
        if (index < 0 || index >= view->row_count) continue;
        const VdRow *row = &view->rows[index];
        if (pass % 2 == 0) {
            ui_round_rect(x + 24.0f, row_y + (float)pass * row_h - 15.0f, w - 48.0f, row_h - 2.0f, 5.0f,
                          vd_rgba(view_config.bg, 130));
        }
        if (index == detail_row && row->action[0]) {
            ui_round_rect(x + 24.0f, row_y + (float)pass * row_h - 15.0f, w - 48.0f, row_h - 2.0f, 5.0f,
                          vd_rgba(view_config.accent, 36));
            ui_round_outline(x + 24.0f, row_y + (float)pass * row_h - 15.0f, w - 48.0f, row_h - 2.0f, 5.0f,
                             1.0f, vd_rgba(view_config.accent, 150));
            ui_text(x + 20.0f, row_y + (float)pass * row_h, 10.0f, vd_rgba(view_config.accent, 220), "›");
        }
        char label[VD_MAX_ROW_LABEL];
        char value[VD_MAX_ROW_VALUE];
        ui_text_fit(label, sizeof(label), row->label, 13.0f, 380.0f);
        ui_text_fit(value, sizeof(value), row->value, 13.0f, 210.0f);
        ui_text(x + 38.0f, row_y + (float)pass * row_h, 13.0f, vd_rgba(view_config.muted, 230), label);
        ui_text_right(x + w - 38.0f, row_y + (float)pass * row_h, 13.0f, tone_color(row->tone), value);
    }
    if (total_rows == 0) {
        ui_text_center(x + w * 0.5f, y + 220.0f, 14.0f, vd_rgba(view_config.muted, 200),
                       searching ? "Keine Treffer für die Suche." :
                       (filtered ? "Keine Aktionen in dieser Ansicht." : "Keine Daten vorhanden."));
    }

    if (max_scroll > 0) {
        float track_x = x + w - 14.0f;
        float track_y = row_y - 14.0f;
        float track_h = 9.0f * row_h + 8.0f;
        ui_round_rect(track_x, track_y, 4.0f, track_h, 2.0f, vd_rgba(view_config.muted, 50));
        float thumb_h = track_h * (float)visible / (float)view->row_count;
        if (thumb_h < 22.0f) thumb_h = 22.0f;
        float thumb_y = track_y + (track_h - thumb_h) * (float)detail_scroll / (float)max_scroll;
        ui_round_rect(track_x - 1.0f, thumb_y, 6.0f, thumb_h, 3.0f, vd_rgba(view_config.accent, 190));

        float button_x = x + w - 78.0f;
        float button_y = y + h - 34.0f;
        ui_round_rect(button_x, button_y, 28.0f, 28.0f, 7.0f, vd_rgba(view_config.bg, 225));
        ui_round_outline(button_x, button_y, 28.0f, 28.0f, 7.0f, 1.0f, vd_rgba(view_config.muted, 80));
        ui_line(button_x + 8.0f, button_y + 17.0f, button_x + 14.0f, button_y + 11.0f, 2.0f, vd_rgba(view_config.text, 220));
        ui_line(button_x + 14.0f, button_y + 11.0f, button_x + 20.0f, button_y + 17.0f, 2.0f, vd_rgba(view_config.text, 220));

        ui_round_rect(button_x + 32.0f, button_y, 28.0f, 28.0f, 7.0f, vd_rgba(view_config.bg, 225));
        ui_round_outline(button_x + 32.0f, button_y, 28.0f, 28.0f, 7.0f, 1.0f, vd_rgba(view_config.muted, 80));
        ui_line(button_x + 40.0f, button_y + 11.0f, button_x + 46.0f, button_y + 17.0f, 2.0f, vd_rgba(view_config.text, 220));
        ui_line(button_x + 46.0f, button_y + 17.0f, button_x + 52.0f, button_y + 11.0f, 2.0f, vd_rgba(view_config.text, 220));
    }
    if (detail_can_apply) {
        float apply_x = x + 24.0f;
        float apply_y = y + h - 66.0f;
        int blocked = view_status.read_only;
        ui_round_rect(apply_x, apply_y, 196.0f, 36.0f, 9.0f,
                      vd_rgba(blocked ? view_config.muted : view_config.accent, blocked ? 90 : 235));
        ui_text_center(apply_x + 98.0f, apply_y + 24.0f, 13.0f,
                       vd_rgba((VdColor){20, 15, 5, 255}, blocked ? 150 : 255),
                       blocked ? "NUR LESEN" : "X  LOADOUT ANWENDEN");
    }
    char hint[200];
    char hint_line[240];
    int selected_action = detail_view >= 0 && detail_view < view_status.view_count &&
        detail_row >= 0 && detail_row < view_status.views[detail_view].row_count &&
        view_status.views[detail_view].rows[detail_row].action[0];
    const char *hint_text = selected_action
        ? "X = ÖFFNEN  ·  STEUERKREUZ = WÄHLEN  ·  O = ZURÜCK"
        : (detail_can_apply
            ? (max_scroll > 0
                ? "X = ANWENDEN  ·  O = ZURÜCK  ·  STEUERKREUZ = SCROLLEN"
                : "X = ANWENDEN  ·  O = ZURÜCK  ·  SELECT = AKTUALISIEREN")
            : (max_scroll > 0
                ? "O = ZURÜCK  ·  STEUERKREUZ = SCROLLEN  ·  SELECT = AKTUALISIEREN"
                : "Live-Daten aus dem Destiny 2 Tool  ·  SELECT = aktualisieren"));
    snprintf(hint_line, sizeof(hint_line), "%s%s  ·  □ %s  ·  L1 Suche",
             detail_search[0] ? "[SUCHE]  " : (detail_filter ? "[NUR AKTIONEN]  " : ""), hint_text,
             detail_filter ? "Alle" : "Aktionen");
    ui_text_fit(hint, sizeof(hint), hint_line, 10.0f, 580.0f);
    ui_text_center(x + w * 0.5f, y + h - 18.0f, 10.0f, vd_rgba(view_config.muted, 120), hint);
}

static int context_has_details(void) {
    if (context_page < 0 || context_button < 0) return 0;
    const VdButton *button = &view_config.pages[context_page].buttons[context_button];
    return vd_streq(button->op, "loadout") || vd_streq(button->op, "loadout-detail");
}

static int context_item_count(void) {
    return context_has_details() ? 6 : 5;
}

static void close_context(void) {
    context_page = -1;
    context_button = -1;
    context_index = 0;
}

static void draw_edit_more(void) {
    if (!edit_more_open) return;
    if (edit_more_page < 0 || edit_more_page >= view_config.page_count) return;
    const VdButton *button = &view_config.pages[edit_more_page].buttons[edit_more_button];
    ui_rect(0.0f, 0.0f, SCREEN_W, SCREEN_H, vd_rgba((VdColor){0, 0, 0, 255}, 190));
    float x = 250.0f;
    float y = 130.0f;
    float w = 460.0f;
    float h = 320.0f;
    ui_round_rect(x, y, w, h, 18.0f, vd_rgba(view_config.panel, 252));
    ui_round_outline(x, y, w, h, 18.0f, 1.0f, vd_rgba(view_config.accent, 80));
    ui_text(x + 24.0f, y + 34.0f, 15.0f, vd_rgba(view_config.accent, 245), "Schnellbearbeitung");
    char label[64];
    ui_text_fit(label, sizeof(label), button->label[0] ? button->label : "Taste", 11.0f, w - 48.0f);
    ui_text(x + 24.0f, y + 54.0f, 11.0f, vd_rgba(view_config.muted, 220), label);

    const char *names[6] = {
        "ICON", "FARBE", button->hidden ? "EINBLENDEN" : "AUSBLENDEN",
        "ZURÜCKSETZEN", "RÜCKGÄNGIG", "SCHLIESSEN"
    };
    for (int i = 0; i < 6; i++) {
        int col = i % 2;
        int row = i / 2;
        float bx = x + 24.0f + (float)col * 210.0f;
        float by = y + 76.0f + (float)row * 72.0f;
        unsigned int fill = i == edit_more_index ? vd_rgba(view_config.accent, 38) : vd_rgba(view_config.bg, 230);
        ui_round_rect(bx, by, 196.0f, 58.0f, 9.0f, fill);
        if (i == edit_more_index) ui_round_outline(bx, by, 196.0f, 58.0f, 9.0f, 1.2f, vd_rgba(view_config.accent, 170));
        ui_text_center(bx + 98.0f, by + 24.0f, 12.0f, vd_rgba(view_config.text, 240), names[i]);
        if (i == 0) {
            ui_text_center(bx + 98.0f, by + 44.0f, 9.0f, vd_rgba(view_config.muted, 200), button->icon);
        } else if (i == 1) {
            ui_round_rect(bx + 84.0f, by + 34.0f, 28.0f, 12.0f, 4.0f, vd_rgba(button->color, 255));
        }
    }
    ui_text_center(x + w * 0.5f, y + h - 14.0f, 9.0f, vd_rgba(view_config.muted, 150),
                   "X = auswählen  ·  O = schließen");
}

static int handle_edit_more_touch(float tx, float ty) {
    if (!edit_more_open) return 0;
    float x = 250.0f;
    float y = 130.0f;
    for (int i = 0; i < 6; i++) {
        int col = i % 2;
        int row = i / 2;
        float bx = x + 24.0f + (float)col * 210.0f;
        float by = y + 76.0f + (float)row * 72.0f;
        if (tx >= bx && tx <= bx + 196.0f && ty >= by && ty <= by + 58.0f) {
            edit_more_index = i;
            edit_more_action(i);
            return 1;
        }
    }
    if (tx < x || tx > x + 460.0f || ty < y || ty > y + 320.0f) edit_more_close();
    return 1;
}

static void draw_context_menu(void) {
    if (context_page < 0 || context_page >= view_config.page_count) return;
    if (context_button < 0 || context_button >= VD_BUTTONS_PER_PAGE) return;
    const VdButton *button = &view_config.pages[context_page].buttons[context_button];
    int count = context_item_count();
    ui_rect(0.0f, 0.0f, SCREEN_W, SCREEN_H, vd_rgba((VdColor){0, 0, 0, 255}, 175));
    float x = 320.0f;
    float y = 100.0f;
    float w = 400.0f;
    float h = 104.0f + (float)count * 46.0f;
    ui_round_rect(x, y, w, h, 18.0f, vd_rgba(view_config.panel, 252));
    ui_round_outline(x, y, w, h, 18.0f, 1.0f, vd_rgba(view_config.accent, 80));
    ui_text(x + 26.0f, y + 36.0f, 10.0f, vd_rgba(view_config.accent, 220), "AKTION");
    char label[64];
    ui_text_fit(label, sizeof(label), button->label[0] ? button->label : "Taste", 18.0f, w - 52.0f);
    ui_text(x + 26.0f, y + 62.0f, 18.0f, vd_rgba(view_config.text, 250), label);
    const char *items[6];
    int item_count = 0;
    items[item_count++] = "Ausführen";
    if (context_has_details()) items[item_count++] = "Loadout-Details";
    items[item_count++] = "Titel ändern";
    items[item_count++] = "Untertitel ändern";
    items[item_count++] = "Verschieben";
    items[item_count++] = "Mehr …";
    for (int i = 0; i < item_count; i++) {
        float row_y = y + 78.0f + (float)i * 44.0f;
        unsigned int fill = i == context_index ? vd_rgba(view_config.accent, 36) : vd_rgba(view_config.bg, 225);
        ui_round_rect(x + 18.0f, row_y, w - 36.0f, 40.0f, 9.0f, fill);
        if (i == context_index) {
            ui_round_outline(x + 18.0f, row_y, w - 36.0f, 40.0f, 9.0f, 1.2f, vd_rgba(view_config.accent, 170));
        }
        ui_text(x + 34.0f, row_y + 26.0f, 13.0f, vd_rgba(view_config.text, 240), items[i]);
    }
    ui_text_center(x + w * 0.5f, y + h - 14.0f, 10.0f, vd_rgba(view_config.muted, 150),
                   "X = auswählen  ·  O = schließen");
}

static void context_activate(void) {
    if (context_page < 0 || context_button < 0) return;
    int page = context_page;
    int button_index = context_button;
    int index = context_index;
    int has_details = context_has_details();
    close_context();
    const VdButton *button = &view_config.pages[page].buttons[button_index];
    if (index == 0) {
        activate_button(page, button_index);
        return;
    }
    if (has_details && index == 1) {
        if (!open_loadout_detail(button)) ui_toast("Keine Details verfügbar.");
        return;
    }
    int edit_start = 1 + (has_details ? 1 : 0);
    if (index == edit_start) {
        quick_edit_open_for(page, button_index, 0);
    } else if (index == edit_start + 1) {
        quick_edit_open_for(page, button_index, 1);
    } else if (index == edit_start + 2) {
        move_page = page;
        move_from = button_index;
        ui_toast("Ziel für den Tausch antippen.");
    } else if (index == edit_start + 3) {
        edit_more_open = 1;
        edit_more_page = page;
        edit_more_button = button_index;
        edit_more_index = 0;
    }
}

static const char *QUICK_KEYS[48] = {
    "A", "B", "C", "D", "E", "F", "G", "H", "I", "J", "K", "L",
    "M", "N", "O", "P", "Q", "R", "S", "T", "U", "V", "W", "X",
    "Y", "Z", "0", "1", "2", "3", "4", "5", "6", "7", "8", "9",
    "Ä", "Ö", "Ü", "ss", "space", "-", "_", "/", ",", "!", "?", ":"
};

static void quick_edit_close(void) {
    quick_edit_open = 0;
    quick_edit_page = -1;
    quick_edit_button = -1;
}

static void quick_edit_key(int index) {
    size_t length = strlen(quick_edit_buffer);
    size_t limit = quick_edit_field == 0 ? VD_MAX_LABEL - 1 : VD_MAX_SUB - 1;
    const char *key = index >= 0 && index < 48 ? QUICK_KEYS[index] : "";
    const char *text = vd_streq(key, "space") ? " " : key;
    char lower[2];
    if (index >= 0 && index < 26 && !quick_edit_shift) {
        lower[0] = (char)(key[0] - 'A' + 'a');
        lower[1] = '\0';
        text = lower;
    }
    size_t add = strlen(text);
    if (length + add > limit) return;
    if (quick_edit_cursor > length) quick_edit_cursor = length;
    memmove(quick_edit_buffer + quick_edit_cursor + add, quick_edit_buffer + quick_edit_cursor,
            length - quick_edit_cursor + 1);
    memcpy(quick_edit_buffer + quick_edit_cursor, text, add);
    quick_edit_cursor += add;
}

static void quick_edit_backspace(void) {
    if (quick_edit_cursor == 0) return;
    size_t start = quick_edit_cursor;
    start -= 1;
    while (start > 0 && ((unsigned char)quick_edit_buffer[start] & 0xC0) == 0x80) start -= 1;
    size_t length = strlen(quick_edit_buffer);
    memmove(quick_edit_buffer + start, quick_edit_buffer + quick_edit_cursor, length - quick_edit_cursor + 1);
    quick_edit_cursor = start;
}

static void quick_edit_move(int delta) {
    size_t length = strlen(quick_edit_buffer);
    if (delta < 0) {
        if (quick_edit_cursor == 0) return;
        quick_edit_cursor -= 1;
        while (quick_edit_cursor > 0 && ((unsigned char)quick_edit_buffer[quick_edit_cursor] & 0xC0) == 0x80) {
            quick_edit_cursor -= 1;
        }
    } else {
        if (quick_edit_cursor >= length) return;
        quick_edit_cursor += 1;
        while (quick_edit_cursor < length && ((unsigned char)quick_edit_buffer[quick_edit_cursor] & 0xC0) == 0x80) {
            quick_edit_cursor += 1;
        }
    }
}

static void quick_edit_clear(void) {
    quick_edit_buffer[0] = '\0';
    quick_edit_cursor = 0;
}

static void draw_quick_edit(void) {
    if (!quick_edit_open) return;
    ui_rect(0.0f, 0.0f, SCREEN_W, SCREEN_H, vd_rgba((VdColor){0, 0, 0, 255}, 190));
    float x = 50.0f;
    float y = 24.0f;
    float w = 860.0f;
    float h = 496.0f;
    ui_round_rect(x, y, w, h, 18.0f, vd_rgba(view_config.panel, 252));
    ui_round_outline(x, y, w, h, 18.0f, 1.0f, vd_rgba(view_config.accent, 90));
    ui_text(x + 26.0f, y + 34.0f, 16.0f, vd_rgba(view_config.accent, 250),
            quick_edit_field == 0 ? "Titel bearbeiten" : "Untertitel bearbeiten");
    ui_text_right(x + w - 26.0f, y + 34.0f, 10.0f, vd_rgba(view_config.muted, 200),
                  "Nur lokal auf dieser Vita");
    ui_round_rect(x + 26.0f, y + 50.0f, w - 52.0f, 44.0f, 9.0f, vd_rgba(view_config.bg, 230));
    size_t text_length = strlen(quick_edit_buffer);
    if (quick_edit_cursor > text_length) quick_edit_cursor = text_length;
    char shown[VD_MAX_SUB + 8];
    size_t prefix = quick_edit_cursor;
    if (prefix > sizeof(shown) - 8) prefix = sizeof(shown) - 8;
    memcpy(shown, quick_edit_buffer, prefix);
    shown[prefix] = '|';
    vd_copy(shown + prefix + 1, sizeof(shown) - prefix - 1, quick_edit_buffer + prefix);
    if (!quick_edit_buffer[0]) vd_copy(shown, sizeof(shown), "|");
    char fit[VD_MAX_SUB + 8];
    ui_text_fit(fit, sizeof(fit), shown, 16.0f, w - 90.0f);
    ui_text(x + 40.0f, y + 78.0f, 16.0f, vd_rgba(view_config.text, 245), fit);
    char counter[32];
    snprintf(counter, sizeof(counter), "%d Zeichen", (int)text_length);
    ui_text_right(x + w - 40.0f, y + 78.0f, 10.0f, vd_rgba(view_config.muted, 190), counter);

    float key_w = 60.0f;
    float key_h = 36.0f;
    float gap = 5.0f;
    float grid_x = x + 30.0f;
    float grid_y = y + 108.0f;
    for (int i = 0; i < 48; i++) {
        int col = i % 12;
        int row = i / 12;
        float kx = grid_x + (float)col * (key_w + gap);
        float ky = grid_y + (float)row * (key_h + gap);
        ui_round_rect(kx, ky, key_w, key_h, 6.0f, vd_rgba(view_config.bg, 235));
        ui_round_outline(kx, ky, key_w, key_h, 6.0f, 1.0f, vd_rgba(view_config.muted, 45));
        char label[8];
        if (vd_streq(QUICK_KEYS[i], "space")) {
            vd_copy(label, sizeof(label), "LEER");
        } else if (i < 26 && !quick_edit_shift) {
            label[0] = (char)(QUICK_KEYS[i][0] - 'A' + 'a');
            label[1] = '\0';
        } else {
            vd_copy(label, sizeof(label), QUICK_KEYS[i]);
        }
        ui_text_center(kx + key_w * 0.5f, ky + 24.0f, 13.0f, vd_rgba(view_config.text, 235), label);
    }
    float action_y = y + 318.0f;
    ui_round_rect(x + 30.0f, action_y, 150.0f, 42.0f, 8.0f,
                  vd_rgba(quick_edit_shift ? view_config.accent : view_config.bg, quick_edit_shift ? 80 : 235));
    ui_text_center(x + 105.0f, action_y + 27.0f, 11.0f, vd_rgba(view_config.text, 235),
                   quick_edit_shift ? "GROSS" : "klein");
    ui_round_rect(x + 190.0f, action_y, 100.0f, 42.0f, 8.0f, vd_rgba(view_config.bg, 235));
    ui_text_center(x + 240.0f, action_y + 27.0f, 14.0f, vd_rgba(view_config.text, 235), "←");
    ui_round_rect(x + 300.0f, action_y, 100.0f, 42.0f, 8.0f, vd_rgba(view_config.bg, 235));
    ui_text_center(x + 350.0f, action_y + 27.0f, 14.0f, vd_rgba(view_config.text, 235), "→");
    ui_round_rect(x + 410.0f, action_y, 150.0f, 42.0f, 8.0f, vd_rgba(view_config.bg, 235));
    ui_text_center(x + 485.0f, action_y + 27.0f, 12.0f, vd_rgba(view_config.text, 235), "LÖSCHEN");
    ui_round_rect(x + 570.0f, action_y, 150.0f, 42.0f, 8.0f, vd_rgba(view_config.bg, 235));
    ui_text_center(x + 645.0f, action_y + 27.0f, 12.0f, vd_rgba(view_config.text, 235), "LEEREN");
    float second_y = y + 368.0f;
    ui_round_rect(x + 30.0f, second_y, 200.0f, 42.0f, 8.0f, vd_rgba(view_config.bg, 235));
    ui_text_center(x + 130.0f, second_y + 27.0f, 12.0f, vd_rgba(view_config.text, 235), "ABBRECHEN");
    ui_round_rect(x + w - 230.0f, second_y, 200.0f, 42.0f, 8.0f, vd_rgba(view_config.accent, 235));
    ui_text_center(x + w - 130.0f, second_y + 27.0f, 12.0f, vd_rgba((VdColor){20, 15, 5, 255}, 255), "SPEICHERN");
    ui_text_center(x + w * 0.5f, y + h - 16.0f, 10.0f, vd_rgba(view_config.muted, 150),
                   "Tippen = Zeichen  ·  X = speichern  ·  O = abbrechen");
}

static int handle_quick_edit_touch(float tx, float ty) {
    if (!quick_edit_open) return 0;
    float x = 50.0f;
    float y = 24.0f;
    float w = 860.0f;
    if (ty >= y + 318.0f && ty <= y + 360.0f) {
        if (tx >= x + 30.0f && tx <= x + 180.0f) {
            quick_edit_shift = !quick_edit_shift;
            return 1;
        }
        if (tx >= x + 190.0f && tx <= x + 290.0f) {
            quick_edit_move(-1);
            return 1;
        }
        if (tx >= x + 300.0f && tx <= x + 400.0f) {
            quick_edit_move(1);
            return 1;
        }
        if (tx >= x + 410.0f && tx <= x + 560.0f) {
            quick_edit_backspace();
            return 1;
        }
        if (tx >= x + 570.0f && tx <= x + 720.0f) {
            quick_edit_clear();
            return 1;
        }
    }
    if (ty >= y + 368.0f && ty <= y + 410.0f) {
        if (tx >= x + 30.0f && tx <= x + 230.0f) {
            quick_edit_close();
            return 1;
        }
        if (tx >= x + w - 230.0f && tx <= x + w - 30.0f) {
            quick_edit_store();
            quick_edit_close();
            return 1;
        }
    }
    float key_w = 60.0f;
    float key_h = 36.0f;
    float gap = 5.0f;
    float grid_x = x + 30.0f;
    float grid_y = y + 108.0f;
    for (int i = 0; i < 48; i++) {
        int col = i % 12;
        int row = i / 12;
        float kx = grid_x + (float)col * (key_w + gap);
        float ky = grid_y + (float)row * (key_h + gap);
        if (tx >= kx && tx <= kx + key_w && ty >= ky && ty <= ky + key_h) {
            quick_edit_key(i);
            return 1;
        }
    }
    if (tx < x || tx > x + w || ty < y || ty > y + 496.0f) quick_edit_close();
    return 1;
}

static void draw_toast_history(void) {
    if (!toast_history_open) return;
    ui_rect(0.0f, 0.0f, SCREEN_W, SCREEN_H, vd_rgba((VdColor){0, 0, 0, 255}, 190));
    float x = 190.0f;
    float y = 90.0f;
    float w = 580.0f;
    float h = 370.0f;
    ui_round_rect(x, y, w, h, 18.0f, vd_rgba(view_config.panel, 252));
    ui_round_outline(x, y, w, h, 18.0f, 1.0f, vd_rgba(view_config.accent, 70));
    ui_text(x + 24.0f, y + 34.0f, 17.0f, vd_rgba(view_config.accent, 245), "MELDUNGEN");
    if (!toast_history_count) {
        ui_text(x + 24.0f, y + 76.0f, 13.0f, vd_rgba(view_config.muted, 200), "Noch keine Meldungen.");
    }
    for (int i = 0; i < toast_history_count; i++) {
        float row_y = y + 70.0f + (float)i * 32.0f;
        ui_round_rect(x + 18.0f, row_y - 18.0f, w - 36.0f, 27.0f, 6.0f, vd_rgba(view_config.bg, 210));
        char line[80];
        ui_text_fit(line, sizeof(line), toast_history[i], 11.0f, w - 60.0f);
        ui_text(x + 30.0f, row_y, 11.0f, vd_rgba(view_config.text, 235), line);
    }
    ui_text_center(x + w * 0.5f, y + h - 16.0f, 10.0f, vd_rgba(view_config.muted, 150),
                   "O oder △ = Schließen");
}

static void draw_confirm(void) {
    if (confirm_page < 0 || confirm_page >= view_config.page_count) return;
    if (confirm_button < 0 || confirm_button >= VD_BUTTONS_PER_PAGE) return;
    const VdButton *button = &view_config.pages[confirm_page].buttons[confirm_button];
    ui_rect(0.0f, 0.0f, SCREEN_W, SCREEN_H, vd_rgba((VdColor){0, 0, 0, 255}, 185));
    float x = 210.0f;
    float y = 176.0f;
    float w = 540.0f;
    float h = 200.0f;
    ui_round_rect(x, y, w, h, 18.0f, vd_rgba(view_config.panel, 252));
    ui_round_outline(x, y, w, h, 18.0f, 1.0f, vd_rgba(view_config.accent, 65));
    ui_text(x + 30.0f, y + 44.0f, 11.0f, vd_rgba(view_config.accent, 230), "BESTÄTIGUNG");
    char label[64];
    ui_text_fit(label, sizeof(label), button->label[0] ? button->label : "Aktion", 22.0f, w - 60.0f);
    ui_text(x + 30.0f, y + 76.0f, 22.0f, vd_rgba(view_config.text, 255), label);
    ui_text(x + 30.0f, y + 106.0f, 13.0f, vd_rgba(view_config.muted, 220),
            "Diese Aktion wird jetzt im Destiny 2 Tool ausgeführt.");

    ui_round_rect(x + 60.0f, y + 132.0f, 180.0f, 46.0f, 10.0f, vd_rgba(view_config.bg, 240));
    ui_round_outline(x + 60.0f, y + 132.0f, 180.0f, 46.0f, 10.0f, 1.0f, vd_rgba(view_config.muted, 70));
    ui_text_center(x + 150.0f, y + 161.0f, 14.0f, vd_rgba(view_config.text, 235), "O  NEIN");

    ui_round_rect(x + 280.0f, y + 132.0f, 200.0f, 46.0f, 10.0f, vd_rgba(view_config.accent, 235));
    ui_text_center(x + 380.0f, y + 161.0f, 14.0f, vd_rgba((VdColor){20, 15, 5, 255}, 255), "X  AUSFÜHREN");
    if (confirm_at > 0) {
        uint64_t elapsed = vd_time_ms() - confirm_at;
        int left = elapsed >= 10000ULL ? 0 : (int)((10000ULL - elapsed + 999ULL) / 1000ULL);
        char countdown[32];
        snprintf(countdown, sizeof(countdown), "NOCH %d s", left);
        ui_text(x + w - 30.0f - ui_text_width(11.0f, countdown), y + 44.0f, 11.0f,
                vd_rgba(view_config.muted, 200), countdown);
    }
}

static void draw_idle_overlay(void) {
    if (!view_config_ready || !last_input_at) return;
    uint64_t now = vd_time_ms();
    if (now - last_input_at < 60000ULL) return;
    if (screen_settings || quick_edit_open || context_page >= 0 || confirm_page >= 0 ||
        notices_open || detail_view >= 0 || diagnostic_open || view_action_pending) return;
    time_t stamp = time(NULL) + (time_t)view_config.tz_offset_minutes * 60;
    struct tm *tmv = gmtime(&stamp);
    if (!tmv) return;
    char clock[16];
    char date[40];
    strftime(clock, sizeof(clock), "%H:%M", tmv);
    strftime(date, sizeof(date), "%d.%m.%Y", tmv);
    ui_rect(0.0f, 0.0f, SCREEN_W, SCREEN_H, vd_rgba((VdColor){4, 5, 9, 255}, 170));
    float shift = ((tmv->tm_min % 2) == 0) ? -4.0f : 4.0f;
    ui_text_center(SCREEN_W * 0.5f + shift, 280.0f, 64.0f, vd_rgba(view_config.text, 245), clock);
    ui_text_center(SCREEN_W * 0.5f, 322.0f, 14.0f, vd_rgba(view_config.muted, 220), date);
    ui_text_center(SCREEN_W * 0.5f, 374.0f, 11.0f, vd_rgba(view_config.accent, 210), "Tippen zum Fortsetzen");
}

static void draw_offline_banner(void) {
    if (!view_config_ready || view_online || view_action_pending) return;
    if (screen_settings || quick_edit_open || context_page >= 0 || confirm_page >= 0 ||
        notices_open || diagnostic_open) return;
    float x = 250.0f;
    float y = 54.0f;
    float w = 460.0f;
    char line[160];
    char stamp[16] = "--:--";
    if (view_status_at > 0) {
        time_t seconds = (time_t)((view_status_at + (long long)view_config.tz_offset_minutes * 60000LL) / 1000);
        struct tm *tmv = gmtime(&seconds);
        if (tmv) strftime(stamp, sizeof(stamp), "%H:%M", tmv);
    }
    snprintf(line, sizeof(line), "OFFLINE · Stand %s · SELECT = neu verbinden", stamp);
    ui_round_rect(x, y, w, 30.0f, 8.0f, vd_rgba(view_config.panel, 238));
    ui_round_outline(x, y, w, 30.0f, 8.0f, 1.0f, vd_rgba(status_error_color(), 120));
    ui_text_center(x + w * 0.5f, y + 20.0f, 10.0f, vd_rgba(status_error_color(), 235), line);
}

static void draw_action_overlay(void) {
    if (!view_action_pending) return;
    if (quick_edit_open || context_page >= 0 || confirm_page >= 0 || notices_open) return;
    float x = 250.0f;
    float y = 56.0f;
    float w = 460.0f;
    float h = 42.0f;
    ui_round_rect(x, y, w, h, 10.0f, vd_rgba(view_config.panel, 238));
    ui_round_outline(x, y, w, h, 10.0f, 1.0f, vd_rgba(view_config.accent, 120));
    ui_spinner(x + 26.0f, y + 21.0f, 9.0f, spinner_angle, vd_rgba(view_config.accent, 255));
    char line[128];
    snprintf(line, sizeof(line), "%s  %d/%d", view_status.action_label[0] ? view_status.action_label : "Aktion",
             view_status.action_current > 0 ? view_status.action_current : 1,
             view_status.action_total > 0 ? view_status.action_total : 1);
    char fit[128];
    ui_text_fit(fit, sizeof(fit), line, 12.0f, w - 190.0f);
    ui_text(x + 44.0f, y + 26.0f, 12.0f, vd_rgba(view_config.text, 245), fit);
    if (action_queue_count > 0) {
        snprintf(line, sizeof(line), "+%d Warteschlange", action_queue_count);
        ui_text_right(x + w - 18.0f, y + 18.0f, 9.0f, vd_rgba(view_config.accent, 220), line);
    }
    ui_text_right(x + w - 18.0f, y + 34.0f, 9.0f, vd_rgba(view_config.muted, 180), "O = abbrechen");
}

static void draw_toast(void) {
    uint64_t now = vd_time_ms();
    if (now >= toast_until || !toast_text[0]) return;
    float remaining = (float)(toast_until - now);
    int alpha = 255;
    if (remaining < 350.0f) alpha = (int)(remaining * 255.0f / 350.0f);
    char fitted[VD_MAX_TOAST];
    ui_text_fit(fitted, sizeof(fitted), toast_text, 13.0f, 620.0f);
    float width = ui_text_width(13.0f, fitted) + 40.0f;
    if (width > 680.0f) width = 680.0f;
    float x = (SCREEN_W - width) * 0.5f;
    float y = 418.0f;
    ui_round_rect(x, y, width, 38.0f, 10.0f, vd_rgba(view_config.panel, alpha > 220 ? 245 : alpha));
    ui_round_outline(x, y, width, 38.0f, 10.0f, 1.0f, vd_rgba(view_config.accent, alpha / 2));
    ui_text_center(SCREEN_W * 0.5f, y + 25.0f, 13.0f, vd_rgba(view_config.text, alpha), fitted);
}

typedef struct {
    SceUID fd;
    int failed;
} PngSink;

static void png_write_cb(png_structp png_ptr, png_bytep data, png_size_t length) {
    PngSink *sink = (PngSink *)png_get_io_ptr(png_ptr);
    if (sceIoWrite(sink->fd, data, (SceSize)length) != (int)length) {
        sink->failed = 1;
        png_error(png_ptr, "screenshot write failed");
    }
}

static void png_flush_cb(png_structp png_ptr) {
    (void)png_ptr;
}

static int copy_file(const char *src, const char *dst) {
    int in = sceIoOpen(src, SCE_O_RDONLY, 0);
    if (in < 0) return 0;
    int out = sceIoOpen(dst, SCE_O_WRONLY | SCE_O_CREAT | SCE_O_TRUNC, 0777);
    if (out < 0) {
        sceIoClose(in);
        return 0;
    }
    unsigned char buffer[4096];
    int ok = 1;
    for (;;) {
        int read = sceIoRead(in, buffer, sizeof(buffer));
        if (read < 0) {
            ok = 0;
            break;
        }
        if (read == 0) break;
        if (sceIoWrite(out, buffer, (SceSize)read) != read) {
            ok = 0;
            break;
        }
    }
    sceIoClose(in);
    sceIoClose(out);
    if (!ok) sceIoRemove(dst);
    return ok;
}

static void prune_screenshots(int keep) {
    if (keep < 1) keep = 1;
    if (keep > 100) keep = 100;
    char names[128][64];
    int count = 0;
    SceUID dir = sceIoDopen("ux0:data/vitadeck/shots");
    if (dir < 0) return;
    SceIoDirent entry;
    while (count < 128) {
        memset(&entry, 0, sizeof(entry));
        if (sceIoDread(dir, &entry) <= 0) break;
        const char *name = entry.d_name;
        size_t length = strlen(name);
        if (length < 10 || strncmp(name, "shot-", 5) != 0) continue;
        if (length >= 4 && !vd_streq(name + length - 4, ".png")) continue;
        vd_copy(names[count], sizeof(names[count]), name);
        count++;
    }
    sceIoDclose(dir);
    if (count <= keep) return;
    /* Zeitstempel im Namen sortieren lexikografisch chronologisch. */
    for (int i = 0; i < count - 1; i++) {
        for (int j = i + 1; j < count; j++) {
            if (strcmp(names[i], names[j]) > 0) {
                char temp[64];
                vd_copy(temp, sizeof(temp), names[i]);
                vd_copy(names[i], sizeof(names[i]), names[j]);
                vd_copy(names[j], sizeof(names[j]), temp);
            }
        }
    }
    int remove_count = count - keep;
    for (int i = 0; i < remove_count; i++) {
        char path[160];
        snprintf(path, sizeof(path), "ux0:data/vitadeck/shots/%.60s", names[i]);
        sceIoRemove(path);
        snprintf(path, sizeof(path), "ux0:data/vitadeck/shots/thumbs/%.60s", names[i]);
        sceIoRemove(path);
    }
}

static int clear_screenshots(void) {
    int removed = 0;
    SceUID dir = sceIoDopen("ux0:data/vitadeck/shots");
    if (dir >= 0) {
        SceIoDirent entry;
        char paths[128][160];
        int count = 0;
        while (count < 128) {
            memset(&entry, 0, sizeof(entry));
            if (sceIoDread(dir, &entry) <= 0) break;
            const char *name = entry.d_name;
            if (strncmp(name, "shot-", 5) != 0) continue;
            size_t length = strlen(name);
            if (length >= 4 && !vd_streq(name + length - 4, ".png")) continue;
            snprintf(paths[count], sizeof(paths[count]), "ux0:data/vitadeck/shots/%s", name);
            count++;
        }
        sceIoDclose(dir);
        for (int i = 0; i < count; i++) {
            if (sceIoRemove(paths[i]) >= 0) removed++;
        }
    }
    SceUID thumbs = sceIoDopen("ux0:data/vitadeck/shots/thumbs");
    if (thumbs >= 0) {
        SceIoDirent entry;
        char path[176];
        while (1) {
            memset(&entry, 0, sizeof(entry));
            if (sceIoDread(thumbs, &entry) <= 0) break;
            if (entry.d_name[0] == '.' || !strstr(entry.d_name, ".png")) continue;
            snprintf(path, sizeof(path), "ux0:data/vitadeck/shots/thumbs/%.64s", entry.d_name);
            sceIoRemove(path);
        }
        sceIoDclose(thumbs);
    }
    if (sceIoRemove("ux0:data/vitadeck/screenshot.png") >= 0) removed++;
    sceIoRemove("ux0:data/vitadeck/screenshot.tmp");
    return removed;
}

/* Maschinenlesbarer Zustand fuer den Hardware-Test. Atomar ersetzen, damit
 * FTP-Leser nie eine halb geschriebene Datei sehen. */
static void write_state_file(void) {
    sceIoMkdir("ux0:data/vitadeck", 0777);
    const char *mode = screen_settings ? "settings" : (detail_view >= 0 ? "detail" : "deck");
    const char *overlay = "none";
    if (pages_open) overlay = "pages";
    else if (edit_more_open) overlay = "more";
    else if (keypad_open) overlay = "keypad";
    else if (context_page >= 0) overlay = "context";
    else if (confirm_page >= 0) overlay = "confirm";
    char text[320];
    snprintf(text, sizeof(text),
             "version=%s\nstarted=%lld\npage=%d\npages=%d\nmode=%s\n"
             "overlay=%s\nonline=%d\nshot=%u\nshot_page=%d\n",
             VD_APP_VERSION, state_boot_epoch, selected_page + 1,
             view_config.page_count, mode, overlay, shared.online ? 1 : 0,
             state_shot_seq, state_shot_page + 1);
    const char *tmp = "ux0:data/vitadeck/state.tmp";
    const char *dst = "ux0:data/vitadeck/state.txt";
    int fd = sceIoOpen(tmp, SCE_O_WRONLY | SCE_O_CREAT | SCE_O_TRUNC, 0777);
    if (fd < 0) return;
    int length = (int)strlen(text);
    int ok = sceIoWrite(fd, text, (SceSize)length) == length;
    if (sceIoClose(fd) < 0) ok = 0;
    if (!ok) {
        sceIoRemove(tmp);
        return;
    }
    sceIoRemove(dst);
    if (sceIoRename(tmp, dst) < 0) sceIoRemove(tmp);
}

/* Aktuelle Seite/Modus fuer phase.txt. Nur ein paar Vergleiche pro Frame,
 * keine Datei-E/A; die Marker aus dem Worker-Thread lesen diese Werte. */
static const char *current_mode(void) {
    return screen_settings ? "settings" : (detail_view >= 0 ? "detail" : "deck");
}

static void update_phase_context(void) {
    vd_phase_context(selected_page + 1, current_mode());
}

static int save_thumbnail(const char *path, const unsigned int *pixels, int width, int height) {
    const int thumb_w = 160;
    const int thumb_h = 90;
    if (!path || !pixels) return 0;
    sceIoMkdir("ux0:data/vitadeck/shots", 0777);
    sceIoMkdir("ux0:data/vitadeck/shots/thumbs", 0777);
    int fd = sceIoOpen(path, SCE_O_WRONLY | SCE_O_CREAT | SCE_O_TRUNC, 0777);
    if (fd < 0) return 0;
    PngSink sink;
    sink.fd = fd;
    sink.failed = 0;
    png_structp png = png_create_write_struct(PNG_LIBPNG_VER_STRING, NULL, NULL, NULL);
    if (!png) {
        sceIoClose(fd);
        return 0;
    }
    png_infop info = png_create_info_struct(png);
    if (!info) {
        png_destroy_write_struct(&png, NULL);
        sceIoClose(fd);
        return 0;
    }
    if (setjmp(png_jmpbuf(png))) {
        png_destroy_write_struct(&png, &info);
        sceIoClose(fd);
        sceIoRemove(path);
        return 0;
    }
    png_set_write_fn(png, &sink, png_write_cb, png_flush_cb);
    png_set_IHDR(png, info, (png_uint_32)thumb_w, (png_uint_32)thumb_h, 8,
                 PNG_COLOR_TYPE_RGB, PNG_INTERLACE_NONE,
                 PNG_COMPRESSION_TYPE_DEFAULT, PNG_FILTER_TYPE_DEFAULT);
    png_set_compression_level(png, 6);
    png_write_info(png, info);
    unsigned char row[160 * 3];
    for (int y = 0; y < thumb_h; y++) {
        int sy = y * height / thumb_h;
        const unsigned int *source = pixels + (unsigned int)sy * width;
        for (int x = 0; x < thumb_w; x++) {
            int sx = x * width / thumb_w;
            unsigned int color = source[sx];
            row[x * 3 + 0] = (unsigned char)(color & 0xFF);
            row[x * 3 + 1] = (unsigned char)((color >> 8) & 0xFF);
            row[x * 3 + 2] = (unsigned char)((color >> 16) & 0xFF);
        }
        png_write_row(png, row);
    }
    png_write_end(png, NULL);
    png_destroy_write_struct(&png, &info);
    if (sceIoClose(fd) < 0 || sink.failed) {
        sceIoRemove(path);
        return 0;
    }
    return 1;
}

static int save_screenshot(void) {
    /* Erst wenn die GPU fertig ist, in den Framebuffer lesen. Sonst kann ein
     * Screenshot mitten in die GXM-Arbeit fallen und die App haengen. */
    vita2d_wait_rendering_done();
    void *framebuffer = vita2d_get_current_fb();
    if (!framebuffer) return 0;
    const int shot_page = selected_page;
    sceIoMkdir("ux0:data/vitadeck", 0777);
    sceIoMkdir("ux0:data/vitadeck/shots", 0777);

    const char *tmp_path = "ux0:data/vitadeck/screenshot.tmp";
    const char *dst_path = "ux0:data/vitadeck/screenshot.png";
    sceIoRemove(tmp_path);
    int fd = sceIoOpen(tmp_path, SCE_O_WRONLY | SCE_O_CREAT | SCE_O_TRUNC, 0777);
    if (fd < 0) return 0;

    const int width = 960;
    const int height = 544;
    PngSink sink;
    sink.fd = fd;
    sink.failed = 0;

    png_structp png = png_create_write_struct(PNG_LIBPNG_VER_STRING, NULL, NULL, NULL);
    if (!png) {
        sceIoClose(fd);
        sceIoRemove(tmp_path);
        return 0;
    }
    png_infop info = png_create_info_struct(png);
    if (!info) {
        png_destroy_write_struct(&png, NULL);
        sceIoClose(fd);
        sceIoRemove(tmp_path);
        return 0;
    }
    if (setjmp(png_jmpbuf(png))) {
        png_destroy_write_struct(&png, &info);
        sceIoClose(fd);
        sceIoRemove(tmp_path);
        return 0;
    }
    png_set_write_fn(png, &sink, png_write_cb, png_flush_cb);
    png_set_IHDR(png, info, (png_uint_32)width, (png_uint_32)height, 8,
                 PNG_COLOR_TYPE_RGB, PNG_INTERLACE_NONE,
                 PNG_COMPRESSION_TYPE_DEFAULT, PNG_FILTER_TYPE_DEFAULT);
    png_set_compression_level(png, 6);
    png_write_info(png, info);

    unsigned char *row = malloc((size_t)width * 3);
    if (!row) {
        png_destroy_write_struct(&png, &info);
        sceIoClose(fd);
        sceIoRemove(tmp_path);
        return 0;
    }
    const unsigned int *pixels = (const unsigned int *)framebuffer;
    for (int y = 0; y < height; y++) {
        const unsigned int *source = pixels + (unsigned int)y * width;
        for (int x = 0; x < width; x++) {
            unsigned int color = source[x];
            row[x * 3 + 0] = (unsigned char)(color & 0xFF);
            row[x * 3 + 1] = (unsigned char)((color >> 8) & 0xFF);
            row[x * 3 + 2] = (unsigned char)((color >> 16) & 0xFF);
        }
        png_write_row(png, row);
    }
    free(row);
    png_write_end(png, NULL);
    png_destroy_write_struct(&png, &info);
    if (sceIoClose(fd) < 0 || sink.failed) {
        sceIoRemove(tmp_path);
        return 0;
    }
    /* Atomar ersetzen: FTP-Leser sehen nie eine halb geschriebene Datei. */
    sceIoRemove(dst_path);
    if (sceIoRename(tmp_path, dst_path) < 0) {
        sceIoRemove(tmp_path);
        return 0;
    }
    /* Erst nach dem kompletten Schreiben/Archivieren als bestaetigt melden.
     * Sonst bestaetigt der Testserver die Aufnahme, waehrend der UI-Thread
     * noch mit Kopieren/Rotation beschaeftigt ist und Tastendruecke verliert. */
    /* Im Livebild keine Archivkopie und keine Rotation. */
    if (stream_capture) {
        state_shot_seq++;
        state_shot_page = shot_page;
        return 1;
    }

    time_t now = (time_t)((vd_http_now_ms() + (long long)vd_http_timezone() * 60000LL) / 1000);
    struct tm *tmv = gmtime(&now);
    char stamp[32];
    if (tmv) {
        strftime(stamp, sizeof(stamp), "%Y%m%d-%H%M%S", tmv);
    } else {
        snprintf(stamp, sizeof(stamp), "%u", (unsigned int)now);
    }
    char archive[128];
    snprintf(archive, sizeof(archive), "ux0:data/vitadeck/shots/shot-%s-p%d.png",
             stamp, shot_page + 1);
    copy_file(dst_path, archive);
    char thumb[160];
    snprintf(thumb, sizeof(thumb), "ux0:data/vitadeck/shots/thumbs/shot-%s-p%d.png",
             stamp, shot_page + 1);
    save_thumbnail(thumb, pixels, width, height);
    int keep = view_config.screenshot_retention > 0 ? view_config.screenshot_retention : 30;
    if (!stream_capture) prune_screenshots(keep);
    state_shot_seq++;
    state_shot_page = shot_page;
    return 1;
}

static void upload_screenshot_worker(const VdSettings *settings) {
    if (!screenshot_upload_pending || !settings) return;
    char response[256];
    vd_phase_now("shot-upload-begin");
    int code = vd_http_upload_file(settings, "/api/vita/screenshot",
                                   "ux0:data/vitadeck/screenshot.png",
                                   response, sizeof(response), 15000);
    vd_phase_now("shot-upload-end");
    vd_log("screenshot upload code=%d retry=%d", code, screenshot_upload_retry);
    if (code == 200) {
        screenshot_upload_pending = 0;
        screenshot_upload_retry = 0;
        screenshot_retry_at = 0;
        return;
    }
    if (screenshot_upload_retry < 2) {
        screenshot_upload_retry++;
        screenshot_retry_at = vd_time_ms() + 3000ULL;
        return;
    }
    screenshot_upload_pending = 0;
    screenshot_upload_retry = 0;
    screenshot_retry_at = 0;
    lock_shared();
    set_toast_locked("Screenshot-Upload fehlgeschlagen.");
    bump_version();
    unlock_shared();
}

static int screenshot_upload_thread(SceSize args, void *argp) {
    (void)args;
    (void)argp;
    vd_log("screenshot upload thread start");
    while (screenshot_upload_thread_run) {
        if (req_screenshot_upload) {
            req_screenshot_upload = 0;
            VdSettings settings;
            lock_shared();
            settings = shared.settings;
            unlock_shared();
            upload_screenshot_worker(&settings);
        }
        sceKernelDelayThread(100 * 1000);
    }
    return sceKernelExitDeleteThread(0);
}

static int gallery_is_favorite(const char *name) {
    for (int i = 0; i < gallery_favorite_count; i++) {
        if (vd_streq(gallery_favorites[i], name)) return 1;
    }
    return 0;
}

static void gallery_favorites_save(void) {
    SceUID fd = sceIoOpen("ux0:data/vitadeck/gallery-favorites.txt", SCE_O_WRONLY | SCE_O_CREAT | SCE_O_TRUNC, 0777);
    if (fd < 0) return;
    for (int i = 0; i < gallery_favorite_count; i++) {
        char line[56];
        snprintf(line, sizeof(line), "%s\n", gallery_favorites[i]);
        sceIoWrite(fd, line, strlen(line));
    }
    sceIoClose(fd);
}

static void gallery_favorites_load(void) {
    gallery_favorite_count = 0;
    SceUID fd = sceIoOpen("ux0:data/vitadeck/gallery-favorites.txt", SCE_O_RDONLY, 0);
    if (fd < 0) return;
    char buffer[1200];
    int read = (int)sceIoRead(fd, buffer, sizeof(buffer) - 1);
    sceIoClose(fd);
    if (read <= 0) return;
    buffer[read] = '\0';
    char *line = buffer;
    while (*line && gallery_favorite_count < 24) {
        char *end = strchr(line, '\n');
        if (end) *end = '\0';
        if (*line) vd_copy(gallery_favorites[gallery_favorite_count++], sizeof(gallery_favorites[0]), line);
        if (!end) break;
        line = end + 1;
    }
}

static void gallery_toggle_favorite(void) {
    if (gallery_index < 0 || gallery_index >= gallery_count) return;
    const char *name = gallery_names[gallery_index];
    int found = -1;
    for (int i = 0; i < gallery_favorite_count; i++) {
        if (vd_streq(gallery_favorites[i], name)) { found = i; break; }
    }
    if (found >= 0) {
        for (int i = found + 1; i < gallery_favorite_count; i++) {
            vd_copy(gallery_favorites[i - 1], sizeof(gallery_favorites[0]), gallery_favorites[i]);
        }
        gallery_favorite_count--;
        ui_toast("Favorit entfernt.");
    } else if (gallery_favorite_count < 24) {
        vd_copy(gallery_favorites[gallery_favorite_count++], sizeof(gallery_favorites[0]), name);
        ui_toast("Als Favorit markiert.");
    } else {
        ui_toast("Favoritenliste ist voll.");
    }
    gallery_favorites_save();
    vd_log("gallery favorite=%d count=%d", found < 0 ? 1 : 0, gallery_favorite_count);
}

static const char *gallery_sort_name(void) {
    switch (gallery_sort_mode) {
        case 1: return "size";
        case 2: return "date";
        default: return "name";
    }
}

static void gallery_sort(void) {
    for (int i = 1; i < gallery_count; i++) {
        char name[48];
        unsigned int size = gallery_sizes[i];
        long long stamp = gallery_stamps[i];
        vd_copy(name, sizeof(name), gallery_names[i]);
        int j = i - 1;
        while (j >= 0) {
            int before;
            if (gallery_sort_mode == 1) {
                before = gallery_sizes[j] > size || (gallery_sizes[j] == size && strcmp(gallery_names[j], name) < 0);
            } else if (gallery_sort_mode == 2) {
                before = gallery_stamps[j] > stamp || (gallery_stamps[j] == stamp && strcmp(gallery_names[j], name) < 0);
            } else {
                before = strcmp(gallery_names[j], name) < 0;
            }
            if (before) break;
            vd_copy(gallery_names[j + 1], sizeof(gallery_names[0]), gallery_names[j]);
            gallery_sizes[j + 1] = gallery_sizes[j];
            gallery_stamps[j + 1] = gallery_stamps[j];
            j--;
        }
        vd_copy(gallery_names[j + 1], sizeof(gallery_names[0]), name);
        gallery_sizes[j + 1] = size;
        gallery_stamps[j + 1] = stamp;
    }
}

static long long gallery_stamp(const SceIoStat *stat) {
    if (!stat) return 0;
    long long stamp = (long long)stat->st_mtime.year * 10000000000LL;
    stamp += (long long)stat->st_mtime.month * 100000000LL;
    stamp += (long long)stat->st_mtime.day * 1000000LL;
    stamp += (long long)stat->st_mtime.hour * 10000LL;
    stamp += (long long)stat->st_mtime.minute * 100LL;
    stamp += (long long)stat->st_mtime.second;
    return stamp;
}

static void gallery_load(void) {
    gallery_count = 0;
    gallery_marked_count = 0;
    memset(gallery_marked, 0, sizeof(gallery_marked));
    gallery_favorites_load();
    SceUID dir = sceIoDopen("ux0:data/vitadeck/shots");
    if (dir >= 0) {
        SceIoDirent entry;
        while (gallery_count < 24) {
            memset(&entry, 0, sizeof(entry));
            if (sceIoDread(dir, &entry) <= 0) break;
            if (entry.d_name[0] == '.' || !strstr(entry.d_name, ".png")) continue;
            vd_copy(gallery_names[gallery_count], sizeof(gallery_names[0]), entry.d_name);
            gallery_sizes[gallery_count] = (unsigned int)(entry.d_stat.st_size > 0 ? entry.d_stat.st_size : 0);
            gallery_stamps[gallery_count] = gallery_stamp(&entry.d_stat);
            gallery_count++;
        }
        sceIoDclose(dir);
    }
    gallery_sort();
    if (gallery_index >= gallery_count) gallery_index = gallery_count > 0 ? gallery_count - 1 : 0;
    if (gallery_slideshow) {
        gallery_slideshow = 0;
        vd_log("gallery slideshow=0 reason=reload");
    }
}

static void gallery_set_sort(int mode) {
    char keep[48];
    keep[0] = '\0';
    if (gallery_index >= 0 && gallery_index < gallery_count) {
        vd_copy(keep, sizeof(keep), gallery_names[gallery_index]);
    }
    gallery_sort_mode = (mode + 3) % 3;
    if (gallery_marked_count > 0) {
        /* Markierungen haengen an Positionen; nach dem Umsortieren waeren sie falsch. */
        memset(gallery_marked, 0, sizeof(gallery_marked));
        gallery_marked_count = 0;
    }
    gallery_sort();
    if (keep[0]) {
        for (int i = 0; i < gallery_count; i++) {
            if (vd_streq(gallery_names[i], keep)) { gallery_index = i; break; }
        }
    }
    char message[64];
    snprintf(message, sizeof(message), "Sortierung: %s",
             gallery_sort_mode == 1 ? "Größe" : (gallery_sort_mode == 2 ? "Datum" : "Name"));
    ui_toast(message);
    vd_log("gallery sort=%s", gallery_sort_name());
}

static void gallery_send(void) {
    if (gallery_index < 0 || gallery_index >= gallery_count) return;
    char source[128];
    snprintf(source, sizeof(source), "ux0:data/vitadeck/shots/%.60s", gallery_names[gallery_index]);
    if (!copy_file(source, "ux0:data/vitadeck/screenshot.png")) {
        ui_toast("Screenshot konnte nicht kopiert werden.");
        return;
    }
    screenshot_upload_pending = 1;
    screenshot_upload_retry = 0;
    screenshot_retry_at = 0;
    req_screenshot_upload = 1;
    ui_toast("Screenshot wird gesendet …");
}

static int gallery_file_exists(const char *path) {
    int fd = sceIoOpen(path, SCE_O_RDONLY, 0);
    if (fd < 0) return 0;
    sceIoClose(fd);
    return 1;
}

static void gallery_delete(void) {
    if (gallery_index < 0 || gallery_index >= gallery_count) return;
    if (gallery_is_favorite(gallery_names[gallery_index])) {
        ui_toast("Favorit ist geschützt. START entfernt die Markierung.");
        return;
    }
    vd_phase_now("gallery-delete");
    char path[160];
    snprintf(path, sizeof(path), "ux0:data/vitadeck/shots/%.60s", gallery_names[gallery_index]);
    char thumb[176];
    snprintf(thumb, sizeof(thumb), "ux0:data/vitadeck/shots/thumbs/%.60s", gallery_names[gallery_index]);
    if (sceIoRemove(path) >= 0) {
        sceIoRemove(thumb);
        ui_toast("Screenshot gelöscht.");
        gallery_load();
    } else {
        ui_toast("Löschen fehlgeschlagen.");
    }
}

static void gallery_toggle_mark(void) {
    if (gallery_index < 0 || gallery_index >= gallery_count) return;
    gallery_marked[gallery_index] = gallery_marked[gallery_index] ? 0 : 1;
    gallery_marked_count = 0;
    for (int i = 0; i < gallery_count; i++) {
        if (gallery_marked[i]) gallery_marked_count++;
    }
    char message[64];
    snprintf(message, sizeof(message), gallery_marked[gallery_index]
                 ? "Markiert (%d)." : "Markierung entfernt (%d).", gallery_marked_count);
    ui_toast(message);
    vd_log("gallery mark index=%d count=%d", gallery_index, gallery_marked_count);
}

static void gallery_delete_marked(void) {
    int removed = 0;
    vd_phase_now("gallery-delete");
    for (int i = gallery_count - 1; i >= 0; i--) {
        if (!gallery_marked[i]) continue;
        if (gallery_is_favorite(gallery_names[i])) continue;
        char path[160];
        snprintf(path, sizeof(path), "ux0:data/vitadeck/shots/%.60s", gallery_names[i]);
        char thumb[176];
        snprintf(thumb, sizeof(thumb), "ux0:data/vitadeck/shots/thumbs/%.60s", gallery_names[i]);
        if (sceIoRemove(path) >= 0) {
            sceIoRemove(thumb);
            removed++;
        }
    }
    if (!removed) {
        ui_toast("Löschen fehlgeschlagen.");
        return;
    }
    char message[64];
    snprintf(message, sizeof(message), "%d Screenshots gelöscht.", removed);
    ui_toast(message);
    vd_log("gallery deleted=%d", removed);
    gallery_load();
}

static void gallery_clear_all(void) {
    vd_phase_now("gallery-delete");
    int removed = clear_screenshots();
    char message[64];
    snprintf(message, sizeof(message), "Alle Screenshots gelöscht (%d).", removed);
    ui_toast(message);
    vd_log("gallery cleared=%d", removed);
    gallery_index = 0;
    gallery_load();
}

static void draw_gallery(void) {
    if (!gallery_open) return;
    ui_rect(0.0f, 0.0f, SCREEN_W, SCREEN_H, vd_rgba(view_config.bg, 210));
    float x = 150.0f;
    float y = 54.0f;
    float w = 660.0f;
    float h = 430.0f;
    ui_round_rect(x, y, w, h, 18.0f, vd_rgba(view_config.panel, 252));
    ui_round_outline(x, y, w, h, 18.0f, 1.0f, vd_rgba(view_config.accent, 80));
    ui_text(x + 24.0f, y + 34.0f, 18.0f, vd_rgba(view_config.accent, 255), "SCREENSHOTS");
    char count[64];
    if (gallery_marked_count > 0) {
        snprintf(count, sizeof(count), "%d Dateien · %d markiert", gallery_count, gallery_marked_count);
    } else {
        snprintf(count, sizeof(count), "%d Dateien", gallery_count);
    }
    ui_text(x + w - 24.0f - ui_text_width(10.0f, count), y + 32.0f, 10.0f,
            vd_rgba(gallery_marked_count > 0 ? view_config.accent : view_config.muted, 190), count);
    if (gallery_count == 0) {
        ui_text(x + 24.0f, y + 80.0f, 13.0f, vd_rgba(view_config.muted, 190),
                "Noch keine Screenshots vorhanden.");
    }
    int visible = gallery_count < 9 ? gallery_count : 9;
    float list_w = 360.0f;
    for (int i = 0; i < visible; i++) {
        float row_y = y + 58.0f + (float)i * 38.0f;
        int selected = i == gallery_index;
        int marked = gallery_marked[i] != 0;
        ui_round_rect(x + 18.0f, row_y, list_w, 34.0f, 8.0f,
                      vd_rgba(marked || selected ? view_config.accent : view_config.bg,
                              selected ? 38 : (marked ? 22 : 225)));
        if (selected || marked) {
            ui_round_outline(x + 18.0f, row_y, list_w, 34.0f, 8.0f, marked ? 1.6f : 1.2f,
                             vd_rgba(view_config.accent, marked ? 220 : 180));
        }
        if (marked) {
            ui_round_rect(x + 18.0f + list_w - 30.0f, row_y + 12.0f, 10.0f, 10.0f, 3.0f,
                          vd_rgba(view_config.accent, 235));
        }
        if (gallery_is_favorite(gallery_names[i])) {
            ui_text(x + 18.0f + list_w - 66.0f, row_y + 21.0f, 9.0f,
                    vd_rgba(view_config.accent2, 230), "FAV");
        }
        char label[64];
        vd_copy(label, sizeof(label), gallery_names[i]);
        char thumb_path[176];
        snprintf(thumb_path, sizeof(thumb_path), "ux0:data/vitadeck/shots/thumbs/%.60s", gallery_names[i]);
        if (gallery_file_exists(thumb_path)) {
            ui_image(thumb_path, x + 26.0f, row_y + 3.0f, 56.0f, 28.0f);
        } else {
            ui_round_rect(x + 26.0f, row_y + 3.0f, 56.0f, 28.0f, 4.0f,
                          vd_rgba(view_config.bg, 220));
        }
        ui_text_fit(label, sizeof(label), label, 10.0f, list_w - 156.0f);
        ui_text(x + 92.0f, row_y + 22.0f, 10.0f, vd_rgba(view_config.text, 240), label);
        char size[24];
        snprintf(size, sizeof(size), "%u KB", gallery_sizes[i] / 1024);
        ui_text_right(x + 18.0f + list_w - 36.0f, row_y + 22.0f, 9.0f,
                      vd_rgba(view_config.muted, 180), size);
    }
    float px = x + 396.0f;
    float py = y + 58.0f;
    float pw = 244.0f;
    float ph = 138.0f;
    ui_round_rect(px - 4.0f, py - 4.0f, pw + 8.0f, ph + 8.0f, 10.0f,
                  vd_rgba(view_config.bg, 235));
    ui_round_outline(px - 4.0f, py - 4.0f, pw + 8.0f, ph + 8.0f, 10.0f, 1.0f,
                     vd_rgba(view_config.accent, 70));
    if (gallery_count > 0 && gallery_index >= 0 && gallery_index < gallery_count) {
        char shot_path[160];
        snprintf(shot_path, sizeof(shot_path), "ux0:data/vitadeck/shots/%.80s", gallery_names[gallery_index]);
        ui_image(shot_path, px, py, pw, ph);
        char caption[64];
        vd_copy(caption, sizeof(caption), gallery_names[gallery_index]);
        ui_text_fit(caption, sizeof(caption), caption, 9.5f, pw);
        ui_text(px, py + ph + 22.0f, 9.5f, vd_rgba(view_config.text, 225), caption);
        char detail[40];
        snprintf(detail, sizeof(detail), "%d / %d · %u KB", gallery_index + 1, gallery_count,
                 gallery_sizes[gallery_index] / 1024);
        ui_text(px, py + ph + 38.0f, 9.0f, vd_rgba(view_config.muted, 190), detail);
    } else {
        ui_text_center(px + pw * 0.5f, py + ph * 0.5f, 11.0f,
                       vd_rgba(view_config.muted, 170), "Keine Aufnahme");
    }
    const char *sort_label = gallery_sort_mode == 1 ? "Größe" : (gallery_sort_mode == 2 ? "Datum" : "Name");
    char footer[160];
    snprintf(footer, sizeof(footer), "L1/R1 Sortierung: %s  ·  L2 Diashow (3 s)", sort_label);
    ui_text_center(x + w * 0.5f, y + h - 30.0f, 9.0f, vd_rgba(view_config.muted, 160),
                   "X Senden  ·  □ Löschen  ·  SELECT Markieren  ·  △ Alle  ·  START Favorit  ·  O Zu");
    ui_text(x + 24.0f, y + h - 13.0f, 9.0f, vd_rgba(view_config.muted, 160), footer);
    if (gallery_slideshow) {
        ui_text_right(x + w - 24.0f, y + h - 13.0f, 9.0f, vd_rgba(view_config.accent2, 235),
                      "DIASHOW");
    }
}

static int gallery_touch(float tx, float ty) {
    if (!gallery_open) return 0;
    float x = 150.0f;
    float y = 54.0f;
    float w = 660.0f;
    for (int i = 0; i < 9 && i < gallery_count; i++) {
        float row_y = y + 58.0f + (float)i * 38.0f;
        if (tx >= x + 18.0f && tx <= x + 378.0f && ty >= row_y && ty <= row_y + 34.0f) {
            gallery_index = i;
            return 1;
        }
    }
    if (tx < x || tx > x + w || ty < y || ty > y + 430.0f) {
        gallery_open = 0;
        gallery_close_probe = 1;
        vd_phase_now("gallery-close-begin");
    }
    return 1;
}

static int is_write_op(const char *op) {
    static const char *WRITE_OPS[] = {
        "collect-postmaster", "digest", "checklist-toggle", "checklist-add",
        "checklist-reset", "checklist-delete", "reminder-delete", "reminder-add", "loadout", "loadout-missing", "loadout-next",
        "loadout-prev", "postmaster-counter", "xur-remind", "batch", "workflow",
        "refresh-inventory", "refresh-wishlist", "refresh", "game-launch",
        "webhook-test", "job-cancel", "macro", "plugin", "custom"
    };
    for (unsigned int i = 0; i < sizeof(WRITE_OPS) / sizeof(WRITE_OPS[0]); i++) {
        if (vd_streq(op, WRITE_OPS[i])) return 1;
    }
    return 0;
}

static void queue_action(const VdButton *button) {
    if (view_status.read_only && is_write_op(button->op)) {
        ui_toast("Das Destiny 2 Tool ist im Lesemodus.");
        return;
    }
    if (view_action_pending) {
        if (action_queue_count < (int)(sizeof(action_queue) / sizeof(action_queue[0]))) {
            action_queue[action_queue_count++] = *button;
            char message[64];
            snprintf(message, sizeof(message), "In Warteschlange: %d", action_queue_count);
            ui_toast(message);
        } else {
            ui_toast("Warteschlange ist voll.");
        }
        return;
    }
    lock_shared();
    vd_copy(shared.action_id, sizeof(shared.action_id), button->id);
    shared.action_pending = 1;
    bump_version();
    unlock_shared();
    req_action = 1;
    ui_toast("Aktion wird gesendet …");
}

static void pump_action_queue(void) {
    if (action_queue_count <= 0 || view_action_pending) return;
    VdButton next = action_queue[0];
    for (int i = 1; i < action_queue_count; i++) action_queue[i - 1] = action_queue[i];
    action_queue_count -= 1;
    lock_shared();
    vd_copy(shared.action_id, sizeof(shared.action_id), next.id);
    shared.action_pending = 1;
    bump_version();
    unlock_shared();
    req_action = 1;
    char message[96];
    snprintf(message, sizeof(message), "Nächste Aktion: %.39s", next.label[0] ? next.label : next.id);
    ui_toast(message);
}

static int find_button_by_id(const char *id, VdButton *out) {
    if (!id || !id[0] || !out) return 0;
    int found = 0;
    lock_shared();
    for (int page = 0; page < shared.config.page_count && !found; page++) {
        for (int index = 0; index < VD_BUTTONS_PER_PAGE; index++) {
            const VdButton *button = &shared.config.pages[page].buttons[index];
            if (vd_streq(button->id, id)) {
                *out = *button;
                found = 1;
                break;
            }
        }
    }
    unlock_shared();
    return found;
}

static void offline_push(const VdButton *button, int attempts) {
    if (!button) return;
    if (offline_queue_count >= (int)(sizeof(offline_queue) / sizeof(offline_queue[0]))) {
        for (int i = 1; i < offline_queue_count; i++) {
            offline_queue[i - 1] = offline_queue[i];
            offline_queue_attempts[i - 1] = offline_queue_attempts[i];
        }
        offline_queue_count--;
    }
    offline_queue[offline_queue_count] = *button;
    offline_queue_attempts[offline_queue_count] = (unsigned char)(attempts > 250 ? 250 : attempts);
    offline_queue_count++;
}

static void offline_note_failure(const char *id) {
    if (offline_inflight_active && vd_streq(offline_inflight.id, id)) {
        VdButton failed = offline_inflight;
        int attempts = offline_inflight_attempts + 1;
        offline_inflight_active = 0;
        if (attempts >= 3) {
            char message[96];
            snprintf(message, sizeof(message), "Offline-Aktion verworfen: %.36s",
                     failed.label[0] ? failed.label : failed.id);
            ui_toast(message);
            vd_log("offline dropped id=%.32s attempts=%d", failed.id, attempts);
            return;
        }
        offline_push(&failed, attempts);
        char message[96];
        snprintf(message, sizeof(message), "Weiter vorgemerkt (%d): %.32s",
                 offline_queue_count, failed.label[0] ? failed.label : failed.id);
        ui_toast(message);
        vd_log("offline retry id=%.32s attempts=%d queued=%d", failed.id, attempts, offline_queue_count);
        return;
    }
    VdButton button;
    if (!find_button_by_id(id, &button)) return;
    int duplicate = 0;
    for (int i = 0; i < offline_queue_count; i++) {
        if (vd_streq(offline_queue[i].id, button.id)) { duplicate = 1; break; }
    }
    if (!duplicate) offline_push(&button, 0);
    char message[96];
    snprintf(message, sizeof(message), "PC offline – vorgemerkt (%d): %.32s",
             offline_queue_count, button.label[0] ? button.label : button.id);
    ui_toast(message);
    vd_log("offline queued id=%.32s count=%d", button.id, offline_queue_count);
}

static void offline_note_success(const char *id) {
    if (!offline_inflight_active || !vd_streq(offline_inflight.id, id)) return;
    char label[48];
    vd_copy(label, sizeof(label), offline_inflight.label[0] ? offline_inflight.label : offline_inflight.id);
    offline_inflight_active = 0;
    offline_inflight_attempts = 0;
    char message[96];
    snprintf(message, sizeof(message), "Nachgesendet: %.40s", label);
    ui_toast(message);
    vd_log("offline sent id=%.32s", id);
}

static void offline_flush(void) {
    if (offline_queue_count <= 0 || offline_inflight_active) return;
    if (!view_connected || view_action_pending) return;
    if (offline_retry_at > vd_time_ms()) return;
    VdButton next = offline_queue[0];
    int attempts = offline_queue_attempts[0];
    for (int i = 1; i < offline_queue_count; i++) {
        offline_queue[i - 1] = offline_queue[i];
        offline_queue_attempts[i - 1] = offline_queue_attempts[i];
    }
    offline_queue_count--;
    offline_inflight = next;
    offline_inflight_active = 1;
    offline_inflight_attempts = attempts;
    offline_retry_at = vd_time_ms() + 4000ULL;
    lock_shared();
    vd_copy(shared.action_id, sizeof(shared.action_id), next.id);
    shared.action_pending = 1;
    bump_version();
    unlock_shared();
    req_action = 1;
    char message[96];
    snprintf(message, sizeof(message), "Offline-Aktion wird gesendet: %.30s",
             next.label[0] ? next.label : next.id);
    ui_toast(message);
    vd_log("offline flush id=%.32s remaining=%d", next.id, offline_queue_count);
}

static void detail_push_current(void) {
    if (detail_view >= 0 && detail_view < view_status.view_count && detail_stack_depth < 6) {
        detail_stack[detail_stack_depth++] = detail_view;
    }
}

static void detail_back(void) {
    detail_filter = 0;
    detail_sort = 0;
    detail_search[0] = '\0';
    if (detail_stack_depth > 0) {
        detail_view = detail_stack[--detail_stack_depth];
        detail_row = 0;
        detail_scroll = 0;
        detail_can_apply = 0;
        detail_loadout_id[0] = '\0';
        detail_button_id[0] = '\0';
        return;
    }
    detail_view = -1;
    detail_can_apply = 0;
}

static int detail_visible_rows(void) {
    if (detail_view < 0 || detail_view >= view_status.view_count) return 0;
    const VdView *view = &view_status.views[detail_view];
    if (!detail_filter) return view->row_count;
    int count = 0;
    for (int i = 0; i < view->row_count; i++) {
        if (view->rows[i].action[0]) count++;
    }
    return count;
}

static int detail_row_visible(int index) {
    if (detail_view < 0 || detail_view >= view_status.view_count) return 0;
    if (index < 0 || index >= view_status.views[detail_view].row_count) return 0;
    const VdRow *row = &view_status.views[detail_view].rows[index];
    if (detail_filter && !row->action[0]) return 0;
    if (detail_search[0] && !strstr(row->label, detail_search) && !strstr(row->value, detail_search)) return 0;
    return 1;
}

static void detail_move_filtered(int direction) {
    if (detail_view < 0 || detail_view >= view_status.view_count) return;
    const VdView *view = &view_status.views[detail_view];
    if (!detail_filter && !detail_search[0]) {
        if (direction < 0) {
            if (detail_row > 0) detail_row--;
        } else if (detail_row + 1 < view->row_count) {
            detail_row++;
        }
        return;
    }
    int index = detail_row + (direction < 0 ? -1 : 1);
    while (index >= 0 && index < view->row_count) {
        if (detail_row_visible(index)) {
            detail_row = index;
            return;
        }
        index += direction < 0 ? -1 : 1;
    }
}

static int open_item_detail(const VdButton *button) {
    if (!button || !vd_streq(button->op, "item")) return 0;
    if (!button->target[0]) {
        ui_toast("Kein Item ausgewählt.");
        return 1;
    }
    char view_key[96];
    snprintf(view_key, sizeof(view_key), "item:%.88s", button->target);
    int index = find_view(view_key);
    if (index < 0) {
        ui_toast(view_status_ready ? "Item-Details noch nicht geladen." : "Noch keine Live-Daten geladen.");
        req_status = 1;
        return 1;
    }
    req_status = 1;
    detail_push_current();
    detail_filter = 0;
    detail_scroll = 0;
    detail_view = index;
    detail_row = 0;
    detail_can_apply = 0;
    detail_loadout_id[0] = '\0';
    detail_button_id[0] = '\0';
    vd_log("item detail view=%d key=%.40s", index, view_key);
    return 1;
}

static int open_loadout_detail(const VdButton *button) {
    if (!button) return 0;
    if (open_item_detail(button)) return 1;
    if (!vd_streq(button->op, "loadout") && !vd_streq(button->op, "loadout-detail")) return 0;
    if (!button->target[0]) {
        ui_toast("Kein Loadout ausgewählt.");
        return 1;
    }
    char view_key[96];
    snprintf(view_key, sizeof(view_key), "loadout:%.87s", button->target);
    int index = find_view(view_key);
    if (index < 0) {
        ui_toast(view_status_ready ? "Loadout-Details noch nicht geladen." : "Noch keine Live-Daten geladen.");
        req_status = 1;
        return 1;
    }
    req_status = 1;
    detail_push_current();
    detail_filter = 0;
    detail_scroll = 0;
    detail_view = index;
    detail_row = 0;
    detail_can_apply = 1;
    vd_copy(detail_loadout_id, sizeof(detail_loadout_id), button->target);
    vd_copy(detail_button_id, sizeof(detail_button_id), button->id);
    vd_log("loadout detail view=%d key=%.40s", index, view_status.views[index].key);
    return 1;
}

static void apply_detail_loadout(void) {
    if (!detail_can_apply || !detail_loadout_id[0]) return;
    VdButton button;
    memset(&button, 0, sizeof(button));
    vd_copy(button.id, sizeof(button.id), detail_button_id[0] ? detail_button_id : "detail_apply");
    vd_copy(button.label, sizeof(button.label), "Loadout anwenden");
    vd_copy(button.op, sizeof(button.op), "loadout");
    vd_copy(button.target, sizeof(button.target), detail_loadout_id);
    detail_view = -1;
    detail_can_apply = 0;
    queue_action(&button);
}

static void detail_activate_row(void) {
    if (detail_view < 0 || detail_view >= view_status.view_count) return;
    const VdView *view = &view_status.views[detail_view];
    if (detail_row < 0 || detail_row >= view->row_count) return;
    const VdRow *row = &view->rows[detail_row];
    if (!row->action[0] || !row->target[0]) {
        ui_toast("Diese Zeile hat keine Aktion.");
        return;
    }
    VdButton button;
    memset(&button, 0, sizeof(button));
    vd_copy(button.id, sizeof(button.id), "detail_row");
    vd_copy(button.label, sizeof(button.label), row->label);
    vd_copy(button.sub, sizeof(button.sub), row->value);
    button.color = view_config.accent;
    if (vd_streq(row->action, "item")) {
        vd_copy(button.op, sizeof(button.op), "item");
        vd_copy(button.target, sizeof(button.target), row->target);
        open_item_detail(&button);
        return;
    }
    if (vd_streq(row->action, "loadout-detail")) {
        vd_copy(button.op, sizeof(button.op), "loadout-detail");
        vd_copy(button.target, sizeof(button.target), row->target);
        open_loadout_detail(&button);
        return;
    }
    vd_copy(button.op, sizeof(button.op), row->action);
    vd_copy(button.target, sizeof(button.target), row->target);
    lock_shared();
    vd_copy(shared.row_op, sizeof(shared.row_op), row->action);
    vd_copy(shared.row_target, sizeof(shared.row_target), row->target);
    vd_copy(shared.row_label, sizeof(shared.row_label), row->label);
    unlock_shared();
    req_row_action = 1;
    ui_toast("Aktion wird gesendet …");
}

static void activate_button(int page_index, int button_index) {
    if (page_index < 0 || page_index >= view_config.page_count) return;
    const VdButton *button = &view_config.pages[page_index].buttons[button_index];
    vd_log("activate page=%d button=%d op=%s target=%.32s", page_index + 1, button_index + 1, button->op, button->target);
    if (button->hidden) {
        ui_toast("Diese Taste ist lokal ausgeblendet.");
        return;
    }
    if (!button->enabled) {
        ui_toast(button->disabled_reason[0] ? button->disabled_reason : "Diese Taste ist gerade nicht verfügbar.");
        return;
    }
    if (vd_streq(button->op, "palette")) {
        palette_open_with_query(button->target);
        return;
    }
    if (vd_streq(button->op, "item")) {
        open_item_detail(button);
        return;
    }
    if (vd_streq(button->op, "live")) {
        const char *key = button->target;
        if (vd_streq(key, "postmaster")) key = "postmaster";
        else if (vd_streq(key, "vault")) key = "inventory";
        else if (vd_streq(key, "xur")) key = "xur";
        else if (vd_streq(key, "reset")) key = "weekly";
        int index = find_view(key);
        if (index >= 0) {
            req_status = 1;
            detail_scroll = 0;
            detail_view = index;
            detail_row = 0;
            detail_can_apply = 0;
            detail_loadout_id[0] = '\0';
            detail_button_id[0] = '\0';
        } else {
            ui_toast(view_status_ready ? "Live-Ansicht noch nicht geladen." : "Noch keine Live-Daten.");
            req_status = 1;
        }
        return;
    }
    if (vd_streq(button->op, "notes-view") || vd_streq(button->op, "reminders-view") ||
        vd_streq(button->op, "queue-view") || vd_streq(button->op, "digest-view")) {
        const char *key = vd_streq(button->op, "notes-view") ? "notes"
            : vd_streq(button->op, "reminders-view") ? "reminders"
            : vd_streq(button->op, "queue-view") ? "queue" : "digest";
        int index = find_view(key);
        if (index >= 0) {
            req_status = 1;
            detail_scroll = 0;
            detail_view = index;
            detail_row = 0;
            detail_can_apply = 0;
            detail_loadout_id[0] = '\0';
            detail_button_id[0] = '\0';
        } else {
            ui_toast(view_status_ready ? "Ansicht noch nicht geladen." : "Noch keine Live-Daten.");
            req_status = 1;
        }
        return;
    }
    if (vd_streq(button->op, "search")) {
        char key[96];
        snprintf(key, sizeof(key), "search:%s", button->target);
        int index = find_view(key);
        if (index >= 0) {
            req_status = 1;
            detail_scroll = 0;
            detail_view = index;
            detail_row = 0;
            detail_can_apply = 0;
            detail_loadout_id[0] = '\0';
            detail_button_id[0] = '\0';
        } else {
            ui_toast(view_status_ready ? "Suchergebnis noch nicht geladen." : "Noch keine Live-Daten.");
            req_status = 1;
        }
        return;
    }
    if (vd_streq(button->op, "none")) {
        ui_toast("Diese Taste hat noch keine Aktion.");
        return;
    }
    if (vd_streq(button->op, "page")) {
        int target = vd_parse_int(button->target, 0);
        target = vd_clamp(target, 0, view_config.page_count - 1);
        selected_page = target;
        selected_button = 0;
        return;
    }
    if (view_status.read_only && is_write_op(button->op)) {
        ui_toast("Das Destiny 2 Tool ist im Lesemodus.");
        return;
    }
    if (vd_streq(button->op, "stat") || vd_streq(button->op, "loadout-detail")) {
        char view_key[96];
        const char *key = button->target;
        if (vd_streq(button->op, "loadout-detail")) {
            if (!button->target[0]) {
                ui_toast("Kein Loadout ausgewählt.");
                return;
            }
            snprintf(view_key, sizeof(view_key), "loadout:%.87s", button->target);
            key = view_key;
        }
        int index = find_view(key);
        if (index < 0) {
            ui_toast(view_status_ready ? "Keine Daten für diese Anzeige." : "Noch keine Live-Daten geladen.");
            return;
        }
        req_status = 1;
        detail_scroll = 0;
        detail_view = index;
        detail_row = 0;
        detail_can_apply = vd_streq(button->op, "loadout-detail") && button->target[0] != '\0';
        if (detail_can_apply) {
            vd_copy(detail_loadout_id, sizeof(detail_loadout_id), button->target);
            vd_copy(detail_button_id, sizeof(detail_button_id), button->id);
        }
        vd_log("detail open view=%d key=%.40s", index, view_status.views[index].key);
        return;
    }
    if (button->confirm) {
        confirm_page = page_index;
        confirm_button = button_index;
        confirm_at = vd_time_ms();
        return;
    }
    queue_action(button);
}

enum { PAL_ACTION = 0, PAL_PAGE = 1, PAL_BUTTON = 2, PAL_VIEW = 3 };

#define PALETTE_X 70.0f
#define PALETTE_Y 44.0f
#define PALETTE_W 820.0f
#define PALETTE_H 456.0f
#define PALETTE_ROW_H 38.0f
#define PALETTE_ROWS 7

static void palette_utf8_to_utf16(const char *src, SceWChar16 *dst, int max) {
    int out = 0;
    if (!src || !dst || max <= 0) return;
    while (*src && out < max - 1) {
        unsigned char c = (unsigned char)*src++;
        unsigned int cp = '?';
        if (c < 0x80) {
            cp = c;
        } else if ((c & 0xE0) == 0xC0 && (*src & 0xC0) == 0x80) {
            cp = ((unsigned int)(c & 0x1F) << 6) | (unsigned int)(*src++ & 0x3F);
        } else if ((c & 0xF0) == 0xE0 && (src[0] & 0xC0) == 0x80 && (src[1] & 0xC0) == 0x80) {
            cp = ((unsigned int)(c & 0x0F) << 12) | ((unsigned int)(src[0] & 0x3F) << 6) |
                 (unsigned int)(src[1] & 0x3F);
            src += 2;
        } else {
            while ((*src & 0xC0) == 0x80) src++;
        }
        dst[out++] = (SceWChar16)(cp > 0xFFFF ? '?' : cp);
    }
    dst[out] = 0;
}

static void palette_utf16_to_utf8(const SceWChar16 *src, char *dst, int max) {
    int out = 0;
    if (!src || !dst || max <= 0) return;
    for (int i = 0; src[i] && out < max - 4; i++) {
        unsigned int cp = src[i];
        if (cp < 0x80) {
            dst[out++] = (char)cp;
        } else if (cp < 0x800) {
            dst[out++] = (char)(0xC0 | (cp >> 6));
            dst[out++] = (char)(0x80 | (cp & 0x3F));
        } else {
            dst[out++] = (char)(0xE0 | (cp >> 12));
            dst[out++] = (char)(0x80 | ((cp >> 6) & 0x3F));
            dst[out++] = (char)(0x80 | (cp & 0x3F));
        }
    }
    dst[out] = '\0';
}

static void palette_add(int kind, int page, int button, int view, int action,
                        const char *label, const char *hint) {
    if (palette_item_count >= VD_PALETTE_MAX) return;
    VdPaletteItem *item = &palette_items[palette_item_count++];
    memset(item, 0, sizeof(*item));
    item->kind = kind;
    item->page = page;
    item->button = button;
    item->view = view;
    item->action = action;
    vd_copy(item->label, sizeof(item->label), label ? label : "");
    vd_copy(item->hint, sizeof(item->hint), hint ? hint : "");
}

static void palette_build(void) {
    palette_item_count = 0;
    palette_add(PAL_ACTION, 0, 0, 0, 0, "Deck aktualisieren", "Daten neu laden");
    palette_add(PAL_ACTION, 0, 0, 0, 1, "Einstellungen öffnen", "Vita");
    palette_add(PAL_ACTION, 0, 0, 0, 2, "Diagnose öffnen", "Vita");
    palette_add(PAL_ACTION, 0, 0, 0, 3, "Screenshot senden", "Vita");
    palette_add(PAL_ACTION, 0, 0, 0, 4, "Benachrichtigungen", "Vita");
    palette_add(PAL_ACTION, 0, 0, 0, 5, "Zur Startseite", "Seite 1");
    for (int p = 0; p < view_config.page_count; p++) {
        char label[64];
        char hint[32];
        snprintf(label, sizeof(label), "Gehe zu %.40s", view_config.pages[p].name);
        snprintf(hint, sizeof(hint), "Seite %d", p + 1);
        palette_add(PAL_PAGE, p, 0, 0, 0, label, hint);
    }
    for (int p = 0; p < view_config.page_count; p++) {
        const VdPage *page = &view_config.pages[p];
        for (int b = 0; b < VD_BUTTONS_PER_PAGE; b++) {
            const VdButton *button = &page->buttons[b];
            if (!button->label[0] || button->hidden) continue;
            char hint[48];
            if (button->sub[0]) {
                vd_copy(hint, sizeof(hint), button->sub);
            } else {
                snprintf(hint, sizeof(hint), "Seite %d · %s", p + 1, op_hint(button->op));
            }
            palette_add(PAL_BUTTON, p, b, 0, 0, button->label, hint);
        }
    }
    for (int i = 0; i < view_status.view_count; i++) {
        const VdView *view = &view_status.views[i];
        const char *label = view->title[0] ? view->title : view->key;
        const char *hint = view->sub[0] ? view->sub : "Ansicht";
        palette_add(PAL_VIEW, 0, 0, i, 0, label, hint);
    }
}

static int palette_score_item(const VdPaletteItem *item, const char *query) {
    if (!query || !query[0]) return 0;
    char hay[128];
    char needle[64];
    snprintf(hay, sizeof(hay), "%s %s", item->label, item->hint);
    vd_copy(needle, sizeof(needle), query);
    for (char *p = hay; *p; p++) {
        if (*p >= 'A' && *p <= 'Z') *p = (char)(*p + 32);
    }
    for (char *p = needle; *p; p++) {
        if (*p >= 'A' && *p <= 'Z') *p = (char)(*p + 32);
    }
    const char *hit = strstr(hay, needle);
    if (hit) return 200 - (int)(hit - hay);
    int score = 0;
    int position = 0;
    int last = -1;
    for (const char *p = needle; *p; p++) {
        const char *found = strchr(hay + position, *p);
        if (!found) return -1;
        int at = (int)(found - hay);
        score += (at == last + 1) ? 4 : 1;
        if (at == 0) score += 3;
        last = at;
        position = at + 1;
    }
    return score;
}

static int palette_item_same(const VdPaletteItem *a, const VdPaletteItem *b) {
    return a->kind == b->kind && a->page == b->page && a->button == b->button &&
           a->view == b->view && a->action == b->action;
}

static void palette_remember(const VdPaletteItem *item) {
    int existing = -1;
    for (int i = 0; i < palette_recent_count; i++) {
        if (palette_item_same(&palette_recent[i], item)) {
            existing = i;
            break;
        }
    }
    if (existing >= 0) {
        for (int i = existing; i > 0; i--) palette_recent[i] = palette_recent[i - 1];
    } else {
        if (palette_recent_count < 5) palette_recent_count++;
        for (int i = palette_recent_count - 1; i > 0; i--) palette_recent[i] = palette_recent[i - 1];
    }
    palette_recent[0] = *item;
}

static void palette_apply_recent(void) {
    if (palette_query[0] || palette_recent_count <= 0) return;
    int ordered[VD_PALETTE_MAX];
    int count = 0;
    for (int r = 0; r < palette_recent_count; r++) {
        for (int i = 0; i < palette_result_count; i++) {
            int index = palette_order[i];
            if (!palette_item_same(&palette_items[index], &palette_recent[r])) continue;
            int duplicate = 0;
            for (int k = 0; k < count; k++) if (ordered[k] == index) duplicate = 1;
            if (!duplicate) ordered[count++] = index;
            break;
        }
    }
    for (int i = 0; i < palette_result_count; i++) {
        int index = palette_order[i];
        int duplicate = 0;
        for (int k = 0; k < count; k++) if (ordered[k] == index) duplicate = 1;
        if (!duplicate) ordered[count++] = index;
    }
    for (int i = 0; i < count; i++) palette_order[i] = ordered[i];
    palette_result_count = count;
}

static void palette_apply_query(void) {
    int scores[VD_PALETTE_MAX];
    palette_result_count = 0;
    for (int i = 0; i < palette_item_count; i++) {
        if (palette_filter == 1 && palette_items[i].kind != PAL_PAGE) continue;
        if (palette_filter == 2 && palette_items[i].kind != PAL_BUTTON) continue;
        if (palette_filter == 3 && palette_items[i].kind != PAL_VIEW) continue;
        if (palette_filter == 4 && palette_items[i].kind != PAL_ACTION) continue;
        int score = palette_score_item(&palette_items[i], palette_query);
        if (score < 0) continue;
        int position = palette_result_count;
        while (position > 0 && scores[position - 1] < score) {
            scores[position] = scores[position - 1];
            palette_order[position] = palette_order[position - 1];
            position--;
        }
        scores[position] = score;
        palette_order[position] = i;
        palette_result_count++;
    }
    if (palette_selected > palette_result_count) palette_selected = palette_result_count;
    if (palette_selected < 0) palette_selected = 0;
    palette_first = 0;
    palette_apply_recent();
}

static void palette_close(void) {
    if (palette_ime_open) {
        sceImeDialogAbort();
        sceImeDialogTerm();
        palette_ime_open = 0;
    }
    palette_open = 0;
    palette_selected = 0;
    palette_first = 0;
    palette_keys_open = 0;
    palette_key_focus = 0;
    vd_phase("palette-close");
}

static void palette_open_with_query(const char *query) {
    palette_build();
    vd_copy(palette_query, sizeof(palette_query), query ? query : "");
    palette_open = 1;
    palette_selected = 0;
    palette_first = 0;
    palette_keys_open = 0;
    palette_key_focus = 0;
    pages_open = 0;
    context_page = -1;
    confirm_page = -1;
    notices_open = 0;
    palette_apply_query();
    vd_phase("palette-open");
    vd_log("palette open items=%d results=%d query=%.24s", palette_item_count,
           palette_result_count, palette_query);
}

static void palette_move(int delta) {
    if (!palette_open) return;
    int next = palette_selected + delta;
    if (next < 0) next = 0;
    if (next > palette_result_count) next = palette_result_count;
    palette_selected = next;
    int index = palette_selected > 0 ? palette_selected - 1 : 0;
    if (index < palette_first) palette_first = index;
    if (index >= palette_first + PALETTE_ROWS) palette_first = index - PALETTE_ROWS + 1;
}

static void palette_run(int index) {
    if (index < 0 || index >= palette_result_count) return;
    VdPaletteItem *item = &palette_items[palette_order[index]];
    palette_remember(item);
    palette_close();
    switch (item->kind) {
        case PAL_BUTTON:
            selected_page = item->page;
            selected_button = item->button;
            activate_button(item->page, item->button);
            break;
        case PAL_VIEW:
            if (item->view >= 0 && item->view < view_status.view_count) {
                req_status = 1;
                detail_scroll = 0;
                detail_view = item->view;
                detail_row = 0;
                detail_can_apply = 0;
                detail_loadout_id[0] = '\0';
                detail_button_id[0] = '\0';
            }
            break;
        case PAL_PAGE:
            selected_page = item->page;
            selected_button = 0;
            break;
        case PAL_ACTION:
            switch (item->action) {
                case 0:
                    req_config = 1;
                    req_status = 1;
                    ui_toast("Daten werden aktualisiert …");
                    break;
                case 1:
                    open_settings();
                    break;
                case 2:
                    diagnostic_open = 1;
                    break;
                case 3:
                    capture_pending = 1;
                    screenshot_upload_pending = 1;
                    ui_toast("Screenshot wird gesendet …");
                    break;
                case 4:
                    notices_open = 1;
                    break;
                case 5:
                    selected_page = 0;
                    selected_button = 0;
                    break;
                default:
                    break;
            }
            break;
        default:
            break;
    }
}

static int palette_ime_begin(void) {
    if (!palette_open) return 0;
    if (!palette_ime_ready) {
        int rc = sceSysmoduleLoadModule(SCE_SYSMODULE_IME);
        palette_ime_ready = (rc == 0);
        if (!palette_ime_ready) {
            ui_toast("Systemtastatur nicht verfügbar.");
            return 0;
        }
    }
    palette_utf8_to_utf16(palette_query, palette_ime_buffer, 64);
    palette_utf8_to_utf16("Befehl suchen", palette_ime_title, 32);
    SceImeDialogParam param;
    sceImeDialogParamInit(&param);
    param.type = SCE_IME_TYPE_BASIC_LATIN;
    param.supportedLanguages = SCE_IME_LANGUAGE_GERMAN | SCE_IME_LANGUAGE_ENGLISH;
    param.languagesForced = SCE_TRUE;
    param.option = SCE_IME_OPTION_NO_AUTO_CAPITALIZATION | SCE_IME_OPTION_NO_ASSISTANCE;
    param.dialogMode = SCE_IME_DIALOG_DIALOG_MODE_WITH_CANCEL;
    param.textBoxMode = SCE_IME_DIALOG_TEXTBOX_MODE_WITH_CLEAR;
    param.title = palette_ime_title;
    param.maxTextLength = 40;
    param.initialText = palette_ime_buffer;
    param.inputTextBuffer = palette_ime_buffer;
    int rc = sceImeDialogInit(&param);
    if (rc < 0) {
        char message[80];
        snprintf(message, sizeof(message), "Tastatur nicht verfügbar (0x%08X).", (unsigned int)rc);
        ui_toast(message);
        vd_log("ime init failed code=0x%08X", (unsigned int)rc);
        return 0;
    }
    palette_ime_open = 1;
    vd_phase("keyboard-open");
    vd_log("ime open");
    return 1;
}

static void page_ime_sanitize(char *name) {
    size_t w = 0;
    for (size_t r = 0; name[r]; r++) {
        unsigned char c = (unsigned char)name[r];
        if (c < 32 || c == '"' || c == '\\') name[w++] = ' ';
        else name[w++] = (char)c;
    }
    name[w] = 0;
    while (w > 0 && name[w - 1] == ' ') name[--w] = 0;
}

static int page_ime_begin(void) {
    if (!pages_open || view_config.page_count <= 0) return 0;
    if (!palette_ime_ready) {
        int rc = sceSysmoduleLoadModule(SCE_SYSMODULE_IME);
        palette_ime_ready = (rc == 0);
        if (!palette_ime_ready) {
            ui_toast("Systemtastatur nicht verfügbar.");
            return 0;
        }
    }
    page_ime_index = pages_index;
    const char *current = view_config.pages[page_ime_index].name;
    palette_utf8_to_utf16(current, page_ime_buffer, 64);
    palette_utf8_to_utf16("Seitenname", page_ime_title, 32);
    SceImeDialogParam param;
    sceImeDialogParamInit(&param);
    param.type = SCE_IME_TYPE_BASIC_LATIN;
    param.supportedLanguages = SCE_IME_LANGUAGE_GERMAN | SCE_IME_LANGUAGE_ENGLISH;
    param.languagesForced = SCE_TRUE;
    param.option = SCE_IME_OPTION_NO_AUTO_CAPITALIZATION | SCE_IME_OPTION_NO_ASSISTANCE;
    param.dialogMode = SCE_IME_DIALOG_DIALOG_MODE_WITH_CANCEL;
    param.textBoxMode = SCE_IME_DIALOG_TEXTBOX_MODE_WITH_CLEAR;
    param.title = page_ime_title;
    param.maxTextLength = 20;
    param.initialText = page_ime_buffer;
    param.inputTextBuffer = page_ime_buffer;
    int rc = sceImeDialogInit(&param);
    if (rc < 0) {
        char message[80];
        snprintf(message, sizeof(message), "Tastatur nicht verfügbar (0x%08X).", (unsigned int)rc);
        ui_toast(message);
        vd_log("page ime init failed code=0x%08X", (unsigned int)rc);
        return 0;
    }
    page_ime_open = 1;
    vd_phase("keyboard-open");
    vd_log("page ime open index=%d", page_ime_index);
    return 1;
}

static void page_ime_poll(void) {
    if (!page_ime_open) return;
    SceCommonDialogStatus status = sceImeDialogGetStatus();
    if (status == SCE_COMMON_DIALOG_STATUS_FINISHED) {
        SceImeDialogResult result;
        memset(&result, 0, sizeof(result));
        int rc = sceImeDialogGetResult(&result);
        sceImeDialogTerm();
        page_ime_open = 0;
        vd_phase("keyboard-close");
        if (rc < 0 || result.button == SCE_IME_DIALOG_BUTTON_CLOSE) return;
        char name[24];
        palette_utf16_to_utf8(page_ime_buffer, name, sizeof(name));
        page_ime_sanitize(name);
        if (!name[0]) {
            ui_toast("Seitenname fehlt.");
            return;
        }
        vd_copy(deck_page_name, sizeof(deck_page_name), name);
        deck_page_index = page_ime_index;
        deck_page_op = 3;
        req_deck_page = 1;
        pages_open = 0;
        ui_toast("Seite wird umbenannt …");
        vd_log("page rename index=%d name=%s", deck_page_index, deck_page_name);
    } else if (status == SCE_COMMON_DIALOG_STATUS_NONE) {
        page_ime_open = 0;
        vd_phase("keyboard-close");
    }
}

static int text_ime_begin(int kind, const char *title) {
    if (!palette_ime_ready) {
        int rc = sceSysmoduleLoadModule(SCE_SYSMODULE_IME);
        palette_ime_ready = (rc == 0);
        if (!palette_ime_ready) {
            ui_toast("Systemtastatur nicht verfügbar.");
            return 0;
        }
    }
    text_ime_kind = kind;
    text_ime_buffer[0] = 0;
    palette_utf8_to_utf16(title ? title : "Text", text_ime_title, 32);
    SceImeDialogParam param;
    sceImeDialogParamInit(&param);
    param.type = SCE_IME_TYPE_BASIC_LATIN;
    param.supportedLanguages = SCE_IME_LANGUAGE_GERMAN | SCE_IME_LANGUAGE_ENGLISH;
    param.languagesForced = SCE_TRUE;
    param.option = SCE_IME_OPTION_NO_AUTO_CAPITALIZATION | SCE_IME_OPTION_NO_ASSISTANCE;
    param.dialogMode = SCE_IME_DIALOG_DIALOG_MODE_WITH_CANCEL;
    param.textBoxMode = SCE_IME_DIALOG_TEXTBOX_MODE_WITH_CLEAR;
    param.title = text_ime_title;
    param.maxTextLength = 80;
    param.initialText = text_ime_buffer;
    param.inputTextBuffer = text_ime_buffer;
    int rc = sceImeDialogInit(&param);
    if (rc < 0) {
        char message[80];
        snprintf(message, sizeof(message), "Tastatur nicht verfügbar (0x%08X).", (unsigned int)rc);
        ui_toast(message);
        return 0;
    }
    text_ime_open = 1;
    vd_phase("keyboard-open");
    return 1;
}

static void text_ime_poll(void) {
    if (!text_ime_open) return;
    SceCommonDialogStatus status = sceImeDialogGetStatus();
    if (status == SCE_COMMON_DIALOG_STATUS_FINISHED) {
        SceImeDialogResult result;
        memset(&result, 0, sizeof(result));
        int rc = sceImeDialogGetResult(&result);
        sceImeDialogTerm();
        text_ime_open = 0;
        vd_phase("keyboard-close");
        if (rc < 0 || result.button == SCE_IME_DIALOG_BUTTON_CLOSE) return;
        char text[96];
        palette_utf16_to_utf8(text_ime_buffer, text, sizeof(text));
        page_ime_sanitize(text);
        if (!text[0]) {
            if (text_ime_kind == 4) {
                detail_search[0] = '\0';
                detail_row = 0;
                detail_scroll = 0;
                ui_toast("Suche gelöscht.");
                vd_log("detail search cleared");
                return;
            }
            ui_toast("Text fehlt.");
            return;
        }
        if (text_ime_kind == 4) {
            vd_copy(detail_search, sizeof(detail_search), text);
            detail_row = 0;
            detail_scroll = 0;
            if (detail_search[0] && !detail_row_visible(0)) detail_move_filtered(1);
            char message[80];
            snprintf(message, sizeof(message), "Suche: %.40s", detail_search);
            ui_toast(message);
            vd_log("detail search=%.32s", detail_search);
            return;
        }
        lock_shared();
        vd_copy(shared.row_op, sizeof(shared.row_op),
                text_ime_kind == 2 ? "checklist-add" : "reminder-add");
        vd_copy(shared.row_target, sizeof(shared.row_target), text);
        vd_copy(shared.row_label, sizeof(shared.row_label),
                text_ime_kind == 2 ? "Checklisten-Punkt anlegen" : "Erinnerung anlegen");
        bump_version();
        unlock_shared();
        req_row_action = 1;
        ui_toast(text_ime_kind == 2 ? "Punkt wird angelegt …" : "Erinnerung wird angelegt …");
    } else if (status == SCE_COMMON_DIALOG_STATUS_NONE) {
        text_ime_open = 0;
        vd_phase("keyboard-close");
    }
}

static void palette_ime_poll(void) {
    if (!palette_ime_open) return;
    SceCommonDialogStatus status = sceImeDialogGetStatus();
    if (status == SCE_COMMON_DIALOG_STATUS_FINISHED) {
        SceImeDialogResult result;
        memset(&result, 0, sizeof(result));
        int rc = sceImeDialogGetResult(&result);
        sceImeDialogTerm();
        palette_ime_open = 0;
        vd_phase("keyboard-close");
        if (rc < 0 || result.button == SCE_IME_DIALOG_BUTTON_CLOSE) return;
        palette_utf16_to_utf8(palette_ime_buffer, palette_query, sizeof(palette_query));
        palette_apply_query();
        palette_selected = palette_result_count ? 1 : 0;
        palette_first = 0;
        vd_log("ime query=%.32s results=%d", palette_query, palette_result_count);
    } else if (status == SCE_COMMON_DIALOG_STATUS_NONE) {
        palette_ime_open = 0;
    }
}

static void palette_activate_selected(void) {
    if (!palette_open) return;
    if (palette_selected <= 0) {
        if (!palette_ime_begin()) palette_keys_open = 1;
        return;
    }
    palette_run(palette_selected - 1);
}

static int palette_touch(float tx, float ty) {
    if (!palette_open) return 0;
    if (palette_keys_open) return palette_keys_touch(tx, ty);
    if (tx < PALETTE_X || tx > PALETTE_X + PALETTE_W ||
        ty < PALETTE_Y || ty > PALETTE_Y + PALETTE_H) {
        palette_close();
        return 1;
    }
    if (ty >= PALETTE_Y + 52.0f && ty <= PALETTE_Y + 96.0f) {
        if (!palette_ime_begin()) palette_keys_open = 1;
        return 1;
    }
    int row = (int)((ty - (PALETTE_Y + 108.0f)) / PALETTE_ROW_H);
    if (row >= 0 && row < PALETTE_ROWS && palette_first + row < palette_result_count) {
        palette_selected = palette_first + row + 1;
        palette_activate_selected();
    }
    return 1;
}

static void palette_keys_apply(void) {
    palette_keys_open = 0;
    palette_apply_query();
    palette_selected = palette_result_count ? 1 : 0;
    palette_first = 0;
}

static void palette_keys_input(int index) {
    if (!palette_open) return;
    if (index < 26) {
        size_t length = strlen(palette_query);
        if (length + 1 < sizeof(palette_query)) {
            palette_query[length] = (char)('a' + index);
            palette_query[length + 1] = '\0';
        }
        palette_apply_query();
    } else if (index == 26) {
        size_t length = strlen(palette_query);
        if (length + 1 < sizeof(palette_query)) {
            palette_query[length] = ' ';
            palette_query[length + 1] = '\0';
        }
        palette_apply_query();
    } else if (index == 27) {
        size_t length = strlen(palette_query);
        if (length > 0) palette_query[length - 1] = '\0';
        palette_apply_query();
    } else if (index == 28) {
        palette_keys_apply();
    } else {
        palette_keys_open = 0;
    }
}

static void palette_keys_move(int dx, int dy) {
    int column = palette_key_focus % 6;
    int row = palette_key_focus / 6;
    column += dx;
    row += dy;
    if (column < 0) column = 5;
    if (column > 5) column = 0;
    if (row < 0) row = 4;
    if (row > 4) row = 0;
    palette_key_focus = row * 6 + column;
}

static int palette_keys_touch(float tx, float ty) {
    float x = 170.0f;
    float y = 118.0f;
    float key_w = 92.0f;
    float key_h = 42.0f;
    float gap_x = 10.0f;
    float gap_y = 10.0f;
    for (int i = 0; i < 30; i++) {
        int column = i % 6;
        int row = i / 6;
        float kx = x + (float)column * (key_w + gap_x);
        float ky = y + (float)row * (key_h + gap_y);
        if (tx >= kx && tx <= kx + key_w && ty >= ky && ty <= ky + key_h) {
            palette_key_focus = i;
            palette_keys_input(i);
            return 1;
        }
    }
    return 1;
}

static void draw_palette_keys(void) {
    if (!palette_open || !palette_keys_open) return;
    ui_rect(0.0f, 0.0f, SCREEN_W, SCREEN_H, vd_rgba(view_config.bg, 210));
    float panel_x = 150.0f;
    float panel_y = 54.0f;
    float panel_w = 660.0f;
    float panel_h = 420.0f;
    ui_round_rect(panel_x, panel_y, panel_w, panel_h, 18.0f, vd_rgba(view_config.panel, 252));
    ui_round_outline(panel_x, panel_y, panel_w, panel_h, 18.0f, 1.0f, vd_rgba(view_config.accent, 80));
    ui_text(panel_x + 24.0f, panel_y + 34.0f, 18.0f, vd_rgba(view_config.accent, 255), "SUCHE");
    char query[80];
    vd_copy(query, sizeof(query), palette_query[0] ? palette_query : "—");
    ui_text_fit(query, sizeof(query), query, 17.0f, panel_w - 48.0f);
    ui_text(panel_x + 24.0f, panel_y + 62.0f, 17.0f, vd_rgba(view_config.text, 245), query);
    const char *letters = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";
    for (int i = 0; i < 30; i++) {
        int column = i % 6;
        int row = i / 6;
        float kx = 170.0f + (float)column * 102.0f;
        float ky = 118.0f + (float)row * 52.0f;
        char label[8];
        if (i < 26) {
            snprintf(label, sizeof(label), "%c", letters[i]);
        } else if (i == 26) {
            vd_copy(label, sizeof(label), "LEER");
        } else if (i == 27) {
            vd_copy(label, sizeof(label), "DEL");
        } else if (i == 28) {
            vd_copy(label, sizeof(label), "OK");
        } else {
            vd_copy(label, sizeof(label), "ABBR");
        }
        unsigned int fill = i == palette_key_focus ? vd_rgba(view_config.accent, 42)
                                                   : vd_rgba(view_config.bg, 235);
        ui_round_rect(kx, ky, 92.0f, 42.0f, 8.0f, fill);
        ui_round_outline(kx, ky, 92.0f, 42.0f, 8.0f, i == palette_key_focus ? 1.6f : 1.0f,
                         i == palette_key_focus ? vd_rgba(view_config.accent, 200)
                                                : vd_rgba(view_config.muted, 55));
        ui_text_center(kx + 46.0f, ky + 27.0f, i < 26 ? 17.0f : 11.0f,
                       vd_rgba(view_config.text, 240), label);
    }
    ui_text_center(panel_x + panel_w * 0.5f, panel_y + panel_h - 16.0f, 9.0f,
                   vd_rgba(view_config.muted, 160),
                   "Steuerkreuz + X   ·   X = tippen   ·   O = schließen");
}

static void draw_palette(void) {
    if (!palette_open) return;
    ui_rect(0.0f, 0.0f, SCREEN_W, SCREEN_H, vd_rgba(view_config.bg, 218));
    ui_round_rect(PALETTE_X, PALETTE_Y, PALETTE_W, PALETTE_H, 18.0f,
                  vd_rgba(view_config.panel, 252));
    ui_round_outline(PALETTE_X, PALETTE_Y, PALETTE_W, PALETTE_H, 18.0f, 1.0f,
                     vd_rgba(view_config.accent, 70));
    ui_text(PALETTE_X + 24.0f, PALETTE_Y + 34.0f, 20.0f,
            vd_rgba(view_config.accent, 255), "BEFEHLE");
    char count[48];
    snprintf(count, sizeof(count), "%d Treffer", palette_result_count);
    ui_text(PALETTE_X + PALETTE_W - 24.0f - ui_text_width(11.0f, count),
            PALETTE_Y + 32.0f, 11.0f, vd_rgba(view_config.muted, 200), count);

    float box_x = PALETTE_X + 20.0f;
    float box_y = PALETTE_Y + 52.0f;
    float box_w = PALETTE_W - 40.0f;
    ui_round_rect(box_x, box_y, box_w, 44.0f, 10.0f, vd_rgba(view_config.bg, 235));
    ui_round_outline(box_x, box_y, box_w, 44.0f, 10.0f, palette_selected == 0 ? 2.0f : 1.0f,
                     palette_selected == 0 ? vd_rgba(view_config.accent, 220)
                                           : vd_rgba(view_config.muted, 70));
    char search_text[80];
    if (palette_query[0]) {
        vd_copy(search_text, sizeof(search_text), palette_query);
    } else {
        vd_copy(search_text, sizeof(search_text), "Tippen oder X für Suche …");
    }
    char search_fit[80];
    ui_text_fit(search_fit, sizeof(search_fit), search_text, 15.0f, box_w - 120.0f);
    ui_text(box_x + 16.0f, box_y + 29.0f, 15.0f,
            vd_rgba(view_config.text, palette_query[0] ? 250 : 150), search_fit);
    ui_text(box_x + box_w - 16.0f - ui_text_width(10.0f, "SUCHE"),
            box_y + 27.0f, 10.0f, vd_rgba(view_config.muted, 170), "SUCHE");

    float list_y = PALETTE_Y + 108.0f;
    if (palette_result_count == 0) {
        ui_text_center(PALETTE_X + PALETTE_W * 0.5f, list_y + 40.0f, 14.0f,
                       vd_rgba(view_config.muted, 190), "Kein Befehl gefunden.");
    }
    for (int i = 0; i < PALETTE_ROWS; i++) {
        int index = palette_first + i;
        if (index >= palette_result_count) break;
        const VdPaletteItem *item = &palette_items[palette_order[index]];
        int selected = palette_selected == index + 1;
        float row_y = list_y + (float)i * PALETTE_ROW_H;
        ui_round_rect(PALETTE_X + 18.0f, row_y, PALETTE_W - 36.0f, PALETTE_ROW_H - 4.0f, 8.0f,
                      vd_rgba(selected ? view_config.accent : view_config.bg, selected ? 38 : 210));
        if (selected) {
            ui_round_outline(PALETTE_X + 18.0f, row_y, PALETTE_W - 36.0f, PALETTE_ROW_H - 4.0f,
                             8.0f, 1.2f, vd_rgba(view_config.accent, 180));
        }
        char hint[48];
        char hint_fit[48];
        vd_copy(hint, sizeof(hint), item->hint);
        float hint_w = 210.0f;
        ui_text_fit(hint_fit, sizeof(hint_fit), hint, 10.0f, hint_w);
        float hint_x = PALETTE_X + PALETTE_W - 30.0f - ui_text_width(10.0f, hint_fit);
        ui_text(hint_x, row_y + 20.0f, 10.0f, vd_rgba(view_config.muted, 190), hint_fit);
        char label[64];
        char label_fit[64];
        vd_copy(label, sizeof(label), item->label);
        ui_text_fit(label_fit, sizeof(label_fit), label, 14.0f, PALETTE_W - 70.0f - hint_w);
        ui_text(PALETTE_X + 34.0f, row_y + 22.0f, 14.0f,
                vd_rgba(view_config.text, selected ? 255 : 235), label_fit);
    }
    static const char *FILTER_NAMES[] = {"Alle", "Seiten", "Tasten", "Ansichten", "Aktionen"};
    char footer[160];
    snprintf(footer, sizeof(footer), "X Ausführen  ·  □ Suche  ·  R1 Filter: %s  ·  O Schließen",
             FILTER_NAMES[palette_filter % 5]);
    char footer_fit[160];
    ui_text_fit(footer_fit, sizeof(footer_fit), footer, 10.0f, PALETTE_W - 48.0f);
    ui_text(PALETTE_X + 24.0f, PALETTE_Y + PALETTE_H - 18.0f, 10.0f,
            vd_rgba(view_config.muted, 160), footer_fit);
}

static void open_settings(void) {    screen_settings = 1;
    draft = view_settings;
    edit_index = 0;
    keypad_open = 0;
    keypad_buffer[0] = '\0';
    settings_selected_server = -1;
    if (!draft.ip[0] && !view_discovering) {
        lock_shared();
        shared.discovering = 1;
        bump_version();
        unlock_shared();
        req_discover = 1;
    }
}

static int valid_ipv4(const char *ip) {
    if (!ip || !ip[0]) return 0;
    int part = 0;
    int digits = 0;
    int value = 0;
    for (const char *cursor = ip; ; cursor++) {
        char c = *cursor;
        if (c >= '0' && c <= '9') {
            value = value * 10 + (c - '0');
            digits++;
            if (digits > 3 || value > 255) return 0;
        } else if (c == '.' || c == '\0') {
            if (digits == 0) return 0;
            part++;
            if (c == '\0') break;
            if (part >= 4) return 0;
            digits = 0;
            value = 0;
        } else {
            return 0;
        }
    }
    return part == 4;
}

static void close_settings(int save) {
    if (save) {
        if (!valid_ipv4(draft.ip)) {
            ui_toast("Bitte eine gültige IPv4-Adresse eingeben.");
            return;
        }
        if (draft.port < 1024 || draft.port > 65535) {
            ui_toast("Der Port muss zwischen 1024 und 65535 liegen.");
            return;
        }
        size_t pin_len = strlen(draft.pin);
        if (pin_len < 4 || pin_len > 8) {
            ui_toast("Die PIN hat 4 bis 8 Ziffern.");
            return;
        }
        for (size_t i = 0; i < pin_len; i++) {
            if (draft.pin[i] < '0' || draft.pin[i] > '9') {
                ui_toast("Die PIN darf nur Ziffern enthalten.");
                return;
            }
        }
        vd_settings_save(&draft);
        ui_set_text_scale((float)runtime_font_percent / 100.0f);
        ui_set_language(draft.language);
        lock_shared();
        shared.settings = draft;
        shared.connecting = 1;
        shared.last_error[0] = '\0';
        bump_version();
        unlock_shared();
        view_settings = draft;
        view_error[0] = '\0';
        req_config = 1;
        req_status = 1;
        ui_toast("Verbinde mit dem PC …");
    }
    screen_settings = 0;
    keypad_open = 0;
}

static void open_keypad(int field) {    keypad_field = field;
    edit_index = field;
    keypad_open = 1;
    keypad_focus = 0;
    keypad_buffer[0] = '\0';
    if (field == 0) {
        vd_copy(keypad_buffer, sizeof(keypad_buffer), draft.ip);
    } else if (field == 1) {
        snprintf(keypad_buffer, sizeof(keypad_buffer), "%d", draft.port);
    } else {
        vd_copy(keypad_buffer, sizeof(keypad_buffer), draft.pin);
    }
}

static void keypad_apply(void) {
    if (keypad_field == 0) {
        vd_copy(draft.ip, sizeof(draft.ip), keypad_buffer);
    } else if (keypad_field == 1) {
        int port = vd_parse_int(keypad_buffer, draft.port);
        if (port < 1024 || port > 65535) {
            ui_toast("Port: 1024 bis 65535.");
            return;
        }
        draft.port = port;
    } else {
        if (strlen(keypad_buffer) < 6) {
            ui_toast("PIN: mindestens 6 Ziffern.");
            return;
        }
        vd_copy(draft.pin, sizeof(draft.pin), keypad_buffer);
    }
    keypad_open = 0;
}

static void keypad_key(int index) {
    if (index == 11) {
        size_t length = strlen(keypad_buffer);
        if (length > 0) keypad_buffer[length - 1] = '\0';
        return;
    }
    const char *keys[12] = {"1", "2", "3", "4", "5", "6", "7", "8", "9", ".", "0", "DEL"};
    if (index == 9 && keypad_field != 0) return;
    size_t limit = keypad_field == 0 ? 15 : (keypad_field == 1 ? 5 : 8);
    size_t length = strlen(keypad_buffer);
    if (length >= limit) return;
    if (index == 9 && strchr(keypad_buffer, '.')) return;
    keypad_buffer[length] = keys[index][0];
    keypad_buffer[length + 1] = '\0';
}

static void handle_touch(float tx, float ty) {
    if (palette_ime_open) return;
    if (gallery_open) {
        gallery_touch(tx, ty);
        return;
    }
    if (palette_open) {
        palette_touch(tx, ty);
        return;
    }
    if (move_page >= 0) {
        int page = 0;
        int button = 0;
        if (grid_touch_button(tx, ty, &page, &button) && page == move_page && button != move_from) {
            deck_move_page = move_page;
            deck_move_from = move_from;
            deck_move_to = button;
            req_deck_move = 1;
            ui_toast("Tausch wird gesendet …");
        } else {
            ui_toast("Verschieben abgebrochen.");
        }
        move_page = -1;
        move_from = -1;
        return;
    }
    if (pages_open) {
        handle_pages_touch(tx, ty);
        return;
    }
    if (devices_open) {
        handle_devices_touch(tx, ty);
        return;
    }
    if (plugins_open) {
        if (tx < 170.0f || tx > 790.0f || ty < 90.0f || ty > 450.0f) plugins_open = 0;
        return;
    }
    if (display_open) {
        handle_display_touch(tx, ty);
        return;
    }
    if (edit_more_open) {
        handle_edit_more_touch(tx, ty);
        return;
    }
    if (quick_edit_open) {
        handle_quick_edit_touch(tx, ty);
        return;
    }
    if (context_page >= 0) {
        float x = 320.0f;
        float y = 142.0f;
        float w = 400.0f;
        int count = context_item_count();
        if (tx >= x + 18.0f && tx <= x + w - 18.0f) {
            for (int i = 0; i < count; i++) {
                float row_y = y + 78.0f + (float)i * 48.0f;
                if (ty >= row_y && ty <= row_y + 42.0f) {
                    context_index = i;
                    context_activate();
                    return;
                }
            }
        }
        close_context();
        return;
    }
    if (notices_open) {
        float x = 100.0f;
        float y = 70.0f;
        float w = 760.0f;
        int groups[6];
        int shown = notice_groups(groups, 6);
        for (int g = 0; g < shown; g++) {
            int i = groups[g];
            float row_y = y + 62.0f + (float)g * 52.0f;
            if (ty >= row_y && ty <= row_y + 44.0f && tx >= x + 18.0f && tx <= x + w - 18.0f) {
                const VdNotice *notice = &view_status.notices[i];
                if (tx >= x + w - 120.0f) {
                    notice_toggle_mute(notice);
                } else if (notice->action[0]) {
                    notice_activate(notice);
                } else {
                    notices_open = 0;
                }
                return;
            }
        }
        notices_open = 0;
        return;
    }
    if (diagnostic_open) {
        float x = 150.0f;
        float y = 70.0f;
        float button_y = y + 404.0f - 62.0f;
        if (ty >= button_y && ty <= button_y + 42.0f) {
            if (tx >= x + 38.0f && tx <= x + 178.0f) {
                vd_deck_cache_clear();
                ui_toast("Deck-Cache gelöscht.");
                return;
            }
            if (tx >= x + 186.0f && tx <= x + 326.0f) {
                req_config = 1;
                req_status = 1;
                ui_toast("Daten werden neu geladen.");
                return;
            }
            if (tx >= x + 334.0f && tx <= x + 474.0f) {
                req_log = 1;
                ui_toast("Logs werden an den PC gesendet.");
                return;
            }
            if (tx >= x + 482.0f && tx <= x + 622.0f) {
                diagnostic_open = 0;
                return;
            }
        }
        if (tx < x || tx > x + 660.0f || ty < y || ty > y + 404.0f) {
            diagnostic_open = 0;
        }
        return;
    }
    if (keypad_open) {
        if (tx >= KEYPAD_X && tx <= KEYPAD_X + KEYPAD_W && ty >= KEYPAD_Y && ty <= KEYPAD_Y + KEYPAD_H) {
            float local_x = tx - (KEYPAD_X + 20.0f);
            float local_y = ty - (KEYPAD_Y + 112.0f);
            if (local_x >= 0.0f && local_y >= 0.0f) {
                int col = (int)(local_x / (KEY_W + KEY_GAP));
                int row = (int)(local_y / (KEY_H + KEY_GAP));
                float in_col = local_x - (float)col * (KEY_W + KEY_GAP);
                float in_row = local_y - (float)row * (KEY_H + KEY_GAP);
                if (col >= 0 && col < 3 && row >= 0 && row < 4 && in_col <= KEY_W && in_row <= KEY_H) {
                    keypad_focus = row * 3 + col;
                    keypad_key(keypad_focus);
                    return;
                }
            }
            if (ty >= KEYPAD_Y + 362.0f && ty <= KEYPAD_Y + 408.0f) {
                if (tx >= KEYPAD_X + 20.0f && tx <= KEYPAD_X + 170.0f) {
                    keypad_focus = 12;
                    keypad_open = 0;
                    return;
                }
                if (tx >= KEYPAD_X + 190.0f && tx <= KEYPAD_X + 340.0f) {
                    keypad_focus = 13;
                    keypad_apply();
                    return;
                }
            }
        } else {
            keypad_open = 0;
        }
        return;
    }

    if (screen_settings) {
        float chip_y = SETTINGS_Y + 18.0f;
        float profile_x = SETTINGS_X + SETTINGS_W - 360.0f;
        float font_x = profile_x + 158.0f;
        float lang_x = font_x + 118.0f;
        if (ty >= chip_y && ty <= chip_y + 34.0f) {
            if (tx >= profile_x && tx <= profile_x + 150.0f) {
                int delta = tx < profile_x + 50.0f ? -1 : (tx > profile_x + 100.0f ? 1 : 0);
                if (delta && vd_settings_switch_profile(&draft, delta)) {
                    ui_set_language(draft.language);
                    char toast[64];
                    snprintf(toast, sizeof(toast), "Profil %d geladen.", draft.profile);
                    ui_toast(toast);
                }
                return;
            }
            if (tx >= font_x && tx <= font_x + 110.0f) {
                int next = runtime_font_percent >= 130 ? 100 : (runtime_font_percent >= 115 ? 130 : 115);
                text_scale_override = 1;
                set_runtime_text_scale(next, "settings-chip");
                char toast[80];
                snprintf(toast, sizeof(toast), "Schrift %s (%d %%). Nur zur Laufzeit.",
                         font_percent_name(runtime_font_percent), runtime_font_percent);
                ui_toast(toast);
                return;
            }
            if (tx >= lang_x && tx <= lang_x + 84.0f) {
                draft.language = draft.language ? 0 : 1;
                ui_set_language(draft.language);
                ui_toast(draft.language ? "Sprache: English" : "Sprache: Deutsch");
                return;
            }
        }
        float button_y = SETTINGS_Y + 292.0f;
        if (tx >= FIELD_X && tx <= FIELD_X + FIELD_W) {
            for (int i = 0; i < 3; i++) {
                float fy = SETTINGS_Y + FIELD_Y0 - SETTINGS_Y + (float)i * FIELD_GAP;
                if (ty >= fy && ty <= fy + FIELD_H) {
                    open_keypad(i);
                    return;
                }
            }
        }
        if (ty >= button_y && ty <= button_y + 44.0f) {
            if (tx >= FIELD_X && tx <= FIELD_X + 220.0f) {
                if (!view_discovering) {
                    lock_shared();
                    shared.discovering = 1;
                    bump_version();
                    unlock_shared();
                    req_discover = 1;
                }
                return;
            }
            if (tx >= FIELD_X + 232.0f && tx <= FIELD_X + 532.0f) {
                close_settings(1);
                return;
            }
            if (tx >= FIELD_X + 544.0f && tx <= FIELD_X + 720.0f) {
                close_settings(0);
                return;
            }
        }
        float list_y = SETTINGS_Y + 356.0f;
        if (ty >= list_y - 4.0f && ty <= list_y + 14.0f && tx >= FIELD_X + 500.0f && tx <= FIELD_X + 640.0f) {
            display_open = 1;
            display_index = 0;
            return;
        }
        if (ty >= list_y - 4.0f && ty <= list_y + 14.0f && tx >= FIELD_X + 660.0f && tx <= FIELD_X + FIELD_W) {
            qr_scan_requested = 1;
            return;
        }
        if (view_discovery_count > 0 && ty >= list_y + 6.0f && ty <= list_y + 6.0f + 3.0f * 27.0f) {
            int row = (int)((ty - (list_y + 6.0f)) / 27.0f);
            if (row >= 0 && row < view_discovery_count && row < 3) {
                settings_selected_server = row;
                vd_copy(draft.ip, sizeof(draft.ip), view_discovery[row].ip);
                draft.port = view_discovery[row].port;
                ui_toast("Server übernommen. Jetzt PIN eintragen.");
            }
        }
        return;
    }

    if (detail_view >= 0) {
        if (tx >= 716.0f && tx <= 780.0f && ty >= 94.0f && ty <= 124.0f) {
            detail_back();
            return;
        }
        if (detail_can_apply && tx >= 174.0f && tx <= 370.0f && ty >= 418.0f && ty <= 454.0f) {
            if (view_status.read_only) {
                ui_toast("Das Destiny 2 Tool ist im Lesemodus.");
                return;
            }
            apply_detail_loadout();
            return;
        }
        if (detail_view < view_status.view_count) {
            float row_y = 64.0f + 104.0f;
            if (ty >= row_y - 15.0f && ty <= row_y + 9.0f * 27.0f && tx >= 174.0f && tx <= 786.0f) {
                int index = detail_scroll + (int)((ty - (row_y - 15.0f)) / 27.0f);
                if (index >= 0 && index < view_status.views[detail_view].row_count) {
                    detail_row = index;
                    if (view_status.views[detail_view].rows[index].action[0]) detail_activate_row();
                }
                return;
            }
        }
        if (detail_view < view_status.view_count && view_status.views[detail_view].row_count > 9) {
            float button_x = 150.0f + 660.0f - 78.0f;
            float button_y = 64.0f + 420.0f - 34.0f;
            if (ty >= button_y && ty <= button_y + 28.0f) {
                if (tx >= button_x && tx <= button_x + 28.0f) {
                    if (detail_scroll > 0) detail_scroll--;
                    return;
                }
                if (tx >= button_x + 32.0f && tx <= button_x + 60.0f) {
                    int max_scroll = view_status.views[detail_view].row_count - 9;
                    if (detail_scroll < max_scroll) detail_scroll++;
                    return;
                }
            }
        }
        if (tx < 150.0f || tx > 810.0f || ty < 64.0f || ty > 484.0f) detail_back();
        return;
    }

    if (confirm_page >= 0) {
        float x = 210.0f;
        float y = 176.0f;
        if (ty >= y + 132.0f && ty <= y + 178.0f) {
            if (tx >= x + 60.0f && tx <= x + 240.0f) {
                confirm_page = -1;
                confirm_button = -1;
                return;
            }
            if (tx >= x + 280.0f && tx <= x + 480.0f) {
                int page = confirm_page;
                int button = confirm_button;
                confirm_page = -1;
                confirm_button = -1;
                if (page >= 0 && button >= 0) queue_action(&view_config.pages[page].buttons[button]);
                return;
            }
        }
        return;
    }

    if (!view_config_ready) {
        float x = 160.0f;
        float y = 120.0f;
        if (view_settings.server_mac[0] && ty >= y + 230.0f && ty <= y + 270.0f &&
            tx >= x + 200.0f && tx <= x + 440.0f) {
            if (vd_net_wake(view_settings.server_mac)) {
                ui_toast("Wake-on-LAN gesendet. PC startet …");
            } else {
                ui_toast("Wake-on-LAN fehlgeschlagen. MAC prüfen.");
            }
            return;
        }
        if (ty >= y + 170.0f && ty <= y + 218.0f) {
            if (tx >= x + 60.0f && tx <= x + 300.0f) {
                if (view_settings.ip[0]) {
                    lock_shared();
                    shared.connecting = 1;
                    bump_version();
                    unlock_shared();
                    req_config = 1;
                } else {
                    lock_shared();
                    shared.discovering = 1;
                    bump_version();
                    unlock_shared();
                    req_discover = 1;
                    open_settings();
                }
                return;
            }
            if (tx >= x + 340.0f && tx <= x + 580.0f) {
                open_settings();
                return;
            }
        }
        return;
    }

    if (tx >= 540.0f && tx <= 580.0f && ty >= 8.0f && ty <= 46.0f) {
        notices_open = 1;
        for (int i = 0; i < view_status.notice_count; i++) {
            if (view_status.notices[i].at > notices_seen_at) notices_seen_at = view_status.notices[i].at;
        }
        return;
    }
    if (tx >= 580.0f && tx <= 630.0f && ty >= 8.0f && ty <= 46.0f) {
        open_settings();
        return;
    }

    if (view_config.page_count > 1 && ty >= 486.0f && ty <= 540.0f) {
        if (tx >= 670.0f && tx <= 730.0f) {
            selected_page = (selected_page + view_config.page_count - 1) % view_config.page_count;
            selected_button = 0;
            return;
        }
        if (tx >= 740.0f && tx <= 870.0f) {
            pages_open = 1;
            pages_index = selected_page;
            return;
        }
        if (tx >= 875.0f && tx <= 940.0f) {
            selected_page = (selected_page + 1) % view_config.page_count;
            selected_button = 0;
            return;
        }
    }

    for (int i = 0; i < VD_BUTTONS_PER_PAGE; i++) {
        float x, y, w, h;
        tile_rect(i, &x, &y, &w, &h);
        if (tx >= x && tx <= x + w && ty >= y && ty <= y + h) {
            selected_button = i;
            pressed_page = selected_page;
            pressed_button = i;
            pressed_until = vd_time_ms() + 180;
            activate_button(selected_page, i);
            return;
        }
    }

    if (ty >= 490.0f && ty <= 524.0f) {
        if (tx >= 680.0f && tx <= 722.0f) {
            if (view_config.page_count > 0) {
                selected_page = (selected_page + view_config.page_count - 1) % view_config.page_count;
                selected_button = 0;
            }
            return;
        }
        if (tx >= 884.0f && tx <= 926.0f) {
            if (view_config.page_count > 0) {
                selected_page = (selected_page + 1) % view_config.page_count;
                selected_button = 0;
            }
            return;
        }
    }

    if (ty >= 460.0f && tx >= 650.0f) {
        req_config = 1;
        req_status = 1;
        ui_toast("Daten werden aktualisiert …");
    }
}

static void handle_pad(unsigned int pressed, unsigned int held) {
    if (toast_history_open) {
        if (pressed & (SCE_CTRL_CIRCLE | SCE_CTRL_TRIANGLE | SCE_CTRL_START)) toast_history_open = 0;
        return;
    }
    if (gallery_open) {
        if (pressed & SCE_CTRL_CIRCLE) {
            gallery_open = 0;
            gallery_close_probe = 1;
            vd_phase_now("gallery-close-begin");
        } else if (pressed & SCE_CTRL_TRIANGLE) {
            if (gallery_clear_at > 0 && vd_time_ms() < gallery_clear_at + 3000ULL) {
                gallery_clear_at = 0;
                gallery_clear_all();
            } else {
                gallery_clear_at = vd_time_ms();
                ui_toast("Nochmal △ drücken, um alle Aufnahmen zu löschen.");
            }
        } else if (pressed & SCE_CTRL_UP) {
            if (gallery_index > 0) gallery_index--;
        } else if (pressed & SCE_CTRL_DOWN) {
            if (gallery_index + 1 < gallery_count) gallery_index++;
        } else if (pressed & SCE_CTRL_CROSS) {
            gallery_send();
        } else if (pressed & SCE_CTRL_SQUARE) {
            if (gallery_marked_count > 0) gallery_delete_marked();
            else gallery_delete();
        } else if (pressed & SCE_CTRL_SELECT) {
            gallery_toggle_mark();
        } else if (pressed & SCE_CTRL_START) {
            gallery_toggle_favorite();
        } else if (pressed & SCE_CTRL_LTRIGGER) {
            gallery_slideshow = gallery_slideshow ? 0 : 1;
            gallery_slide_at = vd_time_ms();
            if (gallery_slideshow && gallery_count == 0) {
                gallery_slideshow = 0;
                ui_toast("Keine Aufnahmen für die Diashow.");
            } else {
                ui_toast(gallery_slideshow ? "Diashow: 3 s pro Bild." : "Diashow gestoppt.");
            }
            vd_log("gallery slideshow=%d", gallery_slideshow);
        } else if (pressed & (SCE_CTRL_L1 | SCE_CTRL_R1)) {
            gallery_set_sort(gallery_sort_mode + ((pressed & SCE_CTRL_R1) ? 1 : -1));
        }
        return;
    }
    if (palette_open) {
        if (palette_keys_open) {
            if (pressed & (SCE_CTRL_CIRCLE | SCE_CTRL_TRIANGLE)) {
                palette_keys_open = 0;
            } else if (pressed & SCE_CTRL_UP) {                palette_keys_move(0, -1);
            } else if (pressed & SCE_CTRL_DOWN) {
                palette_keys_move(0, 1);
            } else if (pressed & SCE_CTRL_LEFT) {
                palette_keys_move(-1, 0);
            } else if (pressed & SCE_CTRL_RIGHT) {
                palette_keys_move(1, 0);
            } else if (pressed & SCE_CTRL_CROSS) {
                palette_keys_input(palette_key_focus);
            }
            return;
        }
        if (pressed & (SCE_CTRL_CIRCLE | SCE_CTRL_TRIANGLE)) {
            palette_close();
        } else if (pressed & SCE_CTRL_START) {
            palette_keys_open = 1;
            palette_key_focus = 0;
        } else if (pressed & SCE_CTRL_UP) {
            palette_move(-1);
        } else if (pressed & SCE_CTRL_DOWN) {
            palette_move(1);
        } else if (pressed & SCE_CTRL_SQUARE) {
            if (!palette_ime_begin()) palette_keys_open = 1;
        } else if (pressed & (SCE_CTRL_L1 | SCE_CTRL_R1)) {
            palette_filter = (palette_filter + (pressed & SCE_CTRL_R1 ? 1 : 4)) % 5;
            palette_apply_query();
            palette_selected = palette_result_count ? 1 : 0;
            palette_first = 0;
        } else if (pressed & SCE_CTRL_CROSS) {
            palette_activate_selected();
        }
        return;
    }
    if ((held & (SCE_CTRL_L1 | SCE_CTRL_R1)) == (SCE_CTRL_L1 | SCE_CTRL_R1)) {
        palette_open_with_query("");
        return;
    }
    if (diagnostic_open) {
        if (pressed & (SCE_CTRL_CIRCLE | SCE_CTRL_TRIANGLE | SCE_CTRL_CROSS)) diagnostic_open = 0;
        return;
    }
    if (move_page >= 0) {
        if (pressed & SCE_CTRL_CIRCLE) {
            move_page = -1;
            move_from = -1;
            ui_toast("Verschieben abgebrochen.");
        }
        return;
    }
    if (pages_open) {
        if (pressed & SCE_CTRL_CROSS) {
            selected_page = pages_index;
            selected_button = 0;
            pages_open = 0;
        } else if (pressed & SCE_CTRL_SQUARE) {
            deck_page_index = pages_index;
            deck_page_op = 0;
            req_deck_page = 1;
            pages_open = 0;
            ui_toast("Neue Seite wird angelegt …");
        } else if (pressed & SCE_CTRL_TRIANGLE) {
            if (view_config.page_count <= 1) {
                ui_toast("Die letzte Seite bleibt.");
            } else {
                deck_page_index = pages_index;
                deck_page_op = 1;
                req_deck_page = 1;
                pages_open = 0;
                ui_toast("Seite wird gelöscht …");
            }
        } else if (pressed & SCE_CTRL_SELECT) {
            deck_page_index = pages_index;
            deck_page_op = 2;
            req_deck_page = 1;
            pages_open = 0;
            ui_toast("Seite wird kopiert …");
        } else if (pressed & SCE_CTRL_START) {
            page_ime_begin();
        } else if (pressed & (SCE_CTRL_LTRIGGER | SCE_CTRL_L1)) {
            if (pages_index > 0) {
                deck_page_index = pages_index;
                deck_page_to = pages_index - 1;
                deck_page_op = 4;
                req_deck_page = 1;
                pages_open = 0;
                ui_toast("Seite wird nach vorn verschoben …");
            }
        } else if (pressed & (SCE_CTRL_RTRIGGER | SCE_CTRL_R1)) {
            if (pages_index + 1 < view_config.page_count) {
                deck_page_index = pages_index;
                deck_page_to = pages_index + 1;
                deck_page_op = 4;
                req_deck_page = 1;
                pages_open = 0;
                ui_toast("Seite wird nach hinten verschoben …");
            }
        } else if (pressed & SCE_CTRL_CIRCLE) {
            pages_open = 0;
        } else if (pressed & (SCE_CTRL_DOWN | SCE_CTRL_RIGHT)) {
            pages_index = (pages_index + 1) % (view_config.page_count > 0 ? view_config.page_count : 1);
        } else if (pressed & (SCE_CTRL_UP | SCE_CTRL_LEFT)) {
            pages_index = (pages_index + view_config.page_count - 1) % (view_config.page_count > 0 ? view_config.page_count : 1);
        }
        return;
    }
    if (devices_open) {
        if (pressed & (SCE_CTRL_CIRCLE | SCE_CTRL_TRIANGLE | SCE_CTRL_CROSS)) devices_open = 0;
        return;
    }
    if (plugins_open) {
        if (pressed & (SCE_CTRL_CIRCLE | SCE_CTRL_TRIANGLE | SCE_CTRL_CROSS)) plugins_open = 0;
        return;
    }
    if (display_open) {
        if (pressed & SCE_CTRL_CROSS) {
            display_action(display_index);
        } else if (pressed & (SCE_CTRL_CIRCLE | SCE_CTRL_TRIANGLE)) {
            display_close();
        } else if (pressed & (SCE_CTRL_DOWN | SCE_CTRL_RIGHT)) {
            display_index = (display_index + 1) % 11;
        } else if (pressed & (SCE_CTRL_UP | SCE_CTRL_LEFT)) {
            display_index = (display_index + 10) % 11;
        }
        return;
    }
    if (edit_more_open) {
        if (pressed & SCE_CTRL_CROSS) {
            edit_more_action(edit_more_index);
        } else if (pressed & (SCE_CTRL_CIRCLE | SCE_CTRL_TRIANGLE)) {
            edit_more_close();
        } else if (pressed & (SCE_CTRL_LEFT | SCE_CTRL_RIGHT)) {
            edit_more_index = (edit_more_index + 1) % 6;
        } else if (pressed & SCE_CTRL_UP) {
            edit_more_index = (edit_more_index + 4) % 6;
        } else if (pressed & SCE_CTRL_DOWN) {
            edit_more_index = (edit_more_index + 2) % 6;
        }
        return;
    }
    if (quick_edit_open) {
        if (pressed & SCE_CTRL_CROSS) {
            quick_edit_store();
            quick_edit_close();
        } else if (pressed & (SCE_CTRL_CIRCLE | SCE_CTRL_TRIANGLE)) {
            quick_edit_close();
        } else if (pressed & SCE_CTRL_LEFT) {
            quick_edit_move(-1);
        } else if (pressed & SCE_CTRL_RIGHT) {
            quick_edit_move(1);
        } else if (pressed & SCE_CTRL_SQUARE) {
            quick_edit_shift = !quick_edit_shift;
        }
        return;
    }
    if (context_page >= 0) {
        int count = context_item_count();
        if (pressed & SCE_CTRL_CROSS) {
            context_activate();
        } else if (pressed & SCE_CTRL_CIRCLE) {
            close_context();
        } else if (pressed & (SCE_CTRL_UP | SCE_CTRL_LEFT)) {
            context_index = context_index > 0 ? context_index - 1 : count - 1;
        } else if (pressed & (SCE_CTRL_DOWN | SCE_CTRL_RIGHT)) {
            context_index = (context_index + 1) % count;
        }
        return;
    }
    if (notices_open) {
        if (pressed & (SCE_CTRL_CIRCLE | SCE_CTRL_CROSS | SCE_CTRL_TRIANGLE)) notices_open = 0;
        return;
    }
    if ((held & (SCE_CTRL_START | SCE_CTRL_SELECT)) == (SCE_CTRL_START | SCE_CTRL_SELECT) &&
        (pressed & (SCE_CTRL_START | SCE_CTRL_SELECT))) {
        capture_pending = 1;
        ui_toast("Screenshot wird gespeichert …");
        return;
    }
    if (view_action_pending && (pressed & SCE_CTRL_CIRCLE) && !screen_settings) {
        req_cancel = 1;
        ui_toast("Aktion wird abgebrochen …");
        return;
    }
    if (keypad_open) {
        if (pressed & SCE_CTRL_CIRCLE) {
            keypad_open = 0;
            return;
        }
        if (pressed & (SCE_CTRL_LEFT | SCE_CTRL_RIGHT)) {
            if (keypad_focus < 12) {
                int row = keypad_focus / 3;
                int col = keypad_focus % 3;
                col = (col + ((pressed & SCE_CTRL_RIGHT) ? 1 : 2)) % 3;
                keypad_focus = row * 3 + col;
            } else {
                keypad_focus = 12 + (keypad_focus == 12 ? 1 : 0);
            }
        }
        if (pressed & SCE_CTRL_UP) {
            if (keypad_focus < 12) {
                if (keypad_focus >= 3) keypad_focus -= 3;
            } else {
                keypad_focus = 9 + (keypad_focus - 12);
            }
        }
        if (pressed & SCE_CTRL_DOWN) {
            if (keypad_focus < 12) {
                int next = keypad_focus + 3;
                if (next > 11) next = 12 + ((keypad_focus % 3) == 2 ? 1 : 0);
                keypad_focus = next;
            }
        }
        if (keypad_focus == 9 && keypad_field != 0) {
            keypad_focus = (pressed & SCE_CTRL_UP) ? 6 : 10;
        }
        if (pressed & SCE_CTRL_CROSS) {
            if (keypad_focus == 12) keypad_open = 0;
            else if (keypad_focus == 13) keypad_apply();
            else keypad_key(keypad_focus);
        }
        return;
    }

    if (detail_view >= 0) {
        if (pressed & SCE_CTRL_L1) {
            text_ime_begin(4, "Details durchsuchen");
            return;
        }
        if (pressed & SCE_CTRL_START) {
            const char *key = view_status.views[detail_view].key;
            if (vd_streq(key, "checklist")) text_ime_begin(2, "Neuer Checklisten-Punkt");
            else if (vd_streq(key, "reminders")) text_ime_begin(3, "Neue Erinnerung");
            else ui_toast("Hier gibt es nichts anzulegen.");
            return;
        }
        if (pressed & SCE_CTRL_SELECT) {
            req_config = 1;
            req_status = 1;
            ui_toast("Daten werden aktualisiert …");
            return;
        }
        if (pressed & SCE_CTRL_TRIANGLE) {
            detail_sort = detail_sort ? 0 : 1;
            detail_scroll = 0;
            detail_row = 0;
            if ((detail_filter || detail_sort) && detail_view < view_status.view_count) {
                int found = 0;
                for (int i = 0; i < view_status.views[detail_view].row_count; i++) {
                    if (detail_filter && !view_status.views[detail_view].rows[i].action[0]) continue;
                    detail_row = i;
                    found = 1;
                    break;
                }
                if (!found) detail_row = 0;
            }
            ui_toast(detail_sort ? "Sortierung: Wert." : "Sortierung aus.");
            vd_log("detail sort=%d", detail_sort);
            return;
        }
        if (pressed & SCE_CTRL_SQUARE) {
            detail_filter = detail_filter ? 0 : 1;
            detail_scroll = 0;
            if (detail_filter && detail_view < view_status.view_count) {
                detail_row = 0;
                int found = 0;
                for (int i = 0; i < view_status.views[detail_view].row_count; i++) {
                    if (view_status.views[detail_view].rows[i].action[0]) { detail_row = i; found = 1; break; }
                }
                if (!found) detail_row = 0;
            }
            ui_toast(detail_filter ? "Filter: nur Aktionen." : "Filter aus: alle Zeilen.");
            vd_log("detail filter=%d view=%d", detail_filter, detail_view);
            return;
        }
        if (pressed & SCE_CTRL_UP) {
            if (detail_filter || detail_search[0]) {
                detail_move_filtered(-1);
            } else {
                if (detail_row > 0) detail_row--;
                else if (detail_scroll > 0) detail_scroll--;
                if (detail_row < detail_scroll) detail_scroll = detail_row;
            }
            return;
        }
        if (pressed & SCE_CTRL_DOWN) {
            if (detail_filter || detail_search[0]) {
                detail_move_filtered(1);
            } else if (detail_view < view_status.view_count) {
                int count = view_status.views[detail_view].row_count;
                if (detail_row + 1 < count) detail_row++;
                else {
                    int max_scroll = count - 9;
                    if (max_scroll < 0) max_scroll = 0;
                    if (detail_scroll < max_scroll) detail_scroll++;
                }
                if (detail_row >= detail_scroll + 9) detail_scroll = detail_row - 8;
            }
            return;
        }
        if (pressed & SCE_CTRL_CROSS) {
            if (detail_view >= 0 && detail_view < view_status.view_count &&
                detail_row >= 0 && detail_row < view_status.views[detail_view].row_count &&
                view_status.views[detail_view].rows[detail_row].action[0]) {
                vd_log("detail cross row=%d action=%.16s target=%.24s", detail_row,
                       view_status.views[detail_view].rows[detail_row].action,
                       view_status.views[detail_view].rows[detail_row].target);
                detail_activate_row();
            } else if (detail_can_apply) {
                if (view_status.read_only) ui_toast("Das Destiny 2 Tool ist im Lesemodus.");
                else apply_detail_loadout();
            } else {
                ui_toast("Diese Zeile hat keine Aktion.");
            }
            return;
        }
        if (pressed & SCE_CTRL_CIRCLE) {
            detail_back();
        }
        return;
    }

    if (confirm_page >= 0) {
        if (pressed & SCE_CTRL_CIRCLE) {
            confirm_page = -1;
            confirm_button = -1;
        } else if (pressed & SCE_CTRL_CROSS) {
            int page = confirm_page;
            int button = confirm_button;
            confirm_page = -1;
            confirm_button = -1;
            if (page >= 0 && button >= 0) queue_action(&view_config.pages[page].buttons[button]);
        }
        return;
    }

    /* SELECT+TRIANGLE ist die Galerie-Kombination. Ohne die Ausnahme landet
     * sie hier und oeffnet den Meldungsverlauf; die Galerie waere per
     * Remote-Eingabe (Hardware-Test, Soak) nie erreichbar. */
    if (!screen_settings && detail_view < 0 && view_config_ready &&
        (pressed & SCE_CTRL_TRIANGLE) && !(pressed & SCE_CTRL_SELECT)) {
        toast_history_open = 1;
        return;
    }
    if (!screen_settings && detail_view < 0 && view_config_ready && (pressed & SCE_CTRL_SQUARE)) {
        const VdButton *button = &view_config.pages[selected_page].buttons[selected_button];
        if (!open_loadout_detail(button)) {
            context_page = selected_page;
            context_button = selected_button;
            context_index = 0;
        }
        return;
    }

    if (screen_settings) {
        if (pressed & (SCE_CTRL_CIRCLE | SCE_CTRL_START)) {
            if (pressed & SCE_CTRL_START) close_settings(1);
            else close_settings(0);
            return;
        }
        if (pressed & SCE_CTRL_UP) edit_index = (edit_index + 2) % 3;
        if (pressed & SCE_CTRL_DOWN) edit_index = (edit_index + 1) % 3;
        if (pressed & SCE_CTRL_CROSS) {
            if (edit_index == 2 && !draft.ip[0]) {
                if (!view_discovering) {
                    lock_shared();
                    shared.discovering = 1;
                    bump_version();
                    unlock_shared();
                    req_discover = 1;
                }
            } else {
                open_keypad(edit_index);
            }
        }
        if (pressed & SCE_CTRL_SELECT) {
            if (!view_discovering) {
                lock_shared();
                shared.discovering = 1;
                bump_version();
                unlock_shared();
                req_discover = 1;
            }
        }
        return;
    }

    if ((held & (SCE_CTRL_SELECT | SCE_CTRL_TRIANGLE)) == (SCE_CTRL_SELECT | SCE_CTRL_TRIANGLE) &&
        (pressed & (SCE_CTRL_SELECT | SCE_CTRL_TRIANGLE))) {
        if (!gallery_open) {
            gallery_load();
            gallery_open = 1;
            vd_phase("gallery-open");
            vd_log("gallery open count=%d", gallery_count);
        }
        return;
    }
    if (pressed & SCE_CTRL_START) {
        open_settings();
        return;
    }
    if (!view_config_ready) {
        if (pressed & SCE_CTRL_CROSS) open_settings();
        return;
    }

    if (pressed & SCE_CTRL_TRIANGLE) {
        diagnostic_open = 1;
        return;
    }

    int nav_cols = active_cols();
    int nav_slots = active_slots();
    if (pressed & SCE_CTRL_LEFT) {
        if (selected_button % nav_cols > 0) selected_button--;
    }
    if (pressed & SCE_CTRL_RIGHT) {
        if (selected_button % nav_cols < nav_cols - 1 && selected_button + 1 < nav_slots) selected_button++;
    }
    if (pressed & SCE_CTRL_UP) {
        if (selected_button >= nav_cols) selected_button -= nav_cols;
    }
    if (pressed & SCE_CTRL_DOWN) {
        if (selected_button + nav_cols < nav_slots) selected_button += nav_cols;
    }
    if (pressed & (SCE_CTRL_LTRIGGER | SCE_CTRL_L1)) {
        selected_page = (selected_page + view_config.page_count - 1) % view_config.page_count;
        selected_button = 0;
    }
    if (pressed & (SCE_CTRL_RTRIGGER | SCE_CTRL_R1)) {
        selected_page = (selected_page + 1) % view_config.page_count;
        selected_button = 0;
    }
    if (pressed & SCE_CTRL_CROSS) {
        pressed_page = selected_page;
        pressed_button = selected_button;
        pressed_until = vd_time_ms() + 180;
        activate_button(selected_page, selected_button);
    }
}

static int deck_idle(void) {
    return view_config_ready && !screen_settings && detail_view < 0 && !diagnostic_open &&
           !palette_open && !palette_keys_open && !gallery_open && !pages_open &&
           !devices_open && !plugins_open && !display_open && !keypad_open &&
           !palette_ime_open && !page_ime_open && !text_ime_open &&
           confirm_page < 0 && context_page < 0 && !notices_open && !edit_more_open &&
           !quick_edit_open;
}

static void handle_input(void) {
    SceCtrlData pad;
    memset(&pad, 0, sizeof(pad));
    if (sceCtrlPeekBufferPositive(0, &pad, 1) > 0) {
        unsigned int pressed = pad.buttons & ~prev_buttons;
        prev_buttons = pad.buttons;
        if (screen_dimmed) {
            SceTouchData wake;
            memset(&wake, 0, sizeof(wake));
            int waking = pressed != 0;
            if (!waking && sceTouchPeek(SCE_TOUCH_PORT_FRONT, &wake, 1) > 0 && wake.reportNum > 0) {
                waking = 1;
            }
            if (waking) {
                screen_dimmed = 0;
                last_input_at = vd_time_ms();
                return;
            }
        }
        if (pressed) last_input_at = vd_time_ms();
        last_raw_buttons = pad.buttons;
        last_pressed_buttons = pressed;
        if (palette_ime_open || page_ime_open || text_ime_open) return;
        if ((pressed & SCE_CTRL_SELECT) && deck_idle()) {
            select_hold_at = vd_time_ms();
            select_hold_used = 0;
        }
        if (select_hold_at && !select_hold_used && deck_idle() &&
            (pad.buttons & SCE_CTRL_SELECT) && !(pad.buttons & SCE_CTRL_START) &&
            vd_time_ms() - select_hold_at >= 800ULL) {
            select_hold_used = 1;
            gallery_load();
            gallery_open = 1;
            vd_phase("gallery-open");
            ui_toast("Screenshot-Galerie geöffnet.");
        }
        if (!(pad.buttons & SCE_CTRL_SELECT) && select_hold_at) {
            int tapped = !select_hold_used;
            select_hold_at = 0;
            select_hold_used = 0;
            if (tapped && deck_idle()) {
                req_config = 1;
                req_status = 1;
                ui_toast("Daten werden aktualisiert …");
            }
        }
        /* Screenshot geht ueberall: auch in Diagnose, Dialogen und Keypad. */
        if ((pad.buttons & (SCE_CTRL_START | SCE_CTRL_SELECT)) ==
                (SCE_CTRL_START | SCE_CTRL_SELECT) &&
            (pressed & (SCE_CTRL_START | SCE_CTRL_SELECT))) {
            capture_pending = 1;
            ui_toast("Screenshot wird gespeichert …");
            return;
        }
        if (pressed) {
            if (palette_open) {
                handle_pad(pressed, pad.buttons);
            } else if (gallery_open || pages_open) {
                handle_pad(pressed, pad.buttons);
            } else if (diagnostic_open) {
                if (pressed & (SCE_CTRL_CIRCLE | SCE_CTRL_TRIANGLE | SCE_CTRL_CROSS)) diagnostic_open = 0;
            } else if (pressed & SCE_CTRL_TRIANGLE) {
                diagnostic_open = 1;
            } else if ((pressed & SCE_CTRL_SQUARE) && !screen_settings && detail_view < 0 && view_config_ready) {
                const VdButton *button = &view_config.pages[selected_page].buttons[selected_button];
                if (!open_loadout_detail(button)) {
                    context_page = selected_page;
                    context_button = selected_button;
                    context_index = 0;
                }
            } else {
                handle_pad(pressed, pad.buttons);
            }
        }
    }

    SceTouchData touch;
    memset(&touch, 0, sizeof(touch));
    int count = sceTouchPeek(SCE_TOUCH_PORT_FRONT, &touch, 1);
    int touching = count > 0 && touch.reportNum > 0;
    float tx = touch_last_x;
    float ty = touch_last_y;
    if (touching) {
        tx = (float)touch.report[0].x * (SCREEN_W / 1920.0f);
        ty = (float)touch.report[0].y * (SCREEN_H / 1088.0f);
        touch_last_x = tx;
        touch_last_y = ty;
        last_input_at = vd_time_ms();
    }
    if (touching && !touch_down) {
        touch_waiting = 0;
        touch_consumed = 0;
        touch_start_page = -1;
        touch_start_button = -1;
        if (screen_settings || keypad_open || confirm_page >= 0 || diagnostic_open || !view_config_ready) {
            handle_touch(tx, ty);
        } else if (gallery_open) {
            touch_waiting = 1;
            touch_start_at = vd_time_ms();
            touch_start_x = tx;
            touch_start_y = ty;
        } else if (detail_view >= 0) {
            if (tx >= 150.0f && tx <= 810.0f && ty >= 64.0f && ty <= 484.0f) {
                touch_waiting = 1;
                touch_start_at = vd_time_ms();
                touch_start_x = tx;
                touch_start_y = ty;
            } else {
                handle_touch(tx, ty);
            }
        } else {
            int page = 0;
            int button = 0;
            if (grid_touch_button(tx, ty, &page, &button)) {
                touch_waiting = 1;
                touch_start_at = vd_time_ms();
                touch_start_x = tx;
                touch_start_y = ty;
                touch_start_page = page;
                touch_start_button = button;
                selected_button = button;
                pressed_page = page;
                pressed_button = button;
                pressed_until = vd_time_ms() + 600000;
            } else {
                handle_touch(tx, ty);
            }
        }
    }
    if (touching && touch_waiting && !touch_consumed && detail_view < 0 && touch_start_button >= 0) {
        const VdButton *button = &view_config.pages[touch_start_page].buttons[touch_start_button];
        uint64_t held_ms = vd_time_ms() - touch_start_at;
        if (button->confirm) {
            /* Langdruck: mit "Langdruck = Bestätigung" schon ab 600 ms direkt fragen. */
            int threshold = view_settings.hold_confirm ? 600 : 1200;
            if (held_ms > (uint64_t)threshold) {
                queue_action(button);
                touch_consumed = 1;
                pressed_until = vd_time_ms();
                vd_log("gesture hold-confirm page=%d button=%d ms=%d", touch_start_page,
                       touch_start_button, (int)held_ms);
            }
        } else if (held_ms > 600ULL && held_ms <= 1200ULL) {
            if (open_loadout_detail(button)) {
                touch_consumed = 1;
            } else {
                context_page = touch_start_page;
                context_button = touch_start_button;
                context_index = 0;
                touch_consumed = 1;
                pressed_until = vd_time_ms();
            }
        }
    }
    if (!touching && touch_down && touch_waiting) {
        float dx = touch_last_x - touch_start_x;
        float dy = touch_last_y - touch_start_y;
        if (touch_start_button >= 0) pressed_until = vd_time_ms();
        if (!touch_consumed) {
            if (gallery_open) {
                if (gallery_slideshow) {
                    gallery_slideshow = 0;
                    vd_log("gallery slideshow=0 reason=touch");
                }
                if (fabsf(dx) > 45.0f) {
                    if (dx < 0.0f && gallery_index + 1 < gallery_count) gallery_index++;
                    else if (dx > 0.0f && gallery_index > 0) gallery_index--;
                } else {
                    gallery_touch(touch_start_x, touch_start_y);
                }
            } else if (detail_view >= 0) {
                if (fabsf(dy) > 35.0f) {
                    int max_scroll = view_status.views[detail_view].row_count - 9;
                    if (max_scroll < 0) max_scroll = 0;
                    detail_scroll += dy < 0.0f ? 2 : -2;
                    if (detail_scroll > max_scroll) detail_scroll = max_scroll;
                    if (detail_scroll < 0) detail_scroll = 0;
                } else {
                    handle_touch(touch_start_x, touch_start_y);
                }
            } else if (view_settings.swipe_pages && fabsf(dx) > 70.0f && fabsf(dy) < 50.0f &&
                       view_config.page_count > 1) {
                selected_page = (selected_page + (dx < 0.0f ? 1 : view_config.page_count - 1)) % view_config.page_count;
                selected_button = 0;
                vd_log("gesture swipe page=%d", selected_page + 1);
            } else if (fabsf(dx) > 40.0f || fabsf(dy) > 40.0f) {
                /* Wischgeste ohne Aktion: versehentliche Tastendrücke vermeiden. */
            } else {
                handle_touch(touch_start_x, touch_start_y);
            }
        }
        touch_waiting = 0;
        touch_start_page = -1;
        touch_start_button = -1;
    }
    touch_down = touching;

    SceTouchData back;
    memset(&back, 0, sizeof(back));
    int back_count = sceTouchPeek(SCE_TOUCH_PORT_BACK, &back, 1);
    int back_touching = back_count > 0 && back.reportNum > 0;
    if (back_touching && !back_down) {
        back_down = 1;
        back_points = back.reportNum;
        back_start_x = (float)back.report[0].x * (SCREEN_W / 1920.0f);
        back_start_y = (float)back.report[0].y * (SCREEN_H / 1088.0f);
        back_last_x = back_start_x;
        back_last_y = back_start_y;
        last_input_at = vd_time_ms();
    } else if (back_touching) {
        back_last_x = (float)back.report[0].x * (SCREEN_W / 1920.0f);
        back_last_y = (float)back.report[0].y * (SCREEN_H / 1088.0f);
        last_input_at = vd_time_ms();
    } else if (!back_touching && back_down) {
        float dx = back_last_x - back_start_x;
        float dy = back_last_y - back_start_y;
        int rear_mode = view_settings.rear_mode;
        if (rear_mode == 3) {
            back_down = 0;
            back_points = 0;
            return;
        }
        if (detail_view >= 0 && fabsf(dy) > 30.0f && (rear_mode == 0 || rear_mode == 2)) {
            int max_scroll = view_status.views[detail_view].row_count - 9;
            if (max_scroll < 0) max_scroll = 0;
            detail_scroll += dy < 0.0f ? 2 : -2;
            if (detail_scroll > max_scroll) detail_scroll = max_scroll;
            if (detail_scroll < 0) detail_scroll = 0;
        } else if ((rear_mode == 1 ? back_points >= 1 : back_points >= 2) &&
                   rear_mode != 2 && fabsf(dx) > 80.0f && fabsf(dy) < 70.0f &&
                   !screen_settings && !keypad_open && confirm_page < 0 && !diagnostic_open &&
                   view_config.page_count > 1) {
            selected_page = (selected_page + (dx < 0.0f ? 1 : view_config.page_count - 1)) % view_config.page_count;
            selected_button = 0;
        }
        back_down = 0;
        back_points = 0;
    }
}

int main(void) {
    vd_log_init();
    vd_phase_now("boot");
    vd_log("Vita Deck %s", VD_APP_VERSION);
    vd_log("main start");
    last_input_at = vd_time_ms();
    memset(&shared, 0, sizeof(shared));
    memset(&view_config, 0, sizeof(view_config));
    memset(&view_status, 0, sizeof(view_status));
    shared.version = 0;
    seen_version = -1;

    /* Sinnvolle Startwerte, falls noch keine Konfiguration geladen wurde. */
    view_config.accent = vd_color_hex("#e11b22", (VdColor){225, 27, 34, 255});
    view_config.accent2 = vd_color_hex("#c9ced8", (VdColor){201, 206, 216, 255});
    view_config.bg = vd_color_hex("#08080a", (VdColor){8, 8, 10, 255});
    view_config.panel = vd_color_hex("#131316", (VdColor){19, 19, 22, 255});
    view_config.text = vd_color_hex("#f2f3f5", (VdColor){242, 243, 245, 255});
    view_config.muted = vd_color_hex("#9a9aa2", (VdColor){154, 154, 162, 255});
    view_config.refresh_seconds = 12;
    shared.config = view_config;

    sceCtrlSetSamplingMode(SCE_CTRL_MODE_ANALOG);
    sceTouchSetSamplingState(SCE_TOUCH_PORT_FRONT, SCE_TOUCH_SAMPLING_STATE_START);
    SceCtrlData bootpad;
    memset(&bootpad, 0, sizeof(bootpad));
    if (sceCtrlPeekBufferPositive(0, &bootpad, 1) > 0 && (bootpad.buttons & SCE_CTRL_L1)) {
        safe_mode = 1;
    }
    vd_log("input ready safe_mode=%d", safe_mode);
    vd_net_init();
    vd_net_ip(last_network_ip, sizeof(last_network_ip));
    vd_log("net connected=%d", vd_net_connected());
    vd_qr_init();
    vd_log("ime ready=%d (lazy)", palette_ime_ready);
    ui_init();
    splash_at = vd_time_ms();
    vd_log("ui ready");

    mutex = sceKernelCreateMutex("vd_mutex", 0, 0, NULL);
    int json_ok = json_doc_init(&json_doc, MAX_JSON_TOKENS);
    vd_log("mutex=%d json=%d", (int)mutex, json_ok);

    VdSettings loaded;
    vd_settings_load(&loaded);
    overrides_load();
    set_runtime_text_scale(loaded.font_scale > 0 ? loaded.font_scale : 100, "settings-default");
    ui_set_language(loaded.language);
    vd_log("settings ip=%d port=%d pinlen=%d", loaded.ip[0] ? 1 : 0, loaded.port, (int)strlen(loaded.pin));
    shared.settings = loaded;
    view_settings = loaded;
    draft = loaded;

    static char deck_cache[VD_DECK_CACHE_MAX];
    int cache_ok = 0;
    if (!safe_mode && vd_deck_cache_load(deck_cache, sizeof(deck_cache)) > 0) {
        static VdConfig cached_config;
        if (vd_parse_config(deck_cache, &json_doc, &cached_config)) {
            shared.config = cached_config;
            shared.config_ready = 1;
            cache_ok = 1;
            vd_log("deck cache ok pages=%d", cached_config.page_count);
        } else {
            vd_log("deck cache parse failed");
        }
    }

    shared.status_ready = 0;
    shared.online = 0;
    shared.connected = 0;
    shared.connecting = 1;
    static char status_cache[VD_STATUS_CACHE_MAX];
    if (!safe_mode && vd_status_cache_load(status_cache, sizeof(status_cache)) > 0) {
        static VdStatus cached_status;
        if (vd_parse_status(status_cache, &json_doc, &cached_status)) {
            /* Remote-Eingaben aus dem Cache sind immer veraltet und dürfen
             * beim Start keine Overlays öffnen. */
            cached_status.remote_id = 0;
            cached_status.remote_at = 0;
            cached_status.remote_buttons = 0;
            cached_status.remote_touch = 0;
            shared.status = cached_status;
            shared.status_ready = 1;
            shared.online = 0;
            vd_log("status cache ok views=%d", cached_status.view_count);
        } else {
            vd_log("status cache parse failed");
        }
    }
    shared.version++;
    seen_version = -1;
    state_boot_epoch = (long long)time(NULL);
    write_state_file();

    SceUID thread = sceKernelCreateThread("vd_worker", worker_thread, 0x10000100, 0x80000, 0,
                                           SCE_KERNEL_THREAD_CPU_AFFINITY_MASK_DEFAULT, NULL);
    vd_log("thread=%d cache=%d", (int)thread, cache_ok);
    if (thread >= 0) sceKernelStartThread(thread, 0, NULL);
    SceUID shot_thread = sceKernelCreateThread("vd_shot", screenshot_upload_thread, 0x10000100, 0x8000, 0,
                                                SCE_KERNEL_THREAD_CPU_AFFINITY_MASK_DEFAULT, NULL);
    vd_log("shot thread=%d", (int)shot_thread);
    if (shot_thread >= 0) sceKernelStartThread(shot_thread, 0, NULL);
    worker_watchdog = sceKernelCreateThread("vd_watchdog", worker_watchdog_thread, 0x10000100, 0x4000, 0,
                                            SCE_KERNEL_THREAD_CPU_AFFINITY_MASK_DEFAULT, NULL);
    vd_log("watchdog thread=%d", (int)worker_watchdog);
    if (worker_watchdog >= 0) sceKernelStartThread(worker_watchdog, 0, NULL);

    if (loaded.ip[0] && loaded.pin[0]) {
        if (safe_mode) {
            screen_settings = 1;
            ui_toast("Sicherer Modus: Deck-Cache ignoriert.");
        }
        update_phase_context();
        vd_phase_now("connect");
        req_config = 1;
        req_status = 1;
        vd_log("mode: connect (cache=%d safe=%d)", cache_ok, safe_mode);
    } else {
        screen_settings = 1;
        draft = loaded;
        shared.connecting = 0;
        shared.discovering = 1;
        shared.version++;
        update_phase_context();
        req_discover = 1;
        vd_log("mode: settings");
    }

    int first_frame = 1;
    int last_page = -1;
    unsigned int ui_frame = 0;
    uint64_t last_reconnect = vd_time_ms();
    while (running) {
        sync_shared();
        /* Remote-Eingaben kommen aus dem Ringpuffer, nicht aus dem einen
         * shared.status-Slot: der Worker kann zwei Antworten (DOWN, SELECT)
         * hintereinander schreiben, bevor die UI den Slot liest. Pro Frame
         * werden bis zu VD_REMOTE_QUEUE_MAX Eingaben in Reihenfolge
         * angewendet. */
        VdRemoteInput remote_batch[VD_REMOTE_QUEUE_MAX];
        int remote_batch_count = remote_queue_take(remote_batch, VD_REMOTE_QUEUE_MAX);
        for (int slot = 0; slot < remote_batch_count; slot++) {
            VdRemoteInput input = remote_batch[slot];
            if (input.id <= 0) continue;
            if (input.id == last_remote_id && input.at == last_remote_at) continue;
            last_remote_id = input.id;
            last_remote_at = input.at;
            long long remote_age = (input.server_time > 0 && input.at > 0)
                ? input.server_time - input.at : 0;
            if (remote_age > 8000) {
                vd_log("remote stale id=%lld age=%lld", input.id, remote_age);
            } else {
                screen_dimmed = 0;
                last_input_at = vd_time_ms();
                vd_log("remote input id=%lld buttons=0x%X touch=%d",
                       input.id, (unsigned int)input.buttons, input.touch);
                {
                    char extra[72];
                    snprintf(extra, sizeof(extra), "buttons=0x%X touch=%d",
                             (unsigned int)input.buttons, input.touch ? 1 : 0);
                    vd_phase_extra("remote-input", extra);
                }
                if (input.touch) {
                    handle_touch((float)input.touch_x, (float)input.touch_y);
                    ui_toast("Remote-Touch empfangen.");
                } else if (input.buttons) {
                    unsigned int buttons = (unsigned int)input.buttons;
                    if ((buttons & SCE_CTRL_SELECT) && !(buttons & ~(SCE_CTRL_SELECT)) && deck_idle()) {
                        req_config = 1;
                        req_status = 1;
                        ui_toast("Daten werden aktualisiert …");
                    } else {
                        handle_pad(buttons, buttons);
                    }
                }
            }
        }
        palette_ime_poll();
        page_ime_poll();
        text_ime_poll();
        {
            uint64_t idle_now = vd_time_ms();
            int oled_seconds = view_settings.oled_mode == 1 ? 30
                : view_settings.oled_mode == 2 ? 60
                : view_settings.oled_mode == 3 ? 120 : 0;
            if (oled_seconds > 0 && last_input_at > 0 &&
                idle_now - last_input_at > (uint64_t)oled_seconds * 1000ULL + 2000ULL) {
                screen_dimmed = 1;
            } else if (last_input_at > 0 && idle_now - last_input_at < 1000ULL) {
                screen_dimmed = 0;
            }
        }
        handle_input();
        sync_shared();
        update_phase_context();
        vd_ui_phase(++ui_frame, selected_page + 1, current_mode());
        vd_phase_flush();
        if (qr_scan_requested && screen_settings) {
            qr_scan_requested = 0;
            ui_begin();
            draw_settings();
            draw_qr_scan_overlay();
            ui_end();
            if (vd_qr_scan_pair_preview(&draft, 20000, qr_preview_draw)) {
                ui_toast("QR-Code erkannt. Verbinde …");
                close_settings(1);
            } else if (qr_preview_cancelled) {
                ui_toast("QR-Scan abgebrochen.");
            } else {
                ui_toast("Kein QR-Code erkannt. IP/PIN manuell eintragen.");
            }
        }
        if (selected_page != last_page) {
            int had_page = last_page >= 0;
            last_page = selected_page;
            if (had_page) {
                page_flash_until = vd_time_ms() + 140;
                page_fade_at = vd_time_ms();
            }
            vd_phase("page");
            vd_log("page=%d/%d", selected_page + 1, view_config.page_count);
        }

        uint64_t now_loop = vd_time_ms();
        if (now_loop - last_power_tick >= 5000ULL) {
            last_power_tick = now_loop;
            sceKernelPowerTick(SCE_KERNEL_POWER_TICK_DISABLE_AUTO_SUSPEND);
            sceKernelPowerTick(SCE_KERNEL_POWER_TICK_DISABLE_OLED_OFF);
        }
        if (now_loop - last_network_check >= 10000ULL) {
            last_network_check = now_loop;
            char current_ip[64];
            current_ip[0] = '\0';
            vd_net_ip(current_ip, sizeof(current_ip));
            if (current_ip[0] && last_network_ip[0] && !vd_streq(current_ip, last_network_ip)) {
                ui_toast("WLAN-Adresse geändert – verbinde neu …");
                req_config = 1;
                req_status = 1;
                last_reconnect = now_loop;
                reconnect_delay_ms = 12000;
            }
            if (current_ip[0]) vd_copy(last_network_ip, sizeof(last_network_ip), current_ip);
        }

        if (view_status.screenshot_request > 0 &&
            view_status.screenshot_request != last_screenshot_request) {
            last_screenshot_request = view_status.screenshot_request;
            stream_capture = view_status.screenshot_stream;
            vd_log("screenshot requested stream=%d", stream_capture);
            capture_pending = 1;
            screenshot_upload_pending = 1;
            /* Kein Toast: der Screenshot soll den Deck-Inhalt zeigen. */
        }
        if (view_status.screenshot_clear > 0 &&
            view_status.screenshot_clear != last_screenshot_clear) {
            last_screenshot_clear = view_status.screenshot_clear;
            int removed = clear_screenshots();
            vd_log("screenshots cleared=%d", removed);
            char message[96];
            snprintf(message, sizeof(message), "Screenshots geleert (%d Dateien).", removed);
            ui_toast(message);
        }
        if (view_status.log_request > 0 && view_status.log_request != last_log_request) {
            last_log_request = view_status.log_request;
            req_log = 1;
        }

        if (view_action_pending) {
            if (now_loop - last_action_poll >= 900ULL) {
                last_action_poll = now_loop;
                req_status = 1;
            }
            if (view_status_ready && view_action_started_at > 0 &&
                view_status.action_started_at == view_action_started_at &&
                !view_status.action_running && view_status.action_finished_at > 0) {
                int ok = view_status.action_ok == 1;
                char message[VD_MAX_TOAST];
                vd_copy(message, sizeof(message),
                        view_status.action_message[0] ? view_status.action_message :
                        (ok ? "Aktion ausgeführt." : "Aktion fehlgeschlagen."));
                if (recent_action_count < 3) recent_action_count++;
                for (int i = recent_action_count - 1; i > 0; i--) {
                    vd_copy(recent_actions[i], sizeof(recent_actions[i]), recent_actions[i - 1]);
                }
                snprintf(recent_actions[0], sizeof(recent_actions[0]), "%s · %.40s",
                         ok ? "OK" : "FEHLER",
                         view_status.action_label[0] ? view_status.action_label : message);
                lock_shared();
                shared.action_pending = 0;
                shared.last_action_ok = ok;
                shared.last_action_at = vd_time_ms();
                vd_copy(shared.last_action_text, sizeof(shared.last_action_text), message);
                set_toast_locked(message);
                bump_version();
                unlock_shared();
                view_action_pending = 0;
                last_action_current = -1;
                req_status = 1;
                pump_action_queue();
                if (action_queue_count <= 0) offline_flush();
            } else if (view_status.action_running && view_status.action_current != last_action_current) {
                last_action_current = view_status.action_current;
                char message[VD_MAX_TOAST];
                snprintf(message, sizeof(message), "%s · Schritt %d/%d",
                         view_status.action_label[0] ? view_status.action_label : "Aktion",
                         view_status.action_current, view_status.action_total > 0 ? view_status.action_total : 1);
                ui_toast(message);
            }
        } else if (view_connected && !view_connecting) {
            offline_flush();
        }

        if (view_config_ready) {
            int auto_battery = scePowerGetBatteryLifePercent();
            if (auto_battery >= 0 && auto_battery <= 20 && !scePowerIsBatteryCharging()) {
                if (!view_config.low_power) view_config.low_power = 1;
                if (view_settings.oled_mode == 0) view_settings.oled_mode = 1;
            }
        }

        if (view_config_ready && view_connected && !view_connecting) {
            uint64_t now = vd_time_ms();
            int refresh = view_config.refresh_seconds > 0 ? view_config.refresh_seconds : 12;
            if (view_config.low_power && refresh < 20) refresh = 20;
            if (!view_online && refresh < 30) refresh = 30;
            if (!view_connected && refresh < 20) refresh = 20;
            /* Auch während einer Aktion weiter pollen: sonst gehen
             * Screenshot-Anfragen, Remote-Eingaben und Notices verloren. */
            if (view_action_pending && refresh > 4) refresh = 4;
            if (now - last_auto_refresh >= (uint64_t)refresh * 1000ULL) {
                last_auto_refresh = now;
                req_status = 1;
            }
        }

        if (view_connected) {
            reconnect_delay_ms = 12000;
            reconnect_attempts = 0;
        }
        if (view_connected && view_status_at > 0 && !view_action_pending && !screen_settings &&
            vd_time_ms() - view_status_at > 30000ULL && vd_time_ms() - last_watchdog_at > 30000ULL) {
            last_watchdog_at = vd_time_ms();
            req_config = 1;
            req_status = 1;
            ui_toast("Verbindung hängt – neu verbinden.");
        }
        if (!screen_settings && view_settings.ip[0] && view_settings.pin[0] &&
            !view_connected && !view_connecting && !view_action_pending) {
            uint64_t now = vd_time_ms();
            if (now - last_reconnect >= reconnect_delay_ms) {
                last_reconnect = now;
                reconnect_attempts += 1;
                if (reconnect_attempts >= 3) {
                    VdSettings next = view_settings;
                    if (vd_settings_switch_profile(&next, 1) && next.ip[0] && next.pin[0]) {
                        view_settings = next;
                        draft = next;
                        ui_set_language(next.language);
                        lock_shared();
                        shared.settings = next;
                        bump_version();
                        unlock_shared();
                        ui_toast("Server offline – nächstes Profil.");
                        reconnect_attempts = 0;
                    }
                }
                vd_phase("connect");
                req_config = 1;
                reconnect_delay_ms = reconnect_delay_ms < 60000 ? reconnect_delay_ms * 2 : 60000;
            }
        }

        if (first_frame) {
            vd_log("first frame begin");
        }
        apply_pixel_shift();
        ui_begin();
        if (screen_settings) {
            draw_settings();
            if (display_open) draw_display_options();
            if (devices_open) draw_devices_overlay();
            if (plugins_open) draw_plugins_overlay();
            if (keypad_open) draw_keypad();
        } else {
            draw_deck();
            if (pages_open) draw_pages_overlay();
            if (view_action_pending) draw_action_overlay();
            draw_offline_banner();
            draw_idle_overlay();
            if (detail_view >= 0) draw_detail();
            if (confirm_page >= 0) {
                if (confirm_at > 0 && vd_time_ms() - confirm_at > 10000ULL) {
                    confirm_page = -1;
                    confirm_button = -1;
                    ui_toast("Bestätigung abgelaufen.");
                } else {
                    draw_confirm();
                }
            }
            if (toast_history_open) draw_toast_history();
            if (notices_open) draw_notices();
            if (context_page >= 0) draw_context_menu();
            if (edit_more_open) draw_edit_more();
            if (quick_edit_open) draw_quick_edit();
        }
        if (palette_open) draw_palette();
        if (palette_keys_open) draw_palette_keys();
        if (gallery_open) draw_gallery();
        if (gallery_open && gallery_slideshow && gallery_count > 0) {
            uint64_t slide_now = vd_time_ms();
            if (gallery_slide_at == 0 || slide_now < gallery_slide_at) gallery_slide_at = slide_now;
            if (slide_now - gallery_slide_at >= 3000ULL) {
                if (gallery_index + 1 < gallery_count) {
                    gallery_index++;
                    gallery_slide_at = slide_now;
                } else {
                    gallery_slideshow = 0;
                    vd_log("gallery slideshow=0 reason=end");
                    ui_toast("Diashow beendet.");
                }
            }
        } else if (!gallery_open && gallery_slideshow) {
            gallery_slideshow = 0;
            vd_log("gallery slideshow=0 reason=closed");
        }
        uint64_t flash_now = vd_time_ms();
        if (page_flash_until > flash_now) {
            int alpha = (int)(85.0f * (float)(page_flash_until - flash_now) / 140.0f);
            if (alpha > 0) ui_rect(0.0f, 0.0f, SCREEN_W, SCREEN_H, vd_rgba((VdColor){0, 0, 0, 255}, alpha));
        }
        if (page_fade_at > 0) {
            uint64_t fade_now = vd_time_ms();
            uint64_t fade_elapsed = fade_now - page_fade_at;
            if (fade_elapsed < 240ULL) {
                int alpha = (int)(120.0f * (1.0f - (float)fade_elapsed / 240.0f));
                if (alpha > 0) ui_rect(0.0f, 0.0f, SCREEN_W, SCREEN_H, vd_rgba(view_config.bg, alpha));
            } else {
                page_fade_at = 0;
            }
        }
        draw_diagnostics();
        draw_toast();
        if (splash_at > 0) {
            uint64_t splash_now = vd_time_ms();
            uint64_t elapsed = splash_now - splash_at;
            if (elapsed < 1500ULL) {
                float progress = (float)elapsed / 1500.0f;
                ui_rect(0.0f, 0.0f, SCREEN_W, SCREEN_H, vd_rgba(view_config.bg, 255));
                ui_image("app0:logo.png", SCREEN_W * 0.5f - 64.0f, 150.0f, 128.0f, 128.0f);
                ui_text_center(SCREEN_W * 0.5f, 330.0f, 26.0f, vd_rgba(view_config.accent, 255), "VITA DECK");
                ui_text_center(SCREEN_W * 0.5f, 358.0f, 12.0f, vd_rgba(view_config.muted, 220),
                               "STREAM DECK FUER DESTINY 2");
                if (progress > 0.55f) {
                    int fade = (int)(((progress - 0.55f) / 0.45f) * 255.0f);
                    if (fade > 255) fade = 255;
                    ui_rect(0.0f, 0.0f, SCREEN_W, SCREEN_H, vd_rgba(view_config.bg, fade));
                }
            } else {
                splash_at = 0;
            }
        }
        if (view_connecting || view_discovering) {
            spinner_angle += 0.10f;
            if (spinner_angle > 6.283f) spinner_angle -= 6.283f;
        }
        if (!capture_pending && !stream_capture && last_input_at > 0) {
            int oled_seconds = view_settings.oled_mode == 1 ? 30
                : view_settings.oled_mode == 2 ? 60
                : view_settings.oled_mode == 3 ? 120 : 0;
            if (oled_seconds > 0) {
                uint64_t idle_ms = vd_time_ms() - last_input_at;
                uint64_t threshold = (uint64_t)oled_seconds * 1000ULL;
                if (idle_ms > threshold) {
                    int alpha = 70 + (int)((idle_ms - threshold) / 40);
                    if (alpha > 155) alpha = 155;
                    ui_rect(0.0f, 0.0f, SCREEN_W, SCREEN_H, vd_rgba((VdColor){0, 0, 0, 255}, alpha));
                }
            }
        }
        /* Aktuellen Frame vor dem Swap aufnehmen: nach vita2d_swap_buffers()
         * zeigt get_current_fb auf den alten, gerade nicht sichtbaren Puffer. */
        ui_end_draw();
        if (capture_pending) {
            capture_pending = 0;
            vd_phase_now("shot-capture");
            int upload_after_capture = screenshot_upload_pending;
            if (save_screenshot()) {
                if (!upload_after_capture) {
                    ui_toast("Screenshot: ux0:data/vitadeck/screenshot.png");
                }
                if (screenshot_upload_pending) {
                    screenshot_upload_retry = 0;
                    screenshot_retry_at = 0;
                    req_screenshot_upload = 1;
                }
            } else {
                screenshot_upload_pending = 0;
                ui_toast("Screenshot konnte nicht gespeichert werden.");
            }
            vd_log("screenshot requested");
        }
        ui_present();
        if (gallery_close_probe) {
            vd_phase_now("gallery-close-drawn");
            gallery_close_probe = 0;
        }
        if (screen_dimmed) {
            /* OLED-Schoner: ~15 fps, bis eine Eingabe aufweckt. */
            sceKernelDelayThread(66 * 1000);
        } else if (view_config.low_power) {
            /* Akkuschonmodus: ~30 fps statt 60 fps. */
            sceKernelDelayThread(16 * 1000);
        } else if (last_input_at > 0 && vd_time_ms() - last_input_at > 5000ULL) {
            /* Leerlauf: ~30 fps statt 60 fps. */
            sceKernelDelayThread(16 * 1000);
        }
        if (screenshot_upload_pending && screenshot_retry_at > 0 &&
            vd_time_ms() >= screenshot_retry_at) {
            screenshot_retry_at = 0;
            req_screenshot_upload = 1;
        }
        if (first_frame) {
            vd_log("first frame done");
            first_frame = 0;
        }
        fps_frames++;
        {
            uint64_t fps_now = vd_time_ms();
            if (fps_at == 0) {
                fps_at = fps_now;
            } else if (fps_now - fps_at >= 1000ULL) {
                fps_value = (int)((uint64_t)fps_frames * 1000ULL / (fps_now - fps_at));
                fps_frames = 0;
                fps_at = fps_now;
            }
        }
    }

    vd_log("main exit");
    vd_log_mark_clean();
    running = 0;
    if (thread >= 0) {
        sceKernelWaitThreadEnd(thread, NULL, NULL);
        sceKernelDeleteThread(thread);
    }
    if (worker_watchdog >= 0) {
        sceKernelWaitThreadEnd(worker_watchdog, NULL, NULL);
        sceKernelDeleteThread(worker_watchdog);
    }
    json_doc_free(&json_doc);
    if (mutex >= 0) sceKernelDeleteMutex(mutex);
    ui_fini();
    vd_net_shutdown();
    sceKernelExitProcess(0);
    return 0;
}

