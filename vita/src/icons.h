#ifndef VD_ICONS_H
#define VD_ICONS_H

#include "app.h"

/* Lädt ein Item-Icon (item:<hash>) über die Brücke und cached es unter
   ux0:data/vitadeck/icons/<hash>.png. Gibt 1 zurück, wenn die Datei
   anschließend vorhanden ist. */
int vd_icon_ensure(const VdSettings *settings, const char *icon);

#endif
