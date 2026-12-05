#include "http.h"

#include <ctype.h>
#include <errno.h>
#include <fcntl.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <time.h>
#include <unistd.h>
#include <sys/select.h>
#include <sys/socket.h>
#include <netinet/in.h>
#include <arpa/inet.h>

#include <psp2/net/net.h>
#include <psp2/net/netctl.h>
#include <psp2/io/fcntl.h>
#include <psp2/sysmodule.h>
#include <psp2/kernel/threadmgr.h>

#include "util.h"
#include "sha256.h"
#include "settings.h"
#include "version.h"

#define DISCOVERY_PORT 7375
#define CONNECT_TIMEOUT_MS 3500
#define NET_MEMORY_SIZE (1024 * 1024)

static char net_memory[NET_MEMORY_SIZE] __attribute__((aligned(16)));
static void close_keepalive(void);

/* Der Worker-Watchdog laeuft in einem eigenen Thread und schliesst diesen
 * Socket hart, wenn ein Status-/Config-Request laenger als 12 s blockiert.
 * http_current_fd wird nur unter dem HTTP-Aufruf gesetzt; der Watchdog
 * setzt ihn vor dem Close auf -1, damit der HTTP-Thread nicht doppelt
 * schliesst. */
static volatile int http_current_fd = -1;
static volatile int http_watchdog_fired = 0;

int vd_http_current_socket(void) {
    return http_current_fd;
}

int vd_http_watchdog_close(void) {
    int fd = http_current_fd;
    if (fd < 0) return -1;
    http_current_fd = -1;
    http_watchdog_fired = 1;
    sceNetSocketClose(fd);
    return fd;
}

int vd_http_watchdog_fired(void) {
    return http_watchdog_fired;
}

void vd_http_watchdog_clear(void) {
    http_watchdog_fired = 0;
}

/* Schliesst den Socket nur, wenn der Watchdog ihn nicht schon geschlossen
 * hat (sonst koennte ein bereits wiederverwendeter fd getroffen werden). */
static void http_release_fd(int fd) {
    if (fd < 0) return;
    if (http_current_fd == fd) {
        http_current_fd = -1;
        close(fd);
    }
}

int vd_net_init(void) {
    int module = sceSysmoduleLoadModule(SCE_SYSMODULE_NET);
    vd_log("net: module=%d", module);
    SceNetInitParam param;
    param.memory = net_memory;
    param.size = sizeof(net_memory);
    param.flags = 0;
    int ret = sceNetInit(&param);
    int ctl = sceNetCtlInit();
    vd_log("net: init=0x%08X ctl=0x%08X", ret, ctl);
    return ret == 0;
}

void vd_net_shutdown(void) {
    close_keepalive();
    sceNetCtlTerm();
    sceNetTerm();
    sceSysmoduleUnloadModule(SCE_SYSMODULE_NET);
}

int vd_net_connected(void) {
    int state = 0;
    if (sceNetCtlInetGetState(&state) == 0) {
        return state == SCE_NETCTL_STATE_CONNECTED;
    }
    return 0;
}

int vd_net_ip(char *out, size_t out_size) {
    if (!out || out_size == 0) return 0;
    out[0] = '\0';
    SceNetCtlInfo info;
    memset(&info, 0, sizeof(info));
    if (sceNetCtlInetGetInfo(SCE_NETCTL_INFO_GET_IP_ADDRESS, &info) == 0) {
        vd_copy(out, out_size, info.ip_address);
        return out[0] != '\0';
    }
    return 0;
}

