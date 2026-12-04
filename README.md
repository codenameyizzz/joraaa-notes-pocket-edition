<p align="center">
  <img src="docs/screenshots/brand-banner.svg" alt="joraaa-notes — JR-01 Retro Pocket Hardware Notes and Knowledge Base" width="100%" />
</p>

<p align="center">
  <img src="build/icon.png" alt="joraaa-notes application icon" width="72" height="72" />
</p>

<p align="center">
  <strong>joraaa-notes (JR-01)</strong><br />
  A local-first Windows desktop Notes &amp; Knowledge Base engineered with an industrial Retro Pocket Hardware / Pixel Art interface.
</p>

<p align="center">
  <code>Electron 35</code> &middot; <code>React 19</code> &middot; <code>TypeScript</code> &middot; <code>CodeMirror 6</code> &middot; <code>Local-First .MD &amp; .DOCX</code> &middot; <code>Google Drive API v3</code>
</p>

---

## Overview

**joraaa-notes** combines the local-first Markdown vault and bi-directional knowledge graph of **Obsidian** with the structured block-writing ergonomics of **Notion**, housed inside a frameless tactile Windows desktop shell inspired by **Teenage Engineering**, **Braun**, **Sony MiniDisc**, and the **Game Boy DMG**.

Every interface element is built on a **strict integer `2px` logical pixel grid** with zero `border-radius`, zero blur or glow effects, zero glassmorphism, and zero vector icon libraries. All typography is bundled locally so the application operates 100% offline.

<p align="center">
  <img src="docs/screenshots/01-workspace-overview.png" alt="joraaa-notes 3-column workspace overview" width="100%" />
</p>

---

## Design System & Visual Specifications

joraaa-notes enforces strict industrial pixel-art craftsmanship across every surface:

| Hardware Zone | Color Tokens | Purpose |
| :--- | :--- | :--- |
| **Casing Shell (Warm Matte ABS)** | `#F2EFE9` `#DDD7CB` `#C6BFB1` `#7F786C` `#24211E` | Frameless chassis, top drag bezel, tactile bevel keycaps, recessed trays, sidebars |
| **LCD Display (4-Tone Olive)** | `#383530` `#C5CCA8` `#8E9B72` `#4C5941` `#1E281C` | Top status strip, Command Palette (`Ctrl+K`), Pixel Knowledge Graph, dithered image mode |
| **Writing Canvas (Warm E-Ink)** | `#F4F0E6` `#EAE4D6` `#CFC8B8` `#24211E` `#6B655B` | Low-glare, high-contrast reading and long-form writing canvas (~14.2:1 text contrast) |
| **Mechanical Accent (Braun Orange)** | `#E05A2B` `#F4855D` `#A63D19` | Active `PIN` LED, sync activity indicator, active caret/selection, highlighted graph nodes |

- **Frameless Hardware Window:** Stepped pixel corners via `clip-path`, corner slotted screws, horizontal drag grip grooves, Always-on-Top **`PIN`** keycap with orange LED indicator, and native window controls.
- **Tactile Keycap Mechanics:** Depth achieved strictly through `2px` logical bevels that physically depress by `translate(2px, 2px)` on click.
- **Custom Hand-Crafted Pixel Icons:** Over 45 icons rendered on a strict `8x8` integer grid (`16x16px`, `shape-rendering="crispEdges"`).
- **Offline Bundled Typography:** `Silkscreen` for hardware chrome and LCD strips, `IBM Plex Mono` as the default writing font, and an optional toggle to `DotGothic16` bitmap typography in Settings.

---

## Feature Showcase

### 1. Hybrid Live-Preview Editor & 4-Tone LCD Image Dithering

Powered by **CodeMirror 6**, the editor keeps files in clean, lossless Markdown while rendering live headings, interactive pixel checkboxes, callout boxes (`NOTE`, `TIP`, `WARN`, `TOGGLE`, `QUOTE`), fenced code blocks, `==highlights==`, `~~strikethrough~~`, `#tags`, clickable `[[Wiki-links]]`, and clipboard image paste (`Ctrl+V`).

Both cover images and inline images include an on-frame hardware toggle to view images in **`RAW`**, **`BAYER`** (4x4 ordered dithering), or **`ATKIN`** (Atkinson error-diffusion dithering) mapped to the 4-tone olive LCD palette.

