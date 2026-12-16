// Administrator side: one snapshot for the dashboard, every admin action,
// backup export / restore, security (bans, events).
import "server-only";
import type { NextRequest } from "next/server";
import { z } from "zod";
import type { AdminAction, AdminSnapshot, AuditEntry, BanUserResult } from "@/lib/api-types";
import { CATEGORIES } from "@/lib/catalog";
import type { CategoryId } from "@/lib/types";
import { cleanText, parsePixelDoc, parseRegistration } from "@/lib/validate";
import { check, db, fetchAll, HttpError, ipIsTrusted, isUniqueViolation, normalizeIp, readJson } from "./core";
import { activity, currentEventId, invalidateLive, liveState, onDataChanged, onLiveInvalidated, refs } from "./event";
import { clearFeedback, deleteFeedback, feedbackCount } from "./feedback";
import { storeSubmissionPng, sweepOrphanPngs } from "./png";
import { banIp, clearMemoryRateLimits, enforce, isExempt, LIMITS, onSecurityChanged, unbanIp, unbanUser } from "./security";
import { invalidateParticipantSessions, invalidateTeamSessions, requireAdmin } from "./sessions";
import { FACTORY_PINS, ONLINE_WINDOW_S } from "./team";

const ms = (t: string | null) => (t ? new Date(t).getTime() : 0);

// ---------------------------------------------------------------- snapshot

type RegRow = {
  id: string;
  full_name: string;
  phone: string;
  field: string;
  academic_year: string;
  affiliation: "intern" | "extern";
  school: string | null;
  created_at: string;
  blocked: boolean;
};

type UserRow = {
  id: string;
  session_code: string;
  pseudonym: string | null;
  category_id: string | null;
  registration_id: string;
  created_at: string;
  last_seen_at: string;
};

type SubRow = {
  id: string;
  user_id: string;
  gallery_number: number;
  title: string;
  category_id: string | null;
  pixel_data: unknown;
  before_pixel_data: unknown;
  constraint_id: string | null;
  submitted_at: string;
  hidden: boolean;
  compliance: string | null;
};

const SNAPSHOT_CACHE_TTL_MS = 3_000;
let snapshotCache: { data: AdminSnapshot; at: number } | null = null;
let snapshotLoading: { promise: Promise<AdminSnapshot>; gen: number } | null = null;
let snapshotGen = 0;

function invalidateSnapshot() {
  snapshotCache = null;
  snapshotGen++;
}
onLiveInvalidated(invalidateSnapshot);
onDataChanged(invalidateSnapshot);
onSecurityChanged(invalidateSnapshot);

