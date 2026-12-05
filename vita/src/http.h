#ifndef VITA_DECK_HTTP_H
#define VITA_DECK_HTTP_H

#include <stddef.h>
#include "app.h"

#define VD_HTTP_BODY_MAX 65536

int vd_net_init(void);
void vd_net_shutdown(void);
int vd_net_connected(void);
int vd_net_ip(char *out, size_t out_size);
int vd_net_wake(const char *mac);

int vd_http_request(const VdSettings *settings, const char *method, const char *path,
                    const char *body, char *out, size_t out_size, int timeout_ms);
int vd_http_request_binary(const VdSettings *settings, const char *method, const char *path,
                           char *out, size_t out_size, size_t *out_length, int timeout_ms);
int vd_http_sync_time(const VdSettings *settings);
int vd_pair_device(VdSettings *settings);
int vd_http_upload_file(const VdSettings *settings, const char *path, const char *disk_path,
                        char *out, size_t out_size, int timeout_ms);
int vd_http_upload_file_type(const VdSettings *settings, const char *path, const char *disk_path,
                             const char *content_type, char *out, size_t out_size, int timeout_ms);
void vd_http_set_server_time(long long server_ms);
void vd_http_set_timezone(int offset_minutes);
int vd_http_timezone(void);
void vd_http_set_telemetry(int battery, int charging, int free_mb, int uptime_seconds, int wifi);
long long vd_http_now_ms(void);
int vd_udp_discover(VdDiscover *results, int max_results, int timeout_ms);

/* Worker-Watchdog: haelt den aktuellen Socket des laufenden Requests und
 * kann ihn nach einem Timeout von einem anderen Thread hart schliessen. */
int vd_http_current_socket(void);
int vd_http_watchdog_close(void);
int vd_http_watchdog_fired(void);
void vd_http_watchdog_clear(void);

#endif
