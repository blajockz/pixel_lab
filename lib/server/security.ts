// Rate limiting, IP bans and security events.
//
// Disk-IO budget design:
//   - High-frequency session-scoped limits (draft, gallery, vote, host, admin…)
//     use an O(1) bounded in-memory fixed-window counter so normal requests
//     perform ZERO Postgres reads/writes. Breaches still log to security_events.
//   - Security-critical IP/global limits (PIN brute force, registration,
//     check-in, feedback) stay in Postgres so lockouts hold across instances.
//   - Active IP bans are loaded in a single shared cache (30 s TTL) instead of
//     one query per IP, invalidated immediately on any ban/unban mutation.
import "server-only";
import { cleanText } from "@/lib/validate";
import { db, HttpError, ipIsTrusted, normalizeIp, runInBackground } from "./core";
import { exemptIps } from "./net";

/**
 * IPs exempt from limits and bans (e.g. the organisers' laptop during a scan).
 * Only when client IPs can be trusted: otherwise anyone could claim one.
 */
export const isExempt = (ip: string) => ipIsTrusted() && exemptIps().has(normalizeIp(ip));

// Optional listener notified when security data changes (e.g. admin snapshot cache).
const securityListeners = new Set<() => void>();
export function onSecurityChanged(fn: () => void) {
  securityListeners.add(fn);
}
function notifySecurityChanged() {
  for (const fn of securityListeners) fn();
}

// ---------------------------------------------------------------- events

/** Records a security event for the administrator dashboard. Never throws. */
export async function securityEvent(ip: string, kind: string, detail?: string) {
  try {
    const cleanDetail = detail ? cleanText(detail, 300) : null;
    await db().from("security_events").insert({ ip: normalizeIp(ip), kind: cleanText(kind, 60), detail: cleanDetail });
    notifySecurityChanged();
  } catch {
    // Logging must never break the request.
  }
  // Housekeeping now and then, scheduled via after() for serverless safety.
  if (Math.random() < 0.01) {
    runInBackground(async () => {
      await db().rpc("prune_security_data");
    }, "prune-security");
  }
}

// ---------------------------------------------------------------- bans

const BAN_CACHE_MS = 30_000;
let activeBans: { map: Map<string, number>; at: number } | null = null;
let bansLoading: Promise<Map<string, number>> | null = null;

export function invalidateBanCache() {
  activeBans = null;
}

async function loadActiveBans(): Promise<Map<string, number>> {
  const now = Date.now();
  if (activeBans && now - activeBans.at < BAN_CACHE_MS) return activeBans.map;
  if (bansLoading) return bansLoading;
  const promise = (async () => {
    const { data, error } = await db().from("ip_bans").select("ip, banned_until").gt("banned_until", new Date().toISOString());
    if (error) {
      console.error("[ip-bans]", error.message);
      return activeBans?.map ?? new Map<string, number>();
    }
    const map = new Map<string, number>();
    for (const row of data ?? []) {
      map.set(normalizeIp(row.ip), new Date(row.banned_until).getTime());
    }
    activeBans = { map, at: Date.now() };
    return map;
  })();
  bansLoading = promise;
  promise.finally(() => {
    if (bansLoading === promise) bansLoading = null;
  });
  return promise;
}

export async function bannedUntil(rawIp: string): Promise<number> {
  const ip = normalizeIp(rawIp);
  if (isExempt(ip) || ip === "unknown") return 0;
  const map = await loadActiveBans();
  const until = map.get(ip) ?? 0;
  return until > Date.now() ? until : 0;
}

/** Throws 403 if the IP is banned. */
export async function assertNotBanned(ip: string) {
  const until = await bannedUntil(ip);
  if (until) {
    throw new HttpError(
      403,
      "Too many suspicious requests from your network. Please wait a few minutes or ask the Pixel Lab team.",
      undefined,
      Math.ceil((until - Date.now()) / 1000),
    );
  }
}

/** Bans an address; `who` is the participant the administrator banned (shown instead of the IP). */
export async function banIp(
  rawIp: string,
  minutes: number,
  reason: string,
  by: "system" | "admin",
  who?: { userId: string; label: string },
) {
  const ip = normalizeIp(rawIp);
  if (ip === "unknown" || (by === "system" && isExempt(ip))) return;
  const until = new Date(Date.now() + minutes * 60_000).toISOString();
  const cleanReason = cleanText(reason, 200) || "Blocked";
  await db()
    .from("ip_bans")
    .upsert(
      { ip, reason: cleanReason, banned_until: until, created_by: by, ...(who ? { user_id: who.userId, label: cleanText(who.label, 80) } : {}) },
      { onConflict: "ip" },
    );
  invalidateBanCache();
  notifySecurityChanged();
}

