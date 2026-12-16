"use client";
// ============================================================================
// PIXEL LAB — browser client of the backend (/api/*)
//
// Every screen talks to the server only through the functions exported here.
// The server owns every rule and every check (roles, sessions, open / closed
// switches, validation, rate limits); the browser validates the same rules
// first (lib/validate.ts, lib/rules.ts) only to answer instantly.
//
// Sessions are httpOnly cookies set by the server: nothing secret is stored
// in the browser. The only local storage left is the offline copy of the
// drawing (components/studio/local-draft.ts) and the editor preferences.
//
// Roles:
//   - participant: registered phone number → studio, gallery, vote
//   - host (organizer / speaker): PIN → event controls and speaker guide
//   - administrator: PIN → everything (data, moderation, settings, host powers)
// ============================================================================
import type {
  AdminAction,
  AdminActions,
  AdminSnapshot,
  ApiErrorBody,
  BanUserResult,
  FeedbackBody,
  FeedbackItem,
  LiveResponse,
  Me,
  Overview,
  PlatformPatch,
  StatePatch,
  TeamRole,
} from "./api-types";
import type { CategoryId, Draft, EventState, GalleryResponse, ParticipantView, PixelDoc } from "./types";
import type { FieldErrors } from "./validate";

export type {
  AdminParticipant,
  AdminRegistration,
  AdminSnapshot,
  AdminSubmission,
  AuditEntry,
  BanUserResult,
  FeedbackBody,
  FeedbackItem,
  Me,
  Overview,
  PlatformPatch,
  SecurityBan,
  SecurityEvent,
  StatePatch,
  TeamRole,
} from "./api-types";

// The prototype kept everything (phone numbers included) in localStorage:
// wipe what it left behind in this browser.
if (typeof window !== "undefined") {
  try {
    for (const k of ["pixellab:mock-db", "pixellab:session", "pixellab:organizer", "pixellab:admin", "pixellab:presence"]) {
      localStorage.removeItem(k);
    }
  } catch {
    // Storage disabled: nothing to clean.
  }
}

export class ApiError extends Error {
  constructor(
    message: string,
    /** HTTP status; 0 when the server could not be reached. */
    public status: number,
    public fields?: FieldErrors,
    /** Seconds to wait before retrying (rate limits). */
    public retryAfter?: number,
  ) {
    super(message);
  }
}

const FALLBACK: Record<number, string> = {
  400: "Some fields need attention.",
  401: "Please sign in again.",
  403: "This action is not allowed.",
  404: "Not found.",
  409: "This is not possible right now.",
  413: "This is too large to send.",
  429: "Too many requests. Please slow down.",
  503: "The studio is paused for a moment.",
};

type Options = { signal?: AbortSignal; keepalive?: boolean };

async function request<T>(method: string, path: string, body?: unknown, opts: Options = {}): Promise<T> {
  if (typeof navigator !== "undefined" && navigator.onLine === false) {
    throw new ApiError("You're offline. Check the Wi-Fi.", 0);
  }
  let res: Response;
  try {
    res = await fetch(path, {
      method,
      headers: body === undefined ? { Accept: "application/json" } : { Accept: "application/json", "Content-Type": "application/json" },
      body: body === undefined ? undefined : typeof body === "string" ? body : JSON.stringify(body),
      credentials: "same-origin",
      cache: "no-store",
      signal: opts.signal,
      keepalive: opts.keepalive,
    });
  } catch (err) {
    if (err instanceof DOMException && err.name === "AbortError") throw err;
    throw new ApiError("Can't reach the server. Check the Wi-Fi and try again.", 0);
  }
  const text = await res.text().catch(() => "");
  let data: unknown = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = null;
  }
  if (!res.ok) {
    const e = (data ?? {}) as Partial<ApiErrorBody>;
    const retryAfter = e.retryAfter ?? (Number(res.headers.get("Retry-After")) || undefined);
    throw new ApiError(
      typeof e.error === "string" ? e.error : (FALLBACK[res.status] ?? "Something went wrong. Please try again."),
      res.status,
      e.fields,
      retryAfter,
    );
  }
  return data as T;
}

// ---------------------------------------------------------------- registration

export async function register(body: Record<string, unknown>): Promise<{ firstName: string }> {
  return request("POST", "/api/register", body);
}