async function loadSnapshot(): Promise<AdminSnapshot> {
  if (snapshotCache && Date.now() - snapshotCache.at < SNAPSHOT_CACHE_TTL_MS) return snapshotCache.data;
  if (snapshotLoading && snapshotLoading.gen === snapshotGen) return snapshotLoading.promise;
  const gen = snapshotGen;
  const promise = (async (): Promise<AdminSnapshot> => {
    const [eventId, r] = await Promise.all([currentEventId(), refs()]);
    const [state, regs, users, drafts, subs, votes, audit, bans, events, hosts, feedbackTotal, addresses] = await Promise.all([
      liveState(true),
      fetchAll<RegRow>(
        (from, to) => db().from("registrations").select("*").eq("event_id", eventId).order("created_at", { ascending: false }).range(from, to),
        "registrations",
      ),
      fetchAll<UserRow>(
        (from, to) =>
          db().from("users").select("id, session_code, pseudonym, category_id, registration_id, created_at, last_seen_at").eq("event_id", eventId).range(from, to),
        "users",
      ),
      db().rpc("admin_draft_summaries", { p_event_id: eventId }),
      fetchAll<SubRow>(
        (from, to) => db().from("submissions").select("*").eq("event_id", eventId).order("gallery_number").range(from, to),
        "submissions",
      ),
      fetchAll<{ voter_id: string; submission_id: string }>(
        (from, to) => db().from("votes").select("voter_id, submission_id").eq("event_id", eventId).range(from, to),
        "votes",
      ),
      db().from("activity_log").select("created_at, actor, action").eq("event_id", eventId).order("created_at", { ascending: false }).limit(400),
      db().from("ip_bans").select("*").gt("banned_until", new Date().toISOString()).order("created_at", { ascending: false }),
      db().from("security_events").select("*").order("created_at", { ascending: false }).limit(200),
      db().from("team_sessions").select("id", { count: "exact", head: true }).eq("role", "host").is("revoked_at", null).gt("expires_at", new Date().toISOString()),
      feedbackCount(),
      // Who checked in from which address: the dashboard shows names, not IPs.
      fetchAll<{ user_id: string; ip: string }>(
        (from, to) => db().from("sessions").select("user_id, ip").eq("event_id", eventId).not("ip", "is", null).range(from, to),
        "session addresses",
      ),
    ]);
    for (const [res, what] of [
      [drafts, "drafts"],
      [audit, "audit"],
      [bans, "bans"],
      [events, "security events"],
      [hosts, "host sessions"],
    ] as const) check(res, what);

    const regById = new Map(regs.map((x) => [x.id, x]));
    const namesByIp = new Map<string, Set<string>>();
    const userIndex = new Map(users.map((u) => [u.id, u]));
    for (const a of addresses) {
      const u = userIndex.get(a.user_id);
      if (!u) continue;
      const key = normalizeIp(a.ip);
      if (!namesByIp.has(key)) namesByIp.set(key, new Set());
      namesByIp.get(key)!.add(u.pseudonym ?? `#${u.session_code}`);
    }
    const peopleAt = (addr: string | null) => (addr ? [...(namesByIp.get(normalizeIp(addr)) ?? [])].sort() : []);
    const userById = new Map(users.map((u) => [u.id, u]));
    const userByReg = new Map(users.map((u) => [u.registration_id, u]));
    const draftByUser = new Map(
      (drafts.data as { user_id: string; pixel_data: unknown; client_updated_at: number; layer_count: number }[]).map((d) => [d.user_id, d]),
    );
    const subById = new Map(subs.map((s) => [s.id, s]));
    const subByUser = new Map(subs.map((s) => [s.user_id, s]));
    const voteByUser = new Map(votes.map((v) => [v.voter_id, v.submission_id]));
    const counts = new Map<string, number>();
    for (const v of votes) counts.set(v.submission_id, (counts.get(v.submission_id) ?? 0) + 1);
    const onlineSince = Date.now() - ONLINE_WINDOW_S * 1000;
    const slug = (id: string | null) => (id ? (r.categorySlug.get(id) ?? null) : null);

    const participants = users.map((u) => {
      const reg = regById.get(u.registration_id);
      const d = draftByUser.get(u.id);
      const doc = d ? parsePixelDoc(d.pixel_data) : null;
      const voted = voteByUser.get(u.id);
      return {
        id: u.id,
        sessionCode: u.session_code,
        pseudonym: u.pseudonym,
        category: slug(u.category_id),
        registrationId: u.registration_id,
        fullName: reg?.full_name ?? "(deleted registration)",
        phone: reg?.phone ?? "",
        field: reg?.field ?? "",
        academicYear: reg?.academic_year ?? "",
        affiliation: reg?.affiliation ?? ("intern" as const),
        school: reg?.school ?? null,
        blocked: !!reg?.blocked,
        online: ms(u.last_seen_at) > onlineSince,
        createdAt: u.created_at,
        draft: doc ? { doc, updatedAt: Number(d!.client_updated_at), pixels: doc.data.filter((k) => k > 0).length, layers: d!.layer_count } : null,
        submissionNumber: subByUser.get(u.id)?.gallery_number ?? null,
        votedFor: voted ? (subById.get(voted)?.gallery_number ?? null) : null,
      };
    });

    const data: AdminSnapshot = {
      state,
      online: participants.filter((p) => p.online).length,
      registrations: regs.map((x) => {
        const u = userByReg.get(x.id);
        return {
          id: x.id,
          fullName: x.full_name,
          phone: x.phone,
          field: x.field,
          academicYear: x.academic_year,
          affiliation: x.affiliation,
          school: x.school,
          createdAt: x.created_at,
          blocked: x.blocked,
          participantId: u?.id ?? null,
          checkedIn: !!u,
          pseudonym: u?.pseudonym ?? null,
          category: u ? slug(u.category_id) : null,
          online: u ? ms(u.last_seen_at) > onlineSince : false,
        };
      }),
      participants,
      submissions: subs.flatMap((s) => {
        const doc = parsePixelDoc(s.pixel_data);
        if (!doc) return [];
        const u = userById.get(s.user_id);
        return [
          {
            id: s.id,
            participantId: s.user_id,
            number: s.gallery_number,
            title: s.title,
            pseudonym: u?.pseudonym ?? "—",
            category: (slug(s.category_id) ?? "objects") as CategoryId,
            doc,
            before: s.before_pixel_data ? parsePixelDoc(s.before_pixel_data) : null,
            constraintId: s.constraint_id ? (r.constraintSlug.get(s.constraint_id) ?? null) : null,
            submittedAt: s.submitted_at,
            hidden: s.hidden,
            votes: counts.get(s.id) ?? 0,
            fullName: (u && regById.get(u.registration_id)?.full_name) ?? "—",
            compliance: s.compliance,
          },
        ];
      }),
      votes: votes.map((v) => {
        const s = subById.get(v.submission_id);
        return {
          voterId: v.voter_id,
          voter: userById.get(v.voter_id)?.pseudonym ?? "—",
          submissionId: v.submission_id,
          number: s?.gallery_number ?? null,
          title: s?.title ?? "(deleted)",
        };
      }),
      audit: audit.data!.map((a) => ({ at: ms(a.created_at), actor: a.actor as AuditEntry["actor"], action: a.action })),
      security: {
        bans: bans.data!.map((b) => ({
          ip: b.ip,
          reason: b.reason,
          bannedUntil: ms(b.banned_until),
          createdBy: b.created_by,
          participant: b.user_id ? { id: b.user_id, label: b.label ?? "—" } : null,
          people: peopleAt(b.ip),
        })),
        events: events.data!.map((e) => ({ id: e.id, ip: e.ip, kind: e.kind, detail: e.detail, at: ms(e.created_at), people: peopleAt(e.ip) })),
        hostSessions: hosts.count ?? 0,
      },
      feedbackCount: feedbackTotal,
    };
    if (gen === snapshotGen) snapshotCache = { data, at: Date.now() };
    return data;
  })();
  const loading = { promise, gen };
  snapshotLoading = loading;
  promise.then(
    () => { if (snapshotLoading === loading) snapshotLoading = null; },
    () => { if (snapshotLoading === loading) snapshotLoading = null; },
  );
  return promise;
}

