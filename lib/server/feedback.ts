// Visitor feedback: the public form on /feedback (reached from the QR code on
// /qr) and its administration. Anyone can send feedback (no account), so the
// endpoint is rate limited, has a honeypot, and every photo is decoded and
// re-encoded by the server (EXIF/GPS and anything hidden in the file dropped).
import "server-only";
import { randomUUID } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import sharp from "sharp";
import { z } from "zod";
import type { FeedbackItem } from "@/lib/api-types";
import { FEEDBACK, parseFeedback, type FeedbackImageType } from "@/lib/feedback";
import { check, db, fetchAll, HttpError, readJson } from "./core";
import { activity, currentEventId, notifyDataChanged } from "./event";
import { assertUnder, countHit, enforce, LIMITS, securityEvent } from "./security";
import { requireAdmin } from "./sessions";

const BUCKET = "feedback";
const id = z.string().uuid();

// Base64 of the largest photo the browser may send.
const MAX_B64 = Math.ceil(FEEDBACK.uploadMaxBytes / 3) * 4;

const feedbackSchema = z.strictObject({
  fullName: z.string().max(200).optional(),
  // Missing rating or comment: refused by parseFeedback, with a message per field.
  rating: z.number().optional(),
  comment: z.string().max(4000).optional(),
  images: z
    .array(z.strictObject({ type: z.enum(FEEDBACK.imageTypes), data: z.base64().min(16).max(MAX_B64) }))
    .max(FEEDBACK.maxImages)
    .optional(),
  website: z.string().max(200).optional(),
});

// ---------------------------------------------------------------- photos

/** The file starts with the signature of the type it claims to be. */
function sniff(buf: Buffer, type: FeedbackImageType): boolean {
  switch (type) {
    case "image/jpeg":
      return buf.length > 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;
    case "image/png":
      return buf.length > 8 && buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
    case "image/webp":
      return buf.length > 12 && buf.toString("ascii", 0, 4) === "RIFF" && buf.toString("ascii", 8, 12) === "WEBP";
  }
}

const FORMAT: Record<FeedbackImageType, string> = { "image/jpeg": "jpeg", "image/png": "png", "image/webp": "webp" };

/** Decodes, checks and re-encodes one photo as WebP (no metadata kept). */
async function reencode(type: FeedbackImageType, base64: string): Promise<Buffer> {
  const bad = new HttpError(400, "One of the photos could not be read.", { images: "One of the photos could not be read. Try another one." });
  const input = Buffer.from(base64, "base64");
  if (input.length > FEEDBACK.uploadMaxBytes) {
    throw new HttpError(413, "A photo is too large.", { images: "A photo is too large. Try another one." });
  }
  if (!sniff(input, type)) throw bad;
  try {
    // Bounded decode: no decompression bombs, first frame only.
    const image = sharp(input, { limitInputPixels: 40_000_000, failOn: "error", animated: false });
    const meta = await image.metadata();
    if (meta.format !== FORMAT[type] || !meta.width || !meta.height) throw bad;
    return await image
      .rotate() // apply the camera orientation, then drop all metadata
      .resize({ width: FEEDBACK.imageMaxSide, height: FEEDBACK.imageMaxSide, fit: "inside", withoutEnlargement: true })
      .webp({ quality: 80 })
      .toBuffer();
  } catch (e) {
    if (e instanceof HttpError) throw e;
    throw bad;
  }
}

async function removePhotos(paths: string[]) {
  for (let i = 0; i < paths.length; i += 100) {
    const { error } = await db().storage.from(BUCKET).remove(paths.slice(i, i + 100));
    if (error) console.error("[feedback] remove photos:", error.message);
  }
}

// ---------------------------------------------------------------- public

