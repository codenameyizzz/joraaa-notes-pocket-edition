import fs from 'node:fs';
import path from 'node:path';
import { app, BrowserWindow, dialog, ipcMain, protocol, shell } from 'electron';
import {
  AppPreferences,
  EnglishDialect,
  ExportResult,
  GrammarMode,
  NoteFileFormat,
  PdfTheme,
  WindowState,
} from '../shared/types';
import { VaultManager } from './vault/vaultManager';
import { markdownToDocxBuffer } from './vault/docxCodec';
import { renderMarkdownToPdfBuffer } from './vault/pdfExporter';
import { GoogleDriveSyncEngine } from './sync/syncEngine';
import { OfflineGrammarEngine } from './grammar/grammarEngine';

// Prevent uncaught async/OS errors from killing the desktop process
process.on('uncaughtException', (err) => {
  console.error('[joraaa-notes] uncaughtException:', err);
});
process.on('unhandledRejection', (reason) => {
  console.error('[joraaa-notes] unhandledRejection:', reason);
});

function guessAssetMime(filePath: string): string {
  const ext = path.extname(filePath).toLowerCase();
  if (ext === '.png') return 'image/png';
  if (ext === '.jpg' || ext === '.jpeg') return 'image/jpeg';
  if (ext === '.gif') return 'image/gif';
  if (ext === '.webp') return 'image/webp';
  if (ext === '.bmp') return 'image/bmp';
  if (ext === '.svg') return 'image/svg+xml';
  return 'application/octet-stream';
}

interface PersistedSettings {
  vaultPath?: string;
  prefs: AppPreferences;
}

const DEFAULT_PREFS: AppPreferences = {
  editorFont: 'mono',
  defaultDitherMode: 'raw',
  autoSyncMinutes: 5,
};

protocol.registerSchemesAsPrivileged([
  {
    scheme: 'nt01-asset',
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      corsEnabled: true,
    },
  },
]);

let mainWindow: BrowserWindow | null = null;
let vaultManager: VaultManager;
let syncEngine: GoogleDriveSyncEngine;
const grammarEngine = new OfflineGrammarEngine();
let settings: PersistedSettings = { prefs: { ...DEFAULT_PREFS } };

function getSettingsPath(): string {
  return path.join(app.getPath('userData'), 'nt01-settings.json');
}

function loadSettings(): PersistedSettings {
  try {
    const p = getSettingsPath();
    if (fs.existsSync(p)) {
      const parsed = JSON.parse(fs.readFileSync(p, 'utf8')) as Partial<PersistedSettings>;
      return {
        vaultPath: parsed.vaultPath,
        prefs: { ...DEFAULT_PREFS, ...(parsed.prefs || {}) },
      };
    }
  } catch {
    // ignore corrupt settings
  }
  return { prefs: { ...DEFAULT_PREFS } };
}

function saveSettings() {
  const p = getSettingsPath();
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, JSON.stringify(settings, null, 2), 'utf8');
}

function getWindowState(): WindowState {
  if (!mainWindow) return { isMaximized: false, isPinned: false };
  return {
    isMaximized: mainWindow.isMaximized(),
    isPinned: mainWindow.isAlwaysOnTop(),
  };
}

function broadcastWindowState() {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('window:stateChanged', getWindowState());
  }
}

function createWindow() {
  const iconPath = path.join(__dirname, '..', 'build', 'icon.png');
  mainWindow = new BrowserWindow({
    width: 1240,
    height: 800,
    minWidth: 540,
    minHeight: 420,
    title: 'joraaa-notes',
    frame: false,
    transparent: true,
    hasShadow: false,
    resizable: true,
    backgroundColor: '#00000000',
    icon: fs.existsSync(iconPath) ? iconPath : undefined,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false,
    },
  });

  mainWindow.on('maximize', broadcastWindowState);
  mainWindow.on('unmaximize', broadcastWindowState);
  mainWindow.on('always-on-top-changed', broadcastWindowState);

  const devUrl = process.env.VITE_DEV_SERVER_URL;
  if (devUrl) {
    void mainWindow.loadURL(devUrl);
  } else {
    void mainWindow.loadFile(path.join(__dirname, '..', 'dist', 'index.html'));
  }

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