export async function snapshot(req: NextRequest, ip: string): Promise<AdminSnapshot> {
  const team = await requireAdmin(req);
  await enforce(LIMITS.admin, team.id, ip);
  return loadSnapshot();
}

// ---------------------------------------------------------------- actions

const id = z.string().uuid();
const category = z.enum(CATEGORIES.map((c) => c.id) as [CategoryId, ...CategoryId[]]);
const none = z.object({}).strict();
// Long enough that guessing from many addresses at once stays hopeless
// (sign-in failures are limited per IP; there is no global lockout, so an
// attacker cannot lock the team out either).
const pinFor = (min: number) =>
  z
    .string()
    .regex(new RegExp(`^\\d{${min},12}$`), `The PIN must be ${min} to 12 digits.`)
    .refine((p) => !FACTORY_PINS.has(p), "This PIN is public (it ships with the app): choose another one.")
    .refine((p) => !/^(\d)\1+$/.test(p) && !"01234567890123".includes(p) && !"98765432109876".includes(p), "Too easy to guess: avoid repeated or consecutive digits.");
const hostPinRule = pinFor(6);
const adminPinRule = pinFor(8);

/** The new PIN, or a 400 that says what is wrong with it. */
function newPin(rule: z.ZodType<string>, raw: string): string {
  const r = rule.safeParse(raw.trim());
  if (!r.success) throw new HttpError(400, r.error.issues[0]?.message ?? "Invalid PIN.", { pin: r.error.issues[0]?.message ?? "Invalid PIN." });
  return r.data;
}

