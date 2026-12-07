// Server-side PNG rendering of a pixel artwork (no dependencies): the PNG is
// produced from validated pixel data, never taken from the browser.
import "server-only";
import { promisify } from "node:util";
import { deflate as deflateCb, deflateSync } from "node:zlib";
import type { PixelDoc } from "@/lib/types";
import { db, fetchAll } from "./core";

const deflateAsync = promisify(deflateCb);

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

function crc32(buf: Buffer): number {
  let c = 0xffffffff;
  for (const b of buf) c = CRC_TABLE[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type: string, data: Buffer): Buffer {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, "ascii"), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([len, body, crc]);
}

function buildRawRgba(doc: PixelDoc, scale: number): { w: number; raw: Buffer; ihdr: Buffer } {
  const w = doc.size * scale;
  const rgba = doc.colors.map((hex) => [parseInt(hex.slice(1, 3), 16), parseInt(hex.slice(3, 5), 16), parseInt(hex.slice(5, 7), 16)]);
  const row = 1 + w * 4;
  const raw = Buffer.alloc(row * w);
  for (let y = 0; y < w; y++) {
    raw[y * row] = 0; // filter: none
    const sy = Math.floor(y / scale);
    for (let x = 0; x < w; x++) {
      const k = doc.data[sy * doc.size + Math.floor(x / scale)];
      if (!k) continue;
      const [r, g, b] = rgba[k - 1];
      const o = y * row + 1 + x * 4;
      raw[o] = r;
      raw[o + 1] = g;
      raw[o + 2] = b;
      raw[o + 3] = 255;
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(w, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  return { w, raw, ihdr };
}

function wrapPng(ihdr: Buffer, compressed: Buffer): Buffer {
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", ihdr),
    chunk("IDAT", compressed),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

/** Synchronous RGBA PNG rendering (useful for tests/CLI). */
export function renderPng(doc: PixelDoc, scale = 16): Buffer {
  const { raw, ihdr } = buildRawRgba(doc, scale);
  return wrapPng(ihdr, deflateSync(raw, { level: 6 }));
}

/** Asynchronous RGBA PNG rendering (keeps the Node.js event loop responsive). */
export async function renderPngAsync(doc: PixelDoc, scale = 16): Promise<Buffer> {
  const { raw, ihdr } = buildRawRgba(doc, scale);
  const compressed = await deflateAsync(raw, { level: 6 });
  return wrapPng(ihdr, compressed);
}

const BUCKET = "artworks";
let bucketReady = false;

/** Private storage bucket (server access only). */
async function ensureBucket() {
  if (bucketReady) return;
  const { data, error: getErr } = await db().storage.getBucket(BUCKET);
  if (data) {
    bucketReady = true;
    return;
  }
  if (getErr && !/not found/i.test(getErr.message)) throw getErr;
  const { error: createErr } = await db().storage.createBucket(BUCKET, {
    public: false,
    fileSizeLimit: "2MB",
    allowedMimeTypes: ["image/png"],
  });
  if (createErr && !/already exists/i.test(createErr.message)) throw createErr;
  bucketReady = true;
}

/** Stores the PNG of a submission; returns its storage path (or null if storage fails). */
export async function storeSubmissionPng(doc: PixelDoc, number: number, submissionId: string): Promise<string | null> {
  try {
    await ensureBucket();
    const path = `submissions/${String(number).padStart(3, "0")}-${submissionId}.png`;
    const png = await renderPngAsync(doc);
    const { error } = await db().storage.from(BUCKET).upload(path, png, { contentType: "image/png", upsert: true });
    if (error) throw error;
    return path;
  } catch (e) {
    console.error("[png] storage upload failed:", e);
    return null;
  }
}

const ORPHAN_GRACE_MS = 5 * 60_000;

/**
 * Removes stored PNGs that no submission points to any more (deleted
 * artworks, participants or registrations, wipes, restores).
 * Paginates submission rows and skips freshly uploaded files (< 5 min old)
 * so concurrent submissions cannot be raced and deleted.
 */
export async function sweepOrphanPngs(): Promise<void> {
  try {
    const rows = await fetchAll<{ png_url: string | null }>(
      (from, to) => db().from("submissions").select("png_url").not("png_url", "is", null).range(from, to),
      "submission png urls",
    );
    const keep = new Set(rows.map((r) => r.png_url).filter((u): u is string => !!u));
    const cutoff = Date.now() - ORPHAN_GRACE_MS;
    const orphans: string[] = [];
    for (let offset = 0; ; offset += 1000) {
      const { data: files, error: listError } = await db().storage.from(BUCKET).list("submissions", { limit: 1000, offset });
      if (listError) {
        if (/not found/i.test(listError.message)) return;
        throw listError;
      }
      for (const f of files) {
        const path = `submissions/${f.name}`;
        if (!f.name.endsWith(".png") || keep.has(path)) continue;
        const ts = f.updated_at || f.created_at;
        if (ts && new Date(ts).getTime() > cutoff) continue;
        orphans.push(path);
      }
      if (files.length < 1000) break;
    }
    for (let i = 0; i < orphans.length; i += 100) {
      const { error: rmError } = await db().storage.from(BUCKET).remove(orphans.slice(i, i + 100));
      if (rmError) throw rmError;
    }
  } catch (e) {
    console.error("[png] cleanup failed:", e);
  }
}
