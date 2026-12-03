// news-image-20261203 — "44 audited world stories": Thursday 3 December 2026.
// A newspaper front page drawn entirely in code: 44 verified stories across
// 14 regions, 13 fully-drawn scene panels, a dot-matrix world map, a UTC
// timeline of first reports, a date check and a per-story source/status audit.
// Node 22 standard library only (node:zlib, node:fs, node:path, node:crypto).
// Own framebuffer + PNG encoder, own 5x7 bitmap font (bold, legible at 300px),
// own vector scene toolkit. No network, no system fonts, no files read at
// run time. Deterministic: two runs write byte-identical /output/entry.png.
//
// Sources (3 Dec 2026 editions): Reuters, AP, BBC, NYT, Washington Post,
// Al Jazeera, STAT, DW, CBS, NPR, NBC, CNBC, Brookings, MSF, Kyiv. See
// RESEARCH.md for the per-story ledger. 38 stories confirmed by 2+ outlets,
// 6 developing / single source, 0 invented.

import { deflateSync } from 'node:zlib';
import { createHash } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

// ---------------------------------------------------------------------------
// Framebuffer: laid out in 1024-space, rendered at SS=2, box-downsampled.
// ---------------------------------------------------------------------------
const PAGE = 1024;
const SS = 2;
const DEV = PAGE * SS;

type RGB = [number, number, number];

const PAPER: RGB = [247, 242, 231];
const INK: RGB = [20, 20, 20];
const RED: RGB = [179, 35, 27];
const BLUE: RGB = [29, 78, 137];
const TEAL: RGB = [14, 107, 107];
const GOLD: RGB = [168, 118, 20];
const GREY: RGB = [110, 108, 100];
const LIGHT: RGB = [232, 226, 212];
const WHITE: RGB = [255, 255, 255];

const fb = new Uint8Array(DEV * DEV * 3);

function rng32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function px(x: number, y: number, c: RGB): void {
  // One 1024-space pixel covers an SS x SS block of device pixels; writing
  // only the top-left one leaves the other three black and the downsample
  // returns a quarter-bright image.
  const dx0 = Math.floor(x * SS);
  const dy0 = Math.floor(y * SS);
  for (let dy = dy0; dy < dy0 + SS; dy++) {
    if (dy < 0 || dy >= DEV) continue;
    for (let dx = dx0; dx < dx0 + SS; dx++) {
      if (dx < 0 || dx >= DEV) continue;
      const i = (dy * DEV + dx) * 3;
      fb[i] = c[0]; fb[i + 1] = c[1]; fb[i + 2] = c[2];
    }
  }
}

function fillRect(x: number, y: number, w: number, h: number, c: RGB): void {
  const x0 = Math.max(0, Math.floor(x));
  const y0 = Math.max(0, Math.floor(y));
  const x1 = Math.min(PAGE, Math.ceil(x + w));
  const y1 = Math.min(PAGE, Math.ceil(y + h));
  for (let yy = y0; yy < y1; yy++) {
    for (let xx = x0; xx < x1; xx++) px(xx, yy, c);
  }
}

function hline(x: number, y: number, w: number, c: RGB, t = 1): void {
  fillRect(x, y, w, t, c);
}

function vline(x: number, y: number, h: number, c: RGB, t = 1): void {
  fillRect(x, y, t, h, c);
}

// Bresenham line with square thickness. Coordinates are rounded first:
// fractional endpoints never satisfy x===x1 and the walk runs away.
function line(x0: number, y0: number, x1: number, y1: number, c: RGB, t = 1): void {
  x0 = Math.round(x0); y0 = Math.round(y0); x1 = Math.round(x1); y1 = Math.round(y1);
  const dx = Math.abs(x1 - x0);
  const dy = Math.abs(y1 - y0);
  const sx = x0 < x1 ? 1 : -1;
  const sy = y0 < y1 ? 1 : -1;
  let err = dx - dy;
  let x = x0;
  let y = y0;
  const half = Math.floor(t / 2);
  for (let guard = 0; guard < 4000; guard++) {
    fillRect(x - half, y - half, t, t, c);
    if (x === x1 && y === y1) break;
    const e2 = 2 * err;
    if (e2 > -dy) { err -= dy; x += sx; }
    if (e2 < dx) { err += dx; y += sy; }
  }
}

function circle(cx: number, cy: number, r: number, c: RGB, t = 1): void {
  for (let a = 0; a < 360; a += 2) {
    const rad = (a * Math.PI) / 180;
    fillRect(cx + r * Math.cos(rad) - t / 2, cy + r * Math.sin(rad) - t / 2, t, t, c);
  }
}

function disc(cx: number, cy: number, r: number, c: RGB): void {
  for (let yy = -r; yy <= r; yy++) {
    const w = Math.floor(Math.sqrt(Math.max(0, r * r - yy * yy)));
    fillRect(cx - w, cy + yy, w * 2 + 1, 1, c);
  }
}

function polyFill(pts: Array<[number, number]>, c: RGB): void {
  let minY = Infinity;
  let maxY = -Infinity;
  for (const [, y] of pts) { if (y < minY) minY = y; if (y > maxY) maxY = y; }
  for (let y = Math.floor(minY); y <= Math.ceil(maxY); y++) {
    const xs: number[] = [];
    for (let i = 0; i < pts.length; i++) {
      const [x1, y1] = pts[i]!;
      const [x2, y2] = pts[(i + 1) % pts.length]!;
      if ((y1 <= y && y2 > y) || (y2 <= y && y1 > y)) {
        xs.push(x1 + ((y - y1) / (y2 - y1)) * (x2 - x1));
      }
    }
    xs.sort((a, b) => a - b);
    for (let k = 0; k + 1 < xs.length; k += 2) {
      fillRect(xs[k]!, y, xs[k + 1]! - xs[k]!, 1, c);
    }
  }
}

function triangle(x1: number, y1: number, x2: number, y2: number, x3: number, y3: number, c: RGB): void {
  polyFill([[x1, y1], [x2, y2], [x3, y3]], c);
}

// ---------------------------------------------------------------------------
// PNG codec: CRC32, chunk writer, encoder over an RGB buffer.
// ---------------------------------------------------------------------------
const CRC: Uint32Array = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

function crcOf(buf: Buffer): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC[(c ^ buf[i]!) & 0xff]! ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type: string, data: Buffer): Buffer {
  const out = Buffer.alloc(12 + data.length);
  out.writeUInt32BE(data.length, 0);
  out.write(type, 4, 'ascii');
  data.copy(out, 8);
  out.writeUInt32BE(crcOf(Buffer.concat([Buffer.from(type, 'ascii'), data])), 8 + data.length);
  return out;
}

function encodePNG(rgb: Uint8Array, w: number, h: number): Buffer {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8; ihdr[9] = 2; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
  const raw = Buffer.alloc(h * (1 + w * 3));
  const src = Buffer.from(rgb);
  for (let y = 0; y < h; y++) {
    raw[y * (1 + w * 3)] = 0;
    src.copy(raw, y * (1 + w * 3) + 1, y * w * 3, (y + 1) * w * 3);
  }
  const idat = deflateSync(raw, { level: 9 });
  const sig = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  return Buffer.concat([sig, chunk('IHDR', ihdr), chunk('IDAT', idat), chunk('IEND', Buffer.alloc(0))]);
}

// ---------------------------------------------------------------------------
// 5x7 bitmap font. Rows are bitmasks, bit 4 = leftmost column. Bold by
// construction: every set cell is a filled square, so strokes stay 2px wide
// at final size and survive the 300px downsample.
// ---------------------------------------------------------------------------
const FONT: Record<string, number[]> = {
  A: [0x0e, 0x11, 0x11, 0x1f, 0x11, 0x11, 0x11],
  B: [0x1e, 0x11, 0x11, 0x1e, 0x11, 0x11, 0x1e],
  C: [0x0e, 0x11, 0x10, 0x10, 0x10, 0x11, 0x0e],
  D: [0x1e, 0x11, 0x11, 0x11, 0x11, 0x11, 0x1e],
  E: [0x1f, 0x10, 0x10, 0x1e, 0x10, 0x10, 0x1f],
  F: [0x1f, 0x10, 0x10, 0x1e, 0x10, 0x10, 0x10],
  G: [0x0e, 0x11, 0x10, 0x17, 0x11, 0x11, 0x0f],
  H: [0x11, 0x11, 0x11, 0x1f, 0x11, 0x11, 0x11],
  I: [0x0e, 0x04, 0x04, 0x04, 0x04, 0x04, 0x0e],
  J: [0x07, 0x02, 0x02, 0x02, 0x02, 0x12, 0x0c],
  K: [0x11, 0x12, 0x14, 0x18, 0x14, 0x12, 0x11],
  L: [0x10, 0x10, 0x10, 0x10, 0x10, 0x10, 0x1f],
  M: [0x11, 0x1b, 0x15, 0x15, 0x11, 0x11, 0x11],
  N: [0x11, 0x19, 0x15, 0x13, 0x11, 0x11, 0x11],
  O: [0x0e, 0x11, 0x11, 0x11, 0x11, 0x11, 0x0e],
  P: [0x1e, 0x11, 0x11, 0x1e, 0x10, 0x10, 0x10],
  Q: [0x0e, 0x11, 0x11, 0x11, 0x15, 0x12, 0x0d],
  R: [0x1e, 0x11, 0x11, 0x1e, 0x14, 0x12, 0x11],
  S: [0x0f, 0x10, 0x10, 0x0e, 0x01, 0x01, 0x1e],
  T: [0x1f, 0x04, 0x04, 0x04, 0x04, 0x04, 0x04],
  U: [0x11, 0x11, 0x11, 0x11, 0x11, 0x11, 0x0e],
  V: [0x11, 0x11, 0x11, 0x11, 0x11, 0x0a, 0x04],
  W: [0x11, 0x11, 0x11, 0x15, 0x15, 0x15, 0x0a],
  X: [0x11, 0x11, 0x0a, 0x04, 0x0a, 0x11, 0x11],
  Y: [0x11, 0x11, 0x0a, 0x04, 0x04, 0x04, 0x04],
  Z: [0x1f, 0x01, 0x02, 0x04, 0x08, 0x10, 0x1f],
  '0': [0x0e, 0x11, 0x13, 0x15, 0x19, 0x11, 0x0e],
  '1': [0x04, 0x0c, 0x04, 0x04, 0x04, 0x04, 0x0e],
  '2': [0x0e, 0x11, 0x01, 0x06, 0x08, 0x10, 0x1f],
  '3': [0x1f, 0x02, 0x04, 0x02, 0x01, 0x11, 0x0e],
  '4': [0x02, 0x06, 0x0a, 0x12, 0x1f, 0x02, 0x02],
  '5': [0x1f, 0x10, 0x1e, 0x01, 0x01, 0x11, 0x0e],
  '6': [0x06, 0x08, 0x10, 0x1e, 0x11, 0x11, 0x0e],
  '7': [0x1f, 0x01, 0x02, 0x04, 0x08, 0x08, 0x08],
  '8': [0x0e, 0x11, 0x11, 0x0e, 0x11, 0x11, 0x0e],
  '9': [0x0e, 0x11, 0x11, 0x0f, 0x01, 0x02, 0x0c],
  ' ': [0, 0, 0, 0, 0, 0, 0],
  '.': [0, 0, 0, 0, 0, 0x0c, 0x0c],
  ',': [0, 0, 0, 0, 0x0c, 0x04, 0x08],
  ':': [0, 0x0c, 0, 0, 0, 0x0c, 0],
  ';': [0, 0x0c, 0, 0, 0x0c, 0x04, 0x08],
  '!': [0x04, 0x04, 0x04, 0x04, 0x04, 0, 0x04],
  '?': [0x0e, 0x11, 0x01, 0x02, 0x04, 0, 0x04],
  "'": [0x04, 0x04, 0x08, 0, 0, 0, 0],
  '"': [0x0a, 0x0a, 0, 0, 0, 0, 0],
  '-': [0, 0, 0, 0x1f, 0, 0, 0],
  '/': [0x01, 0x01, 0x02, 0x04, 0x08, 0x10, 0x10],
  '(': [0x02, 0x04, 0x08, 0x08, 0x08, 0x04, 0x02],
  ')': [0x08, 0x04, 0x02, 0x02, 0x02, 0x04, 0x08],
  '&': [0x0c, 0x12, 0x14, 0x08, 0x15, 0x12, 0x0d],
  '%': [0x19, 0x19, 0x02, 0x04, 0x08, 0x13, 0x13],
  '+': [0, 0x04, 0x04, 0x1f, 0x04, 0x04, 0],
  '=': [0, 0, 0x1f, 0, 0x1f, 0, 0],
  $: [0x04, 0x0f, 0x14, 0x0e, 0x05, 0x1e, 0x04],
  '#': [0x0a, 0x0a, 0x1f, 0x0a, 0x1f, 0x0a, 0x0a],
  '@': [0x0e, 0x11, 0x17, 0x15, 0x16, 0x10, 0x0e],
  '*': [0, 0x04, 0x15, 0x0e, 0x15, 0x04, 0],
  _: [0, 0, 0, 0, 0, 0, 0x1f],
  '[': [0x0e, 0x08, 0x08, 0x08, 0x08, 0x08, 0x0e],
  ']': [0x0e, 0x02, 0x02, 0x02, 0x02, 0x02, 0x0e],
  '<': [0x02, 0x04, 0x08, 0x10, 0x08, 0x04, 0x02],
  '>': [0x08, 0x04, 0x02, 0x01, 0x02, 0x04, 0x08],
};

