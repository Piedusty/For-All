<div align="center">
  <img src="./assets/icons/icon-128.png" alt="For All Logo" width="96" height="96" />
  <h1>For All (∀)</h1>
  <p><strong>A fast, zero-API multi-AI desktop workspace for Windows — run ChatGPT, Claude, DeepSeek, Perplexity, Gemini &amp; more side by side in independent persistent sessions.</strong></p>

  <p>
    <a href="../../releases/latest">
      <img src="https://img.shields.io/badge/Download-Windows%20Installer-f3ad90?style=for-the-badge&logo=windows&logoColor=white" alt="Download Windows Installer" />
    </a>
    <img src="https://img.shields.io/badge/Electron-43-47848F?style=for-the-badge&logo=electron&logoColor=white" alt="Electron 43" />
    <img src="https://img.shields.io/badge/React-19-61DAFB?style=for-the-badge&logo=react&logoColor=black" alt="React 19" />
    <img src="https://img.shields.io/badge/TypeScript-5.8-3178C6?style=for-the-badge&logo=typescript&logoColor=white" alt="TypeScript 5.8" />
    <img src="https://img.shields.io/badge/APIs-Zero%20Required-2dd4a4?style=for-the-badge" alt="Zero APIs Required" />
  </p>
</div>

---

## Preview

### Split Workspace Mode — Triple Split with Resizable Dividers &amp; Per-Pane Zoom

<p align="center">
  <img alt="For All Split Screen Mode" src="https://github.com/user-attachments/assets/a4b7c085-d4f6-4bd8-a46d-a6b9bf7b9ed1" />
</p>

### Settings — Themes &amp; Low-End PC Optimization

<table>
  <tr>
    <td align="center"><strong>11 Themes &amp; System / Light / Dark</strong></td>
    <td align="center"><strong>Real RAM Telemetry &amp; Low-End Mode</strong></td>
  </tr>
  <tr>
    <td>
      <img alt="For All Appearance Settings" src="https://github.com/user-attachments/assets/f67befc1-c3ba-4998-96ab-81fefd2c252e" />
    </td>
    <td>
      <img alt="For All Performance and RAM Settings" src="https://github.com/user-attachments/assets/677bb1de-446c-41a1-848c-015a9686c7ec" />
    </td>
  </tr>
</table>

### Custom Global Hotkeys &amp; Annotated Background Snipping Tool

<table>
  <tr>
    <td align="center"><strong>Customizable Shortcuts &amp; Global Snip</strong></td>
    <td align="center"><strong>Lightshot-Style Snipping &amp; Annotations</strong></td>
  </tr>
  <tr>
    <td>
      <img alt="For All Custom Hotkeys" src="https://github.com/user-attachments/assets/c53da6ba-abb0-4172-b347-740f16763c5e" />
    </td>
    <td>
      <img alt="For All Snipping and Annotation Tool" src="https://github.com/user-attachments/assets/165352e9-c1f0-4d93-9b84-9d6703c8c355" />
    </td>
  </tr>
</table>

---

## Features

- **Real Multi-AI Views (Zero APIs, Zero `<iframe>`s)** — Powered by Electron `BaseWindow` + `WebContentsView` with independent `persist:` session partitions per AI (plus optional separate-account sessions). Every AI website keeps its own cookies, login state, and live chat history across restarts.
- **Unified Tab Strip &amp; Split Workspaces** — Browser-style internal tabs seamlessly hold either an individual AI website or a multi-AI Split Workspace (**Dual**, **Triple 3 Columns**, **Triple Main + 2 Stacked**, or **Quad 2×2**). Switching between modes reparents the exact same live views with **zero reloads**.
- **Smooth Draggable Dividers &amp; Layout Lock** — Physically exposed `6px` gutters and a Quad 2D crosshair resize adjacent panes smoothly via a transparent drag shield (`16ms` coalesced loop), enforce sensible minimum sizes, double-click ease-reset, and can be locked (`🔒`) against accidental drags.
- **Per-Pane Controls &amp; Named Workspace Profiles** — Independent zoom pill (`− / 100% / +`), swap/reassign, reload, promote to individual tab, hibernate, remove, double-click inline workspace rename, and save/rename/reopen reusable workspace profiles.
- **Global Background Snipping Tool + Annotations** — Trigger from anywhere (even when `For All` is minimized or tucked in the System Tray) with your own custom hotkey. Capture any screen region and annotate with **Arrow**, **Box**, **Freehand Pen**, **Blur/Redact**, **Text**, 6 color swatches, and **Undo**, then **Paste into AI**, **Copy**, or **Save PNG**.
- **Clip &amp; Snip History** — Keeps your last 10 screenshots (with previews) and recent prompts ready to re-paste into any AI pane with one click.
- **Token &amp; Quality Prompt Optimizer** — Instant zero-API local optimizer strips filler, detects intent, and restructures prompts across 4 modes (*Quality First*, *Min Tokens*, *Code &amp; Build*, *Deep Analysis*) with live token estimates. Optionally send a quality-first rewriting meta-prompt straight into your chosen logged-in **Default Optimizer AI**.
- **Cross-AI Scratchpad &amp; Broadcast Prompt Bar** — Pin answers from multiple AIs (`+ Pin Clipboard`), keep auto-saved notes, and paste a synthesis prompt into any AI. Use the smoothly animated **Broadcast Prompt Bar** to copy and paste one prompt across selected split panes.
- **11 Themes + Fluid Animations** — **Yotsuba** (default), **Tokyo Night**, **Monochrome**, **Lavender**, **Midnight Dusk**, **Nord**, **Strawberry Daiquiri**, **Tako**, **Teal &amp; Turquoise**, **Tidal Wave**, and **Yin &amp; Yang** — each in **System**, **Light**, and **Dark**, with toggleable fluid spring animations.
- **Real Low-End PC Optimization Mode** — Shows honest **Private RAM** alongside shared Chromium working set, one-click **Optimize RAM Now** (sleeps hidden tabs, destroys hidden overlay/toast renderers, purges HTTP caches), configurable auto-hibernation, System Tray mode, Software Rendering fallback, and real Chromium boot flags (`--enable-low-end-device-mode`, `--renderer-process-limit=3`, `--js-flags=--max-old-space-size=384`, `50 MB` disk cache cap) while keeping 100% of features enabled.

