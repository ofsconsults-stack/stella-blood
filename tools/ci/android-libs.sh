#!/usr/bin/env bash
# Builds the native libraries of the phone app into its Expo module.
# Usage: android-libs.sh arm64-v8a|x86_64
# Blood has no x86_64 target for Android. That build has no engine, and only shows that the app starts on old versions.
set -euo pipefail
abi=$1
ndk=${ANDROID_NDK_LATEST_HOME:-$ANDROID_NDK_HOME}
bin=$ndk/toolchains/llvm/prebuilt/linux-x86_64/bin
oldest=24
out=stella-mobile/modules/stella-core/android/src/main/jniLibs/$abi
mkdir -p "$out"

if [ "$abi" = arm64-v8a ]; then
  triple=aarch64-linux-android
  (cd core && ANDROID_NDK_HOME=$ndk blood build stella_core --release --emit cdylib --target android-arm64 -o "../$out/libstella_core.so")
  engine() { # name, processor
    cmake -S core/engine -B "build/$1" -DCMAKE_BUILD_TYPE=Release -DENGINE="$1" -DLLAMA_DIR="$PWD/vendor/llama.cpp" -DGGML_CPU_ARM_ARCH="$2" \
      -DANDROID_ABI=$abi -DANDROID_PLATFORM=android-$oldest -DANDROID_STL=c++_static -DCMAKE_TOOLCHAIN_FILE="$ndk/build/cmake/android.toolchain.cmake"
    cmake --build "build/$1" --parallel 4 --target engine
    cp "build/$1/out/libstella_engine_$1.so" "$out/"
  }
  engine upstream armv8-a
  engine upstream_dotprod armv8.2-a+dotprod+fp16
else
  triple=x86_64-linux-android
fi

rustup target add $triple
name=${triple//-/_}
export "CC_$name=$bin/$triple$oldest-clang" "CXX_$name=$bin/$triple$oldest-clang++" "AR_$name=$bin/llvm-ar"
export "CARGO_TARGET_${name^^}_LINKER=$bin/$triple$oldest-clang" "CARGO_TARGET_${name^^}_RUSTFLAGS=-C link-arg=-Wl,-z,max-page-size=16384"
export ANDROID_NDK_HOME=$ndk ANDROID_NDK_ROOT=$ndk
cargo build --release -p stella-mobile --target $triple
cp target/$triple/release/libstella_mobile.so "$out/"
"$bin/llvm-strip" "$out"/*.so

# A function that Android 7 doesn't have would only be missed there, when the library is loaded.
sysroot=$ndk/toolchains/llvm/prebuilt/linux-x86_64/sysroot/usr/lib/$triple/$oldest
known=$(mktemp)
# libc++.so there is a text file, and the C++ library is built in anyway.
for stub in "$sysroot"/*.so; do [[ $stub == */libc++* ]] || "$bin/llvm-nm" -D --defined-only --format=just-symbols "$stub"; done | sed 's/@.*//' | sort -u > "$known"
bad=0
for library in "$out"/*.so; do
  missing=$("$bin/llvm-readelf" --dyn-syms -W "$library" | awk '$7 == "UND" && $5 == "GLOBAL" { print $8 }' | sed 's/@.*//' | sort -u | comm -23 - "$known" | tr '\n' ' ')
  align=$("$bin/llvm-readelf" -lW "$library" | awk '$1 == "LOAD" { print $NF }' | sort -u | tr '\n' ' ')
  echo "::notice title=$(basename "$library")::$(stat -c %s "$library") bytes, page alignment $align, not in Android 7: ${missing:-nothing}"
  [ -z "$missing" ] || bad=1
done
[ $bad = 0 ] || { echo "::error::A library needs functions that Android 7 does not have. See the notices."; exit 1; }
