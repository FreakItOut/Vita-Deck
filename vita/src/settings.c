#include "settings.h"

#include <stdio.h>
#include <string.h>
#include <psp2/io/fcntl.h>
#include <psp2/io/stat.h>
#include <psp2/kernel/openpsid.h>

#include "util.h"

#define VD_DATA_DIR "ux0:data/vitadeck"
#define VD_SETTINGS_FILE "ux0:data/vitadeck/settings.txt"
#define VD_PROFILE_FILE "ux0:data/vitadeck/profile.txt"
#define VD_CACHE_FILE "ux0:data/vitadeck/deck.json"
#define VD_CACHE_MAX VD_DECK_CACHE_MAX
#define VD_STATUS_FILE "ux0:data/vitadeck/status.json"
#define VD_STATUS_MAX VD_STATUS_CACHE_MAX

static int active_profile(void) {
    int fd = sceIoOpen(VD_PROFILE_FILE, SCE_O_RDONLY, 0);
    if (fd < 0) return 1;
    char buffer[16];
    int length = sceIoRead(fd, buffer, sizeof(buffer) - 1);
    sceIoClose(fd);
    if (length <= 0) return 1;
    buffer[length] = '\0';
    int profile = vd_parse_int(buffer, 1);
    return vd_clamp(profile, 1, 3);
}

static void settings_path(int profile, char *out, size_t out_size) {
    if (!out || out_size == 0) return;
    if (profile <= 1) {
        vd_copy(out, out_size, VD_SETTINGS_FILE);
    } else {
        snprintf(out, out_size, "ux0:data/vitadeck/settings-%d.txt", profile);
    }
}

int vd_settings_profile_exists(int profile) {
    char file[64];
    settings_path(profile, file, sizeof(file));
    int fd = sceIoOpen(file, SCE_O_RDONLY, 0);
    if (fd >= 0) {
        sceIoClose(fd);
        return 1;
    }
    return 0;
}

int vd_settings_switch_profile(VdSettings *settings, int delta) {    if (!settings) return 0;
    int next = settings->profile + (delta >= 0 ? 1 : -1);
    if (next > 3) next = 1;
    if (next < 1) next = 3;
    int fd = sceIoOpen(VD_PROFILE_FILE, SCE_O_WRONLY | SCE_O_CREAT | SCE_O_TRUNC, 0777);
    if (fd >= 0) {
        char buffer[8];
        int length = snprintf(buffer, sizeof(buffer), "%d\n", next);
        if (length > 0) sceIoWrite(fd, buffer, (SceSize)length);
        sceIoClose(fd);
    }
    VdSettings loaded;
    if (vd_settings_load(&loaded)) {
        loaded.profile = next;
        *settings = loaded;
        return 1;
    }
    vd_settings_defaults(settings);
    settings->profile = next;
    return 1;
}

void vd_settings_defaults(VdSettings *settings) {
    if (!settings) return;
    memset(settings, 0, sizeof(*settings));
    settings->port = 7374;
    settings->profile = 1;
    settings->font_scale = 100;
    settings->language = 0;
    settings->oled_mode = 2;
    settings->swipe_pages = 1;
    settings->hold_confirm = 0;
}

