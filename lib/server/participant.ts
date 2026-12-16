// Participant side of the API. Every rule the browser checks is checked
// again here with the same shared code (lib/validate.ts, lib/rules.ts), and
// the database enforces the critical ones a third time (constraints and
// triggers).
import "server-only";
import { randomInt } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import type { Me } from "@/lib/api-types";
import { normalizePhone, PHONE_ERROR } from "@/lib/phone";
import { docToGrid, dominantHue, usedColors } from "@/lib/pixels";
import { rulesFor } from "@/lib/rules";
import type { CategoryId, Draft, GalleryResponse, ParticipantView, PixelDoc, StoredLayer } from "@/lib/types";
import { cleanText, parsePixelDoc, parseRegistration } from "@/lib/validate";
import { check, db, fetchAll, HttpError, isUniqueViolation, readJson } from "./core";
import { activity, currentEventId, invalidateLive, liveState, notifyDataChanged, onLiveInvalidated, refs } from "./event";
import { storeSubmissionPng } from "./png";
import { assertUnder, countHit, enforce, LIMITS, recordFailure, securityEvent } from "./security";
import { invalidateParticipantSessions, openParticipantSession, readTeam, requireParticipant, type ParticipantRow } from "./sessions";

// ---------------------------------------------------------------- schemas

export const pixelDocSchema = z.unknown().transform((v, ctx) => {
  const doc = parsePixelDoc(v);
  if (!doc) {
    ctx.addIssue({ code: "custom", message: "Invalid drawing." });
    return z.NEVER;
  }
  return doc;
});

const layerSchema = z.strictObject({
  name: z.string().max(40).transform((s) => cleanText(s, 40)),
  visible: z.boolean(),
  locked: z.boolean(),
  doc: pixelDocSchema,
});

const uuid = z.string().uuid();

// ---------------------------------------------------------------- helpers

async function toView(u: ParticipantRow): Promise<ParticipantView> {
  const r = await refs();
  return {
    id: u.id,
    sessionCode: u.session_code,
    pseudonym: u.pseudonym,
    category: u.category_id ? (r.categorySlug.get(u.category_id) ?? null) : null,
  };
}

function assertNotPaused(state: { maintenance: { on: boolean; message: string } }) {
  if (state.maintenance.on) throw new HttpError(503, state.maintenance.message);
}

const SESSION_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const newSessionCode = () => "PL-" + Array.from({ length: 4 }, () => SESSION_ALPHABET[randomInt(SESSION_ALPHABET.length)]).join("");

const countColors = (doc: PixelDoc) => usedColors(docToGrid(doc)).size;

// ---------------------------------------------------------------- register

const registerSchema = z.strictObject({
  fullName: z.string().max(200),
  phone: z.string().max(40),
  field: z.string().max(200),
  academicYear: z.string().max(60),
  affiliation: z.string().max(20),
  school: z.string().max(200).optional().nullable(),
  // Honeypot: hidden from people, filled in by naive bots.
  website: z.string().max(200).optional(),
});

export async function register(req: NextRequest, ip: string) {
  await enforce(LIMITS.register, ip, ip, "Too many registrations from this network. Please wait a few minutes.");
  // Global cap on *stored* registrations: junk requests can't use it up.
  await assertUnder(LIMITS.registerGlobal, "all", ip, "Registration is busy. Please try again in a few minutes.");
  const body = await readJson(req, registerSchema);
  if (body.website) {
    await securityEvent(ip, "bot-honeypot", "registration form");
    // Looks like success to the bot; nothing is stored.
    return { firstName: cleanText(body.fullName, 80).split(" ")[0] || "Player" };
  }
  const { value, errors } = parseRegistration(body);
  if (!value) throw new HttpError(400, "Some fields need attention.", errors);
  const state = await liveState();
  if (!state.registrationOpen) throw new HttpError(403, "Registration is closed for now. Please see the team.");
  const eventId = await currentEventId();
  const { error } = await db().from("registrations").insert({
    event_id: eventId,
    full_name: value.fullName,
    phone: value.phone,
    field: value.field,
    academic_year: value.academicYear,
    affiliation: value.affiliation,
    school: value.school,
  });
  if (isUniqueViolation(error)) {
    throw new HttpError(409, "This phone number is already registered.", { phone: "This phone number is already registered." });
  }
  check({ error }, "register");
  await countHit(LIMITS.registerGlobal, "all");
  await activity("system", `New registration: ${value.fullName}`);
  notifyDataChanged();
  return { firstName: value.fullName.split(" ")[0] };
}