const schemas = {
  "save-registration": z.strictObject({ id: id.nullable(), body: z.record(z.string(), z.unknown()) }),
  "delete-registration": z.strictObject({ id }),
  "set-blocked": z.strictObject({ registrationId: id, blocked: z.boolean() }),
  "update-participant": z.strictObject({ id, pseudonym: z.string().max(100).optional(), category: category.nullable().optional() }),
  "sign-out-participant": z.strictObject({ id }),
  "clear-draft": z.strictObject({ id }),
  "delete-participant": z.strictObject({ id }),
  "update-submission": z.strictObject({ id, title: z.string().max(200).optional(), category: category.optional(), hidden: z.boolean().optional() }),
  "delete-submission": z.strictObject({ id }),
  "delete-vote": z.strictObject({ voterId: id }),
  "reset-votes": none,
  "update-platform": z
    .object({
      registrationOpen: z.boolean().optional(),
      checkInOpen: z.boolean().optional(),
      categories: z.array(category).max(3).optional(),
      maintenance: z.strictObject({ on: z.boolean().optional(), message: z.string().max(240).optional() }).strict().optional(),
    })
    .strict(),
  announce: z.strictObject({ text: z.string().max(240).nullable() }),
  "set-host-pin": z.strictObject({ pin: z.string().max(20) }),
  "set-admin-pin": z.strictObject({ currentPin: z.string().min(1).max(20), pin: z.string().max(20) }),
  "sign-out-hosts": none,
  "reset-event": none,
  "reset-all": none,
  "clear-log": none,
  "unban-ip": z.strictObject({ ip: z.string().min(1).max(64) }),
  "ban-user": z.strictObject({ participantId: id, minutes: z.number().int().min(1).max(10080), reason: z.string().max(200).optional() }),
  "unban-user": z.strictObject({ participantId: id }),
  "delete-feedback": z.strictObject({ id }),
  "clear-feedback": none,
} satisfies Record<AdminAction, z.ZodType>;

const onOff = (v: boolean) => (v ? "opened" : "closed");

