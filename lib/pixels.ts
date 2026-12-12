// Pixel grid helpers shared by the editor, the gallery and the API.
// In the editor a grid is a flat string[]: "" is transparent, otherwise "#rrggbb".
import type { CanvasSize, PixelDoc } from "./types";

export type Grid = string[];
export type Point = [number, number];

export function emptyGrid(size: CanvasSize): Grid {
  return new Array(size * size).fill("");
}

export function gridToDoc(grid: Grid, size: CanvasSize): PixelDoc {
  const colors: string[] = [];
  const index = new Map<string, number>();
  const data = grid.map((c) => {
    if (!c) return 0;
    let k = index.get(c);
    if (k === undefined) {
      colors.push(c);
      k = colors.length;
      index.set(c, k);
    }
    return k;
  });
  return { size, colors, data };
}

export function docToGrid(doc: PixelDoc): Grid {
  return doc.data.map((k) => (k > 0 ? (doc.colors[k - 1] ?? "") : ""));
}

export function emptyDoc(size: CanvasSize): PixelDoc {
  return { size, colors: [], data: new Array(size * size).fill(0) };
}

export function isEmptyGrid(grid: Grid): boolean {
  return grid.every((c) => !c);
}

export function usedColors(grid: Grid): Set<string> {
  const set = new Set<string>();
  for (const c of grid) if (c) set.add(c);
  return set;
}

/** Nearest-neighbour resize between 32 and 64. */
export function resizeGrid(grid: Grid, from: CanvasSize, to: CanvasSize): Grid {
  if (from === to) return grid.slice();
  const out = emptyGrid(to);
  for (let y = 0; y < to; y++)
    for (let x = 0; x < to; x++) {
      const sx = Math.floor((x * from) / to);
      const sy = Math.floor((y * from) / to);
      out[y * to + x] = grid[sy * from + sx];
    }
  return out;
}

// ---------------------------------------------------------------- shapes

export function linePoints(x0: number, y0: number, x1: number, y1: number): Point[] {
  const pts: Point[] = [];
  const dx = Math.abs(x1 - x0);
  const dy = -Math.abs(y1 - y0);
  const sx = x0 < x1 ? 1 : -1;
  const sy = y0 < y1 ? 1 : -1;
  let err = dx + dy;
  let x = x0;
  let y = y0;
  for (;;) {
    pts.push([x, y]);
    if (x === x1 && y === y1) break;
    const e2 = 2 * err;
    if (e2 >= dy) {
      err += dy;
      x += sx;
    }
    if (e2 <= dx) {
      err += dx;
      y += sy;
    }
  }
  return pts;
}

/** Makes the drag box square, keeping the direction of the drag. */
export function squareEnd(x0: number, y0: number, x1: number, y1: number): Point {
  const side = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0));
  return [x0 + (x1 >= x0 ? side : -side), y0 + (y1 >= y0 ? side : -side)];
}

export function rectPoints(x0: number, y0: number, x1: number, y1: number, filled: boolean): Point[] {
  const [ax, bx] = [Math.min(x0, x1), Math.max(x0, x1)];
  const [ay, by] = [Math.min(y0, y1), Math.max(y0, y1)];
  const pts: Point[] = [];
  for (let y = ay; y <= by; y++)
    for (let x = ax; x <= bx; x++)
      if (filled || x === ax || x === bx || y === ay || y === by) pts.push([x, y]);
  return pts;
}

/** Ellipse inscribed in the drag box. Outline = filled cells touching the outside. */
export function ellipsePoints(x0: number, y0: number, x1: number, y1: number, filled: boolean): Point[] {
  const [ax, bx] = [Math.min(x0, x1), Math.max(x0, x1)];
  const [ay, by] = [Math.min(y0, y1), Math.max(y0, y1)];
  const w = bx - ax + 1;
  const h = by - ay + 1;
  if (w <= 2 || h <= 2) return rectPoints(ax, ay, bx, by, true);
  const cx = ax + w / 2;
  const cy = ay + h / 2;
  const rx = w / 2;
  const ry = h / 2;
  const inside = (x: number, y: number) => {
    if (x < ax || x > bx || y < ay || y > by) return false;
    const nx = (x + 0.5 - cx) / rx;
    const ny = (y + 0.5 - cy) / ry;
    return nx * nx + ny * ny <= 1.0001;
  };
  const pts: Point[] = [];
  for (let y = ay; y <= by; y++)
    for (let x = ax; x <= bx; x++) {
      if (!inside(x, y)) continue;
      if (filled || !inside(x - 1, y) || !inside(x + 1, y) || !inside(x, y - 1) || !inside(x, y + 1))
        pts.push([x, y]);
    }
  return pts;
}

/** 4-connected flood fill. Returns the cells to paint. */
export function floodFillPoints(grid: Grid, size: number, sx: number, sy: number): Point[] {
  const target = grid[sy * size + sx];
  const seen = new Uint8Array(size * size);
  const stack: Point[] = [[sx, sy]];
  const pts: Point[] = [];
  while (stack.length) {
    const [x, y] = stack.pop()!;
    if (x < 0 || y < 0 || x >= size || y >= size) continue;
    const i = y * size + x;
    if (seen[i] || grid[i] !== target) continue;
    seen[i] = 1;
    pts.push([x, y]);
    stack.push([x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]);
  }
  return pts;
}

