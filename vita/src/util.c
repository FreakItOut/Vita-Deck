#include "util.h"

#include <ctype.h>
#include <stdarg.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#ifdef VD_HOST_TEST
#include <windows.h>
#else
#include <psp2/kernel/processmgr.h>
#include <psp2/kernel/sysmem.h>
#include <psp2/io/fcntl.h>
#include <psp2/io/stat.h>
#endif

void vd_copy(char *dst, size_t size, const char *src) {
    if (!dst || size == 0) return;
    if (!src) {
        dst[0] = '\0';
        return;
    }
    size_t len = strlen(src);
    if (len >= size) {
        len = size - 1;
        while (len > 0 && ((unsigned char)src[len] & 0xC0) == 0x80) len--;
    }
    memcpy(dst, src, len);
    dst[len] = '\0';
}

void vd_copy_len(char *dst, size_t size, const char *src, int len) {
    if (!dst || size == 0) return;
    if (!src || len <= 0) {
        dst[0] = '\0';
        return;
    }
    size_t max = (size_t)len;
    if (max >= size) max = size - 1;
    while (max > 0 && ((unsigned char)src[max] & 0xC0) == 0x80) max--;
    memcpy(dst, src, max);
    dst[max] = '\0';
}

int vd_clamp(int value, int min, int max) {
    if (value < min) return min;
    if (value > max) return max;
    return value;
}

static int hex_value(char c) {
    if (c >= '0' && c <= '9') return c - '0';
    if (c >= 'a' && c <= 'f') return c - 'a' + 10;
    if (c >= 'A' && c <= 'F') return c - 'A' + 10;
    return -1;
}

VdColor vd_color_hex(const char *hex, VdColor fallback) {
    if (!hex || hex[0] != '#' || strlen(hex) < 7) return fallback;
    int r1 = hex_value(hex[1]);
    int r2 = hex_value(hex[2]);
    int g1 = hex_value(hex[3]);
    int g2 = hex_value(hex[4]);
    int b1 = hex_value(hex[5]);
    int b2 = hex_value(hex[6]);
    if (r1 < 0 || r2 < 0 || g1 < 0 || g2 < 0 || b1 < 0 || b2 < 0) return fallback;
    VdColor color;
    color.r = (unsigned char)(r1 * 16 + r2);
    color.g = (unsigned char)(g1 * 16 + g2);
    color.b = (unsigned char)(b1 * 16 + b2);
    color.a = 255;
    return color;
}

unsigned int vd_rgba(VdColor color, int alpha) {
    if (alpha < 0) alpha = 0;
    if (alpha > 255) alpha = 255;
    unsigned int a = (unsigned int)alpha;
    return (a << 24) | ((unsigned int)color.b << 16) | ((unsigned int)color.g << 8) | (unsigned int)color.r;
}

unsigned int vd_rgba_hex(const char *hex, int alpha, unsigned int fallback) {
    VdColor color = vd_color_hex(hex, (VdColor){255, 255, 255, 255});
    if (!hex || hex[0] != '#') return fallback;
    return vd_rgba(color, alpha);
}

VdColor vd_mix(VdColor a, VdColor b, int amount) {
    if (amount < 0) amount = 0;
    if (amount > 255) amount = 255;
    VdColor result;
    result.r = (unsigned char)((a.r * (255 - amount) + b.r * amount) / 255);
    result.g = (unsigned char)((a.g * (255 - amount) + b.g * amount) / 255);
    result.b = (unsigned char)((a.b * (255 - amount) + b.b * amount) / 255);
    result.a = 255;
    return result;
}

uint64_t vd_time_ms(void) {
#ifdef VD_HOST_TEST
    return (uint64_t)GetTickCount64();
#else
    return (uint64_t)(sceKernelGetProcessTimeWide() / 1000ULL);
#endif
}

int vd_streq(const char *a, const char *b) {
    if (!a || !b) return a == b;
    return strcmp(a, b) == 0;
}

int vd_starts_with(const char *text, const char *prefix) {
    if (!text || !prefix) return 0;
    size_t len = strlen(prefix);
    return strncmp(text, prefix, len) == 0;
}

void vd_trim(char *text) {
    if (!text) return;
    size_t len = strlen(text);
    while (len > 0 && (text[len - 1] == '\n' || text[len - 1] == '\r' || text[len - 1] == ' ' || text[len - 1] == '\t')) {
        text[--len] = '\0';
    }
    size_t start = 0;
    while (text[start] == ' ' || text[start] == '\t') start++;
    if (start > 0) memmove(text, text + start, len - start + 1);
}

