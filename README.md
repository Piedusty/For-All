<div align="center">
  <img src="./assets/icons/icon-128.png" alt="For All Logo" width="96" height="96" />
  <h1>For All (∀)</h1>
  <p><strong>A lightweight, zero-API multi-AI desktop workspace for Windows &amp; Linux.</strong><br />
  Run ChatGPT, Claude, Duck.ai, OpenAI Codex, Google Antigravity Hub, DeepSeek, Perplexity &amp; more side by side in independent, persistent sessions — with split workspaces, a built-in Document Vault, annotated screen snipping, prompt optimization, OTA updates, and real RAM optimization.</p>

  <p>
    <a href="https://github.com/Piedusty/For-All/releases/latest">
      <img src="https://img.shields.io/github/v/release/Piedusty/For-All?style=for-the-badge&color=f3ad90&labelColor=25150e&label=Download" alt="Download Latest Release" />
    </a>
    <img src="https://img.shields.io/badge/Platforms-Windows%20%7C%20Linux%20(Wayland%2FX11)-2dd4a4?style=for-the-badge" alt="Platforms" />
    <img src="https://img.shields.io/badge/Electron-43-47848F?style=for-the-badge&logo=electron&logoColor=white" alt="Electron 43" />
    <img src="https://img.shields.io/badge/React-19-61DAFB?style=for-the-badge&logo=react&logoColor=black" alt="React 19" />
    <img src="https://img.shields.io/badge/TypeScript-5.8-3178C6?style=for-the-badge&logo=typescript&logoColor=white" alt="TypeScript 5.8" />
    <img src="https://img.shields.io/badge/APIs-Zero%20Required-10A37F?style=for-the-badge" alt="Zero APIs Required" />
    <a href="./LICENSE">
      <img src="https://img.shields.io/badge/License-MIT-e5c07b?style=for-the-badge" alt="MIT License" />
    </a>
  </p>

  <p>
    <a href="#whats-new-in-v121">What's New</a> •
    <a href="#feature-tour">Screenshots</a> •
    <a href="#core-features">Features</a> •
    <a href="#installation">Install</a> •
    <a href="#default-keyboard-shortcuts">Shortcuts</a> •
    <a href="#security--privacy">Security</a> •
    <a href="#building-from-source">Build</a>
  </p>
</div>

<p align="center">
  <img src="./docs/screenshots/split-workspace.png" alt="For All v1.2.1 Triple Split Workspace with Official Logos and Broadcast Prompt Bar" width="100%" />
</p>

---

## Why For All?

Most multi-AI apps charge extra subscriptions, ask for API keys, or bury chats inside sluggish browser tabs and `<iframe>` wrappers. **For All** gives you the real web apps you already use — inside a fast, native-feeling desktop workspace built on Electron `BaseWindow` + sandboxed `WebContentsView`s — with **zero API keys required** and **real memory management**.

---

## What's New in `v1.2.1`

- **Single-Renderer App Chrome (~45% Less Idle RAM)** — Unified the tab shell, all modals/overlays (Settings, File Container, Command Palette, Scratchpad, Launcher, Overflow Capsule), and toast notices into **one** lazy-loaded Chromium renderer instead of three, keeping **100% of features**.
- **Real V8/Blink RAM Purge & Tighter Low-End Mode** — Clicking the **`MB` pill** or toggling **Low-End Mode** sleeps hidden tabs (respecting **Auto-Hibernate Shield**), clears HTTP + V8 bytecode caches on AI partitions only, triggers CDP `HeapProfiler.collectGarbage` + critical memory pressure notifications on live views, and runs main-process GC. Low-End Mode now caps disk/media cache (`32 MB` / `8 MB`), limits renderers (`2`), caps V8 old space (`256 MB`), and auto-hibernates after **3 minutes**.
- **Zero-Blink Split Divider Drag** — Kept `shellView`'s root permanently transparent with an inlined drag shield so dragging or releasing split dividers never flashes an opaque frame over live AI panes.
- **Built on `v1.2.0` → `v1.1.2`** — **Document Vault (File Container)**, **built-in OTA Updates** with SHA-256 verification, **smooth 1:1 Sync Scroll**, **official bundled logos** for all 13 AI providers & local agents, **Collapsible Tab Bar (`∀ → A` flip)**, **Sliding Icon Capsule**, **Fluid Animations**, slim arrowless scrollbars, and 14 new productivity features.

