#ifndef VITA_DECK_JSON_H
#define VITA_DECK_JSON_H

#include <stddef.h>

typedef struct {
    void *tokens;
    int count;
    int capacity;
} JsonDoc;

int json_doc_init(JsonDoc *doc, int capacity);
void json_doc_free(JsonDoc *doc);
int json_parse(JsonDoc *doc, const char *text);

int json_root_object(JsonDoc *doc, const char *text);
int json_obj_get(JsonDoc *doc, const char *text, int object, const char *key);
int json_object_pairs(JsonDoc *doc, int object);
int json_object_key_token(JsonDoc *doc, int object, int pair);
int json_object_value_token(JsonDoc *doc, int object, int pair);
int json_array_size(JsonDoc *doc, int array);
int json_array_get(JsonDoc *doc, int array, int index);
int json_is_string(JsonDoc *doc, int token);
int json_is_object(JsonDoc *doc, int token);
int json_is_array(JsonDoc *doc, int token);
int json_string(JsonDoc *doc, const char *text, int token, char *out, size_t out_size);
int json_int(JsonDoc *doc, const char *text, int token, int fallback);
long long json_long(JsonDoc *doc, const char *text, int token, long long fallback);
double json_double(JsonDoc *doc, const char *text, int token, double fallback);
int json_bool(JsonDoc *doc, const char *text, int token, int fallback);

#endif
