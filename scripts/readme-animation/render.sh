#!/usr/bin/env bash
# Renders docs/assets/tarnblau-overview.gif (the README animation) from build.py.
# Needs python3, node, ffmpeg and Chrome or Chromium (set CHROME if it is not found).
set -euo pipefail

root="$(cd "$(dirname "$0")/../.." && pwd)"
work="$root/.runtime/readme-animation"
chrome="${CHROME:-}"
if [ -z "$chrome" ]; then
  for candidate in "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" google-chrome chromium chromium-browser; do
    if command -v "$candidate" >/dev/null 2>&1; then
      chrome="$candidate"
      break
    fi
  done
fi
[ -n "$chrome" ] || { echo "Chrome not found; set CHROME" >&2; exit 1; }

mkdir -p "$work"
python3 "$root/scripts/readme-animation/build.py" "$work"
port=9333
"$chrome" --headless=new --remote-debugging-port=$port --user-data-dir="$work/profile" --hide-scrollbars \
  --no-first-run --no-default-browser-check about:blank >"$work/chrome.log" 2>&1 &
chrome_pid=$!
trap 'kill "$chrome_pid" 2>/dev/null || true' EXIT
for _ in $(seq 1 50); do
  curl -fs "http://127.0.0.1:$port/json/version" >/dev/null && break
  sleep 0.2
done
node "$root/scripts/readme-animation/frames.mjs" "$port" "$work" 20
ffmpeg -loglevel error -y -framerate 20 -i "$work/frames/f%04d.png" \
  -vf "palettegen=max_colors=96:stats_mode=full" "$work/palette.png"
ffmpeg -loglevel error -y -framerate 20 -i "$work/frames/f%04d.png" -i "$work/palette.png" \
  -lavfi "paletteuse=dither=none:diff_mode=rectangle" -loop 0 "$root/docs/assets/tarnblau-overview.gif"
echo "wrote docs/assets/tarnblau-overview.gif"
