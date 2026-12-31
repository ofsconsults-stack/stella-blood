#!/usr/bin/env bash
# Runs a command. If it fails, shows the errors from its output as a build annotation.
set -uo pipefail
log=$(mktemp)
"$@" 2>&1 | tee "$log"
code=${PIPESTATUS[0]}
if [ "$code" -ne 0 ]; then
  lines=$(sed 's/\x1b\[[0-9;]*m//g' "$log" | grep -E -A12 '^ *error|panicked at|FAILED|Error:|^  [0-9]+\) ' | head -c 3500)
  [ -n "$lines" ] || lines=$(tail -c 2000 "$log")
  lines=${lines//'%'/'%25'}; lines=${lines//$'\r'/}; lines=${lines//$'\n'/'%0A'}
  echo "::error title=$1 ${2:-}::$lines"
fi
exit "$code"