// ---------------------------------------------------------------- feedback

/** Public feedback form (/feedback): no account needed. */
export async function sendFeedback(body: FeedbackBody): Promise<void> {
  await request("POST", "/api/feedback", body);
}

// ---------------------------------------------------------------- participant

/** Only registered (and not blocked) phone numbers get in. */
export async function access(phone: string): Promise<ParticipantView> {
  return request("POST", "/api/access", { phone });
}

export async function signOut() {
  await request("DELETE", "/api/me").catch(() => undefined);
}

/** Returns null when nobody is signed in on this device (or the session was revoked). */
export async function getMe(): Promise<Me | null> {
  try {
    return await request<Me>("GET", "/api/me");
  } catch (err) {
    if (err instanceof ApiError && err.status === 401) return null;
    throw err;
  }
}

/** Lightweight session/profile/clear check (skips heavy draft & submission reads). */
export async function getMeLite(): Promise<Me | null> {
  try {
    return await request<Me>("GET", "/api/me?lite=1");
  } catch (err) {
    if (err instanceof ApiError && err.status === 401) return null;
    throw err;
  }
}

export async function updateProfile(patch: { pseudonym?: string; category?: CategoryId }): Promise<ParticipantView> {
  return request("PATCH", "/api/me", patch);
}

/** Autosave: the server keeps the newest copy (by `updatedAt`). */
export async function saveDraft(input: {
  doc: PixelDoc;
  updatedAt: number;
  before?: Draft["before"];
  layers?: Draft["layers"];
}): Promise<{ updatedAt: number }> {
  return request("PUT", "/api/draft", input);
}

/** Final submission (distinct from the autosave). */
export async function submit(
  title: string,
  doc: PixelDoc,
): Promise<{ id: string; number: number; title: string; submittedAt: string }> {
  const res = await request<{ id: string; number: number; title: string; submittedAt: string }>("POST", "/api/submission", {
    title,
    doc,
  });
  refreshLive();
  return res;
}

// ---------------------------------------------------------------- live state

type LiveListener = (state: EventState) => void;

const live = {
  state: null as EventState | null,
  listeners: new Set<LiveListener>(),
  timer: null as ReturnType<typeof setTimeout> | null,
  inflight: false,
  again: false,
  /** Server clock minus browser clock (ms), from the sample with the shortest round trip. */
  offset: 0,
  bestRtt: Infinity,
  failures: 0,
};

/** The server's clock: challenge timers agree on every device. */
export function serverNow(): number {
  // Whole milliseconds: timestamps sent to the server must be integers.
  return Math.round(Date.now() + live.offset);
}

function publish(state: EventState) {
  // Versions only grow: ignore an older answer that arrives late.
  if (live.state && state.version < live.state.version) return;
  if (live.state && state.version === live.state.version) return;
  live.state = state;
  for (const l of live.listeners) l(state);
}

function withJitter(baseMs: number): number {
  // ±10% jitter prevents all browsers in the room from polling in lockstep.
  return Math.round(baseMs * (0.9 + Math.random() * 0.2));
}

function pollDelay() {
  if (live.failures) return Math.min(30_000, 3_000 * 2 ** Math.min(live.failures, 4));
  if (typeof document !== "undefined" && document.hidden) return 20_000;
  // Poll every 3 s while the speaker guide is live, 5 s otherwise.
  return withJitter(live.state?.guide.active ? 3_000 : 5_000);
}

function schedule(ms = pollDelay()) {
  if (live.timer) clearTimeout(live.timer);
  live.timer = live.listeners.size ? setTimeout(() => void poll(), ms) : null;
}

async function poll() {
  if (live.inflight) {
    live.again = true;
    return;
  }
  live.inflight = true;
  const t0 = Date.now();
  try {
    const v = live.state ? `?v=${live.state.version}` : "";
    const res = await request<LiveResponse>("GET", `/api/live${v}`);
    const t1 = Date.now();
    const rtt = t1 - t0;
    if (rtt <= live.bestRtt * 1.5 + 20) {
      live.bestRtt = Math.min(live.bestRtt, rtt);
      live.offset = res.now - (t0 + t1) / 2;
    }
    live.failures = 0;
    if (!res.unchanged) publish(res.state);
  } catch {
    live.failures++;
  } finally {
    live.inflight = false;
  }
  if (live.again) {
    live.again = false;
    schedule(0);
  } else schedule();
}

