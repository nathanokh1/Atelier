#!/bin/bash
# Build Atelier and put it in Applications. Run again to update: projects and keys are kept.
set -euo pipefail
cd "$(dirname "$0")"
APP="/Applications/Atelier.app"
ID="com.oindustries.atelier"
if [ -e "$APP" ] && [ "$(defaults read "$APP/Contents/Info" CFBundleIdentifier 2>/dev/null)" != "$ID" ]; then
  echo "$APP is a different app. Move it, then run this again."; exit 1
fi
[ -d ../node_modules ] || npm --prefix .. ci
npm ci
npm run pack
BUILT="$(ls -d release/mac*/Atelier.app | head -1)"
osascript -e "if application id \"$ID\" is running then tell application id \"$ID\" to quit" >/dev/null 2>&1 || true
for _ in $(seq 20); do pgrep -f "$APP/Contents/MacOS/Atelier" >/dev/null || break; sleep 0.5; done
rm -rf "$APP"
ditto "$BUILT" "$APP"
echo "Installed. Open Atelier from Applications."