int vd_parse_int(const char *text, int fallback) {
    if (!text || !*text) return fallback;
    char *end = NULL;
    long value = strtol(text, &end, 10);
    if (end == text) return fallback;
    return (int)value;
}

void vd_format_ago(uint64_t then_ms, char *out, size_t out_size) {
    uint64_t now = vd_time_ms();
    if (then_ms == 0 || then_ms > now) {
        vd_copy(out, out_size, "—");
        return;
    }
    uint64_t diff = (now - then_ms) / 1000;
    if (diff < 15) {
        vd_copy(out, out_size, "gerade eben");
    } else if (diff < 60) {
        snprintf(out, out_size, "vor %llu s", (unsigned long long)diff);
    } else if (diff < 3600) {
        snprintf(out, out_size, "vor %llu min", (unsigned long long)(diff / 60));
    } else if (diff < 86400) {
        snprintf(out, out_size, "vor %llu h", (unsigned long long)(diff / 3600));
    } else {
        snprintf(out, out_size, "vor %llu T", (unsigned long long)(diff / 86400));
    }
}

#ifndef VD_HOST_TEST
#define VD_LOG_DIR "ux0:data/vitadeck"
#define VD_LOG_FILE "ux0:data/vitadeck/boot.log"
#define VD_LOG_PREV "ux0:data/vitadeck/boot-prev.log"
#define VD_LOG_PART1 "ux0:data/vitadeck/boot-part1.log"
#define VD_PHASE_FILE "ux0:data/vitadeck/phase.txt"
#define VD_UI_PHASE_FILE "ux0:data/vitadeck/ui-phase.txt"
#define VD_CRASH_FILE "ux0:data/vitadeck/crash-info.txt"
#define VD_SESSION_FLAG "ux0:data/vitadeck/session.flag"
#define VD_LOG_LIMIT (256 * 1024)
#define VD_PHASE_INTERVAL_MS 200ULL

/* Einmal pro Sitzung: beim ersten Kuerzen den Sitzungsanfang retten. */
static int log_part_written = 0;

/* Letzte gemeldete Phase; wird gedrosselt auf phase.txt geschrieben. */
static int phase_valid = 0;
static int phase_pending = 0;
static uint64_t phase_last_write = 0;
static char phase_name[40];
static char phase_extra[120];
static int phase_page = 0;
static char phase_mode[20] = "boot";
static int phase_free = 0;
static int phase_max_block = 0;

static int copy_file(const char *source, const char *target) {
    int in = sceIoOpen(source, SCE_O_RDONLY, 0);
    if (in < 0) return 0;
    int out = sceIoOpen(target, SCE_O_WRONLY | SCE_O_CREAT | SCE_O_TRUNC, 0777);
    if (out < 0) {
        sceIoClose(in);
        return 0;
    }
    char buffer[2048];
    int read;
    while ((read = sceIoRead(in, buffer, sizeof(buffer))) > 0) {
        sceIoWrite(out, buffer, (SceSize)read);
    }
    int ok = sceIoClose(out) >= 0;
    sceIoClose(in);
    return ok;
}

static int read_phase_file(char *out, size_t out_size) {
    if (!out || out_size < 2) return 0;
    out[0] = '\0';
    int fd = sceIoOpen(VD_PHASE_FILE, SCE_O_RDONLY, 0);
    if (fd < 0) return 0;
    int length = (int)sceIoRead(fd, out, (SceSize)(out_size - 1));
    sceIoClose(fd);
    if (length <= 0) return 0;
    out[length] = '\0';
    while (length > 0 && (out[length - 1] == '\n' || out[length - 1] == '\r')) {
        out[--length] = '\0';
    }
    return length > 0;
}

static void append_line(const char *path, const char *line) {
    if (!path || !line || !line[0]) return;
    int fd = sceIoOpen(path, SCE_O_WRONLY | SCE_O_CREAT | SCE_O_APPEND, 0777);
    if (fd < 0) return;
    sceIoWrite(fd, line, (SceSize)strlen(line));
    sceIoClose(fd);
}

static void phase_memory(void) {
    /* sceKernelTotalFreeMemSize()/sceKernelMaxFreeMemSize() sind in dieser
     * VitaSDK-Version nicht deklariert. Ersatz: freier User-Speicher; der
     * groesste zusammenhaengende Block bleibt 0 (Fallback laut Vorgabe). */
    SceKernelFreeMemorySizeInfo info;
    memset(&info, 0, sizeof(info));
    info.size = (int)sizeof(info);
    if (sceKernelGetFreeMemorySize(&info) == 0) {
        phase_free = info.size_user;
    } else {
        phase_free = 0;
    }
    phase_max_block = 0;
}

