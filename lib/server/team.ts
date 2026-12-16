// Team side: PIN sign-in, host (organizer / speaker) controls, overview.
import "server-only";
import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import type { Overview, StatePatch, TeamRole } from "@/lib/api-types";
import { CONSTRAINTS } from "@/lib/catalog";
import { parseDemoTelemetry } from "@/lib/demo-telemetry";
import type { CategoryId, ConstraintId, EventState } from "@/lib/types";
import { parsePixelDoc } from "@/lib/validate";
import { check, db, fetchAll, HttpError, readJson } from "./core";
import { activity, currentEventId, invalidateLive, liveState, onDataChanged, onLiveInvalidated, refs } from "./event";
import { pixelDocSchema } from "./participant";
import { assertUnder, enforce, LIMITS, recordFailure, recordGlobalAlert, securityEvent } from "./security";
import { closeTeamSession, invalidateParticipantSessions, openTeamSession, readTeam, requireHost, type TeamSession } from "./sessions";

// ---------------------------------------------------------------- sign-in

/** PINs shipped in the migrations (public in the repository). */
export const FACTORY_PINS = new Set(["945610", "561789"]);

/** Online (Vercel), or when asked, the factory PINs are refused. Local servers keep them for tests. */
export const refuseFactoryPins = () =>
  (process.env.VERCEL === "1" || process.env.REFUSE_FACTORY_PINS === "1") && process.env.ALLOW_FACTORY_PINS !== "1";

const signInSchema = z.strictObject({ role: z.enum(["host", "admin"]), pin: z.string().max(20) });

export async function teamSignIn(req: NextRequest, ip: string) {
  const { role, pin } = await readJson(req, signInSchema);
  const locked = "Too many wrong PINs. Sign-in is locked for a while.";
  // Lock out per IP only — never globally across all IPs (prevents lockout DoS).
  await assertUnder(LIMITS.pinFailuresIp, ip, ip, locked);
  const { data: ok } = check(await db().rpc("verify_team_pin", { p_role: role, p_pin: pin.trim() }), "verify pin");
  if (ok === true && refuseFactoryPins() && FACTORY_PINS.has(pin.trim())) {
    // The factory PINs are written in the source code and the migrations:
    // anyone could read them. Online, they never open a session.
    await securityEvent(ip, "factory-pin", role);
    throw new HttpError(
      403,
      "This is the factory PIN, which is public. Set a new PIN in the database first (see README › Security).",
    );
  }
  if (ok !== true) {
    await recordFailure(LIMITS.pinFailuresIp, ip, ip);
    await recordGlobalAlert(LIMITS.pinFailuresRoleAlert, role, ip, "pin-flood");
    await securityEvent(ip, "pin-failed", role);
    // Same answer time whether close or not.
    await new Promise((r) => setTimeout(r, 400));
    throw new HttpError(401, "Wrong PIN.");
  }
  const res = NextResponse.json({ role });
  await openTeamSession(req, res, role, ip);
  await activity(role === "admin" ? "admin" : "host", role === "admin" ? "Administrator signed in" : "Host signed in");
  return res;
}

export async function teamSignOut(req: NextRequest) {
  const res = NextResponse.json({ ok: true });
  await closeTeamSession(req, res);
  return res;
}

export async function teamRole(req: NextRequest): Promise<{ role: TeamRole | null }> {
  return { role: (await readTeam(req))?.role ?? null };
}

const actorOf = (s: TeamSession) => (s.role === "admin" ? "admin" : "host") as "admin" | "host";

// ---------------------------------------------------------------- live controls

const constraintIds = CONSTRAINTS.map((c) => c.id) as [ConstraintId, ...ConstraintId[]];

const demoTelemetrySchema = z.unknown().transform((v, ctx) => {
  const parsed = parseDemoTelemetry(v);
  if (!parsed) {
    ctx.addIssue({ code: "custom", message: "Invalid demo telemetry." });
    return z.NEVER;
  }
  return parsed;
});

