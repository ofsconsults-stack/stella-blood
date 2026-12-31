#!/usr/bin/env bash
# Installs the app that was just built on Linux or macOS, asks it one question and opens its window.
set -euo pipefail
model=$PWD/vendor/k2.gguf
if [ "$(uname -s)" = Darwin ]; then
  mount=$(mktemp -d)
  hdiutil attach target/release/bundle/dmg/*.dmg -mountpoint "$mount" -nobrowse -quiet
  cp -R "$mount/Stella.app" /Applications/
  hdiutil detach "$mount" -quiet
  app=/Applications/Stella.app/Contents/MacOS/stella
  screen=()
else
  sudo apt-get install -qy ./target/release/bundle/deb/*.deb
  app=$(command -v stella)
  screen=(xvfb-run -a)
fi
answer=$(${screen[@]+"${screen[@]}"} "$app" --check "$model") || { echo "Error: the check failed: $answer"; exit 1; }
echo "::notice title=$(uname -s) app::$answer"
grep -q Paris <<< "$answer" || { echo "Error: expected Paris in the answer"; exit 1; }

# The window must open and still be there after a while.
# In a group of its own (-m), so that the app and its screen end together. What stays open would keep the build waiting.
set -m
${screen[@]+"${screen[@]}"} "$app" "$model" & pid=$!
set +m
sleep 15
kill -0 $pid 2>/dev/null || { echo "Error: the app closed by itself"; exit 1; }
kill -- -$pid
echo "::notice title=$(uname -s) window::stayed open for 15 seconds"
