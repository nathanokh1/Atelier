#!/bin/bash
# Atelier on a Mac: install, connect and start everything.
#
#   First time (from anywhere):
#     curl -fsSL https://raw.githubusercontent.com/nathanokh1/Atelier/main/scripts/mac.sh | bash -s setup
#
#   After that, from the Atelier folder:
#     scripts/mac.sh setup    install or update everything, connect Claude Code, prepare Bap
#     scripts/mac.sh start    start Atelier + the agent server, refresh the Claude Code link, open Chrome
#     scripts/mac.sh bap      build Bap and run it in the Simulator with live preview
#     scripts/mac.sh stop     stop Atelier + the agent server
#     scripts/mac.sh status   show what is running and connected
#
# Safe to run again any time. It never commits, pushes or deletes your work.
# Settings (optional): ATELIER_PROJECTS (default ~/Projects), BAP_SIM (default "iPhone 17").
# Bash 3.2 compatible (the macOS default).

set -u

# Running from inside a clone: use that clone, and look for bap next to it.
SELF="${BASH_SOURCE[0]:-}"
if [ -n "$SELF" ] && [ -f "$SELF" ] && [ -f "$(dirname "$SELF")/../package.json" ]; then
  ATELIER_DIR="$(cd "$(dirname "$SELF")/.." && pwd)"
  PROJECTS="${ATELIER_PROJECTS:-$(dirname "$ATELIER_DIR")}"
else
  SELF=""
  PROJECTS="${ATELIER_PROJECTS:-$HOME/Projects}"
  ATELIER_DIR="$PROJECTS/Atelier"
fi
BAP_DIR="$PROJECTS/bap"
ATELIER_REPO="https://github.com/nathanokh1/Atelier.git"
BAP_REPO="https://github.com/nathanokh1/bap.git"
BAP_BRANCH="nok-311-atelier-hook"
BAP_BUNDLE="com.oindustries.bap"
SIM="${BAP_SIM:-iPhone 17}"
APP_URL="http://localhost:3000"
AGENT_URL="http://127.0.0.1:4319"
LOGS="$HOME/Library/Logs/Atelier"
NODE_MAJOR=22

bold() { printf '\033[1m%s\033[0m\n' "$*"; }
ok()   { printf '  \033[32m✓\033[0m %s\n' "$*"; }
warn() { printf '  \033[33m!\033[0m %s\n' "$*"; }
fail() { printf '  \033[31m✗\033[0m %s\n' "$*"; }
step() { printf '\n'; bold "$*"; }
have() { command -v "$1" >/dev/null 2>&1; }

