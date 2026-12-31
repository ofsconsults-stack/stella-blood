#!/usr/bin/env bash
# Stella says a sentence, and must understand itself. This needs the files for voice, about 45 MB.
set -euo pipefail
folder=$PWD/build/voice
mkdir -p "$folder"
# Address and checksum are read from the list that the app uses.
python3 - > "$folder/list.txt" <<'PY'
import re
text = open('rust/voice/src/parts.rs', encoding='utf-8').read()
for name, url, sha in re.findall(r'name: "([^"]+)",\s+url: "([^"]+)",\s+size: [\d_]+,\s+sha256: "(\w+)"', text):
    print(name, url, sha)
base = re.search(r'concat!\("(https[^"]+)", \$name', text)[1]
name, sha = re.search(r'listener!\("(en-es-it-pt)", [\d_]+, "(\w+)"\)', text).groups()
print(f'{name}.tzf {base}{name}.tzf.gz {sha}')
PY
while read -r name url sha; do
  case $url in
    *.gz) bash tools/ci/fetch.sh "$url" "$sha" "$folder/$name.gz"; gunzip -f "$folder/$name.gz" ;;
    *) bash tools/ci/fetch.sh "$url" "$sha" "$folder/$name" ;;
  esac
done < "$folder/list.txt"
STELLA_VOICE=$folder cargo test --release -p stella-voice -- --nocapture
