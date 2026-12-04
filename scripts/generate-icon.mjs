import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

// 16x16 pixel-art design for NT-01 Field Pad Windows ICO (nearest-neighbor scaled to 16, 32, 48, 64, 128, 256)
// Palette tokens matching NT-01 Hardware Shell + 4-Tone LCD + Warm E-Ink + Braun Orange LED
const PALETTE = {
  '.': [0, 0, 0, 0],           // transparent
  'K': [36, 33, 30, 255],      // #24211E Ink outline
  'H': [242, 239, 233, 255],   // #F2EFE9 Shell highlight
  'B': [221, 215, 203, 255],   // #DDD7CB Shell base
  'M': [198, 191, 177, 255],   // #C6BFB1 Shell mid
  'S': [127, 120, 108, 255],   // #7F786C Shell shadow
  'Z': [56, 53, 48, 255],      // #383530 LCD bezel
  'L': [197, 204, 168, 255],   // #C5CCA8 LCD glass
  'D': [76, 89, 65, 255],      // #4C5941 LCD dark mid
  'I': [30, 40, 28, 255],      // #1E281C LCD active ink
  'P': [244, 240, 230, 255],   // #F4F0E6 E-Ink paper
  'R': [207, 200, 184, 255],   // #CFC8B8 Paper rule
  'O': [224, 90, 43, 255],     // #E05A2B Braun Orange LED
  'A': [244, 133, 93, 255],    // #F4855D Orange highlight
};

const SPRITE_16 = [
  '..KKKKKKKKKKKK..',
  '.KHHHHHHHHHHHMK.',
  '.KHBBBBBBBBBBOK.',
  '.KHBZZZZZZZZBBK.',
  '.KHBZLLLLLLZBSK.',
  '.KHBZLIIILIZBSK.',
  '.KHBZLLDDLLZBSK.',
  '.KHBZZZZZZZZBSK.',
  '.KHBBBBBBBBBBSK.',
  '.KHBPPPPPPPPBSK.',
  '.KHBPKKKKKPPBSK.',
  '.KHBPPRRRRPPBSK.',
  '.KHBPKKKKPPPBSK.',
  '.KHBPPPPPPPPBSK.',
  '.KMMSSSSSSSSSSK.',
  '..KKKKKKKKKKKK..',
];

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i];
    for (let k = 0; k < 8; k++) {
      c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
    }
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, 'ascii');
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crcBuf]);
}

function encodePng(width, height, rgba) {
  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const stride = width * 4;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    raw[y * (stride + 1)] = 0; // filter none
    rgba.copy(raw, y * (stride + 1) + 1, y * stride, (y + 1) * stride);
  }
  const compressed = zlib.deflateSync(raw, { level: 9 });
  return Buffer.concat([
    sig,
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', compressed),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

function renderSprite(size) {
  const scale = Math.floor(size / 16);
  const offset = Math.floor((size - scale * 16) / 2);
  const buf = Buffer.alloc(size * size * 4);
  for (let y = 0; y < 16; y++) {
    const row = SPRITE_16[y];
    for (let x = 0; x < 16; x++) {
      const [r, g, b, a] = PALETTE[row[x]] ?? [0, 0, 0, 0];
      for (let dy = 0; dy < scale; dy++) {
        for (let dx = 0; dx < scale; dx++) {
          const px = offset + x * scale + dx;
          const py = offset + y * scale + dy;
          const idx = (py * size + px) * 4;
          buf[idx] = r;
          buf[idx + 1] = g;
          buf[idx + 2] = b;
          buf[idx + 3] = a;
        }
      }
    }
  }
  return buf;
}

function buildIco(sizes) {
  const images = sizes.map((size) => ({
    size,
    png: encodePng(size, size, renderSprite(size)),
  }));

  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0); // reserved
  header.writeUInt16LE(1, 2); // ICO type
  header.writeUInt16LE(images.length, 4);

  const dirEntries = [];
  let offset = 6 + images.length * 16;
  for (const img of images) {
    const entry = Buffer.alloc(16);
    entry[0] = img.size >= 256 ? 0 : img.size;
    entry[1] = img.size >= 256 ? 0 : img.size;
    entry[2] = 0; // palette colors
    entry[3] = 0; // reserved
    entry.writeUInt16LE(1, 4); // planes
    entry.writeUInt16LE(32, 6); // bpp
    entry.writeUInt32LE(img.png.length, 8);
    entry.writeUInt32LE(offset, 12);
    dirEntries.push(entry);
    offset += img.png.length;
  }

  return Buffer.concat([header, ...dirEntries, ...images.map((i) => i.png)]);
}

const buildDir = path.join(process.cwd(), 'build');
fs.mkdirSync(buildDir, { recursive: true });
const ico = buildIco([16, 32, 48, 64, 128, 256]);
fs.writeFileSync(path.join(buildDir, 'icon.ico'), ico);
// Also write a 256px PNG for Electron BrowserWindow icon & preview
fs.writeFileSync(path.join(buildDir, 'icon.png'), encodePng(256, 256, renderSprite(256)));
console.log('Generated build/icon.ico and build/icon.png');
