#!/data/data/com.termux/files/usr/bin/bash
set -euo pipefail

# EXCLUSIVE AI — Phase 1 Android 11 Termux Local Runtime Bootstrap
# Run inside Termux once to install local runtimes and start the authenticated loopback bridge.

EXCLUSIVE_HOME="$HOME/.exclusive"
PROJECTS_DIR="$HOME/exclusive-projects"
TOKEN_FILE="$EXCLUSIVE_HOME/bridge.token"
BRIDGE_SCRIPT="$EXCLUSIVE_HOME/exclusive_bridge.mjs"
PORT="4789"

echo "[EXCLUSIVE] Updating Termux packages..."
pkg update -y && pkg upgrade -y

echo "[EXCLUSIVE] Installing core runtimes (python, nodejs-lts, git, openssh)..."
pkg install -y python nodejs-lts git openssh openssl-tool

mkdir -p "$EXCLUSIVE_HOME" "$PROJECTS_DIR"

if [ ! -f "$TOKEN_FILE" ]; then
  openssl rand -hex 32 > "$TOKEN_FILE"
  chmod 600 "$TOKEN_FILE"
fi

echo "[EXCLUSIVE] Optional: attempting code-server installation via tur-repo..."
if pkg install -y tur-repo 2>/dev/null; then
  pkg install -y code-server || echo "[EXCLUSIVE] code-server unavailable on this ABI; exclusive_bridge.mjs remains active."
else
  echo "[EXCLUSIVE] tur-repo not available; continuing with exclusive_bridge.mjs."
fi

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
if [ -f "$SCRIPT_DIR/exclusive_bridge.mjs" ]; then
  cp "$SCRIPT_DIR/exclusive_bridge.mjs" "$BRIDGE_SCRIPT"
fi

echo ""
echo "=========================================================="
echo "EXCLUSIVE Local Termux Runtime Ready"
echo "Projects directory : $PROJECTS_DIR"
echo "Loopback endpoint  : http://127.0.0.1:$PORT"
echo "Bridge token file  : $TOKEN_FILE"
echo "Token (paste into Settings -> Local Android Runtime):"
cat "$TOKEN_FILE"
echo "=========================================================="
echo "Starting bridge daemon on 127.0.0.1:$PORT..."
EXCLUSIVE_PROJECTS_DIR="$PROJECTS_DIR" EXCLUSIVE_BRIDGE_TOKEN="$(cat "$TOKEN_FILE")" node "$BRIDGE_SCRIPT"
