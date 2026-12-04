import React, { useEffect, useState } from 'react';
import { AppPreferences, SyncConfig, SyncStatus } from '../../../shared/types';
import { PixelIcon } from '../icons/PixelIcon';

interface SettingsSyncModalProps {
  open: boolean;
  vaultPath: string;
  prefs: AppPreferences;
  syncConfig: SyncConfig;
  syncStatus: SyncStatus;
  conflictFiles: string[];
  onClose: () => void;
  onSavePrefs: (patch: Partial<AppPreferences>) => Promise<void>;
  onSaveSyncConfig: (payload: {
    clientId: string;
    clientSecret?: string;
    folderLinkOrId?: string;
    remoteFolderName?: string;
    autoSyncMinutes?: 0 | 2 | 5 | 15;
    syncOnSave?: boolean;
  }) => Promise<void>;
  onConnectDrive: () => Promise<void>;
  onDisconnectDrive: () => Promise<void>;
  onSyncNow: () => Promise<void>;
  onChooseVault: () => Promise<void>;
  onOpenVaultExplorer: () => void;
  onOpenNote: (relPath: string) => void;
}

function previewFolderId(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  const m1 = /\/folders\/([a-zA-Z0-9_-]{10,})/.exec(trimmed);
  if (m1) return m1[1];
  const m2 = /[?&]id=([a-zA-Z0-9_-]{10,})/.exec(trimmed);
  if (m2) return m2[1];
  if (/^[a-zA-Z0-9_-]{10,}$/.test(trimmed)) return trimmed;
  return '';
}