const patchSchema = z
  .object({
    challenge: z
      .object({ action: z.enum(["start", "end", "reset"]).optional(), durationMin: z.number().int().min(1).max(600).optional() })
      .strict()
      .optional(),
    constraint: z.enum(constraintIds).nullable().optional(),
    submissionsOpen: z.boolean().optional(),
    galleryOpen: z.boolean().optional(),
    votingOpen: z.boolean().optional(),
    guide: z
      .object({
        active: z.boolean().optional(),
        color: z.enum(["cyan", "magenta"]).optional(),
        opacity: z.number().min(0.05).max(0.9).optional(),
        doc: pixelDocSchema.nullable().optional(),
        telemetry: demoTelemetrySchema.nullable().optional(),
      })
      .strict()
      .optional(),
    awards: z
      .object({
        bestPixelArt: z.string().uuid().nullable().optional(),
        mostCreative: z.string().uuid().nullable().optional(),
        revealed: z.boolean().optional(),
      })
      .strict()
      .optional(),
  })
  .strict();

const onOff = (v: boolean) => (v ? "opened" : "closed");

export async function patchState(req: NextRequest, ip: string): Promise<EventState> {
  const team = await requireHost(req);
  await enforce(LIMITS.host, team.id, ip);
  const patch: StatePatch = await readJson(req, patchSchema, 300_000);
  // Speakers (host role) run the speaker guide and the jury awards; the live
  // event controls (timer, surprise constraint, opening/closing) are the
  // administrator's, from /admin → Event control.
  if (
    team.role === "host" &&
    (patch.challenge !== undefined ||
      patch.constraint !== undefined ||
      patch.submissionsOpen !== undefined ||
      patch.galleryOpen !== undefined ||
      patch.votingOpen !== undefined)
  ) {
    throw new HttpError(403, "Live controls are run by the administrator.");
  }
  const who = actorOf(team);
  const [eventId, r] = await Promise.all([currentEventId(), refs()]);
  const ev: Record<string, unknown> = {};
  const logs: string[] = [];

  // Validate award targets before writing anything.
  const awardTargets = [patch.awards?.bestPixelArt, patch.awards?.mostCreative].filter((x): x is string => !!x);
  if (awardTargets.length) {
    const { data: found } = check(
      await db().from("submissions").select("id, hidden").in("id", awardTargets).eq("event_id", eventId),
      "award targets",
    );
    for (const id of awardTargets) {
      const s = found.find((x) => x.id === id);
      if (!s) throw new HttpError(404, "Artwork not found.");
      if (s.hidden) throw new HttpError(400, "Hidden artworks cannot receive awards.");
    }
  }

  if (patch.challenge) {
    const { action, durationMin } = patch.challenge;
    if (durationMin) ev.challenge_duration_min = Math.min(120, Math.max(5, durationMin));
    if (action === "start") Object.assign(ev, { challenge_status: "running", challenge_started_at: new Date().toISOString() });
    if (action === "end") ev.challenge_status = "ended";
    if (action === "reset") Object.assign(ev, { challenge_status: "not-started", challenge_started_at: null });
    if (action) logs.push(`Challenge ${action === "start" ? "started" : action === "end" ? "ended" : "reset"}`);
    else if (durationMin) logs.push(`Challenge duration set to ${ev.challenge_duration_min} min`);
  }
  if (patch.constraint !== undefined) {
    if (patch.constraint) {
      const { data } = check(
        await db()
          .from("event_constraints")
          .insert({ event_id: eventId, constraint_id: r.constraintId.get(patch.constraint) })
          .select("id")
          .single(),
        "announce constraint",
      );
      ev.current_constraint_id = data.id;
      logs.push(`Constraint announced: ${patch.constraint}`);
    } else {
      ev.current_constraint_id = null;
      logs.push("Constraint cleared");
    }
  }
  for (const [key, col, label] of [
    ["submissionsOpen", "submissions_open", "Submissions"],
    ["galleryOpen", "gallery_open", "Gallery"],
    ["votingOpen", "voting_open", "Public vote"],
  ] as const) {
    const v = patch[key];
    if (v !== undefined) {
      ev[col] = v;
      logs.push(`${label} ${onOff(v)}`);
    }
  }
  if (patch.awards?.revealed !== undefined) {
    ev.results_revealed = patch.awards.revealed;
    logs.push(`Results ${patch.awards.revealed ? "revealed" : "hidden"}`);
  }
  if (Object.keys(ev).length) check(await db().from("events").update(ev).eq("id", eventId), "update event");

  // When resetting back to warm-up, clear categories for participants who haven't submitted yet
  // so everyone gets a fresh category selection pop-up when the challenge starts.
  if (patch.challenge?.action === "reset") {
    const { data: submitted } = check(
      await db().from("submissions").select("user_id").eq("event_id", eventId),
      "submitted users for reset",
    );
    const keepIds = [...new Set((submitted ?? []).map((s) => s.user_id).filter(Boolean))];
    const q = db().from("users").update({ category_id: null }).eq("event_id", eventId);
    check(await (keepIds.length ? q.not("id", "in", `(${keepIds.join(",")})`) : q), "reset participant categories");
    invalidateParticipantSessions();
  }

  if (patch.guide) {
    const g = patch.guide;
    const row: Record<string, unknown> = { event_id: eventId };
    if (g.active !== undefined) row.is_active = g.active;
    if (g.color) row.color = g.color;
    if (g.opacity !== undefined) row.opacity = Math.round(g.opacity * 100) / 100;
    if (g.doc !== undefined || g.telemetry !== undefined) {
      let existingObj: Record<string, unknown> | null = null;
      if (g.doc === undefined || g.telemetry === undefined) {
        const { data: existing } = check(
          await db().from("demo_guides").select("guide_data").eq("event_id", eventId).maybeSingle(),
          "read existing guide",
        );
        if (existing?.guide_data && typeof existing.guide_data === "object" && !Array.isArray(existing.guide_data)) {
          existingObj = existing.guide_data as Record<string, unknown>;
        }
      }
      const nextDoc = g.doc !== undefined ? g.doc : existingObj ? parsePixelDoc(existingObj) : null;
      const nextTelemetry =
        g.telemetry !== undefined ? g.telemetry : existingObj ? parseDemoTelemetry(existingObj._telemetry) : null;

      if (nextDoc && nextTelemetry) {
        row.guide_data = { ...nextDoc, _telemetry: nextTelemetry };
      } else if (nextDoc) {
        row.guide_data = nextDoc;
      } else if (nextTelemetry) {
        row.guide_data = { _telemetry: nextTelemetry };
      } else {
        // A cleared guide is stored as an empty array (the column is NOT NULL).
        row.guide_data = [];
      }
    }
    check(await db().from("demo_guides").upsert(row, { onConflict: "event_id" }), "guide");
    // Drawing updates stream continuously: only the settings are logged.
    if (g.active !== undefined) logs.push(`Speaker guide ${g.active ? "shown" : "hidden"}`);
    if (g.color) logs.push(`Speaker guide colour: ${g.color}`);
    if (g.doc === null) logs.push("Speaker guide cleared");
  }

  for (const [key, slug, label] of [
    ["bestPixelArt", "best-pixel-art", "Best pixel art"],
    ["mostCreative", "most-creative", "Most creative"],
  ] as const) {
    const id = patch.awards?.[key];
    if (id === undefined) continue;
    const awardId = r.awardId.get(slug);
    if (!awardId) continue;
    if (id === null) {
      check(await db().from("award_results").delete().eq("award_id", awardId).eq("event_id", eventId), "award");
    } else {
      check(
        await db().from("award_results").upsert({ award_id: awardId, event_id: eventId, submission_id: id }, { onConflict: "award_id,event_id" }),
        "award",
      );
    }
    logs.push(`${label} award updated`);
  }

  invalidateLive();
  const [nextState] = await Promise.all([liveState(true), ...logs.map((l) => activity(who, l))]);
  return nextState;
}