// ---------------------------------------------------------------- check-in

const accessSchema = z.strictObject({ phone: z.string().max(40) });

export async function access(req: NextRequest, ip: string) {
  // Unknown numbers count as failures: guessing registered numbers stops fast,
  // while a whole room checking in from the venue's Wi-Fi is not slowed down.
  const tooMany = "Too many attempts from this network. Please wait a few minutes or ask the welcome desk.";
  await assertUnder(LIMITS.checkInFailures, ip, ip, tooMany);
  await enforce(LIMITS.checkInIp, ip, ip, tooMany);
  const { phone } = await readJson(req, accessSchema);
  const normalized = normalizePhone(phone);
  if (!normalized) throw new HttpError(400, PHONE_ERROR);

  const state = await liveState();
  assertNotPaused(state);
  if (!state.checkInOpen) throw new HttpError(403, "Check-in is closed for now. Please wait for the team.");

  const eventId = await currentEventId();
  const { data: reg } = check(
    await db().from("registrations").select("id, full_name, blocked").eq("event_id", eventId).eq("phone", normalized).maybeSingle(),
    "find registration",
  );
  if (!reg) {
    await recordFailure(LIMITS.checkInFailures, ip, ip);
    throw new HttpError(404, "This number is not registered. Please see the welcome desk to register.");
  }
  if (reg.blocked) {
    await securityEvent(ip, "blocked-checkin", reg.full_name);
    throw new HttpError(403, "This number can't enter Pixel Lab. Please see the team.");
  }

  const fields = "id, session_code, pseudonym, category_id, draft_cleared_at, event_id, registration_id";
  let { data: user } = check(await db().from("users").select(fields).eq("registration_id", reg.id).maybeSingle(), "find participant");
  if (!user) {
    for (let attempt = 0; attempt < 5 && !user; attempt++) {
      const { data, error } = await db()
        .from("users")
        .insert({ registration_id: reg.id, event_id: eventId, session_code: newSessionCode(), role: "participant" })
        .select(fields)
        .single();
      if (isUniqueViolation(error)) {
        // Same person checking in twice at once, or a session-code collision.
        const again = await db().from("users").select(fields).eq("registration_id", reg.id).maybeSingle();
        user = again.data;
        continue;
      }
      check({ error }, "create participant");
      user = data;
      await activity("system", `Check-in: ${reg.full_name} (${data!.session_code})`);
    }
    if (!user) throw new HttpError(500, "Could not open your session. Please try again.");
  }

  const row = { ...user, draft_cleared_at: Number(user.draft_cleared_at) } as ParticipantRow;
  const res = NextResponse.json(await toView(row));
  await openParticipantSession(req, res, row, ip);
  notifyDataChanged();
  return res;
}

// ---------------------------------------------------------------- me

async function draftOf(userId: string, eventId: string): Promise<Draft | null> {
  const { data: art } = check(
    await db()
      .from("artworks")
      .select("id, pixel_data, layers, client_updated_at")
      .eq("user_id", userId)
      .eq("event_id", eventId)
      .maybeSingle(),
    "draft",
  );
  if (!art) return null;
  const doc = parsePixelDoc(art.pixel_data);
  if (!doc) return null;
  const { data: before } = check(
    await db()
      .from("artwork_versions")
      .select("pixel_data, event_constraint_id")
      .eq("artwork_id", art.id)
      .eq("version_type", "before_constraint")
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle(),
    "draft before snapshot",
  );
  const beforeDoc = before ? parsePixelDoc(before.pixel_data) : null;
  return {
    doc,
    updatedAt: Number(art.client_updated_at),
    before: beforeDoc && before?.event_constraint_id ? { doc: beforeDoc, announcementId: before.event_constraint_id } : null,
    layers: Array.isArray(art.layers) ? (art.layers as StoredLayer[]) : null,
  };
}

