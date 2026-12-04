const DRIVE_API = 'https://www.googleapis.com/drive/v3';
const DRIVE_UPLOAD = 'https://www.googleapis.com/upload/drive/v3';
const FOLDER_MIME = 'application/vnd.google-apps.folder';

export interface DriveRemoteFile {
  id: string;
  name: string;
  relativePath: string;
  mimeType: string;
  md5Checksum?: string;
  modifiedTime: string;
  parentId: string;
}

function escapeQueryValue(val: string): string {
  return val.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
}

export class GoogleDriveClient {
  private async requestJson<T>(url: string, token: string, init?: RequestInit): Promise<T> {
    const res = await fetch(url, {
      ...init,
      headers: {
        Authorization: `Bearer ${token}`,
        ...(init?.headers || {}),
      },
    });
    if (!res.ok) {
      const txt = await res.text();
      throw new Error(`Drive API ${res.status}: ${txt.slice(0, 220)}`);
    }
    return (await res.json()) as T;
  }

  public async getUserEmail(token: string): Promise<string | undefined> {
    try {
      const data = await this.requestJson<{ user?: { emailAddress?: string } }>(
        `${DRIVE_API}/about?fields=user(emailAddress)`,
        token
      );
      return data.user?.emailAddress;
    } catch {
      return undefined;
    }
  }

  public async findOrCreateFolder(token: string, name: string, parentId?: string): Promise<string> {
    const parentClause = parentId ? ` and '${parentId}' in parents` : ` and 'root' in parents`;
    const q = `mimeType='${FOLDER_MIME}' and name='${escapeQueryValue(name)}' and trashed=false${parentClause}`;
    const url = `${DRIVE_API}/files?q=${encodeURIComponent(q)}&fields=files(id,name)&pageSize=5`;

    const list = await this.requestJson<{ files: Array<{ id: string; name: string }> }>(url, token);
    if (list.files && list.files.length > 0) {
      return list.files[0].id;
    }

    const body: Record<string, unknown> = {
      name,
      mimeType: FOLDER_MIME,
    };
    if (parentId) body.parents = [parentId];

    const created = await this.requestJson<{ id: string }>(`${DRIVE_API}/files?fields=id`, token, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    return created.id;
  }

  public async listTreeFiles(
    token: string,
    rootFolderId: string
  ): Promise<{ files: Map<string, DriveRemoteFile>; folders: Map<string, string> }> {
    const files = new Map<string, DriveRemoteFile>();
    const folders = new Map<string, string>();
    folders.set('', rootFolderId);

    const walk = async (folderId: string, prefix: string) => {
      let pageToken: string | undefined;
      do {
        const q = `'${folderId}' in parents and trashed=false`;
        const params = new URLSearchParams({
          q,
          fields: 'nextPageToken,files(id,name,mimeType,md5Checksum,modifiedTime)',
          pageSize: '200',
        });
        if (pageToken) params.set('pageToken', pageToken);

        const data = await this.requestJson<{
          nextPageToken?: string;
          files: Array<{
            id: string;
            name: string;
            mimeType: string;
            md5Checksum?: string;
            modifiedTime: string;
          }>;
        }>(`${DRIVE_API}/files?${params.toString()}`, token);

        for (const item of data.files || []) {
          const rel = prefix ? `${prefix}/${item.name}` : item.name;
          if (item.mimeType === FOLDER_MIME) {
            folders.set(rel, item.id);
            await walk(item.id, rel);
          } else {
            files.set(rel, {
              id: item.id,
              name: item.name,
              relativePath: rel,
              mimeType: item.mimeType,
              md5Checksum: item.md5Checksum,
              modifiedTime: item.modifiedTime,
              parentId: folderId,
            });
          }
        }
        pageToken = data.nextPageToken;
      } while (pageToken);
    };

    await walk(rootFolderId, '');
    return { files, folders };
  }

  public async ensureNestedFolders(
    token: string,
    folderCache: Map<string, string>,
    folderRelPath: string
  ): Promise<string> {
    if (!folderRelPath) {
      const rootId = folderCache.get('');
      if (!rootId) throw new Error('Root folder ID missing');
      return rootId;
    }
    const existing = folderCache.get(folderRelPath);
    if (existing) return existing;

    const parts = folderRelPath.split('/').filter(Boolean);
    let currentPath = '';
    let parentId = folderCache.get('')!;
    for (const part of parts) {
      currentPath = currentPath ? `${currentPath}/${part}` : part;
      const cached = folderCache.get(currentPath);
      if (cached) {
        parentId = cached;
      } else {
        parentId = await this.findOrCreateFolder(token, part, parentId);
        folderCache.set(currentPath, parentId);
      }
    }
    return parentId;
  }

  public async uploadNewFile(
    token: string,
    parentId: string,
    name: string,
    mimeType: string,
    content: Buffer,
    targetMimeType?: string
  ): Promise<{ id: string; md5Checksum?: string; modifiedTime: string; webViewLink?: string }> {
    const boundary = `joraaa_boundary_${Date.now()}`;
    const metaObj: Record<string, unknown> = {
      name,
      parents: [parentId],
    };
    if (targetMimeType) {
      metaObj.mimeType = targetMimeType;
    }
    const metadata = JSON.stringify(metaObj);

    const headerPart = Buffer.from(
      `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${metadata}\r\n--${boundary}\r\nContent-Type: ${mimeType}\r\n\r\n`,
      'utf8'
    );
    const footerPart = Buffer.from(`\r\n--${boundary}--`, 'utf8');
    const body = Buffer.concat([headerPart, content, footerPart]);

    return this.requestJson<{ id: string; md5Checksum?: string; modifiedTime: string; webViewLink?: string }>(
      `${DRIVE_UPLOAD}/files?uploadType=multipart&fields=id,md5Checksum,modifiedTime,webViewLink`,
      token,
      {
        method: 'POST',
        headers: {
          'Content-Type': `multipart/related; boundary=${boundary}`,
        },
        body,
      }
    );
  }

  public async verifyFolderExists(token: string, folderId: string): Promise<{ id: string; name: string }> {
    return this.requestJson<{ id: string; name: string }>(
      `${DRIVE_API}/files/${encodeURIComponent(folderId)}?fields=id,name,mimeType,trashed`,
      token
    );
  }

  public async updateFile(
    token: string,
    fileId: string,
    mimeType: string,
    content: Buffer
  ): Promise<{ id: string; md5Checksum?: string; modifiedTime: string }> {
    return this.requestJson<{ id: string; md5Checksum?: string; modifiedTime: string }>(
      `${DRIVE_UPLOAD}/files/${encodeURIComponent(fileId)}?uploadType=media&fields=id,md5Checksum,modifiedTime`,
      token,
      {
        method: 'PATCH',
        headers: {
          'Content-Type': mimeType,
        },
        body: content,
      }
    );
  }

  public async downloadFile(token: string, fileId: string): Promise<Buffer> {
    const res = await fetch(`${DRIVE_API}/files/${encodeURIComponent(fileId)}?alt=media`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!res.ok) {
      throw new Error(`Drive download failed (${res.status})`);
    }
    const arr = await res.arrayBuffer();
    return Buffer.from(arr);
  }

  public async trashFile(token: string, fileId: string): Promise<void> {
    await this.requestJson(`${DRIVE_API}/files/${encodeURIComponent(fileId)}`, token, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ trashed: true }),
    });
  }
}