int vd_net_wake(const char *mac) {
    if (!mac || !mac[0]) return 0;
    unsigned char target[6];
    const char *cursor = mac;
    for (int i = 0; i < 6; i++) {
        while (*cursor && !isxdigit((unsigned char)*cursor)) cursor++;
        if (!*cursor) return 0;
        unsigned int value = 0;
        if (sscanf(cursor, "%2x", &value) != 1) return 0;
        target[i] = (unsigned char)value;
        cursor += 2;
    }
    unsigned char packet[102];
    memset(packet, 0xFF, 6);
    for (int i = 0; i < 16; i++) memcpy(packet + 6 + i * 6, target, 6);
    int fd = socket(AF_INET, SOCK_DGRAM, 0);
    if (fd < 0) return 0;
    int enabled = 1;
    setsockopt(fd, SOL_SOCKET, SO_BROADCAST, &enabled, sizeof(enabled));
    struct sockaddr_in broadcast;
    memset(&broadcast, 0, sizeof(broadcast));
    broadcast.sin_family = AF_INET;
    broadcast.sin_port = htons(9);
    broadcast.sin_addr.s_addr = INADDR_BROADCAST;
    int sent = 0;
    for (int i = 0; i < 3; i++) {
        if (sendto(fd, packet, sizeof(packet), 0, (struct sockaddr *)&broadcast, sizeof(broadcast)) > 0) sent++;
    }
    close(fd);
    return sent > 0;
}

static int wait_fd(int fd, int write_mode, int timeout_ms) {
    fd_set set;
    FD_ZERO(&set);
    FD_SET(fd, &set);
    struct timeval tv;
    tv.tv_sec = timeout_ms / 1000;
    tv.tv_usec = (timeout_ms % 1000) * 1000;
    int result;
    if (write_mode) {
        result = select(fd + 1, NULL, &set, NULL, &tv);
    } else {
        result = select(fd + 1, &set, NULL, NULL, &tv);
    }
    if (result <= 0) return 0;
    return 1;
}

static int connect_timeout(int fd, const struct sockaddr_in *address, int timeout_ms) {
    int flags = fcntl(fd, F_GETFL, 0);
    if (flags < 0 || fcntl(fd, F_SETFL, flags | O_NONBLOCK) != 0) {
        return connect(fd, (const struct sockaddr *)address, sizeof(*address));
    }
    int result = connect(fd, (const struct sockaddr *)address, sizeof(*address));
    if (result < 0 && (errno == EINPROGRESS || errno == EWOULDBLOCK)) {
        if (!wait_fd(fd, 1, timeout_ms)) {
            errno = ETIMEDOUT;
            result = -1;
        } else {
            int error = 0;
            socklen_t length = sizeof(error);
            if (getsockopt(fd, SOL_SOCKET, SO_ERROR, &error, &length) < 0 || error != 0) {
                if (error != 0) errno = error;
                result = -1;
            } else {
                result = 0;
            }
        }
    }
    fcntl(fd, F_SETFL, flags);
    return result;
}

static int send_all(int fd, const char *data, int length) {
    int sent = 0;
    while (sent < length) {
        int result = send(fd, data + sent, (size_t)(length - sent), 0);
        if (result <= 0) return -1;
        sent += result;
    }
    return 0;
}

static void set_socket_timeouts(int fd, int timeout_ms) {
    struct timeval tv;
    tv.tv_sec = timeout_ms / 1000;
    tv.tv_usec = (timeout_ms % 1000) * 1000;
    setsockopt(fd, SOL_SOCKET, SO_SNDTIMEO, &tv, sizeof(tv));
    setsockopt(fd, SOL_SOCKET, SO_RCVTIMEO, &tv, sizeof(tv));
}

static long long server_time_offset_ms = 0;
static int server_tz_offset_minutes = 0;
static int telemetry_battery = -1;
static int telemetry_charging = -1;
static int telemetry_free_mb = -1;
static int telemetry_uptime = -1;
static int telemetry_wifi = -1;

void vd_http_set_telemetry(int battery, int charging, int free_mb, int uptime_seconds, int wifi) {
    telemetry_battery = battery;
    telemetry_charging = charging;
    telemetry_free_mb = free_mb;
    telemetry_uptime = uptime_seconds;
    telemetry_wifi = wifi;
}