export async function me(req: NextRequest): Promise<Me> {
  const { user } = await requireParticipant(req);
  // `?lite=1` is used by the studio's background check to detect kicks,
  // pseudonym/category edits, and admin draft clears without re-reading
  // multi-megabyte artworks/layers JSON from Postgres disk.
  if (req.nextUrl.searchParams.get("lite") === "1") {
    return {
      participant: await toView(user),
      draft: null,
      draftClearedAt: user.draft_cleared_at,
      submission: null,
    };
  }
  const [participant, draft, sub] = await Promise.all([
    toView(user),
    draftOf(user.id, user.event_id),
    db().from("submissions").select("id, gallery_number, title, submitted_at").eq("user_id", user.id).eq("event_id", user.event_id).maybeSingle(),
  ]);
  check(sub, "my submission");
  return {
    participant,
    draft,
    draftClearedAt: user.draft_cleared_at,
    submission: sub.data
      ? { id: sub.data.id, number: sub.data.gallery_number, title: sub.data.title, submittedAt: sub.data.submitted_at }
      : null,
  };
}

// ---------------------------------------------------------------- profile

const profileSchema = z.strictObject({
  pseudonym: z.string().max(100).optional(),
  category: z.enum(["objects", "characters", "moroccan"]).optional(),
});

export async function updateProfile(req: NextRequest, ip: string) {
  const { user } = await requireParticipant(req);
  await enforce(LIMITS.profile, user.id, ip);
  const patch = await readJson(req, profileSchema);
  const state = await liveState();
  assertNotPaused(state);
  const update: { pseudonym?: string; category_id?: string } = {};
  if (patch.pseudonym !== undefined) {
    const pseudonym = cleanText(patch.pseudonym, 20);
    if (pseudonym.length < 2) throw new HttpError(400, "Your pseudonym needs at least 2 characters.");
    update.pseudonym = pseudonym;
  }
  if (patch.category !== undefined) {
    if (!state.categories.includes(patch.category)) throw new HttpError(403, "This category is not available.");
    const nextCategoryId = (await refs()).categoryId.get(patch.category);
    if (user.category_id && user.category_id !== nextCategoryId) {
      throw new HttpError(403, "Your category is locked for this challenge. Ask an administrator to change it.");
    }
    if (!user.category_id) {
      update.category_id = nextCategoryId;
    }
  }
  if (!Object.keys(update).length) return toView(user);
  const { data } = check(
    await db()
      .from("users")
      .update(update)
      .eq("id", user.id)
      .eq("event_id", user.event_id)
      .select("id, session_code, pseudonym, category_id, draft_cleared_at, event_id, registration_id")
      .single(),
    "update profile",
  );
  // A submitted artwork follows the participant's category.
  if (update.category_id) {
    check(
      await db().from("submissions").update({ category_id: update.category_id }).eq("user_id", user.id).eq("event_id", user.event_id),
      "update submission category",
    );
  }
  invalidateParticipantSessions(user.id);
  invalidateLive();
  return toView({ ...data, draft_cleared_at: Number(data.draft_cleared_at) } as ParticipantRow);
}

// ---------------------------------------------------------------- autosave

const draftSchema = z.strictObject({
  doc: pixelDocSchema,
  updatedAt: z.number().int().nonnegative(),
  before: z.strictObject({ doc: pixelDocSchema, announcementId: uuid }).nullable().optional(),
  layers: z.array(layerSchema).max(16).nullable().optional(),
});

const savedBeforeKeys = new Set<string>();
const MAX_SAVED_BEFORE_KEYS = 10_000;

