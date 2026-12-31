/* The Blood core's exports, for hosts that load it at run time. Keep in step with core/api.blood. */
#ifndef STELLA_CORE_H
#define STELLA_CORE_H
#include "stella_engine.h"

#define STELLA_CORE_ABI 1u

enum { STELLA_STOP_END, STELLA_STOP_LIMIT, STELLA_STOP_SEQUENCE, STELLA_STOP_CANCELLED,
       STELLA_STOP_CONTEXT_FULL, STELLA_STOP_ERROR };

typedef struct {
    uint64_t file_bytes, kv_bytes_per_token;
    uint32_t ctx_train, is_k2;
} stella_model_info;

typedef struct {
    uint64_t need_bytes;
    uint32_t action, ctx;
} stella_load_plan;

typedef struct { uint64_t begin, next, show; } stella_calls;

typedef struct {
    uint32_t prompt_tokens, generated_tokens, stop;
    int32_t error;
} stella_gen_stats;

/* Return non-zero to cancel. */
typedef int32_t (*stella_show_fn)(uint64_t context, const uint8_t *text, size_t len);

typedef uint32_t (*stella_core_abi_fn)(void);
typedef uint32_t (*stella_inspect_fn)(const uint8_t *file, size_t len, stella_model_info *out);
typedef uint32_t (*stella_route_fn)(const stella_model_info *info, uint32_t fork_installed);
typedef void (*stella_plan_load_fn)(const stella_model_info *info, uint32_t want_ctx, uint64_t free_bytes,
                                    uint64_t resident_bytes, stella_load_plan *out);
typedef uint32_t (*stella_generate_fn)(const stella_calls *calls, uint64_t model, const uint8_t *prompt,
                                       size_t prompt_len, const uint8_t *stops, size_t stops_len,
                                       const stella_gen_params *params, uint64_t context, stella_gen_stats *stats);
/* Non-zero if the last call on this thread trapped. Its results are then not valid. */
typedef int32_t (*stella_last_trap_fn)(void);
#endif
