import React from 'react';
import { SyncStatus } from '../../../shared/types';
import { PixelIcon } from '../icons/PixelIcon';

interface DeckBarProps {
  activePath: string | null;
  leftOpen: boolean;
  rightOpen: boolean;
  focusMode: boolean;
  viewMode: 'editor' | 'graph';
  editorMode: 'live' | 'source';
  grammarActive: boolean;
  grammarIssueCount: number;
  syncStatus: SyncStatus;
  onToggleLeft: () => void;
  onToggleRight: () => void;
  onToggleFocus: () => void;
  onToggleGraph: () => void;
  onToggleEditorMode: () => void;
  onToggleGrammar: () => void;
  onOpenPalette: () => void;
  onOpenExport: () => void;
  onSyncNow: () => void;
  onOpenSettings: () => void;
}

export const DeckBar: React.FC<DeckBarProps> = ({
  activePath,
  leftOpen,
  rightOpen,
  focusMode,
  viewMode,
  editorMode,
  grammarActive,
  grammarIssueCount,
  syncStatus,
  onToggleLeft,
  onToggleRight,
  onToggleFocus,
  onToggleGraph,
  onToggleEditorMode,
  onToggleGrammar,
  onOpenPalette,
  onOpenExport,
  onSyncNow,
  onOpenSettings,
}) => {
  const parts = activePath ? activePath.split('/') : [];
  const fileName = parts.length > 0 ? parts[parts.length - 1] : 'NO NOTE SELECTED';
  const folderPart = parts.length > 1 ? parts.slice(0, -1).join(' / ') + ' / ' : '';

  return (
    <div className="deck-bar">
      <div className="deck-bar-left">
        <button
          type="button"
          className={`hw-btn hw-btn--icon ${leftOpen && !focusMode ? 'is-active' : ''}`}
          onClick={onToggleLeft}
          title="Toggle Vault Sidebar"
        >
          <PixelIcon name="sidebar-left" />
        </button>

        <div className="deck-breadcrumb" title={activePath ?? 'Select or create a note'}>
          <PixelIcon name={viewMode === 'graph' ? 'graph' : 'note'} />
          <span>
            {viewMode === 'graph' ? (
              'KNOWLEDGE GRAPH // 4-TONE LCD'
            ) : (
              <>
                {folderPart && <span className="deck-breadcrumb-folder">{folderPart}</span>}
                <span>{fileName}</span>
              </>
            )}
          </span>
        </div>
      </div>

      <div className="deck-bar-right">
        <button
          type="button"
          className="hw-btn"
          onClick={onOpenPalette}
          title="LCD Command Palette (Ctrl+K)"
        >
          <PixelIcon name="command" />
          <span>CTRL+K</span>
        </button>

        <button
          type="button"
          className={`hw-btn ${viewMode === 'graph' ? 'is-active' : ''}`}
          onClick={onToggleGraph}
          title="Pixel Knowledge Graph (Ctrl+G)"
        >
          <PixelIcon name="graph" />
          <span>GRAPH</span>
        </button>

        {viewMode === 'editor' && (
          <>
            <button
              type="button"
              className={`hw-btn ${editorMode === 'source' ? 'is-active' : ''}`}
              onClick={onToggleEditorMode}
              title="Switch between Live Preview and Raw Markdown Source"
            >
              <PixelIcon name="eye" />
              <span>{editorMode === 'live' ? 'LIVE' : 'SRC'}</span>
            </button>

            <button
              type="button"
              className={`hw-btn ${grammarActive ? 'is-active' : ''}`}
              onClick={onToggleGrammar}
              title="Offline English Grammar & IELTS Writing Coach (Ctrl+Shift+G)"
            >
              <span className={`hw-led ${grammarActive ? (grammarIssueCount > 0 ? 'hw-led--on' : 'hw-led--lcd-ok') : ''}`} />
              <span>IELTS</span>
            </button>

            <button
              type="button"
              className="hw-btn"
              onClick={onOpenExport}
              disabled={!activePath}
              title="Export Note to PDF, Word (.docx), Markdown, or Google Docs"
            >
              <PixelIcon name="export" />
              <span>EXPORT</span>
            </button>
          </>
        )}

        <button
          type="button"
          className={`hw-btn ${syncStatus.state === 'SYNCING' ? 'is-active' : ''}`}
          onClick={onSyncNow}
          title={syncStatus.isConnected ? 'Sync with Google Drive (Ctrl+Shift+S)' : 'Configure Google Drive Sync'}
        >
          <span
            className={`hw-led ${syncStatus.state === 'SYNCING'
                ? 'hw-led--blink'
                : syncStatus.state === 'CONFLICT' || syncStatus.state === 'ERROR'
                  ? 'hw-led--on'
                  : syncStatus.isConnected
                    ? 'hw-led--lcd-ok'
                    : ''
              }`}
          />
          <PixelIcon name="sync" />
          <span>SYNC</span>
        </button>

        <button
          type="button"
          className="hw-btn hw-btn--icon"
          onClick={onOpenSettings}
          title="Hardware Preferences & Google Drive Settings"
        >
          <PixelIcon name="settings" />
        </button>

        <button
          type="button"
          className={`hw-btn ${focusMode ? 'hw-btn--accent' : ''}`}
          onClick={onToggleFocus}
          title="Focus / Compact Writing Mode (Ctrl+Shift+F)"
        >
          <PixelIcon name="focus" />
          <span>{focusMode ? 'EXIT' : 'FOCUS'}</span>
        </button>

        <button
          type="button"
          className={`hw-btn hw-btn--icon ${rightOpen && !focusMode ? 'is-active' : ''}`}
          onClick={onToggleRight}
          title="Toggle Backlinks & Outline Inspector"
        >
          <PixelIcon name="sidebar-right" />
        </button>
      </div>
    </div>
  );
};
