<div align="center">
  <img src="./assets/icons/icon-128.png" alt="For All Logo" width="96" height="96" />
  <h1>For All (∀)</h1>
  <p><strong>A fast, zero-API multi-AI desktop workspace for Windows &amp; Linux — run ChatGPT, Claude, Duck.ai, OpenAI Codex, Antigravity Hub, DeepSeek, Perplexity &amp; more side by side in independent persistent sessions.</strong></p>

  <p>
    <a href="../../releases/latest">
      <img src="https://img.shields.io/badge/Releases-Download%20Latest-f3ad90?style=for-the-badge&logo=github&logoColor=25150e" alt="Download Latest Release" />
    </a>
    <img src="https://img.shields.io/badge/Platforms-Windows%20%7C%20Linux%20(Wayland%2FX11)-2dd4a4?style=for-the-badge" alt="Platforms" />
    <img src="https://img.shields.io/badge/Electron-43-47848F?style=for-the-badge&logo=electron&logoColor=white" alt="Electron 43" />
    <img src="https://img.shields.io/badge/React-19-61DAFB?style=for-the-badge&logo=react&logoColor=black" alt="React 19" />
    <img src="https://img.shields.io/badge/TypeScript-5.8-3178C6?style=for-the-badge&logo=typescript&logoColor=white" alt="TypeScript 5.8" />
    <img src="https://img.shields.io/badge/APIs-Zero%20Required-10A37F?style=for-the-badge" alt="Zero APIs Required" />
  </p>
</div>

---

## What's New in `v1.1.0`

- **First-Class Ubuntu / Linux Wayland Support** — Auto-selects native Wayland on Wayland desktops (Ubuntu 24.04 / 26.04 GNOME) to eliminate XWayland GPU crashes and fix maximize/restore bounds, with `--wayland`, `--x11`, and `--software` launcher flags and ChromeOS Flex Crostini compatibility preserved.
- **Duck.ai Built In** — Added **Duck.ai** (`https://duck.ai/`) to the AI provider list and starter tabs (hibernated by default) for free anonymous chat with GPT, Claude, Mistral, and open models.
- **OpenAI Codex Integration** — Added **Codex Web** (`https://chatgpt.com/codex/`) as a persistent AI tab plus local **`codex` CLI** detection and one-click terminal launching (`ptyxis`, `gnome-terminal`, `konsole`, `x-terminal-emulator`, Windows `cmd`, macOS `Terminal`).
- **Google Antigravity & Antigravity IDE Integration** — Detects your installed **Antigravity IDE** (`Launch` / `Open Folder…`) and connects to **Antigravity CLI Web UI (`agy --hub`)** directly inside a **For All** tab, automatically capturing the local `#t=` sign-in token URL and shutting down app-managed hubs on exit.
- **Rebuilt RAM Optimization & Live `MB` Pill Feedback** — Measures honest proportional memory (**PSS** via `/proc/<pid>/smaps_rollup` on Linux, Private Bytes on Windows), sweeps hidden/orphaned views, clears `defaultSession` + HTTP + V8 bytecode caches, waits for renderer PIDs to exit before re-measuring, and flashes **`Optimizing…` → `−XX MB` / `Cleaned`** right on the toolbar `MB` pill.
- **Wayland Screen Capture & UI Polish** — Uses `org.freedesktop.portal.Screenshot` first on Linux Wayland with `desktopCapturer` fallback, fixes divider snap-to-left on Wayland drag start, enables dark/light native scrollbars via `color-scheme`, and detects Snap/Flatpak browsers (Brave, Chrome, Chromium) automatically.
- **Cross-Platform Installer Polish** — `install-linux.sh` skips `sudo apt-get` when runtime libraries (including Ubuntu `t64` packages) are already present, clears `ELECTRON_RUN_AS_NODE` in the launcher, installs all 5 icon sizes, and validates the `.desktop` entry.

---

## Feature Tour

### Split Workspaces — Triple, Dual &amp; Quad 2×2

Organize live AI views side by side with physically exposed `6px` dividers, a 2D Quad crosshair, per-pane zoom (`− / 100% / +`), hibernate toggles, layout lock, and a slide-up **Broadcast Prompt Bar**.

