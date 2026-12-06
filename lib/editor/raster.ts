// Pure pixel operations used by the studio editor. A grid is a flat string[]
// ("" = transparent, otherwise "#rrggbb"); a mask is a Uint8Array (1 = selected).
import { ellipsePoints, hexToHsl, hexToRgb, linePoints, luminance, rectPoints, type Grid, type Point } from "../pixels";

export type Mask = Uint8Array;
export type BrushShape = "square" | "circle";
export type Symmetry = "none" | "vertical" | "horizontal" | "both";

export const inBounds = (size: number, x: number, y: number) => x >= 0 && y >= 0 && x < size && y < size;

// ---------------------------------------------------------------- layers

export type Layer = { id: string; name: string; visible: boolean; locked: boolean; grid: Grid };

/** Visible layers flattened, bottom (index 0) to top. */
export function compose(layers: Layer[], size: number): Grid {
  const out: Grid = new Array(size * size).fill("");
  for (const layer of layers) {
    if (!layer.visible) continue;
    const g = layer.grid;
    for (let i = 0; i < out.length; i++) if (g[i]) out[i] = g[i];
  }
  return out;
}

// ---------------------------------------------------------------- brushes

/** Cell offsets covered by a brush, centered on the cursor cell. */
export function brushOffsets(size: number, shape: BrushShape): Point[] {
  if (size <= 1) return [[0, 0]];
  const c = (size - 1) / 2;
  const r2 = (size / 2 - 0.25) ** 2;
  const shift = Math.floor(c);
  const pts: Point[] = [];
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++)
      if (shape === "square" || (x - c) ** 2 + (y - c) ** 2 <= r2) pts.push([x - shift, y - shift]);
  return pts;
}

export function stamp(points: Point[], offsets: Point[]): Point[] {
  if (offsets.length === 1) return points;
  const seen = new Set<number>();
  const out: Point[] = [];
  for (const [x, y] of points)
    for (const [dx, dy] of offsets) {
      const key = (y + dy + 512) * 4096 + (x + dx + 512);
      if (seen.has(key)) continue;
      seen.add(key);
      out.push([x + dx, y + dy]);
    }
  return out;
}

export function mirrorPoints(points: Point[], size: number, mode: Symmetry): Point[] {
  if (mode === "none") return points;
  const out: Point[] = [];
  for (const [x, y] of points) {
    out.push([x, y]);
    if (mode === "vertical" || mode === "both") out.push([size - 1 - x, y]);
    if (mode === "horizontal" || mode === "both") out.push([x, size - 1 - y]);
    if (mode === "both") out.push([size - 1 - x, size - 1 - y]);
  }
  return out;
}

/** Checkerboard pattern used by the "dither" brush option. */
export const ditherOn = (x: number, y: number) => (x + y) % 2 === 0;

// ---------------------------------------------------------------- shapes

/** Snaps a line end to the nearest 45° direction. */
export function snapAngle(a: Point, b: Point): Point {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const adx = Math.abs(dx);
  const ady = Math.abs(dy);
  if (adx > 2 * ady) return [b[0], a[1]];
  if (ady > 2 * adx) return [a[0], b[1]];
  const d = Math.max(adx, ady);
  return [a[0] + Math.sign(dx) * d, a[1] + Math.sign(dy) * d];
}

export type ShapeKind = "line" | "rect" | "square" | "ellipse" | "circle" | "arch";

/**
 * Moroccan horseshoe arch inscribed in the drag box: a circle cut a little
 * below its center, standing on slightly narrower straight sides.
 */
