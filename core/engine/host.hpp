// Loads shared libraries and maps files, for the test and the benchmark.
#pragma once
#include "stella_core.h"
#include <cstdio>
#include <cstdlib>
#include <string>

#ifdef _WIN32
#define NOMINMAX
#include <windows.h>
#else
#include <dlfcn.h>
#include <fcntl.h>
#include <sys/mman.h>
#include <sys/stat.h>
#include <unistd.h>
#endif

[[noreturn]] inline void die(const std::string &why) {
    fprintf(stderr, "FAIL: %s\n", why.c_str());
    exit(1);
}

struct Library {
    void *handle;
    explicit Library(const char *path) {
#ifdef _WIN32
        handle = reinterpret_cast<void *>(LoadLibraryA(path));
        if (!handle) die(std::string("cannot load ") + path + ", error " + std::to_string(GetLastError()));
#else
        // RTLD_LOCAL keeps the symbols of two llama.cpp builds apart.
        handle = dlopen(path, RTLD_NOW | RTLD_LOCAL);
        if (!handle) die(dlerror());
#endif
    }
    template <class F> F get(const char *name) const {
#ifdef _WIN32
        auto f = reinterpret_cast<F>(GetProcAddress(static_cast<HMODULE>(handle), name));
#else
        auto f = reinterpret_cast<F>(dlsym(handle, name));
#endif
        if (!f) die(std::string("missing symbol ") + name);
        return f;
    }
};

struct Core {
    Library lib;
    stella_inspect_fn inspect;
    stella_route_fn route;
    stella_plan_load_fn plan_load;
    stella_generate_fn generate;
    stella_last_trap_fn last_trap;
    explicit Core(const char *path)
        : lib(path), inspect(lib.get<stella_inspect_fn>("stella_inspect")),
          route(lib.get<stella_route_fn>("stella_route")),
          plan_load(lib.get<stella_plan_load_fn>("stella_plan_load")),
          generate(lib.get<stella_generate_fn>("stella_generate")),
          last_trap(lib.get<stella_last_trap_fn>("blood_last_trap_code")) {
        if (lib.get<stella_core_abi_fn>("stella_core_abi")() != STELLA_CORE_ABI) die("core has another ABI version");
    }
    void check() const {
        if (last_trap() != 0) die("the Blood core trapped");
    }
};

struct MappedFile {
    const uint8_t *data = nullptr;
    size_t size = 0;
    explicit MappedFile(const char *path) {
#ifdef _WIN32
        HANDLE f = CreateFileA(path, GENERIC_READ, FILE_SHARE_READ, nullptr, OPEN_EXISTING, 0, nullptr);
        LARGE_INTEGER n;
        if (f == INVALID_HANDLE_VALUE || !GetFileSizeEx(f, &n)) die(std::string("cannot open ") + path);
        HANDLE m = CreateFileMappingA(f, nullptr, PAGE_READONLY, 0, 0, nullptr);
        if (m) data = static_cast<const uint8_t *>(MapViewOfFile(m, FILE_MAP_READ, 0, 0, 0));
        size = static_cast<size_t>(n.QuadPart);
        if (!data) die("cannot map the model");
#else
        const int f = open(path, O_RDONLY);
        struct stat st;
        if (f < 0 || fstat(f, &st) != 0) die(std::string("cannot open ") + path);
        size = static_cast<size_t>(st.st_size);
        void *p = mmap(nullptr, size, PROT_READ, MAP_PRIVATE, f, 0);
        if (p == MAP_FAILED) die("cannot map the model");
        data = static_cast<const uint8_t *>(p);
#endif
    }
};

template <class F> uint64_t address(F f) { return static_cast<uint64_t>(reinterpret_cast<uintptr_t>(f)); }