| Metric | Before (`v1.2.0`) | After (`v1.2.1`) | Change |
| --- | :---: | :---: | :---: |
| Idle RAM (PSS) | ~519 MB | **~288 MB** | **~45% lower** |
| Shell renderer alone | 112 MB | **57 MB** | **−55 MB** |
| Opening Settings / Vault / modals | +115 MB | **+13 MB** | **−102 MB** |
| Showing a toast notification | +115 MB | **+0 MB** | **Eliminated** |
| Simulated heavy tab purge | 176 MB | **40 MB** | **−77%** |

---

## Feature Tour

### Split Workspaces, Collapsible Tab Bar &amp; Sliding Icon Capsule

Arrange live AI views in **Dual**, **Triple (3 Columns)**, **Triple (Main + 2)**, or **Quad 2×2** layouts with `6px` resizable dividers, a 2D Quad crosshair, per-pane zoom, **1:1 Sync Scroll**, dark CSS toggle, hibernate controls, layout lock, and a slide-up **Broadcast Prompt Bar** with optional **Auto-Send** and `/slash` prompt templates.

<table>
  <tr>
    <td align="center" width="50%"><strong>Quad 2×2 Split with 2D Crosshair</strong></td>
    <td align="center" width="50%"><strong>Collapsible Tab Bar (<code>∀ → A</code> Flip, +40px Space)</strong></td>
  </tr>
  <tr>
    <td><img src="./docs/screenshots/quad-workspace.png" alt="Quad 2x2 Split Workspace with official provider logos" /></td>
    <td><img src="./docs/screenshots/tab-bar-collapsed.png" alt="Collapsed upper tab bar with flipped A icon" /></td>
  </tr>
</table>

<p align="center">
  <strong>Sliding Icon Capsule Overflow Menu</strong><br />
  <sub>Keep the toolbar clean by pinning favorite tools and accessing the rest — plus Quick Theme Switcher, Mini Companion Mode, and Dark CSS — from a floating capsule above native webviews.</sub>
</p>
<p align="center">
  <img src="./docs/screenshots/overflow-capsule.png" alt="Sliding Icon Capsule overflow menu above split workspace" width="92%" />
</p>

---

### Document Vault (File Container)

Store, tag, search, and preview local reference files (images, PDFs, code/text, and binary files) in a **3-column Finder-style layout** with category filters, storage meter, drag-and-drop, keyboard navigation (`↑/↓`), a draggable vertical splitter, and an inline inspector with zoom (`50%–260%` via buttons or `Ctrl+Scroll`). Double-click or hit **Paste File / Paste Text** to send references straight into any active AI pane.

<p align="center">
  <img src="./docs/screenshots/document-vault.png" alt="Document Vault / File Container with 3-column layout and inline code preview" width="92%" />
</p>

---

### Local Coding Agents &amp; AI Directory (Official Bundled Logos)

Launch **Antigravity IDE**, start and embed **Antigravity Hub (`agy --hub`)**, open **Codex CLI** in your terminal, or launch **12 built-in AI websites** — each with official bundled logos, auth compatibility badges, custom site support, and optional separate-account sessions.

<table>
  <tr>
    <td align="center" width="50%"><strong>Launcher &amp; Local Coding Agents</strong></td>
    <td align="center" width="50%"><strong>Full AI Websites Directory &amp; Auth Badges</strong></td>
  </tr>
  <tr>
    <td><img src="./docs/screenshots/launcher-local-agents.png" alt="New AI Tab Launcher and Local Coding Agents" /></td>
    <td><img src="./docs/screenshots/ai-providers-list.png" alt="AI Websites Directory with all 12 built-in providers and official logos" /></td>
  </tr>
</table>

<p align="center">
  <strong>Embedded Google Antigravity Hub (<code>agy --hub</code>)</strong><br />
  <sub>When <code>agy</code> is installed, clicking <strong>Start &amp; Open</strong> starts <code>agy --hub</code>, captures its local <code>#t=</code> sign-in token automatically, and embeds the visual Antigravity UI inside a For All tab.</sub>
</p>
<p align="center">
  <img src="./docs/screenshots/antigravity-hub-embedded.png" alt="Google Antigravity Hub running inside a For All tab" width="88%" />
</p>

---

### Prompt Optimizer, Cross-AI Scratchpad &amp; Command Palette