export async function saveDraft(req: NextRequest, ip: string) {
  const { user, sessionId } = await requireParticipant(req);
  await enforce(LIMITS.draft, user.id, ip, "Saving too often. Your work is kept on this device.");
  const input = await readJson(req, draftSchema, 1_500_000);
  // A clock far in the future would make this copy win forever.
  const updatedAt = Math.min(input.updatedAt, Date.now() + 5 * 60_000);
  if (input.layers?.some((l) => l.doc.size !== input.doc.size)) throw new HttpError(400, "Invalid layers.");

  // The administrator cleared this drawing after this copy was made.
  if (updatedAt < user.draft_cleared_at) return { updatedAt: user.draft_cleared_at };

  const fields = {
    pixel_data: input.doc,
    layers: input.layers ?? null,
    canvas_size: input.doc.size,
    colors_count: countColors(input.doc),
    client_updated_at: updatedAt,
    category_id: user.category_id,
  };

  // Newest copy wins: only overwrite an older one.
  const { data: updated } = check(
    await db()
      .from("artworks")
      .update(fields)
      .eq("user_id", user.id)
      .eq("event_id", user.event_id)
      .lte("client_updated_at", updatedAt)
      .select("id, client_updated_at"),
    "save draft",
  );
  let artwork: { id: string; client_updated_at: number | string } | null = updated?.[0] ?? null;
  if (!artwork) {
    const { data: existing } = check(
      await db().from("artworks").select("id, client_updated_at").eq("user_id", user.id).eq("event_id", user.event_id).maybeSingle(),
      "find draft",
    );
    if (existing) {
      artwork = existing;
    } else {
      const { data, error } = await db()
        .from("artworks")
        .insert({ ...fields, user_id: user.id, event_id: user.event_id, session_id: sessionId })
        .select("id, client_updated_at")
        .single();
      // Another device created the draft at the same moment: the client retries.
      if (isUniqueViolation(error)) throw new HttpError(409, "Saving collided with another device. Retrying.");
      check({ error }, "create draft");
      artwork = data;
    }
  }

  // "Before constraint" snapshot: kept once per announcement of this event.
  // Skip repeated lookups/unique-conflict inserts once stored for this artwork+announcement.
  if (input.before && artwork) {
    const beforeKey = `${artwork.id}:${input.before.announcementId}`;
    if (!savedBeforeKeys.has(beforeKey)) {
      const { data: ec } = check(
        await db()
          .from("event_constraints")
          .select("id")
          .eq("id", input.before.announcementId)
          .eq("event_id", user.event_id)
          .maybeSingle(),
        "find constraint announcement",
      );
      if (ec) {
        const { error } = await db().from("artwork_versions").insert({
          artwork_id: artwork.id,
          version_type: "before_constraint",
          event_constraint_id: ec.id,
          pixel_data: input.before.doc,
        });
        if (error && !isUniqueViolation(error)) check({ error }, "before snapshot");
        if (savedBeforeKeys.size >= MAX_SAVED_BEFORE_KEYS) savedBeforeKeys.clear();
        savedBeforeKeys.add(beforeKey);
      }
    }
  }
  notifyDataChanged();
  return { updatedAt: Number(artwork!.client_updated_at) };
}

// ---------------------------------------------------------------- submit

const submitSchema = z.strictObject({ title: z.string().max(200), doc: pixelDocSchema });

export async function submit(req: NextRequest, ip: string) {
  const { user, sessionId } = await requireParticipant(req);
  await enforce(LIMITS.submit, user.id, ip);
  const { title, doc } = await readJson(req, submitSchema, 500_000);
  const state = await liveState(true);
  assertNotPaused(state);
  if (!state.submissionsOpen) throw new HttpError(409, "Submissions are closed for now.");
  if (!user.pseudonym || !user.category_id) throw new HttpError(400, "Choose a pseudonym and a category first.");
  const clean = cleanText(title, 40);
  if (clean.length < 2) throw new HttpError(400, "Give your artwork a title (2 characters or more).");
  if (doc.data.every((k) => k === 0)) throw new HttpError(400, "Your canvas is empty.");

  // Prevent vote bait-and-switch: do not allow replacing an existing submission while voting is open.
  if (state.votingOpen) {
    const { count } = check(
      await db()
        .from("submissions")
        .select("id", { count: "exact", head: true })
        .eq("user_id", user.id)
        .eq("event_id", user.event_id),
      "check existing submission",
    );
    if (count) throw new HttpError(409, "You cannot replace your submission while voting is open.");
  }

  const r = await refs();
  // The draft row the submission belongs to (created if never autosaved).
  let { data: art } = check(
    await db().from("artworks").select("id").eq("user_id", user.id).eq("event_id", user.event_id).maybeSingle(),
    "find draft",
  );
  if (!art) {
    const { data, error } = await db()
      .from("artworks")
      .insert({
        user_id: user.id,
        event_id: user.event_id,
        session_id: sessionId,
        category_id: user.category_id,
        pixel_data: doc,
        canvas_size: doc.size,
        colors_count: countColors(doc),
        client_updated_at: Date.now(),
      })
      .select("id")
      .single();
    if (isUniqueViolation(error)) {
      // Concurrent autosave created the artwork row at the same instant.
      const again = check(
        await db().from("artworks").select("id").eq("user_id", user.id).eq("event_id", user.event_id).single(),
        "find concurrent draft",
      );
      art = again.data;
    } else {
      check({ error }, "create draft for submission");
      art = data;
    }
  }

  // Version before the constraint announced now (if any and not empty).
  const constraint = state.constraint;
  let before: PixelDoc | null = null;
  if (constraint) {
    const { data: v } = check(
      await db()
        .from("artwork_versions")
        .select("pixel_data")
        .eq("artwork_id", art!.id)
        .eq("version_type", "before_constraint")
        .eq("event_constraint_id", constraint.announcementId)
        .maybeSingle(),
      "find before snapshot",
    );
    const snapshot = v ? parsePixelDoc(v.pixel_data) : null;
    before = snapshot && snapshot.data.some((k) => k > 0) ? snapshot : null;
  }

  // Second verification of the constraint, with the editor's own rules.
  const grid = docToGrid(doc);
  const compliance = constraint ? rulesFor(constraint.id, { hue: dominantHue(grid), customColors: [] }).compliance(grid) : null;

  const { data: sub } = check(
    await db().rpc("submit_artwork", {
      p_user_id: user.id,
      p_event_id: user.event_id,
      p_artwork_id: art!.id,
      p_category_id: user.category_id,
      p_title: clean,
      p_pixel_data: doc,
      p_before: before,
      p_constraint_id: constraint ? (r.constraintId.get(constraint.id) ?? null) : null,
      p_compliance: compliance,
    }),
    "submit",
  );
  const s = sub as { id: string; gallery_number: number; title: string; submitted_at: string };
  const path = await storeSubmissionPng(doc, s.gallery_number, s.id);
  if (path) check(await db().from("submissions").update({ png_url: path }).eq("id", s.id), "save png url");
  invalidateLive();
  await activity("system", `Submission #${s.gallery_number} “${s.title}” by ${user.pseudonym}`);
  return { id: s.id, number: s.gallery_number, title: s.title, submittedAt: s.submitted_at };
}