export async function adminAction(req: NextRequest, ip: string, action: string) {
  const team = await requireAdmin(req);
  await enforce(LIMITS.admin, team.id, ip);
  if (!(action in schemas)) throw new HttpError(404, "Unknown action.");
  const name = action as AdminAction;
  const body = (await readJson(req, schemas[name])) as Record<string, unknown>;
  const [eventId, r] = await Promise.all([currentEventId(), refs()]);
  const log = (a: string) => activity("admin", a);

  switch (name) {
    case "save-registration": {
      const { id: regId, body: input } = body as { id: string | null; body: Record<string, unknown> };
      const { value, errors } = parseRegistration(input);
      if (!value) throw new HttpError(400, "Some fields need attention.", errors);
      const row = {
        full_name: value.fullName,
        phone: value.phone,
        field: value.field,
        academic_year: value.academicYear,
        affiliation: value.affiliation,
        school: value.school,
      };
      const res = regId
        ? await db().from("registrations").update(row).eq("id", regId).eq("event_id", eventId).select("id")
        : await db().from("registrations").insert({ ...row, event_id: eventId }).select("id");
      if (isUniqueViolation(res.error)) {
        throw new HttpError(409, "This phone number is already registered.", { phone: "This phone number is already registered." });
      }
      const { data } = check(res, "save registration");
      if (regId && !data?.length) throw new HttpError(404, "Registration not found.");
      await log(`${regId ? "Registration edited" : "Registration added"}: ${value.fullName}`);
      break;
    }
    case "delete-registration": {
      const { data } = check(
        await db().from("registrations").delete().eq("id", body.id as string).eq("event_id", eventId).select("full_name"),
        "delete registration",
      );
      if (!data?.length) throw new HttpError(404, "Registration not found.");
      await log(`Registration deleted: ${data[0].full_name}`);
      await sweepOrphanPngs();
      break;
    }
    case "set-blocked": {
      const { data } = check(
        await db()
          .from("registrations")
          .update({ blocked: body.blocked })
          .eq("id", body.registrationId as string)
          .eq("event_id", eventId)
          .select("full_name"),
        "block",
      );
      if (!data?.length) throw new HttpError(404, "Registration not found.");
      await log(`${body.blocked ? "Blocked" : "Unblocked"}: ${data[0].full_name}`);
      break;
    }
    case "update-participant": {
      const update: Record<string, unknown> = {};
      if (body.pseudonym !== undefined) {
        const p = cleanText(body.pseudonym, 20);
        if (p.length < 2) throw new HttpError(400, "A pseudonym needs at least 2 characters.");
        update.pseudonym = p;
      }
      if (body.category !== undefined) {
        update.category_id = body.category === null ? null : r.categoryId.get(body.category as CategoryId);
      }
      if (!Object.keys(update).length) break;
      const { data } = check(
        await db()
          .from("users")
          .update(update)
          .eq("id", body.id as string)
          .eq("event_id", eventId)
          .select("session_code, pseudonym"),
        "participant",
      );
      if (!data?.length) throw new HttpError(404, "Participant not found.");
      if (body.category !== undefined) {
        check(
          await db().from("submissions").update({ category_id: update.category_id }).eq("user_id", body.id as string).eq("event_id", eventId),
          "update participant submission category",
        );
      }
      await log(
        `Participant edited: ${data[0].session_code}${update.pseudonym ? ` → “${update.pseudonym}”` : ""}${body.category !== undefined ? ` → ${(body.category as string | null) ?? "no category"}` : ""}`,
      );
      break;
    }
    case "sign-out-participant": {
      const { data: user } = check(
        await db().from("users").select("pseudonym, session_code").eq("id", body.id as string).eq("event_id", eventId).maybeSingle(),
        "find participant for sign-out",
      );
      if (!user) throw new HttpError(404, "Participant not found.");
      check(
        await db().from("sessions").update({ status: "closed" }).eq("user_id", body.id as string).eq("event_id", eventId).eq("status", "active"),
        "sign out",
      );
      await log(`Signed out everywhere: ${user.pseudonym ?? user.session_code}`);
      break;
    }
    case "clear-draft": {
      const uid = body.id as string;
      const clearedAt = Date.now();
      // Older autosaves from the participant's devices are then ignored.
      const { data: updatedUsers } = check(
        await db().from("users").update({ draft_cleared_at: clearedAt }).eq("id", uid).eq("event_id", eventId).select("pseudonym, session_code"),
        "clear draft",
      );
      if (!updatedUsers?.length) throw new HttpError(404, "Participant not found.");
      const { data: art } = check(
        await db().from("artworks").select("id, canvas_size").eq("user_id", uid).eq("event_id", eventId).maybeSingle(),
        "find draft to clear",
      );
      if (art) {
        const { count } = check(
          await db().from("submissions").select("id", { count: "exact", head: true }).eq("artwork_id", art.id),
          "check artwork submission",
        );
        if (count) {
          // The submitted artwork keeps its own copy; blank the working draft
          // and advance client_updated_at so localStorage copies don't win on reload.
          const size = art.canvas_size as 32 | 64;
          check(
            await db()
              .from("artworks")
              .update({
                pixel_data: { size, colors: [], data: Array(size * size).fill(0) },
                layers: null,
                colors_count: 0,
                client_updated_at: clearedAt,
              })
              .eq("id", art.id),
            "blank working draft",
          );
        } else {
          check(await db().from("artworks").delete().eq("id", art.id), "delete draft");
        }
      }
      await log(`Drawing cleared: ${updatedUsers[0].pseudonym ?? updatedUsers[0].session_code}`);
      break;
    }
    case "delete-participant": {
      const { data } = check(
        await db().from("users").delete().eq("id", body.id as string).eq("event_id", eventId).select("pseudonym, session_code"),
        "delete participant",
      );
      if (!data?.length) throw new HttpError(404, "Participant not found.");
      await log(`Participant deleted: ${data[0].pseudonym ?? data[0].session_code}`);
      await sweepOrphanPngs();
      break;
    }
    case "update-submission": {
      const update: Record<string, unknown> = {};
      if (body.title !== undefined) {
        const t = cleanText(body.title, 40);
        if (t.length < 2) throw new HttpError(400, "A title needs at least 2 characters.");
        update.title = t;
      }
      if (body.category) update.category_id = r.categoryId.get(body.category as CategoryId);
      if (body.hidden !== undefined) update.hidden = body.hidden;
      if (!Object.keys(update).length) break;
      const { data } = check(
        await db().from("submissions").update(update).eq("id", body.id as string).eq("event_id", eventId).select("gallery_number"),
        "update submission",
      );
      if (!data?.length) throw new HttpError(404, "Artwork not found.");
      // Also clear jury awards at the application layer in case the DB migration hasn't run yet.
      if (body.hidden === true) {
        check(await db().from("award_results").delete().eq("submission_id", body.id as string).eq("event_id", eventId), "clear hidden awards");
      }
      await log(
        `Artwork #${data[0].gallery_number} ${body.hidden === true ? "hidden from the gallery" : body.hidden === false ? "shown in the gallery" : "edited"}`,
      );
      break;
    }
    case "delete-submission": {
      const { data } = check(
        await db().from("submissions").delete().eq("id", body.id as string).eq("event_id", eventId).select("gallery_number, title"),
        "delete submission",
      );
      if (!data?.length) throw new HttpError(404, "Artwork not found.");
      await log(`Artwork #${data[0].gallery_number} “${data[0].title}” deleted`);
      await sweepOrphanPngs();
      break;
    }
    case "delete-vote":
      check(await db().from("votes").delete().eq("voter_id", body.voterId as string).eq("event_id", eventId), "delete vote");
      await log("A vote was removed");
      break;
    case "reset-votes":
      check(await db().from("votes").delete().eq("event_id", eventId), "reset votes");
      await log("All votes reset");
      break;
    case "update-platform": {
      const p = body as z.infer<(typeof schemas)["update-platform"]>;
      const ev: Record<string, unknown> = {};
      const logs: string[] = [];
      if (p.registrationOpen !== undefined) {
        ev.registration_open = p.registrationOpen;
        logs.push(`Registration ${onOff(p.registrationOpen)}`);
      }
      if (p.checkInOpen !== undefined) {
        ev.check_in_open = p.checkInOpen;
        logs.push(`Check-in ${onOff(p.checkInOpen)}`);
      }
      if (p.maintenance?.on !== undefined) {
        ev.maintenance_on = p.maintenance.on;
        logs.push(`Maintenance mode ${p.maintenance.on ? "ON" : "OFF"}`);
      }
      if (p.maintenance?.message !== undefined) {
        const m = cleanText(p.maintenance.message, 240);
        if (!m) throw new HttpError(400, "The maintenance message can't be empty.");
        ev.maintenance_message = m;
      }
      if (p.categories && !p.categories.length) throw new HttpError(400, "Keep at least one category.");

      const ops: PromiseLike<unknown>[] = [];
      if (Object.keys(ev).length) {
        ops.push(db().from("events").update(ev).eq("id", eventId).then((res) => check(res, "platform")));
      }
      if (p.categories) {
        const on = new Set(p.categories);
        for (const c of CATEGORIES) {
          ops.push(db().from("categories").update({ is_active: on.has(c.id) }).eq("slug", c.id).then((res) => check(res, "categories")));
        }
        logs.push(`Categories offered: ${CATEGORIES.filter((c) => on.has(c.id)).map((c) => c.id).join(", ")}`);
      }
      if (ops.length) await Promise.all(ops);
      invalidateLive();
      const [state] = await Promise.all([liveState(true), ...logs.map(log)]);
      return { ok: true, state };
    }
    case "announce": {
      const t = body.text ? cleanText(body.text, 240) : "";
      check(
        await db()
          .from("events")
          .update({ announcement_text: t || null, announcement_at: t ? new Date().toISOString() : null })
          .eq("id", eventId),
        "announce",
      );
      invalidateLive();
      const [state] = await Promise.all([liveState(true), log(t ? `Announcement: “${t}”` : "Announcement cleared")]);
      return { ok: true, state };
    }
    case "set-host-pin":
      check(await db().rpc("set_team_pin", { p_role: "host", p_pin: newPin(hostPinRule, body.pin as string) }), "host pin");
      await log("Host PIN changed");
      break;
    case "set-admin-pin": {
      const { currentPin, pin: rawPin } = body as { currentPin: string; pin: string };
      const pin = newPin(adminPinRule, rawPin);
      const { data: ok } = check(await db().rpc("verify_team_pin", { p_role: "admin", p_pin: currentPin.trim() }), "verify current admin pin");
      if (ok !== true) throw new HttpError(401, "Current administrator PIN is incorrect.");
      check(await db().rpc("set_team_pin", { p_role: "admin", p_pin: pin }), "admin pin");
      // Sign out any other administrator sessions when rotating the admin PIN.
      check(
        await db()
          .from("team_sessions")
          .update({ revoked_at: new Date().toISOString() })
          .eq("role", "admin")
          .neq("id", team.id)
          .is("revoked_at", null),
        "revoke other admin sessions",
      );
      await log("Administrator PIN changed");
      break;
    }
    case "sign-out-hosts":
      check(
        await db().from("team_sessions").update({ revoked_at: new Date().toISOString() }).eq("role", "host").is("revoked_at", null),
        "sign out hosts",
      );
      await log("All hosts signed out");
      break;
    case "reset-event": {
      check(await db().rpc("admin_reset_event", { p_event_id: eventId }), "reset event");
      const { data: submitted } = check(
        await db().from("submissions").select("user_id").eq("event_id", eventId),
        "submitted users for event reset",
      );
      const keepIds = [...new Set((submitted ?? []).map((s) => s.user_id).filter(Boolean))];
      const q = db().from("users").update({ category_id: null }).eq("event_id", eventId);
      check(await (keepIds.length ? q.not("id", "in", `(${keepIds.join(",")})`) : q), "reset participant categories");
      await log("Event state reset");
      break;
    }
    case "reset-all":
      check(await db().rpc("admin_wipe", { p_event_id: eventId }), "wipe");
      clearMemoryRateLimits();
      await log("Platform fully reset");
      await sweepOrphanPngs();
      break;
    case "clear-log":
      check(await db().from("activity_log").delete().eq("event_id", eventId), "clear log");
      await log("Activity log cleared");
      break;
    case "unban-ip": {
      const targetIp = normalizeIp(cleanText(body.ip, 64));
      if (!targetIp || targetIp === "unknown") throw new HttpError(400, "Invalid IP address.");
      await unbanIp(targetIp);
      await log(`IP unblocked: ${targetIp}`);
      break;
    }
    case "ban-user": {
      const result = await banUser(eventId, body.participantId as string, body.minutes as number, cleanText(body.reason, 200), ip);
      invalidateParticipantSessions(body.participantId as string);
      invalidateLive();
      return result;
    }
    case "unban-user": {
      const user = await findParticipant(eventId, body.participantId as string);
      check(await db().from("registrations").update({ blocked: false }).eq("id", user.registration_id), "unblock");
      await unbanUser(user.id);
      await log(`Unbanned: ${user.label}`);
      break;
    }
    case "delete-feedback":
      await deleteFeedback(body.id as string);
      await log("Feedback deleted");
      break;
    case "clear-feedback": {
      const n = await clearFeedback();
      await log(`All feedback deleted (${n})`);
      break;
    }
  }
  invalidateParticipantSessions();
  invalidateTeamSessions();
  invalidateLive();
  return { ok: true };
}