/** Lifts every address ban made for a participant. */
export async function unbanUser(userId: string) {
  const { data } = await db().from("ip_bans").delete().eq("user_id", userId).select("ip");
  for (const { ip } of data ?? []) {
    await db().from("rate_limits").delete().eq("key", `strike:${ip}`);
  }
  invalidateBanCache();
  notifySecurityChanged();
}

export async function unbanIp(rawIp: string) {
  const ip = normalizeIp(rawIp);
  await db().from("ip_bans").delete().eq("ip", ip);
  await db().from("rate_limits").delete().eq("key", `strike:${ip}`);
  invalidateBanCache();
  notifySecurityChanged();
}

// ---------------------------------------------------------------- limits

type Hit = { allowed: boolean; hits: number; retryAfter: number };

// Bounded in-memory fixed-window store for session-scoped rate limits (0 DB IO).
type MemWindow = { start: number; hits: number; windowMs: number };
const memLimits = new Map<string, MemWindow>();
const MAX_MEM_LIMITS = 20_000;
let lastMemSweep = 0;

function sweepMemLimits(now: number) {
  if (memLimits.size < 4_000 || now - lastMemSweep < 30_000) return;
  lastMemSweep = now;
  for (const [k, w] of memLimits) {
    if (now - w.start >= w.windowMs) memLimits.delete(k);
  }
}

export function hitMemory(key: string, max: number, windowSec: number, peek = false, now = Date.now()): Hit {
  const windowMs = windowSec * 1000;
  let w = memLimits.get(key);
  if (peek) {
    if (!w || now - w.start >= windowMs) return { allowed: true, hits: 0, retryAfter: 0 };
    return {
      allowed: w.hits < max,
      hits: w.hits,
      retryAfter: Math.max(0, Math.ceil((w.start + windowMs - now) / 1000)),
    };
  }
  if (!w || now - w.start >= windowMs) {
    if (!w && memLimits.size >= MAX_MEM_LIMITS) {
      const oldest = memLimits.keys().next().value;
      if (oldest !== undefined) memLimits.delete(oldest);
    }
    w = { start: now, hits: 0, windowMs };
    memLimits.set(key, w);
  }
  w.hits++;
  sweepMemLimits(now);
  return {
    allowed: w.hits <= max,
    hits: w.hits,
    retryAfter: Math.max(0, Math.ceil((w.start + windowMs - now) / 1000)),
  };
}

/** Clears in-memory session rate limits (used in tests or full resets). */
export function clearMemoryRateLimits() {
  memLimits.clear();
}

async function hitDb(key: string, max: number, windowSec: number, peek = false): Promise<Hit> {
  const { data, error } = await db().rpc("rate_limit_hit", {
    p_key: key,
    p_limit: max,
    p_window_seconds: windowSec,
    p_peek: peek,
  });
  // If the limiter itself fails, let the request through (availability first)
  // but keep a trace: the database also enforces every hard rule.
  if (error || !data?.[0]) {
    console.error("[rate-limit]", error?.message);
    return { allowed: true, hits: 0, retryAfter: 0 };
  }
  const row = data[0] as { o_allowed: boolean; o_hits: number; o_retry_after: number };
  return { allowed: row.o_allowed, hits: row.o_hits, retryAfter: row.o_retry_after };
}

/**
 * Repeated violations lead to a pause:
 *   - IP-scoped limits (registration, check-in, PINs): the IP is banned;
 *   - session-scoped limits: only that participant/team account is paused.
 *     Everyone at the venue shares one public IP, so one noisy participant
 *     must never get the whole room banned.
 */
const STRIKES = { max: 12, windowSec: 600, banMinutes: 15 };
const SESSION_PAUSE = { max: 12, windowSec: 900 };

async function strike(rawIp: string, reason: string) {
  const ip = normalizeIp(rawIp);
  // An untrusted IP may be someone else's, claimed to get them banned.
  if (isExempt(ip) || ip === "unknown" || !ipIsTrusted()) return;
  const s = await hitDb(`strike:${ip}`, STRIKES.max, STRIKES.windowSec);
  if (!s.allowed) {
    await banIp(ip, STRIKES.banMinutes, `Automatic: repeated abuse (${reason})`, "system");
    await securityEvent(ip, "ip-banned", `${STRIKES.banMinutes} min, after repeated: ${reason}`);
  }
}

export type Limit = { name: string; max: number; windowSec: number; scope: "ip" | "session" | "global" };

/**
 * Counts one request against `limit` for `subject` (an IP, a user/team id…).
 * Throws 429 when over the limit; the first refusal is logged and every
 * refusal counts as a strike against the IP (or pauses the participant).
 */
