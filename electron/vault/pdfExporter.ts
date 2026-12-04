import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { BrowserWindow } from 'electron';
import { PdfTheme } from '../../shared/types';

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function resolveLocalImageDataUri(rawSrc: string, vaultRootPath: string): string | null {
  if (/^(https?:|data:)/i.test(rawSrc.trim())) return rawSrc.trim();
  const clean = rawSrc.trim().replace(/\\/g, '/').replace(/^\.\//, '').replace(/^\/+/, '');
  const abs = path.resolve(vaultRootPath, clean);
  if (!fs.existsSync(abs)) return null;
  const ext = path.extname(abs).toLowerCase().replace('.', '');
  const mime =
    ext === 'jpg' || ext === 'jpeg'
      ? 'image/jpeg'
      : ext === 'gif'
        ? 'image/gif'
        : ext === 'webp'
          ? 'image/webp'
          : 'image/png';
  const b64 = fs.readFileSync(abs).toString('base64');
  return `data:${mime};base64,${b64}`;
}

function renderInlineHtml(text: string): string {
  let out = escapeHtml(text);
  // Inline code first (protect content)
  const codeSlots: string[] = [];
  out = out.replace(/`([^`]+)`/g, (_m, code) => {
    const idx = codeSlots.length;
    codeSlots.push(`<code>${code}</code>`);
    return `\u0000CODE${idx}\u0000`;
  });

  out = out.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
  out = out.replace(/\*([^*]+)\*/g, '<em>$1</em>');
  out = out.replace(/~~([^~]+)~~/g, '<del>$1</del>');
  out = out.replace(/==([^=]+)==/g, '<mark>$1</mark>');
  out = out.replace(/\[\[([^\]|]+?)(?:\|([^\]]+))?\]\]/g, (_m, target, alias) => {
    return `<span class="wikilink">${alias || target}</span>`;
  });
  out = out.replace(/(^|[\s(])(#[a-zA-Z][a-zA-Z0-9_/-]{0,36})/g, '$1<span class="tag">$2</span>');

  out = out.replace(/\u0000CODE(\d+)\u0000/g, (_m, i) => codeSlots[Number(i)]);
  return out;
}

function parseTableCells(line: string): string[] {
  return line
    .trim()
    .replace(/^\|/, '')
    .replace(/\|$/, '')
    .split('|')
    .map((c) => c.trim());
}

function isTableSep(line: string): boolean {
  return /^\|?(\s*:?-{3,}:?\s*\|)+\s*:?-{3,}:?\s*\|?$/.test(line.trim());
}

export function markdownToPrintHtml(
  title: string,
  markdown: string,
  vaultRootPath: string,
  theme: PdfTheme
): string {
  const rawLines = markdown.split(/\r?\n/);
  let startIdx = 0;
  let coverSrc: string | undefined;

  if (rawLines[0]?.trim() === '---') {
    for (let i = 1; i < Math.min(rawLines.length, 40); i++) {
      const cMatch = /^cover:\s*(.+)$/i.exec(rawLines[i].trim());
      if (cMatch) coverSrc = cMatch[1].trim().replace(/^["']|["']$/g, '');
      if (rawLines[i].trim() === '---') {
        startIdx = i + 1;
        break;
      }
    }
  }

  const lines = rawLines.slice(startIdx);
  const bodyParts: string[] = [];

  if (coverSrc) {
    const uri = resolveLocalImageDataUri(coverSrc, vaultRootPath);
    if (uri) {
      bodyParts.push(`<div class="cover-wrap"><img src="${uri}" alt="Cover" /></div>`);
    }
  }

  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    const trimmed = line.trim();

    // Fenced code block
    if (/^```/.test(trimmed)) {
      const lang = trimmed.slice(3).trim();
      const codeLines: string[] = [];
      i++;
      while (i < lines.length && !/^```/.test(lines[i].trim())) {
        codeLines.push(lines[i]);
        i++;
      }
      i++;
      bodyParts.push(
        `<div class="code-block">${lang ? `<div class="code-lang">${escapeHtml(lang.toUpperCase())}</div>` : ''}<pre><code>${escapeHtml(
          codeLines.join('\n')
        )}</code></pre></div>`
      );
      continue;
    }

    // Markdown table
    if (/^\s*\|.+\|\s*$/.test(line) && i + 1 < lines.length && isTableSep(lines[i + 1])) {
      const headers = parseTableCells(line);
      const aligns = parseTableCells(lines[i + 1]).map((c) =>
        c.startsWith(':') && c.endsWith(':') ? 'center' : c.endsWith(':') ? 'right' : 'left'
      );
      const rows: string[][] = [];
      i += 2;
      while (i < lines.length && /^\s*\|.+\|\s*$/.test(lines[i])) {
        rows.push(parseTableCells(lines[i]));
        i++;
      }

      const ths = headers
        .map((h, idx) => `<th style="text-align:${aligns[idx] || 'left'}">${renderInlineHtml(h)}</th>`)
        .join('');
      const trs = rows
        .map(
          (r) =>
            `<tr>${headers
              .map((_, idx) => `<td style="text-align:${aligns[idx] || 'left'}">${renderInlineHtml(r[idx] || '')}</td>`)
              .join('')}</tr>`
        )
        .join('');
      bodyParts.push(`<table><thead><tr>${ths}</tr></thead><tbody>${trs}</tbody></table>`);
      continue;
    }

    // Horizontal rule
    if (/^\s*(?:---|___|\*\*\*)\s*$/.test(trimmed)) {
      bodyParts.push('<hr />');
      i++;
      continue;
    }

    // Headings
    const hMatch = /^(#{1,3})\s+(.+)$/.exec(trimmed);
    if (hMatch) {
      const lvl = hMatch[1].length;
      bodyParts.push(`<h${lvl}>${renderInlineHtml(hMatch[2])}</h${lvl}>`);
      i++;
      continue;
    }

    // Image (supports extended alt syntax: ![Caption|w=60%|align=center|mode=raw](path))
    const imgMatch = /^!\[([^\]]*)\]\(([^)]+)\)$/.exec(trimmed);
    if (imgMatch) {
      const uri = resolveLocalImageDataUri(imgMatch[2], vaultRootPath);
      if (uri) {
        const metaParts = imgMatch[1].split('|');
        const caption = (metaParts[0] || '').trim();
        let widthPct = 85;
        let align = 'center';
        for (let m = 1; m < metaParts.length; m++) {
          const tok = metaParts[m].trim().toLowerCase();
          const wm = /^(?:w=)?(\d{2,3})%?$/.exec(tok);
          if (wm) widthPct = Math.max(20, Math.min(100, Number(wm[1])));
          const am = /^align=(left|center|right|full)$/.exec(tok);
          if (am) align = am[1] === 'full' ? 'center' : am[1];
          if (tok === 'full') {
            widthPct = 100;
            align = 'center';
          }
        }
        bodyParts.push(
          `<figure style="text-align:${align};"><img src="${uri}" alt="${escapeHtml(
            caption
          )}" style="width:${widthPct}%;max-height:none;" />${
            caption && caption !== 'image' && caption !== 'pasted-image'
              ? `<figcaption>${escapeHtml(caption)}</figcaption>`
              : ''
          }</figure>`
        );
      }
      i++;
      continue;
    }

    // Checklist group
    if (/^[-*]\s+\[([ xX])\]\s+/.test(trimmed)) {
      const items: string[] = [];
      while (i < lines.length && /^[-*]\s+\[([ xX])\]\s+/.test(lines[i].trim())) {
        const m = /^[-*]\s+\[([ xX])\]\s+(.*)$/.exec(lines[i].trim())!;
        const checked = m[1].toLowerCase() === 'x';
        items.push(
          `<li class="task ${checked ? 'done' : ''}"><span class="chk">${checked ? '✓' : ''}</span><span>${renderInlineHtml(
            m[2]
          )}</span></li>`
        );
        i++;
      }
      bodyParts.push(`<ul class="task-list">${items.join('')}</ul>`);
      continue;
    }

    // Bullet list
    if (/^[-*]\s+/.test(trimmed)) {
      const items: string[] = [];
      while (i < lines.length && /^[-*]\s+/.test(lines[i].trim()) && !/^[-*]\s+\[[ xX]\]/.test(lines[i].trim())) {
        items.push(`<li>${renderInlineHtml(lines[i].trim().slice(2))}</li>`);
        i++;
      }
      bodyParts.push(`<ul>${items.join('')}</ul>`);
      continue;
    }

    // Numbered list
    if (/^\d+\.\s+/.test(trimmed)) {
      const items: string[] = [];
      while (i < lines.length && /^\d+\.\s+/.test(lines[i].trim())) {
        items.push(`<li>${renderInlineHtml(lines[i].trim().replace(/^\d+\.\s+/, ''))}</li>`);
        i++;
      }
      bodyParts.push(`<ol>${items.join('')}</ol>`);
      continue;
    }

    // Callout / blockquote
    if (trimmed.startsWith('>')) {
      const qLines: string[] = [];
      let badge = '';
      while (i < lines.length && lines[i].trim().startsWith('>')) {
        const l = lines[i].trim().replace(/^>\s?/, '');
        const bm = /^\[!(NOTE|TIP|WARN|IMPORTANT|INFO|TOGGLE|QUOTE)\]\s*(.*)$/i.exec(l);
        if (bm && qLines.length === 0) {
          badge = bm[1].toUpperCase();
          if (bm[2]) qLines.push(bm[2]);
        } else {
          qLines.push(l);
        }
        i++;
      }
      bodyParts.push(
        `<blockquote class="${badge ? 'callout' : ''}">${badge ? `<span class="badge">${badge}</span> ` : ''}${qLines
          .map(renderInlineHtml)
          .join('<br />')}</blockquote>`
      );
      continue;
    }

    if (!trimmed) {
      i++;
      continue;
    }

    bodyParts.push(`<p>${renderInlineHtml(line)}</p>`);
    i++;
  }

  const isEink = theme === 'eink';
  const bg = isEink ? '#F4F0E6' : '#FFFFFF';
  const subtle = isEink ? '#EAE4D6' : '#F5F4F0';
  const ink = '#24211E';
  const rule = isEink ? '#CFC8B8' : '#D4D0C8';
  const accent = '#E05A2B';

  return `<!doctype html>
