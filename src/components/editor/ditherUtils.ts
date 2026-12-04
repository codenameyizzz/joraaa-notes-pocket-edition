// 4-Tone Reflective Olive LCD Dithering Engine (Strict 2px logical pixel grid)
// Modes: 'raw' | 'bayer' (Ordered 4x4) | 'atkinson' (Error Diffusion)

export type DitherMode = 'raw' | 'bayer' | 'atkinson';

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
  maxDisplayWidth = 560,
  maxDisplayHeight = 220
) {
  const srcW = img.naturalWidth || img.width;
  const srcH = img.naturalHeight || img.height;
  if (!srcW || !srcH) return;

  // Target display dimensions snapped to even integers, then processed at 1/2 resolution (so 1 pixel = 2px CSS!)
  const ratio = Math.min(maxDisplayWidth / srcW, maxDisplayHeight / srcH);
  const displayW = Math.max(32, Math.floor((srcW * ratio) / 2) * 2);
  const displayH = Math.max(24, Math.floor((srcH * ratio) / 2) * 2);
  const gridW = Math.max(16, Math.floor(displayW / 2));
  const gridH = Math.max(12, Math.floor(displayH / 2));

  canvas.width = gridW;
  canvas.height = gridH;
  canvas.style.width = `${gridW * 2}px`;
  canvas.style.height = `${gridH * 2}px`;

  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return;

  ctx.imageSmoothingEnabled = true;
  ctx.drawImage(img, 0, 0, gridW, gridH);
  const imgData = ctx.getImageData(0, 0, gridW, gridH);
  const data = imgData.data;

  // Compute luminance array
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
    // Atkinson error diffusion (distributes 6/8 of error for crisp high-contrast hardware LCD look)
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

// Pure DOM builder used by CodeMirror 6 WidgetType for inline Markdown images
export function createHardwareImageDom(
  rawSrc: string,
  alt: string,
  initialMode: DitherMode = 'atkinson'
): HTMLElement {
  let currentMode: DitherMode = initialMode;
  const resolvedSrc = resolveVaultImageSrc(rawSrc);

  const frame = document.createElement('div');
  frame.className = 'hw-image-frame';
  frame.title = 'Click image to toggle RAW / BAYER / ATKINSON LCD mode';

  const bar = document.createElement('div');
  bar.className = 'hw-image-bar';
  bar.onmousedown = (e) => e.stopPropagation();
  bar.onclick = (e) => e.stopPropagation();

  const label = document.createElement('span');
  label.textContent = (alt || rawSrc.split('/').pop() || 'IMAGE').toUpperCase().slice(0, 28);

  const modesWrap = document.createElement('div');
  modesWrap.className = 'hw-image-modes';

  const viewport = document.createElement('div');
  viewport.className = 'hw-image-viewport';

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
      // Close any other open image bars first
      document.querySelectorAll('.hw-image-frame.is-controls-open').forEach((el) => {
        if (el !== frame) el.classList.remove('is-controls-open');
      });
      document.addEventListener('mousedown', onOutsideClick);
    } else {
      document.removeEventListener('mousedown', onOutsideClick);
    }
  };

  const img = document.createElement('img');
  img.alt = alt;
  img.crossOrigin = 'anonymous';
  img.src = resolvedSrc;

  const canvas = document.createElement('canvas');
  canvas.style.display = 'none';

  const buttons: Record<DitherMode, HTMLButtonElement> = {
    raw: document.createElement('button'),
    bayer: document.createElement('button'),
    atkinson: document.createElement('button'),
  };

  const labels: Record<DitherMode, string> = {
    raw: 'RAW',
    bayer: 'BAYER',
    atkinson: 'ATKIN',
  };

  const applyMode = () => {
    (['raw', 'bayer', 'atkinson'] as DitherMode[]).forEach((m) => {
      buttons[m].className = `hw-image-mode-btn ${currentMode === m ? 'is-active' : ''}`;
    });

    if (currentMode === 'raw') {
      img.style.display = 'block';
      canvas.style.display = 'none';
    } else if (img.complete && img.naturalWidth > 0) {
      try {
        renderDitheredToCanvas(img, canvas, currentMode);
        img.style.display = 'none';
        canvas.style.display = 'block';
      } catch {
        img.style.display = 'block';
        canvas.style.display = 'none';
      }
    } else {
      // Keep raw img mounted until onload triggers dithering
      img.style.display = 'block';
      canvas.style.display = 'none';
    }
  };

  (['raw', 'bayer', 'atkinson'] as DitherMode[]).forEach((m) => {
    const btn = buttons[m];
    btn.type = 'button';
    btn.textContent = labels[m];
    btn.onmousedown = (e) => e.preventDefault();
    btn.onclick = (e) => {
      e.preventDefault();
      e.stopPropagation();
      currentMode = m;
      applyMode();
    };
    modesWrap.appendChild(btn);
  });

  img.onload = () => applyMode();
  img.onerror = () => {
    viewport.innerHTML = `<div style="padding:12px;font-family:var(--font-chrome);font-size:10px;color:var(--lcd-3);">IMG NOT FOUND: ${rawSrc}</div>`;
  };

  bar.appendChild(label);
  bar.appendChild(modesWrap);
  viewport.appendChild(img);
  viewport.appendChild(canvas);
  frame.appendChild(bar);
  frame.appendChild(viewport);
  applyMode();

  return frame;
}