static void phase_write(const char *name, const char *extra) {
    uint64_t now = vd_time_ms();
    phase_memory();
    char line[256];
    int length;
    if (extra && extra[0]) {
        length = snprintf(line, sizeof(line),
                          "[%llu ms] %s heap=%d maxblock=%d page=%d mode=%s %s\n",
                          (unsigned long long)now, name ? name : "?", phase_free,
                          phase_max_block, phase_page, phase_mode, extra);
    } else {
        length = snprintf(line, sizeof(line),
                          "[%llu ms] %s heap=%d maxblock=%d page=%d mode=%s\n",
                          (unsigned long long)now, name ? name : "?", phase_free,
                          phase_max_block, phase_page, phase_mode);
    }
    if (length <= 0) return;
    if (length >= (int)sizeof(line)) length = (int)sizeof(line) - 1;
    int fd = sceIoOpen(VD_PHASE_FILE, SCE_O_WRONLY | SCE_O_CREAT | SCE_O_TRUNC, 0777);
    if (fd < 0) return;
    sceIoWrite(fd, line, (SceSize)length);
    sceIoClose(fd);
    phase_valid = 1;
    phase_pending = 0;
    phase_last_write = now;
}

void vd_phase_context(int page, const char *mode) {
    phase_page = page;
    if (mode && mode[0]) vd_copy(phase_mode, sizeof(phase_mode), mode);
}

void vd_phase_extra(const char *name, const char *extra) {
    if (!name || !name[0]) name = "?";
    vd_copy(phase_name, sizeof(phase_name), name);
    vd_copy(phase_extra, sizeof(phase_extra), extra ? extra : "");
    uint64_t now = vd_time_ms();
    if (!phase_valid || now - phase_last_write >= VD_PHASE_INTERVAL_MS) {
        phase_write(phase_name, phase_extra);
    } else {
        phase_pending = 1;
    }
}

void vd_phase(const char *name) {
    vd_phase_extra(name, NULL);
}

void vd_phase_now_extra(const char *name, const char *extra) {
    if (!name || !name[0]) name = "?";
    vd_copy(phase_name, sizeof(phase_name), name);
    vd_copy(phase_extra, sizeof(phase_extra), extra ? extra : "");
    phase_write(phase_name, phase_extra);
}

void vd_phase_now(const char *name) {
    vd_phase_now_extra(name, NULL);
}

void vd_phase_flush(void) {
    if (!phase_pending) return;
    uint64_t now = vd_time_ms();
    if (phase_valid && now - phase_last_write < VD_PHASE_INTERVAL_MS) return;
    phase_write(phase_name, phase_extra);
}

void vd_heap_info(int *free_bytes, int *max_block) {
    phase_memory();
    if (free_bytes) *free_bytes = phase_free;
    if (max_block) *max_block = phase_max_block;
}

void vd_ui_phase(int frame, int page, const char *mode) {
    static uint64_t last = 0;
    uint64_t now = vd_time_ms();
    if (last != 0 && now - last < 1000ULL) return;
    last = now;
    int free_bytes = 0;
    vd_heap_info(&free_bytes, NULL);
    char line[160];
    int length = snprintf(line, sizeof(line), "[%llu ms] frame=%d page=%d mode=%s heap=%d\n",
                          (unsigned long long)now, frame, page, mode ? mode : "?", free_bytes);
    if (length <= 0) return;
    if (length >= (int)sizeof(line)) length = (int)sizeof(line) - 1;
    int fd = sceIoOpen(VD_UI_PHASE_FILE, SCE_O_WRONLY | SCE_O_CREAT | SCE_O_TRUNC, 0777);
    if (fd < 0) return;
    sceIoWrite(fd, line, (SceSize)length);
    sceIoClose(fd);
}

