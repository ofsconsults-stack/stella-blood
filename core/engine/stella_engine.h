/* The C interface between Stella's hosts, the Blood core and an engine library.
 * Each build of llama.cpp becomes its own engine library with this one exported function. */
#ifndef STELLA_ENGINE_H
#define STELLA_ENGINE_H
#include <stddef.h>
#include <stdint.h>

#ifdef _WIN32
#define STELLA_EXPORT __declspec(dllexport)
#else
#define STELLA_EXPORT __attribute__((visibility("default")))
#endif

#ifdef __cplusplus
extern "C" {
#endif

#define STELLA_ENGINE_ABI 2u

/* Results of `begin` and `next` below zero. */
#define STELLA_END (-1)
#define STELLA_CONTEXT_FULL (-2)
#define STELLA_CANCELLED (-3)
#define STELLA_FAILED (-10)

/* Same layout as `GenParams` in core/api.blood. */
typedef struct {
    uint32_t max_tokens;
    uint32_t seed;
    float temperature; /* 0 always picks the most likely token */
    float top_p;
    int32_t top_k;
} stella_gen_params;

typedef struct {
    uint32_t abi;
    const char *name;
    /* `path` is UTF-8. Returns 0 on failure. */
    uint64_t (*open)(const char *path, uint32_t ctx, uint32_t threads, int32_t gpu_layers);
    void (*close)(uint64_t model);
    /* The model's own Jinja template for chats, or "" if it has none. Valid until `close`. */
    const char *(*chat_template)(uint64_t model);
    /* The text of the token that starts every input, or "". Valid until `close`. */
    const char *(*bos)(uint64_t model);
    /* Reads the prompt. Returns its length in tokens. The part that is the same as in the last call
     * is not read again, so a chat only costs its new messages. */
    int32_t (*begin)(uint64_t model, const uint8_t *prompt, size_t len, const stella_gen_params *params);
    /* Writes the bytes of the next token to `out` and returns how many. */
    int32_t (*next)(uint64_t model, uint8_t *out, size_t cap);
    /* Safe to call from another thread while `begin` or `next` runs. */
    void (*cancel)(uint64_t model);
} stella_engine;

STELLA_EXPORT const stella_engine *stella_engine_get(void);
typedef const stella_engine *(*stella_engine_get_fn)(void);

#ifdef __cplusplus
}
#endif
#endif
