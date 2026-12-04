import React, { useEffect, useMemo, useRef, useState } from 'react';
import { NoteMeta } from '../../../shared/types';

export interface PaletteCommand {
  id: string;
  label: string;
  shortcut?: string;
  run: () => void;
}

interface CommandPaletteLcdProps {
  open: boolean;
  notes: NoteMeta[];
  commands: PaletteCommand[];
  onClose: () => void;
  onOpenNote: (relPath: string) => void;
  onCreateNote: (title: string) => void;
}

type PaletteEntry =
  | { kind: 'note'; id: string; label: string; meta: string; path: string }
  | { kind: 'cmd'; id: string; label: string; meta: string; run: () => void }
  | { kind: 'create'; id: string; label: string; meta: string; title: string };

export const CommandPaletteLcd: React.FC<CommandPaletteLcdProps> = ({
  open,
  notes,
  commands,
  onClose,
  onOpenNote,
  onCreateNote,
}) => {
  const [query, setQuery] = useState('');
  const [selectedIdx, setSelectedIdx] = useState(0);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (open) {
      setQuery('');
      setSelectedIdx(0);
      setTimeout(() => inputRef.current?.focus(), 10);
    }
  }, [open]);

  const items: PaletteEntry[] = useMemo(() => {
    const trimmed = query.trim();
    const isCmdOnly = trimmed.startsWith('>');
    const clean = (isCmdOnly ? trimmed.slice(1) : trimmed).trim().toLowerCase();

    const list: PaletteEntry[] = [];

    if (!isCmdOnly) {
      for (const n of notes) {
        if (!clean || n.title.toLowerCase().includes(clean) || n.path.toLowerCase().includes(clean)) {
          list.push({
            kind: 'note',
            id: `note:${n.path}`,
            label: n.title,
            meta: n.folder ? `${n.folder}/` : 'ROOT',
            path: n.path,
          });
        }
      }
    }

    for (const c of commands) {
      if (!clean || c.label.toLowerCase().includes(clean)) {
        list.push({
          kind: 'cmd',
          id: `cmd:${c.id}`,
          label: `> ${c.label}`,
          meta: c.shortcut || 'ACTION',
          run: c.run,
        });
      }
    }

    if (trimmed && !isCmdOnly && !notes.some((n) => n.title.toLowerCase() === clean)) {
      list.push({
        kind: 'create',
        id: 'create-new',
        label: `+ CREATE NOTE "${trimmed}"`,
        meta: 'ENTER',
        title: trimmed,
      });
    }

    return list.slice(0, 24);
  }, [query, notes, commands]);

  useEffect(() => {
    setSelectedIdx(0);
  }, [query]);

  if (!open) return null;

  const executeEntry = (entry: PaletteEntry | undefined) => {
    if (!entry) return;
    onClose();
    if (entry.kind === 'note') onOpenNote(entry.path);
    else if (entry.kind === 'cmd') entry.run();
    else if (entry.kind === 'create') onCreateNote(entry.title);
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      onClose();
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      setSelectedIdx((i) => (items.length ? (i + 1) % items.length : 0));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setSelectedIdx((i) => (items.length ? (i - 1 + items.length) % items.length : 0));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      executeEntry(items[selectedIdx]);
    }
  };

  return (
    <div className="hw-modal-backdrop" onClick={onClose}>
      <div className="lcd-palette" onClick={(e) => e.stopPropagation()} onKeyDown={handleKeyDown}>
        <div className="lcd-palette-screen hw-lcd--textured">
          <div className="lcd-palette-input-wrap">
            <span style={{ fontFamily: 'var(--font-chrome)', fontSize: '12px' }}>&gt;</span>
            <input
              ref={inputRef}
              className="lcd-palette-input"
              placeholder='QUICK SWITCH NOTE OR TYPE ">" COMMAND...'
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </div>

          <div className="lcd-palette-list">
            {items.length === 0 ? (
              <div style={{ padding: '14px', textAlign: 'center', fontFamily: 'var(--font-chrome)' }}>
                NO MATCHING NOTES OR COMMANDS
              </div>
            ) : (
              items.map((item, idx) => (
                <div
                  key={item.id}
                  className={`lcd-palette-item ${idx === selectedIdx ? 'is-selected' : ''}`}
                  onMouseEnter={() => setSelectedIdx(idx)}
                  onClick={() => executeEntry(item)}
                >
                  <span>
                    {idx === selectedIdx ? '▶ ' : '  '}
                    {item.label}
                  </span>
                  <span className="lcd-palette-item-meta">{item.meta}</span>
                </div>
              ))
            )}
          </div>

          <div className="lcd-palette-footer">
            <span>[UP/DN] SELECT</span>
            <span>[ENTER] EXECUTE</span>
            <span>[ESC] CLOSE</span>
          </div>
        </div>
      </div>
    </div>
  );
};