<table>
  <tr>
    <td align="center"><strong>Triple Split Workspace + Broadcast Bar</strong></td>
    <td align="center"><strong>Quad 2×2 Split with 2D Crosshair</strong></td>
  </tr>
  <tr>
    <td><img src="./docs/screenshots/split-workspace.png" alt="Triple Split Workspace and Broadcast Bar" /></td>
    <td><img src="./docs/screenshots/quad-workspace.png" alt="Quad 2x2 Split Workspace" /></td>
  </tr>
</table>

### Local Coding Agents &amp; AI Directory

Launch **Antigravity IDE**, start &amp; embed **Antigravity Hub (`agy --hub`)**, open **Codex CLI** in your terminal, or open **Duck.ai**, **Codex Web**, **ChatGPT**, **Claude**, **DeepSeek**, **Perplexity**, **Grok**, **Copilot**, **Mistral**, **Qwen**, and **Meta AI** in persistent sessions.

<table>
  <tr>
    <td align="center"><strong>Launcher &amp; Local Coding Agents</strong></td>
    <td align="center"><strong>Built-In AI Websites &amp; Auth Badges</strong></td>
  </tr>
  <tr>
    <td><img src="./docs/screenshots/launcher-local-agents.png" alt="New AI Tab Launcher and Local Coding Agents" /></td>
    <td><img src="./docs/screenshots/ai-providers-list.png" alt="AI Provider List with Duck.ai, Codex, and Antigravity" /></td>
  </tr>
</table>

### Embedded Antigravity Hub (`agy --hub`)

When `agy` is installed, clicking **Start &amp; Open** launches `agy --hub`, captures its local `#t=` sign-in token automatically, and embeds the full visual Antigravity UI inside a **For All** tab.

<p align="center">
  <img src="./docs/screenshots/antigravity-hub-embedded.png" alt="Google Antigravity Hub running inside a For All tab" width="88%" />
</p>

### Token &amp; Quality Prompt Optimizer, Scratchpad &amp; Command Palette

<table>
  <tr>
    <td align="center"><strong>Zero-API Prompt Optimizer</strong></td>
    <td align="center"><strong>Cross-AI Scratchpad &amp; Answer Collector</strong></td>
  </tr>
  <tr>
    <td><img src="./docs/screenshots/prompt-optimizer.png" alt="Prompt Optimizer" /></td>
    <td><img src="./docs/screenshots/scratchpad.png" alt="Cross-AI Scratchpad" /></td>
  </tr>
</table>

<p align="center">
  <img src="./docs/screenshots/command-palette.png" alt="Command Palette" width="70%" />
</p>

### 11 Themes, Real RAM Optimization &amp; Custom Global Hotkeys

<table>
  <tr>
    <td align="center"><strong>Yotsuba Dark (Default)</strong></td>
    <td align="center"><strong>Tokyo Night Light (System / Light / Dark)</strong></td>
  </tr>
  <tr>
    <td><img src="./docs/screenshots/settings-themes.png" alt="Settings Appearance Dark Theme" /></td>
    <td><img src="./docs/screenshots/settings-tokyo-light.png" alt="Settings Appearance Light Theme" /></td>
  </tr>
  <tr>
    <td align="center"><strong>Live PSS RAM Telemetry &amp; Low-End Mode</strong></td>
    <td align="center"><strong>Customizable Shortcuts &amp; Global Snip</strong></td>
  </tr>
  <tr>
    <td><img src="./docs/screenshots/settings-performance.png" alt="Settings Performance and RAM Optimization" /></td>
    <td><img src="./docs/screenshots/settings-hotkeys.png" alt="Settings Hotkeys" /></td>
  </tr>
</table>

---

## Core Features

