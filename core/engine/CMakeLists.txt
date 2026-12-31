# Builds one engine library from one checkout of llama.cpp, plus the test and the benchmark.
cmake_minimum_required(VERSION 3.22)
# The oldest macOS that Blood supports.
set(CMAKE_OSX_DEPLOYMENT_TARGET "15.0" CACHE STRING "")
project(stella_engine LANGUAGES C CXX)

set(LLAMA_DIR "" CACHE PATH "Checkout of llama.cpp. Leave empty to build only the test and the benchmark")
set(ENGINE "upstream" CACHE STRING "Name of the engine: upstream or k2")

set(CMAKE_CXX_STANDARD 17)
set(CMAKE_CXX_STANDARD_REQUIRED ON)
set(CMAKE_POSITION_INDEPENDENT_CODE ON)
# Build the C++ runtime in, so that Windows users don't have to install it.
set(CMAKE_MSVC_RUNTIME_LIBRARY "MultiThreaded")
# The generator expression stops Visual Studio from adding a folder per configuration.
set(CMAKE_RUNTIME_OUTPUT_DIRECTORY "${CMAKE_BINARY_DIR}/out$<0:>")
set(CMAKE_LIBRARY_OUTPUT_DIRECTORY "${CMAKE_BINARY_DIR}/out$<0:>")

add_executable(abi_test abi_test.cpp)
add_executable(bench bench.cpp)
target_link_libraries(abi_test PRIVATE ${CMAKE_DL_LIBS})
target_link_libraries(bench PRIVATE ${CMAKE_DL_LIBS})

if(LLAMA_DIR)
    set(BUILD_SHARED_LIBS OFF CACHE BOOL "" FORCE)
    # The library must run on other machines than the one that builds it.
    set(GGML_NATIVE OFF CACHE BOOL "" FORCE)
    set(GGML_OPENMP OFF CACHE BOOL "" FORCE)
    # The app runs models on the processor for now.
    set(GGML_METAL OFF CACHE BOOL "" FORCE)
    add_subdirectory("${LLAMA_DIR}" llama EXCLUDE_FROM_ALL)

    add_library(engine SHARED bridge.cpp)
    set_target_properties(engine PROPERTIES OUTPUT_NAME "stella_engine_${ENGINE}" CXX_VISIBILITY_PRESET hidden)
    target_compile_definitions(engine PRIVATE STELLA_ENGINE_NAME="${ENGINE}")
    target_link_libraries(engine PRIVATE llama)
    if(APPLE)
        target_link_options(engine PRIVATE -Wl,-exported_symbol,_stella_engine_get)
    elseif(NOT MSVC)
        # Two llama.cpp builds share symbol names. Hide them, and bind each library to its own.
        target_link_options(engine PRIVATE -Wl,--exclude-libs,ALL -Wl,-Bsymbolic)
    endif()
    if(ANDROID)
        target_link_options(engine PRIVATE -Wl,-z,max-page-size=16384)
    endif()
endif()