---

## Authentication Compatibility

| Provider | Sign-In Inside `For All` | Notes |
| --- | --- | --- |
| **ChatGPT, Claude, DeepSeek, Perplexity, Grok, Mistral, Qwen** | Email / Password / Magic Link | Works directly inside persistent Electron sessions. |
| **Copilot** | Microsoft Account | Email/password or authenticator app works best (passkeys may require a standard browser). |
| **Meta AI** | Meta Account | Direct web session. |
| **Gemini** *(or any "Continue with Google" button)* | Blocked by Google | Google blocks `accounts.google.com` OAuth in embedded Electron views (`"This browser or app may not be secure"`). `For All` does **not** spoof User-Agent strings or copy browser cookies — use the built-in **Open in Chrome** button instead. |

---

## Download &amp; Install (Windows)

- **Windows Installer (x64):** Download **`For-All-Setup-2.0.0.exe`** from [**GitHub Releases**](../../releases/latest) *(~109 MB, step-by-step NSIS install wizard)*.
  1. Run `For-All-Setup-2.0.0.exe`. *(Since the local build is unsigned, if Windows SmartScreen appears, click **More info → Run anyway**.)*
  2. Choose your install folder and shortcuts (**Desktop** &amp; **Start Menu**).
  3. Launch **For All** — existing data is preserved across updates and uninstalls.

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

## Running &amp; Building from Source

**Requirements:** Node.js 22+ LTS (tested on `v24.24.0`).

```powershell
# 1. Install dependencies
npm install

# 2. Download the Electron binary (if skipped by npm install scripts)
node node_modules/electron/install.js

# 3. Type-check and build
npm run typecheck
npm run build

# 4. Run locally (or double-click Launch For All.vbs)
npm run dev:start

# 5. Build the Windows NSIS Install Wizard (dist/For-All-Setup-2.0.0.exe)
npm run dist:win
```

---

## Security &amp; Privacy

- **Zero API keys required** — no AI API clients, endpoints, or tokens anywhere in the codebase.
- **Strict view isolation** — AI `WebContentsView`s run sandboxed (`contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`) with **no preload script**, preventing third-party websites from accessing Electron IPC.
- **In-app link containment** — External links open inside internal tabs (configurable); auth popups stay inside the parent AI's session partition.
- **Local storage only** — Layouts, prompts, scratchpad notes, and session partitions live solely under `%APPDATA%\for-all-electron\`.

---

## Project Structure

```text
for-all-electron/
├── electron/
│   ├── main/            # Window manager, ViewPool, SessionRegistry, MemoryGuard, SnipService, IPC
│   └── preload/         # Narrow typed contextBridge API (shell, overlay, toast & snip windows only)
├── shared/              # Types, layout geometry math, 11 themes, hotkeys, optimizer, providers, prompts
├── src/
│   ├── shell/           # Browser-style tab strip, toolbar, tile headers, zoom, lock, gutters, broadcast bar
│   ├── overlay/         # Tabbed Settings, Prompt Optimizer, Library, History, Scratchpad, Command Palette
│   ├── toast/           # Dedicated topmost floating toast WebContentsView
│   ├── snip/            # Fullscreen Lightshot-style capture & annotation window
│   └── shared/          # Design tokens, icons, dynamic theme hook
├── assets/icons/        # For All (∀) PNG icons & Windows .ico
├── Launch For All.vbs   # Silent local launcher
├── Launch For All.bat   # Fallback batch launcher
├── package.json         # Scripts & electron-builder NSIS wizard config
└── vite.config.ts       # Multi-page Vite renderer build
```
