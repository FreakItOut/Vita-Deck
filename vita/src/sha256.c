#include "sha256.h"

#include <stdint.h>
#include <string.h>

typedef struct {
    uint32_t state[8];
    uint64_t bit_length;
    unsigned char buffer[64];
    size_t buffer_length;
} Sha256Context;

static const uint32_t SHA256_K[64] = {
    0x428a2f98u, 0x71374491u, 0xb5c0fbcfu, 0xe9b5dba5u, 0x3956c25bu, 0x59f111f1u,
    0x923f82a4u, 0xab1c5ed5u, 0xd807aa98u, 0x12835b01u, 0x243185beu, 0x550c7dc3u,
    0x72be5d74u, 0x80deb1feu, 0x9bdc06a7u, 0xc19bf174u, 0xe49b69c1u, 0xefbe4786u,
    0x0fc19dc6u, 0x240ca1ccu, 0x2de92c6fu, 0x4a7484aau, 0x5cb0a9dcu, 0x76f988dau,
    0x983e5152u, 0xa831c66du, 0xb00327c8u, 0xbf597fc7u, 0xc6e00bf3u, 0xd5a79147u,
    0x06ca6351u, 0x14292967u, 0x27b70a85u, 0x2e1b2138u, 0x4d2c6dfcu, 0x53380d13u,
    0x650a7354u, 0x766a0abbu, 0x81c2c92eu, 0x92722c85u, 0xa2bfe8a1u, 0xa81a664bu,
    0xc24b8b70u, 0xc76c51a3u, 0xd192e819u, 0xd6990624u, 0xf40e3585u, 0x106aa070u,
    0x19a4c116u, 0x1e376c08u, 0x2748774cu, 0x34b0bcb5u, 0x391c0cb3u, 0x4ed8aa4au,
    0x5b9cca4fu, 0x682e6ff3u, 0x748f82eeu, 0x78a5636fu, 0x84c87814u, 0x8cc70208u,
    0x90befffau, 0xa4506cebu, 0xbef9a3f7u, 0xc67178f2u
};

static uint32_t rotr(uint32_t value, unsigned int count) {
    return (value >> count) | (value << (32u - count));
}

static void sha256_transform(Sha256Context *context, const unsigned char block[64]) {
    uint32_t w[64];
    for (int i = 0; i < 16; ++i) {
        w[i] = ((uint32_t)block[i * 4] << 24) |
               ((uint32_t)block[i * 4 + 1] << 16) |
               ((uint32_t)block[i * 4 + 2] << 8) |
               (uint32_t)block[i * 4 + 3];
    }
    for (int i = 16; i < 64; ++i) {
        uint32_t s0 = rotr(w[i - 15], 7) ^ rotr(w[i - 15], 18) ^ (w[i - 15] >> 3);
        uint32_t s1 = rotr(w[i - 2], 17) ^ rotr(w[i - 2], 19) ^ (w[i - 2] >> 10);
        w[i] = w[i - 16] + s0 + w[i - 7] + s1;
    }
    uint32_t a = context->state[0];
    uint32_t b = context->state[1];
    uint32_t c = context->state[2];
    uint32_t d = context->state[3];
    uint32_t e = context->state[4];
    uint32_t f = context->state[5];
    uint32_t g = context->state[6];
    uint32_t h = context->state[7];
    for (int i = 0; i < 64; ++i) {
        uint32_t s1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
        uint32_t ch = (e & f) ^ ((~e) & g);
        uint32_t temp1 = h + s1 + ch + SHA256_K[i] + w[i];
        uint32_t s0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
        uint32_t maj = (a & b) ^ (a & c) ^ (b & c);
        uint32_t temp2 = s0 + maj;
        h = g;
        g = f;
        f = e;
        e = d + temp1;
        d = c;
        c = b;
        b = a;
        a = temp1 + temp2;
    }
    context->state[0] += a;
    context->state[1] += b;
    context->state[2] += c;
    context->state[3] += d;
    context->state[4] += e;
    context->state[5] += f;
    context->state[6] += g;
    context->state[7] += h;
}

