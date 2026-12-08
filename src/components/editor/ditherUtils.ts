// 4-Tone Reflective Olive LCD Dithering Engine & Adjustable Hardware Image Controls
// Strict 2px logical pixel grid

export type DitherMode = 'raw' | 'bayer' | 'atkinson';
export type ImageAlign = 'left' | 'center' | 'right' | 'full';

export interface ImageAttrs {
  alt: string;
  widthPct: number | null; // null = crisp natural 1:1 width (up to 100%); number = explicit 20..100%
  align: ImageAlign;
  mode?: DitherMode;
}

// Parse extended Markdown alt syntax: "Caption|w=60%|align=center|mode=raw"
export function parseImageAltMeta(rawAlt: string): ImageAttrs {
  const parts = rawAlt.split('|');
  const alt = (parts[0] || '').trim();
  let widthPct: number | null = null;
  let align: ImageAlign = 'left';
  let mode: DitherMode | undefined;

  for (let i = 1; i < parts.length; i++) {
    const token = parts[i].trim().toLowerCase();
    const wMatch = /^(?:w=)?(\d{2,3})%?$/.exec(token);
    if (wMatch) {
      widthPct = Math.max(20, Math.min(100, Number(wMatch[1])));
      continue;
    }
    const aMatch = /^align=(left|center|right|full)$/.exec(token);
    if (aMatch) {
      align = aMatch[1] as ImageAlign;
      continue;
    }
    if (token === 'left' || token === 'center' || token === 'right' || token === 'full') {
      align = token;
      continue;
    }
    const mMatch = /^mode=(raw|bayer|atkinson)$/.exec(token);
    if (mMatch) {
      mode = mMatch[1] as DitherMode;
    }
  }

  if (align === 'full') widthPct = 100;
  return { alt, widthPct, align, mode };
}

export function serializeImageAltMeta(attrs: ImageAttrs): string {
  const tokens: string[] = [attrs.alt.replace(/\|/g, '').trim() || 'image'];
  if (attrs.widthPct !== null) tokens.push(`w=${Math.round(attrs.widthPct)}%`);
  tokens.push(`align=${attrs.align}`);
  if (attrs.mode) tokens.push(`mode=${attrs.mode}`);
  return tokens.join('|');
}

// Exact 4-Tone Olive LCD palette (darkest index 0 -> lightest index 3)
const LCD_PALETTE: ReadonlyArray<readonly [number, number, number]> = [
  [30, 40, 28],    // #1E281C Active Ink
  [76, 89, 65],    // #4C5941 Dark Mid
  [142, 155, 114], // #8E9B72 Light Mid
  [197, 204, 168], // #C5CCA8 Glass
];

const BAYER_4X4 = [
  [0, 8, 2, 10],
  [12, 4, 14, 6],
  [3, 11, 1, 9],
  [15, 7, 13, 5],
];

function quantize4(v: number): number {
  const clamped = Math.max(0, Math.min(255, v));
  return Math.min(3, Math.floor((clamped / 256) * 4));
}

