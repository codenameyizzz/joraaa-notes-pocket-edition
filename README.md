# joraaa-notes

Aplikasi desktop Windows **Notes & Knowledge Base** bergaya **Retro Pocket Hardware / Industrial Pixel Art** — strict `2px` logical pixel grid (zero `border-radius`, zero blur/glow/glassmorphism, zero *mixels*, 100% custom hand-crafted pixel SVG icons).

## Fitur Utama
- **Frameless Hardware Window (`JR-01 // JORAAA-NOTES`):** Stepped pixel corners via `clip-path`, baut pixel, drag handle grip, strip 4-tone olive LCD, tombol **`PIN`** (*Always-on-Top* dengan LED Braun Orange `#E05A2B`), Min/Max/Close, dan **Focus Mode** (`Ctrl+Shift+F`).
- **Multi-Format Local Vault (`.md` & `.docx`):** Simpan & edit catatan sebagai file **Markdown (`.md`)** maupun **Microsoft Word (`.docx`)** sungguhan di folder lokal, lengkap dengan nested folders, `#tags`, full-text search, dan **LCD Command Palette (`Ctrl+K`)**.
- **Export Dokumen Lengkap (`Ctrl+Shift+E`):**
  - **PDF (`.pdf`)** dengan pilihan tema **E-Ink Hardware** atau **Clean White Paper**
  - **Word (`.docx`)** lengkap dengan heading, tabel, checklist, callout, code block, dan gambar
  - **Markdown (`.md`)**
  - **Google Docs** langsung ke folder Google Drive Anda
- **Hybrid Notion × Obsidian Editor (CodeMirror 6):** Live Preview + Raw Source toggle, **Visual Table Builder** & render tabel visual, Slash Commands (`/`), interactive checklists, `==highlight==`, `~~strikethrough~~`, multiple callouts & toggle blocks, `Ctrl+F` search bergaya hardware, clipboard image paste, `[[Wiki-links]]` autocomplete, Backlinks & Outline/TOC, serta toggle **4-Tone LCD Image Dithering (`RAW / BAYER / ATKINSON`)**.
- **Interactive Pixel Knowledge Graph:** Canvas 2D 4-tone olive LCD + Bresenham `2px` pixel edges.
- **Google Drive Sync (Folder Link + Instant Auto-Sync on Save):** Tempel link folder Google Drive di Settings, otomatis mengunggah setiap kali disimpan saat online, dengan proteksi konflik aman. Lihat [GOOGLE_DRIVE_SETUP.md](GOOGLE_DRIVE_SETUP.md).

## Perintah Pengembangan & Build
```powershell
npm install
npm run dev          # Mode pengembangan (otomatis menghapus ELECTRON_RUN_AS_NODE)
npm run typecheck    # Cek TypeScript (renderer & electron main)
npm run build        # Build produksi (dist + dist-electron)
npm run dist:win     # Build Windows Portable .exe -> release/joraaa-notes-Portable.exe
```