void vd_http_set_server_time(long long server_ms) {
    if (server_ms > 0) {
        server_time_offset_ms = server_ms - (long long)time(NULL) * 1000;
    }
}

void vd_http_set_timezone(int offset_minutes) {
    if (offset_minutes < -14 * 60) offset_minutes = -14 * 60;
    if (offset_minutes > 14 * 60) offset_minutes = 14 * 60;
    server_tz_offset_minutes = offset_minutes;
}

int vd_http_timezone(void) {
    return server_tz_offset_minutes;
}

long long vd_http_now_ms(void) {
    return (long long)time(NULL) * 1000 + server_time_offset_ms;
}

static void make_nonce(char *out, size_t out_size) {
    static unsigned int counter = 0;
    counter += 1;
    snprintf(out, out_size, "%08x%08x%08x%08x",
             (unsigned int)time(NULL), (unsigned int)vd_time_ms(), counter, (unsigned int)rand());
}

static size_t last_body_size = 0;
static int keep_fd = -1;
static char keep_ip[64];
static int keep_port = 0;
static uint64_t keep_at = 0;

static void close_keepalive(void) {
    if (keep_fd >= 0) {
        if (http_current_fd == keep_fd) http_current_fd = -1;
        close(keep_fd);
        keep_fd = -1;
    }
    keep_ip[0] = '\0';
    keep_port = 0;
}

