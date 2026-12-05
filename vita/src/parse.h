#ifndef VITA_DECK_PARSE_H
#define VITA_DECK_PARSE_H

#include "app.h"
#include "json.h"

int vd_parse_config(const char *text, JsonDoc *doc, VdConfig *out);
int vd_parse_status(const char *text, JsonDoc *doc, VdStatus *out);

#endif
