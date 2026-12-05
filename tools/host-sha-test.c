#include <stdio.h>
#include <string.h>

#include "sha256.h"

int main(void) {
    char hex[65];
    vd_sha256_hex("abc", 3, hex);
    if (strcmp(hex, "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad") != 0) {
        printf("SHA256 abc failed: %s\n", hex);
        return 1;
    }
    const char *message = "The quick brown fox jumps over the lazy dog";
    vd_hmac_sha256_hex("key", 3, message, strlen(message), hex);
    if (strcmp(hex, "f7bc83f430538424b13298e6aa6fb143ef4d59a14946175997479dbc2d1a3cd8") != 0) {
        printf("HMAC failed: %s\n", hex);
        return 1;
    }
    vd_sha256_hex("", 0, hex);
    if (strcmp(hex, "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855") != 0) {
        printf("SHA256 empty failed: %s\n", hex);
        return 1;
    }
    printf("SHA256/HMAC OK\n");
    return 0;
}
