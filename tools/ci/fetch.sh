#!/usr/bin/env bash
# Usage: fetch.sh URL SHA256 FILE. Downloads a file and refuses it if the hash is wrong.
set -euo pipefail
mkdir -p "$(dirname "$3")"
curl -fsSL --retry 3 -o "$3.part" "$1"
echo "$2  $3.part" | if command -v sha256sum >/dev/null; then sha256sum -c -; else shasum -a 256 -c -; fi >&2
mv "$3.part" "$3"