int vd_settings_load(VdSettings *settings) {
    if (!settings) return 0;
    vd_settings_defaults(settings);
    settings->profile = active_profile();
    char file[64];
    settings_path(settings->profile, file, sizeof(file));
    int fd = sceIoOpen(file, SCE_O_RDONLY, 0);
    if (fd < 0) return 0;
    char buffer[512];
    int length = sceIoRead(fd, buffer, sizeof(buffer) - 1);
    sceIoClose(fd);
    if (length <= 0) return 0;
    buffer[length] = '\0';

    char *line = buffer;
    while (line && *line) {
        char *next = strchr(line, '\n');
        if (next) *next = '\0';
        vd_trim(line);
        if (vd_starts_with(line, "ip=")) {
            vd_copy(settings->ip, sizeof(settings->ip), line + 3);
        } else if (vd_starts_with(line, "port=")) {
            int port = vd_parse_int(line + 5, 7374);
            if (port >= 1024 && port <= 65535) settings->port = port;
        } else if (vd_starts_with(line, "pin=")) {
            vd_copy(settings->pin, sizeof(settings->pin), line + 4);
        } else if (vd_starts_with(line, "device_id=")) {
            vd_copy(settings->device_id, sizeof(settings->device_id), line + 10);
        } else if (vd_starts_with(line, "device_token=")) {
            vd_copy(settings->device_token, sizeof(settings->device_token), line + 13);
        } else if (vd_starts_with(line, "console_id=")) {
            vd_copy(settings->console_id, sizeof(settings->console_id), line + 11);
        } else if (vd_starts_with(line, "mac=")) {
            vd_copy(settings->server_mac, sizeof(settings->server_mac), line + 4);
        } else if (vd_starts_with(line, "name=")) {
            vd_copy(settings->profile_name, sizeof(settings->profile_name), line + 5);
        } else if (vd_starts_with(line, "font_scale=")) {
            int scale = vd_parse_int(line + 11, 100);
            settings->font_scale = vd_clamp(scale, 100, 150);
        } else if (vd_starts_with(line, "language=")) {
            settings->language = vd_starts_with(line + 9, "en") ? 1 : 0;
        } else if (vd_starts_with(line, "notice_mute=")) {
            settings->notice_mute = vd_clamp(vd_parse_int(line + 12, 0), 0, 127);
        } else if (vd_starts_with(line, "contrast=")) {
            settings->contrast = vd_parse_int(line + 9, 0) ? 1 : 0;
        } else if (vd_starts_with(line, "palette=")) {
            settings->palette = vd_clamp(vd_parse_int(line + 8, 0), 0, 4);
        } else if (vd_starts_with(line, "rear_mode=")) {
            settings->rear_mode = vd_clamp(vd_parse_int(line + 10, 0), 0, 3);
        } else if (vd_starts_with(line, "quiet_mode=")) {
            settings->quiet_mode = vd_clamp(vd_parse_int(line + 11, 0), 0, 3);
        } else if (vd_starts_with(line, "oled_mode=")) {
            settings->oled_mode = vd_clamp(vd_parse_int(line + 10, 2), 0, 3);
        } else if (vd_starts_with(line, "swipe_pages=")) {
            settings->swipe_pages = vd_parse_int(line + 12, 1) ? 1 : 0;
        } else if (vd_starts_with(line, "hold_confirm=")) {
            settings->hold_confirm = vd_parse_int(line + 13, 0) ? 1 : 0;
        }
        line = next ? next + 1 : NULL;
    }
    return settings->ip[0] != '\0';
}

int vd_settings_save(const VdSettings *settings) {
    if (!settings) return 0;
    sceIoMkdir(VD_DATA_DIR, 0777);
    int profile_fd = sceIoOpen(VD_PROFILE_FILE, SCE_O_WRONLY | SCE_O_CREAT | SCE_O_TRUNC, 0777);
    if (profile_fd >= 0) {
        char profile_text[8];
        int profile_length = snprintf(profile_text, sizeof(profile_text), "%d\n",
                                      settings->profile >= 1 && settings->profile <= 3 ? settings->profile : 1);
        if (profile_length > 0) sceIoWrite(profile_fd, profile_text, (SceSize)profile_length);
        sceIoClose(profile_fd);
    }
    char file[64];
    settings_path(settings->profile, file, sizeof(file));
    int fd = sceIoOpen(file, SCE_O_WRONLY | SCE_O_CREAT | SCE_O_TRUNC, 0777);
    if (fd < 0) return 0;
    char buffer[512];
    int length = snprintf(buffer, sizeof(buffer), "ip=%s\nport=%d\npin=%s\nname=%s\n",
                          settings->ip, settings->port, settings->pin, settings->profile_name);
    if (settings->device_id[0] && settings->device_token[0]) {
        int extra = snprintf(buffer + length, sizeof(buffer) - (size_t)length,
                             "device_id=%s\ndevice_token=%s\n",
                             settings->device_id, settings->device_token);
        if (extra > 0) length += extra;
    }
    if (settings->console_id[0] && (size_t)length < sizeof(buffer)) {
        int extra = snprintf(buffer + length, sizeof(buffer) - (size_t)length,
                             "console_id=%s\n", settings->console_id);
        if (extra > 0) length += extra;
    }
    if (settings->server_mac[0] && (size_t)length < sizeof(buffer)) {
        int extra = snprintf(buffer + length, sizeof(buffer) - (size_t)length,
                             "mac=%s\n", settings->server_mac);
        if (extra > 0) length += extra;
    }
    if ((size_t)length < sizeof(buffer)) {
        int extra = snprintf(buffer + length, sizeof(buffer) - (size_t)length,
                             "font_scale=%d\n", settings->font_scale >= 100 ? settings->font_scale : 100);
        if (extra > 0) length += extra;
    }
    if ((size_t)length < sizeof(buffer)) {
        int extra = snprintf(buffer + length, sizeof(buffer) - (size_t)length,
                             "language=%s\n", settings->language == 1 ? "en" : "de");
        if (extra > 0) length += extra;
    }
    if ((size_t)length < sizeof(buffer)) {
        int extra = snprintf(buffer + length, sizeof(buffer) - (size_t)length,
                             "notice_mute=%d\n", settings->notice_mute);
        if (extra > 0) length += extra;
    }
    if ((size_t)length < sizeof(buffer)) {
        int extra = snprintf(buffer + length, sizeof(buffer) - (size_t)length,
                             "contrast=%d\npalette=%d\nrear_mode=%d\nquiet_mode=%d\noled_mode=%d\n",
                             settings->contrast, settings->palette, settings->rear_mode,
                             settings->quiet_mode, settings->oled_mode);
        if (extra > 0) length += extra;
    }
    if ((size_t)length < sizeof(buffer)) {
        int extra = snprintf(buffer + length, sizeof(buffer) - (size_t)length,
                             "swipe_pages=%d\nhold_confirm=%d\n",
                             settings->swipe_pages ? 1 : 0, settings->hold_confirm ? 1 : 0);
        if (extra > 0) length += extra;
    }
    int written = length > 0 ? sceIoWrite(fd, buffer, (SceSize)length) : -1;
    sceIoClose(fd);
    return written == length;
}