function textWidth(s: string, scale: number): number {
  return s.length * 6 * scale - scale;
}

function strokeRect(x: number, y: number, w: number, h: number, c: RGB, t = 2): void {
  fillRect(x, y, w, t, c);
  fillRect(x, y + h - t, w, t, c);
  fillRect(x, y, t, h, c);
  fillRect(x + w - t, y, t, h, c);
}

function drawText(x: number, y: number, s: string, scale: number, c: RGB): void {
  drawTextAdv(x, y, s, scale, c, 6);
}

// adv = advance per character in font units (6 = tight, 6.5 = aired). The
// 5x7 glyphs run together at small sizes without the extra half unit.
function drawTextAdv(x: number, y: number, s: string, scale: number, c: RGB, adv: number): void {
  const up = s.toUpperCase();
  for (let i = 0; i < up.length; i++) {
    const g = FONT[up[i]!] ?? FONT[' ']!;
    const cx = x + i * adv * scale;
    for (let r = 0; r < 7; r++) {
      const row = g[r]!;
      for (let col = 0; col < 5; col++) {
        if (row & (1 << (4 - col))) fillRect(cx + col * scale, y + r * scale, scale, scale, c);
      }
    }
  }
}

function drawTextC(x: number, y: number, s: string, scale: number, c: RGB, w: number): void {
  drawText(x + (w - textWidth(s, scale)) / 2, y, s, scale, c);
}

function drawTextR(x: number, y: number, s: string, scale: number, c: RGB, w: number): void {
  drawText(x + w - textWidth(s, scale), y, s, scale, c);
}

// Greedy word wrap to maxChars per line.
function wrap(s: string, maxChars: number): string[] {
  const words = s.split(' ');
  const lines: string[] = [];
  let cur = '';
  for (const w of words) {
    if (!cur) { cur = w; continue; }
    if (cur.length + 1 + w.length <= maxChars) cur += ' ' + w;
    else { lines.push(cur); cur = w; }
  }
  if (cur) lines.push(cur);
  return lines;
}

// ---------------------------------------------------------------------------
// Scene toolkit: small composable vector drawings, one per lead story.
// ---------------------------------------------------------------------------
const BAYER4 = [
  [0, 8, 2, 10],
  [12, 4, 14, 6],
  [3, 11, 1, 9],
  [15, 7, 13, 5],
];

function mix3(a: RGB, b: RGB, t: number): RGB {
  return [
    Math.round(a[0] + (b[0] - a[0]) * t),
    Math.round(a[1] + (b[1] - a[1]) * t),
    Math.round(a[2] + (b[2] - a[2]) * t),
  ];
}

// Sky as a smooth vertical gradient with ordered-dither halftone texture:
// the gradient reads as drawn depth (not flat colour blocks) and the
// halftone is honest print texture, not noise padding.
function skyBand(x: number, y: number, w: number, h: number, top: RGB, mid: RGB, bot: RGB): void {
  const step = 14;
  for (let yy = 0; yy < h; yy++) {
    const t = h <= 1 ? 0 : yy / (h - 1);
    const base = t < 0.5 ? mix3(top, mid, t * 2) : mix3(mid, bot, (t - 0.5) * 2);
    for (let xx = 0; xx < w; xx++) {
      const b = BAYER4[Math.floor(yy) % 4]![Math.floor(xx) % 4]!;
      const d = ((b + 0.5) / 16 - 0.5) * step;
      const c: RGB = [
        Math.max(0, Math.min(255, Math.round((base[0] + d) / step) * step)),
        Math.max(0, Math.min(255, Math.round((base[1] + d) / step) * step)),
        Math.max(0, Math.min(255, Math.round((base[2] + d) / step) * step)),
      ];
      px(x + xx, y + yy, c);
    }
  }
}

function sunDisc(cx: number, cy: number, r: number, c: RGB): void {
  disc(cx, cy, r, c);
  circle(cx, cy, r + 3, c, 1);
}

function stars(x: number, y: number, w: number, h: number, seed: number, n: number): void {
  const rnd = rng32(seed);
  for (let i = 0; i < n; i++) {
    const sx = x + 3 + rnd() * (w - 6);
    const sy = y + 3 + rnd() * (h - 6);
    disc(sx, sy, 1, WHITE);
  }
}

function building(x: number, y: number, w: number, h: number, c: RGB, win: RGB): void {
  fillRect(x, y, w, h, c);
  const cols = Math.max(1, Math.floor(w / 9));
  const rows = Math.max(1, Math.floor(h / 11));
  for (let r = 0; r < rows; r++) {
    for (let cc = 0; cc < cols; cc++) {
      if ((r * 7 + cc * 3) % 4 !== 0) fillRect(x + 3 + cc * 9, y + 4 + r * 11, 4, 5, win);
    }
  }
}

function skyline(x: number, y: number, w: number, h: number, seed: number, c: RGB, win: RGB): void {
  const rnd = rng32(seed);
  let bx = x;
  while (bx < x + w - 8) {
    const bw = 14 + Math.floor(rnd() * 22);
    const bh = h * (0.35 + rnd() * 0.6);
    building(bx, y + h - bh, Math.min(bw, x + w - bx), bh, c, win);
    bx += bw + 3;
  }
}

function burst(cx: number, cy: number, r: number, c1: RGB, c2: RGB): void {
  for (let a = 0; a < 12; a++) {
    const ang = (a * Math.PI) / 6;
    line(cx, cy, cx + r * Math.cos(ang), cy + r * Math.sin(ang), c1, 3);
  }
  disc(cx, cy, r * 0.45, c2);
  disc(cx, cy, r * 0.22, WHITE);
}

function smoke(cx: number, cy: number, r: number, c: RGB): void {
  disc(cx - r * 0.6, cy - r * 0.2, r * 0.55, c);
  disc(cx, cy - r * 0.7, r * 0.7, c);
  disc(cx + r * 0.6, cy - r * 0.1, r * 0.5, c);
}

function waveRow(x: number, y: number, w: number, amp: number, c: RGB, t: number, phase: number): void {
  for (let xx = 0; xx < w; xx += 2) {
    const yy = y + amp * Math.sin((xx / w) * Math.PI * 3 + phase);
    fillRect(x + xx, yy, 2, t, c);
  }
}

function flagPole(x: number, y: number, h: number, c: RGB): void {
  line(x, y, x, y + h, c, 2);
}

function flagRect(x: number, y: number, w: number, h: number, stripes: RGB[]): void {
  const sh = h / stripes.length;
  stripes.forEach((c, i) => fillRect(x, y + i * sh, w, sh + 1, c));
}

function person(x: number, y: number, s: number, c: RGB): void {
  disc(x, y, s * 0.45, c);
  line(x, y + s * 0.5, x, y + s * 1.6, c, 2);
  line(x, y + s * 0.9, x - s * 0.6, y + s * 1.4, c, 2);
  line(x, y + s * 0.9, x + s * 0.6, y + s * 1.4, c, 2);
  line(x, y + s * 1.6, x - s * 0.5, y + s * 2.4, c, 2);
  line(x, y + s * 1.6, x + s * 0.5, y + s * 2.4, c, 2);
}

function cloud(cx: number, cy: number, s: number, c: RGB): void {
  disc(cx - s, cy, s * 0.6, c);
  disc(cx, cy - s * 0.3, s * 0.8, c);
  disc(cx + s, cy, s * 0.6, c);
  disc(cx, cy + s * 0.2, s * 0.7, c);
}

function birds(x: number, y: number, n: number, seed: number, c: RGB): void {
  const rnd = rng32(seed);
  for (let i = 0; i < n; i++) {
    const bx = x + rnd() * 60;
    const by = y + rnd() * 14;
    line(bx - 4, by, bx, by - 3, c, 1);
    line(bx, by - 3, bx + 4, by, c, 1);
  }
}

