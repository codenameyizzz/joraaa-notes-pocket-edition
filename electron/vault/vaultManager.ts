import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import zlib from 'node:zlib';
import { FileTreeNode, NoteDocument, NoteFileFormat, SearchHit, VaultIndexSnapshot } from '../../shared/types';
import { VaultIndexer } from './indexer';
import { docxBufferToMarkdown, markdownToDocxBuffer } from './docxCodec';

const IGNORED_DIRS = new Set([
  '.nt01',
  '.git',
  'node_modules',
  '.obsidian',
  '.trash',
  '$RECYCLE.BIN',
  'System Volume Information',
  'AppData',
  '.vscode',
]);

const MAX_SCAN_DEPTH = 8;
const MAX_SCAN_NOTES = 2000;
const MAX_DOCX_BYTES = 25 * 1024 * 1024;

function toPosix(p: string): string {
  return p.split(path.sep).join('/');
}

function sanitizeFileName(name: string): string {
  return name.replace(/[<>:"/\\|?*\x00-\x1f]/g, '').trim();
}

function sanitizeAssetStem(name: string): string {
  const clean = name
    .replace(/[^a-zA-Z0-9_-]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 48);
  return clean || 'image';
}

function isSupportedNoteFile(name: string): boolean {
  const lower = name.toLowerCase();
  return lower.endsWith('.md') || lower.endsWith('.docx');
}

function getNoteFormat(filePath: string): NoteFileFormat {
  return filePath.toLowerCase().endsWith('.docx') ? 'docx' : 'md';
}

function generateStarterCoverPng(): Buffer {
  const w = 240;
  const h = 96;
  const rgba = Buffer.alloc(w * h * 4);

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const ny = y / h;
      let r = Math.round(235 - ny * 70);
      let g = Math.round(225 - ny * 75);
      let b = Math.round(200 - ny * 60);

      const dx = x - 178;
      const dy = y - 28;
      const dist = Math.sqrt(dx * dx + dy * dy);
      if (dist < 16) {
        r = 232;
        g = 112;
        b = 62;
      } else if (dist < 24) {
        const f = 1 - (dist - 16) / 8;
        r = Math.round(r * (1 - f * 0.4) + 235 * (f * 0.4));
        g = Math.round(g * (1 - f * 0.4) + 150 * (f * 0.4));
        b = Math.round(b * (1 - f * 0.4) + 95 * (f * 0.4));
      }

      const ridge1 = 52 + Math.sin(x * 0.045) * 14 + Math.cos(x * 0.11) * 5;
      if (y > ridge1) {
        r = 128;
        g = 136;
        b = 112;
      }

      const ridge2 = 66 + Math.sin(x * 0.07 + 1.8) * 10 + Math.sin(x * 0.19) * 4;
      if (y > ridge2) {
        r = 72;
        g = 82;
        b = 64;
      }

      if (y > 82) {
        r = 42;
        g = 46;
        b = 38;
      }

      const idx = (y * w + x) * 4;
      rgba[idx] = r;
      rgba[idx + 1] = g;
      rgba[idx + 2] = b;
      rgba[idx + 3] = 255;
    }
  }

  const crcTable = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    crcTable[n] = c >>> 0;
  }
  const crc32 = (buf: Buffer) => {
    let c = 0xffffffff;
    for (let i = 0; i < buf.length; i++) c = crcTable[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  };
  const chunk = (type: string, data: Buffer) => {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length, 0);
    const t = Buffer.from(type, 'ascii');
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(crc32(Buffer.concat([t, data])), 0);
    return Buffer.concat([len, t, data, crc]);
  };

  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;

  const stride = w * 4;
  const raw = Buffer.alloc((stride + 1) * h);
  for (let y = 0; y < h; y++) {
    raw[y * (stride + 1)] = 0;
    rgba.copy(raw, y * (stride + 1) + 1, y * stride, (y + 1) * stride);
  }
  const idat = zlib.deflateSync(raw, { level: 6 });
  return Buffer.concat([sig, chunk('IHDR', ihdr), chunk('IDAT', idat), chunk('IEND', Buffer.alloc(0))]);
}

export class VaultManager {
  private vaultPath: string;
  private indexer = new VaultIndexer();
  private watcher: fs.FSWatcher | null = null;
  private debounceTimer: NodeJS.Timeout | null = null;
  private suppressWatchUntil = 0;
  private saveChains = new Map<string, Promise<unknown>>();
  private onChangeCallback: ((snapshot: VaultIndexSnapshot) => void) | null = null;

