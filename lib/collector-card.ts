"use client";

import { categoryName } from "./catalog";
import { docToGrid, downloadBlob, drawGrid, safeFilename } from "./pixels";
import type { CategoryId, PixelDoc } from "./types";

export type CollectorCardInput = {
  doc: PixelDoc;
  title: string;
  pseudonym: string;
  category: CategoryId | null;
  number?: number | null;
  constraintName?: string | null;
  awards?: string[];
};

/**
 * Draws a 1080×1350 (4:5 social-ready) retro N7GD Pixel Lab Collector Card PNG
 * on an offscreen canvas with razor-sharp nearest-neighbor pixel art scaling.
 */
export function renderCollectorCardCanvas(input: CollectorCardInput): HTMLCanvasElement {
  const W = 1080;
  const H = 1350;
  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext("2d")!;

  // 1) Deep twilight night backdrop with subtle pixel grid
  const grad = ctx.createLinearGradient(0, 0, 0, H);
  grad.addColorStop(0, "#120c33");
  grad.addColorStop(0.55, "#1d1252");
  grad.addColorStop(1, "#0f0a26");
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, W, H);

  ctx.strokeStyle = "rgba(139, 92, 255, 0.13)";
  ctx.lineWidth = 2;
  for (let x = 0; x <= W; x += 36) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, H);
    ctx.stroke();
  }
  for (let y = 0; y <= H; y += 36) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(W, y);
    ctx.stroke();
  }

  // Decorative pixel stars
  const stars = [
    [92, 88, 6, "#3ee8ff"],
    [986, 94, 8, "#ffd93d"],
    [136, 1254, 6, "#ff4fd8"],
    [956, 1230, 6, "#c9a2ff"],
    [540, 64, 5, "#ffffff"],
  ] as const;
  for (const [sx, sy, sz, col] of stars) {
    ctx.fillStyle = col;
    ctx.fillRect(sx, sy, sz, sz);
  }

  // 2) Outer retro arcade card frame
  const pad = 44;
  ctx.fillStyle = "#0b0820";
  ctx.fillRect(pad + 12, pad + 12, W - pad * 2, H - pad * 2);
  ctx.fillStyle = "#181040";
  ctx.fillRect(pad, pad, W - pad * 2, H - pad * 2);
  ctx.strokeStyle = "#0b0820";
  ctx.lineWidth = 8;
  ctx.strokeRect(pad, pad, W - pad * 2, H - pad * 2);
  ctx.strokeStyle = "#8b5cff";
  ctx.lineWidth = 4;
  ctx.strokeRect(pad + 10, pad + 10, W - pad * 2 - 20, H - pad * 2 - 20);

  // Corner cyan pixel accents
  const corners = [
    [pad + 10, pad + 10],
    [W - pad - 24, pad + 10],
    [pad + 10, H - pad - 24],
    [W - pad - 24, H - pad - 24],
  ];
  ctx.fillStyle = "#3ee8ff";
  for (const [cx, cy] of corners) ctx.fillRect(cx, cy, 14, 14);

  // 3) Header strip
  ctx.fillStyle = "#3ee8ff";
  ctx.font = "700 30px monospace";
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  ctx.fillText("N7GD  ·  PIXEL LAB", pad + 42, pad + 62);

  if (input.number) {
    const tag = `#${String(input.number).padStart(2, "0")}`;
    ctx.font = "700 34px monospace";
    const tw = ctx.measureText(tag).width + 36;
    const bx = W - pad - 42 - tw;
    const by = pad + 36;
    ctx.fillStyle = "#8b5cff";
    ctx.fillRect(bx, by, tw, 52);
    ctx.strokeStyle = "#0b0820";
    ctx.lineWidth = 5;
    ctx.strokeRect(bx, by, tw, 52);
    ctx.fillStyle = "#ffffff";
    ctx.textAlign = "center";
    ctx.fillText(tag, bx + tw / 2, by + 27);
  }

  // Pixel divider under header
  for (let x = pad + 42; x < W - pad - 42; x += 20) {
    ctx.fillStyle = x % 40 === 0 ? "#8b5cff" : "#3ee8ff";
    ctx.fillRect(x, pad + 104, 10, 6);
  }

  // 4) Artwork frame (768×768 crisp upscaled pixel art)
  const artSize = 768;
  const artX = (W - artSize) / 2;
  const artY = pad + 138;

  // Hard shadow + cream border
  ctx.fillStyle = "#0b0820";
  ctx.fillRect(artX + 12, artY + 12, artSize, artSize);
  ctx.fillStyle = "#f7f1e3";
  ctx.fillRect(artX - 10, artY - 10, artSize + 20, artSize + 20);
  ctx.strokeStyle = "#0b0820";
  ctx.lineWidth = 8;
  ctx.strokeRect(artX - 10, artY - 10, artSize + 20, artSize + 20);

  // Subtle checkerboard behind transparent pixels
  const tile = 24;
  for (let y = 0; y < artSize; y += tile) {
    for (let x = 0; x < artSize; x += tile) {
      ctx.fillStyle = ((x / tile + y / tile) & 1) === 0 ? "#ffffff" : "#ebe6f4";
      ctx.fillRect(artX + x, artY + y, tile, tile);
    }
  }

  // Render artwork to native canvas, then blit crisp nearest-neighbor
  const src = document.createElement("canvas");
  src.width = input.doc.size;
  src.height = input.doc.size;
  drawGrid(src.getContext("2d")!, docToGrid(input.doc), input.doc.size);
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(src, artX, artY, artSize, artSize);

  // 5) Optional Award Ribbon overlapping bottom-right of artwork frame
  const primaryAward = input.awards?.[0];
  if (primaryAward) {
    const label = `★  ${primaryAward.toUpperCase()}  ★`;
    ctx.font = "700 28px monospace";
    const rw = Math.min(artSize - 24, ctx.measureText(label).width + 52);
    const rx = (W - rw) / 2;
    const ry = artY + artSize - 32;
    ctx.fillStyle = "#0b0820";
    ctx.fillRect(rx + 6, ry + 6, rw, 56);
    ctx.fillStyle = "#ffd93d";
    ctx.fillRect(rx, ry, rw, 56);
    ctx.strokeStyle = "#0b0820";
    ctx.lineWidth = 6;
    ctx.strokeRect(rx, ry, rw, 56);
    ctx.fillStyle = "#0b0820";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(label, W / 2, ry + 29, rw - 24);
  }

  // 6) Artwork metadata block
  const infoY = artY + artSize + (primaryAward ? 74 : 58);
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";

  // Title (shrink slightly for long titles)
  const titleText = input.title.trim() || "Untitled Pixel Art";
  ctx.font = titleText.length > 22 ? "700 44px sans-serif" : "700 54px sans-serif";
  ctx.fillStyle = "#0b0820";
  ctx.fillText(titleText, W / 2 + 4, infoY + 4, W - pad * 2 - 80);
  ctx.fillStyle = "#fffaf0";
  ctx.fillText(titleText, W / 2, infoY, W - pad * 2 - 80);

  // Artist & category
  ctx.font = "700 30px monospace";
  ctx.fillStyle = "#3ee8ff";
  ctx.fillText(`by ${input.pseudonym}`, W / 2, infoY + 60, W - pad * 2 - 80);

  // Pill badges row (Category · Size · Constraint)
  const pills = [
    categoryName(input.category),
    `${input.doc.size}×${input.doc.size}`,
    ...(input.constraintName ? [input.constraintName] : []),
  ];
  ctx.font = "700 24px monospace";
  const pillGap = 16;
  const pillWidths = pills.map((p) => ctx.measureText(p).width + 36);
  const totalW = pillWidths.reduce((s, w) => s + w, 0) + pillGap * (pills.length - 1);
  let px = (W - totalW) / 2;
  const py = infoY + 102;
  pills.forEach((p, idx) => {
    const pw = pillWidths[idx];
    ctx.fillStyle = idx === 0 ? "#ff4fd8" : idx === 1 ? "#8b5cff" : "#271b59";
    ctx.fillRect(px, py, pw, 42);
    ctx.strokeStyle = "#0b0820";
    ctx.lineWidth = 4;
    ctx.strokeRect(px, py, pw, 42);
    ctx.fillStyle = idx === 0 ? "#0b0820" : "#fffaf0";
    ctx.fillText(p, px + pw / 2, py + 22);
    px += pw + pillGap;
  });

  // 7) Footer
  ctx.font = "700 22px monospace";
  ctx.fillStyle = "#cbb8ff";
  ctx.fillText("PIXEL ART WORKSHOP  •  CREATE • DRAW • PLAY", W / 2, H - pad - 44);

  return canvas;
}

export async function downloadCollectorCard(input: CollectorCardInput): Promise<void> {
  const canvas = renderCollectorCardCanvas(input);
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
  if (!blob) return;
  const name = safeFilename(`pixel-lab-card-${input.pseudonym}-${input.title}`);
  downloadBlob(blob, `${name}.png`);
}