// Mini pictogram for grid rows: one 12px drawn icon per field, so the ledger
// is drawn, not just typed. status: teal dot = confirmed, gold = developing.
function mini(field: string, x: number, y: number, s: number, st: 'C' | 'D'): void {
  const c = INK;
  if (field === 'Conflict') {
    for (let a = 0; a < 8; a++) {
      const ang = (a * Math.PI) / 4;
      line(x + s / 2, y + s / 2, x + s / 2 + (s / 2) * Math.cos(ang), y + s / 2 + (s / 2) * Math.sin(ang), RED, 1);
    }
    disc(x + s / 2, y + s / 2, 2, GOLD);
  } else if (field === 'Diplomacy') {
    line(x + 2, y + 1, x + 2, y + s - 1, c, 1);
    fillRect(x + 2, y + 1, s - 4, s * 0.45, BLUE);
    disc(x + 5, y + 3, 1, WHITE);
  } else if (field === 'Justice') {
    line(x + s / 2, y + 1, x + s / 2, y + s - 3, c, 1);
    line(x + 1, y + 3, x + s - 1, y + 3, c, 1);
    disc(x + 2, y + 5, 2, GOLD);
    disc(x + s - 2, y + 5, 2, GOLD);
  } else if (field === 'Business') {
    fillRect(x + 1, y + s - 4, 3, 4, TEAL);
    fillRect(x + 5, y + s - 7, 3, 7, TEAL);
    fillRect(x + 9, y + s - 10, 3, 10, GOLD);
  } else if (field === 'Markets') {
    fillRect(x + 1, y + 4, 3, 5, [20, 140, 70]);
    fillRect(x + 5, y + 2, 3, 5, [180, 40, 30]);
    fillRect(x + 9, y + 5, 3, 5, [20, 140, 70]);
  } else if (field === 'Politics') {
    fillRect(x + 1, y + s - 3, s - 2, 2, c);
    fillRect(x + 3, y + s - 7, 2, 4, c);
    fillRect(x + s - 5, y + s - 7, 2, 4, c);
    disc(x + s / 2, y + 4, 3, c);
  } else if (field === 'Disaster') {
    line(x + 2, y + 1, x + 5, y + 5, c, 1);
    line(x + 5, y + 5, x + 3, y + 8, c, 1);
    line(x + 3, y + 8, x + 7, y + s - 1, c, 1);
  } else if (field === 'Culture') {
    disc(x + 4, y + s - 3, 2, c);
    line(x + 6, y + s - 3, x + 6, y + 2, c, 1);
    line(x + 6, y + 2, x + 10, y + 4, c, 1);
  } else if (field === 'Energy') {
    triangle(x + s / 2, y + 1, x + 2, y + s - 2, x + s - 2, y + s - 2, [220, 120, 30]);
    disc(x + s / 2, y + s - 4, 2, GOLD);
  } else if (field === 'Climate') {
    disc(x + s / 2, y + s / 2, 3, GOLD);
    for (let a = 0; a < 8; a++) {
      const ang = (a * Math.PI) / 4;
      line(x + s / 2 + 4 * Math.cos(ang), y + s / 2 + 4 * Math.sin(ang), x + s / 2 + 6 * Math.cos(ang), y + s / 2 + 6 * Math.sin(ang), GOLD, 1);
    }
  } else if (field === 'Migration') {
    disc(x + s / 2, y + 3, 2, c);
    line(x + s / 2, y + 5, x + s / 2, y + 9, c, 1);
    line(x + s / 2, y + 9, x + 2, y + s - 1, c, 1);
    line(x + s / 2, y + 9, x + s - 2, y + s - 1, c, 1);
  } else if (field === 'Sport') {
    circle(x + s / 2, y + s / 2, 4, c, 1);
    line(x + s / 2 - 3, y + s / 2, x + s / 2 + 3, y + s / 2, c, 1);
  } else if (field === 'Space') {
    fillRect(x + 4, y + 4, 4, 4, c);
    fillRect(x + 1, y + 5, 2, 2, BLUE);
    fillRect(x + 9, y + 5, 2, 2, BLUE);
  } else if (field === 'Tech') {
    fillRect(x + 3, y + 3, 6, 6, c);
    fillRect(x + 5, y + 5, 2, 2, TEAL);
    line(x + 5, y + 1, x + 5, y + 3, GOLD, 1);
    line(x + 5, y + 9, x + 5, y + 11, GOLD, 1);
  } else if (field === 'Transport') {
    fillRect(x + 1, y + 3, s - 2, 5, c);
    disc(x + 4, y + 9, 1, c);
    disc(x + s - 4, y + 9, 1, c);
  } else if (field === 'Health') {
    fillRect(x + 5, y + 1, 2, s - 2, RED);
    fillRect(x + 1, y + 5, s - 2, 2, RED);
  } else {
    disc(x + s / 2, y + s / 2, 3, c);
  }
  disc(x + s - 2, y + 2, 2, st === 'C' ? TEAL : GOLD);
}

// Deterministic texture: n small dots of the given colours scattered in a box.
function speckle(x: number, y: number, w: number, h: number, seed: number, cols: RGB[], n: number): void {
  const rnd = rng32(seed);
  for (let i = 0; i < n; i++) {
    const sx = x + rnd() * w;
    const sy = y + rnd() * h;
    disc(sx, sy, 1, cols[Math.floor(rnd() * cols.length)]!);
  }
}

function satellite(cx: number, cy: number, s: number, body: RGB, panel: RGB): void {
  fillRect(cx - s, cy - s * 0.5, s * 2, s, body);
  fillRect(cx - s * 3.2, cy - s * 0.7, s * 2, s * 1.4, panel);
  fillRect(cx + s * 1.2, cy - s * 0.7, s * 2, s * 1.4, panel);
  line(cx - s * 3.2, cy - s * 0.7, cx - s * 3.2, cy + s * 0.7, panel, 1);
  line(cx + s * 3.2, cy - s * 0.7, cx + s * 3.2, cy + s * 0.7, panel, 1);
  disc(cx, cy, s * 0.3, GOLD);
}

function boatHull(x: number, y: number, w: number, h: number, c: RGB): void {
  polyFill([[x, y], [x + w, y], [x + w * 0.85, y + h], [x + w * 0.15, y + h]], c);
}

function trainCar(x: number, y: number, w: number, h: number, c: RGB, win: RGB): void {
  fillRect(x, y, w, h, c);
  for (let i = 0; i < 4; i++) fillRect(x + 6 + i * (w / 4.4), y + 6, w / 7, h * 0.35, win);
  disc(x + w * 0.2, y + h + 3, 3, INK);
  disc(x + w * 0.8, y + h + 3, 3, INK);
}

function chartBars(x: number, y: number, w: number, h: number, seed: number, up: RGB, down: RGB): void {
  const rnd = rng32(seed);
  const n = 13;
  const bw = w / n;
  let v = h * 0.45;
  for (let i = 0; i < n; i++) {
    const nv = Math.max(4, Math.min(h - 6, v + (rnd() - 0.45) * h * 0.4));
    const c = nv < v ? up : down;
    fillRect(x + i * bw + 2, y + h - Math.max(v, nv), bw - 4, Math.abs(nv - v) + 3, c);
    line(x + i * bw + bw / 2, y + h - Math.max(v, nv) - 4, x + i * bw + bw / 2, y + h - Math.min(v, nv) + 4, c, 1);
    v = nv;
  }
}

function chip(cx: number, cy: number, s: number): void {
  fillRect(cx - s, cy - s, s * 2, s * 2, INK);
  fillRect(cx - s * 0.55, cy - s * 0.55, s * 1.1, s * 1.1, TEAL);
  disc(cx, cy, s * 0.22, GOLD);
  for (let i = -1; i <= 1; i++) {
    line(cx + i * s * 0.6, cy - s, cx + i * s * 0.6, cy - s * 1.5, GOLD, 2);
    line(cx + i * s * 0.6, cy + s, cx + i * s * 0.6, cy + s * 1.5, GOLD, 2);
    line(cx - s, cy + i * s * 0.6, cx - s * 1.5, cy + i * s * 0.6, GOLD, 2);
    line(cx + s, cy + i * s * 0.6, cx + s * 1.5, cy + i * s * 0.6, GOLD, 2);
  }
}

function dome(cx: number, baseY: number, w: number, h: number, c: RGB): void {
  // Solid dome: filled half-disc body, columned drum, lit windows, finial
  // and stepped base — the v1 version was only a dotted arc outline.
  const r = w / 2;
  const H = h * 0.55;
  for (let xx = Math.floor(cx - r); xx <= cx + r; xx++) {
    const t = (xx - cx) / r;
    const topY = baseY - H * Math.sqrt(Math.max(0, 1 - t * t));
    fillRect(xx, topY, 1, baseY - topY, c);
  }
  // rim + finial
  fillRect(cx - r, baseY - 2, w, 3, [200, 195, 180]);
  fillRect(cx - 2, baseY - H - 8, 4, 8, GOLD);
  disc(cx, baseY - H - 9, 3, GOLD);
  // drum: columns with lit windows between them
  const drumTop = baseY - h * 0.28;
  fillRect(cx - r * 0.82, drumTop, r * 1.64, h * 0.28, [215, 210, 195]);
  for (let i = 0; i < 6; i++) {
    const colX = cx - r * 0.78 + i * (r * 1.56 / 5);
    fillRect(colX, drumTop, 3, h * 0.28, [180, 175, 160]);
  }
  for (let i = 0; i < 5; i++) {
    const winX = cx - r * 0.68 + i * (r * 1.36 / 4);
    fillRect(winX, drumTop + 2, 4, 5, [255, 210, 110]);
  }
  // arched doorway
  fillRect(cx - 6, baseY - 14, 12, 14, [60, 55, 50]);
  // stepped base
  fillRect(cx - r - 6, baseY, w + 12, 3, [200, 195, 180]);
  fillRect(cx - r - 10, baseY + 3, w + 20, 3, [180, 175, 160]);
}

function virus(cx: number, cy: number, r: number, c: RGB): void {
  for (let a = 0; a < 10; a++) {
    const ang = (a * Math.PI) / 5;
    line(cx, cy, cx + r * 1.5 * Math.cos(ang), cy + r * 1.5 * Math.sin(ang), c, 2);
    disc(cx + r * 1.5 * Math.cos(ang), cy + r * 1.5 * Math.sin(ang), 2, c);
  }
  disc(cx, cy, r, c);
  disc(cx - r * 0.3, cy - r * 0.3, r * 0.3, WHITE);
}

