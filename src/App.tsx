import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AppPreferences,
  EnglishDialect,
  GrammarCheckResult,
  GrammarIssue,
  GrammarMode,
  GraphNodeData,
  NoteDocument,
  NoteFileFormat,
  SyncConfig,
  SyncStatus,
  VaultIndexSnapshot,
  WindowState,
} from '../shared/types';
import { TopBezel } from './components/chrome/TopBezel';
import { DeckBar } from './components/chrome/DeckBar';
import { BottomLcdStrip } from './components/chrome/BottomLcdStrip';
import { LeftSidebar } from './components/sidebar/LeftSidebar';
import { InspectorTab, RightInspector } from './components/inspector/RightInspector';
import { HybridEditor } from './components/editor/HybridEditor';
import { PixelGraphCanvas } from './components/graph/PixelGraphCanvas';
import { CommandPaletteLcd, PaletteCommand } from './components/modals/CommandPaletteLcd';
import { SettingsSyncModal } from './components/modals/SettingsSyncModal';
import { ExportModal } from './components/modals/ExportModal';
import { PixelIcon } from './components/icons/PixelIcon';

const DEFAULT_SYNC_STATUS: SyncStatus = {
  state: 'AUTH_NEEDED',
  message: 'CONNECT GOOGLE DRIVE',
  lastSyncedAt: null,
  conflictFiles: [],
  pendingChanges: 0,
  isConnected: false,
};

const DEFAULT_SYNC_CONFIG: SyncConfig = {
  clientId: '',
  hasClientSecret: false,
  folderLinkOrId: '',
  resolvedFolderId: '',
  remoteFolderName: 'joraaa-notes Vault',
  autoSyncMinutes: 5,
  syncOnSave: true,
  uploadAsGoogleDocs: false,
  isConnected: false,
};

const DEFAULT_PREFS: AppPreferences = {
  editorFont: 'mono',
  defaultDitherMode: 'raw',
  autoSyncMinutes: 5,
};