  constructor(initialVaultPath?: string) {
    this.vaultPath = initialVaultPath || path.join(os.homedir(), 'Documents', 'joraaa-notes Vault');
  }

  public getVaultPath(): string {
    return this.vaultPath;
  }

  public setOnChange(cb: (snapshot: VaultIndexSnapshot) => void) {
    this.onChangeCallback = cb;
  }

  public async initVault(customPath?: string): Promise<VaultIndexSnapshot> {
    const prevPath = this.vaultPath;
    this.stopWatcher();

    try {
      if (customPath) {
        this.vaultPath = customPath;
      }

      fs.mkdirSync(this.vaultPath, { recursive: true });
      fs.mkdirSync(path.join(this.vaultPath, '.nt01'), { recursive: true });
      fs.mkdirSync(path.join(this.vaultPath, 'assets'), { recursive: true });

      // Only seed starter notes if folder has NO visible user files/folders (never pollute an existing Documents/Drive folder!)
      let visibleEntries: fs.Dirent[] = [];
      try {
        visibleEntries = fs
          .readdirSync(this.vaultPath, { withFileTypes: true })
          .filter((e) => !e.name.startsWith('.') && e.name !== 'assets' && !IGNORED_DIRS.has(e.name));
      } catch {
        visibleEntries = [];
      }

      if (visibleEntries.length === 0) {
        await this.seedStarterVault();
      }

      const snapshot = await this.reindexAll();
      this.startWatcher();
      return snapshot;
    } catch (err) {
      // Rollback to previous working vault path safely if new folder fails
      this.vaultPath = prevPath;
      this.startWatcher();
      throw err;
    }
  }

