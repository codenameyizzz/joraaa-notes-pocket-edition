import React, { useEffect, useMemo, useRef, useState } from 'react';
import { EditorState, RangeSetBuilder, StateEffect, StateField } from '@codemirror/state';
import {
  Decoration,
  DecorationSet,
  EditorView,
  ViewPlugin,
  ViewUpdate,
  WidgetType,
  keymap,
} from '@codemirror/view';
import { defaultKeymap, history, historyKeymap, indentWithTab } from '@codemirror/commands';
import { search, searchKeymap } from '@codemirror/search';
import { markdown } from '@codemirror/lang-markdown';
import { GrammarIssue, NoteDocument, NoteMeta } from '../../../shared/types';
import { PixelIcon } from '../icons/PixelIcon';
import { TableBuilderModal } from '../modals/TableBuilderModal';
import { createHardwareImageDom, DitherMode, ImageAttrs, serializeImageAltMeta } from './ditherUtils';
import { HardwareImage } from './HardwareImage';

const setGrammarIssuesEffect = StateEffect.define<GrammarIssue[]>();

const grammarUnderlineField = StateField.define<DecorationSet>({
  create() {
    return Decoration.none;
  },
  update(decos, tr) {
    let next = decos.map(tr.changes);
    for (const ef of tr.effects) {
      if (ef.is(setGrammarIssuesEffect)) {
        const builder = new RangeSetBuilder<Decoration>();
        const docLen = tr.state.doc.length;
        const sorted = [...ef.value]
          .filter((i) => i.from >= 0 && i.to > i.from && i.to <= docLen)
          .sort((a, b) => a.from - b.from || a.to - b.to);

        let lastEnd = 0;
        for (const iss of sorted) {
          if (iss.from < lastEnd) continue;
          const isAcad = iss.category === 'academic' || iss.category === 'style' || iss.category === 'structure';
          builder.add(
            iss.from,
            iss.to,
            Decoration.mark({
              class: isAcad ? 'cm-grammar-academic' : 'cm-grammar-error',
              attributes: { title: `${iss.ruleKind}: ${iss.message}` },
            })
          );
          lastEnd = iss.to;
        }
        next = builder.finish();
      }
    }
    return next;
  },
  provide: (f) => EditorView.decorations.from(f),
});

interface HybridEditorProps {
  note: NoteDocument;
  allNotes: NoteMeta[];
  editorMode: 'live' | 'source';
  defaultDitherMode: DitherMode;
  grammarIssues: GrammarIssue[];
  jumpToLineRequest: { line: number; seq: number } | null;
  selectRangeRequest: { from: number; to: number; seq: number } | null;
  applyFixRequest: { from: number; to: number; replacement: string; seq: number } | null;
  onChangeContent: (content: string) => void;
  onRenameNote: (newTitle: string) => Promise<void>;
  onOpenWikiLink: (target: string) => void;
  onClickTag: (tag: string) => void;
  onCursorChange: (line: number, col: number) => void;
}

interface SlashItem {
  id: string;
  label: string;
  hint: string;
  insert: string | 'PICK_IMAGE' | 'OPEN_TABLE_BUILDER' | 'DATE_NOW' | 'TIME_NOW';
}

const SLASH_COMMANDS: SlashItem[] = [
  { id: 'h1', label: 'Heading 1', hint: '# ', insert: '# ' },
  { id: 'h2', label: 'Heading 2', hint: '## ', insert: '## ' },
  { id: 'h3', label: 'Heading 3', hint: '### ', insert: '### ' },
  { id: 'todo', label: 'Checklist / To-Do', hint: '- [ ]', insert: '- [ ] ' },
  { id: 'table', label: 'Visual Table Builder...', hint: 'GRID', insert: 'OPEN_TABLE_BUILDER' },
  { id: 'callout', label: 'Callout Note', hint: '[!NOTE]', insert: '> [!NOTE] ' },
  { id: 'tip', label: 'Callout Tip', hint: '[!TIP]', insert: '> [!TIP] ' },
  { id: 'warn', label: 'Callout Warning', hint: '[!WARN]', insert: '> [!WARN] ' },
  {
    id: 'toggle',
    label: 'Toggle / Collapsible Block',
    hint: '[!TOGGLE]',
    insert: '> [!TOGGLE] Judul Toggle\n> Isi detail di sini...\n',
  },
  { id: 'quote', label: 'Blockquote', hint: '> ', insert: '> ' },
  { id: 'code', label: 'Code Block', hint: '```', insert: '```ts\n\n```' },
  { id: 'divider', label: 'Horizontal Divider', hint: '---', insert: '---\n' },
  { id: 'image', label: 'Insert Image (Ditherable)', hint: 'IMG', insert: 'PICK_IMAGE' },
  { id: 'date', label: 'Insert Today Date', hint: 'YYYY-MM-DD', insert: 'DATE_NOW' },
  { id: 'time', label: 'Insert Current Time', hint: 'HH:MM', insert: 'TIME_NOW' },
];

function parseTableCells(line: string): string[] {
  return line
    .trim()
    .replace(/^\|/, '')
    .replace(/\|$/, '')
    .split('|')
    .map((c) => c.trim());
}

function isTableSepLine(line: string): boolean {
  return /^\|?(\s*:?-{3,}:?\s*\|)+\s*:?-{3,}:?\s*\|?$/.test(line.trim());
}