int vd_console_id(char *out, size_t out_size) {
    if (!out || out_size < 33) return 0;
    out[0] = '\0';
    SceKernelOpenPsId id;
    memset(&id, 0, sizeof(id));
    if (sceKernelGetOpenPsId(&id) < 0) return 0;
    for (int i = 0; i < 16; i++) {
        snprintf(out + i * 2, out_size - (size_t)(i * 2), "%02x", (unsigned char)id.id[i]);
    }
    return 1;
}

int vd_deck_cache_load(char *out, size_t out_size) {
    if (!out || out_size < 2) return 0;
    out[0] = '\0';
    int fd = sceIoOpen(VD_CACHE_FILE, SCE_O_RDONLY, 0);
    if (fd < 0) return 0;
    int length = sceIoRead(fd, out, (SceSize)(out_size - 1));
    sceIoClose(fd);
    if (length <= 0) return 0;
    out[length] = '\0';
    return length;
}

int vd_deck_cache_save(const char *json) {
    if (!json) return 0;
    size_t length = strlen(json);
    if (length == 0 || length >= VD_CACHE_MAX) return 0;
    sceIoMkdir(VD_DATA_DIR, 0777);
    int fd = sceIoOpen(VD_CACHE_FILE, SCE_O_WRONLY | SCE_O_CREAT | SCE_O_TRUNC, 0777);
    if (fd < 0) return 0;
    int written = sceIoWrite(fd, json, (SceSize)length);
    sceIoClose(fd);
    return written == (int)length;
}

int vd_deck_cache_clear(void) {
    return sceIoRemove(VD_CACHE_FILE) >= 0;
}

int vd_status_cache_load(char *out, size_t out_size) {
    if (!out || out_size < 2) return 0;
    out[0] = '\0';
    int fd = sceIoOpen(VD_STATUS_FILE, SCE_O_RDONLY, 0);
    if (fd < 0) return 0;
    int length = sceIoRead(fd, out, (SceSize)(out_size - 1));
    sceIoClose(fd);
    if (length <= 0) return 0;
    out[length] = '\0';
    return length;
}

int vd_status_cache_save(const char *json) {
    if (!json) return 0;
    size_t length = strlen(json);
    if (length == 0 || length >= VD_STATUS_MAX) return 0;
    sceIoMkdir(VD_DATA_DIR, 0777);
    int fd = sceIoOpen(VD_STATUS_FILE, SCE_O_WRONLY | SCE_O_CREAT | SCE_O_TRUNC, 0777);
    if (fd < 0) return 0;
    int written = sceIoWrite(fd, json, (SceSize)length);
    sceIoClose(fd);
    return written == (int)length;
}