export function archPoints(x0: number, y0: number, x1: number, y1: number, filled: boolean): Point[] {
  const [ax, bx] = [Math.min(x0, x1), Math.max(x0, x1)];
  const [ay, by] = [Math.min(y0, y1), Math.max(y0, y1)];
  const w = bx - ax + 1;
  if (w < 3 || by - ay < 2) return rectPoints(ax, ay, bx, by, filled);
  const r = w / 2;
  const cx = ax + r;
  const cy = ay + r;
  const cut = cy + 0.45 * r;
  const inset = r - Math.sqrt(r * r - (0.45 * r) ** 2);
  const inside = (x: number, y: number) => {
    if (x < ax || x > bx || y < ay || y > by) return false;
    const px = x + 0.5;
    const py = y + 0.5;
    if (py <= cut) return (px - cx) ** 2 + (py - cy) ** 2 <= r * r + 0.01;
    return px >= ax + inset && px <= bx + 1 - inset;
  };
  const pts: Point[] = [];
  for (let y = ay; y <= by; y++)
    for (let x = ax; x <= bx; x++) {
      if (!inside(x, y)) continue;
      if (filled || !inside(x - 1, y) || !inside(x + 1, y) || !inside(x, y - 1) || !inside(x, y + 1)) pts.push([x, y]);
    }
  return pts;
}

/** A stamp: rows of "1" (primary colour), "2" (secondary colour) and "." (unchanged). */
export type StampRows = string[];

/** Cells and colour slots of a stamp centered on (x, y). */
export function stampCells(rows: StampRows, x: number, y: number): { pt: Point; slot: 1 | 2 }[] {
  const h = rows.length;
  const w = Math.max(...rows.map((r) => r.length));
  const ox = x - Math.floor(w / 2);
  const oy = y - Math.floor(h / 2);
  const out: { pt: Point; slot: 1 | 2 }[] = [];
  rows.forEach((row, j) => {
    for (let i = 0; i < row.length; i++) {
      if (row[i] === "1" || row[i] === "2") out.push({ pt: [ox + i, oy + j], slot: row[i] === "1" ? 1 : 2 });
    }
  });
  return out;
}

/** Colour slot of a repeating pattern tile at (x, y). */
export function patternSlot(tile: StampRows, x: number, y: number): 1 | 2 {
  const h = tile.length;
  const row = tile[((y % h) + h) % h];
  const w = row.length;
  return row[((x % w) + w) % w] === "2" ? 2 : 1;
}

/** Outline/filled shape from a drag, with Shift (square/45°) and Ctrl (from center) modifiers. */
export function shapePoints(
  kind: ShapeKind,
  start: Point,
  end: Point,
  opts: { filled: boolean; constrain: boolean; fromCenter: boolean },
): Point[] {
  let a = start;
  let b = end;
  if (kind === "line") {
    if (opts.constrain) b = snapAngle(a, b);
    if (opts.fromCenter) a = [2 * start[0] - b[0], 2 * start[1] - b[1]];
    return linePoints(a[0], a[1], b[0], b[1]);
  }
  const square = kind === "square" || kind === "circle" || opts.constrain;
  if (square) {
    const side = Math.max(Math.abs(b[0] - a[0]), Math.abs(b[1] - a[1]));
    b = [a[0] + (b[0] >= a[0] ? side : -side), a[1] + (b[1] >= a[1] ? side : -side)];
  }
  if (opts.fromCenter) a = [2 * start[0] - b[0], 2 * start[1] - b[1]];
  if (kind === "arch") return archPoints(a[0], a[1], b[0], b[1], opts.filled);
  return kind === "rect" || kind === "square"
    ? rectPoints(a[0], a[1], b[0], b[1], opts.filled)
    : ellipsePoints(a[0], a[1], b[0], b[1], opts.filled);
}

/** Cells whose center lies inside a closed polygon (even-odd rule). */
export function polygonCells(poly: Point[], size: number): Point[] {
  if (poly.length < 3) return [];
  const out: Point[] = [];
  for (let y = 0; y < size; y++) {
    const cy = y + 0.5;
    const xs: number[] = [];
    for (let i = 0; i < poly.length; i++) {
      const [x1, y1] = poly[i];
      const [x2, y2] = poly[(i + 1) % poly.length];
      const ay = y1 + 0.5;
      const by = y2 + 0.5;
      if ((ay <= cy && by > cy) || (by <= cy && ay > cy)) {
        xs.push(x1 + 0.5 + ((cy - ay) / (by - ay)) * (x2 - x1));
      }
    }
    xs.sort((p, q) => p - q);
    for (let k = 0; k + 1 < xs.length; k += 2)
      for (let x = Math.max(0, Math.ceil(xs[k] - 0.5)); x <= Math.min(size - 1, Math.floor(xs[k + 1] - 0.5)); x++)
        out.push([x, y]);
  }
  return out;
}

