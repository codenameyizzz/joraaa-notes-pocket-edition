import React, { useState } from 'react';
import { ExportResult, NoteDocument, PdfTheme } from '../../../shared/types';
import { PixelIcon } from '../icons/PixelIcon';

interface ExportModalProps {
  open: boolean;
  note: NoteDocument | null;
  isDriveConnected: boolean;
  onClose: () => void;
  onOpenSyncSettings: () => void;
}

export const ExportModal: React.FC<ExportModalProps> = ({
  open,
  note,
  isDriveConnected,
  onClose,
  onOpenSyncSettings,
}) => {
  const [pdfTheme, setPdfTheme] = useState<PdfTheme>('eink');
  const [busy, setBusy] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string>('SELECT OUTPUT FORMAT TO EXPORT ACTIVE NOTE');

  if (!open || !note) return null;

  const runExport = async (label: string, fn: () => Promise<ExportResult>) => {
    setBusy(label);
    setFeedback(`EXPORTING ${label.toUpperCase()}...`);
    try {
      const res = await fn();
      if (res.canceled) {
        setFeedback('EXPORT CANCELED');
      } else if (res.success) {
        setFeedback(
          res.webViewLink
            ? `UPLOADED TO GOOGLE DOCS! OPENED IN BROWSER.`
            : `SAVED: ${res.outputPath?.split(/[\\/]/).pop()?.toUpperCase()}`
        );
      } else {
        setFeedback(`ERROR: ${res.error || 'EXPORT FAILED'}`);
      }
    } catch (err) {
      setFeedback(`ERROR: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="hw-modal-backdrop" onClick={onClose}>
      <div className="hw-modal" style={{ width: '500px' }} onClick={(e) => e.stopPropagation()}>
        <div className="hw-modal-header">
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: '8px' }}>
            <PixelIcon name="export" />
            <span>EXPORT DOCUMENT // {note.title.toUpperCase().slice(0, 24)}</span>
          </span>
          <button type="button" className="hw-btn hw-btn--icon hw-btn--sm" onClick={onClose}>
            <PixelIcon name="close" />
          </button>
        </div>

        <div className="hw-modal-body">
          <div className="hw-lcd hw-lcd--textured" style={{ padding: '8px 10px' }}>
            {feedback}
          </div>

          {/* PDF Export */}
          <div
            style={{
              border: '2px solid var(--shell-ink)',
              background: 'var(--paper-bg)',
              padding: '10px',
              display: 'flex',
              flexDirection: 'column',
              gap: '8px',
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span style={{ fontFamily: 'var(--font-chrome)', fontSize: '11px' }}>1. PDF DOCUMENT (.PDF)</span>
              <div className="hw-segmented">
                <button
                  type="button"
                  className={pdfTheme === 'eink' ? 'is-active' : ''}
                  onClick={() => setPdfTheme('eink')}
                >
                  E-INK THEME
                </button>
                <button
                  type="button"
                  className={pdfTheme === 'clean' ? 'is-active' : ''}
                  onClick={() => setPdfTheme('clean')}
                >
                  CLEAN WHITE
                </button>
              </div>
            </div>
            <div style={{ fontSize: '11px', color: 'var(--paper-muted)' }}>
              Ekspor A4 siap cetak lengkap dengan tabel, checklist, callout box, code block, dan gambar.
            </div>
            <div>
              <button
                type="button"
                className="hw-btn hw-btn--accent"
                disabled={Boolean(busy)}
                onClick={() => void runExport('PDF', () => window.nt01.export.toPdf(note.path, pdfTheme))}
              >
                <PixelIcon name="export" />
                <span>{busy === 'PDF' ? 'RENDERING PDF...' : 'EXPORT PDF'}</span>
              </button>
            </div>
          </div>

          {/* DOCX & Markdown Export */}
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px' }}>
            <div
              style={{
                border: '2px solid var(--shell-ink)',
                background: 'var(--paper-bg)',
                padding: '10px',
                display: 'flex',
                flexDirection: 'column',
                gap: '8px',
                justifyContent: 'space-between',
              }}
            >
              <div>
                <div style={{ fontFamily: 'var(--font-chrome)', fontSize: '10px', marginBottom: '4px' }}>
                  2. WORD (.DOCX)
                </div>
                <div style={{ fontSize: '11px', color: 'var(--paper-muted)' }}>
                  Format Microsoft Word asli (heading, tabel, list, gambar).
                </div>
              </div>
              <button
                type="button"
                className="hw-btn"
                disabled={Boolean(busy)}
                onClick={() => void runExport('DOCX', () => window.nt01.export.toDocx(note.path))}
              >
                <PixelIcon name="note" />
                <span>{busy === 'DOCX' ? 'BUILDING...' : 'EXPORT .DOCX'}</span>
              </button>
            </div>

            <div
              style={{
                border: '2px solid var(--shell-ink)',
                background: 'var(--paper-bg)',
                padding: '10px',
                display: 'flex',
                flexDirection: 'column',
                gap: '8px',
                justifyContent: 'space-between',
              }}
            >
              <div>
                <div style={{ fontFamily: 'var(--font-chrome)', fontSize: '10px', marginBottom: '4px' }}>
                  3. MARKDOWN (.MD)
                </div>
                <div style={{ fontSize: '11px', color: 'var(--paper-muted)' }}>
                  Salinan Markdown murni portabel untuk Obsidian / Git.
                </div>
              </div>
              <button
                type="button"
                className="hw-btn"
                disabled={Boolean(busy)}
                onClick={() => void runExport('MD', () => window.nt01.export.toMarkdown(note.path))}
              >
                <PixelIcon name="code" />
                <span>{busy === 'MD' ? 'SAVING...' : 'EXPORT .MD'}</span>
              </button>
            </div>
          </div>

          {/* Google Docs Direct Upload */}
          <div
            style={{
              border: '2px solid var(--shell-ink)',
              background: 'var(--paper-bg)',
              padding: '10px',
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              gap: '10px',
            }}
          >
            <div>
              <div style={{ fontFamily: 'var(--font-chrome)', fontSize: '10px', marginBottom: '4px' }}>
                4. GOOGLE DOCS (CLOUD)
              </div>
              <div style={{ fontSize: '11px', color: 'var(--paper-muted)' }}>
                Unggah &amp; konversi langsung menjadi Google Docs di folder Google Drive Anda.
              </div>
            </div>
            {isDriveConnected ? (
              <button
                type="button"
                className="hw-btn"
                disabled={Boolean(busy)}
                onClick={() => void runExport('GOOGLE DOCS', () => window.nt01.export.toGoogleDocs(note.path))}
              >
                <PixelIcon name="cloud" />
                <span>{busy === 'GOOGLE DOCS' ? 'UPLOADING...' : 'SEND TO GDOCS'}</span>
              </button>
            ) : (
              <button
                type="button"
                className="hw-btn"
                onClick={() => {
                  onClose();
                  onOpenSyncSettings();
                }}
              >
                <PixelIcon name="cloud" />
                <span>LINK DRIVE</span>
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
