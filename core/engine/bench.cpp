// Compares generation through the Blood core with the same engine called directly from C++.
// The two take turns, so that heat and background load hit both. Prints one line of JSON.
#include "host.hpp"
#include <algorithm>
#include <chrono>
#include <vector>

static int32_t show(uint64_t context, const uint8_t *text, size_t len) {
    reinterpret_cast<std::string *>(static_cast<uintptr_t>(context))->append(reinterpret_cast<const char *>(text), len);
    return 0;
}

static double seconds() {
    using namespace std::chrono;
    return duration<double>(steady_clock::now().time_since_epoch()).count();
}

static double median(std::vector<double> v) {
    std::sort(v.begin(), v.end());
    return v[v.size() / 2];
}

int main(int argc, char **argv) {
    if (argc < 4) die("usage: bench CORE_LIBRARY ENGINE_LIBRARY MODEL [THREADS] [TOKENS] [ROUNDS]");
    const uint32_t threads = argc > 4 ? uint32_t(atoi(argv[4])) : 2;
    const uint32_t tokens = argc > 5 ? uint32_t(atoi(argv[5])) : 128;
    const int rounds = argc > 6 ? atoi(argv[6]) : 5;
    if (threads < 1 || tokens < 1 || rounds < 1) die("THREADS, TOKENS and ROUNDS must be at least 1");

    const Core core(argv[1]);
    const Library lib(argv[2]);
    const stella_engine *engine = lib.get<stella_engine_get_fn>("stella_engine_get")();
    if (engine->abi != STELLA_ENGINE_ABI) die("engine has another ABI version");

    const MappedFile file(argv[3]);
    stella_model_info info;
    const uint32_t status = core.inspect(file.data, file.size, &info);
    core.check();
    if (status != 0) die("the core could not read the model, status " + std::to_string(status));

    const uint64_t model = engine->open(argv[3], tokens + 64, threads, 0);
    if (!model) die("the engine could not load the model");
    const std::string prompt = "Once upon a time";
    const auto *bytes = reinterpret_cast<const uint8_t *>(prompt.data());
    const stella_gen_params params = {tokens, 1, 0.0f, 1.0f, 0};
    const stella_calls calls = {address(engine->begin), address(engine->next), address(show)};

    std::vector<double> direct, blood;
    std::string direct_text, blood_text;
    uint32_t direct_tokens = 0;
    stella_gen_stats stats = {};
    for (int round = 0; round <= rounds; round++) {
        direct_text.clear();
        blood_text.clear();
        direct_tokens = 0;
        double start = seconds();
        if (engine->begin(model, bytes, prompt.size(), &params) < 0) die("begin failed");
        uint8_t buffer[512];
        while (direct_tokens < tokens) {
            const int32_t n = engine->next(model, buffer, sizeof buffer);
            if (n == STELLA_END) break;
            if (n < 0) die("next failed with " + std::to_string(n));
            direct_tokens++;
            show(address(&direct_text), buffer, size_t(n));
        }
        const double direct_time = seconds() - start;

        start = seconds();
        core.generate(&calls, model, bytes, prompt.size(), nullptr, 0, &params, address(&blood_text), &stats);
        const double blood_time = seconds() - start;
        core.check();
        if (stats.stop > STELLA_STOP_LIMIT) die("generation stopped with reason " + std::to_string(stats.stop));
        // The first round warms up the caches. Its prompt is also read in one piece, which can round
        // differently from later rounds, where most of it is known already.
        if (round > 0) {
            if (stats.generated_tokens != direct_tokens || blood_text != direct_text) die("the two replies differ");
            direct.push_back(direct_time);
            blood.push_back(blood_time);
        }
    }
    engine->close(model);

    const double d = median(direct), b = median(blood);
    fprintf(stderr, "%s\n", blood_text.c_str());
    printf("{\"engine\":\"%s\",\"k2\":%u,\"tokens\":%u,\"threads\":%u,\"direct_tok_s\":%.2f,\"blood_tok_s\":%.2f,"
           "\"blood_overhead_pct\":%.2f}\n",
           engine->name, info.is_k2, direct_tokens, threads, direct_tokens / d, direct_tokens / b, (b / d - 1) * 100);
    if (blood_text.empty()) die("no text was generated");
}
