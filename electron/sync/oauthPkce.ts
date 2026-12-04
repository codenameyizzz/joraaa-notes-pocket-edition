import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { app, safeStorage, shell } from 'electron';

export interface StoredSyncAuth {
  clientId: string;
  clientSecret?: string;
  folderLinkOrId: string;
  resolvedFolderId: string;
  remoteFolderName: string;
  autoSyncMinutes: 0 | 2 | 5 | 15;
  syncOnSave: boolean;
  uploadAsGoogleDocs: boolean;
  accessToken?: string;
  refreshToken?: string;
  expiresAt?: number;
  connectedEmail?: string;
}

const DEFAULT_AUTH: StoredSyncAuth = {
  clientId: '',
  clientSecret: '',
  folderLinkOrId: '',
  resolvedFolderId: '',
  remoteFolderName: 'joraaa-notes Vault',
  autoSyncMinutes: 5,
  syncOnSave: true,
  uploadAsGoogleDocs: false,
};

export function parseGoogleDriveFolderId(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';

  // Match https://drive.google.com/drive/folders/<ID> or /u/0/folders/<ID>
  const foldersMatch = /\/folders\/([a-zA-Z0-9_-]{10,})/.exec(trimmed);
  if (foldersMatch) return foldersMatch[1];

  // Match ?id=<ID> or &id=<ID>
  const idParamMatch = /[?&]id=([a-zA-Z0-9_-]{10,})/.exec(trimmed);
  if (idParamMatch) return idParamMatch[1];

  // Raw folder ID directly pasted
  if (/^[a-zA-Z0-9_-]{10,}$/.test(trimmed)) return trimmed;

  return '';
}