static int vd_http_exchange_impl(const VdSettings *settings, const char *method, const char *path,
                            const void *body, size_t body_length, const char *content_type,
                            int use_auth, char *out, size_t out_size, int timeout_ms) {
    if (!settings || !method || !path || !out || out_size < 64) return -1;
    if (!settings->ip[0] || settings->port <= 0) return -1;
    if (!vd_net_connected()) return -3;
    if (timeout_ms < 1000) timeout_ms = 8000;
    if (body_length > 1536 * 1024) return -1;

    int allow_keep = strcmp(method, "GET") == 0 && body_length == 0;
    int reused = 0;
    int fd = -1;
    if (allow_keep && keep_fd >= 0 && vd_time_ms() - keep_at < 2000ULL &&
        keep_port == settings->port && strcmp(keep_ip, settings->ip) == 0) {
        fd = keep_fd;
        keep_fd = -1;
        reused = 1;
    }
    if (fd < 0) {
        fd = socket(AF_INET, SOCK_STREAM, 0);
        if (fd < 0) return -1;
    }
    http_current_fd = fd;

    struct sockaddr_in address;
    memset(&address, 0, sizeof(address));
    address.sin_family = AF_INET;
    address.sin_port = htons((unsigned short)settings->port);
    address.sin_addr.s_addr = inet_addr(settings->ip);
    if (address.sin_addr.s_addr == INADDR_NONE) {
        http_release_fd(fd);
        return -1;
    }
    if (!reused && connect_timeout(fd, &address, CONNECT_TIMEOUT_MS) < 0) {
        http_release_fd(fd);
        return -1;
    }
    if (!reused) set_socket_timeouts(fd, timeout_ms > 5000 ? timeout_ms : 5000);

    char body_hash[65] = "";
    char device_headers[768] = "";
    if (body_length > 0) {
        vd_sha256_hex(body, body_length, body_hash);
    } else {
        vd_sha256_hex("", 0, body_hash);
    }
    if (use_auth && settings->device_id[0] && settings->device_token[0]) {
        char nonce[40];
        char signature[65];
        char payload[1024];
        make_nonce(nonce, sizeof(nonce));
        long long now = vd_http_now_ms();
        snprintf(payload, sizeof(payload), "%s\n%s\n%s\n%lld\n%s",
                 method, path, nonce, now, body_hash);
        vd_hmac_sha256_hex(settings->device_token, strlen(settings->device_token),
                           payload, strlen(payload), signature);
        snprintf(device_headers, sizeof(device_headers),
                 "X-Vita-Device: %s\r\n"
                 "X-Vita-Console: %s\r\n"
                 "X-Vita-Nonce: %s\r\n"
                 "X-Vita-Time: %lld\r\n"
                 "X-Vita-Signature: %s\r\n",
                 settings->device_id, settings->console_id, nonce, now, signature);
    } else if (use_auth && settings->pin[0]) {
        snprintf(device_headers, sizeof(device_headers),
                 "X-VitaDeck-Pin: %s\r\n", settings->pin);
    }

    char telemetry_headers[256];
    telemetry_headers[0] = '\0';
    if (telemetry_battery >= 0) {
        snprintf(telemetry_headers + strlen(telemetry_headers),
                 sizeof(telemetry_headers) - strlen(telemetry_headers),
                 "X-Vita-Battery: %d\r\n"
                 "X-Vita-Charging: %d\r\n"
                 "X-Vita-FreeRam: %d\r\n"
                 "X-Vita-Uptime: %d\r\n"
                 "X-Vita-Wifi: %d\r\n",
                 telemetry_battery, telemetry_charging, telemetry_free_mb, telemetry_uptime, telemetry_wifi);
    }

    char header[2560];
    int header_length;
    if (body_length > 0) {
        header_length = snprintf(header, sizeof(header),
            "%s %s HTTP/1.1\r\n"
            "Host: %s:%d\r\n"
            "Accept: application/json\r\n"
            "Content-Type: %s\r\n"
            "Content-Length: %u\r\n"
            "Connection: close\r\n"
            "X-Vita-Deck: 1\r\n"
            "X-VitaDeck-Client: PS Vita\r\n"
            "X-VitaDeck-Version: %s\r\n"
            "%s"
            "%s"
            "\r\n",
            method, path, settings->ip, settings->port,
            content_type ? content_type : "application/json",
            (unsigned int)body_length, VD_APP_VERSION, telemetry_headers, device_headers);
    } else {
        header_length = snprintf(header, sizeof(header),
            "%s %s HTTP/1.1\r\n"
            "Host: %s:%d\r\n"
            "Accept: application/json\r\n"
            "Connection: keep-alive\r\n"
            "X-Vita-Deck: 1\r\n"
            "X-VitaDeck-Client: PS Vita\r\n"
            "X-VitaDeck-Version: %s\r\n"
            "%s"
            "%s"
            "\r\n",
            method, path, settings->ip, settings->port, VD_APP_VERSION, telemetry_headers, device_headers);
    }
    if (header_length <= 0 || header_length >= (int)sizeof(header)) {
        http_release_fd(fd);
        return -1;
    }
    if (send_all(fd, header, header_length) != 0 ||
        (body_length > 0 && send_all(fd, (const char *)body, (int)body_length) != 0)) {
        http_release_fd(fd);
        return -1;
    }
    if (strstr(path, "/api/status")) vd_phase_now("worker-status-recv");
    if (strstr(path, "/api/config")) vd_phase_now("worker-config-recv");

    size_t used = 0;
    int header_end = -1;
    long content_length = -1;
    int server_close = 0;
    uint64_t deadline = vd_time_ms() + (uint64_t)timeout_ms;
    while (used + 1 < out_size) {
        if (vd_time_ms() > deadline) break;
        if (!wait_fd(fd, 0, 600)) continue;
        int result = recv(fd, out + used, out_size - used - 1, 0);
        if (result <= 0) break;
        used += (size_t)result;
        out[used] = '\0';

        if (header_end < 0) {
            char *marker = strstr(out, "\r\n\r\n");
            if (marker) {
                header_end = (int)(marker - out) + 4;
                const char *length_header = strstr(out, "Content-Length:");
                if (!length_header) length_header = strstr(out, "content-length:");
                if (length_header && length_header < marker) {
                    content_length = strtol(length_header + 15, NULL, 10);
                }
                if (strstr(out, "Connection: close") || strstr(out, "connection: close")) {
                    server_close = 1;
                }
            }
        }
        if (header_end >= 0 && content_length >= 0) {
            if (used >= (size_t)header_end + (size_t)content_length) break;
        }
    }
    if (used == 0) {
        http_release_fd(fd);
        return -2;
    }
    if (header_end < 0) {
        http_release_fd(fd);
        return -2;
    }

    int status = 0;
    if (strncmp(out, "HTTP/", 5) == 0) {
        char *space = strchr(out, ' ');
        if (space) status = (int)strtol(space + 1, NULL, 10);
    }

    size_t body_size = used - (size_t)header_end;
    memmove(out, out + header_end, body_size);
    out[body_size] = '\0';
    last_body_size = body_size;
    if (allow_keep && !server_close && content_length >= 0 && body_size == (size_t)content_length) {
        keep_fd = fd;
        keep_at = vd_time_ms();
        vd_copy(keep_ip, sizeof(keep_ip), settings->ip);
        keep_port = settings->port;
        http_current_fd = -1;
    } else {
        http_release_fd(fd);
    }
    return status > 0 ? status : -2;
}