  private async seedStarterVault() {
    const coverPath = path.join(this.vaultPath, 'assets', 'field-horizon.png');
    if (!fs.existsSync(coverPath)) {
      fs.writeFileSync(coverPath, generateStarterCoverPng());
    }

    const projectsDir = path.join(this.vaultPath, 'projects');
    const journalDir = path.join(this.vaultPath, 'journal');
    fs.mkdirSync(projectsDir, { recursive: true });
    fs.mkdirSync(journalDir, { recursive: true });

    const welcomeMd = `---
title: Welcome to joraaa-notes
cover: assets/field-horizon.png
tags: [welcome, hardware, field-notes]
---

# Welcome to joraaa-notes

Catatan lokal berbasis **Markdown (.md)** & **Word (.docx)** dengan estetika **Retro Pocket Hardware** — bebas AI slop, strict integer \`2px\` pixel grid, dan 100% offline.

> [!NOTE] Coba fitur Dithering pada gambar cover di atas! Klik **RAW / BAYER / ATKIN** untuk efek layar 4-Tone Olive LCD, atau klik **EXPORT** di atas untuk ekspor ke **PDF / DOCX / Google Docs**.

## Mulai Cepat

- [x] Buat file **.MD** maupun **.DOCX** langsung dari tombol \`+ NOTE\`
- [x] Gunakan \`==highlight==\`, \`~~strikethrough~~\`, **Visual Table Builder**, dan \`/toggle\`
- [ ] Ketik \`[[\` untuk menautkan ke [[Hardware Design Spec]] atau [[Shortcuts & Commands]]
- [ ] Tekan \`Ctrl+K\` untuk membuka **LCD Command Palette**
- [ ] Tempel link folder **Google Drive** di Settings agar tersinkron otomatis tiap kali disimpan!

## Tabel Ringkas Fitur

| Fitur | Format / Mode | Status |
| :--- | :---: | ---: |
| Local Vault | \`.md\` & \`.docx\` | Aktif |
| Export Dokumen | PDF / DOCX / GDocs | Aktif |
| Google Drive Sync | Folder Link + Auto-Save | Siap |

## Tautan Eksplorasi

- Baca spesifikasi antarmuka di [[Hardware Design Spec]]
- Lihat daftar pintasan keyboard di [[Shortcuts & Commands]]
- Catatan lapangan pertama di [[Field Log 001]]

#pocket-hardware #knowledge-base
`;

    const specMd = `---
title: Hardware Design Spec
tags: [hardware, design, spec]
---

# Hardware Design Spec

Dokumen referensi desain untuk **joraaa-notes**, terinspirasi Teenage Engineering, Braun, Sony MiniDisc, dan Game Boy DMG.

## Palet Warna Terkurasi

| Zona | Hex | Fungsi |
| :--- | :--- | :--- |
| Warm Matte ABS | \`#DDD7CB\` | Casing utama & panel mekanis |
| Reflective Olive LCD | \`#C5CCA8\` | Layar status, Command Palette, Graph |
| Warm E-Ink Paper | \`#F4F0E6\` | Kanvas menulis nyaman berjam-jam |
| Braun Orange | \`#E05A2B\` | LED aktif, sync pulse, focus accent |

> [!TIP] Anda bisa mengklik tombol **TBL** di toolbar atau mengetik \`/table\` untuk membangun tabel secara visual tanpa mengetik tanda pipa manual!

Kembali ke [[Welcome to joraaa-notes]] atau lihat [[Field Log 001]].

#industrial #pixel-art
`;

    const shortcutsMd = `---
title: Shortcuts & Commands
tags: [guide, shortcuts]
---

# Shortcuts & Commands

| Shortcut | Aksi |
| :--- | :--- |
| \`Ctrl + K\` | Buka LCD Command Palette / Quick Switcher |
| \`Ctrl + N\` | Buat catatan baru |
| \`Ctrl + F\` | Cari & ganti teks di dalam catatan aktif |
| \`Ctrl + Shift + F\` | Toggle Focus / Compact Writing Mode |
| \`Ctrl + G\` | Toggle Pixel Knowledge Graph View |
| \`Ctrl + Shift + S\` | Sinkronisasi Google Drive sekarang |
| \`/\` di editor | Menu Slash Command (Heading, Table, Callout, Toggle, dll.) |
| \`[[\` di editor | Autocomplete Wiki-Links |

> [!TOGGLE] Tips Always-on-Top
> Gunakan tombol **PIN** di kanan atas bezel untuk menjaga **joraaa-notes** tetap mengambang (*Always-on-Top*) saat meriset atau membaca referensi.

Terhubung dengan [[Welcome to joraaa-notes]] dan [[Hardware Design Spec]].
`;

    const logMd = `---
title: Field Log 001
tags: [journal, field-notes]
---

# Field Log 001

Catatan uji coba *bi-directional linking*, ==highlight teks==, dan **Pixel Knowledge Graph**.

![Field Horizon Sample](assets/field-horizon.png)

- [x] Uji gambar inline dengan mode **Atkinson 4-Tone LCD**
- [ ] Ekspor catatan ini ke **PDF** atau **DOCX** lewat tombol \`EXPORT\`

Referensi: [[Welcome to joraaa-notes]] | [[Hardware Design Spec]] | [[Planned Prototype]]
`;

    fs.writeFileSync(path.join(this.vaultPath, 'Welcome to joraaa-notes.md'), welcomeMd, 'utf8');
    fs.writeFileSync(path.join(projectsDir, 'Hardware Design Spec.md'), specMd, 'utf8');
    fs.writeFileSync(path.join(projectsDir, 'Shortcuts & Commands.md'), shortcutsMd, 'utf8');
    fs.writeFileSync(path.join(journalDir, 'Field Log 001.md'), logMd, 'utf8');
  }

  private collectAllNoteFiles(
    dir: string,
    relPrefix = '',
    depth = 0,
    budget = { count: 0 }
  ): Array<{ relPath: string; fullPath: string }> {
    const results: Array<{ relPath: string; fullPath: string }> = [];
    if (depth > MAX_SCAN_DEPTH || budget.count >= MAX_SCAN_NOTES) return results;

    let entries: fs.Dirent[];
    try {
      if (!fs.existsSync(dir)) return results;
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return results;
    }

    for (const entry of entries) {
      if (budget.count >= MAX_SCAN_NOTES) break;
      if (entry.name.startsWith('.') || IGNORED_DIRS.has(entry.name) || entry.name.startsWith('~$')) continue;
      if (entry.isSymbolicLink()) continue;

      const full = path.join(dir, entry.name);
      const rel = relPrefix ? `${relPrefix}/${entry.name}` : entry.name;
      if (entry.isDirectory()) {
        if (entry.name === 'assets') continue;
        results.push(...this.collectAllNoteFiles(full, rel, depth + 1, budget));
      } else if (entry.isFile() && isSupportedNoteFile(entry.name)) {
        budget.count += 1;
        results.push({ relPath: rel, fullPath: full });
      }
    }
    return results;
  }