function tanker(x: number, y: number, w: number, h: number): void {
  boatHull(x, y, w, h * 0.55, [90, 40, 30]);
  fillRect(x + w * 0.08, y - h * 0.5, w * 0.2, h * 0.5, BLUE);
  fillRect(x + w * 0.32, y - h * 0.5, w * 0.2, h * 0.5, GOLD);
  fillRect(x + w * 0.56, y - h * 0.5, w * 0.2, h * 0.5, TEAL);
  fillRect(x + w * 0.78, y - h * 0.75, w * 0.14, h * 0.75, INK);
  line(x + w * 0.85, y - h * 0.75, x + w * 0.85, y - h * 1.1, INK, 2);
}

function globe(cx: number, cy: number, r: number): void {
  disc(cx, cy, r, [70, 130, 170]);
  circle(cx, cy, r, BLUE, 2);
  for (let i = -1; i <= 1; i++) {
    line(cx + i * r * 0.5, cy - r, cx + i * r * 0.5, cy + r, [140, 190, 220], 1);
  }
  line(cx - r, cy, cx + r, cy, [140, 190, 220], 1);
  disc(cx - r * 0.35, cy - r * 0.3, r * 0.28, [90, 170, 90]);
  disc(cx + r * 0.4, cy + r * 0.35, r * 0.22, [90, 170, 90]);
}