static int vd_http_exchange(const VdSettings *settings, const char *method, const char *path,
                            const void *body, size_t body_length, const char *content_type,
                            int use_auth, char *out, size_t out_size, int timeout_ms) {
    /* Uploads und Status duerfen sich nicht gegenseitig blockieren: jeder
     * Aufruf nutzt eine eigene Verbindung; Keep-Alive wird nur fuer GET genutzt. */
    return vd_http_exchange_impl(settings, method, path, body, body_length, content_type,
                                 use_auth, out, out_size, timeout_ms);
}

int vd_http_request(const VdSettings *settings, const char *method, const char *path,
                    const char *body, char *out, size_t out_size, int timeout_ms) {
    size_t body_length = body ? strlen(body) : 0;
    return vd_http_exchange(settings, method, path, body, body_length,
                            body_length ? "application/json" : NULL, 1,
                            out, out_size, timeout_ms);
}

int vd_http_request_binary(const VdSettings *settings, const char *method, const char *path,
                           char *out, size_t out_size, size_t *out_length, int timeout_ms) {
    int code = vd_http_exchange(settings, method, path, NULL, 0, NULL, 1,
                                out, out_size, timeout_ms);
    if (out_length) *out_length = last_body_size;
    return code;
}

static int copy_json_value(const char *json, const char *key, char *out, size_t out_size) {
    if (!json || !key || !out || out_size == 0) return 0;
    out[0] = '\0';
    char pattern[48];
    snprintf(pattern, sizeof(pattern), "\"%s\":\"", key);
    const char *start = strstr(json, pattern);
    if (!start) return 0;
    start += strlen(pattern);
    const char *end = strchr(start, '"');
    if (!end) return 0;
    size_t length = (size_t)(end - start);
    if (length >= out_size) length = out_size - 1;
    memcpy(out, start, length);
    out[length] = '\0';
    return out[0] != '\0';
}

int vd_http_sync_time(const VdSettings *settings) {
    if (!settings) return 0;
    VdSettings temp = *settings;
    temp.pin[0] = '\0';
    temp.device_id[0] = '\0';
    temp.device_token[0] = '\0';
    char out[768];
    int code = vd_http_exchange(&temp, "GET", "/api/ping", NULL, 0, NULL, 0,
                                out, sizeof(out), 6000);
    if (code != 200) return 0;
    const char *time_key = strstr(out, "\"serverTime\":");
    if (!time_key) return 0;
    long long server_ms = strtoll(time_key + 13, NULL, 10);
    vd_http_set_server_time(server_ms);
    const char *tz_key = strstr(out, "\"timeZoneOffset\":");
    if (tz_key) vd_http_set_timezone((int)strtol(tz_key + 17, NULL, 10));
    return server_ms > 0;
}

