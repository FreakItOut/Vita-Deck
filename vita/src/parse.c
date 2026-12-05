#include "parse.h"

#include <stdio.h>
#include <string.h>

#include "util.h"

static VdColor theme_color(JsonDoc *doc, const char *text, int root_obj, const char *theme_key,
                           const char *field, const char *fallback) {
    int theme = json_obj_get(doc, text, root_obj, theme_key);
    char buffer[32];
    if (theme >= 0 && json_obj_get(doc, text, theme, field) >= 0) {
        if (json_string(doc, text, json_obj_get(doc, text, theme, field), buffer, sizeof(buffer))) {
            return vd_color_hex(buffer, vd_color_hex(fallback, (VdColor){255, 70, 85, 255}));
        }
    }
    return vd_color_hex(fallback, (VdColor){255, 70, 85, 255});
}

static void parse_button(JsonDoc *doc, const char *text, int token, VdButton *button) {
    memset(button, 0, sizeof(*button));
    vd_copy(button->icon, sizeof(button->icon), "bolt");
    vd_copy(button->op, sizeof(button->op), "none");
    vd_copy(button->badge_mode, sizeof(button->badge_mode), "auto");
    button->color = vd_color_hex("#8b98ad", (VdColor){139, 152, 173, 255});
    if (token < 0 || !json_is_object(doc, token)) return;

    int value;
    value = json_obj_get(doc, text, token, "id");
    json_string(doc, text, value, button->id, sizeof(button->id));
    value = json_obj_get(doc, text, token, "label");
    json_string(doc, text, value, button->label, sizeof(button->label));
    value = json_obj_get(doc, text, token, "sub");
    json_string(doc, text, value, button->sub, sizeof(button->sub));
    value = json_obj_get(doc, text, token, "icon");
    if (value >= 0) json_string(doc, text, value, button->icon, sizeof(button->icon));
    value = json_obj_get(doc, text, token, "op");
    if (value >= 0) json_string(doc, text, value, button->op, sizeof(button->op));
    value = json_obj_get(doc, text, token, "target");
    if (value >= 0) json_string(doc, text, value, button->target, sizeof(button->target));
    value = json_obj_get(doc, text, token, "badgeMode");
    if (value >= 0) json_string(doc, text, value, button->badge_mode, sizeof(button->badge_mode));
    value = json_obj_get(doc, text, token, "badgeText");
    if (value >= 0) json_string(doc, text, value, button->badge_text, sizeof(button->badge_text));
    value = json_obj_get(doc, text, token, "confirm");
    button->confirm = json_bool(doc, text, value, 0);
    value = json_obj_get(doc, text, token, "wide");
    button->wide = json_bool(doc, text, value, 0);
    button->span = button->wide ? 2 : 1;
    button->rows = 1;
    value = json_obj_get(doc, text, token, "span");
    if (value >= 0) button->span = vd_clamp(json_int(doc, text, value, button->span), 1, 4);
    value = json_obj_get(doc, text, token, "rows");
    if (value >= 0) button->rows = vd_clamp(json_int(doc, text, value, 1), 1, 2);
    button->enabled = 1;
    value = json_obj_get(doc, text, token, "enabled");
    if (value >= 0) button->enabled = json_bool(doc, text, value, 1);
    value = json_obj_get(doc, text, token, "disabledReason");
    if (value >= 0) json_string(doc, text, value, button->disabled_reason, sizeof(button->disabled_reason));

    value = json_obj_get(doc, text, token, "color");
    if (value >= 0) {
        char color[32];
        if (json_string(doc, text, value, color, sizeof(color))) {
            button->color = vd_color_hex(color, button->color);
        }
    }
    if (!button->id[0]) {
        snprintf(button->id, sizeof(button->id), "b_%llu", (unsigned long long)vd_time_ms());
    }
}