<p align="center">
  <img src="docs/screenshots/02-inline-image-dither.png" alt="Inline dithered image and live preview editor" width="100%" />
</p>

---

### 2. Visual Rendered Tables & Interactive Table Builder

Markdown tables render as structured, pixel-bordered tables in Live Preview (click any table to edit its Markdown source directly). For rapid creation, open the **Visual Table Builder** from the toolbar (`TBL`) or via `/table` to add/remove rows and columns and configure per-column alignment (`L / C / R`).

<p align="center">
  <img src="docs/screenshots/03-visual-table-builder.png" alt="Visual rendered table and interactive table builder" width="100%" />
</p>

---

### 3. Multi-Format Vault (`.md` & `.docx`) and Document Export

Notes can be created, edited, indexed, and searched directly as either **Markdown (`.md`)** or native **Microsoft Word (`.docx`)** files inside your local Vault folder. The **Export Document** dialog (`Ctrl+Shift+E`) exports any active note to:

- **PDF (`.pdf`)** with a choice of **E-Ink Hardware Theme** or **Clean White Paper**
- **Microsoft Word (`.docx`)** preserving headings, inline styles, checklists, callouts, code blocks, tables, and embedded images
- **Markdown (`.md`)** portable copy
- **Google Docs** direct upload and conversion inside your connected Google Drive folder

<p align="center">
  <img src="docs/screenshots/04-export-document.png" alt="Export document modal for PDF, DOCX, Markdown, and Google Docs" width="100%" />
</p>

---

### 4. Interactive 4-Tone LCD Pixel Knowledge Graph

Explore bi-directional `[[Wiki-links]]` across your entire Vault in an interactive HTML5 Canvas force-directed graph rendered on a dot-matrix 4-tone olive LCD with integer-snapped `2px` Bresenham pixel edges, tag filters, orphan toggle, pan/zoom, node dragging, and click-to-open navigation.

<p align="center">
  <img src="docs/screenshots/05-pixel-knowledge-graph.png" alt="4-tone olive LCD pixel knowledge graph" width="100%" />
</p>

---

### 5. LCD Command Palette (`Ctrl+K`) & Focus Writing Mode (`Ctrl+Shift+F`)

Press `Ctrl+K` from anywhere to open the 4-tone olive dot-matrix Command Palette for instant note switching, quick note creation, font switching, sync triggers, and layout commands. Toggle **Focus Mode** (`Ctrl+Shift+F`) and engage **`PIN`** to collapse sidebars into a floating always-on-top writing pad.

<table>
  <tr>
    <td width="50%">
      <img src="docs/screenshots/06-lcd-command-palette.png" alt="LCD Command Palette overlay" width="100%" />
      <p align="center"><em>LCD Command Palette (Ctrl+K)</em></p>
    </td>
    <td width="50%">
      <img src="docs/screenshots/07-focus-mode-pinned.png" alt="Focus Writing Mode with Always-on-Top PIN active" width="100%" />
      <p align="center"><em>Focus Writing Mode + Always-on-Top PIN</em></p>
    </td>
  </tr>
</table>

---

### 6. Google Drive Sync (Folder Link + Instant Auto-Save)

Connect your local Vault to Google Drive using **OAuth 2.0 + PKCE** (`http://127.0.0.1` loopback redirect) with tokens encrypted locally via **Windows DPAPI** (`Electron safeStorage`):

- Paste any **Google Drive Folder URL** (`https://drive.google.com/drive/folders/...`) directly in Settings to target that folder.
- **Instant Sync on Save:** Automatically uploads modified notes to Google Drive when online; offline edits are queued safely and synced once connectivity returns.
- **Zero Silent Overwrites:** Concurrent edit conflicts preserve your local file intact and save the remote copy separately as `note-name.conflict-YYYYMMDD-HHmmss.md` with an active LED/LCD alert.
- **Alternative Zero-OAuth Workflow:** Point your Vault directly to a local **Google Drive for Desktop** folder (for example, `G:\My Drive\joraaa-notes`) via the `SWITCH` button.

See [GOOGLE_DRIVE_SETUP.md](GOOGLE_DRIVE_SETUP.md) for the complete step-by-step free setup guide.

<p align="center">
  <img src="docs/screenshots/08-google-drive-settings.png" alt="Hardware Settings and Google Drive Folder Link Sync modal" width="100%" />