function computeLineStates(doc: EditorState['doc']): Array<{ inFence: boolean; inFm: boolean }> {
  let inFrontmatter = false;
  let frontmatterDone = false;
  let inFence = false;
  const lineStates: Array<{ inFence: boolean; inFm: boolean }> = [];

  for (let ln = 1; ln <= doc.lines; ln++) {
    const text = doc.line(ln).text.trim();
    if (ln === 1 && text === '---') {
      inFrontmatter = true;
      lineStates.push({ inFence: false, inFm: true });
      continue;
    }
    if (inFrontmatter && !frontmatterDone) {
      lineStates.push({ inFence: false, inFm: true });
      if (text === '---') {
        inFrontmatter = false;
        frontmatterDone = true;
      }
      continue;
    }
    if (/^```/.test(text)) {
      lineStates.push({ inFence: true, inFm: false });
      inFence = !inFence;
      continue;
    }
    lineStates.push({ inFence, inFm: false });
  }
  return lineStates;
}

class CheckboxWidget extends WidgetType {
  constructor(
    private checked: boolean,
    private pos: number
  ) {
    super();
  }

  eq(other: CheckboxWidget) {
    return other.checked === this.checked && other.pos === this.pos;
  }

  toDOM(view: EditorView) {
    const box = document.createElement('span');
    box.className = `cm-pixel-checkbox ${this.checked ? 'is-checked' : ''}`;
    box.title = 'Toggle task';
    if (this.checked) {
      const tick = document.createElement('span');
      tick.className = 'cm-pixel-checkbox-tick';
      box.appendChild(tick);
    }
    box.onmousedown = (e) => {
      e.preventDefault();
      const next = this.checked ? '[ ]' : '[x]';
      view.dispatch({
        changes: { from: this.pos, to: this.pos + 3, insert: next },
      });
    };
    return box;
  }

  ignoreEvent() {
    return true;
  }
}

class DividerWidget extends WidgetType {
  toDOM() {
    const el = document.createElement('span');
    el.className = 'cm-md-hr-widget';
    return el;
  }
}

class CalloutBadgeWidget extends WidgetType {
  constructor(private kind: string) {
    super();
  }
  eq(other: CalloutBadgeWidget) {
    return other.kind === this.kind;
  }
  toDOM() {
    const span = document.createElement('span');
    span.className = 'cm-md-callout-badge';
    span.textContent = this.kind.toUpperCase();
    return span;
  }
}

class WikiLinkWidget extends WidgetType {
  constructor(
    private target: string,
    private label: string,
    private resolved: boolean,
    private onOpen: (target: string) => void
  ) {
    super();
  }

  eq(other: WikiLinkWidget) {
    return other.target === this.target && other.label === this.label && other.resolved === this.resolved;
  }

  toDOM() {
    const span = document.createElement('span');
    span.className = `cm-wikilink ${this.resolved ? '' : 'is-unresolved'}`;
    span.textContent = this.label;
    span.title = this.resolved ? `Open [[${this.target}]]` : `Create [[${this.target}]]`;
    span.onmousedown = (e) => {
      e.preventDefault();
      e.stopPropagation();
      this.onOpen(this.target);
    };
    return span;
  }

  ignoreEvent() {
    return true;
  }
}

interface ImageMetaDom extends HTMLElement {
  __nt01Img?: { from: number; to: number; src: string; rawAlt: string };
}

class InlineImageWidget extends WidgetType {
  constructor(
    private src: string,
    private rawAlt: string,
    private ditherMode: DitherMode,
    private matchFrom: number,
    private matchTo: number
  ) {
    super();
  }

  eq(other: InlineImageWidget) {
    return (
      other.src === this.src &&
      other.rawAlt === this.rawAlt &&
      other.ditherMode === this.ditherMode &&
      other.matchFrom === this.matchFrom &&
      other.matchTo === this.matchTo
    );
  }

  toDOM(view: EditorView) {
    const outer = createHardwareImageDom({
      rawSrc: this.src,
      rawAlt: this.rawAlt,
      defaultMode: this.ditherMode,
      onUpdateAttrs: (nextAttrs: ImageAttrs) => {
        const meta = (outer as ImageMetaDom).__nt01Img;
        if (!meta) return;
        const newAltStr = serializeImageAltMeta(nextAttrs);
        const replacement = `![${newAltStr}](${meta.src})`;
        const curDocLen = view.state.doc.length;
        if (meta.from >= 0 && meta.to <= curDocLen) {
          meta.rawAlt = newAltStr;
          view.dispatch({
            changes: { from: meta.from, to: meta.to, insert: replacement },
          });
        }
      },
    }) as ImageMetaDom;

    outer.__nt01Img = {
      from: this.matchFrom,
      to: this.matchTo,
      src: this.src,
      rawAlt: this.rawAlt,
    };
    return outer;
  }

  updateDOM(dom: HTMLElement): boolean {
    const metaDom = dom as ImageMetaDom;
    if (!metaDom.__nt01Img || metaDom.__nt01Img.src !== this.src) return false;
    // Keep existing DOM (and open controls bar!) alive while user adjusts size/align/mode
    metaDom.__nt01Img.from = this.matchFrom;
    metaDom.__nt01Img.to = this.matchTo;
    metaDom.__nt01Img.rawAlt = this.rawAlt;
    return true;
  }

  ignoreEvent() {
    return true;
  }
}

type ColAlign = 'left' | 'center' | 'right';

interface EditableTableDom extends HTMLElement {
  __nt01Table?: {
    from: number;
    to: number;
    renderedCols: number;
    renderedRows: number;
    renderedAligns: string;
    headers: string[];
    aligns: ColAlign[];
    rows: string[][];
    debounceTimer: number | null;
  };
}

function serializeMarkdownTable(headers: string[], aligns: ColAlign[], rows: string[][]): string {
  const esc = (s: string) => s.replace(/\|/g, '\\|').replace(/\r?\n/g, ' ').trim() || ' ';
  const colCount = Math.max(1, headers.length);
  const hdr = `| ${Array.from({ length: colCount }).map((_, c) => esc(headers[c] || '')).join(' | ')} |`;
  const sep = `| ${Array.from({ length: colCount })
    .map((_, c) => {
      const a = aligns[c] || 'left';
      return a === 'center' ? ':---:' : a === 'right' ? '---:' : ':---';
    })
    .join(' | ')} |`;
  const body = rows.map(
    (r) => `| ${Array.from({ length: colCount }).map((_, c) => esc(r[c] || '')).join(' | ')} |`
  );
  return [hdr, sep, ...body].join('\n');
}

// Direct Inline Spreadsheet-Style Editable Table Widget (no raw Markdown pipes needed!)
class VisualTableWidget extends WidgetType {
  constructor(
    private headers: string[],
    private aligns: ColAlign[],
    private rows: string[][],
    private startPos: number,
    private endPos: number
  ) {
    super();
  }

  eq(other: VisualTableWidget) {
    return (
      other.startPos === this.startPos &&
      other.endPos === this.endPos &&
      JSON.stringify(other.headers) === JSON.stringify(this.headers) &&
      JSON.stringify(other.aligns) === JSON.stringify(this.aligns) &&
      JSON.stringify(other.rows) === JSON.stringify(this.rows)
    );
  }

  toDOM(view: EditorView) {
    const wrap = document.createElement('div') as EditableTableDom;
    wrap.className = 'cm-visual-table-wrap';
    wrap.onmousedown = (e) => e.stopPropagation();

    const state = {
      from: this.startPos,
      to: this.endPos,
      renderedCols: this.headers.length,
      renderedRows: this.rows.length,
      renderedAligns: this.aligns.join(','),
      headers: [...this.headers],
      aligns: [...this.aligns] as ColAlign[],
      rows: this.rows.map((r) => [...r]),
      debounceTimer: null as number | null,
      isCommitting: false,
    };
    wrap.__nt01Table = state;

    const commitToDoc = (immediate = false) => {
      const run = () => {
        if (state.isCommitting) return;
        if (state.debounceTimer) {
          window.clearTimeout(state.debounceTimer);
          state.debounceTimer = null;
        }
        const nextMd = serializeMarkdownTable(state.headers, state.aligns, state.rows);
        const curLen = view.state.doc.length;
        if (state.from >= 0 && state.to <= curLen) {
          const prevSlice = view.state.doc.sliceString(state.from, state.to);
          if (prevSlice !== nextMd) {
            state.isCommitting = true;
            try {
              const newEnd = state.from + nextMd.length;
              view.dispatch({
                changes: { from: state.from, to: state.to, insert: nextMd },
              });
              state.to = newEnd;
            } finally {
              state.isCommitting = false;
            }
          }
        }
      };

      if (immediate) {
        run();
      } else {
        if (state.debounceTimer) window.clearTimeout(state.debounceTimer);
        state.debounceTimer = window.setTimeout(run, 180);
      }
    };

    // Header bar with direct +ROW / -ROW / +COL / -COL controls
    const bar = document.createElement('div');
    bar.className = 'cm-visual-table-bar';

    const titleSpan = document.createElement('span');
    titleSpan.textContent = `TABLE (${state.rows.length}×${state.headers.length}) // EDIT DIRECTLY`;

    const controls = document.createElement('div');
    controls.className = 'cm-table-controls';

    const makeCtrlBtn = (label: string, title: string, onClick: () => void) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'cm-table-btn';
      btn.textContent = label;
      btn.title = title;
      btn.onmousedown = (e) => e.preventDefault();
      btn.onclick = (e) => {
        e.preventDefault();
        e.stopPropagation();
        onClick();
      };
      return btn;
    };

    controls.appendChild(
      makeCtrlBtn('+ROW', 'Add row', () => {
        state.rows.push(state.headers.map(() => ''));
        commitToDoc(true);
      })
    );
    controls.appendChild(
      makeCtrlBtn('-ROW', 'Remove last row', () => {
        if (state.rows.length <= 1) return;
        state.rows.pop();
        commitToDoc(true);
      })
    );
    controls.appendChild(
      makeCtrlBtn('+COL', 'Add column', () => {
        if (state.headers.length >= 8) return;
        state.headers.push(`Col ${state.headers.length + 1}`);
        state.aligns.push('left');
        state.rows.forEach((r) => r.push(''));
        commitToDoc(true);
      })
    );
    controls.appendChild(
      makeCtrlBtn('-COL', 'Remove last column', () => {
        if (state.headers.length <= 1) return;
        state.headers.pop();
        state.aligns.pop();
        state.rows.forEach((r) => r.pop());
        commitToDoc(true);
      })
    );

    bar.appendChild(titleSpan);
    bar.appendChild(controls);
    wrap.appendChild(bar);

    // Editable Grid Table
    const table = document.createElement('table');
    table.className = 'cm-visual-table';

    const cellMatrix: HTMLElement[][] = []; // row 0 = headers, rows 1..N = body

    const attachCellKeyNav = (el: HTMLElement, rowIdx: number, colIdx: number) => {
      el.onkeydown = (e) => {
        e.stopPropagation();
        const totalRows = cellMatrix.length;
        const totalCols = state.headers.length;

        if (e.key === 'Tab') {
          e.preventDefault();
          commitToDoc(true);
          let nextR = rowIdx;
          let nextC = colIdx + (e.shiftKey ? -1 : 1);
          if (nextC >= totalCols) {
            nextC = 0;
            nextR += 1;
          } else if (nextC < 0) {
            nextC = totalCols - 1;
            nextR -= 1;
          }
          if (nextR >= totalRows) {
            // Auto-add a new row when Tabbing past the final cell!
            state.rows.push(state.headers.map(() => ''));
            commitToDoc(true);
            return;
          }
          if (nextR >= 0 && cellMatrix[nextR]?.[nextC]) {
            cellMatrix[nextR][nextC].focus();
          }
        } else if (e.key === 'Enter' && !e.shiftKey) {
          e.preventDefault();
          commitToDoc(true);
          const nextR = rowIdx + 1;
          if (nextR < totalRows && cellMatrix[nextR]?.[colIdx]) {
            cellMatrix[nextR][colIdx].focus();
          } else {
            state.rows.push(state.headers.map(() => ''));
            commitToDoc(true);
          }
        } else if (e.key === 'Escape') {
          e.preventDefault();
          commitToDoc(true);
          el.blur();
        }
      };
    };

    // Header Row
    const thead = document.createElement('thead');
    const htr = document.createElement('tr');
    const headerCells: HTMLElement[] = [];

    state.headers.forEach((h, cIdx) => {
      const th = document.createElement('th');
      const inner = document.createElement('div');
      inner.className = 'cm-table-th-inner';

      const edit = document.createElement('div');
      edit.className = 'cm-table-cell-edit cm-table-cell-edit--header';
      edit.contentEditable = 'true';
      edit.spellcheck = false;
      edit.style.textAlign = state.aligns[cIdx] || 'left';
      edit.textContent = h.replace(/\\\|/g, '|');
      edit.oninput = () => {
        state.headers[cIdx] = edit.textContent || '';
        commitToDoc(false);
      };
      edit.onblur = () => {
        if (!state.isCommitting) queueMicrotask(() => commitToDoc(true));
      };
      attachCellKeyNav(edit, 0, cIdx);
      headerCells.push(edit);

      const alignBtn = document.createElement('button');
      alignBtn.type = 'button';
      alignBtn.className = 'cm-table-align-btn';
      const curAlign = state.aligns[cIdx] || 'left';
      alignBtn.textContent = curAlign === 'center' ? 'C' : curAlign === 'right' ? 'R' : 'L';
      alignBtn.title = `Column alignment: ${curAlign.toUpperCase()} (click to cycle L/C/R)`;
      alignBtn.onmousedown = (e) => e.preventDefault();
      alignBtn.onclick = (e) => {
        e.preventDefault();
        e.stopPropagation();
        const next: ColAlign = curAlign === 'left' ? 'center' : curAlign === 'center' ? 'right' : 'left';
        state.aligns[cIdx] = next;
        commitToDoc(true);
      };

      inner.appendChild(edit);
      inner.appendChild(alignBtn);
      th.appendChild(inner);
      htr.appendChild(th);
    });
    cellMatrix.push(headerCells);
    thead.appendChild(htr);
    table.appendChild(thead);

    // Body Rows
    const tbody = document.createElement('tbody');
    state.rows.forEach((r, rIdx) => {
      const tr = document.createElement('tr');
      const rowCells: HTMLElement[] = [];

      state.headers.forEach((_, cIdx) => {
        const td = document.createElement('td');
        const edit = document.createElement('div');
        edit.className = 'cm-table-cell-edit';
        edit.contentEditable = 'true';
        edit.spellcheck = false;
        edit.style.textAlign = state.aligns[cIdx] || 'left';
        edit.textContent = (r[cIdx] || '').replace(/\\\|/g, '|');
        edit.oninput = () => {
          state.rows[rIdx][cIdx] = edit.textContent || '';
          commitToDoc(false);
        };
        edit.onblur = () => {
          if (!state.isCommitting) queueMicrotask(() => commitToDoc(true));
        };
        attachCellKeyNav(edit, rIdx + 1, cIdx);
        rowCells.push(edit);
        td.appendChild(edit);
        tr.appendChild(td);
      });

      cellMatrix.push(rowCells);
      tbody.appendChild(tr);
    });
    table.appendChild(tbody);
    wrap.appendChild(table);

    return wrap;
  }

  // CRITICAL CodeMirror 6 hook: keep DOM & cell focus intact while user types inside any cell!
  updateDOM(dom: HTMLElement): boolean {
    const tblDom = dom as EditableTableDom;
    const st = tblDom.__nt01Table;
    if (!st) return false;

    const sameShape =
      st.renderedCols === this.headers.length &&
      st.renderedRows === this.rows.length &&
      st.renderedAligns === this.aligns.join(',');

    if (!sameShape) return false;

    st.from = this.startPos;
    st.to = this.endPos;

    if (dom.contains(document.activeElement)) {
      return true;
    }

    // Also keep DOM if content already matches
    if (
      JSON.stringify(st.headers) === JSON.stringify(this.headers) &&
      JSON.stringify(st.rows) === JSON.stringify(this.rows)
    ) {
      return true;
    }
    return false;
  }

  ignoreEvent() {
    return true;
  }
}

