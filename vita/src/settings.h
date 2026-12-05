#ifndef VITA_DECK_SETTINGS_H
#define VITA_DECK_SETTINGS_H

#include <stddef.h>
#include "app.h"

#define VD_DECK_CACHE_MAX 32768
#define VD_STATUS_CACHE_MAX 65536

void vd_settings_defaults(VdSettings *settings);
int vd_settings_load(VdSettings *settings);
int vd_settings_save(const VdSettings *settings);
int vd_settings_switch_profile(VdSettings *settings, int delta);
int vd_settings_profile_exists(int profile);
int vd_console_id(char *out, size_t out_size);
int vd_deck_cache_load(char *out, size_t out_size);
int vd_deck_cache_save(const char *json);
int vd_deck_cache_clear(void);
int vd_status_cache_load(char *out, size_t out_size);
int vd_status_cache_save(const char *json);

#endif