// ---------------------------------------------------------------- overview

/** Seconds since the last presence ping for a participant to count as online (matches 90 s TOUCH_EVERY_MS). */
export const ONLINE_WINDOW_S = 180;

const OVERVIEW_CACHE_TTL_MS = 5_000;
let overviewCache: { data: Overview; at: number } | null = null;
let overviewLoading: { promise: Promise<Overview>; gen: number } | null = null;
let overviewGen = 0;

function invalidateOverview() {
  overviewCache = null;
  overviewGen++;
}
onLiveInvalidated(invalidateOverview);
onDataChanged(invalidateOverview);

async function loadOverview(): Promise<Overview> {
  if (overviewCache && Date.now() - overviewCache.at < OVERVIEW_CACHE_TTL_MS) return overviewCache.data;
  if (overviewLoading && overviewLoading.gen === overviewGen) return overviewLoading.promise;
  const gen = overviewGen;
  const promise = (async (): Promise<Overview> => {
    const eventId = await currentEventId();
    const r = await refs();
    const since = new Date(Date.now() - ONLINE_WINDOW_S * 1000).toISOString();
    const [regs, users, online, votes, subs] = await Promise.all([
      db().from("registrations").select("id", { count: "exact", head: true }).eq("event_id", eventId),
      fetchAll<{ category_id: string | null }>(
        (from, to) => db().from("users").select("category_id").eq("event_id", eventId).range(from, to),
        "users",
      ),
      db().from("users").select("id", { count: "exact", head: true }).eq("event_id", eventId).gte("last_seen_at", since),
      fetchAll<{ submission_id: string }>(
        (from, to) => db().from("votes").select("submission_id").eq("event_id", eventId).range(from, to),
        "votes",
      ),
      fetchAll<{
        id: string;
        gallery_number: number;
        title: string;
        category_id: string | null;
        pixel_data: unknown;
        before_pixel_data: unknown;
        constraint_id: string | null;
        submitted_at: string;
        hidden: boolean;
        compliance: string | null;
        user: { pseudonym: string | null };
      }>(
        (from, to) =>
          db()
            .from("submissions")
            .select("id, gallery_number, title, category_id, pixel_data, before_pixel_data, constraint_id, submitted_at, hidden, compliance, user:users!inner(pseudonym)")
            .eq("event_id", eventId)
            .order("gallery_number")
            .range(from, to) as PromiseLike<{ data: never[] | null; error: { message: string; code?: string } | null }>,
        "submissions",
      ),
    ]);
    check(regs, "registrations");
    check(online, "online");
    const byCategory: Overview["byCategory"] = {};
    for (const u of users) {
      const slug = u.category_id ? r.categorySlug.get(u.category_id) : null;
      if (slug) byCategory[slug] = (byCategory[slug] ?? 0) + 1;
    }
    const counts = new Map<string, number>();
    for (const v of votes) counts.set(v.submission_id, (counts.get(v.submission_id) ?? 0) + 1);
    const data: Overview = {
      registrations: regs.count ?? 0,
      participants: users.length,
      online: online.count ?? 0,
      byCategory,
      votesCast: votes.length,
      submissions: subs.flatMap((s) => {
        const doc = parsePixelDoc(s.pixel_data);
        if (!doc) return [];
        return [
          {
            id: s.id,
            number: s.gallery_number,
            title: s.title,
            pseudonym: (s.user as unknown as { pseudonym: string | null }).pseudonym ?? "—",
            category: ((s.category_id && r.categorySlug.get(s.category_id)) || "objects") as CategoryId,
            doc,
            before: s.before_pixel_data ? parsePixelDoc(s.before_pixel_data) : null,
            constraintId: s.constraint_id ? (r.constraintSlug.get(s.constraint_id) ?? null) : null,
            submittedAt: s.submitted_at,
            votes: counts.get(s.id) ?? 0,
            hidden: !!s.hidden,
            compliance: s.compliance,
          },
        ];
      }),
    };
    if (gen === overviewGen) overviewCache = { data, at: Date.now() };
    return data;
  })();
  const loading = { promise, gen };
  overviewLoading = loading;
  promise.then(
    () => { if (overviewLoading === loading) overviewLoading = null; },
    () => { if (overviewLoading === loading) overviewLoading = null; },
  );
  return promise;
}

export async function overview(req: NextRequest, ip: string): Promise<Overview> {
  const team = await requireHost(req);
  await enforce(LIMITS.host, team.id, ip);
  return loadOverview();
}
