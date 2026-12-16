// Integration tests of the HTTP API (app/api/*) against a running server.
//
// DESTRUCTIVE: the first step wipes the event ("reset-all"). Run it only
// against a local server backed by the local Supabase stack, never against
// production. The server must trust X-Real-IP so each scenario gets its own
// client IP (rate limits and bans are per IP):
//
//   npx supabase start                       # local database
//   TRUST_PROXY=1 <local supabase env> npx next start -p 3123
//   PIXEL_LAB_URL=http://127.0.0.1:3123 npm run test:api
//
// Without PIXEL_LAB_URL the suite is skipped.
import test from "node:test";
import assert from "node:assert/strict";
import type { AdminSnapshot, BanUserResult, LiveResponse, Me } from "@/lib/api-types";
import type { GalleryResponse, PixelDoc } from "@/lib/types";

const BASE = process.env.PIXEL_LAB_URL ?? "";
const ADMIN_PIN = process.env.PIXEL_LAB_ADMIN_PIN ?? "561789";
const HOST_PIN = process.env.PIXEL_LAB_HOST_PIN ?? "945610";

function skipReason(): string | false {
  if (!BASE) return "set PIXEL_LAB_URL to run the API integration tests";
  const host = new URL(BASE).hostname;
  if (!["localhost", "127.0.0.1", "::1", "[::1]"].includes(host)) return "refusing to wipe a non-local server";
  return false;
}

const rand = () => Math.floor(Math.random() * 250) + 1;
const newIp = () => `10.${rand()}.${rand()}.${rand()}`;
const phone = () => `06${String(Math.floor(Math.random() * 1e8)).padStart(8, "0")}`;

type Res<T = unknown> = { status: number; body: T; headers: Headers };

/** A browser-like client: its own cookie jar and IP address. */
class Client {
  jar = new Map<string, string>();
  constructor(public ip = newIp()) {}

  async req<T = Record<string, unknown>>(
    method: string,
    path: string,
    body?: unknown,
    headers: Record<string, string> = {},
  ): Promise<Res<T>> {
    const h: Record<string, string> = { "x-real-ip": this.ip, origin: BASE, ...headers };
    if (body !== undefined && !h["content-type"]) h["content-type"] = "application/json";
    if (this.jar.size) h.cookie = [...this.jar].map(([k, v]) => `${k}=${v}`).join("; ");
    const res = await fetch(BASE + path, {
      method,
      headers: h,
      body: body === undefined ? undefined : typeof body === "string" ? body : JSON.stringify(body),
      redirect: "manual",
    });
    for (const c of res.headers.getSetCookie()) {
      const [pair] = c.split(";");
      const i = pair.indexOf("=");
      const k = pair.slice(0, i);
      const v = pair.slice(i + 1);
      if (v) this.jar.set(k, v);
      else this.jar.delete(k);
    }
    const text = await res.text();
    let parsed: unknown = text;
    try {
      parsed = text ? JSON.parse(text) : null;
    } catch {
      // not JSON
    }
    return { status: res.status, body: parsed as T, headers: res.headers };
  }
  get = <T = Record<string, unknown>>(p: string) => this.req<T>("GET", p);
  post = <T = Record<string, unknown>>(p: string, b: unknown = {}) => this.req<T>("POST", p, b);
}

function doc(colors: string[], filled = 10): PixelDoc {
  const d: PixelDoc = { size: 32, colors, data: new Array(32 * 32).fill(0) };
  for (let i = 0; i < filled; i++) d.data[i] = (i % colors.length) + 1;
  return d;
}

const person = (name: string, ph = phone()) => ({
  fullName: name,
  phone: ph,
  field: "Computer science",
  academicYear: "1st year",
  affiliation: "intern",
  school: null,
});

async function checkIn(desk: Client, name: string, pseudonym: string, ip?: string) {
  const reg = person(name);
  assert.equal((await desk.post("/api/register", reg)).status, 200);
  const c = new Client(ip);
  assert.equal((await c.post("/api/access", { phone: reg.phone })).status, 200);
  assert.equal((await c.req("PATCH", "/api/me", { pseudonym, category: "objects" })).status, 200);
  return c;
}