  private buildFileTree(dir: string, relPrefix = '', depth = 0, budget = { count: 0 }): FileTreeNode[] {
    if (depth > MAX_SCAN_DEPTH || budget.count >= MAX_SCAN_NOTES) return [];

    let entries: fs.Dirent[];
    try {
      if (!fs.existsSync(dir)) return [];
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return [];
    }

    const folders: FileTreeNode[] = [];
    const notes: FileTreeNode[] = [];

    for (const entry of entries) {
      if (budget.count >= MAX_SCAN_NOTES) break;
      if (entry.name.startsWith('.') || IGNORED_DIRS.has(entry.name) || entry.name.startsWith('~$')) continue;
      if (entry.isSymbolicLink()) continue;

      const full = path.join(dir, entry.name);
      const rel = relPrefix ? `${relPrefix}/${entry.name}` : entry.name;

      if (entry.isDirectory()) {
        if (entry.name === 'assets' && !relPrefix) continue;
        folders.push({
          name: entry.name,
          path: rel,
          type: 'folder',
          children: this.buildFileTree(full, rel, depth + 1, budget),
        });
      } else if (entry.isFile() && isSupportedNoteFile(entry.name)) {
        try {
          const stat = fs.statSync(full);
          const fmt = getNoteFormat(entry.name);
          budget.count += 1;
          notes.push({
            name: entry.name.replace(/\.(md|docx)$/i, ''),
            path: rel,
            type: 'note',
            format: fmt,
            updatedAt: stat.mtimeMs,
          });
        } catch {
          // skip inaccessible/locked file safely
        }
      }
    }

    folders.sort((a, b) => a.name.localeCompare(b.name));
    notes.sort((a, b) => a.name.localeCompare(b.name));
    return [...folders, ...notes];
  }

  private async readNoteFileContent(fullPath: string): Promise<string> {
    if (getNoteFormat(fullPath) === 'docx') {
      const stat = fs.statSync(fullPath);
      if (stat.size > MAX_DOCX_BYTES) {
        return `# File terlalu besar (${Math.round(stat.size / 1024 / 1024)} MB)\n\nBuka file ini langsung di Microsoft Word.\n`;
      }
      const buf = fs.readFileSync(fullPath);
      return docxBufferToMarkdown(buf);
    }
    return fs.readFileSync(fullPath, 'utf8');
  }

  public async reindexAll(): Promise<VaultIndexSnapshot> {
    const files = this.collectAllNoteFiles(this.vaultPath);
    const parsedEntries: Array<{ relPath: string; content: string; updatedAt: number }> = [];
    for (const f of files) {
      try {
        const content = await this.readNoteFileContent(f.fullPath);
        const stat = fs.statSync(f.fullPath);
        parsedEntries.push({ relPath: f.relPath, content, updatedAt: stat.mtimeMs });
      } catch {
        // skip unreadable/corrupted file safely
      }
    }
    this.indexer.rebuild(parsedEntries);
    return this.getSnapshot();
  }

  public getSnapshot(): VaultIndexSnapshot {
    const tree = this.buildFileTree(this.vaultPath);
    const vaultName = path.basename(this.vaultPath) || 'joraaa-notes Vault';
    return this.indexer.buildSnapshot(this.vaultPath, vaultName, tree);
  }

  private resolveSafePath(relPath: string): string {
    const clean = relPath.replace(/\\/g, '/').replace(/^\/+/, '');
    const full = path.resolve(this.vaultPath, clean);
    const rootResolved = path.resolve(this.vaultPath);
    if (!full.startsWith(rootResolved + path.sep) && full !== rootResolved) {
      throw new Error('Path escapes vault boundary');
    }
    return full;
  }

  public async readNote(relPath: string): Promise<NoteDocument> {
    const full = this.resolveSafePath(relPath);
    const content = await this.readNoteFileContent(full);
    const stat = fs.statSync(full);
    this.indexer.upsert(relPath, content, stat.mtimeMs);
    const doc = this.indexer.getNoteDocument(relPath);
    if (!doc) throw new Error(`Note not found: ${relPath}`);
    return doc;
  }