static void sha256_init(Sha256Context *context) {
    context->state[0] = 0x6a09e667u;
    context->state[1] = 0xbb67ae85u;
    context->state[2] = 0x3c6ef372u;
    context->state[3] = 0xa54ff53au;
    context->state[4] = 0x510e527fu;
    context->state[5] = 0x9b05688cu;
    context->state[6] = 0x1f83d9abu;
    context->state[7] = 0x5be0cd19u;
    context->bit_length = 0;
    context->buffer_length = 0;
}

static void sha256_update(Sha256Context *context, const void *data, size_t length) {
    const unsigned char *bytes = (const unsigned char *)data;
    context->bit_length += (uint64_t)length * 8u;
    while (length > 0) {
        size_t room = 64 - context->buffer_length;
        size_t take = length < room ? length : room;
        memcpy(context->buffer + context->buffer_length, bytes, take);
        context->buffer_length += take;
        bytes += take;
        length -= take;
        if (context->buffer_length == 64) {
            sha256_transform(context, context->buffer);
            context->buffer_length = 0;
        }
    }
}

static void sha256_final(Sha256Context *context, unsigned char out[32]) {
    unsigned char padding[64];
    memset(padding, 0, sizeof(padding));
    padding[0] = 0x80;
    uint64_t bit_length = context->bit_length;
    size_t pad_length = context->buffer_length < 56 ? 56 - context->buffer_length : 120 - context->buffer_length;
    sha256_update(context, padding, pad_length);
    unsigned char length_bytes[8];
    for (int i = 0; i < 8; ++i) {
        length_bytes[i] = (unsigned char)(bit_length >> (56 - i * 8));
    }
    sha256_update(context, length_bytes, 8);
    for (int i = 0; i < 8; ++i) {
        out[i * 4] = (unsigned char)(context->state[i] >> 24);
        out[i * 4 + 1] = (unsigned char)(context->state[i] >> 16);
        out[i * 4 + 2] = (unsigned char)(context->state[i] >> 8);
        out[i * 4 + 3] = (unsigned char)(context->state[i]);
    }
}

void vd_sha256(const void *data, size_t length, unsigned char out[32]) {
    Sha256Context context;
    sha256_init(&context);
    sha256_update(&context, data, length);
    sha256_final(&context, out);
}

void vd_hmac_sha256(const void *key, size_t key_length, const void *data, size_t length,
                    unsigned char out[32]) {
    unsigned char key_block[64];
    unsigned char pad[64];
    unsigned char inner[32];
    memset(key_block, 0, sizeof(key_block));
    if (key_length > 64) {
        vd_sha256(key, key_length, key_block);
    } else if (key_length > 0) {
        memcpy(key_block, key, key_length);
    }
    for (int i = 0; i < 64; ++i) pad[i] = key_block[i] ^ 0x36;
    Sha256Context context;
    sha256_init(&context);
    sha256_update(&context, pad, 64);
    sha256_update(&context, data, length);
    sha256_final(&context, inner);
    for (int i = 0; i < 64; ++i) pad[i] = key_block[i] ^ 0x5c;
    sha256_init(&context);
    sha256_update(&context, pad, 64);
    sha256_update(&context, inner, 32);
    sha256_final(&context, out);
}

static void hex_encode(const unsigned char *bytes, size_t length, char *out) {
    static const char HEX[] = "0123456789abcdef";
    for (size_t i = 0; i < length; ++i) {
        out[i * 2] = HEX[bytes[i] >> 4];
        out[i * 2 + 1] = HEX[bytes[i] & 0x0F];
    }
    out[length * 2] = '\0';
}

void vd_sha256_hex(const void *data, size_t length, char out[65]) {
    unsigned char digest[32];
    vd_sha256(data, length, digest);
    hex_encode(digest, sizeof(digest), out);
}

void vd_hmac_sha256_hex(const void *key, size_t key_length, const void *data, size_t length,
                        char out[65]) {
    unsigned char digest[32];
    vd_hmac_sha256(key, key_length, data, length, digest);
    hex_encode(digest, sizeof(digest), out);
}
