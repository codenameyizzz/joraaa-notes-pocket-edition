import { contextBridge, ipcRenderer } from 'electron';
import {
  AppPreferences,
  EnglishDialect,
  GrammarMode,
  NoteFileFormat,
  Nt01Api,
  PdfTheme,
  SyncStatus,
  VaultIndexSnapshot,
  WindowState,
} from '../shared/types';

const api: Nt01Api = {
  window: {
    getState: () => ipcRenderer.invoke('window:getState'),
    minimize: () => ipcRenderer.invoke('window:minimize'),
    toggleMaximize: () => ipcRenderer.invoke('window:toggleMaximize'),
    close: () => ipcRenderer.invoke('window:close'),
    togglePin: () => ipcRenderer.invoke('window:togglePin'),
    onStateChange: (cb: (state: WindowState) => void) => {
      const listener = (_e: Electron.IpcRendererEvent, state: WindowState) => cb(state);
      ipcRenderer.on('window:stateChanged', listener);
      return () => ipcRenderer.removeListener('window:stateChanged', listener);
    },
  },
  vault: {
    init: () => ipcRenderer.invoke('vault:init'),
    chooseFolder: () => ipcRenderer.invoke('vault:chooseFolder'),
    getSnapshot: () => ipcRenderer.invoke('vault:getSnapshot'),
    readNote: (relPath) => ipcRenderer.invoke('vault:readNote', relPath),
    saveNote: (relPath, content) => ipcRenderer.invoke('vault:saveNote', relPath, content),
    createNote: (folderRelPath, title, format?: NoteFileFormat, initialContent?: string) =>
      ipcRenderer.invoke('vault:createNote', folderRelPath, title, format, initialContent),
    createFolder: (parentRelPath, folderName) => ipcRenderer.invoke('vault:createFolder', parentRelPath, folderName),
    renameItem: (relPath, newName) => ipcRenderer.invoke('vault:renameItem', relPath, newName),
    deleteItem: (relPath) => ipcRenderer.invoke('vault:deleteItem', relPath),
    search: (query) => ipcRenderer.invoke('vault:search', query),
    saveAssetFromBuffer: (fileName, base64Data) =>
      ipcRenderer.invoke('vault:saveAssetFromBuffer', fileName, base64Data),
    pickImageAsset: () => ipcRenderer.invoke('vault:pickImageAsset'),
    resolveAssetUrl: (relPath) => ipcRenderer.invoke('vault:resolveAssetUrl', relPath),
    openInExplorer: (relPath) => ipcRenderer.invoke('vault:openInExplorer', relPath),
    onVaultChanged: (cb: (snapshot: VaultIndexSnapshot) => void) => {
      const listener = (_e: Electron.IpcRendererEvent, snap: VaultIndexSnapshot) => cb(snap);
      ipcRenderer.on('vault:changed', listener);
      return () => ipcRenderer.removeListener('vault:changed', listener);
    },
  },
  export: {
    toPdf: (relPath: string, theme: PdfTheme) => ipcRenderer.invoke('export:toPdf', relPath, theme),
    toDocx: (relPath: string) => ipcRenderer.invoke('export:toDocx', relPath),
    toMarkdown: (relPath: string) => ipcRenderer.invoke('export:toMarkdown', relPath),
    toGoogleDocs: (relPath: string) => ipcRenderer.invoke('export:toGoogleDocs', relPath),
  },
  grammar: {
    check: (text: string, dialect: EnglishDialect, mode: GrammarMode) =>
      ipcRenderer.invoke('grammar:check', text, dialect, mode),
  },
  sync: {
    getConfig: () => ipcRenderer.invoke('sync:getConfig'),
    saveCredentials: (payload) => ipcRenderer.invoke('sync:saveCredentials', payload),
    connect: () => ipcRenderer.invoke('sync:connect'),
    disconnect: () => ipcRenderer.invoke('sync:disconnect'),
    syncNow: () => ipcRenderer.invoke('sync:syncNow'),
    syncFile: (relPath: string) => ipcRenderer.invoke('sync:syncFile', relPath),
    getStatus: () => ipcRenderer.invoke('sync:getStatus'),
    onStatusChange: (cb: (status: SyncStatus) => void) => {
      const listener = (_e: Electron.IpcRendererEvent, status: SyncStatus) => cb(status);
      ipcRenderer.on('sync:statusChanged', listener);
      return () => ipcRenderer.removeListener('sync:statusChanged', listener);
    },
  },
  prefs: {
    get: () => ipcRenderer.invoke('prefs:get'),
    set: (patch: Partial<AppPreferences>) => ipcRenderer.invoke('prefs:set', patch),
  },
};

contextBridge.exposeInMainWorld('nt01', api);
