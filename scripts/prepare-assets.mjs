// Prepares the brand assets in public/brand from the original artwork.
// Usage: node scripts/prepare-assets.mjs <splash.png> <n7gd-logo.png>
//
// - splash.webp : the original splash with the baked-in loading bar and
//                 "Chargement..." text removed (they are rendered live in HTML).
// - scene.webp  : the same scene with the whole central title block removed,
//                 used as the backdrop of the other pages.
// - n7gd.png    : the N7GD logo with its dark background turned transparent.
// - app/icon.png: favicon cut from the palette illustration.
import sharp from "sharp";
import { mkdirSync } from "node:fs";

const [splashSrc, logoSrc] = process.argv.slice(2);
if (!splashSrc || !logoSrc) {
  console.error("usage: node scripts/prepare-assets.mjs <splash.png> <logo.png>");
  process.exit(1);
}
mkdirSync("public/brand", { recursive: true });

/** Harmonic (Laplace) fill of the masked rectangles, then re-pixelate them. */
function inpaint(data, width, height, rects, block = 6) {
  const mask = new Uint8Array(width * height);
  for (const r of rects)
    for (let y = r.y0; y < r.y1; y++)
      for (let x = r.x0; x < r.x1; x++) mask[y * width + x] = 1;

  for (let c = 0; c < 3; c++) {
    const v = new Float32Array(width * height);
    for (let i = 0; i < width * height; i++) v[i] = data[i * 4 + c];
    // Initial guess: vertical linear interpolation inside each rectangle.
    for (const r of rects)
      for (let x = r.x0; x < r.x1; x++) {
        const top = v[(r.y0 - 1) * width + x];
        const bot = v[r.y1 * width + x];
        for (let y = r.y0; y < r.y1; y++) {
          const t = (y - r.y0 + 1) / (r.y1 - r.y0 + 1);
          v[y * width + x] = top * (1 - t) + bot * t;
        }
      }
    // Successive over-relaxation of the Laplace equation.
    const omega = 1.9;
    for (let it = 0; it < 500; it++)
      for (const r of rects)
        for (let y = r.y0; y < r.y1; y++)
          for (let x = r.x0; x < r.x1; x++) {
            const i = y * width + x;
            const avg = (v[i - 1] + v[i + 1] + v[i - width] + v[i + width]) / 4;
            v[i] += omega * (avg - v[i]);
          }
    for (let i = 0; i < width * height; i++)
      if (mask[i]) data[i * 4 + c] = Math.max(0, Math.min(255, Math.round(v[i])));
  }

  // Block-average the filled area so it keeps a pixel-art texture.
  for (let by = 0; by < height; by += block)
    for (let bx = 0; bx < width; bx += block) {
      let n = 0;
      const sum = [0, 0, 0];
      for (let y = by; y < Math.min(by + block, height); y++)
        for (let x = bx; x < Math.min(bx + block, width); x++) {
          const i = y * width + x;
          if (!mask[i]) continue;
          n++;
          for (let c = 0; c < 3; c++) sum[c] += data[i * 4 + c];
        }
      if (!n) continue;
      for (let y = by; y < Math.min(by + block, height); y++)
        for (let x = bx; x < Math.min(bx + block, width); x++) {
          const i = y * width + x;
          if (!mask[i]) continue;
          for (let c = 0; c < 3; c++) data[i * 4 + c] = Math.round(sum[c] / n);
        }
    }
}

const { data, info } = await sharp(splashSrc)
  .ensureAlpha()
  .raw()
  .toBuffer({ resolveWithObject: true });
const { width, height } = info;

const BAR = { x0: 484, y0: 622, x1: 1116, y1: 696 };
const LOADING_TEXT = { x0: 660, y0: 696, x1: 942, y1: 746 };
const PALETTE = { x0: 636, y0: 66, x1: 1044, y1: 366 };
const TITLE = { x0: 432, y0: 366, x1: 1172, y1: 528 };
const TAGLINE = { x0: 522, y0: 528, x1: 1088, y1: 600 };

const splash = Buffer.from(data);
inpaint(splash, width, height, [BAR, LOADING_TEXT]);
await sharp(splash, { raw: { width, height, channels: 4 } })
  .removeAlpha()
  .webp({ quality: 90 })
  .toFile("public/brand/splash.webp");

const scene = Buffer.from(data);
inpaint(scene, width, height, [PALETTE, TITLE, TAGLINE, BAR, LOADING_TEXT]);
await sharp(scene, { raw: { width, height, channels: 4 } })
  .removeAlpha()
  .webp({ quality: 88 })
  .toFile("public/brand/scene.webp");

// Favicon from the palette illustration.
await sharp(splashSrc)
  .extract({ left: 648, top: 92, width: 300, height: 300 })
  .resize(256, 256)
  .png()
  .toFile("app/icon.png");

// Logo: keep the bright letters, drop the dark background and its soft glow
// (the glow is re-created in CSS with a drop-shadow so it suits any backdrop).
{
  const { data: px, info: li } = await sharp(logoSrc)
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  const bg = [px[0], px[1], px[2]];
  const out = Buffer.alloc(px.length);
  const LOW = 95; // glow pixels peak around 80
  const HIGH = 150; // letter pixels start around 140
  for (let i = 0; i < li.width * li.height; i++) {
    const peak = Math.max(px[i * 4], px[i * 4 + 1], px[i * 4 + 2]);
    const a = Math.max(0, Math.min(1, (peak - LOW) / (HIGH - LOW)));
    out[i * 4 + 3] = Math.round(a * 255);
    for (let c = 0; c < 3; c++) {
      const v = px[i * 4 + c];
      out[i * 4 + c] = a ? Math.max(0, Math.min(255, Math.round((v - (1 - a) * bg[c]) / a))) : 0;
    }
  }
  await sharp(out, { raw: { width: li.width, height: li.height, channels: 4 } })
    .trim({ threshold: 1 })
    .resize({ width: 720 })
    .png({ compressionLevel: 9, palette: true, quality: 95 })
    .toFile("public/brand/n7gd.png");
}

console.log("brand assets written to public/brand and app/icon.png");
