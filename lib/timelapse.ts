/**
 * Compact RLE stroke time-lapse encoder/decoder stored optionally inside
 * `PixelDoc.timelapse` (JSONB-compatible, zero DB migration required).
 *
 * Format per keyframe: comma-separated tokens of `<colorIndex>` (count=1) or
 * `<colorIndex>x<runLength>`, referencing `doc.colors` (0 = transparent).
 */

import { docToGrid, gridToDoc, type Grid } from "./pixels";
import type { CanvasSize, PixelDoc } from "./types";

export const MAX_TIMELAPSE_FRAMES = 24;
export const MAX_TIMELAPSE_FRAME_CHARS = 8192;

const FRAME_RE = /^(?:\d+(?:x\d+)?)(?:,\d+(?:x\d+)?)*$/;

/** Run-length encodes a flat palette-index array into a compact ASCII string. */
export function encodeRleFrame(data: readonly number[]): string {
  if (!data.length) return "";
  const parts: string[] = [];
  let cur = data[0];
  let run = 1;
  for (let i = 1; i < data.length; i++) {
    if (data[i] === cur) {
      run++;
    } else {
      parts.push(run > 1 ? `${cur}x${run}` : `${cur}`);
      cur = data[i];
      run = 1;
    }
  }
  parts.push(run > 1 ? `${cur}x${run}` : `${cur}`);
  return parts.join(",");
}

/** Validates and decodes an RLE frame back into a flat palette-index array. */
export function decodeRleFrame(encoded: string, expectedLen: number, maxColorIndex: number): number[] | null {
  if (typeof encoded !== "string" || !encoded.length || encoded.length > MAX_TIMELAPSE_FRAME_CHARS) return null;
  if (!FRAME_RE.test(encoded)) return null;
  const out: number[] = [];
  const tokens = encoded.split(",");
  for (const tok of tokens) {
    const xIdx = tok.indexOf("x");
    const color = xIdx === -1 ? Number(tok) : Number(tok.slice(0, xIdx));
    const count = xIdx === -1 ? 1 : Number(tok.slice(xIdx + 1));
    if (!Number.isInteger(color) || color < 0 || color > maxColorIndex) return null;
    if (!Number.isInteger(count) || count < 1 || out.length + count > expectedLen) return null;
    for (let i = 0; i < count; i++) out.push(color);
  }
  return out.length === expectedLen ? out : null;
}

/** Validates an optional timelapse array against a PixelDoc's size and palette. */
export function parseTimelapse(value: unknown, size: CanvasSize, maxColorIndex: number): string[] | undefined {
  if (value === undefined || value === null) return undefined;
  if (!Array.isArray(value) || value.length > MAX_TIMELAPSE_FRAMES) return undefined;
  const expectedLen = size * size;
  const frames: string[] = [];
  for (const item of value) {
    if (typeof item !== "string") return undefined;
    if (!decodeRleFrame(item, expectedLen, maxColorIndex)) return undefined;
    frames.push(item);
  }
  return frames.length ? frames : undefined;
}

/** Returns true if two grids differ by at least `minDiff` cells. */
export function gridsDiffer(a: Grid, b: Grid, minDiff = 1): boolean {
  if (a.length !== b.length) return true;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) {
      diff++;
      if (diff >= minDiff) return true;
    }
  }
  return false;
}

/**
 * Appends a lightweight snapshot to a participant's local history list,
 * evenly thinning when it exceeds `maxFrames` while keeping the start & end.
 */
export function appendTimelapseSnapshot(frames: PixelDoc[], next: PixelDoc, maxFrames = MAX_TIMELAPSE_FRAMES): PixelDoc[] {
  // If canvas size changed, start fresh for the new canvas size.
  const sameSize = frames.filter((f) => f.size === next.size);
  const last = sameSize.at(-1);
  if (last && !gridsDiffer(docToGrid(last), docToGrid(next), 3)) return sameSize;
  const appended = [...sameSize, { size: next.size, colors: next.colors, data: next.data }];
  if (appended.length <= maxFrames) return appended;
  // Evenly thin to maxFrames while preserving index 0 (first mark) and the last frame.
  const kept: PixelDoc[] = [appended[0]];
  const interiorSlots = maxFrames - 2;
  const step = (appended.length - 2) / interiorSlots;
  for (let i = 0; i < interiorSlots; i++) {
    kept.push(appended[1 + Math.floor(i * step)]);
  }
  kept.push(appended[appended.length - 1]);
  return kept;
}

/**
 * Packs recorded keyframes into `finalDoc.timelapse`, merging any earlier
 * colors used during the process into `colors` (up to 512) so replay colors
 * stay 100% faithful even if earlier sketch colors were painted over.
 */
export function attachTimelapse(finalGrid: Grid, size: CanvasSize, snapshots: PixelDoc[]): PixelDoc {
  const base = gridToDoc(finalGrid, size);
  const matching = snapshots.filter((s) => s.size === size);
  if (matching.length < 1) return base;

  const colors = [...base.colors];
  const colorIdx = new Map<string, number>();
  colors.forEach((c, i) => colorIdx.set(c, i + 1));

  const encoded: string[] = [];
  const encodeGrid = (grid: Grid): string | null => {
    const indices = new Array<number>(size * size);
    for (let i = 0; i < indices.length; i++) {
      const hex = grid[i];
      if (!hex) {
        indices[i] = 0;
        continue;
      }
      let idx = colorIdx.get(hex);
      if (idx === undefined) {
        if (colors.length >= 512) {
          idx = 0;
        } else {
          colors.push(hex);
          idx = colors.length;
          colorIdx.set(hex, idx);
        }
      }
      indices[i] = idx;
    }
    const rle = encodeRleFrame(indices);
    return rle.length <= MAX_TIMELAPSE_FRAME_CHARS ? rle : null;
  };

  for (const snap of matching.slice(-(MAX_TIMELAPSE_FRAMES - 1))) {
    const rle = encodeGrid(docToGrid(snap));
    if (rle && rle !== encoded.at(-1)) encoded.push(rle);
  }
  const finalRle = encodeRleFrame(base.data);
  if (finalRle.length <= MAX_TIMELAPSE_FRAME_CHARS && finalRle !== encoded.at(-1)) {
    encoded.push(finalRle);
  }

  if (encoded.length < 2) return base;
  return {
    size: base.size,
    colors,
    data: base.data,
    timelapse: encoded.slice(-MAX_TIMELAPSE_FRAMES),
  };
}

/** Unpacks `doc.timelapse` into playable `Grid[]` frames (always ending on the final artwork). */
export function unpackTimelapse(doc: PixelDoc): Grid[] {
  const finalGrid = docToGrid(doc);
  if (!doc.timelapse?.length) return [finalGrid];
  const expectedLen = doc.size * doc.size;
  const frames: Grid[] = [];
  for (const rle of doc.timelapse) {
    const indices = decodeRleFrame(rle, expectedLen, doc.colors.length);
    if (!indices) continue;
    frames.push(indices.map((k) => (k === 0 ? "" : (doc.colors[k - 1] ?? ""))));
  }
  if (!frames.length) return [finalGrid];
  if (gridsDiffer(frames[frames.length - 1], finalGrid, 1)) frames.push(finalGrid);
  return frames;
}