function registerIpc() {
  // Window controls
  ipcMain.handle('window:getState', () => getWindowState());
  ipcMain.handle('window:minimize', () => {
    mainWindow?.minimize();
  });
  ipcMain.handle('window:toggleMaximize', () => {
    if (!mainWindow) return false;
    if (mainWindow.isMaximized()) {
      mainWindow.unmaximize();
    } else {
      mainWindow.maximize();
    }
    broadcastWindowState();
    return mainWindow.isMaximized();
  });
  ipcMain.handle('window:close', () => {
    mainWindow?.close();
  });
  ipcMain.handle('window:togglePin', () => {
    if (!mainWindow) return false;
    const next = !mainWindow.isAlwaysOnTop();
    mainWindow.setAlwaysOnTop(next, 'floating');
    broadcastWindowState();
    return next;
  });

  // Vault operations (.md & .docx)
  ipcMain.handle('vault:init', () => vaultManager.initVault());
  ipcMain.handle('vault:getSnapshot', () => vaultManager.getSnapshot());
  ipcMain.handle('vault:chooseFolder', async () => {
    if (!mainWindow || mainWindow.isDestroyed()) return null;
    const wasPinned = mainWindow.isAlwaysOnTop();
    if (wasPinned) mainWindow.setAlwaysOnTop(false);
    try {
      const res = await dialog.showOpenDialog(mainWindow, {
        title: 'Select joraaa-notes Local Vault Folder (or Google Drive Mirror Folder)',
        defaultPath: fs.existsSync(vaultManager.getVaultPath()) ? vaultManager.getVaultPath() : app.getPath('documents'),
        properties: ['openDirectory', 'createDirectory'],
      });
      if (res.canceled || !res.filePaths[0]) return null;
      const chosenDir = res.filePaths[0];
      const snapshot = await vaultManager.initVault(chosenDir);
      settings.vaultPath = chosenDir;
      saveSettings();
      return snapshot;
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      console.error('[joraaa-notes] chooseFolder error:', msg);
      if (mainWindow && !mainWindow.isDestroyed()) {
        void dialog.showMessageBox(mainWindow, {
          type: 'error',
          title: 'joraaa-notes — Folder Error',
          message: 'Tidak dapat membuka folder Vault yang dipilih.',
          detail: msg,
        });
      }
      return vaultManager.getSnapshot();
    } finally {
      if (wasPinned && mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.setAlwaysOnTop(true, 'floating');
      }
    }
  });
  ipcMain.handle('vault:readNote', (_e, relPath: string) => vaultManager.readNote(relPath));
  ipcMain.handle('vault:saveNote', async (_e, relPath: string, content: string) => {
    const doc = await vaultManager.saveNote(relPath, content);
    // Instant auto-sync to Google Drive on save when connected & online!
    syncEngine.scheduleFileSync(relPath);
    return doc;
  });
  ipcMain.handle(
    'vault:createNote',
    async (_e, folderRelPath: string, title: string, format?: NoteFileFormat, initialContent?: string) => {
      const doc = await vaultManager.createNote(folderRelPath, title, format ?? 'md', initialContent);
      syncEngine.scheduleFileSync(doc.path);
      return doc;
    }
  );
  ipcMain.handle('vault:createFolder', (_e, parentRelPath: string, folderName: string) =>
    vaultManager.createFolder(parentRelPath, folderName)
  );
  ipcMain.handle('vault:renameItem', (_e, relPath: string, newName: string) =>
    vaultManager.renameItem(relPath, newName)
  );
  ipcMain.handle('vault:deleteItem', (_e, relPath: string) => vaultManager.deleteItem(relPath));
  ipcMain.handle('vault:search', (_e, query: string) => vaultManager.search(query));
  ipcMain.handle('vault:saveAssetFromBuffer', (_e, fileName: string, base64Data: string) => {
    const asset = vaultManager.saveAssetFromBuffer(fileName, base64Data);
    syncEngine.scheduleFileSync(asset.relativePath);
    return asset;
  });
  ipcMain.handle('vault:pickImageAsset', async () => {
    if (!mainWindow || mainWindow.isDestroyed()) return null;
    const wasPinned = mainWindow.isAlwaysOnTop();
    if (wasPinned) mainWindow.setAlwaysOnTop(false);
    try {
      const res = await dialog.showOpenDialog(mainWindow, {
        title: 'Insert Image into Vault Assets',
        properties: ['openFile'],
        filters: [{ name: 'Images', extensions: ['png', 'jpg', 'jpeg', 'webp', 'gif', 'bmp'] }],
      });
      if (res.canceled || !res.filePaths[0]) return null;
      const asset = vaultManager.copyAssetFile(res.filePaths[0]);
      syncEngine.scheduleFileSync(asset.relativePath);
      return asset;
    } catch (err) {
      console.error('[joraaa-notes] pickImageAsset error:', err);
      return null;
    } finally {
      if (wasPinned && mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.setAlwaysOnTop(true, 'floating');
      }
    }
  });
  ipcMain.handle('vault:resolveAssetUrl', (_e, relPath: string) => vaultManager.toAssetUrl(relPath));
  ipcMain.handle('vault:openInExplorer', (_e, relPath?: string) => {
    const target = relPath
      ? path.resolve(vaultManager.getVaultPath(), relPath)
      : vaultManager.getVaultPath();
    if (relPath && fs.existsSync(target) && fs.statSync(target).isFile()) {
      shell.showItemInFolder(target);
    } else {
      void shell.openPath(target);
    }
  });

  // Document Export (PDF, DOCX, Markdown, Google Docs)
  ipcMain.handle('export:toPdf', async (_e, relPath: string, theme: PdfTheme): Promise<ExportResult> => {
    if (!mainWindow) return { success: false, error: 'Window unavailable' };
    try {
      const doc = await vaultManager.readNote(relPath);
      const saveRes = await dialog.showSaveDialog(mainWindow, {
        title: 'Export Note as PDF',
        defaultPath: path.join(vaultManager.getVaultPath(), `${doc.title}.pdf`),
        filters: [{ name: 'PDF Document', extensions: ['pdf'] }],
      });
      if (saveRes.canceled || !saveRes.filePath) return { success: false, canceled: true };
      const pdfBuf = await renderMarkdownToPdfBuffer(doc.title, doc.content, vaultManager.getVaultPath(), theme);
      fs.writeFileSync(saveRes.filePath, pdfBuf);
      shell.showItemInFolder(saveRes.filePath);
      return { success: true, outputPath: saveRes.filePath };
    } catch (err) {
      return { success: false, error: err instanceof Error ? err.message : String(err) };
    }
  });

  ipcMain.handle('export:toDocx', async (_e, relPath: string): Promise<ExportResult> => {
    if (!mainWindow) return { success: false, error: 'Window unavailable' };
    try {
      const doc = await vaultManager.readNote(relPath);
      const saveRes = await dialog.showSaveDialog(mainWindow, {
        title: 'Export Note as Word Document (.docx)',
        defaultPath: path.join(vaultManager.getVaultPath(), `${doc.title}.docx`),
        filters: [{ name: 'Word Document', extensions: ['docx'] }],
      });
      if (saveRes.canceled || !saveRes.filePath) return { success: false, canceled: true };
      const buf = await markdownToDocxBuffer(doc.content, vaultManager.getVaultPath());
      fs.writeFileSync(saveRes.filePath, buf);
      shell.showItemInFolder(saveRes.filePath);
      return { success: true, outputPath: saveRes.filePath };
    } catch (err) {
      return { success: false, error: err instanceof Error ? err.message : String(err) };
    }
  });

  ipcMain.handle('export:toMarkdown', async (_e, relPath: string): Promise<ExportResult> => {
    if (!mainWindow) return { success: false, error: 'Window unavailable' };
    try {
      const doc = await vaultManager.readNote(relPath);
      const saveRes = await dialog.showSaveDialog(mainWindow, {
        title: 'Export Note as Markdown (.md)',
        defaultPath: path.join(vaultManager.getVaultPath(), `${doc.title}.md`),
        filters: [{ name: 'Markdown', extensions: ['md'] }],
      });
      if (saveRes.canceled || !saveRes.filePath) return { success: false, canceled: true };
      fs.writeFileSync(saveRes.filePath, doc.content, 'utf8');
      shell.showItemInFolder(saveRes.filePath);
      return { success: true, outputPath: saveRes.filePath };
    } catch (err) {
      return { success: false, error: err instanceof Error ? err.message : String(err) };
    }
  });

  ipcMain.handle('export:toGoogleDocs', async (_e, relPath: string): Promise<ExportResult> => {
    try {
      if (!syncEngine.getConfig().isConnected) {
        return { success: false, error: 'Hubungkan Google Drive terlebih dahulu di Settings.' };
      }
      const res = await syncEngine.uploadAsGoogleDoc(relPath);
      if (res.webViewLink) {
        void shell.openExternal(res.webViewLink);
      }
      return { success: true, webViewLink: res.webViewLink };
    } catch (err) {
      return { success: false, error: err instanceof Error ? err.message : String(err) };
    }
  });

  // Offline English Grammar & IELTS Writing Coach
  ipcMain.handle('grammar:check', (_e, text: string, dialect: EnglishDialect, mode: GrammarMode) =>
    grammarEngine.check(text, dialect, mode)
  );

  // Google Drive Sync
  ipcMain.handle('sync:getConfig', () => syncEngine.getConfig());
  ipcMain.handle('sync:saveCredentials', (_e, payload) => syncEngine.saveCredentials(payload));
  ipcMain.handle('sync:connect', () => syncEngine.connect());
  ipcMain.handle('sync:disconnect', () => syncEngine.disconnect());
  ipcMain.handle('sync:syncNow', () => syncEngine.syncNow());
  ipcMain.handle('sync:syncFile', (_e, relPath: string) => syncEngine.syncSingleFile(relPath));
  ipcMain.handle('sync:getStatus', () => syncEngine.getStatus());

  // Preferences
  ipcMain.handle('prefs:get', () => settings.prefs);
  ipcMain.handle('prefs:set', (_e, patch: Partial<AppPreferences>) => {
    settings.prefs = { ...settings.prefs, ...patch };
    saveSettings();
    return settings.prefs;
  });
}

