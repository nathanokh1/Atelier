#!/bin/bash
# Build Atelier and put it in Applications. Run again to update: projects and keys are kept.
# The app's own Update button runs this too, with ATELIER_UPDATE_PID set to the app to close and reopen.
set -euo pipefail
cd "$(dirname "$0")"
APP="/Applications/Atelier.app"
ID="com.oindustries.atelier"
if [ -e "$APP" ] && [ "$(defaults read "$APP/Contents/Info" CFBundleIdentifier 2>/dev/null)" != "$ID" ]; then
  echo "$APP is a different app. Move it, then run this again."; exit 1
fi
if [ -n "${ATELIER_UPDATE_PID:-}" ] || [ ! -d ../node_modules ]; then npm --prefix .. ci; fi
npm ci
npm run pack
BUILT="$(ls -d release/mac*/Atelier.app | head -1)"
if [ -n "${ATELIER_UPDATE_PID:-}" ]; then kill "$ATELIER_UPDATE_PID" 2>/dev/null || true; else
osascript -e "if application id \"$ID\" is running then tell application id \"$ID\" to quit" >/dev/null 2>&1 || true
fi
for _ in $(seq 20); do pgrep -f "$APP/Contents/MacOS/Atelier" >/dev/null || break; sleep 0.5; done
rm -rf "$APP"
ditto "$BUILT" "$APP"
if [ -n "${ATELIER_UPDATE_PID:-}" ]; then open "$APP"; fi
echo "Installed. Open Atelier from Applications."