/** POST /api/feedback: rating and comment required, name and photos optional. */
export async function submitFeedback(req: NextRequest, ip: string) {
  const tooMany = "Too much feedback from this network right now. Please try again in a few minutes.";
  await enforce(LIMITS.feedback, ip, ip, tooMany);
  // Global cap on *stored* feedback, so junk requests can't use it up.
  await assertUnder(LIMITS.feedbackGlobal, "all", ip, "Feedback is busy. Please try again in a few minutes.");
  const body = await readJson(req, feedbackSchema, 4_000_000);
  if (body.website) {
    await securityEvent(ip, "bot-honeypot", "feedback form");
    return { ok: true }; // looks like success to the bot; nothing is stored
  }
  const { value, errors } = parseFeedback(body);
  if (!value) throw new HttpError(400, "Some fields need attention.", errors);

  // Every photo is checked before anything is stored.
  const photos: Buffer[] = [];
  for (const img of body.images ?? []) photos.push(await reencode(img.type, img.data));

  const feedbackId = randomUUID();
  const paths = photos.map((_, i) => `${feedbackId}/${i + 1}.webp`);
  const uploads = await Promise.all(
    photos.map((buf, i) => db().storage.from(BUCKET).upload(paths[i], buf, { contentType: "image/webp", upsert: false })),
  );
  const failed = uploads.find((u) => u.error);
  if (failed) {
    console.error("[feedback] photo upload:", failed.error?.message);
    await removePhotos(paths);
    throw new HttpError(500, "Your photos could not be saved. Please try again, or send without photos.");
  }

  const eventId = await currentEventId().catch(() => null);
  const { error } = await db().from("feedback").insert({
    id: feedbackId,
    event_id: eventId,
    full_name: value.fullName,
    rating: value.rating,
    comment: value.comment,
    image_paths: paths,
  });
  if (error) await removePhotos(paths);
  check({ error }, "save feedback");
  await countHit(LIMITS.feedbackGlobal, "all");
  await activity("system", `New feedback: ${value.rating}/5${photos.length ? ` with ${photos.length} photo(s)` : ""}`);
  notifyDataChanged();
  return { ok: true };
}

// ---------------------------------------------------------------- administrator

type FeedbackRow = {
  id: string;
  full_name: string | null;
  rating: number;
  comment: string;
  image_paths: string[];
  created_at: string;
};

/** GET /api/admin/feedback: every entry, newest first. */
export async function listFeedback(req: NextRequest, ip: string): Promise<{ items: FeedbackItem[] }> {
  const team = await requireAdmin(req);
  await enforce(LIMITS.admin, team.id, ip);
  const rows = await fetchAll<FeedbackRow>(
    (from, to) =>
      db().from("feedback").select("id, full_name, rating, comment, image_paths, created_at").order("created_at", { ascending: false }).range(from, to),
    "feedback",
  );
  return {
    items: rows.map((r) => ({
      id: r.id,
      fullName: r.full_name,
      rating: r.rating,
      comment: r.comment,
      images: r.image_paths.length,
      createdAt: r.created_at,
    })),
  };
}

/** GET /api/admin/feedback/<id>/<n>: one photo (the bucket is private). */
export async function feedbackPhoto(req: NextRequest, ip: string, params: Record<string, string>) {
  const team = await requireAdmin(req);
  await enforce(LIMITS.admin, team.id, ip);
  const fid = id.safeParse(params.id);
  const n = Number(params.n);
  if (!fid.success || !Number.isInteger(n) || n < 1 || n > FEEDBACK.maxImages) throw new HttpError(404, "Not found.");
  const { data: row } = check(await db().from("feedback").select("image_paths").eq("id", fid.data).maybeSingle(), "feedback photo");
  const path = row?.image_paths?.[n - 1];
  if (!path) throw new HttpError(404, "Not found.");
  const { data, error } = await db().storage.from(BUCKET).download(path);
  if (error || !data) throw new HttpError(404, "Not found.");
  return new NextResponse(await data.arrayBuffer(), {
    headers: { "Content-Type": "image/webp", "Content-Disposition": `inline; filename="feedback-${n}.webp"` },
  });
}

export async function feedbackCount(): Promise<number> {
  const res = check(await db().from("feedback").select("id", { count: "exact", head: true }), "feedback count");
  return res.count ?? 0;
}

/** Deletes one entry and its photos. */
export async function deleteFeedback(feedbackId: string) {
  const { data: row } = check(await db().from("feedback").select("image_paths").eq("id", feedbackId).maybeSingle(), "find feedback");
  if (!row) throw new HttpError(404, "This feedback no longer exists.");
  check(await db().from("feedback").delete().eq("id", feedbackId), "delete feedback");
  await removePhotos(row.image_paths ?? []);
  notifyDataChanged();
}

/** Deletes every entry and every photo. Returns how many entries were removed. */
export async function clearFeedback(): Promise<number> {
  const rows = await fetchAll<{ id: string; image_paths: string[] }>(
    (from, to) => db().from("feedback").select("id, image_paths").order("created_at").range(from, to),
    "feedback",
  );
  if (!rows.length) return 0;
  check(await db().from("feedback").delete().not("id", "is", null), "clear feedback");
  await removePhotos(rows.flatMap((r) => r.image_paths ?? []));
  // Photos of entries that vanished half-way (e.g. a failed upload).
  const { data: folders } = await db().storage.from(BUCKET).list("", { limit: 1000 });
  for (const f of folders ?? []) {
    const { data: files } = await db().storage.from(BUCKET).list(f.name, { limit: 100 });
    await removePhotos((files ?? []).map((x) => `${f.name}/${x.name}`));
  }
  notifyDataChanged();
  return rows.length;
}