// ---------------------------------------------------------------- bans

async function findParticipant(eventId: string, participantId: string) {
  const { data } = check(
    await db().from("users").select("id, pseudonym, session_code, registration_id").eq("id", participantId).eq("event_id", eventId).maybeSingle(),
    "find participant",
  );
  if (!data) throw new HttpError(404, "Participant not found.");
  return { ...data, label: (data.pseudonym as string | null) ?? `#${data.session_code}` };
}

/**
 * Bans a participant by username: their account is blocked (sessions end,
 * check-in refused) and the network address they checked in from is banned
 * for `minutes`, unless banning it would hit someone else: the venue's
 * Wi-Fi is one public IP shared by the whole room.
 */
async function banUser(eventId: string, participantId: string, minutes: number, reason: string, adminIp: string): Promise<BanUserResult> {
  const user = await findParticipant(eventId, participantId);
  check(await db().from("registrations").update({ blocked: true }).eq("id", user.registration_id), "block");
  check(await db().from("sessions").update({ status: "closed" }).eq("user_id", user.id), "end sessions");

  const { data: last } = check(
    await db().from("sessions").select("ip").eq("user_id", user.id).not("ip", "is", null).order("created_at", { ascending: false }).limit(1),
    "last address",
  );
  const userIp = last?.[0]?.ip ? normalizeIp(last[0].ip) : "unknown";
  let network: BanUserResult["network"] = "banned";
  let sharedWith = 0;
  if (!ipIsTrusted()) network = "unknown";
  else if (userIp === "unknown") network = "none";
  else if (userIp === normalizeIp(adminIp)) network = "own";
  else if (isExempt(userIp)) network = "exempt";
  else {
    const { data: others } = check(
      await db().from("sessions").select("user_id").eq("event_id", eventId).eq("ip", userIp).neq("user_id", user.id),
      "shared address",
    );
    sharedWith = new Set((others ?? []).map((o) => o.user_id)).size;
    if (sharedWith > 0) network = "shared";
  }
  if (network === "banned") {
    await banIp(userIp, minutes, reason || `Banned participant: ${user.label}`, "admin", { userId: user.id, label: user.label });
  }
  await activity(
    "admin",
    network === "banned" ? `Banned: ${user.label} (account + their network for ${minutes} min)` : `Banned: ${user.label} (account only)`,
  );
  return { ok: true, participant: user.label, network, sharedWith };
}

