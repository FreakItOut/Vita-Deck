#include "json.h"

#include <stdlib.h>
#include <string.h>

#define JSMN_STATIC
#include "jsmn.h"

typedef jsmntok_t Token;

int json_doc_init(JsonDoc *doc, int capacity) {
    if (!doc || capacity <= 0) return 0;
    doc->tokens = calloc((size_t)capacity, sizeof(Token));
    doc->capacity = capacity;
    doc->count = 0;
    return doc->tokens != NULL;
}

void json_doc_free(JsonDoc *doc) {
    if (!doc) return;
    free(doc->tokens);
    doc->tokens = NULL;
    doc->count = 0;
    doc->capacity = 0;
}

int json_parse(JsonDoc *doc, const char *text) {
    if (!doc || !doc->tokens || !text) return 0;
    jsmn_parser parser;
    jsmn_init(&parser);
    int count = jsmn_parse(&parser, text, strlen(text), (Token *)doc->tokens, (unsigned int)doc->capacity);
    if (count < 0) {
        doc->count = 0;
        return 0;
    }
    doc->count = count;
    return 1;
}

static Token *token_at(JsonDoc *doc, int index) {
    if (!doc || !doc->tokens || index < 0 || index >= doc->count) return NULL;
    return &((Token *)doc->tokens)[index];
}

static int token_equals(JsonDoc *doc, const char *text, int index, const char *value) {
    Token *token = token_at(doc, index);
    if (!token || token->type != JSMN_STRING || !value) return 0;
    int len = token->end - token->start;
    int expected = (int)strlen(value);
    if (len != expected) return 0;
    return strncmp(text + token->start, value, (size_t)len) == 0;
}

static int token_end(JsonDoc *doc, int index) {
    Token *token = token_at(doc, index);
    if (!token) return index + 1;
    int end = index + 1;
    if (token->type == JSMN_OBJECT) {
        for (int i = 0; i < token->size; i++) {
            end = token_end(doc, end); /* Schlüssel */
            end = token_end(doc, end); /* Wert */
        }
    } else if (token->type == JSMN_ARRAY) {
        for (int i = 0; i < token->size; i++) {
            end = token_end(doc, end);
        }
    }
    return end;
}

int json_root_object(JsonDoc *doc, const char *text) {
    (void)text;
    Token *token = token_at(doc, 0);
    if (!token || token->type != JSMN_OBJECT) return 0;
    return 1;
}

int json_obj_get(JsonDoc *doc, const char *text, int object, const char *key) {
    Token *token = token_at(doc, object);
    if (!token || token->type != JSMN_OBJECT) return -1;
    int index = object + 1;
    int end = token_end(doc, object);
    while (index + 1 < end) {
        Token *name = token_at(doc, index);
        if (!name || name->type != JSMN_STRING) break;
        int value = index + 1;
        if (token_equals(doc, text, index, key)) return value;
        index = token_end(doc, value);
    }
    return -1;
}

int json_array_size(JsonDoc *doc, int array) {
    Token *token = token_at(doc, array);
    if (!token || token->type != JSMN_ARRAY) return 0;
    return token->size;
}

int json_object_pairs(JsonDoc *doc, int object) {
    Token *token = token_at(doc, object);
    if (!token || token->type != JSMN_OBJECT) return 0;
    return token->size;
}

int json_object_key_token(JsonDoc *doc, int object, int pair) {
    Token *token = token_at(doc, object);
    if (!token || token->type != JSMN_OBJECT || pair < 0) return -1;
    int index = object + 1;
    for (int i = 0; i < pair; i++) {
        Token *key = token_at(doc, index);
        if (!key) return -1;
        index = token_end(doc, index + 1);
    }
    return index;
}

int json_object_value_token(JsonDoc *doc, int object, int pair) {
    int key = json_object_key_token(doc, object, pair);
    if (key < 0) return -1;
    return key + 1;
}

int json_array_get(JsonDoc *doc, int array, int index) {
    Token *token = token_at(doc, array);
    if (!token || token->type != JSMN_ARRAY || index < 0 || index >= token->size) return -1;
    int current = array + 1;
    for (int i = 0; i < index; i++) current = token_end(doc, current);
    return current;
}

int json_is_string(JsonDoc *doc, int token) {
    Token *t = token_at(doc, token);
    return t && t->type == JSMN_STRING;
}

int json_is_object(JsonDoc *doc, int token) {
    Token *t = token_at(doc, token);
    return t && t->type == JSMN_OBJECT;
}

int json_is_array(JsonDoc *doc, int token) {
    Token *t = token_at(doc, token);
    return t && t->type == JSMN_ARRAY;
}

static int hex_digit(char c) {
    if (c >= '0' && c <= '9') return c - '0';
    if (c >= 'a' && c <= 'f') return c - 'a' + 10;
    if (c >= 'A' && c <= 'F') return c - 'A' + 10;
    return -1;
}

static int utf8_encode(unsigned int cp, char *out) {
    if (cp < 0x80) {
        out[0] = (char)cp;
        return 1;
    }
    if (cp < 0x800) {
        out[0] = (char)(0xC0 | (cp >> 6));
        out[1] = (char)(0x80 | (cp & 0x3F));
        return 2;
    }
    if (cp < 0x10000) {
        out[0] = (char)(0xE0 | (cp >> 12));
        out[1] = (char)(0x80 | ((cp >> 6) & 0x3F));
        out[2] = (char)(0x80 | (cp & 0x3F));
        return 3;
    }
    out[0] = (char)(0xF0 | (cp >> 18));
    out[1] = (char)(0x80 | ((cp >> 12) & 0x3F));
    out[2] = (char)(0x80 | ((cp >> 6) & 0x3F));
    out[3] = (char)(0x80 | (cp & 0x3F));
    return 4;
}