int vd_pair_device(VdSettings *settings) {
    if (!settings || !settings->pin[0]) return 0;
    if (!settings->console_id[0]) vd_console_id(settings->console_id, sizeof(settings->console_id));
    VdSettings temp = *settings;
    temp.pin[0] = '\0';
    temp.device_id[0] = '\0';
    temp.device_token[0] = '\0';
    char out[1024];
    int code = vd_http_exchange(&temp, "GET", "/api/pair/challenge", NULL, 0, NULL, 0,
                                out, sizeof(out), 8000);
    vd_log("pair challenge code=%d", code);
    if (code != 200) return 0;
    char nonce[65];
    if (!copy_json_value(out, "nonce", nonce, sizeof(nonce))) {
        vd_log("pair challenge parse failed", 0, 0);
        return 0;
    }
    vd_log("pair nonce len=%d", (int)strlen(nonce), 0);
    const char *time_key = strstr(out, "\"serverTime\":");
    if (time_key) vd_http_set_server_time(strtoll(time_key + 13, NULL, 10));

    char proof[65];
    vd_hmac_sha256_hex(settings->pin, strlen(settings->pin), nonce, strlen(nonce), proof);
    char body[512];
    snprintf(body, sizeof(body),
             "{\"nonce\":\"%s\",\"proof\":\"%s\",\"name\":\"PS Vita\",\"consoleId\":\"%s\"}",
             nonce, proof, settings->console_id);
    code = vd_http_exchange(&temp, "POST", "/api/pair", body, strlen(body), "application/json", 0,
                            out, sizeof(out), 50000);
    vd_log("pair post code=%d", code);
    if (code != 200) return 0;
    char device_id[24];
    char device_token[72];
    int id_ok = copy_json_value(out, "deviceId", device_id, sizeof(device_id));
    int token_ok = copy_json_value(out, "deviceToken", device_token, sizeof(device_token));
    vd_log("pair parse id=%d token=%d", id_ok, token_ok);
    if (!id_ok || !token_ok) return 0;
    vd_copy(settings->device_id, sizeof(settings->device_id), device_id);
    vd_copy(settings->device_token, sizeof(settings->device_token), device_token);
    time_key = strstr(out, "\"serverTime\":");
    if (time_key) vd_http_set_server_time(strtoll(time_key + 13, NULL, 10));
    const char *tz_key = strstr(out, "\"timeZoneOffset\":");
    if (tz_key) vd_http_set_timezone((int)strtol(tz_key + 17, NULL, 10));
    return 1;
}

int vd_http_upload_file_type(const VdSettings *settings, const char *path, const char *disk_path,
                             const char *content_type, char *out, size_t out_size, int timeout_ms) {
    if (!settings || !path || !disk_path) return -1;
    int fd = sceIoOpen(disk_path, SCE_O_RDONLY, 0);
    if (fd < 0) {
        vd_log("upload open failed err=0x%08X", (unsigned int)fd);
        return -1;
    }
    SceOff size = sceIoLseek(fd, 0, SCE_SEEK_END);
    if (size <= 0 || size > 1536 * 1024) {
        vd_log("upload size invalid=%d", (int)size);
        sceIoClose(fd);
        return -1;
    }
    sceIoLseek(fd, 0, SCE_SEEK_SET);
    unsigned char *buffer = malloc((size_t)size);
    if (!buffer) {
        sceIoClose(fd);
        return -1;
    }
    int read = sceIoRead(fd, buffer, (SceSize)size);
    sceIoClose(fd);
    if (read != (int)size) {
        free(buffer);
        return -1;
    }
    int code = vd_http_exchange(settings, "POST", path, buffer, (size_t)size,
                                content_type ? content_type : "application/octet-stream", 1,
                                out, out_size, timeout_ms);
    free(buffer);
    return code;
}