// ---------------------------------------------------------------- backup

const TABLES = [
  "registrations",
  "users",
  "artworks",
  "artwork_versions",
  "event_constraints",
  "submissions",
  "votes",
  "demo_guides",
  "award_results",
  "activity_log",
] as const;

export async function exportBackup(req: NextRequest, ip: string): Promise<string> {
  const team = await requireAdmin(req);
  await enforce(LIMITS.admin, team.id, ip);
  const eventId = await currentEventId();
  const [r, event, cats, ...rows] = await Promise.all([
    refs(),
    db().from("events").select("*").eq("id", eventId).single(),
    db().from("categories").select("slug").eq("is_active", true),
    ...TABLES.map((t) =>
      fetchAll<Record<string, unknown>>(
        (from, to) =>
          t === "artwork_versions"
            ? db().from(t).select("*, artworks!inner(event_id)").eq("artworks.event_id", eventId).range(from, to)
            : db().from(t).select("*").eq("event_id", eventId).range(from, to),
        `export ${t}`,
      ),
    ),
  ]);
  check(event, "export event");
  check(cats, "export categories");
  const data: Record<string, unknown> = {
    app: "pixel-lab",
    format: 3,
    exportedAt: new Date().toISOString(),
    event: event.data,
    categories: cats.data!.map((c) => c.slug),
    // Reference id → slug maps allow restoring cleanly into a rebuilt or different database.
    refs: {
      categories: Object.fromEntries(r.categorySlug),
      constraints: Object.fromEntries(r.constraintSlug),
      awards: Object.fromEntries(r.awardSlug),
    },
  };
  TABLES.forEach((t, i) => {
    data[t] = rows[i].map((row) => {
      // Joined columns and session links are not part of the backup.
      const { artworks: _a, session_id: _s, ...rest } = row;
      void _a;
      void _s;
      return rest;
    });
  });
  await activity("admin", "Backup downloaded");
  return JSON.stringify(data, null, 2);
}