/** Path of a freehand contour, closed back to its start. */
export function closedPath(points: Point[]): Point[] {
  const out: Point[] = [];
  for (let i = 0; i < points.length; i++) {
    const [x0, y0] = points[i];
    const [x1, y1] = points[(i + 1) % points.length];
    out.push(...linePoints(x0, y0, x1, y1));
  }
  return out;
}

// ---------------------------------------------------------------- colours

function channelDistance(a: string, b: string): number {
  if (a === b) return 0;
  if (!a || !b) return 999;
  const [r1, g1, b1] = hexToRgb(a);
  const [r2, g2, b2] = hexToRgb(b);
  return Math.max(Math.abs(r1 - r2), Math.abs(g1 - g2), Math.abs(b1 - b2));
}

/** Flood/magic-wand region: similar colours (tolerance 0–255), contiguous or global. */
export function regionMask(
  grid: Grid,
  size: number,
  sx: number,
  sy: number,
  opts: { tolerance: number; contiguous: boolean; diagonal: boolean; limit?: Mask | null },
): Mask {
  const mask = new Uint8Array(size * size);
  const target = grid[sy * size + sx];
  const match = (i: number) => (!opts.limit || opts.limit[i]) && channelDistance(grid[i], target) <= opts.tolerance;
  if (!opts.contiguous) {
    for (let i = 0; i < grid.length; i++) if (match(i)) mask[i] = 1;
    return mask;
  }
  const stack: number[] = [sy * size + sx];
  if (!match(stack[0])) return mask;
  mask[stack[0]] = 1;
  while (stack.length) {
    const i = stack.pop()!;
    const x = i % size;
    const y = (i - x) / size;
    for (let dy = -1; dy <= 1; dy++)
      for (let dx = -1; dx <= 1; dx++) {
        if ((!dx && !dy) || (!opts.diagonal && dx && dy)) continue;
        const nx = x + dx;
        const ny = y + dy;
        if (!inBounds(size, nx, ny)) continue;
        const j = ny * size + nx;
        if (mask[j] || !match(j)) continue;
        mask[j] = 1;
        stack.push(j);
      }
  }
  return mask;
}

const BAYER4 = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];

/** Two-colour gradient with ordered dithering, so it stays pixel-art friendly. */
export function ditheredGradient(
  region: Mask,
  size: number,
  from: Point,
  to: Point,
  c0: string,
  c1: string,
): Map<number, string> {
  const out = new Map<number, string>();
  const vx = to[0] - from[0];
  const vy = to[1] - from[1];
  const len2 = vx * vx + vy * vy;
  for (let i = 0; i < region.length; i++) {
    if (!region[i]) continue;
    const x = i % size;
    const y = (i - x) / size;
    const t = len2 ? Math.max(0, Math.min(1, ((x - from[0]) * vx + (y - from[1]) * vy) / len2)) : 0;
    const threshold = (BAYER4[(y % 4) * 4 + (x % 4)] + 0.5) / 16;
    out.set(i, t > threshold ? c1 : c0);
  }
  return out;
}

/**
 * Shading: the next lighter/darker colour from the available colours, staying
 * close to the original hue (like a colour ramp).
 */
export function shadeColor(color: string, available: string[], mode: "lighten" | "darken"): string | null {
  if (!color) return null;
  const l = luminance(color);
  const [h, s] = hexToHsl(color);
  let best: string | null = null;
  let bestScore = Infinity;
  for (const c of available) {
    if (c === color) continue;
    const lc = luminance(c);
    if (mode === "lighten" ? lc <= l + 0.01 : lc >= l - 0.01) continue;
    const [hc, sc] = hexToHsl(c);
    const dh = Math.min(Math.abs(hc - h), 360 - Math.abs(hc - h)) / 180;
    const hueWeight = s < 0.12 || sc < 0.12 ? 0.2 : 1;
    const score = Math.abs(lc - l) * 1.5 + dh * hueWeight + Math.abs(sc - s) * 0.3;
    if (score < bestScore) {
      bestScore = score;
      best = c;
    }
  }
  return best;
}

