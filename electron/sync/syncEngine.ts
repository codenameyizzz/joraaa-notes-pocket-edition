import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { SyncConfig, SyncStatus } from '../../shared/types';
import { VaultManager } from '../vault/vaultManager';
import { markdownToDocxBuffer } from '../vault/docxCodec';
import { GoogleDriveClient } from './driveClient';
import { OAuthPkceManager } from './oauthPkce';

interface ManifestEntry {
  driveFileId: string;
  localMd5: string;
  remoteMd5: string;
  lastSyncedAt: number;
}

interface SyncManifest {
  remoteFolderId?: string;
  entries: Record<string, ManifestEntry>;
}

const IGNORED_DIRS = new Set(['.nt01', '.git', 'node_modules', '.obsidian', '.trash']);

function md5OfBuffer(buf: Buffer): string {
  return crypto.createHash('md5').update(buf).digest('hex');
}

function guessMimeType(relPath: string): string {
  const lower = relPath.toLowerCase();
  if (lower.endsWith('.md')) return 'text/markdown';
  if (lower.endsWith('.docx')) return 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
  if (lower.endsWith('.png')) return 'image/png';
  if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) return 'image/jpeg';
  if (lower.endsWith('.gif')) return 'image/gif';
  if (lower.endsWith('.webp')) return 'image/webp';
  return 'application/octet-stream';
}