export function renderDitheredToCanvas(
  img: HTMLImageElement,
  canvas: HTMLCanvasElement,
  mode: Exclude<DitherMode, 'raw'>,
  maxDisplayWidth = 760,
  maxDisplayHeight = 420
) {
  const srcW = img.naturalWidth || img.width;
  const srcH = img.naturalHeight || img.height;
  if (!srcW || !srcH) return;

  const ratio = Math.min(maxDisplayWidth / srcW, maxDisplayHeight / srcH);
  const displayW = Math.max(32, Math.floor((srcW * ratio) / 2) * 2);
  const displayH = Math.max(24, Math.floor((srcH * ratio) / 2) * 2);
  const gridW = Math.max(16, Math.floor(displayW / 2));
  const gridH = Math.max(12, Math.floor(displayH / 2));

  canvas.width = gridW;
  canvas.height = gridH;
  canvas.style.width = '100%';
  canvas.style.height = 'auto';

  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return;

  ctx.imageSmoothingEnabled = true;
  ctx.drawImage(img, 0, 0, gridW, gridH);
  const imgData = ctx.getImageData(0, 0, gridW, gridH);
  const data = imgData.data;

  const lum = new Float32Array(gridW * gridH);
  for (let i = 0; i < gridW * gridH; i++) {
    const r = data[i * 4];
    const g = data[i * 4 + 1];
    const b = data[i * 4 + 2];
    lum[i] = 0.299 * r + 0.587 * g + 0.114 * b;
  }

  if (mode === 'bayer') {
    for (let y = 0; y < gridH; y++) {
      for (let x = 0; x < gridW; x++) {
        const idx = y * gridW + x;
        const threshold = (BAYER_4X4[y & 3][x & 3] / 16 - 0.5) * 76;
        const toneIdx = quantize4(lum[idx] + threshold);
        const [r, g, b] = LCD_PALETTE[toneIdx];
        data[idx * 4] = r;
        data[idx * 4 + 1] = g;
        data[idx * 4 + 2] = b;
        data[idx * 4 + 3] = 255;
      }
    }
  } else {
    const levels = [20, 100, 175, 245];
    for (let y = 0; y < gridH; y++) {
      for (let x = 0; x < gridW; x++) {
        const idx = y * gridW + x;
        const oldVal = lum[idx];
        const toneIdx = quantize4(oldVal);
        const newVal = levels[toneIdx];
        const err = (oldVal - newVal) / 8;

        if (x + 1 < gridW) lum[idx + 1] += err;
        if (x + 2 < gridW) lum[idx + 2] += err;
        if (y + 1 < gridH) {
          if (x - 1 >= 0) lum[idx + gridW - 1] += err;
          lum[idx + gridW] += err;
          if (x + 1 < gridW) lum[idx + gridW + 1] += err;
        }
        if (y + 2 < gridH) {
          lum[idx + gridW * 2] += err;
        }

        const [r, g, b] = LCD_PALETTE[toneIdx];
        data[idx * 4] = r;
        data[idx * 4 + 1] = g;
        data[idx * 4 + 2] = b;
        data[idx * 4 + 3] = 255;
      }
    }
  }

  ctx.putImageData(imgData, 0, 0);
}

