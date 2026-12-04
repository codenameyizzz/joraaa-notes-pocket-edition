import React from 'react';
import { SyncStatus, WindowState } from '../../../shared/types';
import { PixelIcon, PixelScrew } from '../icons/PixelIcon';

interface TopBezelProps {
  vaultName: string;
  windowState: WindowState;
  syncStatus: SyncStatus;
  onTogglePin: () => void;
  onMinimize: () => void;
  onToggleMaximize: () => void;
  onClose: () => void;
  onOpenSyncModal: () => void;
}

export const TopBezel: React.FC<TopBezelProps> = ({
  vaultName,
  windowState,
  syncStatus,
  onTogglePin,
  onMinimize,
  onToggleMaximize,
  onClose,
  onOpenSyncModal,
}) => {
  const ledClass =
    syncStatus.state === 'SYNCING'
      ? 'hw-led hw-led--blink'
      : syncStatus.state === 'CONFLICT' || syncStatus.state === 'ERROR'
        ? 'hw-led hw-led--on'
        : syncStatus.state === 'SYNCED' && syncStatus.isConnected
          ? 'hw-led hw-led--lcd-ok'
          : 'hw-led';

  const statusLabel =
    syncStatus.state === 'AUTH_NEEDED'
      ? 'AUTH NEEDED'
      : syncStatus.state === 'SYNCING'
        ? 'SYNCING...'
        : syncStatus.state === 'OFFLINE'
          ? 'OFFLINE'
          : syncStatus.state === 'CONFLICT'
            ? `CONFLICT (${syncStatus.conflictFiles.length})`
            : syncStatus.state === 'ERROR'
              ? 'SYNC ERR'
              : 'SYNCED';

  return (
    <header className="top-bezel">
      <span className="bezel-screw" title="NT-01 Chassis Fastener">
        <PixelScrew />
      </span>

      <div className="bezel-brand">
        <span className="bezel-model-tag">JR-01</span>
        <span>JORAAA-NOTES</span>
      </div>

      <div className="bezel-grip" aria-hidden="true" />

      <div
        className="hw-lcd hw-lcd--textured bezel-lcd-strip"
        onClick={onOpenSyncModal}
        title={`Google Drive Sync: ${syncStatus.message} (Click to configure)`}
      >
        <span className={ledClass} />
        <span>{statusLabel}</span>
        <span className="lcd-sep">//</span>
        <span>{vaultName.toUpperCase().slice(0, 18)}</span>
      </div>

      <div className="bezel-grip" aria-hidden="true" />

      <div className="bezel-controls">
        <button
          type="button"
          className={`hw-btn ${windowState.isPinned ? 'is-active' : ''}`}
          onClick={onTogglePin}
          title="Always on Top (PIN)"
        >
          <span className={`hw-led ${windowState.isPinned ? 'hw-led--on' : ''}`} />
          <span>PIN</span>
        </button>

        <button
          type="button"
          className="hw-btn hw-btn--icon"
          onClick={onMinimize}
          title="Minimize"
          aria-label="Minimize"
        >
          <PixelIcon name="minimize" />
        </button>

        <button
          type="button"
          className="hw-btn hw-btn--icon"
          onClick={onToggleMaximize}
          title={windowState.isMaximized ? 'Restore' : 'Maximize'}
          aria-label="Maximize"
        >
          <PixelIcon name={windowState.isMaximized ? 'restore' : 'maximize'} />
        </button>

        <button
          type="button"
          className="hw-btn hw-btn--icon hw-btn--close"
          onClick={onClose}
          title="Close"
          aria-label="Close"
        >
          <PixelIcon name="close" />
        </button>
      </div>

      <span className="bezel-screw" title="NT-01 Chassis Fastener">
        <PixelScrew />
      </span>
    </header>
  );
};