/**
 * Checks several colours against a rule (e.g. a constraint), counting each
 * accepted colour as used before checking the next. Returns the first reason
 * a colour is refused, or null.
 */
export function firstBlocked(colors: string[], grid: Grid, canUse: (c: string, g: Grid) => string | null): string | null {
  const probe = grid.slice();
  for (const c of new Set(colors)) {
    if (!c) continue;
    const reason = canUse(c, probe);
    if (reason) return reason;
    if (!probe.includes(c)) {
      const free = probe.indexOf("");
      if (free >= 0) probe[free] = c;
      else probe.push(c);
    }
  }
  return null;
}

export function replaceColor(grid: Grid, from: string, to: string): Grid {
  return grid.map((c) => (c === from ? to : c));
}

// ---------------------------------------------------------------- masks

export function maskFromPoints(points: Point[], size: number): Mask {
  const m = new Uint8Array(size * size);
  for (const [x, y] of points) if (inBounds(size, x, y)) m[y * size + x] = 1;
  return m;
}

export function combineMasks(base: Mask | null, add: Mask, mode: "replace" | "add" | "subtract"): Mask | null {
  if (mode === "replace" || !base) return mode === "subtract" ? null : add;
  const out = new Uint8Array(add.length);
  for (let i = 0; i < add.length; i++) out[i] = mode === "add" ? base[i] | add[i] : base[i] & (add[i] ^ 1);
  return maskIsEmpty(out) ? null : out;
}

export const maskIsEmpty = (m: Mask) => !m.some((v) => v);

export function maskAll(size: number): Mask {
  return new Uint8Array(size * size).fill(1);
}

export function invertMask(m: Mask | null, size: number): Mask | null {
  if (!m) return maskAll(size);
  const out = m.map((v) => v ^ 1) as Mask;
  return maskIsEmpty(out) ? null : out;
}

export function maskBounds(m: Mask, size: number) {
  let x0 = size, y0 = size, x1 = -1, y1 = -1;
  for (let i = 0; i < m.length; i++) {
    if (!m[i]) continue;
    const x = i % size;
    const y = (i - x) / size;
    if (x < x0) x0 = x;
    if (y < y0) y0 = y;
    if (x > x1) x1 = x;
    if (y > y1) y1 = y;
  }
  return x1 < 0 ? null : { x0, y0, x1, y1, w: x1 - x0 + 1, h: y1 - y0 + 1 };
}

/** SVG path tracing the border of a mask, in cell units. */
export function maskOutlinePath(m: Mask, size: number): string {
  let d = "";
  const at = (x: number, y: number) => inBounds(size, x, y) && m[y * size + x] === 1;
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      if (!at(x, y)) continue;
      if (!at(x, y - 1)) d += `M${x} ${y}h1`;
      if (!at(x, y + 1)) d += `M${x} ${y + 1}h1`;
      if (!at(x - 1, y)) d += `M${x} ${y}v1`;
      if (!at(x + 1, y)) d += `M${x + 1} ${y}v1`;
    }
  return d;
}

// ---------------------------------------------------------------- transforms

type Moved = { grid: Grid; mask: Mask | null };

/** Applies a cell mapping to the selected cells (or the whole layer). */
function remap(grid: Grid, size: number, mask: Mask | null, map: (x: number, y: number) => Point): Moved {
  const out = grid.slice();
  const outMask = mask ? new Uint8Array(mask.length) : null;
  const moved: [number, string][] = [];
  for (let i = 0; i < grid.length; i++) {
    if (mask && !mask[i]) continue;
    const x = i % size;
    const y = (i - x) / size;
    const [nx, ny] = map(x, y);
    out[i] = "";
    if (inBounds(size, nx, ny)) {
      moved.push([ny * size + nx, grid[i]]);
      if (outMask) outMask[ny * size + nx] = 1;
    }
  }
  for (const [j, c] of moved) if (c || !mask) out[j] = c;
  return { grid: out, mask: outMask && !maskIsEmpty(outMask) ? outMask : null };
}