class FrontmatterPillWidget extends WidgetType {
  constructor(private startPos: number) {
    super();
  }
  eq(other: FrontmatterPillWidget) {
    return other.startPos === this.startPos;
  }
  toDOM(view: EditorView) {
    const btn = document.createElement('span');
    btn.className = 'cm-fm-pill';
    btn.textContent = 'PROPERTIES // CLICK TO EDIT';
    btn.onmousedown = (e) => {
      e.preventDefault();
      view.dispatch({ selection: { anchor: this.startPos } });
      view.focus();
    };
    return btn;
  }
  ignoreEvent() {
    return true;
  }
}

// StateField for BLOCK decorations (Collapsed Frontmatter, Inline Images & Multi-line Visual Tables).
// In CodeMirror 6, block decorations MUST come from a StateField (NOT a ViewPlugin) to avoid runtime exceptions!
function createBlockWidgetsField(ditherModeRef: React.MutableRefObject<DitherMode>) {
  const buildBlocks = (state: EditorState): DecorationSet => {
    try {
      const builder = new RangeSetBuilder<Decoration>();
      const doc = state.doc;
      const sel = state.selection.main;
      const selStartLine = doc.lineAt(sel.from).number;
      const selEndLine = doc.lineAt(sel.to).number;
      const lineStates = computeLineStates(doc);

      // 0. Collapse YAML frontmatter into a subtle 1-line pill when cursor is outside frontmatter
      if (doc.lines >= 3 && lineStates[0]?.inFm) {
        let fmEndLn = 1;
        while (fmEndLn + 1 <= doc.lines && lineStates[fmEndLn]?.inFm) {
          fmEndLn++;
        }
        const cursorInFm = selStartLine <= fmEndLn;
        if (!cursorInFm && doc.line(fmEndLn).text.trim() === '---') {
          builder.add(
            doc.line(1).from,
            doc.line(fmEndLn).to,
            Decoration.replace({
              widget: new FrontmatterPillWidget(doc.line(1).from),
              block: true,
            })
          );
        }
      }

      for (let ln = 1; ln <= doc.lines; ln++) {
        if (lineStates[ln - 1].inFence || lineStates[ln - 1].inFm) continue;
        const line = doc.line(ln);
        const text = line.text;

        // 1. Multi-line Markdown Table -> ALWAYS rendered as direct inline editable spreadsheet table in Live Preview!
        if (/^\s*\|.+\|\s*$/.test(text) && ln + 1 <= doc.lines && isTableSepLine(doc.line(ln + 1).text)) {
          const headers = parseTableCells(text);
          const aligns: ColAlign[] = parseTableCells(doc.line(ln + 1).text).map((c) =>
            c.startsWith(':') && c.endsWith(':') ? 'center' : c.endsWith(':') ? 'right' : 'left'
          );
          const rows: string[][] = [];
          let endLn = ln + 1;
          while (endLn + 1 <= doc.lines && /^\s*\|.+\|\s*$/.test(doc.line(endLn + 1).text)) {
            endLn++;
            rows.push(parseTableCells(doc.line(endLn).text));
          }
          if (rows.length === 0) rows.push(headers.map(() => ''));

          const endPos = doc.line(endLn).to;
          builder.add(
            line.from,
            endPos,
            Decoration.replace({
              widget: new VisualTableWidget(headers, aligns, rows, line.from, endPos),
              block: true,
            })
          );
          ln = endLn;
          continue;
        }

        // 2. Standalone Inline Markdown Image ![alt|w=...|align=...|mode=...](path)
        const soloImg = /^\s*!\[([^\]]*)\]\(([^)\n]+)\)\s*$/.exec(text);
        const cursorOnLine = selStartLine <= ln && selEndLine >= ln;
        if (soloImg) {
          const alt = soloImg[1];
          const src = soloImg[2].trim();
          const imgStart = line.from + text.indexOf('![');
          const imgEnd = imgStart + soloImg[0].trim().length;
          if (src) {
            if (!cursorOnLine) {
              builder.add(
                line.from,
                line.to,
                Decoration.replace({
                  widget: new InlineImageWidget(src, alt, ditherModeRef.current, imgStart, imgEnd),
                  block: true,
                })
              );
            } else {
              builder.add(
                line.to,
                line.to,
                Decoration.widget({
                  widget: new InlineImageWidget(src, alt, ditherModeRef.current, imgStart, imgEnd),
                  side: 1,
                  block: true,
                })
              );
            }
          }
          continue;
        }

        // Inline image mixed with other text on the same line
        const imgRe = /!\[([^\]]*)\]\(([^)\n]+)\)/g;
        let imgMatch: RegExpExecArray | null;
        while ((imgMatch = imgRe.exec(text)) !== null) {
          const alt = imgMatch[1];
          const src = imgMatch[2].trim();
          const imgStart = line.from + imgMatch.index;
          const imgEnd = imgStart + imgMatch[0].length;
          if (src) {
            builder.add(
              line.to,
              line.to,
              Decoration.widget({
                widget: new InlineImageWidget(src, alt, ditherModeRef.current, imgStart, imgEnd),
                side: 1,
                block: true,
              })
            );
          }
        }
      }

      return builder.finish();
    } catch {
      return Decoration.none;
    }
  };

  return StateField.define<DecorationSet>({
    create(state) {
      return buildBlocks(state);
    },
    update(decos, tr) {
      if (tr.docChanged || tr.selection) {
        return buildBlocks(tr.state);
      }
      return decos;
    },
    provide: (f) => EditorView.decorations.from(f),
  });
}

