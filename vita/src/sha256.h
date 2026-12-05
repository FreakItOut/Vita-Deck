#ifndef VITA_DECK_SHA256_H
#define VITA_DECK_SHA256_H

#include <stddef.h>

void vd_sha256(const void *data, size_t length, unsigned char out[32]);
void vd_hmac_sha256(const void *key, size_t key_length, const void *data, size_t length,
                    unsigned char out[32]);
void vd_sha256_hex(const void *data, size_t length, char out[65]);
void vd_hmac_sha256_hex(const void *key, size_t key_length, const void *data, size_t length,
                        char out[65]);

#endif
