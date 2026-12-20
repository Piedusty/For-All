#!/usr/bin/env bash
# For All — Linux & ChromeOS Flex (Crostini) Installer Helper
set -euo pipefail

APP_NAME="For All"
INSTALL_DIR="$HOME/.local/opt/for-all"
BIN_LINK="$HOME/.local/bin/for-all"
DESKTOP_FILE="$HOME/.local/share/applications/for-all.desktop"
ICON_DIR="$HOME/.local/share/icons/hicolor/256x256/apps"
TAR_FILE="${1:-}"

if [ -z "$TAR_FILE" ]; then
  TAR_FILE="$(ls -1 For-All-*-linux-x64.tar.gz 2>/dev/null | head -n1 || true)"
fi

if [ -z "$TAR_FILE" ] || [ ! -f "$TAR_FILE" ]; then
  echo "Usage: bash install-linux.sh path/to/For-All-2.0.0-linux-x64.tar.gz"
  exit 1
fi

echo "[1/4] Installing required system libraries (if missing)..."
if command -v apt-get >/dev/null 2>&1; then
  sudo apt-get update -qq
  sudo apt-get install -y -qq libgtk-3-0 libnss3 libgbm1 libxss1 libxtst6 libnotify4 xdg-utils \
    libasound2t64 2>/dev/null || sudo apt-get install -y -qq libasound2 || true
fi

echo "[2/4] Extracting $TAR_FILE to $INSTALL_DIR..."
rm -rf "$INSTALL_DIR"
mkdir -p "$INSTALL_DIR" "$HOME/.local/bin" "$HOME/.local/share/applications" "$ICON_DIR"
tar -xzf "$TAR_FILE" -C "$INSTALL_DIR" --strip-components=1

chmod +x "$INSTALL_DIR/for-all"
[ -f "$INSTALL_DIR/chrome_crashpad_handler" ] && chmod +x "$INSTALL_DIR/chrome_crashpad_handler" || true
if [ -f "$INSTALL_DIR/chrome-sandbox" ]; then
  # Unprivileged Crostini containers sometimes disallow SUID; use wrapper fallback cleanly
  sudo chown root:root "$INSTALL_DIR/chrome-sandbox" 2>/dev/null && sudo chmod 4755 "$INSTALL_DIR/chrome-sandbox" 2>/dev/null || true
fi

if [ -f "$INSTALL_DIR/resources/icons/icon-256.png" ]; then
  cp "$INSTALL_DIR/resources/icons/icon-256.png" "$ICON_DIR/for-all.png"
fi

echo "[3/4] Creating launcher optimized for ChromeOS Flex Crostini & Linux..."
cat > "$BIN_LINK" <<'EOF'
#!/usr/bin/env bash
FLAGS=(--ozone-platform-hint=auto --enable-features=UseOzonePlatform,WaylandWindowDecorations --enable-gpu-rasterization)
if [ -f "$HOME/.local/opt/for-all/chrome-sandbox" ] && [ ! -u "$HOME/.local/opt/for-all/chrome-sandbox" ]; then
  FLAGS+=(--no-sandbox)
fi
exec "$HOME/.local/opt/for-all/for-all" "${FLAGS[@]}" "$@"
EOF
chmod +x "$BIN_LINK"

echo "[4/4] Registering app menu / ChromeOS shelf shortcut..."
cat > "$DESKTOP_FILE" <<EOF
[Desktop Entry]
Name=$APP_NAME
Comment=Zero-API Multi-AI Desktop Workspace
Exec=$BIN_LINK %U
Icon=for-all
Terminal=false
Type=Application
StartupWMClass=For All
Categories=Utility;Network;
EOF
update-desktop-database "$HOME/.local/share/applications" 2>/dev/null || true

echo ""
echo "Done! Launch 'For All' from your ChromeOS App Launcher / Linux Apps menu, or run: $BIN_LINK"
