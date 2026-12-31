// Wraps one build of llama.cpp in the interface of stella_engine.h. It only uses calls that upstream
// and the K2 fork share, so the same file builds both engines.
#include "llama.h"
#include "stella_engine.h"

#include <algorithm>
#include <atomic>
#include <climits>
#include <cstdint>
#include <cstdio>
#include <memory>
#include <mutex>
#include <vector>

#ifndef STELLA_ENGINE_NAME
#define STELLA_ENGINE_NAME "upstream"
#endif

namespace {

struct Model {
    llama_model *model = nullptr;
    llama_context *ctx = nullptr;
    llama_sampler *sampler = nullptr;
    const llama_vocab *vocab = nullptr;
    uint32_t used = 0;
    llama_token last = 0;
    bool has_last = false;
    std::atomic<bool> cancelled{false};

    ~Model() {
        if (sampler) llama_sampler_free(sampler);
        if (ctx) llama_free(ctx);
        if (model) llama_model_free(model);
    }
};

Model *get(uint64_t handle) { return reinterpret_cast<Model *>(static_cast<uintptr_t>(handle)); }

void only_errors(ggml_log_level level, const char *text, void *) {
    if (level == GGML_LOG_LEVEL_ERROR) fputs(text, stderr);
}

int32_t decode(Model *m, llama_token *tokens, int32_t n) {
    if (m->used + static_cast<uint32_t>(n) > llama_n_ctx(m->ctx)) return STELLA_CONTEXT_FULL;
    const int32_t result = llama_decode(m->ctx, llama_batch_get_one(tokens, n));
    if (m->cancelled) return STELLA_CANCELLED;
    if (result == 1) return STELLA_CONTEXT_FULL;
    if (result != 0) return STELLA_FAILED;
    m->used += static_cast<uint32_t>(n);
    return 0;
}

uint64_t open_model(const char *path, uint32_t ctx, uint32_t threads, int32_t gpu_layers) try {
    static std::once_flag once;
    std::call_once(once, [] {
        llama_log_set(only_errors, nullptr);
        llama_backend_init();
    });
    auto m = std::make_unique<Model>();
    llama_model_params mp = llama_model_default_params();
    mp.n_gpu_layers = gpu_layers;
    m->model = llama_model_load_from_file(path, mp);
    if (!m->model) return 0;
    m->vocab = llama_model_get_vocab(m->model);

    llama_context_params cp = llama_context_default_params();
    cp.n_ctx = ctx;
    cp.n_batch = std::min<uint32_t>(ctx, 512);
    cp.n_ubatch = cp.n_batch;
    cp.n_threads = static_cast<int32_t>(threads);
    cp.n_threads_batch = static_cast<int32_t>(threads);
    cp.abort_callback = [](void *data) { return static_cast<Model *>(data)->cancelled.load(); };
    cp.abort_callback_data = m.get();
    m->ctx = llama_init_from_model(m->model, cp);
    if (!m->ctx) return 0;
    return static_cast<uint64_t>(reinterpret_cast<uintptr_t>(m.release()));
} catch (...) {
    return 0;
}

void close_model(uint64_t handle) { delete get(handle); }

int32_t begin(uint64_t handle, const uint8_t *prompt, size_t len, const stella_gen_params *params) try {
    Model *m = get(handle);
    if (!m || len > INT32_MAX) return STELLA_FAILED;
    m->cancelled = false;
    m->has_last = false;
    m->used = 0;
    llama_memory_clear(llama_get_memory(m->ctx), true);

    if (m->sampler) llama_sampler_free(m->sampler);
    m->sampler = llama_sampler_chain_init(llama_sampler_chain_default_params());
    if (params->temperature <= 0) {
        llama_sampler_chain_add(m->sampler, llama_sampler_init_greedy());
    } else {
        if (params->top_k > 0) llama_sampler_chain_add(m->sampler, llama_sampler_init_top_k(params->top_k));
        llama_sampler_chain_add(m->sampler, llama_sampler_init_top_p(params->top_p, 1));
        llama_sampler_chain_add(m->sampler, llama_sampler_init_temp(params->temperature));
        llama_sampler_chain_add(m->sampler, llama_sampler_init_dist(params->seed));
    }

    const char *text = reinterpret_cast<const char *>(prompt);
    const auto size = static_cast<int32_t>(len);
    const int32_t n = -llama_tokenize(m->vocab, text, size, nullptr, 0, true, true);
    if (n <= 0) return STELLA_FAILED;
    // Leave room for at least one token of the reply.
    if (static_cast<uint32_t>(n) >= llama_n_ctx(m->ctx)) return STELLA_CONTEXT_FULL;
    std::vector<llama_token> tokens(static_cast<size_t>(n));
    if (llama_tokenize(m->vocab, text, size, tokens.data(), n, true, true) != n) return STELLA_FAILED;

    const auto batch = static_cast<int32_t>(llama_n_batch(m->ctx));
    for (int32_t at = 0; at < n; at += batch) {
        const int32_t result = decode(m, tokens.data() + at, std::min(batch, n - at));
        if (result != 0) return result;
    }
    return n;
} catch (...) {
    return STELLA_FAILED;
}

int32_t next(uint64_t handle, uint8_t *out, size_t cap) try {
    Model *m = get(handle);
    if (m->cancelled) return STELLA_CANCELLED;
    if (m->has_last) {
        const int32_t result = decode(m, &m->last, 1);
        if (result != 0) return result;
    }
    // This also tells the sampler which token was picked.
    m->last = llama_sampler_sample(m->sampler, m->ctx, -1);
    m->has_last = true;
    if (llama_vocab_is_eog(m->vocab, m->last)) return STELLA_END;
    const int32_t n = llama_token_to_piece(m->vocab, m->last, reinterpret_cast<char *>(out),
                                           static_cast<int32_t>(std::min<size_t>(cap, INT32_MAX)), 0, true);
    return n < 0 ? STELLA_FAILED : n;
} catch (...) {
    return STELLA_FAILED;
}

void cancel(uint64_t handle) { get(handle)->cancelled = true; }

const stella_engine engine = {STELLA_ENGINE_ABI, STELLA_ENGINE_NAME, open_model, close_model, begin, next, cancel};

} // namespace

extern "C" const stella_engine *stella_engine_get(void) { return &engine; }
