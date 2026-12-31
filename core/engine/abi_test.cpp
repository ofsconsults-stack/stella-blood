// Checks the compiled Blood core through its C ABI with a scripted engine, so it needs no model.
#include "host.hpp"
#include <cstring>
#include <vector>

struct Script {
    std::vector<std::string> tokens;
    int32_t end = STELLA_END;
    size_t at = 0;
    int32_t begin_result = 3;
    std::string prompt;
};

static int32_t begin(uint64_t m, const uint8_t *prompt, size_t len, const stella_gen_params *params) {
    auto *s = reinterpret_cast<Script *>(static_cast<uintptr_t>(m));
    if (params->seed != 7 || params->temperature != 0.5f || params->top_p != 0.25f || params->top_k != -9)
        die("sampling parameters changed on the way through");
    s->prompt.assign(reinterpret_cast<const char *>(prompt), len);
    return s->begin_result;
}

static int32_t next(uint64_t m, uint8_t *out, size_t cap) {
    auto *s = reinterpret_cast<Script *>(static_cast<uintptr_t>(m));
    if (s->at == s->tokens.size()) return s->end;
    const std::string &t = s->tokens[s->at++];
    if (t.size() > cap) die("the token buffer is too small");
    memcpy(out, t.data(), t.size());
    return static_cast<int32_t>(t.size());
}

struct Shown { std::string text; size_t cancel_after = SIZE_MAX; size_t calls = 0; };

static int32_t show(uint64_t context, const uint8_t *text, size_t len) {
    auto *s = reinterpret_cast<Shown *>(static_cast<uintptr_t>(context));
    s->text.append(reinterpret_cast<const char *>(text), len);
    return ++s->calls >= s->cancel_after;
}

static void expect(const Core &core, const char *name, Script script, Shown shown, uint32_t max,
                   const std::string &text, uint32_t stop, uint32_t tokens) {
    const stella_calls calls = {address(begin), address(next), address(show)};
    const stella_gen_params params = {max, 7, 0.5f, 0.25f, -9};
    const std::string prompt = "hi", stops = "<|end|>";
    stella_gen_stats stats;
    const uint32_t got = core.generate(&calls, address(&script), reinterpret_cast<const uint8_t *>(prompt.data()),
                                       prompt.size(), reinterpret_cast<const uint8_t *>(stops.data()), stops.size(),
                                       &params, address(&shown), &stats);
    core.check();
    if (got != stop || stats.stop != stop || stats.generated_tokens != tokens || shown.text != text || script.prompt != prompt)
        die(std::string(name) + ": stop " + std::to_string(got) + ", tokens " + std::to_string(stats.generated_tokens) +
            ", text '" + shown.text + "'");
    printf("ok: %s\n", name);
}

int main(int argc, char **argv) {
    if (argc != 2) die("usage: abi_test CORE_LIBRARY");
    const Core core(argv[1]);
    expect(core, "reply ends by itself", {{"Hel", "lo"}}, {}, 10, "Hello", STELLA_STOP_END, 2);
    expect(core, "token limit", {{"a", "b", "c"}}, {}, 2, "ab", STELLA_STOP_LIMIT, 2);
    expect(core, "split stop sequence stays hidden", {{"ok<|", "end", "|>no"}}, {}, 10, "ok", STELLA_STOP_SEQUENCE, 3);
    expect(core, "split character", {{"\xF0\x9F", "\xA6\x9C"}}, {}, 10, "\xF0\x9F\xA6\x9C", STELLA_STOP_END, 2);
    expect(core, "host cancels", {{"a", "b", "c"}}, {"", 2}, 10, "ab", STELLA_STOP_CANCELLED, 2);
    expect(core, "context fills up", {{"a"}, STELLA_CONTEXT_FULL}, {}, 10, "a", STELLA_STOP_CONTEXT_FULL, 1);
    expect(core, "engine fails", {{"a"}, STELLA_FAILED}, {}, 10, "a", STELLA_STOP_ERROR, 1);
    Script too_long;
    too_long.begin_result = STELLA_CONTEXT_FULL;
    expect(core, "prompt too long", too_long, {}, 10, "", STELLA_STOP_CONTEXT_FULL, 0);

    stella_model_info info = {700000000, 28672, 32768, 1};
    if (core.route(&info, 1) != 1 || core.route(&info, 0) != 0) die("routing");
    stella_load_plan plan;
    core.plan_load(&info, 4096, uint64_t(4) << 30, 0, &plan);
    core.check();
    if (plan.action != 0 || plan.ctx != 4096) die("load plan");
    puts("ok: routing and load plan");

    const auto turn_step = core.lib.get<stella_turn_step_fn>("stella_turn_step");
    stella_turn turn = {3, 0, 0, 0};
    uint32_t action = 0;
    for (int i = 0; i < 3; i++) action = turn_step(&turn, 0, 0.9f, 32);
    if (action != 4 || turn.state != 4 || turn.speech_ms != 96) die("voice turns");
    puts("ok: voice turns");

    const stella_device devices[] = {{1, uint64_t(4) << 30, 1, 8, 40, 2, 0}, {2, uint64_t(4) << 30, 1, 20, 100, 3, 0}};
    const stella_task task = {uint64_t(1) << 30, 1, 1000, 1, 0};
    if (core.lib.get<stella_link_pick_device_fn>("stella_link_pick_device")(devices, 2, &task, 0) != 1) die("device choice");
    const stella_version old_copy = {5, 9}, new_copy = {6, 1};
    if (core.lib.get<stella_link_wins_fn>("stella_link_wins")(&new_copy, &old_copy) != 1) die("record versions");
    stella_claim claim = {0, 0, 0, 0};
    if (core.lib.get<stella_link_claim_fn>("stella_link_claim")(&claim, 7, 1000, 500) != 1 || claim.device != 7 ||
        claim.until_ms != 1500 || claim.attempt != 1 || claim.state != 1)
        die("task claims");
    if (core.lib.get<stella_link_may_share_fn>("stella_link_may_share")(0x80000000u, ~0u, ~0u) != 0) die("secrets were shared");
    core.check();
    puts("ok: device link");

    stella_paper_account account = {10000000, 10000000, 500000, 0, 0, 0};
    stella_position position = {};
    const stella_market market = {1, 1, 1000, 10, 0};
    const stella_level asks[] = {{100, 50}, {110, 50}, {200, 900}};
    stella_fill fill;
    const uint32_t order = core.lib.get<stella_paper_order_fn>("stella_paper_order")(&account, &position, &market, 0, 150,
                                                                                    150, asks, 3, &fill);
    core.check();
    if (order != 0 || fill.quantity != 100 || fill.value != 10500 || fill.fee != 11 || account.cash != 9989489 ||
        position.cost != 10511)
        die("paper trading");
    puts("ok: paper trading");
}