static void unescape_into(char *dst, size_t size, const char *src, int len) {
    size_t out = 0;
    int i = 0;
    while (i < len && out + 1 < size) {
        char c = src[i++];
        if (c != '\\' || i >= len) {
            dst[out++] = c;
            continue;
        }
        char esc = src[i++];
        switch (esc) {
            case '"': dst[out++] = '"'; break;
            case '\\': dst[out++] = '\\'; break;
            case '/': dst[out++] = '/'; break;
            case 'b': dst[out++] = '\b'; break;
            case 'f': dst[out++] = '\f'; break;
            case 'n': dst[out++] = '\n'; break;
            case 'r': dst[out++] = '\r'; break;
            case 't': dst[out++] = '\t'; break;
            case 'u': {
                if (i + 4 > len) break;
                int h1 = hex_digit(src[i]);
                int h2 = hex_digit(src[i + 1]);
                int h3 = hex_digit(src[i + 2]);
                int h4 = hex_digit(src[i + 3]);
                if (h1 < 0 || h2 < 0 || h3 < 0 || h4 < 0) break;
                unsigned int cp = (unsigned int)((h1 << 12) | (h2 << 8) | (h3 << 4) | h4);
                i += 4;
                if (cp >= 0xD800 && cp <= 0xDBFF && i + 6 <= len && src[i] == '\\' && src[i + 1] == 'u') {
                    int l1 = hex_digit(src[i + 2]);
                    int l2 = hex_digit(src[i + 3]);
                    int l3 = hex_digit(src[i + 4]);
                    int l4 = hex_digit(src[i + 5]);
                    if (l1 >= 0 && l2 >= 0 && l3 >= 0 && l4 >= 0) {
                        unsigned int low = (unsigned int)((l1 << 12) | (l2 << 8) | (l3 << 4) | l4);
                        if (low >= 0xDC00 && low <= 0xDFFF) {
                            cp = 0x10000 + ((cp - 0xD800) << 10) + (low - 0xDC00);
                            i += 6;
                        }
                    }
                }
                char encoded[4];
                int n = utf8_encode(cp, encoded);
                if (out + (size_t)n < size) {
                    memcpy(dst + out, encoded, (size_t)n);
                    out += (size_t)n;
                }
                break;
            }
            default:
                dst[out++] = esc;
                break;
        }
    }
    dst[out] = '\0';
}

int json_string(JsonDoc *doc, const char *text, int token, char *out, size_t out_size) {
    if (!out || out_size == 0) return 0;
    out[0] = '\0';
    Token *t = token_at(doc, token);
    if (!t || t->type != JSMN_STRING || t->start < 0 || t->end < t->start) return 0;
    unescape_into(out, out_size, text + t->start, t->end - t->start);
    return 1;
}

int json_int(JsonDoc *doc, const char *text, int token, int fallback) {
    Token *t = token_at(doc, token);
    if (!t || t->type != JSMN_PRIMITIVE) return fallback;
    int len = t->end - t->start;
    if (len <= 0 || len > 31) return fallback;
    char buffer[32];
    memcpy(buffer, text + t->start, (size_t)len);
    buffer[len] = '\0';
    char *end = NULL;
    long value = strtol(buffer, &end, 10);
    if (end == buffer) return fallback;
    return (int)value;
}

long long json_long(JsonDoc *doc, const char *text, int token, long long fallback) {
    Token *t = token_at(doc, token);
    if (!t || t->type != JSMN_PRIMITIVE) return fallback;
    int len = t->end - t->start;
    if (len <= 0 || len > 31) return fallback;
    char buffer[32];
    memcpy(buffer, text + t->start, (size_t)len);
    buffer[len] = '\0';
    char *end = NULL;
    long long value = strtoll(buffer, &end, 10);
    if (end == buffer) return fallback;
    return value;
}

double json_double(JsonDoc *doc, const char *text, int token, double fallback) {
    Token *t = token_at(doc, token);
    if (!t || t->start < 0 || t->end < t->start) return fallback;
    int len = t->end - t->start;
    char buffer[64];
    if (t->type == JSMN_STRING) {
        if (len >= (int)sizeof(buffer)) return fallback;
        unescape_into(buffer, sizeof(buffer), text + t->start, (size_t)len);
    } else if (t->type == JSMN_PRIMITIVE) {
        if (len <= 0 || len >= (int)sizeof(buffer)) return fallback;
        memcpy(buffer, text + t->start, (size_t)len);
        buffer[len] = '\0';
    } else {
        return fallback;
    }
    char *end = NULL;
    double value = strtod(buffer, &end);
    if (end == buffer) return fallback;
    return value;
}

int json_bool(JsonDoc *doc, const char *text, int token, int fallback) {
    Token *t = token_at(doc, token);
    if (!t || t->type != JSMN_PRIMITIVE) return fallback;
    int len = t->end - t->start;
    if (len == 4 && strncmp(text + t->start, "true", 4) == 0) return 1;
    if (len == 5 && strncmp(text + t->start, "false", 5) == 0) return 0;
    return fallback;
}
