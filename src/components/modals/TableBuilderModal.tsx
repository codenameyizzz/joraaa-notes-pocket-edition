import React, { useState } from 'react';
import { PixelIcon } from '../icons/PixelIcon';

type Align = 'left' | 'center' | 'right';

interface TableBuilderModalProps {
  open: boolean;
  onClose: () => void;
  onInsert: (markdownTable: string) => void;
}

export const TableBuilderModal: React.FC<TableBuilderModalProps> = ({ open, onClose, onInsert }) => {
  const [headers, setHeaders] = useState<string[]>(['Item', 'Detail', 'Status']);
  const [aligns, setAligns] = useState<Align[]>(['left', 'left', 'center']);
  const [rows, setRows] = useState<string[][]>([
    ['Task 01', 'Deskripsi singkat', 'Done'],
    ['Task 02', 'Catatan lanjutan', 'In Progress'],
  ]);

  if (!open) return null;

  const addCol = () => {
    if (headers.length >= 7) return;
    setHeaders((prev) => [...prev, `Col ${prev.length + 1}`]);
    setAligns((prev) => [...prev, 'left']);
    setRows((prev) => prev.map((r) => [...r, '']));
  };

  const removeCol = () => {
    if (headers.length <= 2) return;
    setHeaders((prev) => prev.slice(0, -1));
    setAligns((prev) => prev.slice(0, -1));
    setRows((prev) => prev.map((r) => r.slice(0, -1)));
  };

  const addRow = () => {
    if (rows.length >= 12) return;
    setRows((prev) => [...prev, headers.map(() => '')]);
  };

  const removeRow = () => {
    if (rows.length <= 1) return;
    setRows((prev) => prev.slice(0, -1));
  };

  const cycleAlign = (colIdx: number) => {
    setAligns((prev) =>
      prev.map((a, idx) =>
        idx === colIdx ? (a === 'left' ? 'center' : a === 'center' ? 'right' : 'left') : a
      )
    );
  };

  const buildMarkdown = () => {
    const clean = (s: string) => s.replace(/\|/g, '\\|').trim() || ' ';
    const hdrLine = `| ${headers.map(clean).join(' | ')} |`;
    const sepLine = `| ${aligns
      .map((a) => (a === 'center' ? ':---:' : a === 'right' ? '---:' : ':---'))
      .join(' | ')} |`;
    const bodyLines = rows.map((r) => `| ${headers.map((_, idx) => clean(r[idx] || '')).join(' | ')} |`);
    return `\n${hdrLine}\n${sepLine}\n${bodyLines.join('\n')}\n`;
  };

  return (
    <div className="hw-modal-backdrop" onClick={onClose}>
      <div className="hw-modal" style={{ width: '640px' }} onClick={(e) => e.stopPropagation()}>
        <div className="hw-modal-header">
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: '8px' }}>
            <PixelIcon name="table" />
            <span>VISUAL TABLE BUILDER ({rows.length}×{headers.length})</span>
          </span>
          <button type="button" className="hw-btn hw-btn--icon hw-btn--sm" onClick={onClose}>
            <PixelIcon name="close" />
          </button>
        </div>

        <div className="hw-modal-body">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '6px' }}>
            <div style={{ display: 'flex', gap: '4px' }}>
              <button type="button" className="hw-btn hw-btn--sm" onClick={addCol}>
                + COL
              </button>
              <button type="button" className="hw-btn hw-btn--sm" onClick={removeCol}>
                - COL
              </button>
              <button type="button" className="hw-btn hw-btn--sm" onClick={addRow}>
                + ROW
              </button>
              <button type="button" className="hw-btn hw-btn--sm" onClick={removeRow}>
                - ROW
              </button>
            </div>
            <span style={{ fontFamily: 'var(--font-chrome)', fontSize: '10px', color: 'var(--paper-muted)' }}>
              CLICK [L/C/R] TO SET ALIGNMENT
            </span>
          </div>

          <div style={{ overflowX: 'auto', border: '2px solid var(--shell-ink)', background: 'var(--paper-bg)' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse' }}>
              <thead>
                <tr>
                  {headers.map((h, cIdx) => (
                    <th
                      key={cIdx}
                      style={{
                        border: '2px solid var(--shell-ink)',
                        background: 'var(--shell-mid)',
                        padding: '4px',
                      }}
                    >
                      <div style={{ display: 'flex', gap: '4px', alignItems: 'center' }}>
                        <input
                          className="hw-input"
                          style={{ width: '100%', height: '24px', fontWeight: 700, fontSize: '12px' }}
                          value={h}
                          onChange={(e) =>
                            setHeaders((prev) => prev.map((v, i) => (i === cIdx ? e.target.value : v)))
                          }
                        />
                        <button
                          type="button"
                          className="hw-btn hw-btn--sm"
                          style={{ padding: '0 4px', flexShrink: 0 }}
                          onClick={() => cycleAlign(cIdx)}
                          title="Column alignment"
                        >
                          {aligns[cIdx] === 'left' ? 'L' : aligns[cIdx] === 'center' ? 'C' : 'R'}
                        </button>
                      </div>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.map((row, rIdx) => (
                  <tr key={rIdx}>
                    {headers.map((_, cIdx) => (
                      <td key={cIdx} style={{ border: '2px solid var(--paper-rule)', padding: '4px' }}>
                        <input
                          className="hw-input"
                          style={{
                            width: '100%',
                            height: '24px',
                            fontSize: '12px',
                            textAlign: aligns[cIdx],
                          }}
                          value={row[cIdx] || ''}
                          onChange={(e) =>
                            setRows((prev) =>
                              prev.map((r, ri) =>
                                ri === rIdx ? r.map((val, ci) => (ci === cIdx ? e.target.value : val)) : r
                              )
                            )
                          }
                        />
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '6px' }}>
            <button type="button" className="hw-btn" onClick={onClose}>
              CANCEL
            </button>
            <button
              type="button"
              className="hw-btn hw-btn--accent"
              onClick={() => {
                onInsert(buildMarkdown());
                onClose();
              }}
            >
              <PixelIcon name="check" />
              <span>INSERT TABLE</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