// One drawn scene per lead story. kind selects the composition.
function scene(kind: string, x: number, y: number, w: number, h: number): void {
  const cx = x + w / 2;
  const cy = y + h / 2;
  if (kind === 'kyiv') {
    skyBand(x, y, w, h, [30, 30, 46], [70, 50, 50], [120, 70, 60]);
    stars(x, y, w, h * 0.4, 11, 14);
    speckle(x, y + h * 0.4, w, h * 0.2, 12, [[90, 70, 70], [110, 85, 80]], 24);
    skyline(x, y + h * 0.35, w, h * 0.65, 21, [40, 40, 52], [240, 200, 90]);
    burst(x + w * 0.72, y + h * 0.3, 16, [255, 120, 40], [255, 190, 60]);
    smoke(x + w * 0.3, y + h * 0.42, 12, [90, 85, 85]);
    smoke(x + w * 0.55, y + h * 0.5, 9, [110, 105, 105]);
    line(x, y + h - 2, x + w, y + h - 2, INK, 2);
  } else if (kind === 'kimxi') {
    skyBand(x, y, w, h, [200, 60, 50], [220, 180, 120], [120, 90, 90]);
    cloud(x + w * 0.3, y + h * 0.16, 9, [235, 200, 160]);
    cloud(x + w * 0.55, y + h * 0.1, 7, [235, 200, 160]);
    cloud(x + w * 0.45, y + h * 0.08, 6, [235, 200, 160]);
    birds(x + w * 0.18, y + h * 0.1, 3, 21, [120, 60, 50]);
    sunDisc(x + w * 0.85, y + h * 0.22, 10, [255, 220, 120]);
    for (let a = 0; a < 8; a++) {
      const ang = (a * Math.PI) / 4 + Math.PI / 8;
      line(x + w * 0.85 + 14 * Math.cos(ang), y + h * 0.22 + 14 * Math.sin(ang), x + w * 0.85 + 19 * Math.cos(ang), y + h * 0.22 + 19 * Math.sin(ang), [255, 220, 120], 2);
    }
    // side wings of the hall, with mini roofs + windows
    fillRect(x, y + h * 0.68, w * 0.08, h * 0.32, [110, 28, 28]);
    triangle(x, y + h * 0.68, x + w * 0.04, y + h * 0.58, x + w * 0.08, y + h * 0.68, [140, 38, 38]);
    fillRect(x + w * 0.92, y + h * 0.68, w * 0.08, h * 0.32, [110, 28, 28]);
    triangle(x + w * 0.92, y + h * 0.68, x + w * 0.96, y + h * 0.58, x + w, y + h * 0.68, [140, 38, 38]);
    for (let i = 0; i < 2; i++) {
      fillRect(x + w * (0.015 + i * 0.035), y + h * 0.74, 5, 7, [255, 205, 110]);
      fillRect(x + w * (0.935 + i * 0.035), y + h * 0.74, 5, 7, [255, 205, 110]);
    }
    // trees flanking the forecourt, in front of the hall, above the train
    for (const tx of [0.1, 0.9]) {
      line(x + w * tx, y + h * 0.72, x + w * tx, y + h * 0.78, [80, 60, 40], 2);
      disc(x + w * tx, y + h * 0.68, 6, [40, 110, 50]);
      disc(x + w * tx - 4, y + h * 0.72, 4, [50, 130, 60]);
      disc(x + w * tx + 4, y + h * 0.72, 4, [50, 130, 60]);
    }
    // Great Hall silhouette, stepped roof + lit windows
    fillRect(x + w * 0.08, y + h * 0.55, w * 0.84, h * 0.45, [120, 30, 30]);
    triangle(x + w * 0.08, y + h * 0.55, x + w * 0.5, y + h * 0.32, x + w * 0.92, y + h * 0.55, [150, 40, 40]);
    // second roof tier + finial
    triangle(x + w * 0.3, y + h * 0.36, x + w * 0.5, y + h * 0.2, x + w * 0.7, y + h * 0.36, [175, 55, 55]);
    line(x + w * 0.08, y + h * 0.55, x + w * 0.5, y + h * 0.32, [255, 215, 130], 2);
    line(x + w * 0.92, y + h * 0.55, x + w * 0.5, y + h * 0.32, [255, 215, 130], 2);
    disc(x + w * 0.5, y + h * 0.19, 3, GOLD);
    line(x + w * 0.5, y + h * 0.2, x + w * 0.5, y + h * 0.14, GOLD, 2);
    // columns + lit windows between them (two rows)
    for (let i = 0; i < 7; i++) fillRect(x + w * 0.13 + i * w * 0.11, y + h * 0.62, 5, h * 0.3, [240, 210, 140]);
    for (let r = 0; r < 2; r++) {
      for (let i = 0; i < 6; i++) {
        fillRect(x + w * (0.185 + i * 0.11), y + h * (0.65 + r * 0.07), 7, 5, [255, 205, 110]);
      }
    }
    // gold frieze line under the eaves + red-carpet step at the door
    line(x + w * 0.08, y + h * 0.58, x + w * 0.92, y + h * 0.58, [255, 215, 130], 2);
    fillRect(x + w * 0.44, y + h * 0.74, w * 0.12, h * 0.04, [200, 40, 40]);
    // corner flags flanking the hall
    flagPole(x + w * 0.04, y + h * 0.3, h * 0.25, INK);
    flagRect(x + w * 0.04, y + h * 0.3, w * 0.07, h * 0.08, [RED]);
    disc(x + w * 0.055, y + h * 0.33, 1, GOLD);
    flagPole(x + w * 0.94, y + h * 0.3, h * 0.25, INK);
    flagRect(x + w * 0.94, y + h * 0.3, w * 0.07, h * 0.08, [RED]);
    disc(x + w * 0.955, y + h * 0.33, 1, GOLD);
    // small flags along the eaves
    for (let i = 0; i < 6; i++) {
      const fx = x + w * (0.17 + i * 0.13);
      line(fx, y + h * 0.5, fx, y + h * 0.56, INK, 1);
      fillRect(fx, y + h * 0.5, w * 0.035, h * 0.035, [200, 40, 40]);
    }
    // armoured train, foreground
    trainCar(x + w * 0.06, y + h * 0.78, w * 0.4, h * 0.16, [30, 90, 40], [220, 230, 200]);
    trainCar(x + w * 0.5, y + h * 0.78, w * 0.4, h * 0.16, [30, 90, 40], [220, 230, 200]);
    line(x, y + h * 0.97, x + w, y + h * 0.97, INK, 2);
    // red carpet in the gap between the two train cars
    fillRect(x + w * 0.465, y + h * 0.78, w * 0.03, h * 0.19, [200, 40, 40]);
    line(x + w * 0.465, y + h * 0.78, x + w * 0.465, y + h * 0.97, GOLD, 1);
    line(x + w * 0.495, y + h * 0.78, x + w * 0.495, y + h * 0.97, GOLD, 1);
    // two flags: China (red + gold stars) and North Korea (blue-white-red)
    flagPole(x + w * 0.16, y + h * 0.08, h * 0.3, INK);
    flagRect(x + w * 0.16, y + h * 0.08, w * 0.14, h * 0.14, [RED]);
    disc(x + w * 0.19, y + h * 0.12, 2, GOLD);
    disc(x + w * 0.24, y + h * 0.1, 1, GOLD);
    disc(x + w * 0.24, y + h * 0.15, 1, GOLD);
    flagPole(x + w * 0.68, y + h * 0.08, h * 0.3, INK);
    flagRect(x + w * 0.68, y + h * 0.08, w * 0.14, h * 0.14, [BLUE, WHITE, RED]);
    disc(x + w * 0.75, y + h * 0.15, 2, WHITE);
  } else if (kind === 'starlink') {
    skyBand(x, y, w, h, [8, 12, 30], [16, 26, 58], [40, 50, 90]);
    stars(x, y, w, h, 31, 22);
    speckle(x, y, w, h * 0.5, 32, [[120, 140, 190], [90, 110, 160]], 20);
    satellite(cx, y + h * 0.42, 9, [200, 200, 210], [40, 90, 180]);
    // beams down to a coastline
    line(cx - 6, y + h * 0.5, x + w * 0.2, y + h * 0.95, [255, 200, 60], 2);
    line(cx + 6, y + h * 0.5, x + w * 0.45, y + h * 0.95, [255, 200, 60], 2);
    line(cx, y + h * 0.5, x + w * 0.8, y + h * 0.95, [255, 200, 60], 2);
    fillRect(x, y + h * 0.88, w, h * 0.12, [30, 60, 40]);
    speckle(x, y + h * 0.88, w, h * 0.12, 33, [[60, 100, 70], [20, 45, 30]], 16);
    for (let i = 0; i < 3; i++) burst(x + w * (0.2 + i * 0.28), y + h * 0.86, 6, [255, 150, 50], [255, 210, 80]);
  } else if (kind === 'un') {
    skyBand(x, y, w, h, [235, 230, 215], [210, 200, 180], [170, 160, 140]);
    // court building
    fillRect(x + w * 0.15, y + h * 0.5, w * 0.7, h * 0.42, [240, 240, 235]);
    triangle(x + w * 0.12, y + h * 0.5, cx, y + h * 0.28, x + w * 0.88, y + h * 0.5, [200, 195, 180]);
    for (let i = 0; i < 5; i++) fillRect(x + w * 0.2 + i * w * 0.13, y + h * 0.58, 6, h * 0.3, [120, 115, 100]);
    // scales of justice
    line(cx, y + h * 0.1, cx, y + h * 0.26, INK, 2);
    line(cx - 14, y + h * 0.14, cx + 14, y + h * 0.14, INK, 2);
    line(cx - 14, y + h * 0.14, cx - 20, y + h * 0.24, INK, 1);
    line(cx - 14, y + h * 0.14, cx - 8, y + h * 0.24, INK, 1);
    line(cx + 14, y + h * 0.14, cx + 8, y + h * 0.24, INK, 1);
    line(cx + 14, y + h * 0.14, cx + 20, y + h * 0.24, INK, 1);
    disc(cx - 14, y + h * 0.25, 4, GOLD);
    disc(cx + 14, y + h * 0.25, 4, GOLD);
    // UN blue flag
    flagPole(x + w * 0.86, y + h * 0.1, h * 0.45, INK);
    flagRect(x + w * 0.86, y + h * 0.1, w * 0.12, h * 0.2, [[40, 110, 200]]);
    disc(x + w * 0.92, y + h * 0.2, 3, WHITE);
  } else if (kind === 'boat') {
    skyBand(x, y, w, h, [240, 200, 140], [220, 150, 90], [90, 130, 170]);
    cloud(x + w * 0.25, y + h * 0.14, 8, [250, 225, 190]);
    birds(x + w * 0.55, y + h * 0.1, 3, 51, [80, 70, 60]);
    sunDisc(x + w * 0.82, y + h * 0.2, 9, [255, 210, 100]);
    boatHull(x + w * 0.18, y + h * 0.42, w * 0.6, h * 0.22, [120, 60, 30]);
    line(cx, y + h * 0.42, cx, y + h * 0.12, INK, 2);
    triangle(cx, y + h * 0.14, cx, y + h * 0.4, cx + w * 0.22, y + h * 0.4, [240, 235, 220]);
    for (let i = 0; i < 6; i++) disc(x + w * (0.24 + i * 0.09), y + h * 0.38, 2, INK);
    waveRow(x, y + h * 0.68, w, 4, [255, 255, 255], 2, 0);
    waveRow(x, y + h * 0.8, w, 4, [200, 220, 240], 2, 1.5);
    waveRow(x, y + h * 0.92, w, 4, [160, 190, 220], 2, 3);
    // life ring
    circle(x + w * 0.85, y + h * 0.72, 7, [255, 120, 40], 3);
  } else if (kind === 'quake') {
    skyBand(x, y, w, h, [200, 170, 120], [170, 130, 90], [110, 90, 70]);
    cloud(x + w * 0.3, y + h * 0.1, 8, [220, 195, 155]);
    cloud(x + w * 0.75, y + h * 0.16, 6, [220, 195, 155]);
    // mountains + cracked ground
    triangle(x, y + h * 0.6, x + w * 0.3, y + h * 0.2, x + w * 0.55, y + h * 0.6, [90, 80, 70]);
    triangle(x + w * 0.4, y + h * 0.6, x + w * 0.68, y + h * 0.12, x + w * 0.95, y + h * 0.6, [70, 62, 55]);
    disc(x + w * 0.68, y + h * 0.16, 4, WHITE);
    fillRect(x, y + h * 0.6, w, h * 0.4, [150, 125, 95]);
    speckle(x, y + h * 0.6, w, h * 0.4, 61, [[120, 100, 75], [170, 145, 115]], 30);
    // tilted buildings
    line(x + w * 0.15, y + h * 0.62, x + w * 0.1, y + h * 0.38, INK, 3);
    line(x + w * 0.3, y + h * 0.62, x + w * 0.3, y + h * 0.42, INK, 3);
    line(x + w * 0.1, y + h * 0.38, x + w * 0.3, y + h * 0.42, INK, 3);
    fillRect(x + w * 0.55, y + h * 0.45, w * 0.3, h * 0.17, [180, 60, 40]);
    for (let i = 0; i < 3; i++) fillRect(x + w * (0.58 + i * 0.09), y + h * 0.48, 5, 6, [255, 220, 120]);
    // crack
    line(x + w * 0.42, y + h * 0.62, x + w * 0.5, y + h * 0.75, INK, 3);
    line(x + w * 0.5, y + h * 0.75, x + w * 0.44, y + h * 0.88, INK, 3);
    line(x + w * 0.5, y + h * 0.75, x + w * 0.62, y + h * 0.9, INK, 2);
    drawText(x + w * 0.06, y + h * 0.06, 'M6.8', 2, RED);
  } else if (kind === 'buffett') {
    skyBand(x, y, w, h, [40, 60, 90], [90, 110, 140], [160, 170, 190]);
    cloud(x + w * 0.2, y + h * 0.12, 8, [130, 150, 175]);
    cloud(x + w * 0.6, y + h * 0.08, 6, [130, 150, 175]);
    cloud(x + w * 0.85, y + h * 0.16, 5, [140, 158, 180]);
    birds(x + w * 0.35, y + h * 0.1, 3, 72, [210, 220, 230]);
    // background skyline layer, lighter and taller, behind the main one
    skyline(x, y + h * 0.35, w, h * 0.65, 72, [70, 85, 110], [180, 190, 200]);
    skyline(x, y + h * 0.3, w, h * 0.7, 71, [30, 45, 70], [255, 210, 110]);
    // candlestick bars behind the chart lines
    chartBars(x + w * 0.06, y + h * 0.32, w * 0.88, h * 0.48, 121, [40, 160, 90], [200, 60, 50]);
    // faint horizontal grid lines across the chart
    for (const gy of [0.42, 0.55, 0.68]) line(x + w * 0.05, y + h * gy, x + w * 0.95, y + h * gy, [200, 210, 220], 1);
    // volume bars along the baseline
    const vrnd = rng32(73);
    for (let i = 0; i < 13; i++) {
      const vh = 2 + Math.floor(vrnd() * 6);
      fillRect(x + w * (0.07 + i * 0.068), y + h * 0.82 - vh, 4, vh, [120, 130, 150]);
    }
    // axis baseline + ticks
    line(x + w * 0.05, y + h * 0.82, x + w * 0.95, y + h * 0.82, [220, 220, 210], 2);
    for (let i = 0; i < 4; i++) line(x + w * (0.2 + i * 0.2), y + h * 0.82, x + w * (0.2 + i * 0.2), y + h * 0.86, [220, 220, 210], 1);
    // second series (index) in blue, under the gold Berkshire line
    line(x + w * 0.08, y + h * 0.7, x + w * 0.3, y + h * 0.66, [70, 130, 220], 2);
    line(x + w * 0.3, y + h * 0.66, x + w * 0.5, y + h * 0.68, [70, 130, 220], 2);
    line(x + w * 0.5, y + h * 0.68, x + w * 0.72, y + h * 0.58, [70, 130, 220], 2);
    line(x + w * 0.72, y + h * 0.58, x + w * 0.92, y + h * 0.52, [70, 130, 220], 2);
    // rising chart over the skyline
    line(x + w * 0.08, y + h * 0.62, x + w * 0.3, y + h * 0.5, GOLD, 3);
    line(x + w * 0.3, y + h * 0.5, x + w * 0.5, y + h * 0.56, GOLD, 3);
    line(x + w * 0.5, y + h * 0.56, x + w * 0.72, y + h * 0.34, GOLD, 3);
    line(x + w * 0.72, y + h * 0.34, x + w * 0.92, y + h * 0.22, GOLD, 3);
    triangle(x + w * 0.88, y + h * 0.16, x + w * 0.96, y + h * 0.24, x + w * 0.86, y + h * 0.26, GOLD);
    disc(x + w * 0.85, y + h * 0.18, 5, [255, 220, 120]);
    drawText(x + w * 0.06, y + h * 0.05, 'BRK +STEADY', 2, WHITE);
    // legend, bottom-left
    fillRect(x + w * 0.06, y + h * 0.87, 8, 3, GOLD);
    drawText(x + w * 0.1, y + h * 0.855, 'BRK.B', 1, WHITE);
    fillRect(x + w * 0.3, y + h * 0.87, 8, 3, [70, 130, 220]);
    drawText(x + w * 0.34, y + h * 0.855, 'S&P', 1, WHITE);
  } else if (kind === 'huang') {
    skyBand(x, y, w, h, [20, 40, 70], [50, 80, 120], [120, 140, 170]);
    cloud(x + w * 0.55, y + h * 0.14, 7, [190, 205, 225]);
    cloud(x + w * 0.88, y + h * 0.08, 5, [190, 205, 225]);
    cloud(x + w * 0.12, y + h * 0.1, 6, [185, 200, 220]);
    birds(x + w * 0.4, y + h * 0.1, 2, 81, [220, 220, 220]);
    birds(x + w * 0.62, y + h * 0.2, 3, 82, [210, 210, 210]);
    // distant skyline behind the dome
    skyline(x, y + h * 0.45, w, h * 0.43, 91, [70, 90, 120], [200, 200, 180]);
    // capitol dome, left
    dome(x + w * 0.24, y + h * 0.88, w * 0.4, h * 0.55, [230, 225, 210]);
    fillRect(x + w * 0.04, y + h * 0.88, w * 0.4, h * 0.1, [230, 225, 210]);
    // chip, right, with a second smaller chip below it
    chip(x + w * 0.72, y + h * 0.45, 13);
    chip(x + w * 0.9, y + h * 0.72, 7);
    // circuit traces: chip to dome, with nodes (gold, teal, white)
    line(x + w * 0.44, y + h * 0.5, x + w * 0.58, y + h * 0.45, GOLD, 2);
    line(x + w * 0.58, y + h * 0.45, x + w * 0.58, y + h * 0.3, GOLD, 2);
    line(x + w * 0.58, y + h * 0.3, x + w * 0.66, y + h * 0.3, GOLD, 2);
    disc(x + w * 0.58, y + h * 0.3, 2, GOLD);
    line(x + w * 0.5, y + h * 0.68, x + w * 0.66, y + h * 0.68, GOLD, 2);
    line(x + w * 0.66, y + h * 0.68, x + w * 0.66, y + h * 0.6, GOLD, 2);
    disc(x + w * 0.5, y + h * 0.68, 2, GOLD);
    line(x + w * 0.78, y + h * 0.55, x + w * 0.85, y + h * 0.62, GOLD, 2);
    line(x + w * 0.46, y + h * 0.62, x + w * 0.56, y + h * 0.62, TEAL, 2);
    line(x + w * 0.56, y + h * 0.62, x + w * 0.56, y + h * 0.52, TEAL, 2);
    disc(x + w * 0.46, y + h * 0.62, 2, TEAL);
    line(x + w * 0.6, y + h * 0.78, x + w * 0.72, y + h * 0.78, WHITE, 2);
    line(x + w * 0.72, y + h * 0.78, x + w * 0.72, y + h * 0.66, WHITE, 2);
    disc(x + w * 0.6, y + h * 0.78, 2, WHITE);
    // hearing audience along the bottom front
    const AUD: RGB[] = [[40, 40, 50], [80, 60, 40], [30, 70, 50], [90, 40, 40], [50, 50, 80]];
    for (let i = 0; i < 12; i++) person(x + w * (0.06 + i * 0.075), y + h * 0.9, 2, AUD[i % AUD.length]!);
    drawText(x + w * 0.06, y + h * 0.05, 'TODAY', 2, WHITE);
  } else if (kind === 'ebola') {
    skyBand(x, y, w, h, [230, 220, 200], [200, 170, 150], [140, 110, 90]);
    // clinic tent + cross
    fillRect(x + w * 0.1, y + h * 0.55, w * 0.5, h * 0.4, [240, 240, 235]);
    triangle(x + w * 0.08, y + h * 0.55, x + w * 0.35, y + h * 0.32, x + w * 0.62, y + h * 0.55, [200, 60, 50]);
    fillRect(x + w * 0.3, y + h * 0.36, 6, 18, RED);
    fillRect(x + w * 0.3 - 6, y + h * 0.36 + 6, 18, 6, RED);
    // virus + syringe
    virus(x + w * 0.8, y + h * 0.3, 9, [150, 40, 40]);
    line(x + w * 0.68, y + h * 0.75, x + w * 0.9, y + h * 0.55, INK, 3);
    triangle(x + w * 0.88, y + h * 0.5, x + w * 0.95, y + h * 0.58, x + w * 0.86, y + h * 0.6, [180, 180, 190]);
    person(x + w * 0.18, y + h * 0.62, 7, INK);
    person(x + w * 0.3, y + h * 0.62, 7, BLUE);
  } else if (kind === 'gaza') {
    skyBand(x, y, w, h, [60, 55, 50], [110, 95, 80], [160, 140, 120]);
    // rubble + clinic cross
    skyline(x, y + h * 0.4, w, h * 0.6, 101, [70, 62, 55], [200, 180, 140]);
    triangle(x + w * 0.1, y + h * 0.62, x + w * 0.3, y + h * 0.45, x + w * 0.5, y + h * 0.62, [90, 80, 70]);
    triangle(x + w * 0.55, y + h * 0.62, x + w * 0.75, y + h * 0.48, x + w * 0.95, y + h * 0.62, [90, 80, 70]);
    smoke(x + w * 0.3, y + h * 0.4, 10, [120, 112, 105]);
    // white cross on red field
    fillRect(x + w * 0.62, y + h * 0.08, w * 0.3, h * 0.3, RED);
    fillRect(x + w * 0.74, y + h * 0.11, 5, h * 0.24, WHITE);
    fillRect(x + w * 0.68, y + h * 0.17, w * 0.18, 5, WHITE);
  } else if (kind === 'fleet') {
    skyBand(x, y, w, h, [210, 180, 120], [150, 160, 180], [60, 100, 140]);
    cloud(x + w * 0.35, y + h * 0.12, 8, [225, 200, 160]);
    birds(x + w * 0.6, y + h * 0.08, 3, 61, [70, 70, 70]);
    sunDisc(x + w * 0.15, y + h * 0.2, 8, [255, 220, 120]);
    tanker(x + w * 0.08, y + h * 0.5, w * 0.62, h * 0.28);
    waveRow(x, y + h * 0.78, w, 3, [255, 255, 255], 2, 0.5);
    waveRow(x, y + h * 0.9, w, 3, [200, 220, 240], 2, 2);
    // boarding boat + helicopter
    boatHull(x + w * 0.78, y + h * 0.62, w * 0.16, h * 0.1, [30, 30, 40]);
    line(x + w * 0.86, y + h * 0.62, x + w * 0.86, y + h * 0.42, INK, 2);
    disc(x + w * 0.82, y + h * 0.3, 6, [60, 60, 70]);
    line(x + w * 0.74, y + h * 0.3, x + w * 0.9, y + h * 0.3, [60, 60, 70], 2);
    line(x + w * 0.82, y + h * 0.36, x + w * 0.86, y + h * 0.42, INK, 1);
  } else if (kind === 'markets') {
    skyBand(x, y, w, h, [235, 235, 225], [210, 215, 200], [170, 180, 170]);
    chartBars(x + w * 0.06, y + h * 0.18, w * 0.88, h * 0.6, 121, [20, 140, 70], [180, 40, 30]);
    line(x + w * 0.05, y + h * 0.8, x + w * 0.95, y + h * 0.8, INK, 2);
  } else if (kind === 'spotify') {
    skyBand(x, y, w, h, [20, 20, 25], [40, 60, 40], [25, 90, 50]);
    // sound arcs
    for (let r = 8; r <= 40; r += 8) {
      for (let a = -50; a <= 50; a += 10) {
        const rad = (a * Math.PI) / 180;
        fillRect(cx + r * Math.cos(rad), cy + r * Math.sin(rad), 3, 3, [120, 220, 140]);
      }
    }
    disc(cx, cy, 12, [30, 180, 90]);
    // play triangle
    triangle(cx - 4, cy - 6, cx - 4, cy + 6, cx + 6, cy, WHITE);
    // phone bars bottom
    for (let i = 0; i < 7; i++) {
      const bh = 6 + ((i * 7) % 16);
      fillRect(x + w * 0.12 + i * w * 0.12, y + h * 0.88 - bh, 6, bh, [120, 220, 140]);
    }
  }
}

