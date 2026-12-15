import type { PixelDoc } from "./types";

export type DemoColorInfo = {
  /** Lowercase "#rrggbb" hex colour code. */
  hex: string;
  /** Number of pixels painted with this colour in the animator's demo. */
  count: number;
  /** Exact (x, y) pixel positions on the demo grid (0-indexed). */
  positions: [number, number][];
  /** Bounding box of all pixels using this colour. */
  bounds: { minX: number; maxX: number; minY: number; maxY: number };
  /** Compact human-readable summary of where this colour is placed. */
  summary: string;
};

export type DemoLatestStroke = {
  hex: string;
  positions: [number, number][];
  summary: string;
};

/** Formats a list of (x, y) positions compactly for badges and tooltips. */
export function formatPositionsSummary(positions: [number, number][]): string {
  if (!positions.length) return "—";
  if (positions.length <= 4) {
    return positions.map(([x, y]) => `(${x},${y})`).join(" ");
  }
  let minX = positions[0][0];
  let maxX = positions[0][0];
  let minY = positions[0][1];
  let maxY = positions[0][1];
  for (const [x, y] of positions) {
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
  }
  if (minX === maxX) return `x:${minX} y:${minY}–${maxY}`;
  if (minY === maxY) return `x:${minX}–${maxX} y:${minY}`;
  return `x:${minX}–${maxX}, y:${minY}–${maxY}`;
}

/**
 * Extracts every colour currently drawn in the animator's demo PixelDoc
 * together with its exact (x, y) pixel coordinates and bounding box.
 */
export function extractDemoColors(doc: PixelDoc | null | undefined): DemoColorInfo[] {
  if (!doc) return [];
  const { size, colors, data } = doc;
  const byHex = new Map<string, [number, number][]>();

  for (let i = 0; i < data.length; i++) {
    const k = data[i];
    if (k <= 0) continue;
    const hex = colors[k - 1]?.toLowerCase();
    if (!hex) continue;
    const x = i % size;
    const y = (i - x) / size;
    let list = byHex.get(hex);
    if (!list) {
      list = [];
      byHex.set(hex, list);
    }
    list.push([x, y]);
  }

  const out: DemoColorInfo[] = [];
  for (const [hex, positions] of byHex) {
    let minX = positions[0][0];
    let maxX = positions[0][0];
    let minY = positions[0][1];
    let maxY = positions[0][1];
    for (const [x, y] of positions) {
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
    out.push({
      hex,
      count: positions.length,
      positions,
      bounds: { minX, maxX, minY, maxY },
      summary: formatPositionsSummary(positions),
    });
  }

  // Most prominent colours first for clean scannability.
  out.sort((a, b) => b.count - a.count || a.hex.localeCompare(b.hex));
  return out;
}

/**
 * Detects the latest painted colour and pixel positions between two snapshots
 * of the animator's live demo, so participants immediately see what the
 * animator just drew and with which colour code.
 */
export function diffLatestDemoStroke(prev: PixelDoc | null, next: PixelDoc | null): DemoLatestStroke | null {
  if (!prev || !next || prev.size !== next.size) return null;
  const size = next.size;
  const addedByHex = new Map<string, [number, number][]>();

  for (let i = 0; i < next.data.length; i++) {
    const nk = next.data[i];
    if (nk <= 0) continue;
    const nextHex = next.colors[nk - 1]?.toLowerCase();
    if (!nextHex) continue;
    const pk = prev.data[i] ?? 0;
    const prevHex = pk > 0 ? prev.colors[pk - 1]?.toLowerCase() : null;
    if (nextHex === prevHex) continue;
    const x = i % size;
    const y = (i - x) / size;
    let list = addedByHex.get(nextHex);
    if (!list) {
      list = [];
      addedByHex.set(nextHex, list);
    }
    list.push([x, y]);
  }

  if (addedByHex.size === 0) return null;
  let bestHex = "";
  let bestPositions: [number, number][] = [];
  for (const [hex, positions] of addedByHex) {
    if (positions.length > bestPositions.length) {
      bestHex = hex;
      bestPositions = positions;
    }
  }
  return {
    hex: bestHex,
    positions: bestPositions,
    summary: formatPositionsSummary(bestPositions),
  };
}
