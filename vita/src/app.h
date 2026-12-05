#ifndef VITA_DECK_APP_H
#define VITA_DECK_APP_H

#include <stdint.h>

#define VD_MAX_PAGES 8
#define VD_BUTTONS_PER_PAGE 12
#define VD_MAX_LABEL 128
#define VD_MAX_SUB 224
#define VD_MAX_BUTTON_ID 72
#define VD_MAX_TARGET 160
#define VD_MAX_TITLE 64
#define VD_MAX_PAGE_NAME 48
#define VD_MAX_VIEWS 40
#define VD_MAX_ROWS 20
#define VD_MAX_ROW_LABEL 160
#define VD_MAX_ROW_VALUE 96
#define VD_MAX_BADGES 64
#define VD_MAX_TOAST 192
#define VD_MAX_DISCOVER 8
#define VD_MAX_CONSOLE 40

typedef struct {
    unsigned char r, g, b, a;
} VdColor;

typedef struct {
    char id[VD_MAX_BUTTON_ID];
    char label[VD_MAX_LABEL];
    char sub[VD_MAX_SUB];
    char icon[24];
    char op[24];
    char target[VD_MAX_TARGET];
    char badge_mode[12];
    char badge_text[24];
    VdColor color;
    int confirm;
    int wide;
    int span;
    int rows;
    int hidden;
    int enabled;
    char disabled_reason[48];
} VdButton;

typedef struct {
    char name[VD_MAX_PAGE_NAME];
    int cols;
    int rows;
    VdButton buttons[VD_BUTTONS_PER_PAGE];
} VdPage;

typedef struct {
    char title[VD_MAX_TITLE];
    char server_name[48];
    char server_mac[20];
    char hash[40];
    int protocol;
    int refresh_seconds;
    VdColor accent;
    VdColor accent2;
    VdColor bg;
    VdColor panel;
    VdColor text;
    VdColor muted;
    int tz_offset_minutes;
    int screenshot_retention;
    int low_power;
    int auto_page;
    char activity_pages[4][24];
    int page_count;
    VdPage pages[VD_MAX_PAGES];
    int ready;
} VdConfig;

typedef struct {
    char label[VD_MAX_ROW_LABEL];
    char value[VD_MAX_ROW_VALUE];
    char tone[12];
    char action[24];
    char target[80];
} VdRow;

typedef struct {
    char key[96];
    char title[VD_MAX_TITLE];
    char sub[128];
    int icon_count;
    char icons[4][24];
    char icon_names[4][40];
    int icon_missing;
    int row_count;
    VdRow rows[VD_MAX_ROWS];
} VdView;

typedef struct {
    char id[VD_MAX_BUTTON_ID];
    char value[24];
} VdBadge;

typedef struct {
    char label[40];
    char value[40];
    char tone[12];
} VdChip;

typedef struct {
    char type[12];
    char title[48];
    char body[96];
    char action[24];
    char target[VD_MAX_TARGET];
    long long at;
} VdNotice;

typedef struct {
    char id[24];
    char name[32];
    int console_bound;
    long long last_seen;
} VdDevice;

typedef struct {
    char id[24];
    char name[40];
    char version[16];
    int actions;
} VdPlugin;

typedef struct {
    int ready;
    int online;
    int read_only;
    int colorblind;
    float ui_scale;
    long long server_time;
    int page_target;
    long long page_at;
    char server_fingerprint[24];
    int tz_offset_minutes;
    long long screenshot_request;
    long long screenshot_clear;
    long long log_request;
    int screenshot_stream;
    long long remote_id;
    long long remote_at;
    int remote_buttons;
    int remote_touch;
    int remote_touch_x;
    int remote_touch_y;
    char player[64];
    char activity_key[24];
    char activity_name[48];
    char activity_mode[32];
    char error[192];
    char config_hash[40];
    int action_running;
    int action_ok;
    long long action_started_at;
    long long action_finished_at;
    int action_current;
    int action_total;
    char action_label[40];
    char action_message[128];
    int notice_count;
    VdNotice notices[10];
    int postmaster_count;
    int vault_count;
    int xur_active;
    long long reset_at;
    char nightfall[40];
    int device_count;
    VdDevice devices[8];
    int plugin_count;
    VdPlugin plugins[8];
    int view_count;
    VdView views[VD_MAX_VIEWS];
    int badge_count;
    VdBadge badges[VD_MAX_BADGES];
    int chip_count;
    VdChip chips[4];
} VdStatus;

typedef struct {
    char ip[64];
    int port;
    char pin[16];
    char device_id[24];
    char device_token[72];
    char console_id[VD_MAX_CONSOLE];
    char server_mac[20];
    int profile;
    char profile_name[24];
    int font_scale;
    int language;
    int notice_mute;
    int contrast;
    int palette;
    int rear_mode;
    int quiet_mode;
    int oled_mode;
    int swipe_pages;
    int hold_confirm;
} VdSettings;

typedef struct {
    char ip[64];
    int port;
    char name[48];
} VdDiscover;

/* Speicherbudgets: verhindert unbemerktes Wachstum der großen Parser-Strukturen.
   Portabel als Typedef, damit auch der MSVC-Hosttest kompiliert. */
#define VD_STATIC_ASSERT_(cond, line) typedef char vd_static_assert_##line[(cond) ? 1 : -1]
#define VD_STATIC_ASSERT(cond, line) VD_STATIC_ASSERT_(cond, line)
VD_STATIC_ASSERT(sizeof(VdConfig) <= 96 * 1024, __LINE__);
VD_STATIC_ASSERT(sizeof(VdStatus) <= 480 * 1024, __LINE__);

#endif
