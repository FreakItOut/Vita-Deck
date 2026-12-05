#ifndef VD_QR_H
#define VD_QR_H

#include "app.h"

typedef int (*VdQrPreview)(const unsigned char *gray, int width, int height);

/* Scannt einen QR-Code mit der Frontkamera. Gibt 1 zurück und füllt
   ip/port/pin, wenn ein vitadeck://pair-Code erkannt wurde. */
int vd_qr_scan_pair(VdSettings *settings, int timeout_ms);
int vd_qr_scan_pair_preview(VdSettings *settings, int timeout_ms, VdQrPreview preview);
void vd_qr_init(void);
void vd_qr_shutdown(void);

#endif