// ViewPlugin strictly for NON-BLOCK line & inline decorations (overlap-safe & guaranteed sorted)
function createLivePreviewPlugin(
  resolvedTitlesRef: React.MutableRefObject<Set<string>>,
  onOpenWikiRef: React.MutableRefObject<(target: string) => void>
) {
  return ViewPlugin.fromClass(
    class {
      decorations: DecorationSet;

      constructor(view: EditorView) {
        this.decorations = this.buildDecorations(view);
      }

      update(update: ViewUpdate) {
        if (update.docChanged || update.selectionSet || update.viewportChanged) {
          this.decorations = this.buildDecorations(update.view);
        }
      }

      buildDecorations(view: EditorView): DecorationSet {
        try {
          const builder = new RangeSetBuilder<Decoration>();
          const doc = view.state.doc;
          const activeLineNum = doc.lineAt(view.state.selection.main.head).number;
          const lineStates = computeLineStates(doc);

          for (let ln = 1; ln <= doc.lines; ln++) {
            const line = doc.line(ln);
            const text = line.text;
            const isCursorLine = ln === activeLineNum;
            const st = lineStates[ln - 1];

            if (st.inFm) {
              builder.add(line.from, line.from, Decoration.line({ class: 'cm-md-syntax' }));
              continue;
            }

            if (st.inFence) {
              builder.add(line.from, line.from, Decoration.line({ class: 'cm-md-code-line' }));
              continue;
            }

            // Emit at most one line decoration first (startSide = -1e9 -> must precede all inline decos at line.from)
            let lineClass = '';
            const hMatch = /^(#{1,3})\s+/.exec(text);
            const calloutMatch = /^>\s*\[!(NOTE|TIP|WARN|IMPORTANT|INFO|TOGGLE|QUOTE)\]\s*/i.exec(text);

            if (hMatch) {
              lineClass = `cm-md-h${hMatch[1].length}`;
            } else if (calloutMatch || /^>\s?/.test(text)) {
              lineClass = 'cm-md-callout-line';
            } else if (/^\s*\|.+\|\s*$/.test(text)) {
              lineClass = 'cm-md-table-line';
            }

            if (lineClass) {
              builder.add(line.from, line.from, Decoration.line({ class: lineClass }));
            }

            // Full-line horizontal rule replace (non-block inline span)
            if (!isCursorLine && /^\s*(?:---|___|\*\*\*)\s*$/.test(text) && line.to > line.from) {
              builder.add(line.from, line.to, Decoration.replace({ widget: new DividerWidget() }));
              continue;
            }

            // Collect non-overlapping inline decorations for this line
            const inlineOps: Array<{ from: number; to: number; deco: Decoration; priority: number }> = [];

            if (hMatch && !isCursorLine) {
              inlineOps.push({
                from: line.from,
                to: line.from + hMatch[0].length,
                deco: Decoration.replace({}),
                priority: 1,
              });
            }

            if (calloutMatch && !isCursorLine) {
              inlineOps.push({
                from: line.from,
                to: line.from + calloutMatch[0].length,
                deco: Decoration.replace({ widget: new CalloutBadgeWidget(calloutMatch[1]) }),
                priority: 1,
              });
            }

            // Interactive checklist
            const taskMatch = /^(\s*[-*]\s+)(\[[ xX]\])(\s*)/.exec(text);
            if (taskMatch) {
              const boxStart = line.from + taskMatch[1].length;
              const isChecked = taskMatch[2].toLowerCase() === '[x]';
              inlineOps.push({
                from: line.from,
                to: boxStart + 3,
                deco: Decoration.replace({ widget: new CheckboxWidget(isChecked, boxStart) }),
                priority: 1,
              });
              if (isChecked && boxStart + 3 < line.to) {
                inlineOps.push({
                  from: boxStart + 3,
                  to: line.to,
                  deco: Decoration.mark({ class: 'cm-md-task-done' }),
                  priority: 5,
                });
              }
            }

            if (!isCursorLine) {
              // Inline code first (highest priority so markers inside `...` are ignored)
              const codeRe = /`([^`]+)`/g;
              let cMatch: RegExpExecArray | null;
              while ((cMatch = codeRe.exec(text)) !== null) {
                const start = line.from + cMatch.index;
                const end = start + cMatch[0].length;
                inlineOps.push({ from: start, to: start + 1, deco: Decoration.replace({}), priority: 2 });
                inlineOps.push({
                  from: start + 1,
                  to: end - 1,
                  deco: Decoration.mark({ class: 'cm-md-inline-code' }),
                  priority: 2,
                });
                inlineOps.push({ from: end - 1, to: end, deco: Decoration.replace({}), priority: 2 });
              }

              // Wiki-links [[Target]] or [[Target|Alias]]
              const wikiRe = /\[\[([^\]|`[\n]+?)(?:\|([^\]\n]+))?\]\]/g;
              let wMatch: RegExpExecArray | null;
              while ((wMatch = wikiRe.exec(text)) !== null) {
                const start = line.from + wMatch.index;
                const end = start + wMatch[0].length;
                const target = wMatch[1].trim();
                const label = (wMatch[2] || target).trim();
                const isResolved = resolvedTitlesRef.current.has(target.toLowerCase());
                inlineOps.push({
                  from: start,
                  to: end,
                  deco: Decoration.replace({
                    widget: new WikiLinkWidget(target, label, isResolved, (t) => onOpenWikiRef.current(t)),
                  }),
                  priority: 3,
                });
              }

              // **Bold**
              const boldRe = /\*\*([^*]+)\*\*/g;
              let bMatch: RegExpExecArray | null;
              while ((bMatch = boldRe.exec(text)) !== null) {
                const start = line.from + bMatch.index;
                const end = start + bMatch[0].length;
                inlineOps.push({ from: start, to: start + 2, deco: Decoration.replace({}), priority: 4 });
                inlineOps.push({
                  from: start + 2,
                  to: end - 2,
                  deco: Decoration.mark({ class: 'cm-md-bold' }),
                  priority: 4,
                });
                inlineOps.push({ from: end - 2, to: end, deco: Decoration.replace({}), priority: 4 });
              }

              // *Italic* (single asterisk, non-bold)
              const italicRe = /(?<!\*)\*([^*\n]+?)\*(?!\*)/g;
              let iMatch: RegExpExecArray | null;
              while ((iMatch = italicRe.exec(text)) !== null) {
                const start = line.from + iMatch.index;
                const end = start + iMatch[0].length;
                inlineOps.push({ from: start, to: start + 1, deco: Decoration.replace({}), priority: 5 });
                inlineOps.push({
                  from: start + 1,
                  to: end - 1,
                  deco: Decoration.mark({ class: 'cm-md-italic' }),
                  priority: 5,
                });
                inlineOps.push({ from: end - 1, to: end, deco: Decoration.replace({}), priority: 5 });
              }

              // ~~Strikethrough~~
              const strikeRe = /~~([^~]+)~~/g;
              let sMatch: RegExpExecArray | null;
              while ((sMatch = strikeRe.exec(text)) !== null) {
                const start = line.from + sMatch.index;
                const end = start + sMatch[0].length;
                inlineOps.push({ from: start, to: start + 2, deco: Decoration.replace({}), priority: 4 });
                inlineOps.push({
                  from: start + 2,
                  to: end - 2,
                  deco: Decoration.mark({ class: 'cm-md-strike' }),
                  priority: 4,
                });
                inlineOps.push({ from: end - 2, to: end, deco: Decoration.replace({}), priority: 4 });
              }

              // ==Highlight==
              const hiRe = /==([^=]+)==/g;
              let hiMatch: RegExpExecArray | null;
              while ((hiMatch = hiRe.exec(text)) !== null) {
                const start = line.from + hiMatch.index;
                const end = start + hiMatch[0].length;
                inlineOps.push({ from: start, to: start + 2, deco: Decoration.replace({}), priority: 4 });
                inlineOps.push({
                  from: start + 2,
                  to: end - 2,
                  deco: Decoration.mark({ class: 'cm-md-highlight' }),
                  priority: 4,
                });
                inlineOps.push({ from: end - 2, to: end, deco: Decoration.replace({}), priority: 4 });
              }
            }

            // Inline #tags highlight
            const tagRe = /(?:^|[\s(])(#[a-zA-Z][a-zA-Z0-9_/-]{0,36})/g;
            let tMatch: RegExpExecArray | null;
            while ((tMatch = tagRe.exec(text)) !== null) {
              const offsetInMatch = tMatch[0].indexOf('#');
              const start = line.from + tMatch.index + offsetInMatch;
              const end = start + tMatch[1].length;
              if (!/^[0-9a-fA-F]{3,8}$/.test(tMatch[1].slice(1))) {
                inlineOps.push({
                  from: start,
                  to: end,
                  deco: Decoration.mark({ class: 'cm-inline-tag' }),
                  priority: 5,
                });
              }
            }

            // Sort strictly by from asc, then priority asc, then to asc, and skip overlapping ranges cleanly
            inlineOps.sort((a, b) => a.from - b.from || a.priority - b.priority || a.to - b.to);
            let cursorEnd = line.from;
            for (const op of inlineOps) {
              if (op.to <= op.from) continue;
              if (op.from < cursorEnd) continue; // strictly non-overlapping -> NEVER violates RangeSetBuilder order!
              builder.add(op.from, op.to, op.deco);
              cursorEnd = op.to;
            }
          }

          return builder.finish();
        } catch {
          return Decoration.none;
        }
      }
    },
    {
      decorations: (v) => v.decorations,
    }
  );
}