export function resolveVaultImageSrc(rawSrc: string): string {
  const trimmed = rawSrc.trim().replace(/^<|>$/g, '');
  if (/^(https?:|data:|blob:|nt01-asset:)/i.test(trimmed)) {
    return trimmed;
  }
  const clean = trimmed.replace(/\\/g, '/').replace(/^\.\//, '').replace(/^\/+/, '');
  const encodedPath = clean
    .split('/')
    .map((seg) => encodeURIComponent(seg))
    .join('/');
  return `nt01-asset://vault/${encodedPath}`;
}

export interface HardwareImageDomOptions {
  rawSrc: string;
  rawAlt: string;
  defaultMode: DitherMode;
  onUpdateAttrs?: (nextAttrs: ImageAttrs) => void;
}

// Pure DOM builder used by CodeMirror 6 WidgetType for inline Markdown images
// Controls (RAW/BAYER/ATKIN + Size 25-100% + Align LEFT/CENTER/RIGHT/FULL + Corner Drag Resize) appear ONLY when clicked!
export function createHardwareImageDom(opts: HardwareImageDomOptions): HTMLElement {
  const parsed = parseImageAltMeta(opts.rawAlt);
  let state: ImageAttrs = {
    alt: parsed.alt,
    widthPct: parsed.widthPct,
    align: parsed.align,
    mode: parsed.mode ?? opts.defaultMode,
  };

  const resolvedSrc = resolveVaultImageSrc(opts.rawSrc);

  // Outer alignment wrapper spans 100% of editor column so LEFT / CENTER / RIGHT / FULL work cleanly
  const outer = document.createElement('div');
  outer.className = `hw-image-outer hw-image-align--${state.align}`;

  const frame = document.createElement('div');
  frame.className = 'hw-image-frame hw-image-frame--inline';
  frame.style.width = state.align === 'full' ? '100%' : state.widthPct !== null ? `${state.widthPct}%` : 'fit-content';
  frame.title = 'Click image to adjust size, alignment, and RAW / BAYER / ATKINSON LCD mode';

  const bar = document.createElement('div');
  bar.className = 'hw-image-bar hw-image-bar--rich';
  bar.onmousedown = (e) => e.stopPropagation();
  bar.onclick = (e) => e.stopPropagation();

  // Row 1: Display Mode + Size indicator
  const row1 = document.createElement('div');
  row1.className = 'hw-image-bar-row';

  const modesWrap = document.createElement('div');
  modesWrap.className = 'hw-image-modes';

  const sizeLabel = document.createElement('span');
  sizeLabel.className = 'hw-image-size-readout';

  // Row 2: Size Presets + Align/Layout controls
  const row2 = document.createElement('div');
  row2.className = 'hw-image-bar-row';

  const sizeGroup = document.createElement('div');
  sizeGroup.className = 'hw-image-modes';

  const alignGroup = document.createElement('div');
  alignGroup.className = 'hw-image-modes';

  const viewport = document.createElement('div');
  viewport.className = 'hw-image-viewport hw-image-viewport--fluid';

  const img = document.createElement('img');
  img.alt = state.alt;
  img.crossOrigin = 'anonymous';
  img.src = resolvedSrc;

  const canvas = document.createElement('canvas');
  canvas.style.display = 'none';

  // Corner pixel resize grip (visible only when controls are open)
  const resizeHandle = document.createElement('div');
  resizeHandle.className = 'hw-image-resize-handle';
  resizeHandle.title = 'Drag horizontally to resize image width';

  const modeButtons: Record<DitherMode, HTMLButtonElement> = {
    raw: document.createElement('button'),
    bayer: document.createElement('button'),
    atkinson: document.createElement('button'),
  };
  const modeLabels: Record<DitherMode, string> = { raw: 'RAW', bayer: 'BAYER', atkinson: 'ATKIN' };

  const sizePresets = [25, 50, 75, 100];
  const sizeButtons: Record<number, HTMLButtonElement> = {};

  const alignValues: ImageAlign[] = ['left', 'center', 'right', 'full'];
  const alignButtons: Record<ImageAlign, HTMLButtonElement> = {
    left: document.createElement('button'),
    center: document.createElement('button'),
    right: document.createElement('button'),
    full: document.createElement('button'),
  };
  const alignLabels: Record<ImageAlign, string> = { left: 'L', center: 'C', right: 'R', full: 'FULL' };

  const commitChange = () => {
    if (opts.onUpdateAttrs) {
      opts.onUpdateAttrs({ ...state });
    }
  };

  const applyVisualState = () => {
    const activeMode = state.mode ?? opts.defaultMode;
    outer.className = `hw-image-outer hw-image-align--${state.align}`;
    frame.style.width =
      state.align === 'full' ? '100%' : state.widthPct !== null ? `${state.widthPct}%` : 'fit-content';
    const pctLabel =
      state.align === 'full' ? '100%' : state.widthPct !== null ? `${Math.round(state.widthPct)}%` : 'AUTO';
    sizeLabel.textContent = `${pctLabel} // ${state.align.toUpperCase()}`;

    (['raw', 'bayer', 'atkinson'] as DitherMode[]).forEach((m) => {
      modeButtons[m].className = `hw-image-mode-btn ${activeMode === m ? 'is-active' : ''}`;
    });

    sizePresets.forEach((p) => {
      sizeButtons[p].className = `hw-image-mode-btn ${
        state.widthPct !== null && Math.round(state.widthPct) === p ? 'is-active' : ''
      }`;
    });

    alignValues.forEach((a) => {
      alignButtons[a].className = `hw-image-mode-btn ${state.align === a ? 'is-active' : ''}`;
    });

    if (activeMode === 'raw') {
      img.style.display = 'block';
      canvas.style.display = 'none';
    } else if (img.complete && img.naturalWidth > 0) {
      try {
        renderDitheredToCanvas(img, canvas, activeMode);
        img.style.display = 'none';
        canvas.style.display = 'block';
      } catch {
        img.style.display = 'block';
        canvas.style.display = 'none';
      }
    } else {
      img.style.display = 'block';
      canvas.style.display = 'none';
    }
  };

  (['raw', 'bayer', 'atkinson'] as DitherMode[]).forEach((m) => {
    const btn = modeButtons[m];
    btn.type = 'button';
    btn.textContent = modeLabels[m];
    btn.onmousedown = (e) => e.preventDefault();
    btn.onclick = (e) => {
      e.preventDefault();
      e.stopPropagation();
      state.mode = m;
      applyVisualState();
      commitChange();
    };
    modesWrap.appendChild(btn);
  });

  // Fine "-" button
  const decBtn = document.createElement('button');
  decBtn.type = 'button';
  decBtn.className = 'hw-image-mode-btn';
  decBtn.textContent = '-';
  decBtn.title = 'Decrease width by 5%';
  decBtn.onmousedown = (e) => e.preventDefault();
  decBtn.onclick = (e) => {
    e.preventDefault();
    e.stopPropagation();
    if (state.align === 'full') state.align = 'center';
    const cur = state.widthPct ?? 75;
    state.widthPct = Math.max(20, Math.round(cur - 5));
    applyVisualState();
    commitChange();
  };
  sizeGroup.appendChild(decBtn);

  sizePresets.forEach((p) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.textContent = `${p}%`;
    btn.onmousedown = (e) => e.preventDefault();
    btn.onclick = (e) => {
      e.preventDefault();
      e.stopPropagation();
      state.widthPct = p;
      if (p < 100 && state.align === 'full') state.align = 'center';
      applyVisualState();
      commitChange();
    };
    sizeButtons[p] = btn;
    sizeGroup.appendChild(btn);
  });

  // Fine "+" button
  const incBtn = document.createElement('button');
  incBtn.type = 'button';
  incBtn.className = 'hw-image-mode-btn';
  incBtn.textContent = '+';
  incBtn.title = 'Increase width by 5%';
  incBtn.onmousedown = (e) => e.preventDefault();
  incBtn.onclick = (e) => {
    e.preventDefault();
    e.stopPropagation();
    const cur = state.widthPct ?? 75;
    state.widthPct = Math.min(100, Math.round(cur + 5));
    applyVisualState();
    commitChange();
  };
  sizeGroup.appendChild(incBtn);

  alignValues.forEach((a) => {
    const btn = alignButtons[a];
    btn.type = 'button';
    btn.textContent = alignLabels[a];
    btn.title = `Align ${a}`;
    btn.onmousedown = (e) => e.preventDefault();
    btn.onclick = (e) => {
      e.preventDefault();
      e.stopPropagation();
      state.align = a;
      if (a === 'full') state.widthPct = 100;
      else if (state.widthPct === 100) state.widthPct = 75;
      applyVisualState();
      commitChange();
    };
    alignGroup.appendChild(btn);
  });

  // Drag corner handle for smooth horizontal resizing
  resizeHandle.onmousedown = (e) => {
    e.preventDefault();
    e.stopPropagation();
    const startX = e.clientX;
    const outerWidth = Math.max(200, outer.getBoundingClientRect().width);
    const frameWidth = frame.getBoundingClientRect().width;
    const startPct =
      state.align === 'full'
        ? 100
        : state.widthPct !== null
          ? state.widthPct
          : Math.round((frameWidth / outerWidth) * 100);
    if (state.align === 'full') state.align = 'left';

    const onMove = (ev: MouseEvent) => {
      const deltaPct = ((ev.clientX - startX) / outerWidth) * 100;
      state.widthPct = Math.max(20, Math.min(100, Math.round((startPct + deltaPct) / 5) * 5));
      applyVisualState();
    };
    const onUp = () => {
      document.removeEventListener('mousemove', onMove);
      document.removeEventListener('mouseup', onUp);
      commitChange();
    };
    document.addEventListener('mousemove', onMove);
    document.addEventListener('mouseup', onUp);
  };

  // Click-to-reveal controls
  const closeControls = () => {
    frame.classList.remove('is-controls-open');
    document.removeEventListener('mousedown', onOutsideClick);
  };

  const onOutsideClick = (e: MouseEvent) => {
    if (!frame.contains(e.target as Node)) {
      closeControls();
    }
  };

  frame.onclick = (e) => {
    e.stopPropagation();
    const isOpen = frame.classList.toggle('is-controls-open');
    if (isOpen) {
      document.querySelectorAll('.hw-image-frame.is-controls-open').forEach((el) => {
        if (el !== frame) el.classList.remove('is-controls-open');
      });
      document.addEventListener('mousedown', onOutsideClick);
    } else {
      document.removeEventListener('mousedown', onOutsideClick);
    }
  };

  img.onload = () => applyVisualState();
  img.onerror = () => {
    viewport.innerHTML = `<div style="padding:12px;font-family:var(--font-chrome);font-size:10px;color:var(--lcd-3);">IMG NOT FOUND: ${opts.rawSrc}</div>`;
  };

  row1.appendChild(modesWrap);
  row1.appendChild(sizeLabel);
  row2.appendChild(sizeGroup);
  row2.appendChild(alignGroup);
  bar.appendChild(row1);
  bar.appendChild(row2);

  viewport.appendChild(img);
  viewport.appendChild(canvas);
  frame.appendChild(bar);
  frame.appendChild(viewport);
  frame.appendChild(resizeHandle);
  outer.appendChild(frame);

  applyVisualState();
  return outer;
}