export const SettingsSyncModal: React.FC<SettingsSyncModalProps> = ({
  open,
  vaultPath,
  prefs,
  syncConfig,
  syncStatus,
  conflictFiles,
  onClose,
  onSavePrefs,
  onSaveSyncConfig,
  onConnectDrive,
  onDisconnectDrive,
  onSyncNow,
  onChooseVault,
  onOpenVaultExplorer,
  onOpenNote,
}) => {
  const [clientId, setClientId] = useState(syncConfig.clientId);
  const [clientSecret, setClientSecret] = useState('');
  const [folderLinkOrId, setFolderLinkOrId] = useState(syncConfig.folderLinkOrId || '');
  const [remoteFolderName, setRemoteFolderName] = useState(syncConfig.remoteFolderName || 'joraaa-notes Vault');
  const [autoSyncMinutes, setAutoSyncMinutes] = useState<0 | 2 | 5 | 15>(syncConfig.autoSyncMinutes);
  const [syncOnSave, setSyncOnSave] = useState<boolean>(syncConfig.syncOnSave ?? true);
  const [savedNotice, setSavedNotice] = useState(false);

  useEffect(() => {
    if (open) {
      setClientId(syncConfig.clientId);
      setClientSecret('');
      setFolderLinkOrId(syncConfig.folderLinkOrId || '');
      setRemoteFolderName(syncConfig.remoteFolderName || 'joraaa-notes Vault');
      setAutoSyncMinutes(syncConfig.autoSyncMinutes);
      setSyncOnSave(syncConfig.syncOnSave ?? true);
      setSavedNotice(false);
    }
  }, [open, syncConfig]);

  if (!open) return null;

  const detectedFolderId = previewFolderId(folderLinkOrId);

  const handleSaveCreds = async () => {
    await onSaveSyncConfig({
      clientId,
      clientSecret: clientSecret.trim() ? clientSecret.trim() : undefined,
      folderLinkOrId,
      remoteFolderName,
      autoSyncMinutes,
      syncOnSave,
    });
    setSavedNotice(true);
    setTimeout(() => setSavedNotice(false), 2000);
  };

  return (
    <div className="hw-modal-backdrop" onClick={onClose}>
      <div className="hw-modal" onClick={(e) => e.stopPropagation()}>
        <div className="hw-modal-header">
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: '8px' }}>
            <PixelIcon name="settings" />
            <span>JORAAA-NOTES SETTINGS &amp; GOOGLE DRIVE SYNC</span>
          </span>
          <button type="button" className="hw-btn hw-btn--icon hw-btn--sm" onClick={onClose}>
            <PixelIcon name="close" />
          </button>
        </div>

        <div className="hw-modal-body">
          {/* Conflict Alert Box */}
          {conflictFiles.length > 0 && (
            <div
              style={{
                border: '2px solid var(--shell-ink)',
                background: 'var(--paper-bg)',
                padding: '8px',
                boxShadow: 'inset 4px 0 0 var(--accent)',
              }}
            >
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '6px',
                  fontFamily: 'var(--font-chrome)',
                  fontSize: '10px',
                  color: 'var(--accent)',
                  marginBottom: '6px',
                }}
              >
                <PixelIcon name="alert" color="var(--accent)" />
                <span>SAFE CONFLICT COPIES DETECTED ({conflictFiles.length})</span>
              </div>
              <div style={{ fontSize: '11px', marginBottom: '6px', color: 'var(--paper-muted)' }}>
                joraaa-notes tidak pernah menimpa catatan secara diam-diam. Klik file konflik untuk meninjau:
              </div>
              {conflictFiles.map((f) => (
                <div
                  key={f}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    padding: '4px 6px',
                    background: 'var(--paper-subtle)',
                    border: '2px solid var(--paper-rule)',
                    marginBottom: '4px',
                  }}
                >
                  <span style={{ fontSize: '11px' }}>{f}</span>
                  <button
                    type="button"
                    className="hw-btn hw-btn--sm"
                    onClick={() => {
                      onOpenNote(f);
                      onClose();
                    }}
                  >
                    OPEN
                  </button>
                </div>
              ))}
            </div>
          )}

          {/* Google Drive Sync Panel */}
          <section style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
            <div className="hw-section-label">
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', color: 'var(--shell-ink)' }}>
                <PixelIcon name="cloud" />
                <span>GOOGLE DRIVE SYNC (FOLDER LINK + INSTANT AUTO-SAVE)</span>
              </span>
              <span>{syncStatus.isConnected ? 'LINKED' : 'UNLINKED'}</span>
            </div>

            <div
              className="hw-lcd hw-lcd--textured"
              style={{ padding: '8px 10px', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}
            >
              <div>
                <div>STATUS: {syncStatus.state} — {syncStatus.message.toUpperCase()}</div>
                {detectedFolderId && (
                  <div style={{ marginTop: '4px', color: 'var(--lcd-2)' }}>
                    TARGET FOLDER ID: {detectedFolderId.slice(0, 26)}
                    {detectedFolderId.length > 26 ? '...' : ''}
                  </div>
                )}
                {syncStatus.connectedEmail && (
                  <div style={{ marginTop: '4px', color: 'var(--lcd-2)' }}>
                    ACCOUNT: {syncStatus.connectedEmail.toUpperCase()}
                  </div>
                )}
              </div>
              <span
                className={`hw-led ${
                  syncStatus.state === 'SYNCING'
                    ? 'hw-led--blink'
                    : syncStatus.state === 'CONFLICT' || syncStatus.state === 'ERROR'
                      ? 'hw-led--on'
                      : syncStatus.isConnected
                        ? 'hw-led--lcd-ok'
                        : ''
                }`}
              />
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr', gap: '8px' }}>
              <label style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                <span style={{ fontFamily: 'var(--font-chrome)', fontSize: '10px', color: 'var(--accent)' }}>
                  GOOGLE DRIVE FOLDER LINK (PASTE URL FOLDER DARI BROWSER)
                </span>
                <input
                  className="hw-input"
                  value={folderLinkOrId}
                  onChange={(e) => setFolderLinkOrId(e.target.value)}
                  placeholder="https://drive.google.com/drive/folders/1AbCDef..."
                />
              </label>

              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px' }}>
                <span style={{ fontFamily: 'var(--font-chrome)', fontSize: '10px' }}>
                  INSTANT SYNC ON SAVE (SAAT ONLINE)
                </span>
                <div className="hw-segmented">
                  <button
                    type="button"
                    className={syncOnSave ? 'is-active' : ''}
                    onClick={() => setSyncOnSave(true)}
                  >
                    ON
                  </button>
                  <button
                    type="button"
                    className={!syncOnSave ? 'is-active' : ''}
                    onClick={() => setSyncOnSave(false)}
                  >
                    OFF
                  </button>
                </div>
              </div>

              <label style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                <span style={{ fontFamily: 'var(--font-chrome)', fontSize: '10px' }}>
                  GOOGLE OAUTH CLIENT ID (DESKTOP APP)
                </span>
                <input
                  className="hw-input"
                  value={clientId}
                  onChange={(e) => setClientId(e.target.value)}
                  placeholder="1234567890-xxxx.apps.googleusercontent.com"
                />
              </label>

              <label style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                <span style={{ fontFamily: 'var(--font-chrome)', fontSize: '10px' }}>
                  CLIENT SECRET {syncConfig.hasClientSecret ? '(STORED IN WINDOWS DPAPI)' : '(OPTIONAL / DESKTOP CLIENT)'}
                </span>
                <input
                  className="hw-input"
                  type="password"
                  value={clientSecret}
                  onChange={(e) => setClientSecret(e.target.value)}
                  placeholder={syncConfig.hasClientSecret ? '••••••••••••••••' : 'GOCSPX-... (jika diminta Google)'}
                />
              </label>

              <div style={{ display: 'flex', gap: '8px', alignItems: 'flex-end', flexWrap: 'wrap' }}>
                {!detectedFolderId && (
                  <label style={{ flex: 1, minWidth: '160px', display: 'flex', flexDirection: 'column', gap: '4px' }}>
                    <span style={{ fontFamily: 'var(--font-chrome)', fontSize: '10px' }}>DEFAULT DRIVE FOLDER NAME</span>
                    <input
                      className="hw-input"
                      value={remoteFolderName}
                      onChange={(e) => setRemoteFolderName(e.target.value)}
                    />
                  </label>
                )}

                <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                  <span style={{ fontFamily: 'var(--font-chrome)', fontSize: '10px' }}>PERIODIC SYNC</span>
                  <div className="hw-segmented">
                    {([0, 2, 5, 15] as const).map((m) => (
                      <button
                        key={m}
                        type="button"
                        className={autoSyncMinutes === m ? 'is-active' : ''}
                        onClick={() => setAutoSyncMinutes(m)}
                      >
                        {m === 0 ? 'OFF' : `${m}M`}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            </div>

            <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap', marginTop: '4px' }}>
              <button type="button" className="hw-btn" onClick={() => void handleSaveCreds()}>
                <PixelIcon name="check" />
                <span>{savedNotice ? 'SAVED!' : 'SAVE CONFIG'}</span>
              </button>

              {!syncStatus.isConnected ? (
                <button
                  type="button"
                  className="hw-btn hw-btn--accent"
                  onClick={async () => {
                    await handleSaveCreds();
                    await onConnectDrive();
                  }}
                >
                  <PixelIcon name="cloud" />
                  <span>CONNECT GOOGLE DRIVE</span>
                </button>
              ) : (
                <>
                  <button
                    type="button"
                    className="hw-btn hw-btn--accent"
                    disabled={syncStatus.state === 'SYNCING'}
                    onClick={() => void onSyncNow()}
                  >
                    <PixelIcon name="sync" />
                    <span>SYNC NOW</span>
                  </button>
                  <button type="button" className="hw-btn" onClick={() => void onDisconnectDrive()}>
                    <span>DISCONNECT</span>
                  </button>
                </>
              )}
            </div>

            <div style={{ fontSize: '11px', color: 'var(--paper-muted)' }}>
              Tempel URL folder Google Drive di atas lalu login OAuth sekali (panduan di <code>GOOGLE_DRIVE_SETUP.md</code>).
              Alternatif nol-OAuth: pilih folder <strong>Google Drive for Desktop</strong> (<code>G:\My Drive\...</code>) lewat tombol <strong>SWITCH</strong> Vault di bawah!
            </div>
          </section>

          {/* Display & Vault Settings */}
          <section style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
            <div className="hw-section-label">
              <span style={{ color: 'var(--shell-ink)' }}>HARDWARE DISPLAY &amp; LOCAL VAULT</span>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px' }}>
              <span style={{ fontFamily: 'var(--font-chrome)', fontSize: '10px' }}>EDITOR TYPOGRAPHY (OFFLINE)</span>
              <div className="hw-segmented">
                <button
                  type="button"
                  className={prefs.editorFont === 'mono' ? 'is-active' : ''}
                  onClick={() => void onSavePrefs({ editorFont: 'mono' })}
                >
                  IBM PLEX MONO
                </button>
                <button
                  type="button"
                  className={prefs.editorFont === 'bitmap' ? 'is-active' : ''}
                  onClick={() => void onSavePrefs({ editorFont: 'bitmap' })}
                >
                  DOTGOTHIC16
                </button>
              </div>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px' }}>
              <span style={{ fontFamily: 'var(--font-chrome)', fontSize: '10px' }}>DEFAULT IMAGE DITHERING</span>
              <div className="hw-segmented">
                {(['raw', 'bayer', 'atkinson'] as const).map((m) => (
                  <button
                    key={m}
                    type="button"
                    className={prefs.defaultDitherMode === m ? 'is-active' : ''}
                    onClick={() => void onSavePrefs({ defaultDitherMode: m })}
                  >
                    {m.toUpperCase()}
                  </button>
                ))}
              </div>
            </div>

            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: '8px',
                padding: '6px 8px',
                background: 'var(--paper-bg)',
                border: '2px solid var(--shell-ink)',
              }}
            >
              <div style={{ minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', fontSize: '11px' }}>
                {vaultPath}
              </div>
              <div style={{ display: 'flex', gap: '4px', flexShrink: 0 }}>
                <button type="button" className="hw-btn hw-btn--sm" onClick={() => void onChooseVault()}>
                  SWITCH
                </button>
                <button type="button" className="hw-btn hw-btn--sm" onClick={onOpenVaultExplorer}>
                  EXPLORER
                </button>
              </div>
            </div>
          </section>
        </div>
      </div>
    </div>
  );
};
