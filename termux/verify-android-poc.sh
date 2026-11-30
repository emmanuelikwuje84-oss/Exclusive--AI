#!/data/data/com.termux/files/usr/bin/bash
set -euo pipefail

# EXCLUSIVE AI — Phase 1 Mandatory Android 11 PoC Test Verifier (Tests 5–10)
# Run inside Termux or against the local bridge to validate local Python & Git execution.

WORK_DIR="$HOME/exclusive-projects/poc-verify"
rm -rf "$WORK_DIR"
mkdir -p "$WORK_DIR"
cd "$WORK_DIR"

echo "[TEST 5] Checking python --version..."
python3 --version

echo "[TEST 6-7] Creating main.py..."
cat << 'EOF' > main.py
print("EXCLUSIVE LOCAL DEVELOPMENT WORKS")
EOF

echo "[TEST 8] Executing python main.py..."
OUTPUT="$(python3 main.py)"
echo "Output: $OUTPUT"
if [ "$OUTPUT" != "EXCLUSIVE LOCAL DEVELOPMENT WORKS" ]; then
  echo "FAILED: Unexpected output"
  exit 1
fi

echo "[TEST 9-10] Verifying local Git tracking..."
git init -q
git config user.email "poc@exclusive.local"
git config user.name "EXCLUSIVE PoC"
git add main.py
git commit -q -m "Initial PoC commit"
echo "# modified" >> main.py
git status --short

echo ""
echo "Local Termux PoC script checks passed on $(uname -m)."