const rowArray = z.array(z.record(z.string(), z.unknown())).optional();

const backupSchema = z
  .object({
    app: z.literal("pixel-lab"),
    format: z.union([z.literal(2), z.literal(3)]),
    exportedAt: z.string().optional(),
    event: z.record(z.string(), z.unknown()).nullable().optional(),
    categories: z.array(category).min(1).max(CATEGORIES.length).optional(),
    refs: z
      .object({
        categories: z.record(z.string().uuid(), z.string()).optional(),
        constraints: z.record(z.string().uuid(), z.string()).optional(),
        awards: z.record(z.string().uuid(), z.string()).optional(),
      })
      .optional(),
    registrations: rowArray,
    users: rowArray,
    artworks: rowArray,
    artwork_versions: rowArray,
    event_constraints: rowArray,
    submissions: rowArray,
    votes: rowArray,
    demo_guides: rowArray,
    award_results: rowArray,
    activity_log: rowArray,
  })
  .strict();

export async function importBackup(req: NextRequest, ip: string) {
  const team = await requireAdmin(req);
  await enforce(LIMITS.admin, team.id, ip);
  const data = await readJson(req, backupSchema, 30_000_000);

  // Validate pixel docs inside submissions/artworks before touching the database.
  for (const s of data.submissions ?? []) {
    if (s.pixel_data !== undefined && s.pixel_data !== null && !parsePixelDoc(s.pixel_data)) {
      throw new HttpError(400, "Backup contains an invalid submission drawing.");
    }
    if (s.before_pixel_data !== undefined && s.before_pixel_data !== null && !parsePixelDoc(s.before_pixel_data)) {
      throw new HttpError(400, "Backup contains an invalid before-constraint drawing.");
    }
  }
  for (const a of data.artworks ?? []) {
    if (a.pixel_data !== undefined && a.pixel_data !== null && !parsePixelDoc(a.pixel_data)) {
      throw new HttpError(400, "Backup contains an invalid draft drawing.");
    }
  }

  const eventId = await currentEventId();
  const { error } = await db().rpc("admin_restore", { p_event_id: eventId, p_data: data });
  if (error) {
    console.error("[restore]", error.message);
    throw new HttpError(400, "This backup could not be restored. Is it a Pixel Lab backup from this version?");
  }
  invalidateParticipantSessions();
  invalidateTeamSessions();
  invalidateLive();
  // Files are not part of the backup: render the PNGs again.
  const subs = await fetchAll<{ id: string; gallery_number: number; pixel_data: unknown }>(
    (from, to) => db().from("submissions").select("id, gallery_number, pixel_data").eq("event_id", eventId).range(from, to),
    "restored submissions",
  );
  for (const s of subs) {
    const doc = parsePixelDoc(s.pixel_data);
    const path = doc ? await storeSubmissionPng(doc, s.gallery_number, s.id) : null;
    check(await db().from("submissions").update({ png_url: path }).eq("id", s.id), "update restored png url");
  }
  await sweepOrphanPngs();
  await activity("admin", "Backup restored");
  return { ok: true };
}