// ---------------------------------------------------------------- gallery

type RawGallerySub = {
  id: string;
  user_id: string;
  gallery_number: number;
  title: string;
  category_id: string | null;
  pixel_data: unknown;
  before_pixel_data: unknown;
  constraint_id: string | null;
  hidden: boolean;
  user: { pseudonym: string | null };
};
type RawGalleryVote = { voter_id: string; submission_id: string };
type GalleryCacheEntry = { eventId: string; subs: RawGallerySub[]; votes: RawGalleryVote[]; at: number };

// Shared 5 s gallery cache + single-flight dedup: prevents a room of voters
// from triggering 100 simultaneous full-table scans of submissions pixel_data.
const GALLERY_CACHE_TTL_MS = 5_000;
let galleryCache: GalleryCacheEntry | null = null;
let galleryLoading: { promise: Promise<GalleryCacheEntry>; gen: number } | null = null;
let galleryGen = 0;

onLiveInvalidated(() => {
  galleryCache = null;
  galleryGen++;
  savedBeforeKeys.clear();
});

async function loadGalleryData(eventId: string): Promise<GalleryCacheEntry> {
  if (galleryCache && galleryCache.eventId === eventId && Date.now() - galleryCache.at < GALLERY_CACHE_TTL_MS) {
    return galleryCache;
  }
  if (galleryLoading && galleryLoading.gen === galleryGen) return galleryLoading.promise;
  const gen = galleryGen;
  const promise = Promise.all([
    fetchAll<RawGallerySub>(
      (from, to) =>
        db()
          .from("submissions")
          .select("id, user_id, gallery_number, title, category_id, pixel_data, before_pixel_data, constraint_id, hidden, user:users!inner(pseudonym)")
          .eq("event_id", eventId)
          .order("gallery_number")
          .range(from, to) as PromiseLike<{ data: never[] | null; error: { message: string; code?: string } | null }>,
      "gallery",
    ),
    fetchAll<RawGalleryVote>(
      (from, to) => db().from("votes").select("voter_id, submission_id").eq("event_id", eventId).range(from, to),
      "votes",
    ),
  ]).then(([subs, votes]) => {
    const entry: GalleryCacheEntry = { eventId, subs, votes, at: Date.now() };
    if (gen === galleryGen) galleryCache = entry;
    return entry;
  });
  const loading = { promise, gen };
  galleryLoading = loading;
  promise.then(
    () => { if (galleryLoading === loading) galleryLoading = null; },
    () => { if (galleryLoading === loading) galleryLoading = null; },
  );
  return promise;
}