<table>
  <tr>
    <td align="center" width="50%"><strong>Zero-API Prompt Optimizer (Min Tokens Mode)</strong></td>
    <td align="center" width="50%"><strong>Cross-AI Scratchpad, Diff View &amp; Markdown Export</strong></td>
  </tr>
  <tr>
    <td><img src="./docs/screenshots/prompt-optimizer.png" alt="Prompt Optimizer showing local filler stripping and token savings" /></td>
    <td><img src="./docs/screenshots/scratchpad.png" alt="Cross-AI Scratchpad with Diff view, Markdown export, and slash prompts" /></td>
  </tr>
</table>

<p align="center">
  <strong>Command Palette (<code>Ctrl+K</code>)</strong><br />
  <img src="./docs/screenshots/command-palette.png" alt="Command Palette" width="76%" />
</p>

---

### 11 Themes, Real RAM Optimization, OTA Updates &amp; Custom Hotkeys

<table>
  <tr>
    <td align="center" width="50%"><strong>Yotsuba Dark &amp; Toolbar Pinning</strong></td>
    <td align="center" width="50%"><strong>Tokyo Night Light (System / Light / Dark)</strong></td>
  </tr>
  <tr>
    <td><img src="./docs/screenshots/settings-themes.png" alt="Settings Appearance Yotsuba Dark theme" /></td>
    <td><img src="./docs/screenshots/settings-tokyo-light.png" alt="Settings Appearance Tokyo Night Light theme" /></td>
  </tr>
  <tr>
    <td align="center" width="50%"><strong>Low-End Mode, Live RAM &amp; Auto-Hibernate Shield</strong></td>
    <td align="center" width="50%"><strong>Built-In OTA Updates (GitHub Releases + SHA-256)</strong></td>
  </tr>
  <tr>
    <td><img src="./docs/screenshots/settings-performance.png" alt="Settings Performance with Low-End Mode and Auto-Hibernate Shield" /></td>
    <td><img src="./docs/screenshots/settings-updates.png" alt="Settings Updates built-in OTA updater" /></td>
  </tr>
</table>

<p align="center">
  <strong>Customizable Shortcuts &amp; Global Screen Snipping</strong><br />
  <img src="./docs/screenshots/settings-hotkeys.png" alt="Settings Hotkeys" width="76%" />
</p>

---

## Core Features

### Workspaces &amp; Navigation
- **Real Multi-AI Views (Zero APIs, Zero `<iframe>`s)** — Electron `BaseWindow` + sandboxed `WebContentsView`s with independent `persist:` session partitions per provider (plus duplicate **separate-account** sessions).
- **Single, Dual, Triple &amp; Quad 2×2 Layouts** — Switch instantaneously between single tabs, Dual, Triple (3 Columns), Triple (Main + 2), and Quad 2×2 with zero page reloads, workspace presets, and layout lock (`🔒`).
- **Smooth Zero-Blink Dividers &amp; Browser-Style Zoom** — Transparent inlined drag shield, double-click tween reset, and persistent per-pane/per-tab zoom (`50%–200%`) via **`Ctrl + Scroll`** or **`Ctrl + + / − / 0`**.
- **Collapsible Upper Tab Bar (`∀ → A` Flip)** — Click **`∀`** in the top-left (or run via `Ctrl+K`) to tuck the tab strip away and reclaim `+40px` of vertical workspace; frameless window controls relocate cleanly onto the toolbar.
- **Smooth 1:1 Sync Scroll** — Pixel-delta synchronized scrolling with 60 fps `rAF` glide, user-input gating, and adaptive polling so side-by-side chats stay perfectly aligned.
- **Mini Companion Window** — Shrink into a compact floating companion window and restore previous bounds cleanly.
- **Background Audio Badge &amp; Mute** — Spot tabs playing audio and mute/unmute directly from the tab or tile header.

### Productivity, Files &amp; Prompting
- **Document Vault (File Container)** — 3-column Finder-style reference library with category filters, storage meter, instant search, drag-and-drop, tags, inline preview with zoom (`50%–260%`), and one-click **Paste File / Paste Text**.
- **Annotated Global Snipping Tool** — Capture any screen region globally (including Wayland `org.freedesktop.portal.Screenshot` with `desktopCapturer` fallback and edge-safe corner handles) and annotate with **Arrow**, **Box**, **Freehand Pen**, **Blur/Redact**, **Text**, 6 colors, and **Undo**.
- **Clip &amp; Snip History** — Keeps your last 10 screenshots and recent prompts for one-click reuse.
- **Prompt Optimizer, Library, Variables &amp; `/slash` Commands** — Instant zero-API filler stripping across 4 modes (*Quality First*, *Min Tokens*, *Code &amp; Build*, *Deep Analysis*), optional meta-prompt handoff to your logged-in AI, reusable `{{var}}` templates, and inline `/slash` expansion.
- **Cross-AI Scratchpad, Answer Diff View &amp; Markdown Export** — Pin answers (`+ Pin Clipboard`), compare responses side by side with **Diff**, synthesize in any AI, keep auto-saved notes, and **Export `.md`**.
- **Broadcast Prompt Bar &amp; Send Selection To…** — Paste one prompt into multiple split panes simultaneously with optional **Auto-Send**, or send highlighted text straight to another AI tab.