export const App: React.FC = () => {
  const [windowState, setWindowState] = useState<WindowState>({ isMaximized: false, isPinned: false });
  const [snapshot, setSnapshot] = useState<VaultIndexSnapshot | null>(null);
  const [activeNote, setActiveNote] = useState<NoteDocument | null>(null);
  const [prefs, setPrefs] = useState<AppPreferences>(DEFAULT_PREFS);
  const [syncConfig, setSyncConfig] = useState<SyncConfig>(DEFAULT_SYNC_CONFIG);
  const [syncStatus, setSyncStatus] = useState<SyncStatus>(DEFAULT_SYNC_STATUS);

  const [leftOpen, setLeftOpen] = useState(true);
  const [rightOpen, setRightOpen] = useState(true);
  const [focusMode, setFocusMode] = useState(false);
  const [viewMode, setViewMode] = useState<'editor' | 'graph'>('editor');
  const [editorMode, setEditorMode] = useState<'live' | 'source'>('live');
  const [activeTagFilter, setActiveTagFilter] = useState<string | null>(null);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);

  const [cursorPos, setCursorPos] = useState({ line: 1, col: 1 });
  const [saveState, setSaveState] = useState<'SAVED' | 'SAVING' | 'MODIFIED'>('SAVED');
  const [jumpToLineRequest, setJumpToLineRequest] = useState<{ line: number; seq: number } | null>(null);

  // Offline English Grammar & IELTS Writing Coach state
  const [inspectorTab, setInspectorTab] = useState<InspectorTab>('links');
  const [grammarMode, setGrammarMode] = useState<GrammarMode>('off');
  const [dialect, setDialect] = useState<EnglishDialect>('uk');
  const [grammarResult, setGrammarResult] = useState<GrammarCheckResult | null>(null);
  const [grammarBusy, setGrammarBusy] = useState(false);
  const [selectRangeRequest, setSelectRangeRequest] = useState<{ from: number; to: number; seq: number } | null>(null);
  const [applyFixRequest, setApplyFixRequest] = useState<{
    from: number;
    to: number;
    replacement: string;
    seq: number;
  } | null>(null);

  const saveTimerRef = useRef<number | null>(null);
  const grammarTimerRef = useRef<number | null>(null);
  const liveTextRef = useRef<string>('');
  const pendingContentRef = useRef<{ path: string; content: string } | null>(null);
  const editSeqRef = useRef(0);
  const activePathRef = useRef<string | null>(null);
  activePathRef.current = activeNote?.path ?? null;

  useEffect(() => {
    document.documentElement.setAttribute('data-editor-font', prefs.editorFont);
  }, [prefs.editorFont]);

  const cancelPendingSave = useCallback(() => {
    if (saveTimerRef.current) {
      window.clearTimeout(saveTimerRef.current);
      saveTimerRef.current = null;
    }
    if (grammarTimerRef.current) {
      window.clearTimeout(grammarTimerRef.current);
      grammarTimerRef.current = null;
    }
    pendingContentRef.current = null;
  }, []);

  const flushPendingSave = useCallback(async () => {
    if (saveTimerRef.current) {
      window.clearTimeout(saveTimerRef.current);
      saveTimerRef.current = null;
    }
    const pending = pendingContentRef.current;
    if (!pending) return;
    pendingContentRef.current = null;
    const capturedSeq = editSeqRef.current;
    setSaveState('SAVING');
    try {
      const updated = await window.nt01.vault.saveNote(pending.path, pending.content);
      if (activePathRef.current === pending.path) {
        // NEVER overwrite live editor content with stale async save response -> prevents cursor jumps & lost Enter!
        setActiveNote((prev) => {
          if (!prev || prev.path !== updated.path) return prev;
          return {
            ...prev,
            title: updated.title,
            tags: updated.tags,
            wordCount: updated.wordCount,
            cover: updated.cover,
            updatedAt: updated.updatedAt,
            outline: updated.outline,
            outgoingLinks: updated.outgoingLinks,
            backlinks: updated.backlinks,
          };
        });
      }
      if (editSeqRef.current === capturedSeq) {
        setSaveState('SAVED');
      }
    } catch (err) {
      console.error('Save error:', err);
    }
  }, []);

  const runGrammarCheck = useCallback(
    async (
      textOverride?: string,
      modeOverride?: GrammarMode,
      dialectOverride?: EnglishDialect,
      expectedPath?: string | null
    ) => {
      const m = modeOverride ?? grammarMode;
      const d = dialectOverride ?? dialect;
      const txt = textOverride ?? liveTextRef.current;
      const targetPath = expectedPath ?? activePathRef.current;
      if (m === 'off' || !txt.trim()) {
        setGrammarResult(null);
        return;
      }
      setGrammarBusy(true);
      try {
        const res = await window.nt01.grammar.check(txt, d, m);
        // Never apply stale grammar offsets from a previous note onto the newly opened note!
        if (targetPath && activePathRef.current !== targetPath) return;
        setGrammarResult(res);
      } catch (err) {
        console.error('Grammar check error:', err);
      } finally {
        setGrammarBusy(false);
      }
    },
    [grammarMode, dialect]
  );

  const openNote = useCallback(
    async (relPath: string) => {
      if (grammarTimerRef.current) {
        window.clearTimeout(grammarTimerRef.current);
        grammarTimerRef.current = null;
      }
      await flushPendingSave();
      try {
        const doc = await window.nt01.vault.readNote(relPath);
        liveTextRef.current = doc.content;
        setGrammarResult(null);
        setActiveNote(doc);
        setViewMode('editor');
        setSaveState('SAVED');
        if (grammarMode !== 'off') {
          void runGrammarCheck(doc.content, grammarMode, dialect, doc.path);
        }
      } catch (err) {
        console.error('Failed to open note:', err);
      }
    },
    [flushPendingSave, grammarMode, dialect, runGrammarCheck]
  );

  useEffect(() => {
    let mounted = true;

    const boot = async () => {
      const [winSt, loadedPrefs, sCfg, sStat, snap] = await Promise.all([
        window.nt01.window.getState(),
        window.nt01.prefs.get(),
        window.nt01.sync.getConfig(),
        window.nt01.sync.getStatus(),
        window.nt01.vault.init(),
      ]);

      if (!mounted) return;
      setWindowState(winSt);
      setPrefs(loadedPrefs);
      setSyncConfig(sCfg);
      setSyncStatus(sStat);
      setSnapshot(snap);

      const welcome = snap.notes.find((n) => n.path.toLowerCase().includes('welcome')) ?? snap.notes[0];
      if (welcome) {
        await openNote(welcome.path);
      }
    };

    void boot();

    const unsubWin = window.nt01.window.onStateChange((st) => setWindowState(st));
    const unsubSync = window.nt01.sync.onStatusChange((st) => setSyncStatus(st));
    const unsubVault = window.nt01.vault.onVaultChanged((snap) => {
      setSnapshot(snap);
      const current = activePathRef.current;
      if (current && snap.notes.some((n) => n.path === current)) {
        void window.nt01.vault.readNote(current).then((doc) => {
          setActiveNote((prev) => {
            if (!prev || prev.path !== doc.path) return prev;
            return {
              ...prev,
              outline: doc.outline,
              backlinks: doc.backlinks,
              outgoingLinks: doc.outgoingLinks,
              tags: doc.tags,
              wordCount: doc.wordCount,
              cover: doc.cover,
              updatedAt: doc.updatedAt,
            };
          });
        });
      }
    });

    return () => {
      mounted = false;
      unsubWin();
      unsubSync();
      unsubVault();
    };
  }, [openNote]);

  const handleContentChange = useCallback(
    (nextContent: string) => {
      const targetPath = activePathRef.current;
      if (!targetPath) return;

      liveTextRef.current = nextContent;
      editSeqRef.current += 1;
      pendingContentRef.current = { path: targetPath, content: nextContent };
      setSaveState('MODIFIED');

      if (saveTimerRef.current) window.clearTimeout(saveTimerRef.current);
      const delay = targetPath.toLowerCase().endsWith('.docx') ? 600 : 350;
      saveTimerRef.current = window.setTimeout(() => {
        void flushPendingSave();
      }, delay);

      if (grammarMode !== 'off') {
        if (grammarTimerRef.current) window.clearTimeout(grammarTimerRef.current);
        grammarTimerRef.current = window.setTimeout(() => {
          void runGrammarCheck(nextContent, grammarMode, dialect, targetPath);
        }, 650);
      }
    },
    [flushPendingSave, grammarMode, dialect, runGrammarCheck]
  );

  const handleCreateNote = useCallback(
    async (folderRelPath: string, title: string, format: NoteFileFormat = 'md') => {
      cancelPendingSave();
      try {
        const created = await window.nt01.vault.createNote(folderRelPath, title, format);
        const snap = await window.nt01.vault.getSnapshot();
        setSnapshot(snap);
        setActiveNote(created);
        setViewMode('editor');
        setSaveState('SAVED');
      } catch (err) {
        console.error('Create note failed:', err);
      }
    },
    [cancelPendingSave]
  );

  const handleCreateFolder = useCallback(async (parentRelPath: string, name: string) => {
    try {
      const snap = await window.nt01.vault.createFolder(parentRelPath, name);
      setSnapshot(snap);
    } catch (err) {
      console.error('Create folder failed:', err);
    }
  }, []);

  const handleRenameItem = useCallback(
    async (relPath: string, newName: string) => {
      cancelPendingSave();
      try {
        const res = await window.nt01.vault.renameItem(relPath, newName);
        setSnapshot(res.snapshot);
        if (activePathRef.current === relPath) {
          const doc = await window.nt01.vault.readNote(res.newPath);
          setActiveNote(doc);
        }
      } catch (err) {
        console.error('Rename failed:', err);
      }
    },
    [cancelPendingSave]
  );

  const handleDeleteItem = useCallback(
    async (relPath: string) => {
      cancelPendingSave();
      try {
        const snap = await window.nt01.vault.deleteItem(relPath);
        setSnapshot(snap);
        if (activePathRef.current === relPath || activePathRef.current?.startsWith(relPath + '/')) {
          const next = snap.notes[0];
          if (next) {
            await openNote(next.path);
          } else {
            setActiveNote(null);
          }
        }
      } catch (err) {
        console.error('Delete failed:', err);
      }
    },
    [cancelPendingSave, openNote]
  );

  const handleOpenWikiLink = useCallback(
    async (target: string) => {
      if (!snapshot) return;
      const lower = target.trim().toLowerCase().replace(/\.(md|docx)$/i, '');
      const match = snapshot.notes.find(
        (n) =>
          n.title.toLowerCase() === lower ||
          n.path.replace(/\.(md|docx)$/i, '').toLowerCase() === lower ||
          n.path.split('/').pop()?.replace(/\.(md|docx)$/i, '').toLowerCase() === lower
      );
      if (match) {
        await openNote(match.path);
      } else {
        await handleCreateNote('', target, 'md');
      }
    },
    [snapshot, openNote, handleCreateNote]
  );

  const handleChooseVault = useCallback(async () => {
    cancelPendingSave();
    try {
      const snap = await window.nt01.vault.chooseFolder();
      if (!snap) return;
      setActiveTagFilter(null);
      setActiveNote(null);
      setSnapshot(snap);
      setViewMode('editor');
      if (snap.notes[0]) {
        await openNote(snap.notes[0].path);
      }
    } catch (err) {
      console.error('Switch vault failed:', err);
    }
  }, [cancelPendingSave, openNote]);

  const handleSyncNow = useCallback(async () => {
    if (!syncStatus.isConnected) {
      setSettingsOpen(true);
      return;
    }
    const st = await window.nt01.sync.syncNow();
    setSyncStatus(st);
    const snap = await window.nt01.vault.getSnapshot();
    setSnapshot(snap);
  }, [syncStatus.isConnected]);

  const handleSavePrefs = useCallback(async (patch: Partial<AppPreferences>) => {
    const next = await window.nt01.prefs.set(patch);
    setPrefs(next);
  }, []);

  const handleSelectGraphNode = useCallback(
    (node: GraphNodeData) => {
      if (node.unresolved) {
        void handleCreateNote('', node.label, 'md');
      } else {
        void openNote(node.id);
      }
    },
    [handleCreateNote, openNote]
  );

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && !e.shiftKey && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setPaletteOpen((v) => !v);
      } else if ((e.ctrlKey || e.metaKey) && !e.shiftKey && e.key.toLowerCase() === 'n') {
        e.preventDefault();
        void handleCreateNote(
          '',
          `Note ${new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }).replace(':', '')}`,
          'md'
        );
      } else if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === 'f') {
        e.preventDefault();
        setFocusMode((v) => !v);
      } else if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === 'g') {
        e.preventDefault();
        setFocusMode(false);
        setRightOpen(true);
        setInspectorTab('grammar');
        const nextMode = grammarMode === 'off' ? 'ielts_t2' : 'off';
        setGrammarMode(nextMode);
        void runGrammarCheck(liveTextRef.current, nextMode, dialect);
      } else if ((e.ctrlKey || e.metaKey) && !e.shiftKey && e.key.toLowerCase() === 'g') {
        e.preventDefault();
        setViewMode((m) => (m === 'graph' ? 'editor' : 'graph'));
      } else if ((e.ctrlKey || e.metaKey) && !e.shiftKey && e.key.toLowerCase() === 's') {
        e.preventDefault();
        void flushPendingSave();
      } else if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === 's') {
        e.preventDefault();
        void flushPendingSave().then(() => handleSyncNow());
      } else if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === 'e') {
        e.preventDefault();
        if (activePathRef.current) setExportOpen(true);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleCreateNote, handleSyncNow, flushPendingSave, grammarMode, dialect, runGrammarCheck]);

  const paletteCommands: PaletteCommand[] = useMemo(
    () => [
      {
        id: 'new-note-md',
        label: 'New Markdown Note (.md)',
        shortcut: 'CTRL+N',
        run: () => void handleCreateNote('', `Note ${Date.now().toString().slice(-4)}`, 'md'),
      },
      {
        id: 'new-note-docx',
        label: 'New Word Document (.docx)',
        shortcut: 'DOCX',
        run: () => void handleCreateNote('', `Document ${Date.now().toString().slice(-4)}`, 'docx'),
      },
      {
        id: 'export-doc',
        label: 'Export Active Note (PDF / DOCX / MD / Google Docs)',
        shortcut: 'CTRL+SHIFT+E',
        run: () => {
          if (activePathRef.current) setExportOpen(true);
        },
      },
      {
        id: 'toggle-ielts',
        label:
          grammarMode === 'off'
            ? 'Enable Offline IELTS / English Grammar Checker (Task 2)'
            : 'Disable English Grammar Checker',
        shortcut: 'CTRL+SHIFT+G',
        run: () => {
          setFocusMode(false);
          setRightOpen(true);
          setInspectorTab('grammar');
          const nextMode: GrammarMode = grammarMode === 'off' ? 'ielts_t2' : 'off';
          setGrammarMode(nextMode);
          void runGrammarCheck(liveTextRef.current, nextMode, dialect);
        },
      },
      {
        id: 'toggle-focus',
        label: focusMode ? 'Exit Focus Writing Mode' : 'Enter Focus Writing Mode',
        shortcut: 'CTRL+SHIFT+F',
        run: () => setFocusMode((v) => !v),
      },
      {
        id: 'toggle-graph',
        label: viewMode === 'graph' ? 'Switch to Markdown Editor' : 'Open Pixel Knowledge Graph',
        shortcut: 'CTRL+G',
        run: () => setViewMode((m) => (m === 'graph' ? 'editor' : 'graph')),
      },
      {
        id: 'toggle-font',
        label: `Switch Editor Font (${prefs.editorFont === 'mono' ? 'DotGothic16 Bitmap' : 'IBM Plex Mono'})`,
        shortcut: 'FONT',
        run: () => void handleSavePrefs({ editorFont: prefs.editorFont === 'mono' ? 'bitmap' : 'mono' }),
      },
      {
        id: 'toggle-pin',
        label: windowState.isPinned ? 'Unpin Window (Always-on-Top OFF)' : 'Pin Window (Always-on-Top ON)',
        shortcut: 'PIN',
        run: () => void window.nt01.window.togglePin(),
      },
      {
        id: 'sync-now',
        label: 'Sync Vault with Google Drive',
        shortcut: 'CTRL+SHIFT+S',
        run: () => void handleSyncNow(),
      },
      {
        id: 'switch-vault',
        label: 'Switch Local Vault Folder...',
        shortcut: 'VAULT',
        run: () => void handleChooseVault(),
      },
      {
        id: 'open-settings',
        label: 'Open Settings & Google Drive Folder Link',
        shortcut: 'CONFIG',
        run: () => setSettingsOpen(true),
      },
    ],
    [focusMode, viewMode, prefs.editorFont, windowState.isPinned, handleCreateNote, handleSavePrefs, handleSyncNow, handleChooseVault]
  );

  const allConflicts = useMemo(() => {
    const s = new Set<string>([...(snapshot?.conflicts || []), ...syncStatus.conflictFiles]);
    return Array.from(s).sort();
  }, [snapshot?.conflicts, syncStatus.conflictFiles]);

  return (
    <div className={`nt-chassis ${windowState.isMaximized ? 'is-maximized' : ''}`}>
      <div className="nt-chassis-inner">
        <TopBezel
          vaultName={snapshot?.vaultName || 'JORAAA-NOTES'}
          windowState={windowState}
          syncStatus={syncStatus}
          onTogglePin={() => void window.nt01.window.togglePin()}
          onMinimize={() => void window.nt01.window.minimize()}
          onToggleMaximize={() => void window.nt01.window.toggleMaximize()}
          onClose={() => void window.nt01.window.close()}
          onOpenSyncModal={() => setSettingsOpen(true)}
        />

        <DeckBar
          activePath={activeNote?.path ?? null}
          leftOpen={leftOpen}
          rightOpen={rightOpen}
          focusMode={focusMode}
          viewMode={viewMode}
          editorMode={editorMode}
          grammarActive={grammarMode !== 'off'}
          grammarIssueCount={grammarResult?.counts.total ?? 0}
          syncStatus={syncStatus}
          onToggleLeft={() => {
            if (focusMode) setFocusMode(false);
            setLeftOpen((v) => !v);
          }}
          onToggleRight={() => {
            if (focusMode) setFocusMode(false);
            setRightOpen((v) => !v);
          }}
          onToggleFocus={() => setFocusMode((v) => !v)}
          onToggleGraph={() => setViewMode((m) => (m === 'graph' ? 'editor' : 'graph'))}
          onToggleEditorMode={() => setEditorMode((m) => (m === 'live' ? 'source' : 'live'))}
          onToggleGrammar={() => {
            setFocusMode(false);
            setRightOpen(true);
            setInspectorTab('grammar');
            if (grammarMode === 'off') {
              setGrammarMode('ielts_t2');
              void runGrammarCheck(liveTextRef.current, 'ielts_t2', dialect);
            } else {
              void runGrammarCheck(liveTextRef.current, grammarMode, dialect);
            }
          }}
          onOpenPalette={() => setPaletteOpen(true)}
          onOpenExport={() => setExportOpen(true)}
          onSyncNow={() => void handleSyncNow()}
          onOpenSettings={() => setSettingsOpen(true)}
        />

        <div className="workspace-body">
          {!focusMode && leftOpen && snapshot && (
            <LeftSidebar
              vaultName={snapshot.vaultName}
              vaultPath={snapshot.vaultPath}
              tree={snapshot.tree}
              tags={snapshot.tags}
              activePath={activeNote?.path ?? null}
              activeTagFilter={activeTagFilter}
              onSelectNote={(p) => void openNote(p)}
              onCreateNote={handleCreateNote}
              onCreateFolder={handleCreateFolder}
              onRenameItem={handleRenameItem}
              onDeleteItem={handleDeleteItem}
              onChooseVault={handleChooseVault}
              onOpenVaultInExplorer={() => void window.nt01.vault.openInExplorer()}
              onFilterTag={setActiveTagFilter}
              onSearch={(q) => window.nt01.vault.search(q)}
            />
          )}

          <main className={`center-stage ${focusMode && viewMode === 'editor' ? 'is-focus' : ''}`}>
            {viewMode === 'graph' && snapshot ? (
              <PixelGraphCanvas
                graph={snapshot.graph}
                tags={snapshot.tags}
                activePath={activeNote?.path ?? null}
                onSelectNode={handleSelectGraphNode}
              />
            ) : activeNote && snapshot ? (
              <HybridEditor
                note={activeNote}
                allNotes={snapshot.notes}
                editorMode={editorMode}
                defaultDitherMode={prefs.defaultDitherMode}
                grammarIssues={grammarMode === 'off' ? [] : (grammarResult?.issues ?? [])}
                jumpToLineRequest={jumpToLineRequest}
                selectRangeRequest={selectRangeRequest}
                applyFixRequest={applyFixRequest}
                onChangeContent={handleContentChange}
                onRenameNote={(newTitle) => handleRenameItem(activeNote.path, newTitle)}
                onOpenWikiLink={(t) => void handleOpenWikiLink(t)}
                onClickTag={(tag) => {
                  setFocusMode(false);
                  setLeftOpen(true);
                  setActiveTagFilter(tag);
                }}
                onCursorChange={(line, col) => setCursorPos({ line, col })}
              />
            ) : (
              <div
                style={{
                  flex: 1,
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: '12px',
                  padding: '24px',
                }}
              >
                <div className="hw-lcd hw-lcd--textured" style={{ padding: '16px 24px', textAlign: 'center' }}>
                  <div>JORAAA-NOTES // STANDBY</div>
                  <div style={{ marginTop: '6px', color: 'var(--lcd-2)' }}>CREATE OR SELECT A .MD / .DOCX NOTE</div>
                </div>
                <div style={{ display: 'flex', gap: '8px' }}>
                  <button
                    type="button"
                    className="hw-btn hw-btn--accent"
                    onClick={() => void handleCreateNote('', 'New Note', 'md')}
                  >
                    <PixelIcon name="note-plus" />
                    <span>NEW .MD NOTE</span>
                  </button>
                  <button
                    type="button"
                    className="hw-btn"
                    onClick={() => void handleCreateNote('', 'New Document', 'docx')}
                  >
                    <PixelIcon name="note-plus" />
                    <span>NEW .DOCX DOC</span>
                  </button>
                </div>
              </div>
            )}
          </main>

          {!focusMode && rightOpen && (
            <RightInspector
              note={activeNote}
              activeTab={inspectorTab}
              onChangeTab={setInspectorTab}
              grammarMode={grammarMode}
              dialect={dialect}
              grammarResult={grammarResult}
              grammarBusy={grammarBusy}
              onChangeGrammarMode={(m) => {
                setGrammarMode(m);
                void runGrammarCheck(liveTextRef.current, m, dialect);
              }}
              onChangeDialect={(d) => {
                setDialect(d);
                void runGrammarCheck(liveTextRef.current, grammarMode, d);
              }}
              onRunGrammarCheck={() => void runGrammarCheck()}
              onApplyGrammarFix={(iss: GrammarIssue, replacement: string) => {
                setApplyFixRequest((prev) => ({
                  from: iss.from,
                  to: iss.to,
                  replacement,
                  seq: (prev?.seq ?? 0) + 1,
                }));
              }}
              onFocusGrammarIssue={(iss: GrammarIssue) => {
                setViewMode('editor');
                setSelectRangeRequest((prev) => ({
                  from: iss.from,
                  to: iss.to,
                  seq: (prev?.seq ?? 0) + 1,
                }));
              }}
              onOpenNote={(p) => void openNote(p)}
              onCreateAndOpenTarget={(t) => void handleCreateNote('', t, 'md')}
              onJumpToLine={(line) => {
                setViewMode('editor');
                setJumpToLineRequest((prev) => ({ line, seq: (prev?.seq ?? 0) + 1 }));
              }}
            />
          )}
        </div>

        <BottomLcdStrip
          cursorLine={cursorPos.line}
          cursorCol={cursorPos.col}
          wordCount={activeNote?.wordCount ?? 0}
          totalNotes={snapshot?.notes.length ?? 0}
          saveState={saveState}
          syncStatus={syncStatus}
          conflictCount={allConflicts.length}
          onOpenConflicts={() => setSettingsOpen(true)}
        />

        <CommandPaletteLcd
          open={paletteOpen}
          notes={snapshot?.notes ?? []}
          commands={paletteCommands}
          onClose={() => setPaletteOpen(false)}
          onOpenNote={(p) => void openNote(p)}
          onCreateNote={(title) => void handleCreateNote('', title, 'md')}
        />

        <ExportModal
          open={exportOpen}
          note={activeNote}
          isDriveConnected={syncStatus.isConnected}
          onClose={() => setExportOpen(false)}
          onOpenSyncSettings={() => setSettingsOpen(true)}
        />

        <SettingsSyncModal
          open={settingsOpen}
          vaultPath={snapshot?.vaultPath ?? ''}
          prefs={prefs}
          syncConfig={syncConfig}
          syncStatus={syncStatus}
          conflictFiles={allConflicts}
          onClose={() => setSettingsOpen(false)}
          onSavePrefs={handleSavePrefs}
          onSaveSyncConfig={async (payload) => {
            const updated = await window.nt01.sync.saveCredentials(payload);
            setSyncConfig(updated);
          }}
          onConnectDrive={async () => {
            const st = await window.nt01.sync.connect();
            setSyncStatus(st);
            const cfg = await window.nt01.sync.getConfig();
            setSyncConfig(cfg);
            const snap = await window.nt01.vault.getSnapshot();
            setSnapshot(snap);
          }}
          onDisconnectDrive={async () => {
            const st = await window.nt01.sync.disconnect();
            setSyncStatus(st);
            const cfg = await window.nt01.sync.getConfig();
            setSyncConfig(cfg);
          }}
          onSyncNow={handleSyncNow}
          onChooseVault={handleChooseVault}
          onOpenVaultExplorer={() => void window.nt01.vault.openInExplorer()}
          onOpenNote={(p) => void openNote(p)}
        />
      </div>
    </div>
  );
};
