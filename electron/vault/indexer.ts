import {
  BacklinkItem,
  FileTreeNode,
  GraphData,
  GraphEdgeData,
  GraphNodeData,
  NoteDocument,
  NoteFileFormat,
  NoteMeta,
  OutgoingLinkItem,
  OutlineHeading,
  SearchHit,
  TagCount,
  VaultIndexSnapshot,
} from '../../shared/types';

interface ParsedNote {
  path: string;
  title: string;
  folder: string;
  format: NoteFileFormat;
  content: string;
  updatedAt: number;
  wordCount: number;
  tags: string[];
  cover?: string;
  outline: OutlineHeading[];
  rawLinks: Array<{ target: string; alias?: string; line: number; snippet: string }>;
}

const HEX_COLOR_RE = /^[0-9a-fA-F]{3,8}$/;

function stripExtension(relPath: string): string {
  return relPath.replace(/\.(md|docx)$/i, '');
}

function getFileFormat(relPath: string): NoteFileFormat {
  return relPath.toLowerCase().endsWith('.docx') ? 'docx' : 'md';
}

function getBaseName(relPath: string): string {
  const parts = relPath.split('/');
  return stripExtension(parts[parts.length - 1] || relPath);
}

function getFolder(relPath: string): string {
  const idx = relPath.lastIndexOf('/');
  return idx === -1 ? '' : relPath.slice(0, idx);
}