  public saveNote(relPath: string, content: string): Promise<NoteDocument> {
    const prev = this.saveChains.get(relPath) ?? Promise.resolve();
    const run = prev
      .catch(() => undefined)
      .then(async () => {
        const full = this.resolveSafePath(relPath);
        fs.mkdirSync(path.dirname(full), { recursive: true });
        this.suppressWatchUntil = Date.now() + 900;
        const tmp = `${full}.${Date.now()}.${Math.random().toString(36).slice(2, 8)}.nt01tmp`;

        try {
          if (getNoteFormat(relPath) === 'docx') {
            const docxBuf = await markdownToDocxBuffer(content, this.vaultPath);
            fs.writeFileSync(tmp, docxBuf);
          } else {
            fs.writeFileSync(tmp, content, 'utf8');
          }
          fs.renameSync(tmp, full);
        } catch (err) {
          try {
            if (fs.existsSync(tmp)) fs.unlinkSync(tmp);
          } catch {
            // ignore cleanup error
          }
          throw err;
        }

        const stat = fs.statSync(full);
        this.indexer.upsert(relPath, content, stat.mtimeMs);
        const doc = this.indexer.getNoteDocument(relPath);
        if (!doc) throw new Error(`Failed saving note: ${relPath}`);
        this.emitChange();
        return doc;
      });

    this.saveChains.set(relPath, run);
    return run;
  }

  public async createNote(
    folderRelPath: string,
    rawTitle: string,
    format: NoteFileFormat = 'md',
    initialContent?: string
  ): Promise<NoteDocument> {
    const cleanTitle = sanitizeFileName(rawTitle) || 'Untitled Note';
    const baseName = cleanTitle.replace(/\.(md|docx)$/i, '');
    const ext = format === 'docx' ? '.docx' : '.md';
    const folderClean = folderRelPath.replace(/\\/g, '/').replace(/^\/+|\/+$/g, '');

    let candidate = folderClean ? `${folderClean}/${baseName}${ext}` : `${baseName}${ext}`;
    let counter = 2;
    while (fs.existsSync(this.resolveSafePath(candidate))) {
      candidate = folderClean
        ? `${folderClean}/${baseName} ${counter}${ext}`
        : `${baseName} ${counter}${ext}`;
      counter++;
    }

    const content = initialContent ?? `# ${baseName}\n\n`;
    return this.saveNote(candidate, content);
  }

  public createFolder(parentRelPath: string, rawFolderName: string): VaultIndexSnapshot {
    const cleanName = sanitizeFileName(rawFolderName);
    if (!cleanName) throw new Error('Invalid folder name');
    const parentClean = parentRelPath.replace(/\\/g, '/').replace(/^\/+|\/+$/g, '');
    const rel = parentClean ? `${parentClean}/${cleanName}` : cleanName;
    const full = this.resolveSafePath(rel);
    this.suppressWatchUntil = Date.now() + 500;
    fs.mkdirSync(full, { recursive: true });
    const snapshot = this.getSnapshot();
    this.emitChange();
    return snapshot;
  }

  public async renameItem(
    relPath: string,
    rawNewName: string
  ): Promise<{ snapshot: VaultIndexSnapshot; newPath: string }> {
    const full = this.resolveSafePath(relPath);
    if (!fs.existsSync(full)) throw new Error(`Item not found: ${relPath}`);
    const stat = fs.statSync(full);
    const cleanName = sanitizeFileName(rawNewName);
    if (!cleanName) throw new Error('Invalid name');

    const parentDir = path.dirname(full);
    let finalName = cleanName;
    if (stat.isFile()) {
      const origExt = path.extname(full) || '.md';
      if (!/\.(md|docx)$/i.test(cleanName)) {
        finalName = `${cleanName}${origExt}`;
      }
    }

    const targetFull = path.join(parentDir, finalName);
    if (fs.existsSync(targetFull) && targetFull.toLowerCase() !== full.toLowerCase()) {
      throw new Error('Target already exists');
    }

    this.suppressWatchUntil = Date.now() + 600;
    fs.renameSync(full, targetFull);
    const newRel = toPosix(path.relative(this.vaultPath, targetFull));
    const snapshot = await this.reindexAll();
    this.emitChange();
    return { snapshot, newPath: newRel };
  }