export async function enforce(limit: Limit, subject: string, ip: string, message = "Too many requests. Please wait a moment.") {
  if (isExempt(ip)) return;
  const pauseKey = `pause:${subject}`;
  let r: Hit;
  if (limit.scope === "session") {
    // Session-scoped limits stay in memory to avoid Postgres Disk IO on every
    // autosave, gallery read, vote, or dashboard poll.
    const paused = hitMemory(pauseKey, SESSION_PAUSE.max, SESSION_PAUSE.windowSec, true);
    if (!paused.allowed) {
      throw new HttpError(429, "Too many requests from this device. Please wait a few minutes.", undefined, paused.retryAfter || 60);
    }
    r = hitMemory(`${limit.name}:${subject}`, limit.max, limit.windowSec);
  } else {
    r = await hitDb(`${limit.name}:${subject}`, limit.max, limit.windowSec);
  }
  if (r.allowed) return;
  if (r.hits === limit.max + 1) await securityEvent(ip, "rate-limited", `${limit.name} (${limit.max}/${limit.windowSec}s)`);
  if (limit.scope === "session") {
    const p = hitMemory(pauseKey, SESSION_PAUSE.max, SESSION_PAUSE.windowSec);
    if (p.hits === SESSION_PAUSE.max) await securityEvent(ip, "session-paused", `${limit.name}: ${SESSION_PAUSE.windowSec / 60} min`);
  } else if (limit.scope === "ip") {
    await strike(ip, limit.name);
  }
  throw new HttpError(429, message, undefined, r.retryAfter || limit.windowSec);
}

/** Throws 429 if `subject` already used up `limit` (doesn't count a hit). */
export async function assertUnder(limit: Limit, subject: string, ip: string, message: string) {
  if (isExempt(ip)) return;
  const r = await hitDb(`${limit.name}:${subject}`, limit.max, limit.windowSec, true);
  if (!r.allowed) throw new HttpError(429, message, undefined, r.retryAfter || limit.windowSec);
}

/** Counts one use of `limit` without refusing anything (checked with assertUnder). */
export async function countHit(limit: Limit, subject: string) {
  await hitDb(`${limit.name}:${subject}`, limit.max, limit.windowSec);
}

/** Counts a failure (wrong PIN, unknown number…) against `limit`. */
export async function recordFailure(limit: Limit, subject: string, ip: string) {
  if (isExempt(ip)) return;
  const r = await hitDb(`${limit.name}:${subject}`, limit.max, limit.windowSec);
  if (r.hits === limit.max) {
    await securityEvent(ip, "lockout", `${limit.name}: ${limit.max} failures in ${limit.windowSec}s`);
    if (limit.scope === "ip") await strike(ip, limit.name);
  }
}

/** Logs a global anomaly alert without locking out legitimate team logins. */
export async function recordGlobalAlert(limit: Limit, subject: string, ip: string, eventKind: string) {
  if (isExempt(ip)) return;
  const r = await hitDb(`${limit.name}:${subject}`, limit.max, limit.windowSec);
  if (r.hits === limit.max) {
    await securityEvent(ip, eventKind, `${subject}: ${limit.max} failures in ${limit.windowSec}s`);
  }
}

// Limits per action (slower/stricter ceilings to protect database Disk IO).
// Many participants share the venue's Wi-Fi (one public IP behind NAT), so
// per-IP limits stay large enough for the room while per-session limits are tight.
export const LIMITS = {
  register: { name: "register:ip", max: 50, windowSec: 600, scope: "ip" },
  registerGlobal: { name: "register:all", max: 300, windowSec: 3600, scope: "global" },
  checkInFailures: { name: "checkin-fail:ip", max: 25, windowSec: 600, scope: "ip" },
  checkInIp: { name: "checkin:ip", max: 120, windowSec: 600, scope: "ip" },
  pinFailuresIp: { name: "pin-fail:ip", max: 6, windowSec: 900, scope: "ip" },
  // Alert-only threshold (never globally locks out legitimate organizers/admin).
  pinFailuresRoleAlert: { name: "pin-fail:role", max: 25, windowSec: 3600, scope: "global" },
  // Public feedback form: the whole room may send it at the end, from one IP.
  feedback: { name: "feedback:ip", max: 30, windowSec: 600, scope: "ip" },
  feedbackGlobal: { name: "feedback:all", max: 200, windowSec: 3600, scope: "global" },
  profile: { name: "profile:session", max: 12, windowSec: 60, scope: "session" },
  draft: { name: "draft:session", max: 10, windowSec: 60, scope: "session" },
  submit: { name: "submit:session", max: 5, windowSec: 60, scope: "session" },
  vote: { name: "vote:session", max: 8, windowSec: 60, scope: "session" },
  gallery: { name: "gallery:session", max: 15, windowSec: 60, scope: "session" },
  host: { name: "host:session", max: 120, windowSec: 60, scope: "session" },
  admin: { name: "admin:session", max: 120, windowSec: 60, scope: "session" },
} satisfies Record<string, Limit>;
