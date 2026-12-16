// Participant and team sessions. The browser holds a random token in an
// httpOnly cookie; the database only stores its SHA-256 hash.
import "server-only";
import type { NextRequest, NextResponse } from "next/server";
import type { TeamRole } from "@/lib/api-types";
import { check, db, hashToken, HttpError, isHttps, newToken } from "./core";
import { currentEventId } from "./event";

const PARTICIPANT = "pl_sid";
const TEAM = "pl_team";
const PARTICIPANT_TTL_S = 3 * 24 * 3600;
const TEAM_TTL_S = 12 * 3600;
// The administrator stays signed in until they sign out (or the admin PIN
// changes): 400 days is the longest a browser keeps a cookie.
const ADMIN_TTL_S = 400 * 24 * 3600;
const TOKEN_RE = /^[A-Za-z0-9_-]{43}$/;

/** `__Host-` cookies are bound to this exact origin (needs HTTPS). */
const cookieName = (base: string, secure: boolean) => (secure ? `__Host-${base}` : base);

function readToken(req: NextRequest, base: string): string | null {
  // Check __Host- first, then non-prefixed; ignore empty/invalid values so an
  // empty __Host- cookie cannot shadow a valid fallback cookie.
  for (const name of [`__Host-${base}`, base]) {
    const v = req.cookies.get(name)?.value;
    if (v && TOKEN_RE.test(v)) return v;
  }
  return null;
}

function setCookie(res: NextResponse, req: NextRequest, base: string, token: string, maxAge: number) {
  const secure = isHttps(req);
  res.cookies.set(cookieName(base, secure), token, {
    httpOnly: true,
    secure,
    sameSite: "lax",
    path: "/",
    maxAge,
    priority: "high",
  });
}

function clearCookie(res: NextResponse, req: NextRequest, base: string) {
  const secure = isHttps(req);
  // Clear both variants (when HTTPS) so no stale cookie survives protocol changes.
  if (secure) {
    res.cookies.set(`__Host-${base}`, "", { httpOnly: true, secure: true, sameSite: "lax", path: "/", maxAge: 0 });
  }
  res.cookies.set(base, "", { httpOnly: true, secure, sameSite: "lax", path: "/", maxAge: 0 });
}

// ---------------------------------------------------------------- participants

export type ParticipantRow = {
  id: string;
  session_code: string;
  pseudonym: string | null;
  category_id: string | null;
  draft_cleared_at: number;
  event_id: string;
  registration_id: string;
};

export type ParticipantSession = { sessionId: string; tokenHash: string; user: ParticipantRow };

// Short-lived in-memory session caches cut repeated DB joins on every poll/save.
// Invalidated immediately whenever a session is opened/closed or a user is edited/blocked.
const PARTICIPANT_SESSION_TTL_MS = 10_000;
const MAX_PARTICIPANT_CACHE = 2_000;
const participantSessionCache = new Map<string, { session: ParticipantSession; expiresAt: number; cachedAt: number }>();

export function invalidateParticipantSessions(userId?: string) {
  if (!userId) {
    participantSessionCache.clear();
    return;
  }
  for (const [k, v] of participantSessionCache) {
    if (v.session.user.id === userId) participantSessionCache.delete(k);
  }
}

/** The signed-in participant, or null (no cookie, revoked, expired, blocked, wrong event). */
export async function readParticipant(req: NextRequest): Promise<ParticipantSession | null> {
  const token = readToken(req, PARTICIPANT);
  if (!token) return null;
  const tokenHash = hashToken(token);
  const now = Date.now();
  const cached = participantSessionCache.get(tokenHash);
  if (cached && now - cached.cachedAt < PARTICIPANT_SESSION_TTL_MS && cached.expiresAt > now) {
    return cached.session;
  }
  const [res, eventId] = await Promise.all([
    db()
      .from("sessions")
      .select(
        "id, status, expires_at, event_id, user:users!inner(id, session_code, pseudonym, category_id, draft_cleared_at, event_id, registration_id, registration:registrations!inner(blocked))",
      )
      .eq("session_token", tokenHash)
      .maybeSingle(),
    currentEventId(),
  ]);
  const { data } = check(res, "read session");
  const expiresAt = data ? new Date(data.expires_at).getTime() : 0;
  if (!data || data.status !== "active" || expiresAt < Date.now()) {
    participantSessionCache.delete(tokenHash);
    return null;
  }
  const user = data.user as unknown as ParticipantRow & { registration: { blocked: boolean } };
  if (user.registration.blocked || user.event_id !== eventId || data.event_id !== eventId) {
    participantSessionCache.delete(tokenHash);
    return null;
  }
  const { registration: _omit, ...row } = user;
  void _omit;
  const session: ParticipantSession = {
    sessionId: data.id,
    tokenHash,
    user: { ...row, draft_cleared_at: Number(row.draft_cleared_at) },
  };
  if (participantSessionCache.size >= MAX_PARTICIPANT_CACHE) {
    const oldest = participantSessionCache.keys().next().value;
    if (oldest !== undefined) participantSessionCache.delete(oldest);
  }
  participantSessionCache.set(tokenHash, { session, expiresAt, cachedAt: Date.now() });
  return session;
}

export async function requireParticipant(req: NextRequest): Promise<ParticipantSession> {
  const s = await readParticipant(req);
  if (!s) throw new HttpError(401, "Your session has ended. Please check in again with your phone number.");
  return s;
}

