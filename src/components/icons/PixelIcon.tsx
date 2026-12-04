import React from 'react';

// Hand-crafted 8x8 strict logical-pixel bitmaps (rendered at exact 2x = 16x16px by default).
// Zero smooth vector paths, zero external icon libraries, zero mixels.
const BITMAPS = {
  folder: [
    '........',
    '.XXX....',
    'XXXXX...',
    'X......X',
    'X......X',
    'X......X',
    'XXXXXXXX',
    '........',
  ],
  'folder-open': [
    '........',
    '.XXX....',
    'XXXXXXX.',
    'X.....X.',
    '.XXXXXXX',
    '.X.....X',
    '.XXXXXXX',
    '........',
  ],
  note: [
    '.XXXXX..',
    '.X...XX.',
    '.X...XXX',
    '.X.XXX.X',
    '.X.....X',
    '.X.XXX.X',
    '.X.....X',
    '.XXXXXXX',
  ],
  'note-plus': [
    '.XXXX...',
    '.X..X.X.',
    '.X..XXXX',
    '.X..X.X.',
    '.X.....X',
    '.X.XXX.X',
    '.X.....X',
    '.XXXXXXX',
  ],
  'folder-plus': [
    '.....X..',
    '.XX.XXX.',
    'XXXX.X..',
    'X......X',
    'X......X',
    'X......X',
    'XXXXXXXX',
    '........',
  ],
  search: [
    '..XXXX..',
    '.X....X.',
    '.X....X.',
    '.X....X.',
    '..XXXX..',
    '.....XX.',
    '......XX',
    '........',
  ],
  tag: [
    '....XXXX',
    '...X..XX',
    '..X...XX',
    '.X.....X',
    'X.....X.',
    'X....X..',
    '.X..X...',
    '..XX....',
  ],
  graph: [
    'XX....XX',
    'XX...XX.',
    '..X.X...',
    '...XX...',
    '...XX...',
    '..X..X..',
    'XX....XX',
    'XX....XX',
  ],
  sync: [
    '..XXXX..',
    '.X....X.',
    'X....XXX',
    '........',
    '........',
    'XXX....X',
    '.X....X.',
    '..XXXX..',
  ],
  pin: [
    '..XXXX..',
    '...XX...',
    '...XX...',
    '.XXXXXX.',
    '...XX...',
    '...XX...',
    '...XX...',
    '........',
  ],
  'sidebar-left': [
    'XXXXXXXX',
    'X.X....X',
    'X.X....X',
    'X.X....X',
    'X.X....X',
    'X.X....X',
    'X.X....X',
    'XXXXXXXX',
  ],
  'sidebar-right': [
    'XXXXXXXX',
    'X....X.X',
    'X....X.X',
    'X....X.X',
    'X....X.X',
    'X....X.X',
    'X....X.X',
    'XXXXXXXX',
  ],
  focus: [
    'XXX..XXX',
    'X......X',
    'X......X',
    '........',
    '........',
    'X......X',
    'X......X',
    'XXX..XXX',
  ],
  command: [
    '........',
    'X.......',
    '.X......',
    '..X.....',
    '.X......',
    'X...XXXX',
    '........',
    '........',
  ],
  link: [
    '....XXX.',
    '...X...X',
    '..X.XX.X',
    '.X..X...',
    '...X..X.',
    'X.XX.X..',
    'X...X...',
    '.XXX....',
  ],
  outline: [
    'XXXXXXXX',
    '........',
    '..XXXXXX',
    '........',
    '....XXXX',
    '........',
    '..XXXXXX',
    '........',
  ],
  bold: [
    '.XXXXX..',
    '.XX..XX.',
    '.XX..XX.',
    '.XXXXX..',
    '.XX..XX.',
    '.XX..XX.',
    '.XXXXX..',
    '........',
  ],
  italic: [
    '..XXXXX.',
    '....X...',
    '...X....',
    '...X....',
    '..X.....',
    '..X.....',
    '.XXXXX..',
    '........',
  ],
  heading: [
    '.XX..XX.',
    '.XX..XX.',
    '.XX..XX.',
    '.XXXXXX.',
    '.XX..XX.',
    '.XX..XX.',
    '.XX..XX.',
    '........',
  ],
  checklist: [
    'XXXXXXXX',
    'X......X',
    'X....X.X',
    'X...X..X',
    'X.X.X..X',
    'X..X...X',
    'X......X',
    'XXXXXXXX',
  ],
  code: [
    '........',
    '..X..X..',
    '.X....X.',
    'X......X',
    '.X....X.',
    '..X..X..',
    '........',
    '........',
  ],
  callout: [
    'XXXXXXXX',
    'X..XX..X',
    'X..XX..X',
    'X..XX..X',
    'X......X',
    'X..XX..X',
    'X......X',
    'XXXXXXXX',
  ],
  table: [
    'XXXXXXXX',
    'X..X...X',
    'XXXXXXXX',
    'X..X...X',
    'XXXXXXXX',
    'X..X...X',
    'XXXXXXXX',
    '........',
  ],
  divider: [
    '........',
    '........',
    '........',
    'XX.XX.XX',
    'XX.XX.XX',
    '........',
    '........',
    '........',
  ],
  image: [
    'XXXXXXXX',
    'X....X.X',
    'X......X',
    'X..X...X',
    'X.XXX.XX',
    'XXXXXXXX',
    'XXXXXXXX',
    '........',
  ],
  settings: [
    '...XX...',
    '.X.XX.X.',
    '..XXXX..',
    'XXX..XXX',
    'XXX..XXX',
    '..XXXX..',
    '.X.XX.X.',
    '...XX...',
  ],
  vault: [
    'XXXXXXXX',
    'X.XXXX.X',
    'X.X..X.X',
    'X.XXXX.X',
    'X......X',
    'X.XXXX.X',
    'XXXXXXXX',
    '........',
  ],
  trash: [
    '..XXXX..',
    'XXXXXXXX',
    '.X....X.',
    '.X.XX.X.',
    '.X.XX.X.',
    '.X.XX.X.',
    '.XXXXXX.',
    '........',
  ],
  edit: [
    '.....XX.',
    '....XXX.',
    '...XXX..',
    '..XXX...',
    '.XXX....',
    '.XX.....',
    '.X......',
    '........',
  ],
  'chevron-right': [
    '........',
    '..X.....',
    '..XX....',
    '..XXX...',
    '..XX....',
    '..X.....',
    '........',
    '........',
  ],
  'chevron-down': [
    '........',
    '........',
    '.XXXXX..',
    '..XXX...',
    '...X....',
    '........',
    '........',
    '........',
  ],
  minimize: [
    '........',
    '........',
    '........',
    '........',
    '........',
    '.XXXXXX.',
    '.XXXXXX.',
    '........',
  ],
  maximize: [
    'XXXXXXXX',
    'XXXXXXXX',
    'X......X',
    'X......X',
    'X......X',
    'X......X',
    'XXXXXXXX',
    '........',
  ],
  restore: [
    '..XXXXXX',
    '..X....X',
    'XXXXXX.X',
    'X....X.X',
    'X....XXX',
    'X....X..',
    'XXXXXX..',
    '........',
  ],
  close: [
    '........',
    '.XX..XX.',
    '..XXXX..',
    '...XX...',
    '..XXXX..',
    '.XX..XX.',
    '........',
    '........',
  ],
  alert: [
    '...XX...',
    '..XXXX..',
    '..X..X..',
    '.XX..XX.',
    '.XXXXXX.',
    'XXX..XXX',
    'XXXXXXXX',
    '........',
  ],
  cloud: [
    '........',
    '..XXX...',
    '.XXXXX..',
    'XXXXXXX.',
    'XXXXXXXX',
    'XXXXXXXX',
    '........',
    '........',
  ],
  eye: [
    '........',
    '..XXXX..',
    '.X....X.',
    'X..XX..X',
    'X..XX..X',
    '.X....X.',
    '..XXXX..',
    '........',
  ],
  check: [
    '........',
    '......X.',
    '.....XX.',
    '.X..XX..',
    '.XX.X...',
    '..XX....',
    '........',
    '........',
  ],
  plus: [
    '........',
    '...XX...',
    '...XX...',
    '.XXXXXX.',
    '.XXXXXX.',
    '...XX...',
    '...XX...',
    '........',
  ],
  export: [
    '...XX...',
    '..XXXX..',
    '.X.XX.X.',
    '...XX...',
    'X..XX..X',
    'X......X',
    'XXXXXXXX',
    '........',
  ],
  strike: [
    '..XXXX..',
    '.X......',
    '.X......',
    'XXXXXXXX',
    '......X.',
    '......X.',
    '.XXXXX..',
    '........',
  ],
  highlight: [
    '.....XX.',
    '....XXX.',
    '...XXX..',
    '..XXX...',
    '.XXX....',
    'XXX.....',
    'XXXXXXXX',
    '........',
  ],
  'list-bullet': [
    '........',
    'X..XXXXX',
    '........',
    'X..XXXXX',
    '........',
    'X..XXXXX',
    '........',
    '........',
  ],
  'list-num': [
    'X..XXXXX',
    'X.......',
    '........',
    'XX.XXXXX',
    '.X......',
    'XX......',
    '........',
    '........',
  ],
  screw: [
    '..XXXX..',
    '.X....X.',
    'X..XX..X',
    'X..XX..X',
    'X..XX..X',
    'X..XX..X',
    '.X....X.',
    '..XXXX..',
  ],
} as const;