void vd_log_init(void) {
    sceIoMkdir(VD_LOG_DIR, 0777);

    /* Phase der vorigen Sitzung zuerst lesen: sie gehoert in crash-info.txt
     * und als erste Zeile in das neue Log. */
    char prev_phase[240];
    int has_prev_phase = read_phase_file(prev_phase, sizeof(prev_phase));

    int flag = sceIoOpen(VD_SESSION_FLAG, SCE_O_RDONLY, 0);
    if (flag >= 0) {
        sceIoClose(flag);
        copy_file(VD_LOG_FILE, VD_CRASH_FILE);
        if (has_prev_phase) {
            char line[280];
            snprintf(line, sizeof(line), "\nphase-prev: %s\n", prev_phase);
            append_line(VD_CRASH_FILE, line);
        }
    }
    copy_file(VD_LOG_FILE, VD_LOG_PREV);

    int fd = sceIoOpen(VD_LOG_FILE, SCE_O_WRONLY | SCE_O_CREAT | SCE_O_TRUNC, 0777);
    if (fd >= 0) {
        const char *header = "Vita Deck boot log\n";
        sceIoWrite(fd, header, (SceSize)strlen(header));
        if (has_prev_phase) {
            char line[280];
            snprintf(line, sizeof(line), "phase-prev: %s\n", prev_phase);
            sceIoWrite(fd, line, (SceSize)strlen(line));
        }
        sceIoClose(fd);
    }
    fd = sceIoOpen(VD_SESSION_FLAG, SCE_O_WRONLY | SCE_O_CREAT | SCE_O_TRUNC, 0777);
    if (fd >= 0) {
        const char *marker = "running\n";
        sceIoWrite(fd, marker, (SceSize)strlen(marker));
        sceIoClose(fd);
    }

    /* Neue Sitzung: Phase-Zustand zuruecksetzen, damit "boot" sofort schreibt. */
    log_part_written = 0;
    phase_valid = 0;
    phase_pending = 0;
    phase_last_write = 0;
    phase_page = 0;
    vd_copy(phase_mode, sizeof(phase_mode), "boot");
    phase_name[0] = '\0';
    phase_extra[0] = '\0';
}

void vd_log_mark_clean(void) {
    /* Kein Absturz: der naechste Start soll das in phase.txt sehen. */
    vd_phase_now("clean-exit");
    sceIoRemove(VD_SESSION_FLAG);
}

void vd_log(const char *format, ...) {
    char message[512];
    int prefix = snprintf(message, sizeof(message), "[%llu ms] ",
                          (unsigned long long)vd_time_ms());
    if (prefix < 0) return;
    if (prefix > (int)sizeof(message) - 2) prefix = (int)sizeof(message) - 2;

    va_list arguments;
    va_start(arguments, format);
    vsnprintf(message + prefix, sizeof(message) - (size_t)prefix - 1, format, arguments);
    va_end(arguments);

    size_t length = strlen(message);
    if (length + 1 >= sizeof(message)) length = sizeof(message) - 2;
    message[length] = '\n';
    message[length + 1] = '\0';

    int fd = sceIoOpen(VD_LOG_FILE, SCE_O_WRONLY | SCE_O_CREAT | SCE_O_APPEND, 0777);
    if (fd < 0) return;
    SceOff size = sceIoLseek(fd, 0, SEEK_END);
    if (size > VD_LOG_LIMIT) {
        /* Der Sitzungsanfang wird einmalig gerettet, bevor gekuerzt wird.
         * Schlaegt die Kopie fehl, wird nicht gekuerzt: lieber eine
         * wachsende Datei als ein verlorener Sitzungsanfang. */
        if (!log_part_written) {
            log_part_written = copy_file(VD_LOG_FILE, VD_LOG_PART1);
        }
        if (log_part_written) {
            sceIoClose(fd);
            fd = sceIoOpen(VD_LOG_FILE, SCE_O_WRONLY | SCE_O_CREAT | SCE_O_TRUNC, 0777);
            if (fd < 0) return;
            const char *marker = "--- Log gekuerzt ---\n";
            sceIoWrite(fd, marker, (SceSize)strlen(marker));
        }
    }
    sceIoWrite(fd, message, (SceSize)(length + 1));
    sceIoClose(fd);
}
#else
void vd_phase(const char *name) { (void)name; }
void vd_phase_extra(const char *name, const char *extra) { (void)name; (void)extra; }
void vd_phase_now(const char *name) { (void)name; }
void vd_phase_now_extra(const char *name, const char *extra) { (void)name; (void)extra; }
void vd_phase_context(int page, const char *mode) { (void)page; (void)mode; }
void vd_phase_flush(void) {}
void vd_ui_phase(int frame, int page, const char *mode) { (void)frame; (void)page; (void)mode; }
void vd_heap_info(int *free_bytes, int *max_block) {
    if (free_bytes) *free_bytes = 0;
    if (max_block) *max_block = 0;
}
void vd_log_init(void) {}
void vd_log_mark_clean(void) {}
void vd_log(const char *format, ...) {
    (void)format;
}
#endif