### Appearance, Performance &amp; Updates
- **11 Themes + System / Light / Dark + Fluid Animations** — *Yotsuba*, *Tokyo Night*, *Monochrome*, *Lavender*, *Midnight Dusk*, *Nord*, *Strawberry Daiquiri*, *Tako*, *Teal &amp; Turquoise*, *Tidal Wave*, and *Yin &amp; Yang*, complete with **Quick Theme Switcher**, **Custom Site Dark CSS**, slim `6px` arrowless pill scrollbars, and GPU-composited motion (respects Low-End Mode &amp; `prefers-reduced-motion`).
- **Sliding Icon Capsule &amp; Toolbar Pinning** — Pin favorite tools onto the main toolbar and tuck the rest neatly into the floating overflow capsule.
- **Real RAM Optimization &amp; Auto-Hibernate Shield** — One-click RAM sweep via the **`MB` pill** (with `Core + UI` / `AI Tabs` / `Working set` tooltip breakdown), configurable auto-hibernate (`3m`–`60m` or off), **Auto-Hibernate Shield** to protect favorite AIs, and Low-End PC Chromium engine flags.
- **Built-In OTA Updates &amp; Local Auto-Backup** — Check GitHub Releases, inspect formatted Release Notes, download with live progress and SHA-256 checksum verification, and apply atomic updates (Linux tarball swap / AppImage / Windows NSIS installer), plus daily local JSON auto-backups (retains last 7).

---

## Authentication Compatibility

| Provider | Sign-In Inside `For All` | Notes |
| --- | --- | --- |
| **Duck.ai** | No login needed | Free anonymous chat works immediately; optional DuckDuckGo login for Plus/Pro. |
| **ChatGPT, Codex Web, Claude, DeepSeek, Perplexity, Grok, Mistral, Qwen** | Email / Password / Magic Link | Works directly inside persistent Electron sessions. |
| **Antigravity Hub (`agy --hub`)** | Local CLI auth | Uses your `agy` CLI session and connects over loopback (`http://127.0.0.1:4400/#t=...`). |
| **Copilot** | Microsoft Account | Email/password or authenticator app works best (passkeys may require a standard browser). |
| **Meta AI** | Meta Account | Direct web session. |
| **Gemini** *(or any "Continue with Google" button)* | Blocked by Google | Google blocks `accounts.google.com` OAuth in embedded Electron views. Use the built-in **Open in Chrome** button instead (detects Chrome, Chromium, and Brave — including Snap/Flatpak on Linux). |

---

## Installation

### Windows (x64)