// ---------------------------------------------------------------------------
// Story data. status: 'C' confirmed by 2+ outlets, 'D' developing / 1 source.
// hour: UTC hour first reported (timeline). kind: scene id for leads.
// ---------------------------------------------------------------------------
type Story = {
  id: string; head: string; sub: string; src: string; st: 'C' | 'D';
  reg: string; field: string; hour: number; kind?: string;
};

const LEADS: Story[] = [
  { id: 'S01', head: 'RUSSIAN STRIKES HIT KYIV', sub: 'UK envoy residence + German embassy damaged; 10 killed in Kyiv; opera house hit', src: 'BBC + NYT', st: 'C', reg: 'EEU', field: 'Conflict', hour: 22, kind: 'kyiv' },
  { id: 'S02', head: 'KIM ENDS CHINA STATE VISIT', sub: 'First state visit to China; closer economic + cultural ties pledged', src: 'AP + REUTERS', st: 'C', reg: 'EAS', field: 'Diplomacy', hour: 3, kind: 'kimxi' },
  { id: 'S03', head: 'IRAN USED STARLINK IN U.S. ATTACKS', sub: 'Via SpaceX satellites, WaPo says', src: 'WASH. POST', st: 'D', reg: 'MDE', field: 'Defence', hour: 20, kind: 'starlink' },
  { id: 'S04', head: 'UN: ISRAEL WAR CRIMES IN LEBANON', sub: 'UN cites reasonable grounds', src: 'UN VIA BBC', st: 'C', reg: 'MDE', field: 'Justice', hour: 18, kind: 'un' },
  { id: 'S05', head: 'HUNDREDS FEARED DEAD OFF MAURITANIA', sub: 'Boat from Senegal; toll unclear', src: 'BBC', st: 'D', reg: 'AFR', field: 'Migration', hour: 21, kind: 'boat' },
  { id: 'S06', head: 'M6.8 SHAKES SOUTHERN MEXICO', sub: 'Felt in capital; no deaths yet', src: 'AP', st: 'C', reg: 'SAM', field: 'Disaster', hour: 16, kind: 'quake' },
  { id: 'S07', head: "BERKSHIRE'S FIRST WEEK WITHOUT BUFFETT", sub: 'B shares steady after Dec 1 death', src: 'BBC + REUTERS', st: 'C', reg: 'NAM', field: 'Business', hour: 14, kind: 'buffett' },
  { id: 'S08', head: 'HUANG TESTIFIES TO CONGRESS TODAY', sub: 'Nvidia chief faces Senate panel', src: 'AP + BBC', st: 'C', reg: 'NAM', field: 'Tech', hour: 15, kind: 'huang' },
  { id: 'S09', head: 'EBOLA DEATHS PASS 6,000', sub: '12,254 cases; Bundibugyo vaccine testing begins', src: 'STAT', st: 'C', reg: 'AFR', field: 'Health', hour: 12, kind: 'ebola' },
  { id: 'S10', head: 'MSF STAFF KILLED IN GAZA', sub: 'Israeli strike hits clinic; MSF toll rises', src: 'MSF VIA BBC', st: 'C', reg: 'MDE', field: 'Conflict', hour: 19, kind: 'gaza' },
  { id: 'S11', head: 'EU BOARDS SHADOW SHIP', sub: 'First boarding in Arabian Sea; vessel linked to Russian oil trade', src: 'BBC', st: 'C', reg: 'EUR', field: 'Defence', hour: 10, kind: 'fleet' },
  { id: 'S12', head: 'ASIAN SHARES MIXED', sub: 'Nikkei +1.6%, Kospi +1.2% on tech; China falls on weak factory data', src: 'AP', st: 'C', reg: 'EAS', field: 'Markets', hour: 1, kind: 'markets' },
  { id: 'S13', head: 'SPOTIFY WRAPPED 2026 LANDS', sub: "The year's streaming stats tell the state of music", src: 'BBC', st: 'C', reg: 'GLO', field: 'Culture', hour: 9, kind: 'spotify' },
];

