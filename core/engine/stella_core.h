/* The Blood core's exports, for hosts that load it at run time. Keep in step with core/api.blood. */
#ifndef STELLA_CORE_H
#define STELLA_CORE_H
#include "stella_engine.h"

#define STELLA_CORE_ABI 2u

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
/* Voice turns: see core/turns.blood for the events and actions. */
typedef struct { uint32_t state, speech_ms, silence_ms, sentence; } stella_turn;
typedef uint32_t (*stella_turn_step_fn)(stella_turn *turn, uint32_t event, float value, uint32_t ms);

/* Linked devices: see core/link.blood. Functions that answer yes or no return 1 or 0. */
typedef struct { uint64_t stamp, device; } stella_version;
typedef struct {
    uint64_t id, free_bytes, abilities;
    uint32_t tokens_per_second, battery_percent, flags, running_tasks;
} stella_device;
typedef struct {
    uint64_t need_bytes, abilities, transfer_bytes;
    uint32_t heavy, reserved;
} stella_task;
typedef struct {
    uint64_t device, until_ms;
    uint32_t attempt, state;
} stella_claim;
typedef uint64_t (*stella_link_next_stamp_fn)(uint64_t last, uint64_t now_ms);
typedef uint32_t (*stella_link_stamp_ok_fn)(uint64_t stamp, uint64_t now_ms);
typedef uint32_t (*stella_link_wins_fn)(const stella_version *theirs, const stella_version *mine);
typedef uint32_t (*stella_link_may_share_fn)(uint32_t kind, uint32_t mine, uint32_t theirs);
typedef uint64_t (*stella_link_pick_device_fn)(const stella_device *devices, size_t count, const stella_task *task,
                                               uint64_t here);
typedef uint32_t (*stella_link_claim_fn)(stella_claim *claim, uint64_t device, uint64_t now_ms, uint64_t for_ms);
typedef uint32_t (*stella_link_finish_fn)(stella_claim *claim, uint64_t device, uint32_t attempt);

/* The paper trading account: see core/paper.blood. */
typedef struct {
    uint64_t scale, lot, min_value;
    uint32_t fee_bps, slippage_bps;
} stella_market;
typedef struct {
    uint64_t cash, day_start, max_day_loss, fees;
    uint32_t stopped, trades;
} stella_paper_account;
typedef struct { uint64_t quantity, cost, profit, loss; } stella_position;
typedef struct { uint64_t price, quantity; } stella_level;
typedef struct { uint64_t quantity, value, fee; } stella_fill;
typedef uint32_t (*stella_paper_order_fn)(stella_paper_account *account, stella_position *position,
                                          const stella_market *market, uint32_t side, uint64_t quantity, uint64_t limit,
                                          const stella_level *levels, size_t level_count, stella_fill *fill);
typedef uint32_t (*stella_paper_check_fn)(stella_paper_account *account, uint64_t equity);
typedef void (*stella_paper_new_day_fn)(stella_paper_account *account, uint64_t equity);

/* Non-zero if the last call on this thread trapped. Its results are then not valid. */
typedef int32_t (*stella_last_trap_fn)(void);
#endif
