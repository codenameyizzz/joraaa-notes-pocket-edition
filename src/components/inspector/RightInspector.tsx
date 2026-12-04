import React, { useState } from 'react';
import { NoteDocument } from '../../../shared/types';
import { PixelIcon } from '../icons/PixelIcon';

interface RightInspectorProps {
  note: NoteDocument | null;
  onOpenNote: (relPath: string) => void;
  onCreateAndOpenTarget: (targetTitle: string) => void;
  onJumpToLine: (line: number) => void;
}

export const RightInspector: React.FC<RightInspectorProps> = ({
  note,
  onOpenNote,
  onCreateAndOpenTarget,
  onJumpToLine,
}) => {
  const [tab, setTab] = useState<'links' | 'outline'>('links');

  return (
    <aside className="hw-inspector">
      <div className="panel-tabs">
        <button
          type="button"
          className={`panel-tab ${tab === 'links' ? 'is-active' : ''}`}
          onClick={() => setTab('links')}
        >
          <PixelIcon name="link" />
          <span>LINKS</span>
        </button>
        <button
          type="button"
          className={`panel-tab ${tab === 'outline' ? 'is-active' : ''}`}
          onClick={() => setTab('outline')}
        >
          <PixelIcon name="outline" />
          <span>TOC</span>
        </button>
      </div>

      <div className="panel-scroll">
        {!note ? (
          <div className="hw-lcd" style={{ padding: '10px', textAlign: 'center' }}>
            NO ACTIVE NOTE
          </div>
        ) : tab === 'links' ? (
          <>
            <div className="hw-section-label">
              <span>BACKLINKS</span>
              <span>{note.backlinks.length}</span>
            </div>

            {note.backlinks.length === 0 ? (
              <div
                style={{
                  fontFamily: 'var(--font-editor)',
                  fontSize: '11px',
                  color: 'var(--paper-muted)',
                  padding: '4px 2px 12px 2px',
                }}
              >
                No notes link to [[{note.title}]] yet.
              </div>
            ) : (
              note.backlinks.map((bl, idx) => (
                <div
                  key={`${bl.sourcePath}-${bl.line}-${idx}`}
                  className="hw-list-card"
                  onClick={() => onOpenNote(bl.sourcePath)}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                    <PixelIcon name="note" />
                    <span style={{ fontFamily: 'var(--font-editor)', fontSize: '12px', fontWeight: 700 }}>
                      {bl.sourceTitle}
                    </span>
                  </div>
                  <div
                    style={{
                      fontFamily: 'var(--font-editor)',
                      fontSize: '11px',
                      color: 'var(--paper-muted)',
                      lineHeight: 1.4,
                    }}
                  >
                    {bl.snippet}
                  </div>
                  <div style={{ fontFamily: 'var(--font-chrome)', fontSize: '10px', color: 'var(--lcd-2)' }}>
                    LINE {bl.line}
                  </div>
                </div>
              ))
            )}

            <div className="hw-section-label" style={{ marginTop: '10px' }}>
              <span>OUTGOING LINKS</span>
              <span>{note.outgoingLinks.length}</span>
            </div>

            {note.outgoingLinks.length === 0 ? (
              <div style={{ fontFamily: 'var(--font-editor)', fontSize: '11px', color: 'var(--paper-muted)' }}>
                Type [[Note Name]] to connect ideas.
              </div>
            ) : (
              note.outgoingLinks.map((out, idx) => (
                <div
                  key={`${out.target}-${idx}`}
                  className="tree-row"
                  onClick={() => {
                    if (out.resolvedPath) {
                      onOpenNote(out.resolvedPath);
                    } else {
                      onCreateAndOpenTarget(out.target);
                    }
                  }}
                >
                  <PixelIcon
                    name={out.resolvedPath ? 'link' : 'note-plus'}
                    color={out.resolvedPath ? undefined : 'var(--accent)'}
                  />
                  <span className="tree-row-label">{out.alias || out.target}</span>
                  {!out.resolvedPath && (
                    <span style={{ fontFamily: 'var(--font-chrome)', fontSize: '10px', color: 'var(--accent)' }}>
                      NEW
                    </span>
                  )}
                </div>
              ))
            )}
          </>
        ) : (
          <>
            <div className="hw-section-label">
              <span>OUTLINE / TOC</span>
              <span>{note.outline.length}</span>
            </div>

            {note.outline.length === 0 ? (
              <div style={{ fontFamily: 'var(--font-editor)', fontSize: '11px', color: 'var(--paper-muted)' }}>
                Add # Headings to generate document TOC.
              </div>
            ) : (
              note.outline.map((h, i) => (
                <div
                  key={`${h.line}-${i}`}
                  className="tree-row"
                  style={{ paddingLeft: `${(h.level - 1) * 12 + 6}px` }}
                  onClick={() => onJumpToLine(h.line)}
                >
                  <span style={{ fontFamily: 'var(--font-chrome)', fontSize: '10px', color: 'var(--accent)' }}>
                    H{h.level}
                  </span>
                  <span className="tree-row-label">{h.text}</span>
                </div>
              ))
            )}
          </>
        )}
      </div>
    </aside>
  );
};