export const HybridEditor: React.FC<HybridEditorProps> = ({
  note,
  allNotes,
  editorMode,
  defaultDitherMode,
  grammarIssues,
  jumpToLineRequest,
  selectRangeRequest,
  applyFixRequest,
  onChangeContent,
  onRenameNote,
  onOpenWikiLink,
  onClickTag,
  onCursorChange,
}) => {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const viewRef = useRef<EditorView | null>(null);
  const [titleDraft, setTitleDraft] = useState(note.title);
  const [tableModalOpen, setTableModalOpen] = useState(false);

  const [popup, setPopup] = useState<{
    kind: 'slash' | 'wiki';
    from: number;
    to: number;
    query: string;
    x: number;
    y: number;
    selectedIdx: number;
  } | null>(null);

  const popupRef = useRef(popup);
  popupRef.current = popup;

  const onChangeRef = useRef(onChangeContent);
  onChangeRef.current = onChangeContent;
  const onOpenWikiRef = useRef(onOpenWikiLink);
  onOpenWikiRef.current = onOpenWikiLink;
  const onCursorRef = useRef(onCursorChange);
  onCursorRef.current = onCursorChange;
  const ditherModeRef = useRef<DitherMode>(defaultDitherMode);
  ditherModeRef.current = defaultDitherMode;

  const resolvedTitleSet = useMemo(() => {
    const s = new Set<string>();
    for (const n of allNotes) {
      s.add(n.title.toLowerCase());
      s.add(n.path.replace(/\.(md|docx)$/i, '').toLowerCase());
      const base = n.path.split('/').pop()?.replace(/\.(md|docx)$/i, '').toLowerCase();
      if (base) s.add(base);
    }
    return s;
  }, [allNotes]);
  const resolvedTitlesRef = useRef(resolvedTitleSet);
  resolvedTitlesRef.current = resolvedTitleSet;

  useEffect(() => {
    setTitleDraft(note.title);
  }, [note.path, note.title]);

  const filteredSlashItems = useMemo(() => {
    if (!popup || popup.kind !== 'slash') return [];
    const q = popup.query.toLowerCase();
    return SLASH_COMMANDS.filter((c) => !q || c.label.toLowerCase().includes(q) || c.id.includes(q));
  }, [popup]);

  const filteredWikiItems = useMemo(() => {
    if (!popup || popup.kind !== 'wiki') return [];
    const q = popup.query.toLowerCase();
    return allNotes
      .filter((n) => !q || n.title.toLowerCase().includes(q) || n.path.toLowerCase().includes(q))
      .slice(0, 12);
  }, [popup, allNotes]);

  const applySlashSelection = async (item: SlashItem) => {
    const view = viewRef.current;
    const p = popupRef.current;
    if (!view || !p) return;
    setPopup(null);

    if (item.insert === 'OPEN_TABLE_BUILDER') {
      view.dispatch({ changes: { from: p.from, to: p.to, insert: '' } });
      setTableModalOpen(true);
      return;
    }

    if (item.insert === 'PICK_IMAGE') {
      try {
        const picked = await window.nt01.vault.pickImageAsset();
        if (picked && viewRef.current) {
          viewRef.current.dispatch({
            changes: { from: p.from, to: p.to, insert: `![image](${picked.relativePath})\n` },
          });
        } else if (viewRef.current) {
          viewRef.current.dispatch({ changes: { from: p.from, to: p.to, insert: '' } });
        }
        viewRef.current?.focus();
      } catch (err) {
        console.error('Pick image failed:', err);
      }
      return;
    }

    let textToInsert = item.insert;
    if (item.insert === 'DATE_NOW') {
      textToInsert = new Date().toISOString().slice(0, 10);
    } else if (item.insert === 'TIME_NOW') {
      textToInsert = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    }

    view.dispatch({
      changes: { from: p.from, to: p.to, insert: textToInsert },
      selection: { anchor: p.from + textToInsert.length },
    });
    view.focus();
  };

  const applyWikiSelection = (title: string) => {
    const view = viewRef.current;
    const p = popupRef.current;
    if (!view || !p) return;
    setPopup(null);
    const inserted = `[[${title}]]`;
    view.dispatch({
      changes: { from: p.from, to: p.to, insert: inserted },
      selection: { anchor: p.from + inserted.length },
    });
    view.focus();
  };

  useEffect(() => {
    if (!hostRef.current) return;

    const extensions = [
      history(),
      search({ top: false }),
      markdown(),
      grammarUnderlineField,
      EditorView.lineWrapping,
      keymap.of([
        {
          key: 'Enter',
          run: (view) => {
            if (popupRef.current) return false;
            const sel = view.state.selection.main;
            if (!sel.empty) return false;
            const line = view.state.doc.lineAt(sel.head);
            const text = line.text;
            // Only apply smart list continuation when cursor is at/after the list prefix
            const taskM = /^(\s*[-*]\s+)\[[ xX]\]\s+(.*)$/.exec(text);
            if (taskM) {
              if (!taskM[2].trim()) {
                view.dispatch({ changes: { from: line.from, to: line.to, insert: '' } });
                return true;
              }
              const ins = `\n${taskM[1]}[ ] `;
              view.dispatch({ changes: { from: sel.head, to: sel.head, insert: ins }, selection: { anchor: sel.head + ins.length } });
              return true;
            }
            const bulletM = /^(\s*[-*]\s+)(.*)$/.exec(text);
            if (bulletM && !/^(\s*[-*]\s+)\[[ xX]\]/.test(text)) {
              if (!bulletM[2].trim()) {
                view.dispatch({ changes: { from: line.from, to: line.to, insert: '' } });
                return true;
              }
              const ins = `\n${bulletM[1]}`;
              view.dispatch({ changes: { from: sel.head, to: sel.head, insert: ins }, selection: { anchor: sel.head + ins.length } });
              return true;
            }
            const numM = /^(\s*)(\d+)\.\s+(.*)$/.exec(text);
            if (numM) {
              if (!numM[3].trim()) {
                view.dispatch({ changes: { from: line.from, to: line.to, insert: '' } });
                return true;
              }
              const nextNum = Number(numM[2]) + 1;
              const ins = `\n${numM[1]}${nextNum}. `;
              view.dispatch({ changes: { from: sel.head, to: sel.head, insert: ins }, selection: { anchor: sel.head + ins.length } });
              return true;
            }
            return false;
          },
        },
        {
          key: 'ArrowDown',
          run: () => {
            if (!popupRef.current) return false;
            setPopup((prev) => (prev ? { ...prev, selectedIdx: prev.selectedIdx + 1 } : null));
            return true;
          },
        },
        {
          key: 'ArrowUp',
          run: () => {
            if (!popupRef.current) return false;
            setPopup((prev) => (prev ? { ...prev, selectedIdx: Math.max(0, prev.selectedIdx - 1) } : null));
            return true;
          },
        },
        {
          key: 'Escape',
          run: () => {
            if (!popupRef.current) return false;
            setPopup(null);
            return true;
          },
        },
        indentWithTab,
        ...searchKeymap,
        ...defaultKeymap,
        ...historyKeymap,
      ]),
      EditorView.updateListener.of((update) => {
        const pos = update.state.selection.main.head;
        const line = update.state.doc.lineAt(pos);
        onCursorRef.current(line.number, pos - line.from + 1);

        if (update.docChanged) {
          onChangeRef.current(update.state.doc.toString());
        }

        if (update.docChanged || update.selectionSet) {
          const beforeCursor = line.text.slice(0, pos - line.from);
          const wikiMatch = /\[\[([^\]\n]*)$/.exec(beforeCursor);
          const slashMatch = /(?:^|\s)\/([a-zA-Z0-9_-]*)$/.exec(beforeCursor);
          const coords = update.view.coordsAtPos(pos);

          if (wikiMatch && coords) {
            const from = pos - wikiMatch[0].length;
            setPopup({
              kind: 'wiki',
              from,
              to: pos,
              query: wikiMatch[1],
              x: Math.min(coords.left, window.innerWidth - 280),
              y: Math.min(coords.bottom + 4, window.innerHeight - 250),
              selectedIdx: 0,
            });
          } else if (slashMatch && coords) {
            const slashLen = slashMatch[1].length + 1;
            const from = pos - slashLen;
            setPopup({
              kind: 'slash',
              from,
              to: pos,
              query: slashMatch[1],
              x: Math.min(coords.left, window.innerWidth - 280),
              y: Math.min(coords.bottom + 4, window.innerHeight - 250),
              selectedIdx: 0,
            });
          } else if (popupRef.current) {
            setPopup(null);
          }
        }
      }),
      EditorView.domEventHandlers({
        keydown: (e) => {
          const p = popupRef.current;
          if (p && e.key === 'Enter') {
            e.preventDefault();
            if (p.kind === 'slash') {
              const q = p.query.toLowerCase();
              const list = SLASH_COMMANDS.filter((c) => !q || c.label.toLowerCase().includes(q) || c.id.includes(q));
              const chosen = list[p.selectedIdx % Math.max(1, list.length)];
              if (chosen) void applySlashSelection(chosen);
            } else {
              const q = p.query.toLowerCase();
              const list = allNotes.filter(
                (n) => !q || n.title.toLowerCase().includes(q) || n.path.toLowerCase().includes(q)
              );
              const chosen = list[p.selectedIdx % Math.max(1, list.length)];
              if (chosen) applyWikiSelection(chosen.title);
              else if (p.query.trim()) applyWikiSelection(p.query.trim());
            }
            return true;
          }
          return false;
        },
        paste: (e, view) => {
          const items = e.clipboardData?.items;
          if (!items) return false;
          for (const item of Array.from(items)) {
            if (item.type.startsWith('image/')) {
              e.preventDefault();
              const file = item.getAsFile();
              if (!file) return true;
              const reader = new FileReader();
              reader.onload = async () => {
                try {
                  const res = String(reader.result || '');
                  const base64 = res.split(',')[1];
                  if (!base64) return;
                  const saved = await window.nt01.vault.saveAssetFromBuffer(file.name || 'paste.png', base64);
                  if (!viewRef.current) return;
                  const pos = viewRef.current.state.selection.main.head;
                  viewRef.current.dispatch({
                    changes: { from: pos, to: pos, insert: `\n![pasted-image](${saved.relativePath})\n` },
                  });
                } catch (err) {
                  console.error('Paste image failed:', err);
                }
              };
              reader.readAsDataURL(file);
              return true;
            }
          }
          return false;
        },
      }),
    ];

    if (editorMode === 'live') {
      extensions.push(createBlockWidgetsField(ditherModeRef));
      extensions.push(createLivePreviewPlugin(resolvedTitlesRef, onOpenWikiRef));
    }

    // Place initial cursor cleanly after YAML frontmatter so Properties pill starts collapsed
    const initLines = note.content.split(/\r?\n/);
    let initialAnchor = 0;
    if (initLines[0]?.trim() === '---') {
      let fmEnd = -1;
      for (let i = 1; i < Math.min(initLines.length, 40); i++) {
        if (initLines[i].trim() === '---') {
          fmEnd = i;
          break;
        }
      }
      if (fmEnd > 0 && fmEnd + 1 < initLines.length) {
        let offset = 0;
        for (let i = 0; i <= fmEnd; i++) {
          offset += initLines[i].length + 1;
        }
        if (offset < note.content.length) {
          initialAnchor = offset;
        }
      }
    }

    const state = EditorState.create({
      doc: note.content,
      selection: { anchor: initialAnchor },
      extensions,
    });

    const view = new EditorView({
      state,
      parent: hostRef.current,
    });

    viewRef.current = view;

    return () => {
      view.destroy();
      viewRef.current = null;
    };
  }, [note.path, editorMode]);

  // Sync grammar/IELTS inline pixel underlines whenever check results update
  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    view.dispatch({ effects: setGrammarIssuesEffect.of(grammarIssues) });
  }, [grammarIssues, note.path, editorMode]);

  // Select & scroll to a flagged grammar span when user clicks an issue card
  useEffect(() => {
    if (!selectRangeRequest || !viewRef.current) return;
    const view = viewRef.current;
    const docLen = view.state.doc.length;
    const from = Math.max(0, Math.min(selectRangeRequest.from, docLen));
    const to = Math.max(from, Math.min(selectRangeRequest.to, docLen));
    view.dispatch({
      selection: { anchor: from, head: to },
      effects: EditorView.scrollIntoView(from, { y: 'center' }),
    });
    view.focus();
  }, [selectRangeRequest]);

  // Apply 1-click grammar/IELTS suggestion cleanly at exact character span
  useEffect(() => {
    if (!applyFixRequest || !viewRef.current) return;
    const view = viewRef.current;
    const docLen = view.state.doc.length;
    const from = Math.max(0, Math.min(applyFixRequest.from, docLen));
    const to = Math.max(from, Math.min(applyFixRequest.to, docLen));
    view.dispatch({
      changes: { from, to, insert: applyFixRequest.replacement },
      selection: { anchor: from + applyFixRequest.replacement.length },
      effects: EditorView.scrollIntoView(from, { y: 'center' }),
    });
    view.focus();
  }, [applyFixRequest]);

  useEffect(() => {
    if (!jumpToLineRequest || !viewRef.current) return;
    const view = viewRef.current;
    const ln = Math.min(Math.max(1, jumpToLineRequest.line), view.state.doc.lines);
    const lineInfo = view.state.doc.line(ln);
    view.dispatch({
      selection: { anchor: lineInfo.from },
      effects: EditorView.scrollIntoView(lineInfo.from, { y: 'center' }),
    });
    view.focus();
  }, [jumpToLineRequest]);

  const insertSnippet = (before: string, after = '') => {
    const view = viewRef.current;
    if (!view) return;
    const { from, to } = view.state.selection.main;
    const selected = view.state.doc.sliceString(from, to);
    const replacement = `${before}${selected}${after}`;
    view.dispatch({
      changes: { from, to, insert: replacement },
      selection: { anchor: from + before.length + selected.length },
    });
    view.focus();
  };

  const insertLinePrefix = (prefix: string) => {
    const view = viewRef.current;
    if (!view) return;
    const line = view.state.doc.lineAt(view.state.selection.main.head);
    view.dispatch({
      changes: { from: line.from, to: line.from, insert: prefix },
    });
    view.focus();
  };

  const handleInsertImage = async () => {
    try {
      const picked = await window.nt01.vault.pickImageAsset();
      if (!picked || !viewRef.current) return;
      const pos = viewRef.current.state.selection.main.head;
      viewRef.current.dispatch({
        changes: { from: pos, to: pos, insert: `\n![image](${picked.relativePath})\n` },
      });
      viewRef.current.focus();
    } catch (err) {
      console.error('Insert image error:', err);
    }
  };

  const handleSetCover = async () => {
    if (note.format === 'docx') return;
    try {
      const picked = await window.nt01.vault.pickImageAsset();
      if (!picked || !viewRef.current) return;
      const docText = viewRef.current.state.doc.toString();
      const lines = docText.split(/\r?\n/);
      let nextDoc: string;
      if (lines[0]?.trim() === '---') {
        const endIdx = lines.slice(1, 40).findIndex((l) => l.trim() === '---') + 1;
        if (endIdx > 0) {
          const fmLines = lines.slice(1, endIdx).filter((l) => !/^cover:/i.test(l.trim()));
          fmLines.push(`cover: ${picked.relativePath}`);
          nextDoc = ['---', ...fmLines, '---', ...lines.slice(endIdx + 1)].join('\n');
        } else {
          nextDoc = `---\ncover: ${picked.relativePath}\n---\n\n${docText}`;
        }
      } else {
        nextDoc = `---\ncover: ${picked.relativePath}\n---\n\n${docText}`;
      }
      viewRef.current.dispatch({
        changes: { from: 0, to: docText.length, insert: nextDoc },
      });
    } catch (err) {
      console.error('Set cover error:', err);
    }
  };

  const handleTitleBlur = () => {
    const trimmed = titleDraft.trim();
    if (trimmed && trimmed !== note.title) {
      void onRenameNote(trimmed);
    } else {
      setTitleDraft(note.title);
    }
  };

  const readMins = Math.max(1, Math.ceil(note.wordCount / 200));

  return (
    <div className="editor-sheet">
      <div className="note-header-area">
        {note.cover && <HardwareImage src={note.cover} alt={note.title} defaultMode={defaultDitherMode} isCover />}

        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          <input
            className="note-title-input"
            value={titleDraft}
            onChange={(e) => setTitleDraft(e.target.value)}
            onBlur={handleTitleBlur}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.currentTarget.blur();
              }
            }}
            placeholder="UNTITLED NOTE"
          />
          {note.format === 'docx' && <span className="note-format-badge">.DOCX</span>}
          {note.format === 'md' && (
            <button
              type="button"
              className="hw-btn hw-btn--sm"
              onClick={() => void handleSetCover()}
              title="Set or replace cover image (supports RAW / BAYER / ATKINSON LCD dithering)"
            >
              <PixelIcon name="image" />
              <span>{note.cover ? 'COVER' : '+COVER'}</span>
            </button>
          )}
        </div>

        <div className="note-meta-row">
          <span>UPD {new Date(note.updatedAt).toLocaleString([], { dateStyle: 'short', timeStyle: 'short' })}</span>
          <span>•</span>
          <span>{note.wordCount} WORDS</span>
          <span>•</span>
          <span>{readMins} MIN READ</span>
          {note.tags.length > 0 && <span>•</span>}
          {note.tags.map((t) => (
            <button key={t} type="button" className="note-tag-chip" onClick={() => onClickTag(t)}>
              #{t}
            </button>
          ))}
        </div>
      </div>

      <div className="editor-format-bar">
        <button type="button" className="fmt-btn" onClick={() => insertLinePrefix('# ')} title="Heading 1">
          <PixelIcon name="heading" />
          <span>H1</span>
        </button>
        <button type="button" className="fmt-btn" onClick={() => insertLinePrefix('## ')} title="Heading 2">
          <span>H2</span>
        </button>
        <div className="fmt-sep" />
        <button type="button" className="fmt-btn" onClick={() => insertSnippet('**', '**')} title="Bold">
          <PixelIcon name="bold" />
        </button>
        <button type="button" className="fmt-btn" onClick={() => insertSnippet('*', '*')} title="Italic">
          <PixelIcon name="italic" />
        </button>
        <button type="button" className="fmt-btn" onClick={() => insertSnippet('~~', '~~')} title="Strikethrough">
          <PixelIcon name="strike" />
        </button>
        <button type="button" className="fmt-btn" onClick={() => insertSnippet('==', '==')} title="Highlight">
          <PixelIcon name="highlight" />
        </button>
        <div className="fmt-sep" />
        <button type="button" className="fmt-btn" onClick={() => insertLinePrefix('- ')} title="Bullet List">
          <PixelIcon name="list-bullet" />
        </button>
        <button type="button" className="fmt-btn" onClick={() => insertLinePrefix('1. ')} title="Numbered List">
          <PixelIcon name="list-num" />
        </button>
        <button type="button" className="fmt-btn" onClick={() => insertLinePrefix('- [ ] ')} title="Checklist">
          <PixelIcon name="checklist" />
          <span>CHK</span>
        </button>
        <div className="fmt-sep" />
        <button type="button" className="fmt-btn" onClick={() => insertLinePrefix('> [!NOTE] ')} title="Callout Box">
          <PixelIcon name="callout" />
          <span>NOTE</span>
        </button>
        <button type="button" className="fmt-btn" onClick={() => insertSnippet('```ts\n', '\n```')} title="Code Block">
          <PixelIcon name="code" />
          <span>CODE</span>
        </button>
        <button type="button" className="fmt-btn" onClick={() => setTableModalOpen(true)} title="Visual Table Builder">
          <PixelIcon name="table" />
          <span>TBL</span>
        </button>
        <button type="button" className="fmt-btn" onClick={() => insertSnippet('\n---\n')} title="Divider">
          <PixelIcon name="divider" />
        </button>
        <button type="button" className="fmt-btn" onClick={() => void handleInsertImage()} title="Insert Image">
          <PixelIcon name="image" />
          <span>IMG</span>
        </button>
        <button type="button" className="fmt-btn" onClick={() => insertSnippet('[[', ']]')} title="Insert Wiki-Link">
          <PixelIcon name="link" />
          <span>[[ ]]</span>
        </button>
      </div>

      <div className="cm-host" ref={hostRef} />

      <TableBuilderModal
        open={tableModalOpen}
        onClose={() => setTableModalOpen(false)}
        onInsert={(mdTable) => insertSnippet(mdTable)}
      />

      {popup && (
        <div className="editor-popup-menu" style={{ left: `${popup.x}px`, top: `${popup.y}px` }}>
          <div className="editor-popup-inner">
            <div className="editor-popup-header">
              {popup.kind === 'slash' ? 'SLASH COMMAND // INSERT BLOCK' : 'WIKI-LINK // LINK TO NOTE'}
            </div>

            {popup.kind === 'slash' ? (
              filteredSlashItems.length === 0 ? (
                <div style={{ padding: '8px', fontSize: '10px', fontFamily: 'var(--font-chrome)' }}>NO MATCH</div>
              ) : (
                filteredSlashItems.map((item, i) => {
                  const sel = i === popup.selectedIdx % filteredSlashItems.length;
                  return (
                    <div
                      key={item.id}
                      className={`editor-popup-item ${sel ? 'is-selected' : ''}`}
                      onMouseDown={(e) => {
                        e.preventDefault();
                        void applySlashSelection(item);
                      }}
                    >
                      <span>{item.label}</span>
                      <span className="editor-popup-hint">{item.hint}</span>
                    </div>
                  );
                })
              )
            ) : filteredWikiItems.length === 0 ? (
              <div
                className="editor-popup-item is-selected"
                onMouseDown={(e) => {
                  e.preventDefault();
                  if (popup.query.trim()) applyWikiSelection(popup.query.trim());
                }}
              >
                <span>+ Link new "{popup.query || 'Note'}"</span>
                <span className="editor-popup-hint">NEW</span>
              </div>
            ) : (
              filteredWikiItems.map((n, i) => {
                const sel = i === popup.selectedIdx % filteredWikiItems.length;
                return (
                  <div
                    key={n.path}
                    className={`editor-popup-item ${sel ? 'is-selected' : ''}`}
                    onMouseDown={(e) => {
                      e.preventDefault();
                      applyWikiSelection(n.title);
                    }}
                  >
                    <span>{n.title}</span>
                    <span className="editor-popup-hint">{n.folder || 'root'}</span>
                  </div>
                );
              })
            )}
          </div>
        </div>
      )}
    </div>
  );
};