function parseFrontmatter(content: string): {
  title?: string;
  cover?: string;
  tags: string[];
  bodyStartLine: number;
} {
  const lines = content.split(/\r?\n/);
  if (lines[0]?.trim() !== '---') {
    return { tags: [], bodyStartLine: 0 };
  }
  let endIdx = -1;
  for (let i = 1; i < Math.min(lines.length, 40); i++) {
    if (lines[i].trim() === '---') {
      endIdx = i;
      break;
    }
  }
  if (endIdx === -1) return { tags: [], bodyStartLine: 0 };

  let title: string | undefined;
  let cover: string | undefined;
  const tags: string[] = [];

  for (let i = 1; i < endIdx; i++) {
    const line = lines[i].trim();
    const titleMatch = /^title:\s*(.+)$/i.exec(line);
    if (titleMatch) {
      title = titleMatch[1].trim().replace(/^["']|["']$/g, '');
      continue;
    }
    const coverMatch = /^cover:\s*(.+)$/i.exec(line);
    if (coverMatch) {
      cover = coverMatch[1].trim().replace(/^["']|["']$/g, '');
      continue;
    }
    const tagsInline = /^tags:\s*\[([^\]]*)\]/i.exec(line);
    if (tagsInline) {
      for (const t of tagsInline[1].split(',')) {
        const clean = t.trim().replace(/^["'#]|["']$/g, '');
        if (clean) tags.push(clean.toLowerCase());
      }
      continue;
    }
    const tagsCsv = /^tags:\s*(.+)$/i.exec(line);
    if (tagsCsv && !tagsCsv[1].startsWith('[')) {
      for (const t of tagsCsv[1].split(/[,\s]+/)) {
        const clean = t.trim().replace(/^#/, '');
        if (clean) tags.push(clean.toLowerCase());
      }
    }
  }

  return { title, cover, tags, bodyStartLine: endIdx + 1 };
}

export function parseMarkdownNote(relPath: string, content: string, updatedAt: number): ParsedNote {
  const fm = parseFrontmatter(content);
  const lines = content.split(/\r?\n/);
  const tagSet = new Set<string>(fm.tags);
  const outline: OutlineHeading[] = [];
  const rawLinks: Array<{ target: string; alias?: string; line: number; snippet: string }> = [];

  let inFence = false;
  let wordCount = 0;

  for (let i = fm.bodyStartLine; i < lines.length; i++) {
    const line = lines[i];
    const trimmed = line.trim();

    if (/^```/.test(trimmed)) {
      inFence = !inFence;
      continue;
    }

    if (inFence) continue;

    // Count words
    const words = trimmed.split(/\s+/).filter(Boolean);
    wordCount += words.length;

    // Outline headings H1-H3
    const hMatch = /^(#{1,3})\s+(.+)$/.exec(trimmed);
    if (hMatch) {
      outline.push({
        level: hMatch[1].length as 1 | 2 | 3,
        text: hMatch[2].trim(),
        line: i + 1,
      });
    }

    // Inline #tags (exclude hex colors and heading hashes)
    const tagRe = /(?:^|[\s(])#([a-zA-Z][a-zA-Z0-9_/-]{0,40})/g;
    let tMatch: RegExpExecArray | null;
    while ((tMatch = tagRe.exec(line)) !== null) {
      const candidate = tMatch[1];
      if (!HEX_COLOR_RE.test(candidate)) {
        tagSet.add(candidate.toLowerCase());
      }
    }

    // [[Wiki-links]] or [[Target|Alias]] (ignore inline code spans and nested brackets)
    const lineNoCode = line.replace(/`[^`]*`/g, '');
    const linkRe = /\[\[([^\]|`[\n]+?)(?:\|([^\]\n]+))?\]\]/g;
    let lMatch: RegExpExecArray | null;
    while ((lMatch = linkRe.exec(lineNoCode)) !== null) {
      const target = lMatch[1].trim();
      const alias = lMatch[2]?.trim();
      if (target) {
        rawLinks.push({
          target,
          alias,
          line: i + 1,
          snippet: trimmed.slice(0, 120),
        });
      }
    }
  }

  const title = fm.title || getBaseName(relPath);
  const folder = getFolder(relPath);

  return {
    path: relPath,
    title,
    folder,
    format: getFileFormat(relPath),
    content,
    updatedAt,
    wordCount,
    tags: Array.from(tagSet).sort(),
    cover: fm.cover,
    outline,
    rawLinks,
  };
}

export class VaultIndexer {
  private notes = new Map<string, ParsedNote>();
  private titleLookup = new Map<string, string>(); // normalized key -> relPath
  private pathLookup = new Map<string, string>(); // normalized relPath without .md -> relPath
  private backlinksMap = new Map<string, BacklinkItem[]>();
  private outgoingMap = new Map<string, OutgoingLinkItem[]>();

  public rebuild(entries: Array<{ relPath: string; content: string; updatedAt: number }>) {
    this.notes.clear();
    this.titleLookup.clear();
    this.pathLookup.clear();

    for (const entry of entries) {
      const parsed = parseMarkdownNote(entry.relPath, entry.content, entry.updatedAt);
      this.notes.set(entry.relPath, parsed);
      const baseKey = getBaseName(entry.relPath).toLowerCase();
      const titleKey = parsed.title.toLowerCase();
      const pathKey = stripExtension(entry.relPath).toLowerCase();
      if (!this.titleLookup.has(baseKey)) this.titleLookup.set(baseKey, entry.relPath);
      if (!this.titleLookup.has(titleKey)) this.titleLookup.set(titleKey, entry.relPath);
      this.pathLookup.set(pathKey, entry.relPath);
    }

    this.recomputeLinks();
  }

  public upsert(relPath: string, content: string, updatedAt: number) {
    const parsed = parseMarkdownNote(relPath, content, updatedAt);
    this.notes.set(relPath, parsed);
    this.rebuildLookups();
    this.recomputeLinks();
  }

  public remove(relPath: string) {
    this.notes.delete(relPath);
    this.rebuildLookups();
    this.recomputeLinks();
  }

  private rebuildLookups() {
    this.titleLookup.clear();
    this.pathLookup.clear();
    for (const parsed of this.notes.values()) {
      const baseKey = getBaseName(parsed.path).toLowerCase();
      const titleKey = parsed.title.toLowerCase();
      const pathKey = stripExtension(parsed.path).toLowerCase();
      if (!this.titleLookup.has(baseKey)) this.titleLookup.set(baseKey, parsed.path);
      if (!this.titleLookup.has(titleKey)) this.titleLookup.set(titleKey, parsed.path);
      this.pathLookup.set(pathKey, parsed.path);
    }
  }

  public resolveTarget(target: string): string | null {
    const clean = stripExtension(target.trim().replace(/\\/g, '/')).toLowerCase();
    return this.pathLookup.get(clean) ?? this.titleLookup.get(clean) ?? null;
  }

  private recomputeLinks() {
    this.backlinksMap.clear();
    this.outgoingMap.clear();

    for (const note of this.notes.values()) {
      const seenOut = new Set<string>();
      const outItems: OutgoingLinkItem[] = [];

      for (const link of note.rawLinks) {
        const resolved = this.resolveTarget(link.target);
        const dedupKey = `${resolved ?? link.target.toLowerCase()}|${link.alias ?? ''}`;
        if (!seenOut.has(dedupKey)) {
          seenOut.add(dedupKey);
          outItems.push({
            target: link.target,
            resolvedPath: resolved,
            alias: link.alias,
          });
        }

        if (resolved && resolved !== note.path) {
          const list = this.backlinksMap.get(resolved) ?? [];
          list.push({
            sourcePath: note.path,
            sourceTitle: note.title,
            snippet: link.snippet,
            line: link.line,
          });
          this.backlinksMap.set(resolved, list);
        }
      }

      this.outgoingMap.set(note.path, outItems);
    }
  }

  public getNoteDocument(relPath: string): NoteDocument | null {
    const note = this.notes.get(relPath);
    if (!note) return null;
    return {
      path: note.path,
      title: note.title,
      folder: note.folder,
      format: note.format,
      tags: note.tags,
      updatedAt: note.updatedAt,
      wordCount: note.wordCount,
      cover: note.cover,
      content: note.content,
      outline: note.outline,
      outgoingLinks: this.outgoingMap.get(relPath) ?? [],
      backlinks: this.backlinksMap.get(relPath) ?? [],
    };
  }

  public buildSnapshot(vaultPath: string, vaultName: string, tree: FileTreeNode[]): VaultIndexSnapshot {
    const notesMeta: NoteMeta[] = [];
    const tagMap = new Map<string, string[]>();
    const conflicts: string[] = [];

    for (const note of this.notes.values()) {
      notesMeta.push({
        path: note.path,
        title: note.title,
        folder: note.folder,
        format: note.format,
        tags: note.tags,
        updatedAt: note.updatedAt,
        wordCount: note.wordCount,
        cover: note.cover,
      });

      if (/\.conflict-\d{8}-\d{6}\.(md|docx)$/i.test(note.path)) {
        conflicts.push(note.path);
      }

      for (const t of note.tags) {
        const arr = tagMap.get(t) ?? [];
        arr.push(note.path);
        tagMap.set(t, arr);
      }
    }

    notesMeta.sort((a, b) => b.updatedAt - a.updatedAt);

    const tags: TagCount[] = Array.from(tagMap.entries())
      .map(([tag, notePaths]) => ({ tag, count: notePaths.length, notes: notePaths }))
      .sort((a, b) => b.count - a.count || a.tag.localeCompare(b.tag));

    const graph = this.buildGraph();

    return {
      vaultPath,
      vaultName,
      tree,
      notes: notesMeta,
      tags,
      graph,
      conflicts: conflicts.sort(),
    };
  }

  private buildGraph(): GraphData {
    const nodeMap = new Map<string, GraphNodeData>();
    const edges: GraphEdgeData[] = [];
    const edgeKeys = new Set<string>();

    for (const note of this.notes.values()) {
      nodeMap.set(note.path, {
        id: note.path,
        label: note.title,
        folder: note.folder,
        tags: note.tags,
        unresolved: false,
        degree: 0,
      });
    }

    for (const note of this.notes.values()) {
      const outs = this.outgoingMap.get(note.path) ?? [];
      for (const out of outs) {
        let targetId = out.resolvedPath;
        if (!targetId) {
          targetId = `unresolved:${out.target.toLowerCase()}`;
          if (!nodeMap.has(targetId)) {
            nodeMap.set(targetId, {
              id: targetId,
              label: out.target,
              folder: '',
              tags: [],
              unresolved: true,
              degree: 0,
            });
          }
        }
        if (targetId === note.path) continue;
        const key = note.path < targetId ? `${note.path}->${targetId}` : `${targetId}->${note.path}`;
        if (!edgeKeys.has(key)) {
          edgeKeys.add(key);
          edges.push({ source: note.path, target: targetId });
          const srcNode = nodeMap.get(note.path);
          const tgtNode = nodeMap.get(targetId);
          if (srcNode) srcNode.degree += 1;
          if (tgtNode) tgtNode.degree += 1;
        }
      }
    }

    return {
      nodes: Array.from(nodeMap.values()),
      edges,
    };
  }

  public search(rawQuery: string): SearchHit[] {
    const q = rawQuery.trim().toLowerCase();
    if (!q) {
      return Array.from(this.notes.values())
        .sort((a, b) => b.updatedAt - a.updatedAt)
        .slice(0, 30)
        .map((n) => ({
          path: n.path,
          title: n.title,
          folder: n.folder,
          snippet: n.content.split(/\r?\n/).find((l) => l.trim() && !l.startsWith('---'))?.slice(0, 110) ?? '',
          line: 1,
          score: 1,
        }));
    }

    const terms = q.split(/\s+/).filter(Boolean);
    const hits: SearchHit[] = [];

    for (const note of this.notes.values()) {
      let score = 0;
      const lowerTitle = note.title.toLowerCase();
      const lowerPath = note.path.toLowerCase();
      const lowerTags = note.tags.join(' ');
      const lowerContent = note.content.toLowerCase();

      let matchedAll = true;
      for (const term of terms) {
        const inTitle = lowerTitle.includes(term);
        const inPath = lowerPath.includes(term);
        const inTag = lowerTags.includes(term.replace(/^#/, ''));
        const inBody = lowerContent.includes(term);
        if (!inTitle && !inPath && !inTag && !inBody) {
          matchedAll = false;
          break;
        }
        if (inTitle) score += 10;
        if (inTag) score += 6;
        if (inPath) score += 4;
        if (inBody) score += 2;
      }

      if (!matchedAll) continue;

      // Find best matching line for snippet
      const lines = note.content.split(/\r?\n/);
      let bestLine = 1;
      let snippet = '';
      for (let i = 0; i < lines.length; i++) {
        const lowerLine = lines[i].toLowerCase();
        if (terms.some((t) => lowerLine.includes(t))) {
          bestLine = i + 1;
          snippet = lines[i].trim().slice(0, 120);
          break;
        }
      }
      if (!snippet) {
        snippet = lines.find((l) => l.trim() && l.trim() !== '---')?.slice(0, 120) ?? '';
      }

      hits.push({
        path: note.path,
        title: note.title,
        folder: note.folder,
        snippet,
        line: bestLine,
        score,
      });
    }

    hits.sort((a, b) => b.score - a.score || a.title.localeCompare(b.title));
    return hits.slice(0, 50);
  }
}
