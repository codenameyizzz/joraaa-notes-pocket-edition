import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import JSZip from 'jszip';
import {
  AlignmentType,
  BorderStyle,
  Document,
  HeadingLevel,
  ImageRun,
  Packer,
  Paragraph,
  ShadingType,
  Table,
  TableCell,
  TableRow,
  TextRun,
  WidthType,
} from 'docx';

function stripFrontmatter(md: string): { body: string; title?: string; cover?: string } {
  const lines = md.split(/\r?\n/);
  if (lines[0]?.trim() !== '---') return { body: md };
  let end = -1;
  for (let i = 1; i < Math.min(lines.length, 40); i++) {
    if (lines[i].trim() === '---') {
      end = i;
      break;
    }
  }
  if (end === -1) return { body: md };
  let title: string | undefined;
  let cover: string | undefined;
  for (let i = 1; i < end; i++) {
    const t = /^title:\s*(.+)$/i.exec(lines[i].trim());
    if (t) title = t[1].trim().replace(/^["']|["']$/g, '');
    const c = /^cover:\s*(.+)$/i.exec(lines[i].trim());
    if (c) cover = c[1].trim().replace(/^["']|["']$/g, '');
  }
  return { body: lines.slice(end + 1).join('\n'), title, cover };
}

function parseInlineRuns(text: string): TextRun[] {
  const runs: TextRun[] = [];
  // Matches **bold**, *italic*, ~~strike~~, ==highlight==, `code`, [[wiki|alias]]
  const tokenRe = /(\*\*[^*]+\*\*|\*[^*]+\*|~~[^~]+~~|==[^=]+==|`[^`]+`|\[\[[^\]|]+(?:\|[^\]]+)?\]\])/g;
  let lastIdx = 0;
  let match: RegExpExecArray | null;

  while ((match = tokenRe.exec(text)) !== null) {
    if (match.index > lastIdx) {
      runs.push(new TextRun({ text: text.slice(lastIdx, match.index), font: 'Calibri', size: 22 }));
    }
    const tok = match[0];
    if (tok.startsWith('**') && tok.endsWith('**')) {
      runs.push(new TextRun({ text: tok.slice(2, -2), bold: true, font: 'Calibri', size: 22 }));
    } else if (tok.startsWith('*') && tok.endsWith('*')) {
      runs.push(new TextRun({ text: tok.slice(1, -1), italics: true, font: 'Calibri', size: 22 }));
    } else if (tok.startsWith('~~') && tok.endsWith('~~')) {
      runs.push(new TextRun({ text: tok.slice(2, -2), strike: true, font: 'Calibri', size: 22 }));
    } else if (tok.startsWith('==') && tok.endsWith('==')) {
      runs.push(
        new TextRun({
          text: tok.slice(2, -2),
          highlight: 'yellow',
          font: 'Calibri',
          size: 22,
        })
      );
    } else if (tok.startsWith('`') && tok.endsWith('`')) {
      runs.push(
        new TextRun({
          text: tok.slice(1, -1),
          font: 'Consolas',
          size: 20,
          shading: { type: ShadingType.CLEAR, fill: 'EAE4D6' },
        })
      );
    } else if (tok.startsWith('[[') && tok.endsWith(']]')) {
      const inner = tok.slice(2, -2);
      const label = inner.includes('|') ? inner.split('|')[1].trim() : inner.trim();
      runs.push(
        new TextRun({
          text: label,
          bold: true,
          color: 'E05A2B',
          underline: {},
          font: 'Calibri',
          size: 22,
        })
      );
    }
    lastIdx = match.index + tok.length;
  }

  if (lastIdx < text.length) {
    runs.push(new TextRun({ text: text.slice(lastIdx), font: 'Calibri', size: 22 }));
  }

  return runs.length > 0 ? runs : [new TextRun({ text: '', font: 'Calibri', size: 22 })];
}

function parseTableRowCells(line: string): string[] {
  const trimmed = line.trim().replace(/^\|/, '').replace(/\|$/, '');
  return trimmed.split('|').map((c) => c.trim());
}

function isTableSeparator(line: string): boolean {
  const trimmed = line.trim();
  return /^\|?(\s*:?-{3,}:?\s*\|)+\s*:?-{3,}:?\s*\|?$/.test(trimmed);
}

function parseTableAlignments(sepLine: string): Array<(typeof AlignmentType)[keyof typeof AlignmentType]> {
  return parseTableRowCells(sepLine).map((cell) => {
    const left = cell.startsWith(':');
    const right = cell.endsWith(':');
    if (left && right) return AlignmentType.CENTER;
    if (right) return AlignmentType.RIGHT;
    return AlignmentType.LEFT;
  });
}

function tryBuildImageParagraph(
  rawSrc: string,
  vaultRootPath?: string,
  widthPct = 80,
  align: 'left' | 'center' | 'right' | 'full' = 'left'
): Paragraph | null {
  if (!vaultRootPath) return null;
  const clean = rawSrc.trim().replace(/\\/g, '/').replace(/^\.\//, '').replace(/^\/+/, '');
  const abs = path.resolve(vaultRootPath, clean);
  if (!fs.existsSync(abs)) return null;

  const ext = path.extname(abs).toLowerCase().replace('.', '');
  const type = ext === 'jpg' || ext === 'jpeg' ? 'jpg' : ext === 'gif' ? 'gif' : ext === 'bmp' ? 'bmp' : 'png';
  const targetW = Math.max(120, Math.round((560 * Math.max(20, Math.min(100, widthPct))) / 100));
  const targetH = Math.round(targetW * 0.45);
  const docxAlign =
    align === 'center' || align === 'full'
      ? AlignmentType.CENTER
      : align === 'right'
        ? AlignmentType.RIGHT
        : AlignmentType.LEFT;

  try {
    const data = fs.readFileSync(abs);
    return new Paragraph({
      alignment: docxAlign,
      spacing: { before: 120, after: 120 },
      children: [
        new ImageRun({
          data,
          type,
          transformation: { width: targetW, height: targetH },
        }),
      ],
    });
  } catch {
    return null;
  }
}

export async function markdownToDocxBuffer(markdownText: string, vaultRootPath?: string): Promise<Buffer> {
  const { body, cover } = stripFrontmatter(markdownText);
  const lines = body.split(/\r?\n/);
  const children: Array<Paragraph | Table> = [];

  if (cover) {
    const coverPara = tryBuildImageParagraph(cover, vaultRootPath);
    if (coverPara) children.push(coverPara);
  }

  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    const trimmed = line.trim();

    // Fenced code block
    if (/^```/.test(trimmed)) {
      const codeLines: string[] = [];
      i++;
      while (i < lines.length && !/^```/.test(lines[i].trim())) {
        codeLines.push(lines[i]);
        i++;
      }
      i++; // skip closing fence
      children.push(
        new Paragraph({
          spacing: { before: 100, after: 100 },
          shading: { type: ShadingType.CLEAR, fill: 'EAE4D6' },
          border: {
            left: { style: BorderStyle.SINGLE, size: 18, color: '24211E' },
            top: { style: BorderStyle.SINGLE, size: 4, color: 'CFC8B8' },
            bottom: { style: BorderStyle.SINGLE, size: 4, color: 'CFC8B8' },
            right: { style: BorderStyle.SINGLE, size: 4, color: 'CFC8B8' },
          },
          indent: { left: 160, right: 120 },
          children: codeLines.flatMap((cl, idx) => [
            new TextRun({ text: cl, font: 'Consolas', size: 19, color: '24211E' }),
            ...(idx < codeLines.length - 1 ? [new TextRun({ break: 1 })] : []),
          ]),
        })
      );
      continue;
    }

    // Markdown table
    if (/^\s*\|.+\|\s*$/.test(line) && i + 1 < lines.length && isTableSeparator(lines[i + 1])) {
      const headerCells = parseTableRowCells(line);
      const alignments = parseTableAlignments(lines[i + 1]);
      const dataRows: string[][] = [];
      i += 2;
      while (i < lines.length && /^\s*\|.+\|\s*$/.test(lines[i])) {
        dataRows.push(parseTableRowCells(lines[i]));
        i++;
      }

      const colCount = Math.max(headerCells.length, ...dataRows.map((r) => r.length), 1);
      const colPct = Math.floor(100 / colCount);

      const buildRow = (cells: string[], isHeader: boolean) =>
        new TableRow({
          tableHeader: isHeader,
          children: Array.from({ length: colCount }).map((_, cIdx) => {
            const cellText = cells[cIdx] ?? '';
            return new TableCell({
              width: { size: colPct, type: WidthType.PERCENTAGE },
              shading: isHeader ? { type: ShadingType.CLEAR, fill: 'DDD7CB' } : undefined,
              margins: { top: 80, bottom: 80, left: 120, right: 120 },
              children: [
                new Paragraph({
                  alignment: alignments[cIdx] ?? AlignmentType.LEFT,
                  children: isHeader
                    ? [new TextRun({ text: cellText, bold: true, font: 'Calibri', size: 22 })]
                    : parseInlineRuns(cellText),
                }),
              ],
            });
          }),
        });

      children.push(
        new Table({
          width: { size: 100, type: WidthType.PERCENTAGE },
          rows: [buildRow(headerCells, true), ...dataRows.map((r) => buildRow(r, false))],
        })
      );
      children.push(new Paragraph({ spacing: { after: 100 } }));
      continue;
    }

    // Horizontal rule
    if (/^\s*(?:---|___|\*\*\*)\s*$/.test(trimmed)) {
      children.push(
        new Paragraph({
          spacing: { before: 120, after: 120 },
          border: {
            bottom: { style: BorderStyle.SINGLE, size: 12, color: '7F786C' },
          },
        })
      );
      i++;
      continue;
    }

    // Headings H1 - H3
    const hMatch = /^(#{1,3})\s+(.+)$/.exec(trimmed);
    if (hMatch) {
      const level = hMatch[1].length;
      children.push(
        new Paragraph({
          heading:
            level === 1 ? HeadingLevel.HEADING_1 : level === 2 ? HeadingLevel.HEADING_2 : HeadingLevel.HEADING_3,
          spacing: { before: 220, after: 100 },
          children: [
            new TextRun({
              text: hMatch[2].trim(),
              bold: true,
              font: 'Calibri',
              size: level === 1 ? 34 : level === 2 ? 28 : 24,
              color: '24211E',
            }),
          ],
        })
      );
      i++;
      continue;
    }

    // Inline image (honors ![alt|w=...|align=...](path))
    const imgMatch = /^!\[([^\]]*)\]\(([^)]+)\)$/.exec(trimmed);
    if (imgMatch) {
      const metaParts = imgMatch[1].split('|');
      let widthPct = 80;
      let align: 'left' | 'center' | 'right' | 'full' = 'left';
      for (let m = 1; m < metaParts.length; m++) {
        const tok = metaParts[m].trim().toLowerCase();
        const wm = /^(?:w=)?(\d{2,3})%?$/.exec(tok);
        if (wm) widthPct = Number(wm[1]);
        const am = /^align=(left|center|right|full)$/.exec(tok);
        if (am) align = am[1] as 'left' | 'center' | 'right' | 'full';
      }
      const imgPara = tryBuildImageParagraph(imgMatch[2], vaultRootPath, widthPct, align);
      if (imgPara) {
        children.push(imgPara);
      } else {
        children.push(new Paragraph({ children: [new TextRun({ text: `[Image: ${metaParts[0] || imgMatch[2]}]` })] }));
      }
      i++;
      continue;
    }

    // Checklist
    const taskMatch = /^[-*]\s+\[([ xX])\]\s+(.*)$/.exec(trimmed);
    if (taskMatch) {
      const checked = taskMatch[1].toLowerCase() === 'x';
      children.push(
        new Paragraph({
          indent: { left: 240 },
          spacing: { before: 40, after: 40 },
          children: [
            new TextRun({
              text: checked ? '☑ ' : '☐ ',
              bold: true,
              color: checked ? 'E05A2B' : '24211E',
              size: 22,
            }),
            ...parseInlineRuns(taskMatch[2]),
          ],
        })
      );
      i++;
      continue;
    }

    // Bullet list
    const bulletMatch = /^[-*]\s+(.*)$/.exec(trimmed);
    if (bulletMatch) {
      children.push(
        new Paragraph({
          bullet: { level: 0 },
          spacing: { before: 40, after: 40 },
          children: parseInlineRuns(bulletMatch[1]),
        })
      );
      i++;
      continue;
    }

    // Numbered list
    const numMatch = /^(\d+)\.\s+(.*)$/.exec(trimmed);
    if (numMatch) {
      children.push(
        new Paragraph({
          indent: { left: 260 },
          spacing: { before: 40, after: 40 },
          children: [new TextRun({ text: `${numMatch[1]}. `, bold: true, size: 22 }), ...parseInlineRuns(numMatch[2])],
        })
      );
      i++;
      continue;
    }

    // Callout / blockquote
    const calloutMatch = /^>\s*\[!(NOTE|TIP|WARN|IMPORTANT|INFO|TOGGLE|QUOTE)\]\s*(.*)$/i.exec(trimmed);
    if (calloutMatch) {
      children.push(
        new Paragraph({
          spacing: { before: 100, after: 100 },
          shading: { type: ShadingType.CLEAR, fill: 'F4F0E6' },
          border: { left: { style: BorderStyle.SINGLE, size: 24, color: 'E05A2B' } },
          indent: { left: 180, right: 120 },
          children: [
            new TextRun({ text: `[${calloutMatch[1].toUpperCase()}] `, bold: true, color: 'E05A2B', size: 22 }),
            ...parseInlineRuns(calloutMatch[2]),
          ],
        })
      );
      i++;
      continue;
    }

    if (trimmed.startsWith('>')) {
      children.push(
        new Paragraph({
          spacing: { before: 60, after: 60 },
          shading: { type: ShadingType.CLEAR, fill: 'F4F0E6' },
          border: { left: { style: BorderStyle.SINGLE, size: 18, color: '7F786C' } },
          indent: { left: 180 },
          children: parseInlineRuns(trimmed.replace(/^>\s?/, '')),
        })
      );
      i++;
      continue;
    }

    // Blank line
    if (!trimmed) {
      children.push(new Paragraph({ spacing: { before: 40, after: 40 } }));
      i++;
      continue;
    }

    // Normal paragraph
    children.push(
      new Paragraph({
        spacing: { before: 60, after: 80 },
        children: parseInlineRuns(line),
      })
    );
    i++;
  }

  const doc = new Document({
    creator: 'joraaa-notes',
    sections: [
      {
        properties: {},
        children: children.length > 0 ? children : [new Paragraph('')],
      },
    ],
  });

  const rawBuf = Buffer.from(await Packer.toBuffer(doc));

  // Embed lossless source + hash of word/document.xml inside the OOXML zip (ignored by Word/Google Docs).
  // If edited externally in Word/Google Docs, word/document.xml hash changes and we cleanly parse the external XML!
  try {
    const zip = await JSZip.loadAsync(rawBuf);
    const docXmlFile = zip.file('word/document.xml');
    if (docXmlFile) {
      const xmlBytes = await docXmlFile.async('nodebuffer');
      const xmlHash = crypto.createHash('sha256').update(xmlBytes).digest('hex');
      zip.file('docProps/joraaa-source.md', markdownText);
      zip.file('docProps/joraaa-xml-hash.txt', xmlHash);
      return await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
    }
  } catch {
    // Fallback to plain docx buffer
  }
  return rawBuf;
}

function decodeXmlEntities(str: string): string {
  return str
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&');
}

function parseParagraphXml(pXml: string): string {
  const styleMatch = /<w:pStyle[^>]*w:val="([^"]+)"/i.exec(pXml);
  const style = styleMatch ? styleMatch[1] : '';
  const hasNumPr = /<w:numPr[\s>]/.test(pXml);

  // Extract runs
  const runRe = /<w:r\b[^>]*>([\s\S]*?)<\/w:r>/g;
  let runMatch: RegExpExecArray | null;
  let text = '';

  while ((runMatch = runRe.exec(pXml)) !== null) {
    const rBody = runMatch[1];
    const isBold = /<w:b(?:\s*\/>|\s+w:val="(?:1|true)")/i.test(rBody);
    const isItalic = /<w:i(?:\s*\/>|\s+w:val="(?:1|true)")/i.test(rBody);
    const isStrike = /<w:strike(?:\s*\/>|\s+w:val="(?:1|true)")/i.test(rBody);
    const isHighlight = /<w:highlight\b/i.test(rBody);
    const hasBreak = /<w:br\b/i.test(rBody);

    const tRe = /<w:t\b[^>]*>([\s\S]*?)<\/w:t>/g;
    let tMatch: RegExpExecArray | null;
    let chunk = '';
    while ((tMatch = tRe.exec(rBody)) !== null) {
      chunk += decodeXmlEntities(tMatch[1]);
    }
    if (hasBreak && !chunk) {
      text += '\n';
      continue;
    }
    if (!chunk) continue;

    if (isBold && !/^Heading/i.test(style) && !chunk.startsWith('☑') && !chunk.startsWith('☐')) {
      chunk = `**${chunk}**`;
    }
    if (isItalic) chunk = `*${chunk}*`;
    if (isStrike) chunk = `~~${chunk}~~`;
    if (isHighlight) chunk = `==${chunk}==`;
    text += chunk;
  }

  const trimmed = text.trim();
  if (!trimmed) return '';

  // Convert checkbox symbols back to Markdown tasks
  if (trimmed.startsWith('☑ ')) return `- [x] ${trimmed.slice(2)}`;
  if (trimmed.startsWith('☐ ')) return `- [ ] ${trimmed.slice(2)}`;

  if (/^Heading1$|^Title$/i.test(style)) return `# ${trimmed}`;
  if (/^Heading2$/i.test(style)) return `## ${trimmed}`;
  if (/^Heading3$/i.test(style)) return `### ${trimmed}`;
  if (hasNumPr) return `- ${trimmed}`;
  return trimmed;
}

function parseTableXml(tblXml: string): string {
  const rows: string[][] = [];
  const trRe = /<w:tr\b[^>]*>([\s\S]*?)<\/w:tr>/g;
  let trMatch: RegExpExecArray | null;

  while ((trMatch = trRe.exec(tblXml)) !== null) {
    const cells: string[] = [];
    const tcRe = /<w:tc\b[^>]*>([\s\S]*?)<\/w:tc>/g;
    let tcMatch: RegExpExecArray | null;
    while ((tcMatch = tcRe.exec(trMatch[1])) !== null) {
      const pRe = /<w:p\b[^>]*>([\s\S]*?)<\/w:p>/g;
      let pMatch: RegExpExecArray | null;
      const parts: string[] = [];
      while ((pMatch = pRe.exec(tcMatch[1])) !== null) {
        const val = parseParagraphXml(pMatch[1]).replace(/\|/g, '\\|');
        if (val) parts.push(val);
      }
      cells.push(parts.join(' '));
    }
    if (cells.length > 0) rows.push(cells);
  }

  if (rows.length === 0) return '';
  const colCount = Math.max(...rows.map((r) => r.length));
  const padRow = (r: string[], isHeader = false) =>
    `| ${Array.from({ length: colCount })
      .map((_, idx) => {
        const cell = r[idx] ?? '';
        return isHeader ? cell.replace(/^\*\*|\*\*$/g, '') : cell;
      })
      .join(' | ')} |`;
  const sep = `| ${Array.from({ length: colCount }).map(() => ':---').join(' | ')} |`;
  return [padRow(rows[0], true), sep, ...rows.slice(1).map((r) => padRow(r, false))].join('\n');
}

// Reads real .docx file back into clean Markdown (lossless for joraaa-notes .docx; XML-parsed when edited in Word/Google Docs)
export async function docxBufferToMarkdown(buffer: Buffer): Promise<string> {
  const zip = await JSZip.loadAsync(buffer);
  const docFile = zip.file('word/document.xml');
  if (!docFile) return '';

  const xmlBytes = await docFile.async('nodebuffer');
  const embeddedSource = zip.file('docProps/joraaa-source.md');
  const embeddedHash = zip.file('docProps/joraaa-xml-hash.txt');
  if (embeddedSource && embeddedHash) {
    const currentHash = crypto.createHash('sha256').update(xmlBytes).digest('hex');
    const savedHash = (await embeddedHash.async('string')).trim();
    if (currentHash === savedHash) {
      return await embeddedSource.async('string');
    }
  }

  const xml = xmlBytes.toString('utf8');

  const bodyMatch = /<w:body[^>]*>([\s\S]*?)<\/w:body>/i.exec(xml);
  const bodyXml = bodyMatch ? bodyMatch[1] : xml;

  // Walk top-level <w:p> and <w:tbl> blocks inside <w:body> in document order
  const blocks: string[] = [];
  let pos = 0;
  while (pos < bodyXml.length) {
    const nextP = bodyXml.indexOf('<w:p', pos);
    const nextTbl = bodyXml.indexOf('<w:tbl', pos);
    const candidates = [
      nextP !== -1 ? { kind: 'p' as const, idx: nextP } : null,
      nextTbl !== -1 ? { kind: 'tbl' as const, idx: nextTbl } : null,
    ].filter((c): c is { kind: 'p' | 'tbl'; idx: number } => c !== null);

    if (candidates.length === 0) break;
    candidates.sort((a, b) => a.idx - b.idx);
    const pick = candidates[0];

    if (pick.kind === 'tbl') {
      const endTbl = bodyXml.indexOf('</w:tbl>', pick.idx);
      if (endTbl === -1) break;
      const slice = bodyXml.slice(pick.idx, endTbl + 8);
      const mdTbl = parseTableXml(slice);
      if (mdTbl) blocks.push(mdTbl);
      pos = endTbl + 8;
    } else {
      // Ensure it's <w:p> or <w:p ...>, not <w:pPr>
      const afterTag = bodyXml[pick.idx + 4];
      if (afterTag !== ' ' && afterTag !== '>' && afterTag !== '/') {
        pos = pick.idx + 4;
        continue;
      }
      const endP = bodyXml.indexOf('</w:p>', pick.idx);
      const selfClose = bodyXml.indexOf('/>', pick.idx);
      const openClose = bodyXml.indexOf('>', pick.idx);
      if (selfClose !== -1 && selfClose < openClose) {
        pos = selfClose + 2;
        continue;
      }
      if (endP === -1) break;
      const slice = bodyXml.slice(pick.idx, endP + 6);
      const mdLine = parseParagraphXml(slice);
      blocks.push(mdLine);
      pos = endP + 6;
    }
  }

  return blocks.join('\n\n').replace(/\n{3,}/g, '\n\n').trim() + '\n';
}