// ---------------------------------------------------------------- colours

export function hexToRgb(hex: string): [number, number, number] {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

export function rgbToHex(r: number, g: number, b: number): string {
  const h = (v: number) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, "0");
  return `#${h(r)}${h(g)}${h(b)}`;
}

export function rgbToHsl(r: number, g: number, b: number): [number, number, number] {
  r /= 255;
  g /= 255;
  b /= 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  if (max === min) return [0, 0, l];
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h: number;
  if (max === r) h = (g - b) / d + (g < b ? 6 : 0);
  else if (max === g) h = (b - r) / d + 2;
  else h = (r - g) / d + 4;
  return [h * 60, s, l];
}

export function hslToHex(h: number, s: number, l: number): string {
  const k = (n: number) => (n + h / 30) % 12;
  const a = s * Math.min(l, 1 - l);
  const f = (n: number) => l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
  return rgbToHex(f(0) * 255, f(8) * 255, f(4) * 255);
}

export function hexToHsl(hex: string) {
  return rgbToHsl(...hexToRgb(hex));
}

export function luminance(hex: string): number {
  const [r, g, b] = hexToRgb(hex);
  return (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
}

function colorDistance(a: string, b: string): number {
  const [r1, g1, b1] = hexToRgb(a);
  const [r2, g2, b2] = hexToRgb(b);
  // Weighted RGB distance, good enough for palette mapping.
  return 2 * (r1 - r2) ** 2 + 4 * (g1 - g2) ** 2 + 3 * (b1 - b2) ** 2;
}

export function nearestColor(color: string, palette: string[]): string {
  let best = palette[0];
  let bestD = Infinity;
  for (const p of palette) {
    const d = colorDistance(color, p);
    if (d < bestD) {
      bestD = d;
      best = p;
    }
  }
  return best;
}

export const HUE_SHADES = [0.14, 0.26, 0.38, 0.5, 0.62, 0.74, 0.86];

export function hueShades(hue: number): string[] {
  return HUE_SHADES.map((l) => hslToHex(hue, 0.72, l));
}

export function hueDistance(a: number, b: number): number {
  const d = Math.abs(a - b) % 360;
  return d > 180 ? 360 - d : d;
}

/** The hue of the most used saturated colour, used as the one-hue default. */
export function dominantHue(grid: Grid): number {
  const counts = new Map<string, number>();
  for (const c of grid) if (c) counts.set(c, (counts.get(c) ?? 0) + 1);
  const sorted = [...counts.entries()].sort((a, b) => b[1] - a[1]);
  for (const [c] of sorted) {
    const [h, s] = hexToHsl(c);
    if (s > 0.15) return Math.round(h);
  }
  return 265;
}

// ---------------------------------------------------------------- rendering

export function drawGrid(ctx: CanvasRenderingContext2D, grid: Grid, size: number) {
  const img = ctx.createImageData(size, size);
  for (let i = 0; i < grid.length; i++) {
    const c = grid[i];
    if (!c) continue;
    const [r, g, b] = hexToRgb(c);
    img.data[i * 4] = r;
    img.data[i * 4 + 1] = g;
    img.data[i * 4 + 2] = b;
    img.data[i * 4 + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
}

/** Renders a grid to a PNG data URL, scaled up by an integer factor. */
export function gridToPngDataUrl(grid: Grid, size: number, scale = 1): string {
  const src = document.createElement("canvas");
  src.width = size;
  src.height = size;
  drawGrid(src.getContext("2d")!, grid, size);
  if (scale === 1) return src.toDataURL("image/png");
  const out = document.createElement("canvas");
  out.width = size * scale;
  out.height = size * scale;
  const ctx = out.getContext("2d")!;
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(src, 0, 0, out.width, out.height);
  return out.toDataURL("image/png");
}

/** Converts a base64 data URL into a Blob (more reliable on mobile browsers than huge data: links). */
export function dataUrlToBlob(dataUrl: string): Blob | null {
  const comma = dataUrl.indexOf(",");
  if (comma === -1) return null;
  const header = dataUrl.slice(0, comma);
  const body = dataUrl.slice(comma + 1);
  const mime = /^data:([^;,]+)/i.exec(header)?.[1] ?? "application/octet-stream";
  if (/;base64$/i.test(header)) {
    const bin = atob(body);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return new Blob([bytes], { type: mime });
  }
  return new Blob([decodeURIComponent(body)], { type: mime });
}

export function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.rel = "noopener";
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

export function downloadDataUrl(dataUrl: string, filename: string) {
  if (dataUrl.startsWith("data:")) {
    const blob = dataUrlToBlob(dataUrl);
    if (blob) {
      downloadBlob(blob, filename);
      return;
    }
  }
  const a = document.createElement("a");
  a.href = dataUrl;
  a.download = filename;
  a.rel = "noopener";
  document.body.appendChild(a);
  a.click();
  a.remove();
}

export function safeFilename(s: string): string {
  return (
    s
      .normalize("NFD")
      .replace(/[̀-ͯ]/g, "")
      .replace(/[^a-zA-Z0-9-_]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .toLowerCase() || "pixel-lab"
  );
}