app.whenReady().then(() => {
  settings = loadSettings();
  vaultManager = new VaultManager(settings.vaultPath);
  syncEngine = new GoogleDriveSyncEngine(vaultManager);

  vaultManager.setOnChange((snapshot) => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('vault:changed', snapshot);
    }
  });

  syncEngine.setOnStatusChange((status) => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('sync:statusChanged', status);
    }
  });

  protocol.handle('nt01-asset', async (req) => {
    try {
      const url = new URL(req.url);
      const rel = decodeURIComponent(url.pathname).replace(/^\/+/, '');
      const absPath = vaultManager.resolveAssetAbsolutePath(rel);
      if (!fs.existsSync(absPath) || !fs.statSync(absPath).isFile()) {
        return new Response('Not found', { status: 404 });
      }
      const data = await fs.promises.readFile(absPath);
      return new Response(data, {
        status: 200,
        headers: {
          'Content-Type': guessAssetMime(absPath),
          'Access-Control-Allow-Origin': '*',
          'Cache-Control': 'no-cache',
        },
      });
    } catch {
      return new Response('Forbidden', { status: 403 });
    }
  });

  registerIpc();
  createWindow();
  syncEngine.restartAutoSyncTimer();

  if (syncEngine.getConfig().isConnected) {
    setTimeout(() => {
      void syncEngine.syncNow();
    }, 2500);
  }
});

app.on('before-quit', () => {
  vaultManager?.stopWatcher();
  syncEngine?.stopAutoSyncTimer();
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