test("Pixel Lab API", { skip: skipReason(), concurrency: false }, async (t) => {
  const admin = new Client();
  const host = new Client();
  const desk = new Client();
  let a!: Client;
  let b!: Client;
  const regA = person("Amina Test");

  await t.test("administrator signs in and wipes the event", async () => {
    assert.equal((await admin.post("/api/team/session", { role: "admin", pin: ADMIN_PIN })).status, 200);
    assert.deepEqual((await admin.get("/api/team/session")).body, { role: "admin" });
    assert.equal((await admin.post("/api/admin/reset-all")).status, 200);
    const r = await admin.post("/api/admin/update-platform", { registrationOpen: true, checkInOpen: true, maintenance: { on: false } });
    assert.equal(r.status, 200);
  });

  await t.test("team sessions: host PIN, roles", async () => {
    assert.equal((await host.post("/api/team/session", { role: "host", pin: HOST_PIN })).status, 200);
    assert.deepEqual((await host.get("/api/team/session")).body, { role: "host" });
    // A host is not an administrator.
    assert.ok([401, 403].includes((await host.get("/api/admin/snapshot")).status));
    assert.ok([401, 403].includes((await new Client().get("/api/host/overview")).status));
  });

  await t.test("weak or public PINs are refused, and the API map is admin-only", async () => {
    const refused = async (action: string, body: Record<string, string>, why: RegExp) => {
      const r = await admin.post<{ error: string }>(`/api/admin/${action}`, body);
      assert.equal(r.status, 400, `${action} ${JSON.stringify(body)}`);
      assert.match(r.body.error, why);
    };
    await refused("set-host-pin", { pin: "1234" }, /6 to 12 digits/);
    await refused("set-host-pin", { pin: HOST_PIN === "945610" ? "561789" : "945610" }, /public/);
    await refused("set-host-pin", { pin: "777777" }, /easy to guess/);
    await refused("set-admin-pin", { currentPin: ADMIN_PIN, pin: "123456" }, /8 to 12 digits/);
    await refused("set-admin-pin", { currentPin: ADMIN_PIN, pin: "23456789" }, /easy to guess/);
    assert.equal((await new Client().get("/api/openapi")).status, 404);
    assert.equal((await host.get("/api/openapi")).status, 404);
    assert.equal((await admin.get("/api/openapi")).status, 200);
  });

  await t.test("registration: validation, duplicates, honeypot", async () => {
    const bad = await desk.post<{ fields: Record<string, string> }>("/api/register", { ...person("X"), phone: "123" });
    assert.equal(bad.status, 400);
    assert.ok(bad.body.fields.phone && bad.body.fields.fullName);
    const ok = await desk.post<{ firstName: string }>("/api/register", regA);
    assert.equal(ok.status, 200);
    assert.equal(ok.body.firstName, "Amina");
    const dup = await desk.post<{ fields: Record<string, string> }>("/api/register", regA);
    assert.equal(dup.status, 409);
    assert.ok(dup.body.fields.phone);
    // A bot filling the hidden field "succeeds" but nothing is stored.
    const botPhone = phone();
    assert.equal((await desk.post("/api/register", { ...person("Bot Bot", botPhone), website: "http://spam" })).status, 200);
    const snap = (await admin.get<AdminSnapshot>("/api/admin/snapshot")).body;
    assert.ok(!snap.registrations.some((r) => r.phone === botPhone));
    assert.ok(snap.security.events.some((e) => e.kind === "bot-honeypot"));
  });

  await t.test("check-in: unknown number, session cookie, profile", async () => {
    a = new Client();
    assert.equal((await a.post("/api/access", { phone: "0600000001" })).status, 404);
    assert.equal((await a.get("/api/me")).status, 401);
    const r = await a.post("/api/access", { phone: regA.phone.replace(/(\d\d)/g, "$1 ").trim() });
    assert.equal(r.status, 200);
    const cookie = r.headers.getSetCookie().join("\n");
    assert.match(cookie, /HttpOnly/i);
    assert.match(cookie, /SameSite=lax/i);
    assert.match((await a.get<Me>("/api/me")).body.participant.sessionCode, /^PL-[A-Z2-9]{4}$/);
    assert.equal((await a.req("PATCH", "/api/me", { pseudonym: "A" })).status, 400);
    assert.equal((await a.req("PATCH", "/api/me", { category: "not-a-category" })).status, 400);
    const p = await a.req<{ pseudonym: string; category: string }>("PATCH", "/api/me", { pseudonym: "  Pixel   Amina ", category: "objects" });
    assert.equal(p.status, 200);
    assert.equal(p.body.pseudonym, "Pixel Amina");
  });

  await t.test("autosave: the newest copy wins", async () => {
    const t1 = Date.now();
    const r1 = await a.req<{ updatedAt: number }>("PUT", "/api/draft", { doc: doc(["#ff0000"], 5), updatedAt: t1 });
    assert.equal(r1.status, 200);
    assert.equal(r1.body.updatedAt, t1);
    const r2 = await a.req<{ updatedAt: number }>("PUT", "/api/draft", { doc: doc(["#00ff00"], 1), updatedAt: t1 - 5000 });
    assert.equal(r2.body.updatedAt, t1);
    const me = (await a.get<Me>("/api/me")).body;
    assert.equal(me.draft?.doc.colors[0], "#ff0000");
    // Malformed drawings are refused.
    assert.equal((await a.req("PUT", "/api/draft", { doc: { size: 7, colors: [], data: [] }, updatedAt: t1 + 1 })).status, 400);
  });

  await t.test("live state, constraint, submission with server-side rule check", async () => {
    assert.equal((await a.post("/api/submission", { title: "Too early", doc: doc(["#ff0000"]) })).status, 409);
    // Live controls belong to the administrator; the speaker is refused.
    assert.equal((await host.req("PATCH", "/api/host/state", { submissionsOpen: true })).status, 403);
    assert.equal((await host.req("PATCH", "/api/host/state", { challenge: { action: "start" } })).status, 403);
    const s = await admin.req("PATCH", "/api/host/state", { submissionsOpen: true, constraint: "max-3" });
    assert.equal(s.status, 200);
    const live = (await a.get<LiveResponse>("/api/live")).body;
    assert.ok(!live.unchanged);
    assert.equal(live.state.constraint?.id, "max-3");
    assert.ok(Math.abs(live.now - Date.now()) < 60_000);
    const same = (await a.get<LiveResponse>(`/api/live?v=${live.state.version}`)).body;
    assert.equal(same.unchanged, true);

    // "Before constraint" version, kept once per announcement.
    const announcementId = live.state.constraint!.announcementId;
    const beforeDoc = doc(["#aa0000"], 3);
    const saved = await a.req("PUT", "/api/draft", { doc: doc(["#aa0000"], 4), updatedAt: Date.now(), before: { doc: beforeDoc, announcementId } });
    assert.equal(saved.status, 200);
    assert.deepEqual((await a.get<Me>("/api/me")).body.draft?.before, { doc: beforeDoc, announcementId });
    const forged = await a.req("PUT", "/api/draft", {
      doc: doc(["#aa0000"], 4),
      updatedAt: Date.now() + 1,
      before: { doc: doc(["#00aa00"], 9), announcementId: crypto.randomUUID() },
    });
    assert.equal(forged.status, 200);
    assert.deepEqual((await a.get<Me>("/api/me")).body.draft?.before?.doc, beforeDoc, "an unknown announcement is ignored");

    // The editor warns about the constraint; the server checks it again.
    const sub = await a.post<{ number: number }>("/api/submission", { title: "Four colours", doc: doc(["#111111", "#222222", "#333333", "#444444"]) });
    assert.equal(sub.status, 200);
    assert.equal(sub.body.number, 1);
    assert.equal((await a.post("/api/submission", { title: "", doc: doc(["#111111"]) })).status, 400);
    assert.equal((await a.post("/api/submission", { title: "Empty", doc: doc(["#111111"], 0) })).status, 400);
    const again = await a.post<{ number: number }>("/api/submission", { title: "Three colours", doc: doc(["#111111", "#222222", "#333333"]) });
    assert.equal(again.body.number, 1, "a new submission replaces the previous one and keeps its number");

    b = await checkIn(desk, "Brahim Test", "Byte B");
    assert.equal((await b.post<{ number: number }>("/api/submission", { title: "Too many", doc: doc(["#1", "#2", "#3", "#4"].map((c) => c.padEnd(7, "0"))) })).body.number, 2);
    const snap = (await admin.get<AdminSnapshot>("/api/admin/snapshot")).body;
    const byNumber = new Map(snap.submissions.map((x) => [x.number, x]));
    assert.equal(byNumber.get(1)?.compliance, null);
    assert.deepEqual(byNumber.get(1)?.before, beforeDoc, "the before / after pair is kept with the submission");
    assert.equal(byNumber.get(2)?.before, null, "no before version for someone who started after the announcement");
    assert.ok(byNumber.get(2)?.compliance, "the server flags a drawing that breaks the constraint");
  });

  await t.test("gallery: pseudonyms only, no self-vote, hidden artworks", async () => {
    assert.equal((await a.get("/api/gallery")).status, 409);
    await admin.req("PATCH", "/api/host/state", { galleryOpen: true, votingOpen: true });
    const g = await a.get<GalleryResponse>("/api/gallery");
    assert.equal(g.status, 200);
    assert.equal(g.body.entries.length, 2);
    const raw = JSON.stringify(g.body);
    assert.ok(!raw.includes("Amina Test") && !raw.includes(regA.phone) && !raw.includes("fullName"));
    const mine = g.body.entries.find((e) => e.mine)!;
    const theirs = g.body.entries.find((e) => !e.mine)!;
    assert.equal((await a.post("/api/vote", { submissionId: mine.id })).status, 403);
    assert.equal((await a.post("/api/vote", { submissionId: theirs.id })).status, 200);
    assert.equal((await a.get<GalleryResponse>("/api/gallery")).body.myVote, theirs.id);

    // Hidden by moderation: gone from the public gallery, its votes dropped,
    // no award possible.
    assert.equal((await admin.post("/api/admin/update-submission", { id: theirs.id, hidden: true })).status, 200);
    const after = await a.get<GalleryResponse>("/api/gallery");
    assert.equal(after.body.entries.length, 1);
    assert.equal(after.body.myVote, null);
    assert.equal((await a.post("/api/vote", { submissionId: theirs.id })).status, 404);
    assert.equal((await host.req("PATCH", "/api/host/state", { awards: { bestPixelArt: theirs.id } })).status, 400);
    // Hosts still see it, on request.
    assert.equal((await host.get<GalleryResponse>("/api/gallery?as=team")).body.entries.length, 2);
  });

  await t.test("request hygiene: CSRF, content type, size, unknown actions", async () => {
    const evil = await a.req("POST", "/api/vote", { submissionId: crypto.randomUUID() }, { origin: "https://evil.example" });
    assert.equal(evil.status, 403);
    const fetchSite = await a.req("POST", "/api/vote", { submissionId: crypto.randomUUID() }, { "sec-fetch-site": "cross-site" });
    assert.equal(fetchSite.status, 403);
    assert.equal((await a.req("POST", "/api/access", "phone=1", { "content-type": "text/plain" })).status, 415);
    assert.equal((await a.req("POST", "/api/access", "{not json")).status, 400);
    assert.equal((await a.req("POST", "/api/access", { phone: "x".repeat(20_000) })).status, 413);
    assert.equal((await admin.post("/api/admin/drop-tables")).status, 404);
    assert.equal((await a.req("PATCH", "/api/me", { pseudonym: "Ok name", role: "admin" })).status, 400, "unknown fields are refused");
    const r = await a.get("/api/me");
    assert.equal(r.headers.get("cache-control"), "no-store");
    assert.ok(r.headers.get("content-security-policy")?.includes("frame-ancestors 'none'"));
    assert.equal(r.headers.get("x-powered-by"), null);
  });

  await t.test("blocking a person ends their session", async () => {
    const snap = (await admin.get<AdminSnapshot>("/api/admin/snapshot")).body;
    const reg = snap.registrations.find((r) => r.phone === regA.phone)!;
    assert.equal((await admin.post("/api/admin/set-blocked", { registrationId: reg.id, blocked: true })).status, 200);
    assert.equal((await a.get("/api/me")).status, 401);
    assert.equal((await new Client().post("/api/access", { phone: regA.phone })).status, 403);
    assert.equal((await admin.post("/api/admin/set-blocked", { registrationId: reg.id, blocked: false })).status, 200);
  });

  await t.test("wrong PINs lock the sign-in", async () => {
    const c = new Client();
    for (let i = 0; i < 6; i++) assert.equal((await c.post("/api/team/session", { role: "host", pin: "000000" })).status, 401);
    const locked = await c.post<{ retryAfter: number }>("/api/team/session", { role: "host", pin: HOST_PIN });
    assert.equal(locked.status, 429, "even the right PIN is refused while locked");
    assert.ok(locked.body.retryAfter > 0);
  });

  await t.test("a noisy session is paused, not the whole network", async () => {
    const c = await checkIn(desk, "Chaimae Test", "Spammy");
    const statuses: number[] = [];
    for (let i = 0; i < 60; i++) statuses.push((await c.req("PATCH", "/api/me", { pseudonym: `Spam ${i}` })).status);
    assert.ok(statuses.includes(429), "over the per-session limit");
    const snap = (await admin.get<AdminSnapshot>("/api/admin/snapshot")).body;
    assert.ok(!snap.security.bans.some((x) => x.ip === c.ip), "a session limit never bans the IP");
    assert.ok(snap.security.events.some((e) => e.kind === "session-paused" && e.ip === c.ip));
    // Paused for a while, even for other actions of the same session.
    assert.equal((await c.post("/api/submission", { title: "Paused", doc: doc(["#111111"]) })).status, 429);
    // Someone else behind the same IP keeps working.
    const neighbour = new Client(c.ip);
    assert.equal((await neighbour.post("/api/access", { phone: "0600000002" })).status, 404);
  });

  await t.test("an IP flooding registration is banned, then unbanned by the admin", async () => {
    const bot = new Client();
    const statuses: number[] = [];
    for (let i = 0; i < 100; i++) statuses.push((await bot.post("/api/register", {})).status);
    assert.ok(statuses.includes(429));
    assert.equal(statuses.at(-1), 403, "repeated abuse ends in a ban");
    // Banned everywhere, not just on registration.
    assert.equal((await bot.get("/api/me")).status, 403);
    const snap = (await admin.get<AdminSnapshot>("/api/admin/snapshot")).body;
    assert.ok(snap.security.bans.some((x) => x.ip === bot.ip && x.createdBy === "system"));
    assert.equal((await admin.post("/api/admin/unban-ip", { ip: bot.ip })).status, 200);
    assert.equal((await bot.get("/api/me")).status, 401);
  });

  await t.test("an admin bans a participant by username: account and network", async () => {
    const troll = await checkIn(desk, "Driss Test", "Troll");
    const id = (await admin.get<AdminSnapshot>("/api/admin/snapshot")).body.participants.find((p) => p.pseudonym === "Troll")!.id;
    const res = await admin.post<BanUserResult>("/api/admin/ban-user", { participantId: id, minutes: 15 });
    assert.equal(res.status, 200);
    assert.equal(res.body.network, "banned", "nobody else uses this network");
    assert.equal((await troll.get("/api/me")).status, 403, "their network is banned");
    const snap = (await admin.get<AdminSnapshot>("/api/admin/snapshot")).body;
    assert.ok(snap.participants.find((p) => p.id === id)!.blocked, "their account is blocked");
    const ban = snap.security.bans.find((x) => x.participant?.id === id);
    assert.equal(ban?.participant?.label, "Troll", "the ban shows the username");
    assert.deepEqual(ban?.people, ["Troll"]);
    assert.equal((await admin.post("/api/admin/unban-user", { participantId: id })).status, 200);
    assert.equal((await new Client(troll.ip).get("/api/me")).status, 401, "network unbanned");
    const after = (await admin.get<AdminSnapshot>("/api/admin/snapshot")).body;
    assert.ok(!after.participants.find((p) => p.id === id)!.blocked, "account unblocked");
    assert.equal((await admin.post("/api/admin/ban-ip", { ip: troll.ip, minutes: 5 })).status, 404, "no more IP typing");
  });

  await t.test("banning someone on the shared venue Wi-Fi never bans the room", async () => {
    const venue = newIp();
    const x = await checkIn(desk, "Rachid Test", "Noisy", venue);
    const y = await checkIn(desk, "Sanae Test", "Calm", venue);
    const id = (await admin.get<AdminSnapshot>("/api/admin/snapshot")).body.participants.find((p) => p.pseudonym === "Noisy")!.id;
    const res = await admin.post<BanUserResult>("/api/admin/ban-user", { participantId: id, minutes: 60 });
    assert.equal(res.body.network, "shared");
    assert.equal(res.body.sharedWith, 1);
    assert.equal((await x.get("/api/me")).status, 401, "the banned person is signed out");
    assert.equal((await y.get("/api/me")).status, 200, "their neighbour keeps working");
    assert.equal((await admin.post("/api/admin/unban-user", { participantId: id })).status, 200);
  });

  await t.test("backup: export and restore", async () => {
    const before = (await admin.get<AdminSnapshot>("/api/admin/snapshot")).body;
    const exp = await admin.get<Record<string, unknown>>("/api/admin/export");
    assert.equal(exp.status, 200);
    assert.equal(exp.body.app, "pixel-lab");
    assert.equal((await admin.post("/api/admin/import", exp.body)).status, 200);
    const after = (await admin.get<AdminSnapshot>("/api/admin/snapshot")).body;
    assert.equal(after.registrations.length, before.registrations.length);
    assert.equal(after.submissions.length, before.submissions.length);
    assert.deepEqual(
      after.submissions.map((s) => [s.number, s.title, s.hidden]),
      before.submissions.map((s) => [s.number, s.title, s.hidden]),
    );
    assert.equal((await admin.post("/api/admin/import", { app: "other" })).status, 400);
  });

  await t.test("signing out", async () => {
    assert.equal((await host.req("DELETE", "/api/team/session")).status, 200);
    assert.deepEqual((await host.get("/api/team/session")).body, { role: null });
    assert.equal((await b.req("DELETE", "/api/me")).status, 200);
    assert.equal((await b.get("/api/me")).status, 401);
  });
});
