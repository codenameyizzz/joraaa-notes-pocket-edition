import React, { useEffect, useState } from 'react';
import { FileTreeNode, NoteFileFormat, SearchHit, TagCount } from '../../../shared/types';
import { PixelIcon } from '../icons/PixelIcon';

interface LeftSidebarProps {
  vaultName: string;
  vaultPath: string;
  tree: FileTreeNode[];
  tags: TagCount[];
  activePath: string | null;
  activeTagFilter: string | null;
  onSelectNote: (relPath: string) => void;
  onCreateNote: (folderRelPath: string, title: string, format?: NoteFileFormat) => Promise<void>;
  onCreateFolder: (parentRelPath: string, name: string) => Promise<void>;
  onRenameItem: (relPath: string, newName: string) => Promise<void>;
  onDeleteItem: (relPath: string) => Promise<void>;
  onChooseVault: () => Promise<void>;
  onOpenVaultInExplorer: () => void;
  onFilterTag: (tag: string | null) => void;
  onSearch: (query: string) => Promise<SearchHit[]>;
}

export const LeftSidebar: React.FC<LeftSidebarProps> = ({
  vaultName,
  vaultPath,
  tree,
  tags,
  activePath,
  activeTagFilter,
  onSelectNote,
  onCreateNote,
  onCreateFolder,
  onRenameItem,
  onDeleteItem,
  onChooseVault,
  onOpenVaultInExplorer,
  onFilterTag,
  onSearch,
}) => {
  const [tab, setTab] = useState<'files' | 'tags' | 'search'>('files');
  const [expanded, setExpanded] = useState<Record<string, boolean>>({ projects: true, journal: true });
  const [selectedFolder, setSelectedFolder] = useState<string>('');
  const [creatingMode, setCreatingMode] = useState<'note' | 'folder' | null>(null);
  const [creatingFormat, setCreatingFormat] = useState<NoteFileFormat>('md');
  const [creatingValue, setCreatingValue] = useState('');
  const [renamingPath, setRenamingPath] = useState<string | null>(null);
  const [renamingValue, setRenamingValue] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<SearchHit[]>([]);

  useEffect(() => {
    if (tab !== 'search') return;
    let active = true;
    const t = setTimeout(() => {
      void onSearch(searchQuery).then((hits) => {
        if (active) setSearchResults(hits);
      });
    }, 120);
    return () => {
      active = false;
      clearTimeout(t);
    };
  }, [tab, searchQuery, onSearch]);

  useEffect(() => {
    if (activeTagFilter) {
      setTab('tags');
    }
  }, [activeTagFilter]);

  const toggleFolder = (folderPath: string) => {
    setExpanded((prev) => ({ ...prev, [folderPath]: !prev[folderPath] }));
    setSelectedFolder(folderPath);
  };

  const handleSubmitCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    const val = creatingValue.trim();
    if (!val) {
      setCreatingMode(null);
      return;
    }
    if (creatingMode === 'note') {
      await onCreateNote(selectedFolder, val, creatingFormat);
    } else if (creatingMode === 'folder') {
      await onCreateFolder(selectedFolder, val);
      const nextFolder = selectedFolder ? `${selectedFolder}/${val}` : val;
      setExpanded((prev) => ({ ...prev, [selectedFolder]: true, [nextFolder]: true }));
    }
    setCreatingValue('');
    setCreatingMode(null);
  };

  const handleSubmitRename = async (e: React.FormEvent) => {
    e.preventDefault();
    if (renamingPath && renamingValue.trim()) {
      await onRenameItem(renamingPath, renamingValue.trim());
    }
    setRenamingPath(null);
    setRenamingValue('');
  };

  const renderTree = (nodes: FileTreeNode[], depth = 0): React.ReactNode => {
    return nodes.map((node) => {
      const isFolder = node.type === 'folder';
      const isOpen = Boolean(expanded[node.path]);
      const isActive = activePath === node.path;
      const isRenaming = renamingPath === node.path;
      const isConflict = !isFolder && /\.conflict-\d{8}-\d{6}\.(md|docx)$/i.test(node.path);

      if (isRenaming) {
        return (
          <form
            key={node.path}
            onSubmit={handleSubmitRename}
            style={{ paddingLeft: `${depth * 14 + 4}px`, marginBottom: '4px' }}
          >
            <input
              className="hw-input"
              style={{ width: '100%', height: '24px', fontSize: '12px' }}
              value={renamingValue}
              onChange={(e) => setRenamingValue(e.target.value)}
              onBlur={() => setRenamingPath(null)}
              autoFocus
            />
          </form>
        );
      }

      return (
        <div key={node.path}>
          <div
            className={`tree-row ${isActive ? 'is-active' : ''}`}
            style={{
              paddingLeft: `${depth * 14 + 6}px`,
              background: isFolder && selectedFolder === node.path ? 'var(--shell-mid)' : undefined,
            }}
            onClick={() => {
              if (isFolder) {
                toggleFolder(node.path);
              } else {
                const parent = node.path.includes('/') ? node.path.slice(0, node.path.lastIndexOf('/')) : '';
                setSelectedFolder(parent);
                onSelectNote(node.path);
              }
            }}
          >
            {isFolder ? (
              <>
                <PixelIcon name={isOpen ? 'chevron-down' : 'chevron-right'} />
                <PixelIcon name={isOpen ? 'folder-open' : 'folder'} />
              </>
            ) : (
              <PixelIcon name={isConflict ? 'alert' : 'note'} color={isConflict ? 'var(--accent)' : undefined} />
            )}

            <span className="tree-row-label" title={node.path}>
              {node.name}
            </span>

            {!isFolder && node.format === 'docx' && <span className="note-format-badge">DOCX</span>}

            <div className="tree-row-actions" onClick={(e) => e.stopPropagation()}>
              <button
                type="button"
                className="tree-mini-btn"
                title="Rename"
                onClick={() => {
                  setRenamingPath(node.path);
                  setRenamingValue(node.name);
                }}
              >
                <PixelIcon name="edit" />
              </button>
              <button
                type="button"
                className="tree-mini-btn"
                title="Move to .nt01/trash"
                onClick={() => {
                  void onDeleteItem(node.path);
                }}
              >
                <PixelIcon name="trash" />
              </button>
            </div>
          </div>

          {isFolder && isOpen && node.children && node.children.length > 0 && renderTree(node.children, depth + 1)}
        </div>
      );
    });
  };

  const selectedTagObj = activeTagFilter ? tags.find((t) => t.tag === activeTagFilter) : null;

  return (
    <aside className="hw-sidebar">
      <div className="panel-tabs">
        <button
          type="button"
          className={`panel-tab ${tab === 'files' ? 'is-active' : ''}`}
          onClick={() => setTab('files')}
        >
          <PixelIcon name="folder" />
          <span>FILES</span>
        </button>
        <button
          type="button"
          className={`panel-tab ${tab === 'tags' ? 'is-active' : ''}`}
          onClick={() => setTab('tags')}
        >
          <PixelIcon name="tag" />
          <span>TAGS</span>
        </button>
        <button
          type="button"
          className={`panel-tab ${tab === 'search' ? 'is-active' : ''}`}
          onClick={() => setTab('search')}
        >
          <PixelIcon name="search" />
          <span>FIND</span>
        </button>
      </div>

      {tab === 'files' && (
        <>
          <div className="panel-toolbar">
            <div style={{ display: 'flex', gap: '4px' }}>
              <button
                type="button"
                className="hw-btn hw-btn--sm"
                onClick={() => {
                  setCreatingMode('note');
                  setCreatingValue('');
                }}
                title={`New Note (.md or .docx) in ${selectedFolder || 'root'}`}
              >
                <PixelIcon name="note-plus" />
                <span>NOTE</span>
              </button>
              <button
                type="button"
                className="hw-btn hw-btn--sm"
                onClick={() => {
                  setCreatingMode('folder');
                  setCreatingValue('');
                }}
                title={`New Folder in ${selectedFolder || 'root'}`}
              >
                <PixelIcon name="folder-plus" />
                <span>DIR</span>
              </button>
            </div>
            <button
              type="button"
              className="hw-btn hw-btn--sm hw-btn--icon"
              onClick={() => void onChooseVault()}
              title={`Switch Vault Folder (${vaultPath})`}
            >
              <PixelIcon name="vault" />
            </button>
          </div>

          <div className="panel-scroll">
            <div
              className="hw-section-label"
              style={{ cursor: 'pointer' }}
              onClick={() => setSelectedFolder('')}
              title={`${vaultPath} (Click to target root folder)`}
            >
              <span>VAULT: {vaultName.toUpperCase()}</span>
              <span
                style={{ textDecoration: 'underline', cursor: 'pointer' }}
                onClick={(e) => {
                  e.stopPropagation();
                  onOpenVaultInExplorer();
                }}
              >
                OPEN
              </span>
            </div>

            {creatingMode && (
              <form className="inline-create-box" onSubmit={handleSubmitCreate}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <span style={{ fontSize: '10px', color: 'var(--shell-ink)' }}>
                    NEW {creatingMode.toUpperCase()} /{selectedFolder || ''}
                  </span>
                  {creatingMode === 'note' && (
                    <div className="hw-segmented">
                      <button
                        type="button"
                        className={creatingFormat === 'md' ? 'is-active' : ''}
                        onClick={() => setCreatingFormat('md')}
                        style={{ height: '18px', padding: '0 4px' }}
                      >
                        .MD
                      </button>
                      <button
                        type="button"
                        className={creatingFormat === 'docx' ? 'is-active' : ''}
                        onClick={() => setCreatingFormat('docx')}
                        style={{ height: '18px', padding: '0 4px' }}
                      >
                        .DOCX
                      </button>
                    </div>
                  )}
                </div>
                <input
                  className="hw-input"
                  placeholder={creatingMode === 'note' ? `Note title (.${creatingFormat})...` : 'Folder name...'}
                  value={creatingValue}
                  onChange={(e) => setCreatingValue(e.target.value)}
                  autoFocus
                />
                <div style={{ display: 'flex', gap: '4px', justifyContent: 'flex-end' }}>
                  <button type="button" className="hw-btn hw-btn--sm" onClick={() => setCreatingMode(null)}>
                    ESC
                  </button>
                  <button type="submit" className="hw-btn hw-btn--sm hw-btn--accent">
                    ADD
                  </button>
                </div>
              </form>
            )}

            {renderTree(tree)}
          </div>
        </>
      )}

      {tab === 'tags' && (
        <div className="panel-scroll">
          <div className="hw-section-label">
            <span>ALL TAGS ({tags.length})</span>
            {activeTagFilter && (
              <span
                style={{ color: 'var(--accent)', cursor: 'pointer' }}
                onClick={() => onFilterTag(null)}
              >
                CLEAR
              </span>
            )}
          </div>

          {selectedTagObj ? (
            <div>
              <div
                className="hw-lcd"
                style={{ padding: '6px 8px', marginBottom: '8px', display: 'flex', justifyContent: 'space-between' }}
              >
                <span>#{selectedTagObj.tag.toUpperCase()}</span>
                <span>{selectedTagObj.count} NOTES</span>
              </div>
              {selectedTagObj.notes.map((p) => (
                <div
                  key={p}
                  className={`hw-list-card ${activePath === p ? 'is-active' : ''}`}
                  onClick={() => onSelectNote(p)}
                >
                  <div style={{ fontFamily: 'var(--font-editor)', fontSize: '12px', fontWeight: 600 }}>
                    {p.split('/').pop()?.replace(/\.(md|docx)$/i, '')}
                  </div>
                  <div style={{ fontFamily: 'var(--font-chrome)', fontSize: '10px', color: 'var(--paper-muted)' }}>
                    {p}
                  </div>
                </div>
              ))}
            </div>
          ) : (
            tags.map((t) => (
              <div
                key={t.tag}
                className="tree-row"
                onClick={() => onFilterTag(t.tag)}
                style={{ justifyContent: 'space-between' }}
              >
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                  <PixelIcon name="tag" />
                  <span>#{t.tag}</span>
                </span>
                <span
                  style={{
                    fontFamily: 'var(--font-chrome)',
                    fontSize: '10px',
                    padding: '2px 4px',
                    background: 'var(--shell-mid)',
                    border: '2px solid var(--shell-ink)',
                  }}
                >
                  {t.count}
                </span>
              </div>
            ))
          )}
        </div>
      )}

      {tab === 'search' && (
        <div className="panel-scroll" style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
          <input
            className="hw-input"
            placeholder="Search full-text, #tag..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            autoFocus
          />

          <div className="hw-section-label">
            <span>MATCHES ({searchResults.length})</span>
          </div>

          {searchResults.map((hit) => (
            <div key={hit.path} className="hw-list-card" onClick={() => onSelectNote(hit.path)}>
              <div style={{ fontFamily: 'var(--font-editor)', fontSize: '12px', fontWeight: 700 }}>
                {hit.title}
              </div>
              <div
                style={{
                  fontFamily: 'var(--font-editor)',
                  fontSize: '11px',
                  color: 'var(--paper-muted)',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                  whiteSpace: 'nowrap',
                }}
              >
                {hit.snippet}
              </div>
              <div style={{ fontFamily: 'var(--font-chrome)', fontSize: '10px', color: 'var(--lcd-2)' }}>
                {hit.folder || 'root'} // LN {hit.line}
              </div>
            </div>
          ))}
        </div>
      )}
    </aside>
  );
};