int vd_parse_config(const char *text, JsonDoc *doc, VdConfig *out) {
    if (!text || !doc || !out) return 0;
    memset(out, 0, sizeof(*out));
    out->refresh_seconds = 12;
    out->protocol = 1;
    out->accent = vd_color_hex("#ff4655", (VdColor){255, 70, 85, 255});
    out->accent2 = vd_color_hex("#f3c66a", (VdColor){243, 198, 106, 255});
    out->bg = vd_color_hex("#07080b", (VdColor){7, 8, 11, 255});
    out->panel = vd_color_hex("#10131a", (VdColor){16, 19, 26, 255});
    out->text = vd_color_hex("#e9eef9", (VdColor){233, 238, 249, 255});
    out->muted = vd_color_hex("#8d9ab2", (VdColor){141, 154, 178, 255});

    if (!json_parse(doc, text) || !json_root_object(doc, text)) return 0;
    int root = 0;

    int value = json_obj_get(doc, text, root, "title");
    json_string(doc, text, value, out->title, sizeof(out->title));
    if (!out->title[0]) vd_copy(out->title, sizeof(out->title), "Vita Deck");
    value = json_obj_get(doc, text, root, "serverName");
    json_string(doc, text, value, out->server_name, sizeof(out->server_name));
    value = json_obj_get(doc, text, root, "serverMac");
    json_string(doc, text, value, out->server_mac, sizeof(out->server_mac));
    value = json_obj_get(doc, text, root, "configHash");
    json_string(doc, text, value, out->hash, sizeof(out->hash));
    value = json_obj_get(doc, text, root, "refreshSeconds");
    out->refresh_seconds = vd_clamp(json_int(doc, text, value, 12), 5, 120);
    value = json_obj_get(doc, text, root, "protocol");
    out->protocol = json_int(doc, text, value, 1);
    value = json_obj_get(doc, text, root, "timeZoneOffset");
    out->tz_offset_minutes = vd_clamp(json_int(doc, text, value, 0), -14 * 60, 14 * 60);
    value = json_obj_get(doc, text, root, "screenshotRetention");
    out->screenshot_retention = vd_clamp(json_int(doc, text, value, 30), 1, 100);
    value = json_obj_get(doc, text, root, "lowPower");
    out->low_power = json_bool(doc, text, value, 0);
    value = json_obj_get(doc, text, root, "autoPage");
    out->auto_page = json_bool(doc, text, value, 0);
    int profiles = json_obj_get(doc, text, root, "activityProfiles");
    if (profiles >= 0 && json_is_object(doc, profiles)) {
        static const char *KEYS[4] = {"raid", "nightfall", "pvp", "dungeon"};
        for (int i = 0; i < 4; i++) {
            int profile = json_obj_get(doc, text, profiles, KEYS[i]);
            if (profile >= 0 && json_is_object(doc, profile)) {
                int page = json_obj_get(doc, text, profile, "page");
                json_string(doc, text, page, out->activity_pages[i], sizeof(out->activity_pages[i]));
            }
        }
    }

    out->accent = theme_color(doc, text, root, "theme", "accent", "#ff4655");
    out->accent2 = theme_color(doc, text, root, "theme", "accent2", "#f3c66a");
    out->bg = theme_color(doc, text, root, "theme", "bg", "#07080b");
    out->panel = theme_color(doc, text, root, "theme", "panel", "#10131a");
    out->text = theme_color(doc, text, root, "theme", "text", "#e9eef9");
    out->muted = theme_color(doc, text, root, "theme", "muted", "#8d9ab2");

    int pages = json_obj_get(doc, text, root, "pages");
    int page_count = json_array_size(doc, pages);
    if (page_count > VD_MAX_PAGES) page_count = VD_MAX_PAGES;
    out->page_count = page_count;
    for (int p = 0; p < page_count; p++) {
        int page_token = json_array_get(doc, pages, p);
        VdPage *page = &out->pages[p];
        memset(page, 0, sizeof(*page));
        snprintf(page->name, sizeof(page->name), "Seite %d", p + 1);
        page->cols = 4;
        page->rows = 2;
        value = json_obj_get(doc, text, page_token, "name");
        if (value >= 0) json_string(doc, text, value, page->name, sizeof(page->name));
        value = json_obj_get(doc, text, page_token, "cols");
        if (value >= 0) page->cols = vd_clamp(json_int(doc, text, value, 4), 4, 5);
        value = json_obj_get(doc, text, page_token, "rows");
        if (value >= 0) page->rows = vd_clamp(json_int(doc, text, value, 2), 2, 3);
        if (page->cols == 5 && page->rows == 3) page->rows = 2;
        int buttons = json_obj_get(doc, text, page_token, "buttons");
        int button_count = json_array_size(doc, buttons);
        if (button_count > VD_BUTTONS_PER_PAGE) button_count = VD_BUTTONS_PER_PAGE;
        for (int b = 0; b < VD_BUTTONS_PER_PAGE; b++) {
            if (b < button_count) {
                parse_button(doc, text, json_array_get(doc, buttons, b), &page->buttons[b]);
            } else {
                memset(&page->buttons[b], 0, sizeof(VdButton));
                vd_copy(page->buttons[b].icon, sizeof(page->buttons[b].icon), "bolt");
                vd_copy(page->buttons[b].op, sizeof(page->buttons[b].op), "none");
                page->buttons[b].color = vd_color_hex("#8b98ad", (VdColor){139, 152, 173, 255});
            }
        }
    }
    if (out->page_count == 0) return 0;
    out->ready = 1;
    return 1;
}