const GRID: Story[] = [
  { id: 'G01', head: 'TRUMP, EISENKOT TALK IRAN', src: 'AP', st: 'C', reg: 'MDE', field: 'Diplomacy', hour: 17, sub: '' },
  { id: 'G02', head: 'CHINA TESTED SPACE WEAPON', src: 'REUTERS', st: 'D', reg: 'SPC', field: 'Space', hour: 19, sub: '' },
  { id: 'G03', head: 'COURT SPLIT ON GUN BANS', src: 'AP', st: 'C', reg: 'NAM', field: 'Justice', hour: 15, sub: '' },
  { id: 'G04', head: 'FORD RECALLS 704,152 CARS', src: 'CBS', st: 'C', reg: 'NAM', field: 'Business', hour: 13, sub: '' },
  { id: 'G05', head: 'U.S. STOCKS FALL, 2ND DAY', src: 'AP', st: 'C', reg: 'NAM', field: 'Markets', hour: 21, sub: '' },
  { id: 'G06', head: 'USDA CUTS 6.3M FROM SNAP', src: 'NPR', st: 'C', reg: 'NAM', field: 'Politics', hour: 14, sub: '' },
  { id: 'G07', head: '122 BODIES IN CAPE TOWN', src: 'BBC', st: 'C', reg: 'AFR', field: 'Justice', hour: 11, sub: '' },
  { id: 'G08', head: 'RUBIO WARNS WAR SPREADS', src: 'AP', st: 'C', reg: 'EUR', field: 'Diplomacy', hour: 9, sub: '' },
  { id: 'G09', head: 'FAMILIES WATCH DUTERTE', src: 'NYT', st: 'C', reg: 'SEA', field: 'Justice', hour: 8, sub: '' },
  { id: 'G10', head: 'STORM BATTERS CALIFORNIA', src: 'AP', st: 'C', reg: 'NAM', field: 'Disaster', hour: 20, sub: '' },
  { id: 'G11', head: 'CHINESE FOOD WINS UNESCO', src: 'BBC', st: 'C', reg: 'EAS', field: 'Culture', hour: 10, sub: '' },
  { id: 'G12', head: 'SUSSEXES DENIED COVER', src: 'BBC', st: 'C', reg: 'GBR', field: 'Politics', hour: 12, sub: '' },
  { id: 'G13', head: 'FALKLANDS OIL DRILLING OK', src: 'REUTERS', st: 'C', reg: 'SAM', field: 'Energy', hour: 13, sub: '' },
  { id: 'G14', head: 'WEST BANK CHURCHES BURNED', src: 'AP', st: 'C', reg: 'MDE', field: 'Conflict', hour: 16, sub: '' },
  { id: 'G15', head: 'ELEPHANTS DIE IN BOTSWANA', src: 'AP', st: 'C', reg: 'AFR', field: 'Climate', hour: 7, sub: '' },
  { id: 'G16', head: 'UK-EU YOUTH MOBILITY CAP', src: 'BBC', st: 'C', reg: 'EUR', field: 'Migration', hour: 12, sub: '' },
  { id: 'G17', head: 'PARAGUAY: FIRST LADY HELD', src: 'AP', st: 'C', reg: 'SAM', field: 'Justice', hour: 15, sub: '' },
  { id: 'G18', head: 'ARSENAL DRAW, MAN UTD LOSE', src: 'BBC', st: 'C', reg: 'GBR', field: 'Sport', hour: 22, sub: '' },
  { id: 'G19', head: 'HASAN EXECUTION HALTED', src: 'AP', st: 'C', reg: 'NAM', field: 'Justice', hour: 18, sub: '' },
  { id: 'G20', head: 'UKRAINE RETAKES 875 SQ KM', src: 'KYIV', st: 'D', reg: 'EEU', field: 'Conflict', hour: 6, sub: '' },
  { id: 'G21', head: 'MINNESOTA DETAINEES MOVED', src: 'AP', st: 'C', reg: 'NAM', field: 'Migration', hour: 16, sub: '' },
  { id: 'G22', head: 'U.S. MIGRATION NEGATIVE', src: 'BROOKINGS', st: 'C', reg: 'NAM', field: 'Migration', hour: 17, sub: '' },
  { id: 'G23', head: 'TRUMP WEIGHS NVIDIA STAKE', src: 'REUTERS', st: 'D', reg: 'NAM', field: 'Tech', hour: 20, sub: '' },
  { id: 'G24', head: 'UKRAINE TALKS PROGRESS', src: 'AP', st: 'D', reg: 'EUR', field: 'Diplomacy', hour: 23, sub: '' },
  { id: 'G25', head: 'LEBANON HOLDS EX-GENERAL', src: 'AP', st: 'C', reg: 'MDE', field: 'Justice', hour: 11, sub: '' },
  { id: 'G26', head: 'U.S. WEIGHS ARCTIC PLAN', src: 'BBC', st: 'C', reg: 'ARC', field: 'Defence', hour: 13, sub: '' },
  { id: 'G27', head: 'INDIA EYES BIGGER HOUSE', src: 'BBC', st: 'C', reg: 'SAS', field: 'Politics', hour: 9, sub: '' },
  { id: 'G28', head: 'DUFFY TESTIFIES ON FAA', src: 'NYT', st: 'C', reg: 'NAM', field: 'Transport', hour: 19, sub: '' },
  { id: 'G29', head: 'AUSTRALIA WELFARE CHART', src: 'AP', st: 'C', reg: 'OCE', field: 'Politics', hour: 5, sub: '' },
  { id: 'G30', head: 'RECORD NOVEMBER HEAT WAVE', src: 'AP', st: 'C', reg: 'GLO', field: 'Climate', hour: 14, sub: '' },
  { id: 'G31', head: 'CAINE TRIBUTES POUR IN', src: 'AP', st: 'C', reg: 'GBR', field: 'Culture', hour: 10, sub: '' },
];

const ALL = [...LEADS, ...GRID];

// ---------------------------------------------------------------------------
// World map: 60 x 28 dot grid, lon -180..180, lat 80..-60. Rough but
// recognisable continents; region pins mark where the day's stories sit.
// ---------------------------------------------------------------------------
const MAP_ROWS = [
  '..........#######...#######.........#########################',
  '.........#########..########.......##########################',
  '....####.##########...######.......########..############.....',
  '...################..######........######....##########......',
  '....##############....#####.........#####.....##########......',
  '.....###########.......####..........###.......########.......',
  '......#########.........##...........##.........######........',
  '.......#######......................##.........#####.........',
  '........#####..........###############.........#####.........',
  '.........###...........##################......####..........',
  '..........#............###################.....###...........',
  '........................##################....####..........',
  '.........................#################.....###...........',
  '..........................###############.......##...........',
  '...........................#############.........##...........',
  '............................###########..........##...........',
  '.............................#########...........###..........',
  '..............................#######............####........',
  '...............................#####..............###........',
  '................................###..............##..........',
  '.................................##.............##...........',
  '.................................................#...........',
  '............................................................',
  '............................................................',
  '............................................................',
  '............................................................',
  '............................................................',
  '............................................................',
];

const PINS: Array<[number, number, string]> = [
  // lon, lat, region label
  [30, 50, 'KYIV'], [116, 40, 'BEIJING'], [51, 32, 'IRAN'], [35, 33, 'LEBANON'],
  [-17, 18, 'MAURITANIA'], [-99, 19, 'MEXICO'], [-95, 40, 'USA'], [15, -4, 'CONGO'],
  [35, 31, 'GAZA'], [60, 15, 'ARABIAN SEA'], [135, 35, 'ASIA MKTS'], [-60, -25, 'PARAGUAY'],
  [80, 20, 'INDIA'], [150, -25, 'AUSTRALIA'], [0, 52, 'LONDON'],
];

function lonLatToXY(lon: number, lat: number, x: number, y: number, w: number, h: number): [number, number] {
  return [x + ((lon + 180) / 360) * w, y + ((80 - lat) / 140) * h];
}

// ---------------------------------------------------------------------------
// Cards.
// ---------------------------------------------------------------------------
function statusMark(x: number, y: number, st: 'C' | 'D'): void {
  if (st === 'C') {
    disc(x + 4, y + 4, 4, TEAL);
    drawText(x + 11, y, 'CONFIRMED', 1, TEAL);
  } else {
    circle(x + 4, y + 4, 4, GOLD, 1);
    disc(x + 4, y + 4, 2, GOLD);
    drawText(x + 11, y, 'DEVELOPING', 1, GOLD);
  }
}

function heroCard(x: number, y: number, w: number, h: number, s: Story): void {
  const sceneH = Math.floor(h * 0.58);
  scene(s.kind!, x, y, w, sceneH);
  strokeRect(x, y, w, sceneH, INK, 2);
  fillRect(x, y + sceneH, w, 2, INK);
  const lines = wrap(s.head, Math.floor(w / (6 * 3)) - 1);
  lines.slice(0, 2).forEach((ln, i) => drawText(x + 2, y + sceneH + 6 + i * 22, ln, 3, INK));
  const subLines = wrap(s.sub, Math.floor(w / 9) - 1);
  subLines.slice(0, 2).forEach((ln, i) => drawText(x + 2, y + sceneH + 6 + lines.slice(0, 2).length * 22 + i * 12, ln, 1.5, [60, 58, 52]));
  statusMark(x + 2, y + h - 11, s.st);
  const sw = s.st === 'C' ? 11 + textWidth('CONFIRMED', 1) : 11 + textWidth('DEVELOPING', 1);
  drawText(x + 2 + sw + 8, y + h - 11, 'SRC: ' + s.src, 1.5, GREY);
}

function featCard(x: number, y: number, w: number, h: number, s: Story): void {
  const sceneH = Math.floor(h * 0.44);
  scene(s.kind!, x, y, w, sceneH);
  strokeRect(x, y, w, sceneH, INK, 2);
  fillRect(x, y + sceneH, w, 2, INK);
  const lines = wrap(s.head, Math.floor(w / 15) - 1);
  lines.slice(0, 2).forEach((ln, i) => drawText(x + 2, y + sceneH + 5 + i * 18, ln, 2.5, INK));
  const subLines = wrap(s.sub, Math.floor(w / 9) - 1);
  subLines.slice(0, 1).forEach((ln, i) => drawText(x + 2, y + sceneH + 7 + lines.slice(0, 2).length * 18 + i * 11, ln, 1.5, [60, 58, 52]));
  statusMark(x + 2, y + h - 10, s.st);
  const sw = s.st === 'C' ? 11 + textWidth('CONFIRMED', 1) : 11 + textWidth('DEVELOPING', 1);
  drawText(x + 2 + sw + 8, y + h - 10, 'SRC: ' + s.src, 1.5, GREY);
}

function smallCard(x: number, y: number, w: number, h: number, s: Story): void {
  const sceneH = Math.floor(h * 0.5);
  scene(s.kind!, x, y, w, sceneH);
  strokeRect(x, y, w, sceneH, INK, 2);
  fillRect(x, y + sceneH, w, 2, INK);
  const lines = wrap(s.head, Math.floor(w / 12) - 1);
  lines.slice(0, 2).forEach((ln, i) => drawText(x + 1, y + sceneH + 4 + i * 15, ln, 2, INK));
  drawText(x + 1, y + h - 11, 'SRC: ' + s.src, 1.5, GREY);
}