1. Download **`For-All-Setup-1.2.1.exe`** from [**GitHub Releases**](https://github.com/Piedusty/For-All/releases/latest).
2. Run `For-All-Setup-1.2.1.exe`. *(If Windows SmartScreen appears for an unsigned build, click **More info → Run anyway**.)*
3. Choose your install directory and shortcuts (**Desktop** &amp; **Start Menu**).
4. Launch **For All** — existing data under `%APPDATA%\for-all-electron\` is preserved across updates and uninstalls.

### Linux (Ubuntu 24.04 / 26.04, Debian, Fedora &amp; ChromeOS Flex Crostini)

**Option A — Recommended user-local installer (supports atomic in-app OTA updates):**
Download **`For-All-1.2.1-linux-x64.tar.gz`** and **`install-linux.sh`** from [**GitHub Releases**](https://github.com/Piedusty/For-All/releases/latest), then run:

```bash
bash install-linux.sh For-All-1.2.1-linux-x64.tar.gz
```

This installs **For All** cleanly into `~/.local/opt/for-all/`, registers `~/.local/bin/for-all`, installs 16–256 px icons, and adds the **For All** entry to your app menu. Existing data under `~/.config/for-all-electron/` is preserved.

**Option B — `.deb` package:**
```bash
sudo apt install ./for-all-1.2.1-amd64.deb
```

**Option C — Portable `.AppImage`:**
```bash
chmod +x For-All-1.2.1-x86_64.AppImage && ./For-All-1.2.1-x86_64.AppImage
```

**Optional launcher flags:**
```bash
for-all --wayland    # Force native Wayland (default on desktop Wayland sessions)
for-all --x11        # Force X11 / XWayland (default on X11 desktops & Crostini)
for-all --software   # Force CPU software rendering if graphics flicker
```

> **Ubuntu 24.04+ / 26.04 AppArmor userns note:** User-local installs without `sudo` run with `--no-sandbox` automatically. To enable the Chromium SUID sandbox helper instead:
> ```bash
> sudo chown root:root ~/.local/opt/for-all/chrome-sandbox && sudo chmod 4755 ~/.local/opt/for-all/chrome-sandbox
> ```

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
| Snip Screenshot *(global optional)* | `Ctrl+Shift+S` | Broadcast Prompt Bar | `Ctrl+B` |
| Prompt Optimizer | `Ctrl+Shift+O` | Find in Page | `Ctrl+F` |
| Command Palette | `Ctrl+K` | Reload Active Pane | `Ctrl+R` |
| Prompt Library | `Ctrl+Shift+P` | Single / Dual / Triple / Quad | `Ctrl+Shift+1..4` |
| Clip &amp; Snip History | `Ctrl+Shift+H` | New Tab / Close Tab | `Ctrl+T` / `Ctrl+W` |
| Cross-AI Scratchpad | `Ctrl+Shift+N` | Switch Tabs | `Ctrl+Tab` / `Ctrl+1..9` |
| Zoom In / Out / Reset | `Ctrl+Scroll` or `Ctrl++` / `Ctrl+-` / `Ctrl+0` | Vault Preview Zoom | `Ctrl+Scroll` (`50%–260%`) |

---

## Security &amp; Privacy

- **Zero API keys required** — no AI API clients, endpoints, or keys bundled in the codebase.
- **Strict view isolation** — Every AI and local-hub `WebContentsView` runs sandboxed (`contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`) with **no preload script**.
- **Clean Chromium user-agent** — Strips `Electron/` and `ForAll/` tokens from the default session UA for reliable streaming compatibility.
- **In-app link containment** — External links open inside internal tabs (configurable), and auth popups remain inside the parent AI's session partition.
- **Local storage &amp; verified updates** — Workspaces, Vault files, prompts, scratchpad notes, snip history, session partitions, and daily backups (last 7) live strictly under `~/.config/for-all-electron/` (Linux) or `%APPDATA%\for-all-electron\` (Windows). OTA downloads verify HTTPS origins and SHA-256 digests when published.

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

# 5. Package installers
npm run dist:win         # Windows NSIS installer (run on Windows)
npm run dist:linux:all   # Linux .deb, .AppImage & .tar.gz (run on Linux)
```

---

## Project Structure

```text
for-all-electron/
├── electron/
│   ├── main/            # AppController, ViewPool, SessionRegistry, MemoryGuard, SnipService,
│   │                    # PersistenceStore, LocalIntegrations, UpdateService, linux-env
│   └── preload/         # Narrow typed contextBridge API (shell, snip & legacy overlay/toast entrypoints)
├── shared/              # Types, layout math, 11 themes, hotkeys, optimizer, providers (13), prompts
├── src/
│   ├── shell/           # Single-renderer chrome: tabs, ∀→A collapse, toolbar, RAM pill, Broadcast, DragShieldInline
│   ├── overlay/         # Lazy-loaded modals: Launcher, Vault, Settings, Updates, Optimizer, Scratchpad, Palette
│   ├── snip/            # Fullscreen capture & annotation window
│   ├── toast/           # Legacy standalone toast entrypoint
│   └── shared/          # Design tokens, motion system, icons, 13 bundled provider logos, theme hook
├── docs/screenshots/    # Feature screenshots showcased in this README
├── assets/icons/        # For All (∀) PNG icons (16–256 px) & Windows .ico
├── scripts/             # Linux tarball builder & Ubuntu/Crostini installer script
├── .github/workflows/   # Automated Windows + Linux GitHub Release builds
├── package.json         # Scripts & electron-builder config
└── vite.config.ts       # Multi-page Vite renderer build
```

---

## License

Released under the [MIT License](./LICENSE) © 2026 Pie.