export type PixelIconName = keyof typeof BITMAPS;

interface PixelIconProps {
  name: PixelIconName;
  size?: 16 | 24; // strict integer scale (2x = 16px, 3x = 24px) for 8x8 bitmaps -> ZERO mixels
  color?: string;
  className?: string;
}

export const PixelScrew: React.FC<{ className?: string }> = ({ className }) => (
  <svg
    width={12}
    height={12}
    viewBox="0 0 6 6"
    shapeRendering="crispEdges"
    className={className}
    aria-hidden="true"
    style={{ display: 'block', flexShrink: 0 }}
  >
    {/* 6x6 strict 2px-logical hardware screw */}
    <rect x={1} y={0} width={4} height={1} fill="var(--shell-ink)" />
    <rect x={0} y={1} width={1} height={4} fill="var(--shell-ink)" />
    <rect x={5} y={1} width={1} height={4} fill="var(--shell-ink)" />
    <rect x={1} y={5} width={4} height={1} fill="var(--shell-ink)" />
    <rect x={1} y={1} width={4} height={4} fill="var(--shell-mid)" />
    <rect x={1} y={1} width={3} height={1} fill="var(--shell-hi)" />
    <rect x={1} y={2} width={1} height={2} fill="var(--shell-hi)" />
    <rect x={2} y={2} width={2} height={2} fill="var(--shell-shadow)" />
    <rect x={1} y={3} width={4} height={1} fill="var(--shell-ink)" />
  </svg>
);

export const PixelIcon: React.FC<PixelIconProps> = ({
  name,
  size = 16,
  color = 'currentColor',
  className,
}) => {
  const rows = BITMAPS[name];
  const rects: React.ReactElement[] = [];

  for (let y = 0; y < rows.length; y++) {
    const row = rows[y];
    let runStart = -1;
    for (let x = 0; x <= row.length; x++) {
      const filled = x < row.length && row[x] === 'X';
      if (filled && runStart === -1) {
        runStart = x;
      } else if (!filled && runStart !== -1) {
        rects.push(
          <rect
            key={`${y}-${runStart}`}
            x={runStart}
            y={y}
            width={x - runStart}
            height={1}
            fill={color}
          />
        );
        runStart = -1;
      }
    }
  }

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 8 8"
      shapeRendering="crispEdges"
      className={className}
      aria-hidden="true"
      style={{ display: 'block', flexShrink: 0 }}
    >
      {rects}
    </svg>
  );
};