export function translate(grid: Grid, size: number, mask: Mask | null, dx: number, dy: number): Moved {
  return remap(grid, size, mask, (x, y) => [x + dx, y + dy]);
}

export function flip(grid: Grid, size: number, mask: Mask | null, axis: "h" | "v"): Moved {
  const b = mask ? maskBounds(mask, size) : { x0: 0, y0: 0, x1: size - 1, y1: size - 1 };
  if (!b) return { grid, mask };
  return remap(grid, size, mask, (x, y) => (axis === "h" ? [b.x0 + b.x1 - x, y] : [x, b.y0 + b.y1 - y]));
}

export function rotate(grid: Grid, size: number, mask: Mask | null, dir: "cw" | "ccw"): Moved {
  const b = mask ? maskBounds(mask, size) : { x0: 0, y0: 0, x1: size - 1, y1: size - 1 };
  if (!b) return { grid, mask };
  // Exact integer rotation of the bounding box, re-centered on the old one.
  const w = b.x1 - b.x0 + 1;
  const h = b.y1 - b.y0 + 1;
  const nx0 = b.x0 + Math.floor((w - h) / 2);
  const ny0 = b.y0 + Math.floor((h - w) / 2);
  return remap(grid, size, mask, (x, y) => {
    const rx = x - b.x0;
    const ry = y - b.y0;
    return dir === "cw" ? [nx0 + (h - 1 - ry), ny0 + rx] : [nx0 + ry, ny0 + (w - 1 - rx)];
  });
}

/** One-pixel outline around the drawing (or the selection's content). */
export function outline(grid: Grid, size: number, mask: Mask | null, color: string): Grid {
  const out = grid.slice();
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const i = y * size + x;
      if (grid[i]) continue;
      const near = [
        [x - 1, y],
        [x + 1, y],
        [x, y - 1],
        [x, y + 1],
      ].some(([nx, ny]) => inBounds(size, nx, ny) && grid[ny * size + nx] && (!mask || mask[ny * size + nx]));
      if (near) out[i] = color;
    }
  return out;
}

// ---------------------------------------------------------------- clipboard

export type Clip = { x: number; y: number; w: number; h: number; cells: Grid };

export function copyRegion(grid: Grid, size: number, mask: Mask | null): Clip | null {
  const m = mask ?? maskAll(size);
  const b = maskBounds(m, size);
  if (!b) return null;
  const cells: Grid = [];
  for (let y = b.y0; y <= b.y1; y++)
    for (let x = b.x0; x <= b.x1; x++) cells.push(m[y * size + x] ? grid[y * size + x] : "");
  if (cells.every((c) => !c)) return null;
  return { x: b.x0, y: b.y0, w: b.w, h: b.h, cells };
}

export function pasteClip(grid: Grid, size: number, clip: Clip): Moved {
  const out = grid.slice();
  const mask = new Uint8Array(size * size);
  // Keep the original position if it fits, otherwise the top-left corner.
  const ox = clip.x + clip.w <= size ? clip.x : 0;
  const oy = clip.y + clip.h <= size ? clip.y : 0;
  for (let y = 0; y < clip.h; y++)
    for (let x = 0; x < clip.w; x++) {
      const c = clip.cells[y * clip.w + x];
      const tx = ox + x;
      const ty = oy + y;
      if (!c || !inBounds(size, tx, ty)) continue;
      out[ty * size + tx] = c;
      mask[ty * size + tx] = 1;
    }
  return { grid: out, mask: maskIsEmpty(mask) ? null : mask };
}

export function clearMasked(grid: Grid, mask: Mask): Grid {
  return grid.map((c, i) => (mask[i] ? "" : c));
}

export const linePts = linePoints;