- **Real Multi-AI Views (Zero APIs, Zero `<iframe>`s)** — Electron `BaseWindow` + `WebContentsView` with independent `persist:` session partitions per provider (plus optional separate-account sessions).
- **Unified Tab Strip &amp; Split Workspaces** — Seamless switching between single AI tabs and **Dual**, **Triple (3 Columns)**, **Triple (Main + 2)**, and **Quad 2×2** splits with zero reloads.
- **Smooth Resizable Dividers &amp; Layout Lock** — Transparent drag shield, minimum pane bounds, double-click tween reset, and layout lock (`🔒`).
- **Global Snipping &amp; Annotation Tool** — Capture any screen region and annotate with **Arrow**, **Box**, **Freehand Pen**, **Blur/Redact**, **Text**, 6 color swatches, and **Undo**, then **Paste into AI**, **Copy**, or **Save PNG**. On Linux Wayland, uses `org.freedesktop.portal.Screenshot` with `desktopCapturer` fallback.
- **Clip &amp; Snip History** — Stores your last 10 screenshots and recent prompts for one-click reuse.
- **Prompt Optimizer &amp; Prompt Library** — Instant local filler-stripping &amp; restructuring across 4 modes (*Quality First*, *Min Tokens*, *Code &amp; Build*, *Deep Analysis*), plus optional meta-prompt handoff to your logged-in AI.
- **Cross-AI Scratchpad &amp; Broadcast Prompt Bar** — Pin answers (`+ Pin Clipboard`), keep auto-saved notes, synthesize across AIs, and broadcast one prompt to multiple split panes.
- **11 Themes + System / Light / Dark + Fluid Animations** — Yotsuba, Tokyo Night, Monochrome, Lavender, Midnight Dusk, Nord, Strawberry Daiquiri, Tako, Teal &amp; Turquoise, Tidal Wave, and Yin &amp; Yang, with native matching scrollbars.
- **Real RAM Optimization &amp; Low-End PC Mode** — Click the **`… MB` pill** in the toolbar (or **Optimize RAM Now** in Settings) to sleep hidden tabs, sweep orphaned views, clear HTTP + V8 bytecode caches, and reclaim memory with honest PSS/Private RAM telemetry. Low-End Mode adds Chromium boot flags (`--enable-low-end-device-mode`, `--renderer-process-limit=3`, `--js-flags=--max-old-space-size=384`, `50 MB` disk cache cap).

---

## Authentication Compatibility

| Provider | Sign-In Inside `For All` | Notes |
| --- | --- | --- |
| **Duck.ai** | No login needed | Free anonymous tier works immediately; optional DuckDuckGo login for Plus/Pro. |
| **ChatGPT, Codex Web, Claude, DeepSeek, Perplexity, Grok, Mistral, Qwen** | Email / Password / Magic Link | Works directly inside persistent Electron sessions. |
| **Antigravity Hub (`agy --hub`)** | Local CLI auth | Authenticates through your `agy` CLI session and connects over loopback (`http://127.0.0.1:4400/#t=...`). |
| **Copilot** | Microsoft Account | Email/password or authenticator app works best (passkeys may require a standard browser). |
| **Meta AI** | Meta Account | Direct web session. |
| **Gemini** *(or any "Continue with Google" button)* | Blocked by Google | Google blocks `accounts.google.com` OAuth in embedded Electron views. Use the built-in **Open in Chrome** button instead (detects Chrome, Chromium, and Brave — including Snap/Flatpak on Linux). |

---

## Installation

### Linux (Ubuntu 24.04 / 26.04, Debian, Fedora &amp; ChromeOS Flex Crostini)

Download **`For-All-2.0.0-linux-x64.tar.gz`** and **`install-linux.sh`** from [**GitHub Releases**](../../releases/latest) (or install the `.deb` / `.AppImage` asset when attached):

```bash
bash install-linux.sh For-All-2.0.0-linux-x64.tar.gz
```

This installs **For All** cleanly into `~/.local/opt/for-all/`, registers `~/.local/bin/for-all`, installs 16–256 px icons, and adds the **For All** entry to your app menu. Existing data under `~/.config/for-all-electron/` is preserved across updates.

**Optional launcher flags:**
```bash
for-all --wayland    # Force native Wayland (default on Wayland desktops like Ubuntu GNOME)
for-all --x11        # Force X11 / XWayland (default on X11 desktops & Crostini)
for-all --software   # Force CPU software rendering if graphics flicker
```

> **Note (Ubuntu 24.04+ / 26.04 AppArmor userns):** User-local installs without `sudo` run with `--no-sandbox` automatically. To enable the Chromium SUID sandbox helper instead:
> ```bash
> sudo chown root:root ~/.local/opt/for-all/chrome-sandbox && sudo chmod 4755 ~/.local/opt/for-all/chrome-sandbox
> ```

### Windows (x64)