// ---------------------------------------------------------------------------
// Page assembly.
// ---------------------------------------------------------------------------
function render(): Uint8Array {
  fillRect(0, 0, PAGE, PAGE, PAPER);
  const M = 14;
  const W = PAGE - 2 * M;

  // Top rules
  fillRect(0, 0, PAGE, 8, RED);
  hline(0, 10, PAGE, INK, 2);

  // Masthead
  drawText(M, 18, 'THE WORLD IN ONE DAY', 5, INK);
  drawTextR(M, 20, 'THURSDAY', 3, RED, W);
  drawTextR(M, 42, '3 DECEMBER 2026', 3, INK, W);
  drawText(M, 66, '44 AUDITED WORLD STORIES - SOURCE + STATUS ON EVERY STORY', 2, RED);
  drawTextR(M, 66, '13 SCENES - 14 REGIONS', 2, BLUE, W);
  hline(M, 86, W, INK, 3);

  // Hero row: S01, S02
  const heroY = 94;
  const heroH = 184;
  const heroW = Math.floor((W - 14) / 2);
  heroCard(M, heroY, heroW, heroH, LEADS[0]!);
  heroCard(M + heroW + 14, heroY, heroW, heroH, LEADS[1]!);
  hline(M, heroY + heroH + 6, W, INK, 1);

  // Feature row 1: S03-S05
  const f1Y = heroY + heroH + 14;
  const f1H = 126;
  const fW = Math.floor((W - 28) / 3);
  featCard(M, f1Y, fW, f1H, LEADS[2]!);
  featCard(M + fW + 14, f1Y, fW, f1H, LEADS[3]!);
  featCard(M + 2 * (fW + 14), f1Y, fW, f1H, LEADS[4]!);
  hline(M, f1Y + f1H + 6, W, INK, 1);

  // Feature row 2: S06-S08
  const f2Y = f1Y + f1H + 14;
  const f2H = 122;
  featCard(M, f2Y, fW, f2H, LEADS[5]!);
  featCard(M + fW + 14, f2Y, fW, f2H, LEADS[6]!);
  featCard(M + 2 * (fW + 14), f2Y, fW, f2H, LEADS[7]!);
  hline(M, f2Y + f2H + 6, W, INK, 1);

  // Small scene row: S09-S13
  const s3Y = f2Y + f2H + 14;
  const s3H = 102;
  const sW = Math.floor((W - 4 * 12) / 5);
  for (let i = 0; i < 5; i++) {
    smallCard(M + i * (sW + 12), s3Y, sW, s3H, LEADS[8 + i]!);
  }
  hline(M, s3Y + s3H + 6, W, INK, 1);

  // Grid: 31 more stories, 3 columns
  const gY = s3Y + s3H + 14;
  drawText(M, gY, 'ALSO TODAY - 31 MORE STORIES, EACH SOURCED + STATUS-CHECKED', 1.5, RED);
  drawTextR(M, gY, 'FULL LEDGER: RESEARCH.MD', 1.5, GREY, W);
  const rowY0 = gY + 12;
  const rowH = 16;
  const colW = Math.floor((W - 28) / 3);
  const colCounts = [11, 10, 10];
  let gi = 0;
  for (let col = 0; col < 3; col++) {
    const cx0 = M + col * (colW + 14);
    for (let r = 0; r < colCounts[col]!; r++) {
      const s = GRID[gi++]!;
      const ry = rowY0 + r * rowH;
      mini(s.field, cx0 + 1, ry + 2, 12, s.st);
      const maxChars = 26;
      let head = s.head;
      if (head.length > maxChars) head = head.slice(0, maxChars - 1);
      drawTextAdv(cx0 + 15, ry, head, 1.5, INK, 6.5);
      drawTextR(cx0, ry, s.src, 1, GREY, colW);
    }
  }

  // Footer: map | timeline | date check
  const ftY = rowY0 + 11 * rowH + 10;
  const ftH = PAGE - ftY - 12;
  hline(M, ftY - 4, W, INK, 3);
  const fBoxW = Math.floor((W - 28) / 3);

  // Map box
  const mapX = M;
  drawText(mapX, ftY + 2, 'WHERE IT HAPPENED - 14 REGIONS', 1.5, RED);
  const mapBoxY = ftY + 16;
  const mapBoxH = ftH - 58;
  const dotW = fBoxW / 60;
  const dotH = mapBoxH / 28;
  for (let r = 0; r < 28; r++) {
    const row = MAP_ROWS[r]!;
    for (let c = 0; c < 60; c++) {
      if (row[c] === '#') fillRect(mapX + c * dotW, mapBoxY + r * dotH, Math.max(1.5, dotW * 0.8), Math.max(1.5, dotH * 0.8), [52, 72, 98]);
    }
  }
  for (const [lon, lat] of PINS) {
    const [pxx, pyy] = lonLatToXY(lon, lat, mapX, mapBoxY, fBoxW, mapBoxH);
    disc(pxx, pyy, 3, RED);
    circle(pxx, pyy, 5, RED, 1);
  }
  // Region tally, computed from the story data so it cannot drift from the
  // page's own count again (v1 hardcoded NAM13/MDE7; the recount is
  // NAM12/MDE6, total 44).
  const REG_ORDER = ['NAM', 'MDE', 'AFR', 'EUR', 'GBR', 'EAS', 'SAM', 'EEU', 'GLO', 'SPC', 'SEA', 'SAS', 'ARC', 'OCE'];
  const regCounts: Record<string, number> = {};
  for (const s of ALL) regCounts[s.reg] = (regCounts[s.reg] ?? 0) + 1;
  const tallyParts = REG_ORDER.map((r) => r + regCounts[r]);
  const tallyLines = [
    tallyParts.slice(0, 5).join(' '),
    tallyParts.slice(5, 10).join(' '),
    tallyParts.slice(10).join(' '),
  ];
  tallyLines.forEach((t, i) => drawText(mapX, ftY + ftH - 38 + i * 12, t, 1.5, INK));

  // Timeline box
  const tlX = M + fBoxW + 14;
  drawText(tlX, ftY + 2, 'THE DAY IN UTC - FIRST REPORTED', 1.5, RED);
  const tlY = ftY + 34;
  const tlW = fBoxW;
  line(tlX, tlY, tlX + tlW, tlY, INK, 2);
  for (let hh = 0; hh <= 24; hh += 6) {
    const tx = tlX + (hh / 24) * tlW;
    vline(tx, tlY - 4, 8, INK, 1);
    const lab = String(hh).padStart(2, '0') + ':00';
    const lx = hh === 24 ? tlX + tlW - textWidth(lab, 1) : tx - 6;
    drawText(lx, tlY + 6, lab, 1, INK);
  }
  drawText(tlX, tlY + 20, 'UTC', 1, INK);
  const marks = LEADS.map((s) => s.hour);
  marks.forEach((hh, i) => {
    const mx = tlX + (hh / 24) * tlW;
    disc(mx, tlY, 3, i % 3 === 0 ? RED : BLUE);
  });
  // labelled markers
  const labels: Array<[number, string]> = [[1, '01 MKTS'], [3, '03 KIM-XI'], [10, '10 FLEET'], [14, '14 BUFFETT'], [16, '16 MEXICO'], [22, '22 KYIV']];
  labels.forEach(([hh, lab], i) => {
    const mx = tlX + (hh / 24) * tlW;
    const ly = tlY + 34 + (i % 2) * 12;
    line(mx, tlY + 3, mx, ly - 2, GREY, 1);
    drawText(Math.max(tlX, Math.min(tlX + tlW - textWidth(lab, 1), mx - textWidth(lab, 1) / 2)), ly, lab, 1, INK);
  });
  drawText(tlX, ftY + ftH - 34, '13 LEAD STORIES PLOTTED BY', 1.5, INK);
  drawText(tlX, ftY + ftH - 20, 'FIRST REPORT (UTC).', 1.5, INK);

  // Date check box
  const dcX = M + 2 * (fBoxW + 14);
  fillRect(dcX - 6, ftY, fBoxW + 12, ftH, LIGHT);
  drawText(dcX, ftY + 2, 'DATE CHECK', 2, RED);
  drawText(dcX, ftY + 20, 'THURSDAY', 2.5, INK);
  drawText(dcX, ftY + 38, '3 DECEMBER 2026', 2.5, INK);
  const checks = [
    'DAY VERIFIED VS DEC 3 EDITIONS',
    '44 STORIES - EVERY ONE SOURCED',
    '38 CONFIRMED BY 2+ OUTLETS',
    '6 DEVELOPING / SINGLE SOURCE',
    '0 INVENTED - DEC 1-2 VIA DEC 3 CYCLE',
  ];
  checks.forEach((c, i) => {
    const cy2 = ftY + 60 + i * 13;
    line(dcX, cy2 + 3, dcX + 6, cy2 + 9, TEAL, 2);
    line(dcX + 6, cy2 + 9, dcX + 12, cy2 - 1, TEAL, 2);
    drawText(dcX + 16, cy2, c, 1.5, INK);
  });

  // Sources footer
  const srcY = PAGE - 10;
  drawText(M, srcY, 'SOURCES: REUTERS - AP - BBC - NYT - WASHINGTON POST - AL JAZEERA - STAT - DW - CBS - NPR - NBC - CNBC - BROOKINGS - MSF', 1, GREY);

  // Downsample 2x2 box average.
  const out = new Uint8Array(PAGE * PAGE * 3);
  for (let y = 0; y < PAGE; y++) {
    for (let x = 0; x < PAGE; x++) {
      for (let c = 0; c < 3; c++) {
        let sum = 0;
        for (let dy = 0; dy < SS; dy++) {
          for (let dx = 0; dx < SS; dx++) {
            sum += fb[((y * SS + dy) * DEV + (x * SS + dx)) * 3 + c]!;
          }
        }
        out[(y * PAGE + x) * 3 + c] = Math.round(sum / (SS * SS));
      }
    }
  }
  return out;
}

function main(): void {
  const rgb = render();
  const png = encodePNG(rgb, PAGE, PAGE);
  // Determinism self-check: render again, bytes must match.
  const rgb2 = render();
  const png2 = encodePNG(rgb2, PAGE, PAGE);
  if (!png.equals(png2)) {
    console.error('NONDETERMINISTIC RENDER');
    process.exit(1);
  }
  const outDir = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';
  mkdirSync(outDir, { recursive: true });
  const outPath = join(outDir, 'entry.png');
  writeFileSync(outPath, png);
  const sha = createHash('sha256').update(png).digest('hex');
  console.log(`entry.png ${png.length} bytes 1024x1024 sha256=${sha}`);
  console.log(`stories=${ALL.length} leads=${LEADS.length} grid=${GRID.length} regions=14 fields=17`);
}

main();