/** Asks for the latest event state now (after an action). */
export function refreshLive() {
  if (live.listeners.size) schedule(0);
}

let lifecycleBound = false;
function bindLifecycle() {
  if (lifecycleBound || typeof window === "undefined") return;
  lifecycleBound = true;
  const wake = () => {
    if (!document.hidden) {
      live.failures = 0;
      refreshLive();
    }
  };
  document.addEventListener("visibilitychange", wake);
  window.addEventListener("focus", wake);
  window.addEventListener("online", wake);
}

/** Calls `onChange` with the event state now and whenever it changes. */
export function subscribeLive(onChange: LiveListener): () => void {
  bindLifecycle();
  live.listeners.add(onChange);
  if (live.state) onChange(live.state);
  if (live.listeners.size === 1 || !live.timer) schedule(0);
  return () => {
    live.listeners.delete(onChange);
    if (!live.listeners.size && live.timer) {
      clearTimeout(live.timer);
      live.timer = null;
    }
  };
}

// ---------------------------------------------------------------- gallery

/** `asTeam`: hosts and the administrator also see hidden artworks and unrevealed awards. */
export async function getGallery(asTeam = false): Promise<GalleryResponse> {
  return request("GET", asTeam ? "/api/gallery?as=team" : "/api/gallery");
}

export async function vote(submissionId: string): Promise<{ ok: true }> {
  const res = await request<{ ok: true }>("POST", "/api/vote", { submissionId });
  refreshLive();
  return res;
}

// ---------------------------------------------------------------- team (hosts, administrator)

/** The team role of this browser, or null. */
export async function getTeamRole(): Promise<TeamRole | null> {
  try {
    return (await request<{ role: TeamRole | null }>("GET", "/api/team/session")).role;
  } catch {
    return null;
  }
}

/** Hosts (organizer / speaker). The administrator has every host power too. */
export async function isOrganizerSignedIn(): Promise<boolean> {
  return (await getTeamRole()) !== null;
}

export async function isAdminSignedIn(): Promise<boolean> {
  return (await getTeamRole()) === "admin";
}

export async function organizerSignIn(pin: string) {
  await request("POST", "/api/team/session", { role: "host", pin });
}

export async function adminSignIn(pin: string) {
  await request("POST", "/api/team/session", { role: "admin", pin });
}

export async function organizerSignOut() {
  await request("DELETE", "/api/team/session").catch(() => undefined);
}

export const adminSignOut = organizerSignOut;

// Host controls are sent one at a time, in order. While one is on its way,
// the next ones are merged, so a streaming speaker guide never queues up.
const patches = {
  pending: null as StatePatch | null,
  waiters: [] as { resolve: (s: EventState) => void; reject: (e: unknown) => void }[],
  sending: false,
};

function mergePatch(a: StatePatch | null, b: StatePatch): StatePatch {
  if (!a) return { ...b };
  return {
    ...a,
    ...b,
    ...(a.challenge || b.challenge ? { challenge: { ...a.challenge, ...b.challenge } } : {}),
    ...(a.guide || b.guide ? { guide: { ...a.guide, ...b.guide } } : {}),
    ...(a.awards || b.awards ? { awards: { ...a.awards, ...b.awards } } : {}),
  };
}

async function pumpPatches() {
  if (patches.sending) return;
  patches.sending = true;
  while (patches.pending) {
    const body = patches.pending;
    const waiters = patches.waiters;
    patches.pending = null;
    patches.waiters = [];
    try {
      const state = await request<EventState>("PATCH", "/api/host/state", body);
      publish(state);
      for (const w of waiters) w.resolve(state);
    } catch (err) {
      for (const w of waiters) w.reject(err);
    }
  }
  patches.sending = false;
}

/** Every host control goes through here. */
export function patchState(patch: StatePatch): Promise<EventState> {
  return new Promise((resolve, reject) => {
    patches.pending = mergePatch(patches.pending, patch);
    patches.waiters.push({ resolve, reject });
    void pumpPatches();
  });
}