int vd_http_upload_file(const VdSettings *settings, const char *path, const char *disk_path,
                        char *out, size_t out_size, int timeout_ms) {
    return vd_http_upload_file_type(settings, path, disk_path, "image/png", out, out_size, timeout_ms);
}

int vd_udp_discover(VdDiscover *results, int max_results, int timeout_ms) {
    if (!results || max_results <= 0) return 0;
    if (!vd_net_connected()) return 0;
    int count = 0;

    int fd = socket(AF_INET, SOCK_DGRAM, 0);
    if (fd < 0) return 0;

    int enabled = 1;
    setsockopt(fd, SOL_SOCKET, SO_BROADCAST, &enabled, sizeof(enabled));

    struct sockaddr_in local;
    memset(&local, 0, sizeof(local));
    local.sin_family = AF_INET;
    local.sin_port = 0;
    local.sin_addr.s_addr = htonl(INADDR_ANY);
    if (bind(fd, (struct sockaddr *)&local, sizeof(local)) < 0) {
        close(fd);
        return 0;
    }

    const char *message = "VITADECK_DISCOVER_V1";
    struct sockaddr_in target;
    memset(&target, 0, sizeof(target));
    target.sin_family = AF_INET;
    target.sin_port = htons(DISCOVERY_PORT);
    target.sin_addr.s_addr = htonl(INADDR_BROADCAST);
    sendto(fd, message, strlen(message), 0, (struct sockaddr *)&target, sizeof(target));

    char ip[64];
    char netmask[64];
    memset(ip, 0, sizeof(ip));
    memset(netmask, 0, sizeof(netmask));
    SceNetCtlInfo info;
    memset(&info, 0, sizeof(info));
    if (sceNetCtlInetGetInfo(SCE_NETCTL_INFO_GET_IP_ADDRESS, &info) == 0) {
        vd_copy(ip, sizeof(ip), info.ip_address);
    }
    memset(&info, 0, sizeof(info));
    if (sceNetCtlInetGetInfo(SCE_NETCTL_INFO_GET_NETMASK, &info) == 0) {
        vd_copy(netmask, sizeof(netmask), info.netmask);
    }
    if (ip[0] && netmask[0]) {
        unsigned int address = inet_addr(ip);
        unsigned int mask = inet_addr(netmask);
        unsigned int broadcast = (address & mask) | ~mask;
        target.sin_addr.s_addr = broadcast;
        sendto(fd, message, strlen(message), 0, (struct sockaddr *)&target, sizeof(target));
    }

    uint64_t deadline = vd_time_ms() + (uint64_t)timeout_ms;
    while (vd_time_ms() < deadline && count < max_results) {
        if (!wait_fd(fd, 0, 200)) continue;
        char buffer[512];
        struct sockaddr_in sender;
        socklen_t sender_length = sizeof(sender);
        int length = recvfrom(fd, buffer, sizeof(buffer) - 1, 0, (struct sockaddr *)&sender, &sender_length);
        if (length <= 0) continue;
        buffer[length] = '\0';
        if (strncmp(buffer, "VITADECK_SERVER_V1|", 19) != 0) continue;
        char *cursor = buffer + 19;
        char *first = strchr(cursor, '|');
        if (!first) continue;
        *first = '\0';
        char *name = first + 1;
        char *second = strchr(name, '|');
        if (second) *second = '\0';
        int port = vd_parse_int(cursor, 7374);
        char sender_ip[64];
        vd_copy(sender_ip, sizeof(sender_ip), inet_ntoa(sender.sin_addr));

        int duplicate = 0;
        for (int i = 0; i < count; i++) {
            if (vd_streq(results[i].ip, sender_ip) && results[i].port == port) {
                duplicate = 1;
                break;
            }
        }
        if (duplicate) continue;
        vd_copy(results[count].ip, sizeof(results[count].ip), sender_ip);
        results[count].port = port;
        vd_copy(results[count].name, sizeof(results[count].name), name);
        count++;
    }
    close(fd);
    return count;
}