export async function gallery(req: NextRequest, ip: string): Promise<GalleryResponse> {
  // The team view (hidden artworks, unrevealed awards) only when asked for.
  const asTeam = req.nextUrl.searchParams.get("as") === "team";
  const [team, viewer] = await Promise.all([asTeam ? readTeam(req) : null, requireParticipantOrNull(req)]);
  if (!team && !viewer) throw new HttpError(401, "Not signed in.");
  if (team) await enforce(LIMITS.host, team.id, ip);
  else if (viewer) await enforce(LIMITS.gallery, viewer.user.id, ip);
  const state = await liveState();
  if (!team) assertNotPaused(state);
  if (!state.galleryOpen && !team) throw new HttpError(409, "The gallery is not open yet.");

  const eventId = await currentEventId();
  const [r, { subs, votes }] = await Promise.all([refs(), loadGalleryData(eventId)]);

  const entries = subs
    .filter((s) => team || !s.hidden)
    .flatMap((s) => {
      const doc = parsePixelDoc(s.pixel_data);
      if (!doc) return [];
      return [
        {
          id: s.id,
          number: s.gallery_number as number,
          title: s.title,
          // Pseudonyms only: full names never leave the server here.
          pseudonym: (s.user as unknown as { pseudonym: string | null }).pseudonym ?? "—",
          category: (s.category_id ? r.categorySlug.get(s.category_id) : null) ?? ("objects" as CategoryId),
          doc,
          before: s.before_pixel_data ? parsePixelDoc(s.before_pixel_data) : null,
          constraintId: s.constraint_id ? (r.constraintSlug.get(s.constraint_id) ?? null) : null,
          mine: !!viewer && s.user_id === viewer.user.id,
        },
      ];
    });
  const visibleIds = new Set(entries.map((e) => e.id));
  const counts = new Map<string, number>();
  for (const v of votes) {
    if (visibleIds.has(v.submission_id)) counts.set(v.submission_id, (counts.get(v.submission_id) ?? 0) + 1);
  }
  const max = Math.max(0, ...counts.values());
  const publicPrize = max > 0 ? [...counts.entries()].filter(([, n]) => n === max).map(([id]) => id) : [];

  // Build top-3 podium ranking (only exposed when awards are revealed or for organizers/admins).
  const ranked = [...counts.entries()]
    .filter(([, n]) => n > 0)
    .sort((a, b) => {
      if (b[1] !== a[1]) return b[1] - a[1];
      const ea = entries.find((e) => e.id === a[0])?.number ?? 0;
      const eb = entries.find((e) => e.id === b[0])?.number ?? 0;
      return ea - eb;
    })
    .slice(0, 3)
    .map(([submissionId, voteCount], idx) => ({
      place: (idx + 1) as 1 | 2 | 3,
      submissionId,
      votes: voteCount,
    }));

  const show = state.awards.revealed || !!team;
  return {
    entries,
    myVote: viewer ? (votes.find((v) => v.voter_id === viewer.user.id)?.submission_id ?? null) : null,
    votingOpen: state.votingOpen,
    awards: show
      ? { ...state.awards, publicPrize, podium: ranked }
      : { bestPixelArt: null, mostCreative: null, revealed: false, publicPrize: [], podium: [] },
  };
}

async function requireParticipantOrNull(req: NextRequest) {
  try {
    return await requireParticipant(req);
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------- vote

const voteSchema = z.strictObject({ submissionId: uuid });

export async function vote(req: NextRequest, ip: string) {
  const { user } = await requireParticipant(req);
  await enforce(LIMITS.vote, user.id, ip);
  const { submissionId } = await readJson(req, voteSchema);
  const state = await liveState(true);
  assertNotPaused(state);
  if (!state.votingOpen) throw new HttpError(409, "Voting is closed.");
  const { data: s } = check(
    await db().from("submissions").select("id, user_id, hidden").eq("id", submissionId).eq("event_id", user.event_id).maybeSingle(),
    "vote target",
  );
  if (!s || s.hidden) throw new HttpError(404, "This artwork can't receive votes.");
  if (s.user_id === user.id) throw new HttpError(403, "You can't vote for your own artwork.");
  // One vote per participant and event (unique index); voting again moves it.
  const { error } = await db()
    .from("votes")
    .upsert({ voter_id: user.id, submission_id: submissionId, event_id: user.event_id }, { onConflict: "voter_id,event_id" });
  if (error?.code === "P0001") throw new HttpError(403, "This vote is not allowed.");
  check({ error }, "vote");
  invalidateLive();
  return { ok: true };
}
