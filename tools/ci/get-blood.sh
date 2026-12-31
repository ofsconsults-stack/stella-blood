#!/usr/bin/env bash
# Installs the pinned Blood release into ./vendor/blood and puts it on the PATH of later CI steps.
set -euo pipefail
version=0.0.28
base="https://github.com/anomalyco/blood/releases/download/v$version"
case "$(uname -s)" in
  Linux) file=blood-$version-linux-x86_64.tar.gz
         sha=6722f48ec0407017595c0539682077132385607710f1657e3766884a6483365b ;;
  MINGW*|MSYS*) file=blood-$version-windows-x86_64.zip
         sha=096ab95093b94792736121437f43f5eed7a240d14030196c126db79dd1f6aa0b ;;
  *) echo "unsupported system" >&2; exit 1 ;;
esac
bash tools/ci/fetch.sh "$base/$file" "$sha" "vendor/$file"
mkdir -p vendor/blood
case "$file" in
  *.zip) unzip -q "vendor/$file" -d vendor/blood ;;
  *) tar -xzf "vendor/$file" -C vendor/blood ;;
esac
bin=$(dirname "$(find "$PWD/vendor/blood" -type f \( -path '*/bin/blood' -o -path '*/bin/blood.exe' \) | head -1)")
"$bin/blood" --version
if [ -n "${GITHUB_PATH:-}" ]; then
  if command -v cygpath >/dev/null; then cygpath -w "$bin" >> "$GITHUB_PATH"; else echo "$bin" >> "$GITHUB_PATH"; fi
fi
