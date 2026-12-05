#include "icons.h"

#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <psp2/io/fcntl.h>
#include <psp2/io/stat.h>
#include <psp2/io/dirent.h>

#include "http.h"
#include "util.h"

#define ICON_DIR "ux0:data/vitadeck/icons"

static int valid_hash(const char *hash) {
    if (!hash || !*hash) return 0;
    size_t length = strlen(hash);
    if (length > 20) return 0;
    for (size_t i = 0; i < length; i++) {
        if (hash[i] < '0' || hash[i] > '9') return 0;
    }
    return 1;
}

static SceInt64 icon_time_key(const SceIoStat *stat) {
    const SceDateTime *d = &stat->st_mtime;
    return (((((SceInt64)d->year * 13 + d->month) * 32 + d->day) * 24 + d->hour) * 60 + d->minute) * 60 + d->second;
}

static void prune_icons(int keep) {
    SceUID dir = sceIoDopen(ICON_DIR);
    if (dir < 0) return;
    char names[160][32];
    SceInt64 times[160];
    int count = 0;
    SceIoDirent entry;
    while (count < 160) {
        memset(&entry, 0, sizeof(entry));
        if (sceIoDread(dir, &entry) <= 0) break;
        if (entry.d_name[0] == '.' || !strstr(entry.d_name, ".png")) continue;
        vd_copy(names[count], sizeof(names[count]), entry.d_name);
        times[count] = icon_time_key(&entry.d_stat);
        count++;
    }
    sceIoDclose(dir);
    while (count > keep) {
        int oldest = 0;
        for (int i = 1; i < count; i++) {
            if (times[i] < times[oldest]) oldest = i;
        }
        char path[128];
        snprintf(path, sizeof(path), ICON_DIR "/%s", names[oldest]);
        sceIoRemove(path);
        for (int i = oldest; i < count - 1; i++) {
            vd_copy(names[i], sizeof(names[i]), names[i + 1]);
            times[i] = times[i + 1];
        }
        count--;
    }
}

int vd_icon_ensure(const VdSettings *settings, const char *icon) {
    if (!settings || !icon || strncmp(icon, "item:", 5) != 0) return 0;
    const char *hash = icon + 5;
    if (!valid_hash(hash)) return 0;

    sceIoMkdir(ICON_DIR, 0777);
    char path[96];
    snprintf(path, sizeof(path), ICON_DIR "/%s.png", hash);
    int fd = sceIoOpen(path, SCE_O_RDONLY, 0);
    if (fd >= 0) {
        sceIoClose(fd);
        return 1;
    }

    char api_path[96];
    snprintf(api_path, sizeof(api_path), "/api/icon?hash=%s", hash);
    char *buffer = malloc(VD_HTTP_BODY_MAX);
    if (!buffer) return 0;
    size_t length = 0;
    int code = vd_http_request_binary(settings, "GET", api_path, buffer, VD_HTTP_BODY_MAX,
                                      &length, 4000);
    int ok = 0;
    if (code == 200 && length > 8 &&
        (unsigned char)buffer[0] == 0x89 && buffer[1] == 'P' && buffer[2] == 'N' && buffer[3] == 'G') {
        char temp[104];
        snprintf(temp, sizeof(temp), ICON_DIR "/%s.tmp", hash);
        int out = sceIoOpen(temp, SCE_O_WRONLY | SCE_O_CREAT | SCE_O_TRUNC, 0777);
        if (out >= 0) {
            int written = sceIoWrite(out, buffer, (SceSize)length);
            sceIoClose(out);
            if (written == (int)length) {
                sceIoRemove(path);
                if (sceIoRename(temp, path) == 0) {
                    vd_log("icon cached hash=%s bytes=%d", hash, (int)length);
                    prune_icons(120);
                    ok = 1;
                }
            }
            if (!ok) sceIoRemove(temp);
        }
    } else {
        vd_log("icon fetch failed hash=%s code=%d len=%d", hash, code, (int)length);
    }
    free(buffer);
    return ok;
}