Download **`For-All-Setup-2.0.0.exe`** from [**GitHub Releases**](../../releases/latest) *(or build fresh from source with `npm run dist:win`)*:
1. Run `For-All-Setup-2.0.0.exe`. *(If Windows SmartScreen appears for an unsigned build, click **More info → Run anyway**.)*
2. Choose your install directory and shortcuts (**Desktop** &amp; **Start Menu**).
3. Launch **For All** — existing data under `%APPDATA%\for-all-electron\` is preserved across updates and uninstalls.

### Optional Local Coding CLIs

- **Antigravity CLI (`agy`)** — enables embedded **Antigravity Hub (`agy --hub`)**:
  - Linux/macOS: `(command -v curl >/dev/null 2>&1 && curl -fsSL https://antigravity.google/cli/install.sh || wget -qO- https://antigravity.google/cli/install.sh) | bash`
  - Windows (PowerShell): `irm https://antigravity.google/cli/install.ps1 | iex`
- **OpenAI Codex CLI (`codex`)** — enables terminal launching from **For All**:
  - All platforms (Node.js): `npm install -g @openai/codex`

---

## Default Keyboard Shortcuts

Every shortcut can be customized in **Settings → Hotkeys**.

| Action | Default | Action | Default |
| --- | --- | --- | --- |
| Snip Screenshot *(global)* | `Ctrl+Shift+S` | Broadcast Prompt Bar | `Ctrl+B` |
| Prompt Optimizer | `Ctrl+Shift+O` | Find in Page | `Ctrl+F` |
| Command Palette | `Ctrl+K` | Reload Active Pane | `Ctrl+R` |
| Prompt Library | `Ctrl+Shift+P` | Single / Dual / Triple / Quad | `Ctrl+Shift+1..4` |
| Clip &amp; Snip History | `Ctrl+Shift+H` | New Tab / Close Tab | `Ctrl+T` / `Ctrl+W` |
| Cross-AI Scratchpad | `Ctrl+Shift+N` | Switch Tabs | `Ctrl+Tab` / `Ctrl+1..9` |

---

## Building from Source

**Requirements:** Node.js 22+ LTS (tested on `v24.24.0`).

```bash
# 1. Install dependencies
npm install

# 2. Download the Electron binary (if skipped by npm install scripts)
node node_modules/electron/install.js

# 3. Type-check and build
npm run typecheck
npm run build

# 4. Run locally
npm run dev:start

# 5. Package
npm run dist:win         # Windows NSIS installer (run on Windows)
npm run dist:linux:all   # Linux .deb, .AppImage & .tar.gz (run on Linux)
```

---

## Security &amp; Privacy

- **Zero API keys required** — no AI API clients, endpoints, or tokens stored in the codebase.
- **Strict view isolation** — AI and local-hub `WebContentsView`s run sandboxed (`contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`) with **no preload script**.
- **In-app link containment** — External links open inside internal tabs (configurable); auth popups stay inside the parent AI's session partition.
- **Local storage only** — Layouts, prompts, scratchpad notes, snip history, and session partitions live solely under `~/.config/for-all-electron/` (Linux) or `%APPDATA%\for-all-electron\` (Windows).

---

## Project Structure

```text
for-all-electron/
├── electron/
│   ├── main/            # AppController, ViewPool, SessionRegistry, MemoryGuard, SnipService, LocalIntegrations, linux-env
│   └── preload/         # Narrow typed contextBridge API (shell, overlay, toast & snip windows only)
├── shared/              # Types, layout math, 11 themes, hotkeys, optimizer, providers (incl. Duck.ai, Codex, Antigravity), prompts
├── src/
│   ├── shell/           # Tab strip, toolbar, RAM pill feedback, tile headers, zoom, lock, gutters, broadcast bar
│   ├── overlay/         # Settings, Launcher & Local Agents, Prompt Optimizer, Library, History, Scratchpad, Palette
│   ├── toast/           # Dedicated topmost floating toast WebContentsView
│   ├── snip/            # Fullscreen capture & annotation window
│   └── shared/          # Design tokens, icons, dynamic theme & color-scheme hook
├── docs/screenshots/    # Internal feature screenshots used in this README
├── assets/icons/        # For All (∀) PNG icons (16–256 px) & Windows .ico
├── scripts/             # Linux tarball builder & Ubuntu/Crostini installer script
├── .github/workflows/   # Linux release workflow
├── package.json         # Scripts & electron-builder config
└── vite.config.ts       # Multi-page Vite renderer build
```