function base64UrlEncode(buf: Buffer): string {
  return buf.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export class OAuthPkceManager {
  private authFilePath: string;
  private state: StoredSyncAuth;

  constructor() {
    this.authFilePath = path.join(app.getPath('userData'), 'nt01-sync-auth.bin');
    this.state = this.load();
  }

  private load(): StoredSyncAuth {
    try {
      if (!fs.existsSync(this.authFilePath)) {
        return { ...DEFAULT_AUTH };
      }
      const raw = fs.readFileSync(this.authFilePath);
      let jsonStr: string;
      if (safeStorage.isEncryptionAvailable()) {
        jsonStr = safeStorage.decryptString(raw);
      } else {
        jsonStr = raw.toString('utf8');
      }
      const parsed = JSON.parse(jsonStr) as Partial<StoredSyncAuth>;
      const merged: StoredSyncAuth = {
        ...DEFAULT_AUTH,
        ...parsed,
      };
      merged.resolvedFolderId = parseGoogleDriveFolderId(merged.folderLinkOrId || '');
      return merged;
    } catch {
      return { ...DEFAULT_AUTH };
    }
  }

  private save() {
    fs.mkdirSync(path.dirname(this.authFilePath), { recursive: true });
    const jsonStr = JSON.stringify(this.state);
    if (safeStorage.isEncryptionAvailable()) {
      const enc = safeStorage.encryptString(jsonStr);
      fs.writeFileSync(this.authFilePath, enc);
    } else {
      fs.writeFileSync(this.authFilePath, jsonStr, 'utf8');
    }
  }

  public getState(): StoredSyncAuth {
    return { ...this.state };
  }

  public isConnected(): boolean {
    return Boolean(this.state.clientId && this.state.refreshToken);
  }

  public saveCredentials(payload: {
    clientId: string;
    clientSecret?: string;
    folderLinkOrId?: string;
    remoteFolderName?: string;
    autoSyncMinutes?: 0 | 2 | 5 | 15;
    syncOnSave?: boolean;
    uploadAsGoogleDocs?: boolean;
  }) {
    const clientChanged = payload.clientId.trim() !== this.state.clientId;
    const prevHadFolderId = Boolean(this.state.resolvedFolderId);

    this.state.clientId = payload.clientId.trim();
    if (payload.clientSecret !== undefined) {
      this.state.clientSecret = payload.clientSecret.trim();
    }
    if (payload.folderLinkOrId !== undefined) {
      this.state.folderLinkOrId = payload.folderLinkOrId.trim();
      this.state.resolvedFolderId = parseGoogleDriveFolderId(this.state.folderLinkOrId);
    }
    if (payload.remoteFolderName !== undefined && payload.remoteFolderName.trim()) {
      this.state.remoteFolderName = payload.remoteFolderName.trim();
    }
    if (payload.autoSyncMinutes !== undefined) {
      this.state.autoSyncMinutes = payload.autoSyncMinutes;
    }
    if (payload.syncOnSave !== undefined) {
      this.state.syncOnSave = payload.syncOnSave;
    }
    if (payload.uploadAsGoogleDocs !== undefined) {
      this.state.uploadAsGoogleDocs = payload.uploadAsGoogleDocs;
    }

    // If user switched from no folder link (drive.file) to a pasted folder link (needs drive scope), or changed Client ID -> re-auth cleanly
    const nowHasFolderId = Boolean(this.state.resolvedFolderId);
    if (clientChanged || (!prevHadFolderId && nowHasFolderId && this.state.refreshToken)) {
      this.state.accessToken = undefined;
      this.state.refreshToken = undefined;
      this.state.expiresAt = undefined;
      this.state.connectedEmail = undefined;
    }
    this.save();
  }

  public setConnectedEmail(email: string) {
    this.state.connectedEmail = email;
    this.save();
  }

  public disconnect() {
    this.state.accessToken = undefined;
    this.state.refreshToken = undefined;
    this.state.expiresAt = undefined;
    this.state.connectedEmail = undefined;
    this.save();
  }

  public async connectInteractive(): Promise<string> {
    if (!this.state.clientId) {
      throw new Error('Client ID belum diisi. Lihat GOOGLE_DRIVE_SETUP.md untuk cara membuat OAuth Client ID gratis.');
    }

    const codeVerifier = base64UrlEncode(crypto.randomBytes(48));
    const codeChallenge = base64UrlEncode(crypto.createHash('sha256').update(codeVerifier).digest());
    const oauthState = base64UrlEncode(crypto.randomBytes(24));

    // When targeting a pasted existing Google Drive folder link, Drive API requires `drive` scope;
    // when creating an app-owned folder automatically, use minimal `drive.file` scope.
    const scope = this.state.resolvedFolderId
      ? 'https://www.googleapis.com/auth/drive'
      : 'https://www.googleapis.com/auth/drive.file';

    const { code, redirectUri } = await this.listenForAuthCode(codeChallenge, oauthState, scope);

    const params = new URLSearchParams({
      client_id: this.state.clientId,
      code,
      code_verifier: codeVerifier,
      grant_type: 'authorization_code',
      redirect_uri: redirectUri,
    });
    if (this.state.clientSecret) {
      params.set('client_secret', this.state.clientSecret);
    }

    const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: params.toString(),
    });

    const data = (await tokenRes.json()) as {
      access_token?: string;
      refresh_token?: string;
      expires_in?: number;
      error?: string;
      error_description?: string;
    };

    if (!tokenRes.ok || !data.access_token) {
      throw new Error(data.error_description || data.error || `Token exchange failed (${tokenRes.status})`);
    }

    this.state.accessToken = data.access_token;
    if (data.refresh_token) {
      this.state.refreshToken = data.refresh_token;
    }
    this.state.expiresAt = Date.now() + ((data.expires_in ?? 3500) - 60) * 1000;
    this.save();
    return data.access_token;
  }

  public async getValidAccessToken(): Promise<string> {
    if (this.state.accessToken && this.state.expiresAt && Date.now() < this.state.expiresAt) {
      return this.state.accessToken;
    }

    if (!this.state.clientId || !this.state.refreshToken) {
      throw new Error('AUTH_NEEDED');
    }

    const params = new URLSearchParams({
      client_id: this.state.clientId,
      refresh_token: this.state.refreshToken,
      grant_type: 'refresh_token',
    });
    if (this.state.clientSecret) {
      params.set('client_secret', this.state.clientSecret);
    }

    const res = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: params.toString(),
    });

    const data = (await res.json()) as {
      access_token?: string;
      expires_in?: number;
      error?: string;
      error_description?: string;
    };

    if (!res.ok || !data.access_token) {
      if (data.error === 'invalid_grant') {
        this.disconnect();
        throw new Error('AUTH_NEEDED');
      }
      throw new Error(data.error_description || data.error || `Token refresh failed (${res.status})`);
    }

    this.state.accessToken = data.access_token;
    this.state.expiresAt = Date.now() + ((data.expires_in ?? 3500) - 60) * 1000;
    this.save();
    return data.access_token;
  }

  private listenForAuthCode(
    codeChallenge: string,
    expectedState: string,
    scope: string
  ): Promise<{ code: string; redirectUri: string }> {
    return new Promise((resolve, reject) => {
      let settled = false;
      const server = http.createServer((req, res) => {
        if (!req.url) return;
        const parsed = new URL(req.url, 'http://127.0.0.1');
        if (parsed.pathname !== '/oauth2callback') {
          res.writeHead(404);
          res.end('Not Found');
          return;
        }

        const err = parsed.searchParams.get('error');
        const state = parsed.searchParams.get('state');
        const code = parsed.searchParams.get('code');

        if (err || !code || state !== expectedState) {
          res.writeHead(400, { 'Content-Type': 'text/html; charset=utf-8' });
          res.end(
            `<html><body style="background:#DDD7CB;color:#24211E;font-family:monospace;padding:32px;"><h2>JORAAA-NOTES // AUTH FAILED</h2><p>${
              err || 'Invalid OAuth state or missing code.'
            }</p><p>Anda bisa menutup tab ini.</p></body></html>`
          );
          if (!settled) {
            settled = true;
            clearTimeout(timer);
            server.close();
            reject(new Error(err || 'OAuth authorization cancelled or state mismatch'));
          }
          return;
        }

        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        res.end(
          `<html><body style="background:#C5CCA8;color:#1E281C;font-family:monospace;padding:32px;border:4px solid #383530;"><h2>JORAAA-NOTES // GOOGLE DRIVE LINKED</h2><p>Autentikasi OAuth 2.0 + PKCE berhasil. Anda dapat menutup tab browser ini dan kembali ke joraaa-notes.</p></body></html>`
        );

        const addr = server.address();
        const port = typeof addr === 'object' && addr ? addr.port : 0;
        const redirectUri = `http://127.0.0.1:${port}/oauth2callback`;

        if (!settled) {
          settled = true;
          clearTimeout(timer);
          server.close();
          resolve({ code, redirectUri });
        }
      });

      const timer = setTimeout(() => {
        if (!settled) {
          settled = true;
          server.close();
          reject(new Error('OAuth timeout (3 menit). Silakan coba sambungkan lagi.'));
        }
      }, 180000);

      server.listen(0, '127.0.0.1', () => {
        const addr = server.address();
        if (!addr || typeof addr === 'string') {
          settled = true;
          clearTimeout(timer);
          server.close();
          reject(new Error('Failed to bind loopback server on 127.0.0.1'));
          return;
        }

        const redirectUri = `http://127.0.0.1:${addr.port}/oauth2callback`;
        const authUrl = new URL('https://accounts.google.com/o/oauth2/v2/auth');
        authUrl.searchParams.set('client_id', this.state.clientId);
        authUrl.searchParams.set('redirect_uri', redirectUri);
        authUrl.searchParams.set('response_type', 'code');
        authUrl.searchParams.set('scope', scope);
        authUrl.searchParams.set('code_challenge', codeChallenge);
        authUrl.searchParams.set('code_challenge_method', 'S256');
        authUrl.searchParams.set('state', expectedState);
        authUrl.searchParams.set('access_type', 'offline');
        authUrl.searchParams.set('prompt', 'consent');

        shell.openExternal(authUrl.toString()).catch((openErr) => {
          if (!settled) {
            settled = true;
            clearTimeout(timer);
            server.close();
            reject(openErr);
          }
        });
      });

      server.on('error', (srvErr) => {
        if (!settled) {
          settled = true;
          clearTimeout(timer);
          reject(srvErr);
        }
      });
    });
  }
}