function formatConflictStamp(date = new Date()): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}${p(date.getMonth() + 1)}${p(date.getDate())}-${p(date.getHours())}${p(
    date.getMinutes()
  )}${p(date.getSeconds())}`;
}

function buildConflictPath(relPath: string): string {
  const ext = path.extname(relPath);
  const stem = relPath.slice(0, relPath.length - ext.length);
  return `${stem}.conflict-${formatConflictStamp()}${ext || '.md'}`;
}

function isNetworkError(err: unknown): boolean {
  const msg = String(err instanceof Error ? err.message : err).toLowerCase();
  return (
    msg.includes('fetch failed') ||
    msg.includes('enotfound') ||
    msg.includes('eai_again') ||
    msg.includes('econnreset') ||
    msg.includes('etimedout') ||
    msg.includes('network')
  );
}

export class GoogleDriveSyncEngine {
  private oauth = new OAuthPkceManager();
  private drive = new GoogleDriveClient();
  private vaultManager: VaultManager;
  private status: SyncStatus;
  private autoTimer: NodeJS.Timeout | null = null;
  private saveSyncTimer: NodeJS.Timeout | null = null;
  private pendingSaveFiles = new Set<string>();
  private isRunning = false;
  private onStatusCb: ((status: SyncStatus) => void) | null = null;

  constructor(vaultManager: VaultManager) {
    this.vaultManager = vaultManager;
    const auth = this.oauth.getState();
    this.status = {
      state: this.oauth.isConnected() ? 'SYNCED' : 'AUTH_NEEDED',
      message: this.oauth.isConnected() ? 'READY TO SYNC' : 'CONNECT GOOGLE DRIVE',
      lastSyncedAt: null,
      conflictFiles: [],
      pendingChanges: 0,
      connectedEmail: auth.connectedEmail,
      isConnected: this.oauth.isConnected(),
    };
  }

  public setOnStatusChange(cb: (status: SyncStatus) => void) {
    this.onStatusCb = cb;
  }

  public getConfig(): SyncConfig {
    const s = this.oauth.getState();
    return {
      clientId: s.clientId,
      hasClientSecret: Boolean(s.clientSecret),
      folderLinkOrId: s.folderLinkOrId || '',
      resolvedFolderId: s.resolvedFolderId || '',
      remoteFolderName: s.remoteFolderName || 'joraaa-notes Vault',
      autoSyncMinutes: s.autoSyncMinutes ?? 5,
      syncOnSave: s.syncOnSave ?? true,
      uploadAsGoogleDocs: s.uploadAsGoogleDocs ?? false,
      connectedEmail: s.connectedEmail,
      isConnected: this.oauth.isConnected(),
    };
  }

  public getStatus(): SyncStatus {
    return { ...this.status };
  }

  private updateStatus(patch: Partial<SyncStatus>) {
    this.status = { ...this.status, ...patch };
    if (this.onStatusCb) {
      this.onStatusCb(this.getStatus());
    }
  }

  public saveCredentials(payload: {
    clientId: string;
    clientSecret?: string;
    folderLinkOrId?: string;
    remoteFolderName?: string;
    autoSyncMinutes?: 0 | 2 | 5 | 15;
    syncOnSave?: boolean;
    uploadAsGoogleDocs?: boolean;
  }): SyncConfig {
    this.oauth.saveCredentials(payload);
    this.restartAutoSyncTimer();
    const connected = this.oauth.isConnected();
    this.updateStatus({
      isConnected: connected,
      connectedEmail: this.oauth.getState().connectedEmail,
      state: connected ? this.status.state : 'AUTH_NEEDED',
      message: connected ? this.status.message : 'CONNECT GOOGLE DRIVE',
    });
    return this.getConfig();
  }

  public async connect(): Promise<SyncStatus> {
    this.updateStatus({ state: 'SYNCING', message: 'AWAITING BROWSER OAUTH...' });
    try {
      const token = await this.oauth.connectInteractive();
      const email = await this.drive.getUserEmail(token);
      if (email) this.oauth.setConnectedEmail(email);

      this.updateStatus({
        isConnected: true,
        connectedEmail: email,
        state: 'SYNCING',
        message: 'INITIALIZING SYNC...',
      });
      this.restartAutoSyncTimer();
      return await this.syncNow();
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      this.updateStatus({
        state: isNetworkError(err) ? 'OFFLINE' : 'ERROR',
        message: msg.slice(0, 80),
        isConnected: this.oauth.isConnected(),
      });
      return this.getStatus();
    }
  }

  public disconnect(): SyncStatus {
    this.oauth.disconnect();
    this.stopAutoSyncTimer();
    this.pendingSaveFiles.clear();
    this.updateStatus({
      state: 'AUTH_NEEDED',
      message: 'DISCONNECTED',
      isConnected: false,
      connectedEmail: undefined,
      lastSyncedAt: null,
      pendingChanges: 0,
    });
    return this.getStatus();
  }

  public restartAutoSyncTimer() {
    this.stopAutoSyncTimer();
    const mins = this.oauth.getState().autoSyncMinutes;
    if (!this.oauth.isConnected() || !mins) return;
    this.autoTimer = setInterval(() => {
      void this.syncNow();
    }, mins * 60 * 1000);
  }

  public stopAutoSyncTimer() {
    if (this.autoTimer) {
      clearInterval(this.autoTimer);
      this.autoTimer = null;
    }
    if (this.saveSyncTimer) {
      clearTimeout(this.saveSyncTimer);
      this.saveSyncTimer = null;
    }
  }

  // Triggered automatically right after user saves a note (instant cloud backup when online!)
  public scheduleFileSync(relPath: string) {
    const auth = this.oauth.getState();
    if (!this.oauth.isConnected() || !auth.syncOnSave) return;

    this.pendingSaveFiles.add(relPath);
    this.updateStatus({ pendingChanges: this.pendingSaveFiles.size });

    if (this.saveSyncTimer) clearTimeout(this.saveSyncTimer);
    this.saveSyncTimer = setTimeout(() => {
      const files = Array.from(this.pendingSaveFiles);
      this.pendingSaveFiles.clear();
      if (files.length === 1) {
        void this.syncSingleFile(files[0]);
      } else if (files.length > 1) {
        void this.syncNow();
      }
    }, 1200);
  }

  private getManifestPath(): string {
    return path.join(this.vaultManager.getVaultPath(), '.nt01', 'sync-state.json');
  }

  private loadManifest(): SyncManifest {
    const p = this.getManifestPath();
    try {
      if (fs.existsSync(p)) {
        const parsed = JSON.parse(fs.readFileSync(p, 'utf8')) as SyncManifest;
        return { remoteFolderId: parsed.remoteFolderId, entries: parsed.entries || {} };
      }
    } catch {
      // reset clean manifest if unreadable
    }
    return { entries: {} };
  }

  private saveManifest(manifest: SyncManifest) {
    const p = this.getManifestPath();
    fs.mkdirSync(path.dirname(p), { recursive: true });
    fs.writeFileSync(p, JSON.stringify(manifest, null, 2), 'utf8');
  }

  private async resolveTargetRootFolderId(token: string): Promise<string> {
    const auth = this.oauth.getState();
    if (auth.resolvedFolderId) {
      await this.drive.verifyFolderExists(token, auth.resolvedFolderId);
      return auth.resolvedFolderId;
    }
    const rootFolderName = auth.remoteFolderName || 'joraaa-notes Vault';
    return this.drive.findOrCreateFolder(token, rootFolderName);
  }

  public async syncSingleFile(relPath: string): Promise<SyncStatus> {
    if (!this.oauth.isConnected()) return this.getStatus();
    if (this.isRunning) {
      this.pendingSaveFiles.add(relPath);
      return this.getStatus();
    }

    const fullPath = path.resolve(this.vaultManager.getVaultPath(), relPath);
    if (!fs.existsSync(fullPath)) return this.syncNow();

    this.isRunning = true;
    this.updateStatus({ state: 'SYNCING', message: `SAVING ${path.basename(relPath).toUpperCase()}...` });

    try {
      const token = await this.oauth.getValidAccessToken();
      const manifest = this.loadManifest();
      const rootFolderId = await this.resolveTargetRootFolderId(token);
      manifest.remoteFolderId = rootFolderId;

      const buffer = fs.readFileSync(fullPath);
      const localMd5 = md5OfBuffer(buffer);
      const mime = guessMimeType(relPath);
      const existing = manifest.entries[relPath];

      if (existing?.driveFileId) {
        try {
          const up = await this.drive.updateFile(token, existing.driveFileId, mime, buffer);
          manifest.entries[relPath] = {
            driveFileId: up.id,
            localMd5,
            remoteMd5: up.md5Checksum || localMd5,
            lastSyncedAt: Date.now(),
          };
        } catch {
          // If remote file was deleted, upload fresh
          const { folders } = await this.drive.listTreeFiles(token, rootFolderId);
          const folderRel = relPath.includes('/') ? relPath.slice(0, relPath.lastIndexOf('/')) : '';
          const fileName = path.basename(relPath);
          const parentId = await this.drive.ensureNestedFolders(token, folders, folderRel);
          const up = await this.drive.uploadNewFile(token, parentId, fileName, mime, buffer);
          manifest.entries[relPath] = {
            driveFileId: up.id,
            localMd5,
            remoteMd5: up.md5Checksum || localMd5,
            lastSyncedAt: Date.now(),
          };
        }
      } else {
        const { folders } = await this.drive.listTreeFiles(token, rootFolderId);
        const folderRel = relPath.includes('/') ? relPath.slice(0, relPath.lastIndexOf('/')) : '';
        const fileName = path.basename(relPath);
        const parentId = await this.drive.ensureNestedFolders(token, folders, folderRel);
        const up = await this.drive.uploadNewFile(token, parentId, fileName, mime, buffer);
        manifest.entries[relPath] = {
          driveFileId: up.id,
          localMd5,
          remoteMd5: up.md5Checksum || localMd5,
          lastSyncedAt: Date.now(),
        };
      }

      this.saveManifest(manifest);
      const conflicts = this.vaultManager.getSnapshot().conflicts;
      this.updateStatus({
        state: conflicts.length > 0 ? 'CONFLICT' : 'SYNCED',
        message: `SAVED TO DRIVE ${new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`,
        lastSyncedAt: Date.now(),
        pendingChanges: this.pendingSaveFiles.size,
      });
    } catch (err) {
      this.pendingSaveFiles.add(relPath);
      const msg = err instanceof Error ? err.message : String(err);
      if (msg === 'AUTH_NEEDED') {
        this.updateStatus({ state: 'AUTH_NEEDED', message: 'RE-AUTH REQUIRED', isConnected: false });
      } else if (isNetworkError(err)) {
        this.updateStatus({
          state: 'OFFLINE',
          message: `OFFLINE (${this.pendingSaveFiles.size} QUEUED)`,
          pendingChanges: this.pendingSaveFiles.size,
        });
      } else {
        this.updateStatus({ state: 'ERROR', message: msg.slice(0, 72) });
      }
    } finally {
      this.isRunning = false;
    }

    return this.getStatus();
  }

  public async uploadAsGoogleDoc(relPath: string): Promise<{ id: string; webViewLink?: string }> {
    const token = await this.oauth.getValidAccessToken();
    const rootFolderId = await this.resolveTargetRootFolderId(token);
    const doc = await this.vaultManager.readNote(relPath);
    const docxBuffer = await markdownToDocxBuffer(doc.content, this.vaultManager.getVaultPath());
    const uploaded = await this.drive.uploadNewFile(
      token,
      rootFolderId,
      doc.title,
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      docxBuffer,
      'application/vnd.google-apps.document'
    );
    return { id: uploaded.id, webViewLink: uploaded.webViewLink };
  }

  private scanLocalSyncableFiles(): Map<string, { fullPath: string; md5: string; buffer: Buffer }> {
    const root = this.vaultManager.getVaultPath();
    const result = new Map<string, { fullPath: string; md5: string; buffer: Buffer }>();

    const walk = (dir: string, prefix: string) => {
      if (!fs.existsSync(dir)) return;
      const entries = fs.readdirSync(dir, { withFileTypes: true });
      for (const entry of entries) {
        if (entry.name.startsWith('.') || IGNORED_DIRS.has(entry.name) || entry.name.startsWith('~$')) continue;
        if (entry.name.endsWith('.nt01tmp')) continue;
        const full = path.join(dir, entry.name);
        const rel = prefix ? `${prefix}/${entry.name}` : entry.name;
        if (entry.isDirectory()) {
          walk(full, rel);
        } else if (entry.isFile()) {
          const lower = entry.name.toLowerCase();
          const isNote = lower.endsWith('.md') || lower.endsWith('.docx');
          const isAsset =
            rel.startsWith('assets/') &&
            (lower.endsWith('.png') ||
              lower.endsWith('.jpg') ||
              lower.endsWith('.jpeg') ||
              lower.endsWith('.webp') ||
              lower.endsWith('.gif'));
          if (isNote || isAsset) {
            const buffer = fs.readFileSync(full);
            result.set(rel, { fullPath: full, md5: md5OfBuffer(buffer), buffer });
          }
        }
      }
    };

    walk(root, '');
    return result;
  }

  private writeLocalAtomic(relPath: string, content: Buffer) {
    const full = path.resolve(this.vaultManager.getVaultPath(), relPath);
    fs.mkdirSync(path.dirname(full), { recursive: true });
    const tmp = `${full}.nt01tmp`;
    fs.writeFileSync(tmp, content);
    fs.renameSync(tmp, full);
  }

  public async syncNow(): Promise<SyncStatus> {
    if (this.isRunning) return this.getStatus();
    if (!this.oauth.isConnected()) {
      this.updateStatus({
        state: 'AUTH_NEEDED',
        message: 'CONNECT GOOGLE DRIVE',
        isConnected: false,
      });
      return this.getStatus();
    }

    this.isRunning = true;
    this.updateStatus({ state: 'SYNCING', message: 'SYNCING WITH DRIVE...' });

    try {
      const token = await this.oauth.getValidAccessToken();
      const auth = this.oauth.getState();
      const manifest = this.loadManifest();

      const rootFolderId = await this.resolveTargetRootFolderId(token);
      manifest.remoteFolderId = rootFolderId;

      const { files: remoteFiles, folders: folderCache } = await this.drive.listTreeFiles(token, rootFolderId);
      const localFiles = this.scanLocalSyncableFiles();

      const allPaths = new Set<string>([
        ...localFiles.keys(),
        ...remoteFiles.keys(),
        ...Object.keys(manifest.entries),
      ]);

      const conflictFiles: string[] = [];
      let changedLocal = false;

      for (const relPath of allPaths) {
        const local = localFiles.get(relPath);
        const remote = remoteFiles.get(relPath);
        // Skip native Google Docs / Sheets workspace files without binary md5 during raw mirror sync
        if (remote && remote.mimeType.startsWith('application/vnd.google-apps.')) {
          continue;
        }
        const prev = manifest.entries[relPath];
        const mime = guessMimeType(relPath);
        const folderRel = relPath.includes('/') ? relPath.slice(0, relPath.lastIndexOf('/')) : '';
        const fileName = relPath.includes('/') ? relPath.slice(relPath.lastIndexOf('/') + 1) : relPath;

        if (local && !remote && !prev) {
          const parentId = await this.drive.ensureNestedFolders(token, folderCache, folderRel);
          const up = await this.drive.uploadNewFile(token, parentId, fileName, mime, local.buffer);
          manifest.entries[relPath] = {
            driveFileId: up.id,
            localMd5: local.md5,
            remoteMd5: up.md5Checksum || local.md5,
            lastSyncedAt: Date.now(),
          };
          continue;
        }

        if (!local && remote && !prev) {
          const lower = relPath.toLowerCase();
          if (!lower.endsWith('.md') && !lower.endsWith('.docx') && !relPath.startsWith('assets/')) continue;
          const buf = await this.drive.downloadFile(token, remote.id);
          this.writeLocalAtomic(relPath, buf);
          changedLocal = true;
          const dlMd5 = md5OfBuffer(buf);
          manifest.entries[relPath] = {
            driveFileId: remote.id,
            localMd5: dlMd5,
            remoteMd5: remote.md5Checksum || dlMd5,
            lastSyncedAt: Date.now(),
          };
          continue;
        }

        if (local && remote) {
          const remoteMd5 = remote.md5Checksum || '';
          if (remoteMd5 && local.md5 === remoteMd5) {
            manifest.entries[relPath] = {
              driveFileId: remote.id,
              localMd5: local.md5,
              remoteMd5,
              lastSyncedAt: Date.now(),
            };
            continue;
          }

          const localChanged = !prev || local.md5 !== prev.localMd5;
          const remoteChanged = !prev || (remoteMd5 ? remoteMd5 !== prev.remoteMd5 : true);

          if (localChanged && !remoteChanged) {
            const up = await this.drive.updateFile(token, remote.id, mime, local.buffer);
            manifest.entries[relPath] = {
              driveFileId: up.id,
              localMd5: local.md5,
              remoteMd5: up.md5Checksum || local.md5,
              lastSyncedAt: Date.now(),
            };
          } else if (!localChanged && remoteChanged) {
            const buf = await this.drive.downloadFile(token, remote.id);
            this.writeLocalAtomic(relPath, buf);
            changedLocal = true;
            const dlMd5 = md5OfBuffer(buf);
            manifest.entries[relPath] = {
              driveFileId: remote.id,
              localMd5: dlMd5,
              remoteMd5: remote.md5Checksum || dlMd5,
              lastSyncedAt: Date.now(),
            };
          } else {
            const remoteBuf = await this.drive.downloadFile(token, remote.id);
            const conflictRel = buildConflictPath(relPath);
            this.writeLocalAtomic(conflictRel, remoteBuf);
            changedLocal = true;
            conflictFiles.push(conflictRel);

            const parentId = await this.drive.ensureNestedFolders(token, folderCache, folderRel);
            const conflictName = conflictRel.includes('/')
              ? conflictRel.slice(conflictRel.lastIndexOf('/') + 1)
              : conflictRel;
            const upConflict = await this.drive.uploadNewFile(token, parentId, conflictName, mime, remoteBuf);
            const conflictMd5 = md5OfBuffer(remoteBuf);
            manifest.entries[conflictRel] = {
              driveFileId: upConflict.id,
              localMd5: conflictMd5,
              remoteMd5: upConflict.md5Checksum || conflictMd5,
              lastSyncedAt: Date.now(),
            };

            const upLocal = await this.drive.updateFile(token, remote.id, mime, local.buffer);
            manifest.entries[relPath] = {
              driveFileId: upLocal.id,
              localMd5: local.md5,
              remoteMd5: upLocal.md5Checksum || local.md5,
              lastSyncedAt: Date.now(),
            };
          }
          continue;
        }

        if (!local && remote && prev) {
          const remoteChanged = remote.md5Checksum ? remote.md5Checksum !== prev.remoteMd5 : false;
          if (remoteChanged) {
            const buf = await this.drive.downloadFile(token, remote.id);
            this.writeLocalAtomic(relPath, buf);
            changedLocal = true;
            const dlMd5 = md5OfBuffer(buf);
            manifest.entries[relPath] = {
              driveFileId: remote.id,
              localMd5: dlMd5,
              remoteMd5: remote.md5Checksum || dlMd5,
              lastSyncedAt: Date.now(),
            };
          } else {
            await this.drive.trashFile(token, remote.id);
            delete manifest.entries[relPath];
          }
          continue;
        }

        if (local && !remote && prev) {
          const localChanged = local.md5 !== prev.localMd5;
          if (localChanged) {
            const parentId = await this.drive.ensureNestedFolders(token, folderCache, folderRel);
            const up = await this.drive.uploadNewFile(token, parentId, fileName, mime, local.buffer);
            manifest.entries[relPath] = {
              driveFileId: up.id,
              localMd5: local.md5,
              remoteMd5: up.md5Checksum || local.md5,
              lastSyncedAt: Date.now(),
            };
          } else {
            await this.vaultManager.deleteItem(relPath);
            changedLocal = true;
            delete manifest.entries[relPath];
          }
          continue;
        }

        if (!local && !remote && prev) {
          delete manifest.entries[relPath];
        }
      }

      this.saveManifest(manifest);
      this.pendingSaveFiles.clear();

      if (changedLocal) {
        await this.vaultManager.reindexAll();
      }

      const allVaultConflicts = this.vaultManager.getSnapshot().conflicts;
      const mergedConflicts = Array.from(new Set([...conflictFiles, ...allVaultConflicts]));

      this.updateStatus({
        state: mergedConflicts.length > 0 ? 'CONFLICT' : 'SYNCED',
        message:
          mergedConflicts.length > 0
            ? `CONFLICT: ${mergedConflicts.length} FILE(S)`
            : `SYNCED ${new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`,
        lastSyncedAt: Date.now(),
        conflictFiles: mergedConflicts,
        pendingChanges: 0,
        isConnected: true,
        connectedEmail: auth.connectedEmail,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (msg === 'AUTH_NEEDED') {
        this.updateStatus({
          state: 'AUTH_NEEDED',
          message: 'RE-AUTH REQUIRED',
          isConnected: false,
        });
      } else if (isNetworkError(err)) {
        this.updateStatus({
          state: 'OFFLINE',
          message: 'OFFLINE — LOCAL VAULT ACTIVE',
        });
      } else {
        this.updateStatus({
          state: 'ERROR',
          message: msg.slice(0, 72),
        });
      }
    } finally {
      this.isRunning = false;
    }

    return this.getStatus();
  }
}