</p>

---

## Architecture & Project Structure

joraaa-notes uses strict Electron security isolation (`contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`) with a typed `contextBridge` IPC contract between the Main Process and Renderer.

```text
joraaa-notes/
├── electron/
│   ├── main.ts                 # Frameless BrowserWindow, nt01-asset:// protocol, IPC handlers
│   ├── preload.ts              # Typed contextBridge API (window.nt01)
│   ├── vault/
│   │   ├── vaultManager.ts     # Local .md/.docx CRUD, asset sanitization, safe FSWatcher
│   │   ├── indexer.ts          # Incremental wiki-links, backlinks, #tags, outline, search index
│   │   ├── docxCodec.ts        # Native OpenXML .docx reader and writer (tables, lists, images)
│   │   └── pdfExporter.ts      # Chromium printToPDF engine (E-Ink & Clean White themes)
│   └── sync/
│       ├── oauthPkce.ts        # Loopback 127.0.0.1 OAuth 2.0 + PKCE + Windows DPAPI storage
│       ├── driveClient.ts      # Native fetch Google Drive API v3 client
│       └── syncEngine.ts       # 3-way reconciliation, instant save sync, conflict copies
├── src/
│   ├── styles/                 # tokens.css, hardware.css, editor.css (strict 2px grid)
│   ├── components/
│   │   ├── icons/              # Hand-crafted 8x8 SVG pixel icons (PixelIcon.tsx)
│   │   ├── chrome/             # TopBezel, DeckBar, BottomLcdStrip, ErrorBoundary
│   │   ├── sidebar/            # Nested File Tree (.md/.docx), Tags, Full-Text Search
│   │   ├── editor/             # CodeMirror 6 HybridEditor, HardwareImage, Bayer/Atkinson dithering
│   │   ├── inspector/          # Backlinks, Outgoing Links, Outline/TOC
│   │   ├── graph/              # 4-Tone Olive LCD PixelGraphCanvas (Bresenham 2px edges)
│   │   └── modals/             # CommandPaletteLcd, ExportModal, TableBuilderModal, SettingsSyncModal
│   └── App.tsx
├── shared/types.ts             # Shared IPC and domain TypeScript contracts
├── scripts/                    # dev-electron.mjs (strips ELECTRON_RUN_AS_NODE), build, icon generator
├── build/                      # Multi-resolution nearest-neighbor pixel-art icon.ico / icon.png
├── docs/screenshots/           # Brand banner and application previews
├── GOOGLE_DRIVE_SETUP.md       # Free Google Cloud OAuth & Drive for Desktop setup guide
└── electron-builder.yml        # Windows x64 Portable .exe packaging configuration
```

---

## Keyboard Shortcuts

| Shortcut | Action |
| :--- | :--- |
| `Ctrl + K` | Open 4-Tone LCD Command Palette / Quick Switcher |
| `Ctrl + N` | Create a new Markdown note |
| `Ctrl + F` | Find and replace inside the active note |
| `Ctrl + G` | Toggle Pixel Knowledge Graph View |
| `Ctrl + Shift + F` | Toggle Focus / Compact Writing Mode |
| `Ctrl + Shift + E` | Open Export Document dialog (PDF / DOCX / MD / Google Docs) |
| `Ctrl + Shift + S` | Trigger manual Google Drive sync |
| `/` (in editor) | Open Slash Command block-insert menu |
| `[[` (in editor) | Open Wiki-Link autocomplete menu |
| `Ctrl + V` (with image) | Save clipboard image to `assets/` and insert ditherable inline image |

---

## Development & Building for Windows

### Prerequisites
- Windows 10 / 11 (x64)
- Node.js 20+ and npm 10+

### Commands

```powershell
# 1. Install dependencies
npm install

# 2. Run in development mode (automatically unsets ELECTRON_RUN_AS_NODE)
npm run dev

# 3. Type-check both Renderer and Electron Main Process
npm run typecheck

# 4. Build production bundles (dist/ and dist-electron/)
npm run build

# 5. Package standalone Windows Portable .exe into release/
npm run dist:win
```

The standalone portable executable is output to `release/joraaa-notes-Portable-<version>.exe` and runs directly on Windows without installation.

---

## License

MIT License. Built by [codenameyizzz](https://github.com/codenameyizzz).