<html>
<head>
<meta charset="utf-8" />
<title>${escapeHtml(title)}</title>
<style>
  @page { size: A4; margin: 18mm 16mm; }
  * { box-sizing: border-box; }
  body {
    margin: 0;
    background: ${bg};
    color: ${ink};
    font-family: "IBM Plex Mono", "Consolas", "Segoe UI", monospace;
    font-size: 11pt;
    line-height: 1.65;
  }
  .doc-header {
    display: flex;
    justify-content: space-between;
    align-items: center;
    border-bottom: 2px solid ${ink};
    padding-bottom: 8px;
    margin-bottom: 18px;
    font-size: 8.5pt;
    letter-spacing: 0.06em;
    color: #6B655B;
    text-transform: uppercase;
  }
  .cover-wrap { border: 2px solid ${ink}; margin-bottom: 16px; overflow: hidden; }
  .cover-wrap img { display: block; width: 100%; max-height: 190px; object-fit: cover; }
  h1 { font-size: 18pt; border-bottom: 2px solid ${ink}; padding-bottom: 4px; margin: 18px 0 10px; }
  h2 { font-size: 14pt; border-bottom: 2px solid ${rule}; padding-bottom: 3px; margin: 16px 0 8px; }
  h3 { font-size: 11.5pt; color: #4C5941; margin: 14px 0 6px; }
  p { margin: 8px 0; }
  code { background: ${subtle}; border: 1px solid ${rule}; padding: 1px 4px; font-size: 9.5pt; }
  .code-block { background: ${subtle}; border: 2px solid ${ink}; border-left: 5px solid ${ink}; margin: 12px 0; page-break-inside: avoid; }
  .code-lang { background: ${ink}; color: #F4F0E6; font-size: 8pt; padding: 2px 8px; display: inline-block; }
  pre { margin: 0; padding: 10px 12px; overflow-x: auto; font-size: 9.5pt; line-height: 1.5; }
  pre code { background: none; border: none; padding: 0; }
  blockquote {
    margin: 12px 0;
    padding: 8px 12px;
    background: ${subtle};
    border-left: 4px solid ${accent};
    page-break-inside: avoid;
  }
  .badge {
    display: inline-block;
    background: ${accent};
    color: #F4F0E6;
    font-weight: 700;
    font-size: 8.5pt;
    padding: 1px 6px;
    margin-right: 4px;
  }
  mark { background: #C5CCA8; color: #1E281C; padding: 0 3px; }
  .wikilink { border-bottom: 2px solid ${accent}; font-weight: 600; }
  .tag { background: #C5CCA8; color: #1E281C; padding: 1px 5px; font-size: 9pt; }
  table {
    width: 100%;
    border-collapse: collapse;
    margin: 14px 0;
    page-break-inside: avoid;
    font-size: 10pt;
  }
  th, td { border: 2px solid ${ink}; padding: 6px 10px; }
  th { background: ${subtle}; font-weight: 700; text-transform: uppercase; font-size: 9pt; }
  ul, ol { margin: 8px 0; padding-left: 22px; }
  .task-list { list-style: none; padding-left: 4px; }
  .task { display: flex; align-items: flex-start; gap: 8px; margin: 4px 0; }
  .task.done { text-decoration: line-through; color: #6B655B; }
  .chk {
    width: 14px; height: 14px; flex-shrink: 0; margin-top: 3px;
    border: 2px solid ${ink}; display: inline-flex; align-items: center; justify-content: center;
    font-size: 9pt; font-weight: 700; color: #F4F0E6; background: ${bg};
  }
  .task.done .chk { background: ${accent}; }
  hr { border: none; border-top: 2px dashed ${ink}; margin: 16px 0; }
  figure { margin: 12px 0; text-align: center; page-break-inside: avoid; }
  figure img { max-width: 100%; max-height: 300px; border: 2px solid ${ink}; }
  figcaption { font-size: 9pt; color: #6B655B; margin-top: 4px; }
</style>
</head>
<body>
  <div class="doc-header">
    <span>joraaa-notes // ${escapeHtml(title)}</span>
    <span>${new Date().toLocaleDateString()}</span>
  </div>
  ${bodyParts.join('\n')}
</body>
</html>`;
}

export async function renderMarkdownToPdfBuffer(
  title: string,
  markdown: string,
  vaultRootPath: string,
  theme: PdfTheme
): Promise<Buffer> {
  const html = markdownToPrintHtml(title, markdown, vaultRootPath, theme);
  const tmpHtml = path.join(os.tmpdir(), `joraaa-pdf-${Date.now()}-${Math.random().toString(36).slice(2)}.html`);
  fs.writeFileSync(tmpHtml, html, 'utf8');

  const win = new BrowserWindow({
    show: false,
    width: 794,
    height: 1123,
    webPreferences: {
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  try {
    await win.loadFile(tmpHtml);
    const pdf = await win.webContents.printToPDF({
      printBackground: true,
      pageSize: 'A4',
      margins: { top: 0.4, bottom: 0.4, left: 0.4, right: 0.4 },
    });
    return Buffer.from(pdf);
  } finally {
    win.destroy();
    try {
      fs.unlinkSync(tmpHtml);
    } catch {
      // ignore temp cleanup error
    }
  }
}