export async function getOverview(): Promise<Overview> {
  return request("GET", "/api/host/overview");
}

// =========================================================== administrator

/** Everything the administrator dashboard needs, in one read. */
export async function getAdminSnapshot(): Promise<AdminSnapshot> {
  return request("GET", "/api/admin/snapshot");
}

async function adminAction<A extends AdminAction>(action: A, body: AdminActions[A]): Promise<EventState | undefined> {
  const res = await request<{ ok?: boolean; state?: EventState }>("POST", `/api/admin/${action}`, body);
  if (res?.state) {
    publish(res.state);
    return res.state;
  }
  refreshLive();
  return undefined;
}

export const adminSaveRegistration = (id: string | null, body: Record<string, unknown>) =>
  adminAction("save-registration", { id, body });
export const adminDeleteRegistration = (id: string) => adminAction("delete-registration", { id });
export const adminSetBlocked = (registrationId: string, blocked: boolean) =>
  adminAction("set-blocked", { registrationId, blocked });
export const adminUpdateParticipant = (id: string, patch: { pseudonym?: string; category?: CategoryId | null }) =>
  adminAction("update-participant", { id, ...patch });
export const adminSignOutParticipant = (id: string) => adminAction("sign-out-participant", { id });
export const adminClearDraft = (id: string) => adminAction("clear-draft", { id });
export const adminDeleteParticipant = (id: string) => adminAction("delete-participant", { id });
export const adminUpdateSubmission = (id: string, patch: { title?: string; category?: CategoryId; hidden?: boolean }) =>
  adminAction("update-submission", { id, ...patch });
export const adminDeleteSubmission = (id: string) => adminAction("delete-submission", { id });
export const adminDeleteVote = (voterId: string) => adminAction("delete-vote", { voterId });
export const adminResetVotes = () => adminAction("reset-votes", {});
export const adminUpdatePlatform = (patch: PlatformPatch) => adminAction("update-platform", patch);
export const adminAnnounce = (text: string | null) => adminAction("announce", { text });
export const adminSetOrganizerPin = (pin: string) => adminAction("set-host-pin", { pin });
export const adminSetAdminPin = (currentPin: string, pin: string) => adminAction("set-admin-pin", { currentPin, pin });
export const adminSignOutHosts = () => adminAction("sign-out-hosts", {});
export const adminResetEvent = () => adminAction("reset-event", {});
export const adminResetAll = () => adminAction("reset-all", {});
export const adminClearLog = () => adminAction("clear-log", {});
export const adminUnbanIp = (ip: string) => adminAction("unban-ip", { ip });
/** Bans a participant by username: account blocked, and their network when nobody else uses it. */
export async function adminBanUser(participantId: string, minutes: number, reason?: string): Promise<BanUserResult> {
  const result = await request<BanUserResult>("POST", "/api/admin/ban-user", { participantId, minutes, reason } satisfies AdminActions["ban-user"]);
  refreshLive();
  return result;
}
export const adminUnbanUser = (participantId: string) => adminAction("unban-user", { participantId });
export const adminDeleteFeedback = (id: string) => adminAction("delete-feedback", { id });
export const adminClearFeedback = () => adminAction("clear-feedback", {});

/** Every feedback entry, newest first. Photos: feedbackPhotoUrl(). */
export async function getAdminFeedback(): Promise<FeedbackItem[]> {
  return (await request<{ items: FeedbackItem[] }>("GET", "/api/admin/feedback")).items;
}

/** URL of one feedback photo (n from 1), served to the administrator only. */
export const feedbackPhotoUrl = (id: string, n: number) => `/api/admin/feedback/${encodeURIComponent(id)}/${n}`;

/** The full backup as JSON text (also downloadable at /api/admin/export). */
export async function adminExport(): Promise<string> {
  const data = await request<unknown>("GET", "/api/admin/export");
  return JSON.stringify(data, null, 2);
}

/** Restores a backup made by adminExport (replaces the event's data). */
export async function adminImport(json: string): Promise<void> {
  let parsed: unknown;
  try {
    parsed = JSON.parse(json);
  } catch {
    throw new ApiError("This file is not valid JSON.", 400);
  }
  await request("POST", "/api/admin/import", parsed);
  refreshLive();
}
