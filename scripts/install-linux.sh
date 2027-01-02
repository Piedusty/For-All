#!/usr/bin/env bash
# For All — Linux (Ubuntu / Debian / Fedora) & ChromeOS Flex (Crostini) Installer
set -euo pipefail

APP_NAME="For All"
INSTALL_DIR="$HOME/.local/opt/for-all"
BIN_LINK="$HOME/.local/bin/for-all"
DESKTOP_FILE="$HOME/.local/share/applications/for-all.desktop"
ICON_BASE="$HOME/.local/share/icons/hicolor"
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
TAR_FILE="${1:-}"

if [ -z "$TAR_FILE" ]; then
  TAR_FILE="$(find . "$SCRIPT_DIR" -maxdepth 1 -name 'For-All-*-linux-x64.tar.gz' -type f 2>/dev/null | head -n1 || true)"
fi

if [ -z "$TAR_FILE" ] || [ ! -f "$TAR_FILE" ]; then
  echo "Usage: bash install-linux.sh path/to/For-All-<version>-linux-x64.tar.gz"
  exit 1
fi

IS_CROSTINI=0
if [ -e /dev/.cros_milestone ] || [ -n "${SOMMELIER_VERSION:-}" ] || [ -x /usr/bin/garcon-url-handler ]; then
  IS_CROSTINI=1
fi

echo "[1/4] Checking required Chromium/Electron runtime libraries..."
if [ "${FOR_ALL_SKIP_SUDO:-0}" != "1" ] && command -v apt-get >/dev/null 2>&1 && command -v dpkg >/dev/null 2>&1; then
  REQUIRED_PKGS=(
    libgtk-3-0 libnss3 libnspr4 libatk1.0-0 libatk-bridge2.0-0 libcups2 libdrm2
    libxkbcommon0 libxcomposite1 libxdamage1 libxfixes3 libxrandr2 libpango-1.0-0
    libcairo2 libgbm1 libxss1 libxtst6 libnotify4 xdg-utils
  )
  MISSING_PKGS=()
  for pkg in "${REQUIRED_PKGS[@]}"; do
    # Accept Ubuntu 24.04+/26.04+ t64 renamed virtual/ABI packages (e.g. libgtk-3-0t64)
    if ! dpkg -s "$pkg" >/dev/null 2>&1 && ! dpkg -s "${pkg}t64" >/dev/null 2>&1; then
      MISSING_PKGS+=("$pkg")
    fi
  done
  HAS_ASOUND=0
  if dpkg -s libasound2t64 >/dev/null 2>&1 || dpkg -s libasound2 >/dev/null 2>&1; then
    HAS_ASOUND=1
  fi
  if [ "${#MISSING_PKGS[@]}" -gt 0 ] || [ "$HAS_ASOUND" -eq 0 ]; then
    echo "Installing missing libraries: ${MISSING_PKGS[*]} $([ "$HAS_ASOUND" -eq 0 ] && echo 'libasound2t64|libasound2' || true)"
    sudo apt-get update -qq || true
    if [ "${#MISSING_PKGS[@]}" -gt 0 ]; then
      sudo apt-get install -y -qq "${MISSING_PKGS[@]}" || true
    fi
    if [ "$HAS_ASOUND" -eq 0 ]; then
      sudo apt-get install -y -qq libasound2t64 2>/dev/null || sudo apt-get install -y -qq libasound2 || true
    fi
  else
    echo "All required runtime libraries are already installed."
  fi
fi

echo "[2/4] Extracting $TAR_FILE to $INSTALL_DIR..."
mkdir -p "$HOME/.local/opt" "$HOME/.local/bin" "$HOME/.local/share/applications" "$ICON_BASE"
STAGE_DIR="$HOME/.local/opt/.for-all-staging-$$"
rm -rf "$STAGE_DIR"
mkdir -p "$STAGE_DIR"
tar -xzf "$TAR_FILE" -C "$STAGE_DIR" --strip-components=1
if [ ! -f "$STAGE_DIR/for-all" ]; then
  rm -rf "$STAGE_DIR"
  echo "Error: extracted archive did not contain 'for-all' binary. Existing install untouched."
  exit 1
fi
rm -rf "$INSTALL_DIR"
mv "$STAGE_DIR" "$INSTALL_DIR"

# Ensure readable/executable bits even if tarball came from a non-POSIX filesystem
chmod -R a+rX "$INSTALL_DIR"
chmod +x "$INSTALL_DIR/for-all"
[ -f "$INSTALL_DIR/chrome_crashpad_handler" ] && chmod +x "$INSTALL_DIR/chrome_crashpad_handler" || true

# Try enabling Chromium SUID sandbox helper on desktop Linux only if non-interactive sudo works or user runs interactively
if [ "$IS_CROSTINI" -eq 0 ] && [ -f "$INSTALL_DIR/chrome-sandbox" ] && [ "${FOR_ALL_SKIP_SUDO:-0}" != "1" ]; then
  if sudo -n chown root:root "$INSTALL_DIR/chrome-sandbox" 2>/dev/null && sudo -n chmod 4755 "$INSTALL_DIR/chrome-sandbox" 2>/dev/null; then
    echo "Enabled SUID chrome-sandbox."
  fi
