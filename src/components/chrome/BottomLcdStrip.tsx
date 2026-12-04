import React from 'react';
import { SyncStatus } from '../../../shared/types';

interface BottomLcdStripProps {
  cursorLine: number;
  cursorCol: number;
  wordCount: number;
  totalNotes: number;
  saveState: 'SAVED' | 'SAVING' | 'MODIFIED';
  syncStatus: SyncStatus;
  conflictCount: number;
  onOpenConflicts: () => void;
}

export const BottomLcdStrip: React.FC<BottomLcdStripProps> = ({
  cursorLine,
  cursorCol,
  wordCount,
  totalNotes,
  saveState,
  syncStatus,
  conflictCount,
  onOpenConflicts,
}) => {
  return (
    <footer className="bottom-strip">
      <div className="hw-lcd hw-lcd--textured bottom-lcd">
        <div className="bottom-lcd-group">
          <span>
            LN {cursorLine} COL {cursorCol}
          </span>
          <span className="lcd-sep">|</span>
          <span>{wordCount} WORDS</span>
          <span className="lcd-sep">|</span>
          <span>{totalNotes} NOTES</span>
          <span className="lcd-sep">|</span>
          <span>{saveState}</span>
        </div>

        <div className="bottom-lcd-group">
          {conflictCount > 0 && (
            <>
              <button
                type="button"
                onClick={onOpenConflicts}
                style={{
                  background: 'var(--accent)',
                  color: 'var(--paper-bg)',
                  border: 'none',
                  padding: '0 6px',
                  height: '16px',
                  fontFamily: 'var(--font-chrome)',
                  fontSize: '10px',
                  cursor: 'pointer',
                }}
              >
                ! {conflictCount} CONFLICT
              </button>
              <span className="lcd-sep">|</span>
            </>
          )}
          <span>GDRIVE: {syncStatus.message.toUpperCase()}</span>
        </div>
      </div>
    </footer>
  );
};