export async function openParticipantSession(
  req: NextRequest,
  res: NextResponse,
  user: { id: string; event_id: string },
  ip: string,
) {
  // Revoke any previous participant token presented by this browser.
  const prev = readToken(req, PARTICIPANT);
  if (prev) {
    const prevHash = hashToken(prev);
    participantSessionCache.delete(prevHash);
    await db().from("sessions").update({ status: "closed" }).eq("session_token", prevHash);
  }
  const token = newToken();
  check(
    await db()
      .from("sessions")
      .insert({
        user_id: user.id,
        event_id: user.event_id,
        session_token: hashToken(token),
        expires_at: new Date(Date.now() + PARTICIPANT_TTL_S * 1000).toISOString(),
        ip,
        user_agent: (req.headers.get("user-agent") ?? "").slice(0, 300),
      }),
    "open session",
  );
  setCookie(res, req, PARTICIPANT, token, PARTICIPANT_TTL_S);
}

export async function closeParticipantSession(req: NextRequest, res: NextResponse) {
  const token = readToken(req, PARTICIPANT);
  if (token) {
    const hash = hashToken(token);
    participantSessionCache.delete(hash);
    await db().from("sessions").update({ status: "closed" }).eq("session_token", hash);
  }
  clearCookie(res, req, PARTICIPANT);
}

/** Token hash of the participant cookie, without a database lookup. */
export function participantTokenHash(req: NextRequest): string | null {
  const token = readToken(req, PARTICIPANT);
  return token ? hashToken(token) : null;
}

// ---------------------------------------------------------------- team

export type TeamSession = { id: string; role: TeamRole; tokenHash: string };

const TEAM_SESSION_TTL_MS = 15_000;
const MAX_TEAM_CACHE = 200;
const teamSessionCache = new Map<string, { session: TeamSession; expiresAt: number; cachedAt: number }>();

export function invalidateTeamSessions() {
  teamSessionCache.clear();
}

export async function readTeam(req: NextRequest): Promise<TeamSession | null> {
  const token = readToken(req, TEAM);
  if (!token) return null;
  const tokenHash = hashToken(token);
  const now = Date.now();
  const cached = teamSessionCache.get(tokenHash);
  if (cached && now - cached.cachedAt < TEAM_SESSION_TTL_MS && cached.expiresAt > now) {
    return cached.session;
  }
  const [sessionRes, settingsRes] = await Promise.all([
    db().from("team_sessions").select("id, role, host_epoch, expires_at, revoked_at").eq("token_hash", tokenHash).maybeSingle(),
    db().from("app_settings").select("host_epoch").eq("id", true).maybeSingle(),
  ]);
  const { data: s } = check(sessionRes, "read team session");
  const { data: settings } = check(settingsRes, "read team settings");
  const expiresAt = s ? new Date(s.expires_at).getTime() : 0;
  if (!s || s.revoked_at || expiresAt < Date.now()) {
    teamSessionCache.delete(tokenHash);
    return null;
  }
  if (s.role === "host" && s.host_epoch !== settings?.host_epoch) {
    teamSessionCache.delete(tokenHash);
    return null;
  }
  const session: TeamSession = { id: s.id, role: s.role as TeamRole, tokenHash };
  if (teamSessionCache.size >= MAX_TEAM_CACHE) {
    const oldest = teamSessionCache.keys().next().value;
    if (oldest !== undefined) teamSessionCache.delete(oldest);
  }
  teamSessionCache.set(tokenHash, { session, expiresAt, cachedAt: Date.now() });
  return session;
}

/** Host powers: hosts and the administrator. */
export async function requireHost(req: NextRequest): Promise<TeamSession> {
  const s = await readTeam(req);
  if (!s) throw new HttpError(401, "Organizers only. Please sign in again.");
  return s;
}

export async function requireAdmin(req: NextRequest): Promise<TeamSession> {
  const s = await readTeam(req);
  if (!s || s.role !== "admin") throw new HttpError(401, "Administrators only. Please sign in again.");
  return s;
}

export async function openTeamSession(req: NextRequest, res: NextResponse, role: TeamRole, ip: string) {
  // Revoke any previous team session presented by this browser so re-sign-in
  // doesn't leak active tokens or inflate host session counts.
  const prev = readToken(req, TEAM);
  if (prev) {
    const prevHash = hashToken(prev);
    teamSessionCache.delete(prevHash);
    await db().from("team_sessions").update({ revoked_at: new Date().toISOString() }).eq("token_hash", prevHash);
  }
  const token = newToken();
  const ttl = role === "admin" ? ADMIN_TTL_S : TEAM_TTL_S;
  const { data: settings } = check(await db().from("app_settings").select("host_epoch").eq("id", true).single(), "read host epoch");
  check(
    await db()
      .from("team_sessions")
      .insert({
        role,
        token_hash: hashToken(token),
        host_epoch: settings.host_epoch,
        ip,
        user_agent: (req.headers.get("user-agent") ?? "").slice(0, 300),
        expires_at: new Date(Date.now() + ttl * 1000).toISOString(),
      }),
    "open team session",
  );
  setCookie(res, req, TEAM, token, ttl);
}

export async function closeTeamSession(req: NextRequest, res: NextResponse) {
  const token = readToken(req, TEAM);
  if (token) {
    const hash = hashToken(token);
    teamSessionCache.delete(hash);
    await db().from("team_sessions").update({ revoked_at: new Date().toISOString() }).eq("token_hash", hash);
  }
  clearCookie(res, req, TEAM);
}