fi

for sz in 16 32 48 128 256; do
  if [ -f "$INSTALL_DIR/resources/icons/icon-${sz}.png" ]; then
    mkdir -p "$ICON_BASE/${sz}x${sz}/apps"
    cp "$INSTALL_DIR/resources/icons/icon-${sz}.png" "$ICON_BASE/${sz}x${sz}/apps/for-all.png"
  fi
done
if command -v gtk-update-icon-cache >/dev/null 2>&1; then
  gtk-update-icon-cache -f -t "$ICON_BASE" >/dev/null 2>&1 || true
fi

echo "[3/4] Creating Linux launcher at $BIN_LINK..."
cat > "$BIN_LINK" <<'EOF'
#!/usr/bin/env bash
# Clear ELECTRON_RUN_AS_NODE in case launched from VS Code / another Electron terminal
unset ELECTRON_RUN_AS_NODE

APP_DIR="$HOME/.local/opt/for-all"
IS_CROSTINI=0
if [ -e /dev/.cros_milestone ] || [ -n "${SOMMELIER_VERSION:-}" ] || [ -x /usr/bin/garcon-url-handler ]; then
  IS_CROSTINI=1
fi

# Auto-select Ozone platform:
# - Desktop Wayland (e.g. Ubuntu 24.04/26.04 GNOME): native Wayland (smooth HW accel & exact bounds)
# - Desktop X11 or ChromeOS Flex Crostini: X11
if [ "$IS_CROSTINI" -eq 1 ]; then
  OZONE="x11"
elif [ "${XDG_SESSION_TYPE:-}" = "wayland" ] || [ -n "${WAYLAND_DISPLAY:-}" ]; then
  OZONE="wayland"
else
  OZONE="x11"
fi

SOFT=0
PASS_ARGS=()
for arg in "$@"; do
  case "$arg" in
    --wayland) OZONE="wayland" ;;
    --x11) OZONE="x11" ;;
    --software) SOFT=1 ;;
    *) PASS_ARGS+=("$arg") ;;
  esac
done

FLAGS=("--ozone-platform=$OZONE")
if [ "$OZONE" = "wayland" ]; then
  FLAGS+=("--disable-features=Vulkan")
fi

# Only disable /dev/shm usage inside Crostini or when /dev/shm isn't writable/usable
if [ "$IS_CROSTINI" -eq 1 ] || [ ! -d /dev/shm ] || [ ! -w /dev/shm ]; then
  FLAGS+=("--disable-dev-shm-usage")
fi

if [ "$SOFT" -eq 1 ]; then
  export FOR_ALL_SOFTWARE=1
  export LIBGL_ALWAYS_SOFTWARE=1
  FLAGS+=("--disable-gpu" "--disable-gpu-compositing")
else
  FLAGS+=("--ignore-gpu-blocklist" "--enable-gpu-rasterization")
  if [ "$IS_CROSTINI" -eq 1 ]; then
    FLAGS+=("--disable-gpu-sandbox")
  fi
fi

# Fall back to --no-sandbox when Crostini or chrome-sandbox lacks SUID root bit (e.g. user-local Ubuntu install)
if [ "$IS_CROSTINI" -eq 1 ]; then
  FLAGS+=("--no-sandbox")
elif [ -f "$APP_DIR/chrome-sandbox" ] && [ ! -u "$APP_DIR/chrome-sandbox" ]; then
  FLAGS+=("--no-sandbox")
fi

exec "$APP_DIR/for-all" "${FLAGS[@]}" "${PASS_ARGS[@]}"
EOF
chmod +x "$BIN_LINK"

echo "[4/4] Registering desktop launcher entry at $DESKTOP_FILE..."
EXEC_CMD="$BIN_LINK"
case "$EXEC_CMD" in
  *\ *) EXEC_CMD="\"$EXEC_CMD\"" ;;
esac
cat > "$DESKTOP_FILE" <<EOF
[Desktop Entry]
Name=$APP_NAME
Comment=Zero-API Multi-AI Desktop Workspace
Exec=$EXEC_CMD %U
Icon=for-all
Terminal=false
Type=Application
StartupWMClass=for-all
Categories=Utility;Network;
Keywords=AI;ChatGPT;Claude;DeepSeek;Perplexity;Workspace;
EOF
update-desktop-database "$HOME/.local/share/applications" 2>/dev/null || true

echo ""
if [ "$IS_CROSTINI" -eq 1 ]; then
  echo "Done! Launch 'For All' from your ChromeOS App Launcher (Linux apps) or run: for-all"
else
  echo "Done! Launch 'For All' from your Ubuntu App Grid / Activities menu or run: for-all"
fi
echo "Flags: for-all --wayland | for-all --x11 | for-all --software"
if [ "$IS_CROSTINI" -eq 1 ] && [ -e /dev/dri/renderD128 ] && ! id -nG "$USER" | tr ' ' '\n' | grep -qx 'render'; then
  echo "GPU Tip: Add your user to the 'render' group for smoother VirGL acceleration:"
  echo "  sudo usermod -aG render \"$USER\"   (then right-click Terminal -> Shut down Linux)"
fi
