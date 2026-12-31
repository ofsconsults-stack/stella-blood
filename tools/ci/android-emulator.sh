#!/usr/bin/env bash
# Runs the arm64 engine on an x86 emulator. Speeds measured here say nothing about a phone.
# Usage: android-emulator.sh LIBRARY_FOLDER ENGINE MODEL
set -euo pipefail
dir=/data/local/tmp/stella
note() { echo "::notice title=Android emulator, $engine::$1"; }
libs=$1 engine=$2 model=$3

note "Android $(adb shell getprop ro.build.version.release), processor types $(adb shell getprop ro.product.cpu.abilist)"
adb shell "rm -rf $dir && mkdir -p $dir"
adb push "$libs"/. "$dir/" >/dev/null
adb push "$model" "$dir/model.gguf" >/dev/null
adb shell "chmod 755 $dir/abi_test $dir/bench"

if ! adb shell "cd $dir && ./abi_test ./libstella_core.so" 2>&1 | tee abi.txt; then
  echo "::error::C interface test: $(tail -c 600 abi.txt | tr '\n' ' ')"
  adb logcat -d -t 60 '*:E' || true
  exit 1
fi
note "C interface test passed ($(grep -c '^ok' abi.txt) checks)"
if ! adb shell "cd $dir && ./bench ./libstella_core.so ./libstella_engine_$engine.so model.gguf 2 48 1" 2>&1 | tee bench.txt; then
  echo "::error::Model test: $(tail -c 600 bench.txt | tr '\n' ' ')"
  exit 1
fi
note "$(grep '^{' bench.txt)"
