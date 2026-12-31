#!/usr/bin/env bash
# Installs the pinned Blood release into ./vendor/blood and puts it on the PATH of later CI steps.
set -euo pipefail
version=0.0.28
base="https://github.com/anomalyco/blood/releases/download/v$version"
case "$(uname -s)" in
  Linux) file=blood-$version-linux-x86_64.tar.gz
         sha=6722f48ec0407017595c0539682077132385607710f1657e3766884a6483365b ;;
  Darwin) file=blood-$version-macos-arm64.tar.gz
         sha=67037f4b13d6e8eacfd9f320dac2a02f9f6fe393263bed06d02ba281db2d9ee1 ;;
  MINGW*|MSYS*) file=blood-$version-windows-x86_64.zip
         sha=096ab95093b94792736121437f43f5eed7a240d14030196c126db79dd1f6aa0b ;;
  *) echo "unsupported system" >&2; exit 1 ;;
esac
bash tools/ci/fetch.sh "$base/$file" "$sha" "vendor/$file"
mkdir -p vendor/blood
case "$file" in
  # The Windows runner has no unzip, but the tar that comes with Windows reads zip files.
  *.zip) "$(cygpath "$SYSTEMROOT")/System32/tar.exe" -xf "vendor/$file" -C vendor/blood ;;
  *) tar -xzf "vendor/$file" -C vendor/blood ;;
esac
exe=$(find "$PWD/vendor/blood" -type f \( -name blood -o -name blood.exe \) | head -1)
if [ -z "$exe" ]; then
  echo "::error::no blood binary in $file, which holds: $(find vendor/blood -maxdepth 3 | head -20 | tr '\n' ' ')"
  exit 1
fi
chmod +x "$exe"
bin=$(dirname "$exe")
"$bin/blood" --version
if [ -n "${GITHUB_PATH:-}" ]; then
  if command -v cygpath >/dev/null; then cygpath -w "$bin" >> "$GITHUB_PATH"; else echo "$bin" >> "$GITHUB_PATH"; fi
fi