  public async deleteItem(relPath: string): Promise<VaultIndexSnapshot> {
    const full = this.resolveSafePath(relPath);
    if (!fs.existsSync(full)) return this.getSnapshot();

    const trashDir = path.join(this.vaultPath, '.nt01', 'trash');
    fs.mkdirSync(trashDir, { recursive: true });
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    const dest = path.join(trashDir, `${stamp}-${path.basename(full)}`);

    this.suppressWatchUntil = Date.now() + 600;
    fs.renameSync(full, dest);
    const snapshot = await this.reindexAll();
    this.emitChange();
    return snapshot;
  }

  public saveAssetFromBuffer(fileName: string, base64Data: string): { relativePath: string; assetUrl: string } {
    const assetsDir = path.join(this.vaultPath, 'assets');
    fs.mkdirSync(assetsDir, { recursive: true });
    const rawExt = path.extname(fileName || '').toLowerCase();
    const ext = /^\.(png|jpg|jpeg|webp|gif|bmp)$/.test(rawExt) ? rawExt : '.png';
    const stem = sanitizeAssetStem(path.basename(fileName || 'paste', rawExt));
    const finalName = `${stem}-${Date.now()}${ext}`;
    const full = path.join(assetsDir, finalName);
    this.suppressWatchUntil = Date.now() + 500;
    fs.writeFileSync(full, Buffer.from(base64Data, 'base64'));
    const relativePath = `assets/${finalName}`;
    return {
      relativePath,
      assetUrl: this.toAssetUrl(relativePath),
    };
  }

  public copyAssetFile(sourceFilePath: string): { relativePath: string; assetUrl: string } {
    const assetsDir = path.join(this.vaultPath, 'assets');
    fs.mkdirSync(assetsDir, { recursive: true });
    const rawBase = path.basename(sourceFilePath);
    const rawExt = path.extname(rawBase).toLowerCase();
    const ext = /^\.(png|jpg|jpeg|webp|gif|bmp)$/.test(rawExt) ? rawExt : '.png';
    const stem = sanitizeAssetStem(path.basename(rawBase, rawExt));
    const finalName = `${stem}-${Date.now()}${ext}`;
    const dest = path.join(assetsDir, finalName);
    this.suppressWatchUntil = Date.now() + 500;
    fs.copyFileSync(sourceFilePath, dest);
    const relativePath = `assets/${finalName}`;
    return {
      relativePath,
      assetUrl: this.toAssetUrl(relativePath),
    };
  }

  public toAssetUrl(relPath: string): string {
    const clean = relPath.replace(/\\/g, '/').replace(/^\.\//, '').replace(/^\/+/, '');
    const encoded = clean
      .split('/')
      .map((s) => encodeURIComponent(s))
      .join('/');
    return `nt01-asset://vault/${encoded}`;
  }

  public resolveAssetAbsolutePath(relPath: string): string {
    return this.resolveSafePath(relPath);
  }

  public search(query: string): SearchHit[] {
    return this.indexer.search(query);
  }

  public stopWatcher() {
    if (this.watcher) {
      try {
        this.watcher.removeAllListeners();
        this.watcher.close();
      } catch {
        // ignore watcher close errors on Windows
      }
      this.watcher = null;
    }
    if (this.debounceTimer) {
      clearTimeout(this.debounceTimer);
      this.debounceTimer = null;
    }
  }

  private startWatcher() {
    this.stopWatcher();
    try {
      this.watcher = fs.watch(this.vaultPath, { recursive: true }, (_eventType, filename) => {
        if (!filename) return;
        const norm = toPosix(String(filename));
        if (norm.startsWith('.nt01/') || norm.endsWith('.nt01tmp') || norm.startsWith('.git/')) return;
        if (Date.now() < this.suppressWatchUntil) return;

        if (this.debounceTimer) clearTimeout(this.debounceTimer);
        this.debounceTimer = setTimeout(() => {
          void this.reindexAll()
            .then(() => this.emitChange())
            .catch(() => {
              // ignore transient file lock errors during external writes
            });
        }, 400);
      });
      // CRITICAL on Windows: unhandled FSWatcher 'error' events crash Electron!
      this.watcher.on('error', () => {
        this.stopWatcher();
      });
    } catch {
      // Fallback safely if OS watcher unavailable (e.g. network drives)
    }
  }

  private emitChange() {
    if (this.onChangeCallback) {
      this.onChangeCallback(this.getSnapshot());
    }
  }
}
