#include <stdio.h>
#include <string.h>
#include "jsmn.h"

int main(void) {
    const char *json = "{\"a\":1,\"b\":[2,3],\"c\":{\"d\":\"x\"}}";
    jsmntok_t tokens[64];
    jsmn_parser parser;
    jsmn_init(&parser);
    int count = jsmn_parse(&parser, json, strlen(json), tokens, 64);
    printf("count=%d\n", count);
    for (int i = 0; i < count; i++) {
        printf("%d type=%d start=%d end=%d size=%d text=%.*s\n", i, tokens[i].type,
               tokens[i].start, tokens[i].end, tokens[i].size,
               tokens[i].end - tokens[i].start, json + tokens[i].start);
    }
    return 0;
}
