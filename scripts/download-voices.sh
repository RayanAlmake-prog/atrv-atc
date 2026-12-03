#!/usr/bin/env bash
# Downloads the Piper neural voices used by ATRV ATC's offline voice library.
set -euo pipefail
cd "$(dirname "$0")/../voices"
BASE=https://huggingface.co/rhasspy/piper-voices/resolve/main
VOICES="en_US-ryan-medium en_US-joe-medium en_US-john-medium en_US-norman-medium en_US-hfc_male-medium en_US-lessac-medium en_US-amy-medium en_US-kristin-medium en_US-hfc_female-medium en_GB-northern_english_male-medium en_GB-jenny_dioco-medium en_GB-cori-medium en_GB-alba-medium en_GB-southern_english_female-low en_GB-vctk-medium en_US-l2arctic-medium"
for v in $VOICES; do
  IFS=- read -r lang name q <<<"$v"; fam=${lang%%_*}
  for ext in onnx onnx.json; do
    [ -s "$v.$ext" ] || curl -fsSL -o "$v.$ext" "$BASE/$fam/$lang/$name/$q/$v.$ext"
  done
  [ -s "$v.MODEL_CARD" ] || curl -fsSL -o "$v.MODEL_CARD" "$BASE/$fam/$lang/$name/$q/MODEL_CARD" || true
  echo "ok $v"
done