MANUAL=""
todo() { MANUAL="$MANUAL
  - $*"; }

# ---------------------------------------------------------------------------
# Tools
# ---------------------------------------------------------------------------

brew_env() {
  if [ -x /opt/homebrew/bin/brew ]; then eval "$(/opt/homebrew/bin/brew shellenv)";
  elif [ -x /usr/local/bin/brew ]; then eval "$(/usr/local/bin/brew shellenv)"; fi
}

node_env() {
  local prefix
  if have brew; then
    prefix="$(brew --prefix "node@$NODE_MAJOR" 2>/dev/null || true)"
    if [ -n "$prefix" ] && [ -x "$prefix/bin/node" ]; then PATH="$prefix/bin:$PATH"; export PATH; fi
  fi
  [ -d "$HOME/.local/bin" ] && PATH="$HOME/.local/bin:$PATH" && export PATH
}

check_xcode() {
  step "Xcode"
  if ! xcode-select -p >/dev/null 2>&1 || [ ! -d /Applications/Xcode.app ]; then
    fail "Xcode is not installed. It only comes from the App Store, so this step is yours."
    open "macappstore://apps.apple.com/app/xcode/id497799835" 2>/dev/null || true
    todo "Install Xcode from the App Store, open it once, then run scripts/mac.sh setup again."
    return 1
  fi
  if xcode-select -p | grep -q CommandLineTools; then
    warn "Pointing the command line at Xcode.app (asks for your Mac password)"
    sudo xcode-select -s /Applications/Xcode.app/Contents/Developer
  fi
  if ! xcodebuild -checkFirstLaunchStatus >/dev/null 2>&1; then
    warn "Accepting the Xcode license and finishing first launch (asks for your Mac password)"
    sudo xcodebuild -license accept && sudo xcodebuild -runFirstLaunch
  fi
  ok "$(xcodebuild -version | head -1)"
  if ! xcrun simctl list devices available 2>/dev/null | grep -q "$SIM ("; then
    warn "No \"$SIM\" simulator. Downloading the iOS platform (large, one time)"
    xcodebuild -downloadPlatform iOS || todo "Install an iOS simulator in Xcode > Settings > Components, or set BAP_SIM to one you have."
  fi
  return 0
}

install_tools() {
  step "Homebrew, Node $NODE_MAJOR, GitHub CLI, Chrome"
  brew_env
  if ! have brew; then
    warn "Installing Homebrew (asks for your Mac password)"
    /bin/bash -c "$(curl -fsSL https://raw.githubusercontent.com/Homebrew/install/HEAD/install.sh)"
    brew_env
  fi
  have brew || { fail "Homebrew did not install."; return 1; }
  ok "Homebrew $(brew --version | head -1 | awk '{print $2}')"

  node_env
  if have node && [ "$(node -p 'process.versions.node.split(".")[0]' 2>/dev/null || echo 0)" -ge 18 ]; then
    ok "Node $(node -v) (already installed)"
  else
    # Homebrew compiles Node from source when it has no bottle for this Mac (30-60 min, silent).
    # The official installer is prebuilt and takes a minute.
    warn "Installing Node $NODE_MAJOR from nodejs.org (asks for your Mac password)"
    local pkg ver
    ver="$(curl -fsSL "https://nodejs.org/dist/latest-v$NODE_MAJOR.x/SHASUMS256.txt" | sed -n 's/.*node-\(v[0-9.]*\)\.pkg$/\1/p' | head -1)"
    pkg="/tmp/node-$ver.pkg"
    if [ -n "$ver" ] && curl -fsSL -o "$pkg" "https://nodejs.org/dist/latest-v$NODE_MAJOR.x/node-$ver.pkg"; then
      sudo installer -pkg "$pkg" -target / >/dev/null && rm -f "$pkg"
      PATH="/usr/local/bin:$PATH"; export PATH
    else
      brew install "node@$NODE_MAJOR"
      node_env
    fi
    have node || { fail "Node did not install."; return 1; }
    ok "Node $(node -v)"
  fi

  have gh || brew install gh
  ok "$(gh --version | head -1)"

  if [ ! -d "/Applications/Google Chrome.app" ]; then
    brew install --cask google-chrome
  fi
  ok "Google Chrome"

  # Keep a Homebrew node@22 on PATH in new Terminal windows too.
  if brew list "node@$NODE_MAJOR" >/dev/null 2>&1 && ! grep -q "node@$NODE_MAJOR" "$HOME/.zprofile" 2>/dev/null; then
    printf '\n# Atelier: Node %s\nexport PATH="%s/bin:$PATH"\n' "$NODE_MAJOR" "$(brew --prefix "node@$NODE_MAJOR")" >> "$HOME/.zprofile"
    ok "Added Node $NODE_MAJOR to ~/.zprofile"
  fi
}

github_login() {
  step "GitHub"
  if ! gh auth status >/dev/null 2>&1; then
    warn "Sign in to GitHub in the browser window that opens"
    gh auth login --hostname github.com --git-protocol https --web || { fail "GitHub sign-in did not finish."; return 1; }
  fi
  gh auth setup-git >/dev/null 2>&1
  ok "Signed in as $(gh api user --jq .login 2>/dev/null)"
}

install_claude() {
  step "Claude Code"
  node_env
  if ! have claude; then
    curl -fsSL https://claude.ai/install.sh | bash
    node_env
  fi
  if have claude; then ok "Claude Code $(claude --version 2>/dev/null | head -1)"; else fail "Claude Code did not install."; return 1; fi
}

# ---------------------------------------------------------------------------
# Repos
# ---------------------------------------------------------------------------

sync_atelier() {
  step "Atelier repo ($ATELIER_DIR)"
  mkdir -p "$PROJECTS"
  if [ ! -d "$ATELIER_DIR/.git" ]; then
    git clone "$ATELIER_REPO" "$ATELIER_DIR" || return 1
  elif [ -n "$(git -C "$ATELIER_DIR" status --porcelain)" ]; then
    warn "Atelier has uncommitted changes, so it was not updated"
  else
    git -C "$ATELIER_DIR" pull --ff-only --quiet && ok "Up to date with $(git -C "$ATELIER_DIR" rev-parse --abbrev-ref HEAD)"
  fi
  (cd "$ATELIER_DIR" && npm install --no-audit --no-fund --loglevel=error) || { fail "npm install failed"; return 1; }
  ok "Packages installed"
  if (cd "$ATELIER_DIR" && npm test >"$LOGS/npm-test.log" 2>&1); then
    ok "Atelier tests pass ($(grep -E '^# pass' "$LOGS/npm-test.log" | awk '{print $3}') passed)"
  else
    warn "Atelier tests failed. See $LOGS/npm-test.log"
  fi
}

sync_bap() {
  step "Bap repo ($BAP_DIR, branch $BAP_BRANCH)"
  if [ ! -d "$BAP_DIR/.git" ]; then
    git clone "$BAP_REPO" "$BAP_DIR" || { fail "Could not clone Bap. Is your GitHub account allowed?"; return 1; }
  fi
  cd "$BAP_DIR" || return 1
  git fetch --quiet origin
  if [ -n "$(git status --porcelain)" ]; then
    warn "Bap has uncommitted changes, so its branch was not switched or updated"
  else
    if [ "$(git rev-parse --abbrev-ref HEAD)" != "$BAP_BRANCH" ]; then
      git checkout --quiet "$BAP_BRANCH" 2>/dev/null || git checkout --quiet -b "$BAP_BRANCH" "origin/$BAP_BRANCH"
    fi
    git pull --ff-only --quiet origin "$BAP_BRANCH" 2>/dev/null || true
    if ! git merge-base --is-ancestor origin/main HEAD; then
      if git merge --no-edit --quiet origin/main >/dev/null 2>&1; then
        ok "Merged Bap main into $BAP_BRANCH (local only, not pushed)"
      else
        git merge --abort 2>/dev/null
        warn "Bap main does not merge cleanly into $BAP_BRANCH. Left the branch as it was."
      fi
    fi
  fi
  ok "On $(git rev-parse --abbrev-ref HEAD) at $(git rev-parse --short HEAD)"

  if xcode-select -p >/dev/null 2>&1; then
    printf '  Resolving Swift packages (AtelierKit is private; uses your GitHub sign-in)...\n'
    if xcodebuild -resolvePackageDependencies -project Bap/Bap.xcodeproj -scheme Bap \
         -scmProvider system >"$LOGS/bap-packages.log" 2>&1; then
      ok "Swift packages resolved"
    else
      fail "Packages did not resolve. See $LOGS/bap-packages.log"
      todo "If AtelierKit failed: check you can open github.com/nathanokh1/AtelierKit, then run setup again."
    fi
  fi
  cd - >/dev/null || true
}

write_handshake() {
  step "Bap handshake (atelier-handshake.json)"
  [ -x "$BAP_DIR/scripts/test-app.sh" ] || { warn "Bap's test script is missing, skipped"; return 0; }
  printf '  Running Bap'"'"'s AtelierTests on one simulator (a few minutes the first time)...\n'
  if (cd "$BAP_DIR" && BAP_SIM="$SIM" scripts/test-app.sh only BapTests/AtelierTests >"$LOGS/bap-atelier-tests.log" 2>&1); then
    ok "AtelierTests pass, handshake is current"
  else
    fail "AtelierTests failed. See $LOGS/bap-atelier-tests.log"
  fi
  if [ -f "$BAP_DIR/Art/Atelier/atelier-handshake.json" ]; then
    ok "$(grep -o '"name"' "$BAP_DIR/Art/Atelier/atelier-handshake.json" | wc -l | tr -d ' ') names in Art/Atelier/atelier-handshake.json"
  fi
}

# ---------------------------------------------------------------------------
# Services
# ---------------------------------------------------------------------------

port_up() { curl -fsS -o /dev/null --max-time 2 "$1" 2>/dev/null; }

start_services() {
  step "Starting Atelier and the agent server"
  mkdir -p "$LOGS"
  node_env
  if port_up "$APP_URL/home"; then
    ok "Atelier already running at $APP_URL"
  else
    (cd "$ATELIER_DIR" && nohup npm run dev >"$LOGS/atelier.log" 2>&1 & echo $! >"$LOGS/atelier.pid")
    local i=0
    while [ $i -lt 60 ] && ! port_up "$APP_URL/home"; do sleep 1; i=$((i + 1)); done
    if port_up "$APP_URL/home"; then ok "Atelier at $APP_URL"; else fail "Atelier did not start. See $LOGS/atelier.log"; fi
  fi
  if port_up "$AGENT_URL/health"; then
    ok "Agent server already running at $AGENT_URL"
  else
    (cd "$ATELIER_DIR" && nohup npm run agent >"$LOGS/agent.log" 2>&1 & echo $! >"$LOGS/agent.pid")
    local j=0
    while [ $j -lt 30 ] && ! port_up "$AGENT_URL/health"; do sleep 1; j=$((j + 1)); done
    if port_up "$AGENT_URL/health"; then ok "Agent server at $AGENT_URL"; else fail "Agent server did not start. See $LOGS/agent.log"; fi
  fi
}

stop_services() {
  step "Stopping Atelier and the agent server"
  local name pid
  for name in atelier agent; do
    if [ -f "$LOGS/$name.pid" ]; then
      pid="$(cat "$LOGS/$name.pid")"
      pkill -P "$pid" 2>/dev/null; kill "$pid" 2>/dev/null && ok "Stopped $name"
      rm -f "$LOGS/$name.pid"
    fi
  done
}

connect_claude() {
  step "Connecting Claude Code to Atelier (in the Bap folder)"
  node_env
  have claude || { warn "Claude Code is not installed, skipped"; return 0; }
  local token
  token="$(curl -fsS --max-time 3 "$AGENT_URL/health" 2>/dev/null | sed -n 's/.*"token":"\([^"]*\)".*/\1/p')"
  [ -n "$token" ] || { fail "No token from the agent server. Is it running?"; return 1; }
  [ -d "$BAP_DIR" ] || { warn "No Bap folder, skipped"; return 0; }
  (
    cd "$BAP_DIR" || exit 1
    claude mcp remove atelier -s local >/dev/null 2>&1
    claude mcp add --transport http -s local atelier "$AGENT_URL/mcp" \
      --header "Authorization: Bearer $token" >/dev/null 2>&1
    if ! claude mcp list 2>/dev/null | grep -q '^xcode'; then
      claude mcp add --transport stdio -s local xcode -- xcrun mcpbridge >/dev/null 2>&1 && echo "  ✓ Xcode tools added to Claude Code"
    fi
  )
  if (cd "$BAP_DIR" && claude mcp list 2>/dev/null | grep -q '^atelier'); then
    ok "Claude Code in $BAP_DIR can reach Atelier (token refreshed)"
  else
    warn "Could not confirm the Atelier link. Run: cd $BAP_DIR && claude mcp list"
  fi
  if [ ! -f "$HOME/.claude.json" ] || ! grep -q '"oauthAccount"' "$HOME/.claude.json" 2>/dev/null; then
    todo "Sign in to Claude Code once: cd $BAP_DIR && claude (a browser window opens)."
  fi
}

open_chrome() {
  open -a "Google Chrome" "$1" 2>/dev/null || open "$1"
}

# ---------------------------------------------------------------------------
# Bap in the Simulator with live preview
# ---------------------------------------------------------------------------

run_bap() {
  step "Bap in the Simulator, live preview on"
  local art="$BAP_DIR/Art/Atelier/atelier-art.json"
  local dd="$BAP_DIR/build/atelier-preview"
  (cd "$BAP_DIR" && xcodebuild -project Bap/Bap.xcodeproj -scheme Bap -configuration Debug \
      -destination "platform=iOS Simulator,name=$SIM" -derivedDataPath "$dd" build >"$LOGS/bap-build.log" 2>&1) \
    || { fail "Bap did not build. See $LOGS/bap-build.log"; return 1; }
  ok "Built"
  local app
  app="$(find "$dd/Build/Products/Debug-iphonesimulator" -maxdepth 1 -name '*.app' | head -1)"
  xcrun simctl boot "$SIM" 2>/dev/null || true
  open -a Simulator
  xcrun simctl install "$SIM" "$app" || { fail "Install failed"; return 1; }
  SIMCTL_CHILD_ATELIER_ART_PATH="$art" xcrun simctl launch --terminate-running-process "$SIM" "$BAP_BUNDLE" >/dev/null \
    && ok "Running on $SIM, watching $art"
  printf '  Atelier should show "Simulator watching" within a few seconds.\n'
}

# ---------------------------------------------------------------------------
# Status and summary
# ---------------------------------------------------------------------------

status() {
  step "Status"
  node_env
  if port_up "$APP_URL/home"; then ok "Atelier: $APP_URL"; else fail "Atelier is not running (scripts/mac.sh start)"; fi
  if port_up "$AGENT_URL/health"; then ok "Agent server: $AGENT_URL"; else fail "Agent server is not running"; fi
  if have claude && [ -d "$BAP_DIR" ] && (cd "$BAP_DIR" && claude mcp list 2>/dev/null | grep -q '^atelier'); then
    ok "Claude Code (in bap) has Atelier"; else warn "Claude Code is not linked to Atelier"; fi
  if [ -d "$BAP_DIR/.git" ]; then ok "Bap on $(git -C "$BAP_DIR" rev-parse --abbrev-ref HEAD)"; fi
  if [ -f "$BAP_DIR/Art/Atelier/atelier-heartbeat.json" ]; then
    ok "Bap has written a live-preview heartbeat"
  fi
}

finish() {
  step "Your turn (the parts a script can't do)"
  printf '%s\n' "  1. Chrome opened Atelier Settings. Paste your Anthropic key under AI providers and press Test.
     (The key lives in the browser, so a script can't put it there.)
  2. In the editor, click the gamepad icon > Connect a game: Name Bap, Output Swift code, Create project.
     Press \"Choose Art/Atelier\". In the folder picker press Cmd+Shift+G, paste (already copied), Enter, then Open
     and Allow. (Chrome only lets you grant folder access by hand.)
  3. Run scripts/mac.sh bap to start Bap with live preview.
  Then follow the test guide from section 7."
  if [ -n "$MANUAL" ]; then
    step "Also needs you"
    printf '%s\n' "$MANUAL"
  fi
  printf '\nLogs: %s\n' "$LOGS"
}

# ---------------------------------------------------------------------------

bootstrap_if_needed() {
  # Run via curl | bash: get the repo, then hand over to its own copy of this script.
  if [ ! -f "$ATELIER_DIR/scripts/mac.sh" ]; then
    step "Getting Atelier"
    xcode-select -p >/dev/null 2>&1 || { xcode-select --install; fail "Finish the Command Line Tools install, then run this again."; exit 1; }
    mkdir -p "$PROJECTS"
    git clone "$ATELIER_REPO" "$ATELIER_DIR" || exit 1
  fi
  # Piped from curl, stdin is the download: give the real script the keyboard back.
  if [ -z "$SELF" ]; then exec /bin/bash "$ATELIER_DIR/scripts/mac.sh" "$@" </dev/tty; fi
}

main() {
  [ "$(uname)" = "Darwin" ] || { echo "This script is for macOS."; exit 1; }
  mkdir -p "$LOGS"
  local cmd="${1:-setup}"
  case "$cmd" in
    setup)
      bootstrap_if_needed "$@"
      bold "Atelier Mac setup"
      check_xcode
      install_tools || exit 1
      github_login || exit 1
      install_claude
      sync_atelier || exit 1
      sync_bap
      start_services
      connect_claude
      write_handshake
      printf '%s' "$BAP_DIR/Art/Atelier" | pbcopy
      open_chrome "$APP_URL/settings"
      finish
      ;;
    start)
      start_services
      connect_claude
      printf '%s' "$BAP_DIR/Art/Atelier" | pbcopy
      open_chrome "$APP_URL/home"
      status
      ;;
    bap) run_bap ;;
    stop) stop_services ;;
    status) status ;;
    *) sed -n '2,15p' "$0"; exit 1 ;;
  esac
}

main "$@"
