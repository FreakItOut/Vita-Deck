#include "qr.h"

#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <psp2/camera.h>
#include <psp2/kernel/sysmem.h>
#include <psp2/kernel/threadmgr.h>
#include <psp2/sysmodule.h>

#include "quirc/quirc.h"
#include "util.h"

#define QR_WIDTH 320
#define QR_HEIGHT 240

static int copy_param(const char *payload, const char *key, char *out, size_t out_size) {
    if (!payload || !key || !out || out_size == 0) return 0;
    char needle[24];
    snprintf(needle, sizeof(needle), "%s=", key);
    const char *start = strstr(payload, needle);
    if (!start) return 0;
    start += strlen(needle);
    size_t length = 0;
    while (start[length] && start[length] != '&' && start[length] != '\n' && length + 1 < out_size) {
        out[length] = start[length];
        length++;
    }
    out[length] = '\0';
    return length > 0;
}

static int parse_pair_payload(const char *payload, VdSettings *settings) {
    if (!payload || !settings) return 0;
    if (!strstr(payload, "vitadeck://pair")) return 0;
    char host[64];
    char port_text[12];
    char pin[16];
    if (!copy_param(payload, "host", host, sizeof(host))) return 0;
    if (!copy_param(payload, "port", port_text, sizeof(port_text))) return 0;
    if (!copy_param(payload, "pin", pin, sizeof(pin))) return 0;
    int port = vd_parse_int(port_text, 0);
    if (port < 1024 || port > 65535) return 0;
    if (strlen(pin) < 4 || strlen(pin) > 8) return 0;
    vd_copy(settings->ip, sizeof(settings->ip), host);
    settings->port = port;
    vd_copy(settings->pin, sizeof(settings->pin), pin);
    settings->device_id[0] = '\0';
    settings->device_token[0] = '\0';
    vd_log("qr pair host=%.32s port=%d", host, port);
    return 1;
}

static SceUID qr_block = -1;
static void *qr_base = NULL;

void vd_qr_init(void) {
    if (qr_block >= 0) return;
    qr_block = sceKernelAllocMemBlock("vd_camera", SCE_KERNEL_MEMBLOCK_TYPE_USER_CDRAM_RW,
                                      262144, NULL);
    if (qr_block < 0) {
        vd_log("qr camera reserve failed=0x%08X", (unsigned int)qr_block);
        return;
    }
    if (sceKernelGetMemBlockBase(qr_block, &qr_base) < 0) qr_base = NULL;
}

void vd_qr_shutdown(void) {
    if (qr_block >= 0) {
        sceKernelFreeMemBlock(qr_block);
        qr_block = -1;
        qr_base = NULL;
    }
}

int vd_qr_scan_pair(VdSettings *settings, int timeout_ms) {
    return vd_qr_scan_pair_preview(settings, timeout_ms, NULL);
}

int vd_qr_scan_pair_preview(VdSettings *settings, int timeout_ms, VdQrPreview preview) {
    if (!settings) return 0;
    if (qr_block < 0 || !qr_base) vd_qr_init();
    if (qr_block < 0 || !qr_base) return 0;
    void *base = qr_base;
    SceCameraInfo info;
    memset(&info, 0, sizeof(info));
    info.size = sizeof(info);
    info.format = SCE_CAMERA_FORMAT_YUV422_PLANE;
    info.resolution = SCE_CAMERA_RESOLUTION_320_240;
    info.framerate = SCE_CAMERA_FRAMERATE_15_FPS;
    info.sizeIBase = QR_WIDTH * QR_HEIGHT * 2;
    info.pIBase = base;
    info.pitch = 0;
    int rc = sceCameraOpen(SCE_CAMERA_DEVICE_FRONT, &info);
    if (rc < 0) {
        vd_log("qr camera open failed=0x%08X", (unsigned int)rc);
        return 0;
    }
    if (sceCameraStart(SCE_CAMERA_DEVICE_FRONT) < 0) {
        sceCameraClose(SCE_CAMERA_DEVICE_FRONT);
        return 0;
    }

    struct quirc *decoder = quirc_new();
    if (!decoder || quirc_resize(decoder, QR_WIDTH, QR_HEIGHT) < 0) {
        if (decoder) quirc_destroy(decoder);
        sceCameraStop(SCE_CAMERA_DEVICE_FRONT);
        sceCameraClose(SCE_CAMERA_DEVICE_FRONT);
        return 0;
    }

    vd_log("qr scan start");
    int found = 0;
    uint64_t deadline = vd_time_ms() + (uint64_t)(timeout_ms > 0 ? timeout_ms : 20000);
    while (!found && vd_time_ms() < deadline) {
        SceCameraRead read;
        memset(&read, 0, sizeof(read));
        read.size = sizeof(read);
        read.mode = 0;
        if (sceCameraRead(SCE_CAMERA_DEVICE_FRONT, &read) < 0) break;
        int width = 0;
        int height = 0;
        unsigned char *image = quirc_begin(decoder, &width, &height);
        if (image && width == QR_WIDTH && height == QR_HEIGHT) {
            memcpy(image, base, (size_t)(width * height));
            if (preview && preview(image, width, height)) break;
            quirc_end(decoder);
            int count = quirc_count(decoder);
            for (int i = 0; i < count && !found; i++) {
                struct quirc_code code;
                struct quirc_data data;
                quirc_extract(decoder, i, &code);
                if (quirc_decode(&code, &data) == QUIRC_SUCCESS) {
                    if (parse_pair_payload((const char *)data.payload, settings)) found = 1;
                }
            }
        }
        if (!found) sceKernelDelayThread(80000);
    }
    quirc_destroy(decoder);
    sceCameraStop(SCE_CAMERA_DEVICE_FRONT);
    sceCameraClose(SCE_CAMERA_DEVICE_FRONT);
    vd_log("qr scan done found=%d", found);
    return found;
}
