export type FileNodeType = 'folder' | 'note';
export type NoteFileFormat = 'md' | 'docx';
export type PdfTheme = 'clean' | 'eink';

export interface FileTreeNode {
  name: string;
  path: string; // relative POSIX-style path from vault root, e.g. "projects/spec.md" or "projects/report.docx"
  type: FileNodeType;
  format?: NoteFileFormat;
  children?: FileTreeNode[];
  updatedAt?: number;
}

export interface OutlineHeading {
  level: 1 | 2 | 3;
  text: string;
  line: number; // 1-based
}

export interface BacklinkItem {
  sourcePath: string;
  sourceTitle: string;
  snippet: string;
  line: number;
}

export interface OutgoingLinkItem {
  target: string;
  resolvedPath: string | null;
  alias?: string;
}

export interface NoteMeta {
  path: string;
  title: string;
  folder: string;
  format: NoteFileFormat;
  tags: string[];
  updatedAt: number;
  wordCount: number;
  cover?: string;
}

export interface NoteDocument extends NoteMeta {
  content: string;
  outline: OutlineHeading[];
  outgoingLinks: OutgoingLinkItem[];
  backlinks: BacklinkItem[];
}

export interface TagCount {
  tag: string;
  count: number;
  notes: string[];
}

export interface SearchHit {
  path: string;
  title: string;
  folder: string;
  snippet: string;
  line: number;
  score: number;
}

export interface GraphNodeData {
  id: string; // relative path or "unresolved:<name>"
  label: string;
  folder: string;
  tags: string[];
  unresolved: boolean;
  degree: number;
}

export interface GraphEdgeData {
  source: string;
  target: string;
}

export interface GraphData {
  nodes: GraphNodeData[];
  edges: GraphEdgeData[];
}

export interface VaultIndexSnapshot {
  vaultPath: string;
  vaultName: string;
  tree: FileTreeNode[];
  notes: NoteMeta[];
  tags: TagCount[];
  graph: GraphData;
  conflicts: string[];
}

export type SyncStateCode = 'AUTH_NEEDED' | 'OFFLINE' | 'SYNCING' | 'SYNCED' | 'CONFLICT' | 'ERROR';

export interface SyncConfig {
  clientId: string;
  hasClientSecret: boolean;
  folderLinkOrId: string;
  resolvedFolderId: string;
  remoteFolderName: string;
  autoSyncMinutes: 0 | 2 | 5 | 15;
  syncOnSave: boolean;
  uploadAsGoogleDocs: boolean;
  connectedEmail?: string;
  isConnected: boolean;
}

export interface SyncStatus {
  state: SyncStateCode;
  message: string;
  lastSyncedAt: number | null;
  conflictFiles: string[];
  pendingChanges: number;
  connectedEmail?: string;
  isConnected: boolean;
}

export interface AppPreferences {
  editorFont: 'mono' | 'bitmap';
  defaultDitherMode: 'raw' | 'bayer' | 'atkinson';
  autoSyncMinutes: 0 | 2 | 5 | 15;
}

export interface WindowState {
  isMaximized: boolean;
  isPinned: boolean;
}

export interface ExportResult {
  success: boolean;
  canceled?: boolean;
  outputPath?: string;
  webViewLink?: string;
  error?: string;
}

export type GrammarMode = 'off' | 'general' | 'ielts_t1' | 'ielts_t2';
export type EnglishDialect = 'uk' | 'us';
export type GrammarIssueCategory = 'grammar' | 'spelling' | 'punctuation' | 'academic' | 'structure' | 'style';

export interface GrammarIssue {
  id: string;
  from: number;
  to: number;
  line: number;
  problemText: string;
  category: GrammarIssueCategory;
  ruleKind: string;
  message: string;
  suggestions: string[];
  source: 'harper' | 'ielts';
}

export interface IeltsMetrics {
  wordCount: number;
  targetWords: number;
  paragraphCount: number;
  sentenceCount: number;
  avgSentenceLength: number;
  complexSentencePct: number;
  lexicalDiversityPct: number;
  academicLinkersCount: number;
  academicLinkersUsed: string[];
  repeatedWords: Array<{ word: string; count: number; synonyms: string[] }>;
  trScore: number;
  ccScore: number;
  lrScore: number;
  graScore: number;
  estimatedBand: number;
  coachingTips: string[];
}

export interface GrammarCheckResult {
  issues: GrammarIssue[];
  metrics: IeltsMetrics;
  counts: {
    total: number;
    grammar: number;
    spelling: number;
    academic: number;
    structure: number;
  };
  elapsedMs: number;
}

export interface Nt01Api {
  window: {
    getState: () => Promise<WindowState>;
    minimize: () => Promise<void>;
    toggleMaximize: () => Promise<boolean>;
    close: () => Promise<void>;
    togglePin: () => Promise<boolean>;
    onStateChange: (cb: (state: WindowState) => void) => () => void;
  };
  vault: {
    init: () => Promise<VaultIndexSnapshot>;
    chooseFolder: () => Promise<VaultIndexSnapshot | null>;
    getSnapshot: () => Promise<VaultIndexSnapshot>;
    readNote: (relPath: string) => Promise<NoteDocument>;
    saveNote: (relPath: string, content: string) => Promise<NoteDocument>;
    createNote: (
      folderRelPath: string,
      title: string,
      format?: NoteFileFormat,
      initialContent?: string
    ) => Promise<NoteDocument>;
    createFolder: (parentRelPath: string, folderName: string) => Promise<VaultIndexSnapshot>;
    renameItem: (relPath: string, newName: string) => Promise<{ snapshot: VaultIndexSnapshot; newPath: string }>;
    deleteItem: (relPath: string) => Promise<VaultIndexSnapshot>;
    search: (query: string) => Promise<SearchHit[]>;
    saveAssetFromBuffer: (fileName: string, base64Data: string) => Promise<{ relativePath: string; assetUrl: string }>;
    pickImageAsset: () => Promise<{ relativePath: string; assetUrl: string } | null>;
    resolveAssetUrl: (relPath: string) => Promise<string>;
    openInExplorer: (relPath?: string) => Promise<void>;
    onVaultChanged: (cb: (snapshot: VaultIndexSnapshot) => void) => () => void;
  };
  export: {
    toPdf: (relPath: string, theme: PdfTheme) => Promise<ExportResult>;
    toDocx: (relPath: string) => Promise<ExportResult>;
    toMarkdown: (relPath: string) => Promise<ExportResult>;
    toGoogleDocs: (relPath: string) => Promise<ExportResult>;
  };
  grammar: {
    check: (text: string, dialect: EnglishDialect, mode: GrammarMode) => Promise<GrammarCheckResult>;
  };
  sync: {
    getConfig: () => Promise<SyncConfig>;
    saveCredentials: (payload: {
      clientId: string;
      clientSecret?: string;
      folderLinkOrId?: string;
      remoteFolderName?: string;
      autoSyncMinutes?: 0 | 2 | 5 | 15;
      syncOnSave?: boolean;
      uploadAsGoogleDocs?: boolean;
    }) => Promise<SyncConfig>;
    connect: () => Promise<SyncStatus>;
    disconnect: () => Promise<SyncStatus>;
    syncNow: () => Promise<SyncStatus>;
    syncFile: (relPath: string) => Promise<SyncStatus>;
    getStatus: () => Promise<SyncStatus>;
    onStatusChange: (cb: (status: SyncStatus) => void) => () => void;
  };
  prefs: {
    get: () => Promise<AppPreferences>;
    set: (patch: Partial<AppPreferences>) => Promise<AppPreferences>;
  };
}