static void parse_row(JsonDoc *doc, const char *text, int token, VdRow *row) {
    memset(row, 0, sizeof(*row));
    if (token < 0 || !json_is_object(doc, token)) return;
    int value = json_obj_get(doc, text, token, "label");
    json_string(doc, text, value, row->label, sizeof(row->label));
    value = json_obj_get(doc, text, token, "value");
    json_string(doc, text, value, row->value, sizeof(row->value));
    value = json_obj_get(doc, text, token, "tone");
    json_string(doc, text, value, row->tone, sizeof(row->tone));
    value = json_obj_get(doc, text, token, "action");
    json_string(doc, text, value, row->action, sizeof(row->action));
    value = json_obj_get(doc, text, token, "target");
    json_string(doc, text, value, row->target, sizeof(row->target));
    if (!row->tone[0]) vd_copy(row->tone, sizeof(row->tone), "normal");
}

int vd_parse_status(const char *text, JsonDoc *doc, VdStatus *out) {
    if (!text || !doc || !out) return 0;
    memset(out, 0, sizeof(*out));
    out->ui_scale = 1.0f;
    if (!json_parse(doc, text) || !json_root_object(doc, text)) return 0;
    int root = 0;

    int value = json_obj_get(doc, text, root, "online");
    out->online = json_bool(doc, text, value, 0);
    value = json_obj_get(doc, text, root, "colorblind");
    out->colorblind = json_bool(doc, text, value, 0);
    value = json_obj_get(doc, text, root, "uiScale");
    if (value >= 0) {
        double scale = json_double(doc, text, value, 1.0);
        if (scale < 1.0) scale = 1.0;
        if (scale > 1.3) scale = 1.3;
        out->ui_scale = (float)scale;
    }
    value = json_obj_get(doc, text, root, "player");
    json_string(doc, text, value, out->player, sizeof(out->player));
    int activity = json_obj_get(doc, text, root, "activity");
    if (activity >= 0 && json_is_object(doc, activity)) {
        value = json_obj_get(doc, text, activity, "key");
        json_string(doc, text, value, out->activity_key, sizeof(out->activity_key));
        value = json_obj_get(doc, text, activity, "name");
        json_string(doc, text, value, out->activity_name, sizeof(out->activity_name));
        value = json_obj_get(doc, text, activity, "mode");
        json_string(doc, text, value, out->activity_mode, sizeof(out->activity_mode));
    }
    value = json_obj_get(doc, text, root, "error");
    json_string(doc, text, value, out->error, sizeof(out->error));
    value = json_obj_get(doc, text, root, "configHash");
    json_string(doc, text, value, out->config_hash, sizeof(out->config_hash));
    value = json_obj_get(doc, text, root, "readOnly");
    out->read_only = json_bool(doc, text, value, 0);
    value = json_obj_get(doc, text, root, "serverTime");
    out->server_time = json_long(doc, text, value, 0);
    out->page_target = -1;
    value = json_obj_get(doc, text, root, "pageTarget");
    out->page_target = json_int(doc, text, value, -1);
    value = json_obj_get(doc, text, root, "pageAt");
    out->page_at = json_long(doc, text, value, 0);
    value = json_obj_get(doc, text, root, "serverFingerprint");
    json_string(doc, text, value, out->server_fingerprint, sizeof(out->server_fingerprint));
    value = json_obj_get(doc, text, root, "timeZoneOffset");
    out->tz_offset_minutes = vd_clamp(json_int(doc, text, value, 0), -14 * 60, 14 * 60);
    value = json_obj_get(doc, text, root, "screenshotRequest");
    out->screenshot_request = json_long(doc, text, value, 0);
    value = json_obj_get(doc, text, root, "screenshotClear");
    out->screenshot_clear = json_long(doc, text, value, 0);
    value = json_obj_get(doc, text, root, "logRequest");
    out->log_request = json_long(doc, text, value, 0);
    value = json_obj_get(doc, text, root, "stream");
    out->screenshot_stream = json_bool(doc, text, value, 0);
    int remote = json_obj_get(doc, text, root, "remote");
    if (remote >= 0 && json_is_object(doc, remote)) {
        value = json_obj_get(doc, text, remote, "id");
        out->remote_id = json_long(doc, text, value, 0);
        value = json_obj_get(doc, text, remote, "at");
        out->remote_at = json_long(doc, text, value, 0);
        value = json_obj_get(doc, text, remote, "buttons");
        out->remote_buttons = json_int(doc, text, value, 0);
        int touch = json_obj_get(doc, text, remote, "touch");
        if (touch >= 0 && json_is_object(doc, touch)) {
            out->remote_touch = 1;
            value = json_obj_get(doc, text, touch, "x");
            out->remote_touch_x = vd_clamp(json_int(doc, text, value, 0), 0, 959);
            value = json_obj_get(doc, text, touch, "y");
            out->remote_touch_y = vd_clamp(json_int(doc, text, value, 0), 0, 543);
        }
    }

    int action = json_obj_get(doc, text, root, "action");
    if (action >= 0 && json_is_object(doc, action)) {
        value = json_obj_get(doc, text, action, "running");
        out->action_running = json_bool(doc, text, value, 0);
        value = json_obj_get(doc, text, action, "ok");
        out->action_ok = json_bool(doc, text, value, -1);
        value = json_obj_get(doc, text, action, "startedAt");
        out->action_started_at = json_long(doc, text, value, 0);
        value = json_obj_get(doc, text, action, "finishedAt");
        out->action_finished_at = json_long(doc, text, value, 0);
        value = json_obj_get(doc, text, action, "current");
        out->action_current = json_int(doc, text, value, 0);
        value = json_obj_get(doc, text, action, "total");
        out->action_total = json_int(doc, text, value, 1);
        value = json_obj_get(doc, text, action, "label");
        json_string(doc, text, value, out->action_label, sizeof(out->action_label));
        value = json_obj_get(doc, text, action, "message");
        json_string(doc, text, value, out->action_message, sizeof(out->action_message));
    }

    int notices = json_obj_get(doc, text, root, "notices");
    int notice_count = json_array_size(doc, notices);
    if (notice_count > 10) notice_count = 10;
    out->notice_count = notice_count;
    for (int i = 0; i < notice_count; i++) {
        int token = json_array_get(doc, notices, i);
        VdNotice *notice = &out->notices[i];
        memset(notice, 0, sizeof(*notice));
        value = json_obj_get(doc, text, token, "type");
        json_string(doc, text, value, notice->type, sizeof(notice->type));
        value = json_obj_get(doc, text, token, "title");
        json_string(doc, text, value, notice->title, sizeof(notice->title));
        value = json_obj_get(doc, text, token, "body");
        json_string(doc, text, value, notice->body, sizeof(notice->body));
        value = json_obj_get(doc, text, token, "action");
        json_string(doc, text, value, notice->action, sizeof(notice->action));
        value = json_obj_get(doc, text, token, "target");
        json_string(doc, text, value, notice->target, sizeof(notice->target));
        value = json_obj_get(doc, text, token, "at");
        notice->at = json_long(doc, text, value, 0);
    }

    int cards = json_obj_get(doc, text, root, "cards");
    if (cards >= 0 && json_is_object(doc, cards)) {
        value = json_obj_get(doc, text, cards, "postmaster");
        out->postmaster_count = json_int(doc, text, value, 0);
        value = json_obj_get(doc, text, cards, "vault");
        out->vault_count = json_int(doc, text, value, 0);
        value = json_obj_get(doc, text, cards, "xurActive");
        out->xur_active = json_bool(doc, text, value, 0);
        value = json_obj_get(doc, text, cards, "resetAt");
        out->reset_at = json_long(doc, text, value, 0);
        value = json_obj_get(doc, text, cards, "nightfall");
        json_string(doc, text, value, out->nightfall, sizeof(out->nightfall));
    }

    int badges = json_obj_get(doc, text, root, "badges");
    int badge_count = json_object_pairs(doc, badges);
    if (badge_count > VD_MAX_BADGES) badge_count = VD_MAX_BADGES;
    out->badge_count = badge_count;
    for (int i = 0; i < badge_count; i++) {
        int key = json_object_key_token(doc, badges, i);
        int val = json_object_value_token(doc, badges, i);
        json_string(doc, text, key, out->badges[i].id, sizeof(out->badges[i].id));
        json_string(doc, text, val, out->badges[i].value, sizeof(out->badges[i].value));
    }

    int devices = json_obj_get(doc, text, root, "devices");    int device_count = json_array_size(doc, devices);
    if (device_count > 8) device_count = 8;
    out->device_count = device_count;
    for (int i = 0; i < device_count; i++) {
        int token = json_array_get(doc, devices, i);
        VdDevice *device = &out->devices[i];
        memset(device, 0, sizeof(*device));
        int value = json_obj_get(doc, text, token, "id");
        json_string(doc, text, value, device->id, sizeof(device->id));
        value = json_obj_get(doc, text, token, "name");
        json_string(doc, text, value, device->name, sizeof(device->name));
        value = json_obj_get(doc, text, token, "consoleBound");
        device->console_bound = json_bool(doc, text, value, 0);
        value = json_obj_get(doc, text, token, "lastSeen");
        device->last_seen = json_long(doc, text, value, 0);
    }
    int plugins = json_obj_get(doc, text, root, "plugins");
    int plugin_count = json_array_size(doc, plugins);
    if (plugin_count > 8) plugin_count = 8;
    out->plugin_count = plugin_count;
    for (int i = 0; i < plugin_count; i++) {
        int token = json_array_get(doc, plugins, i);
        VdPlugin *plugin = &out->plugins[i];
        memset(plugin, 0, sizeof(*plugin));
        int value = json_obj_get(doc, text, token, "id");
        json_string(doc, text, value, plugin->id, sizeof(plugin->id));
        value = json_obj_get(doc, text, token, "name");
        json_string(doc, text, value, plugin->name, sizeof(plugin->name));
        value = json_obj_get(doc, text, token, "version");
        json_string(doc, text, value, plugin->version, sizeof(plugin->version));
        value = json_obj_get(doc, text, token, "actions");
        plugin->actions = json_int(doc, text, value, 0);
    }

    int chips = json_obj_get(doc, text, root, "footer");    int chip_count = json_array_size(doc, chips);
    if (chip_count > 4) chip_count = 4;
    out->chip_count = chip_count;
    for (int i = 0; i < chip_count; i++) {
        int token = json_array_get(doc, chips, i);
        value = json_obj_get(doc, text, token, "label");
        json_string(doc, text, value, out->chips[i].label, sizeof(out->chips[i].label));
        value = json_obj_get(doc, text, token, "value");
        json_string(doc, text, value, out->chips[i].value, sizeof(out->chips[i].value));
        value = json_obj_get(doc, text, token, "tone");
        json_string(doc, text, value, out->chips[i].tone, sizeof(out->chips[i].tone));
    }

    int views = json_obj_get(doc, text, root, "views");
    int view_count = json_array_size(doc, views);
    if (view_count > VD_MAX_VIEWS) view_count = VD_MAX_VIEWS;
    out->view_count = view_count;
    for (int i = 0; i < view_count; i++) {
        int token = json_array_get(doc, views, i);
        VdView *view = &out->views[i];
        memset(view, 0, sizeof(*view));
        value = json_obj_get(doc, text, token, "key");
        json_string(doc, text, value, view->key, sizeof(view->key));
        value = json_obj_get(doc, text, token, "title");
        json_string(doc, text, value, view->title, sizeof(view->title));
        value = json_obj_get(doc, text, token, "sub");
        json_string(doc, text, value, view->sub, sizeof(view->sub));
        int icons = json_obj_get(doc, text, token, "icons");
        int icon_count = json_array_size(doc, icons);
        if (icon_count > 4) icon_count = 4;
        view->icon_count = icon_count;
        for (int k = 0; k < icon_count; k++) {
            value = json_array_get(doc, icons, k);
            json_string(doc, text, value, view->icons[k], sizeof(view->icons[k]));
        }
        int icon_names = json_obj_get(doc, text, token, "iconNames");
        int name_count = json_array_size(doc, icon_names);
        if (name_count > icon_count) name_count = icon_count;
        for (int k = 0; k < name_count; k++) {
            value = json_array_get(doc, icon_names, k);
            json_string(doc, text, value, view->icon_names[k], sizeof(view->icon_names[k]));
        }
        value = json_obj_get(doc, text, token, "iconMissing");
        view->icon_missing = json_int(doc, text, value, 0);
        int rows = json_obj_get(doc, text, token, "rows");
        int row_count = json_array_size(doc, rows);
        if (row_count > VD_MAX_ROWS) row_count = VD_MAX_ROWS;
        view->row_count = row_count;
        for (int r = 0; r < row_count; r++) {
            parse_row(doc, text, json_array_get(doc, rows, r), &view->rows[r]);
        }
    }

    out->ready = 1;
    return 1;
}
