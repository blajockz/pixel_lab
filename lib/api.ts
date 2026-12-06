"use client";
// ============================================================================
// PIXEL LAB — client data service (MOCK)
//
// Every screen talks to the "backend" only through the functions exported
// here. For now they are backed by localStorage in this browser, with a small
// artificial delay, so the whole frontend can be built and tested before the
// real backend exists. Tabs of the same browser stay in sync, which lets an
// organizer (host) or administrator tab drive participant tabs.
//
// Roles:
//   - participant: registered phone number → studio, gallery, vote
//   - host (organizer / speaker): PIN → event controls and speaker guide
//   - administrator: PIN → everything (data, moderation, settings, host powers)
//
// Limitation of the mock: data is only visible in this browser, and the PINs
// are checked in the browser. When the backend is ready, re-implement the
// exported functions with fetch()/Supabase calls and keep their signatures;
// the backend must enforce roles and every rule below on the server.
// ============================================================================
import type {
  Awards,
  CategoryId,
  ChallengeState,
  ConstraintId,
  Draft,
  EventState,
  GalleryEntry,
  GalleryResponse,
  GuideState,
  ParticipantView,
  PixelDoc,
  Registration,
  RegistrationInput,
  Submission,
} from "./types";
import { normalizePhone } from "./phone";
import { cleanText, parseRegistration, type FieldErrors } from "./validate";

export class ApiError extends Error {
  constructor(
    message: string,
    public status: number,
    public fields?: FieldErrors,
  ) {
    super(message);
  }
}

// ---------------------------------------------------------------- mock store

type ParticipantRecord = ParticipantView & {
  registrationId: string;
  /** Bumped to sign the participant out of every device. */
  epoch?: number;
  /** Timestamp of the last admin draft clear so older local copies don't restore it. */
  draftClearedAt?: number;
  createdAt?: string;
};

export type AuditEntry = { at: number; actor: "admin" | "host" | "system"; action: string };

type Settings = {
  /** Host (organizer / speaker) PIN, changeable by the administrator. */
  organizerPin: string;
  /** Bumped to sign every host out. */
  organizerEpoch: number;
};

type MockDB = {
  registrations: Registration[];
  participants: ParticipantRecord[];
  drafts: Record<string, Draft>;
  submissions: Submission[];
  votes: Record<string, string>;
  nextSubmissionNumber: number;
  state: EventState;
  settings: Settings;
  audit: AuditEntry[];
};

const DB_KEY = "pixellab:mock-db";
const SESSION_KEY = "pixellab:session";
const ORGANIZER_KEY = "pixellab:organizer";
const ADMIN_KEY = "pixellab:admin";
const PRESENCE_KEY = "pixellab:presence";

/** Default host PIN (the administrator can change it). */
export const DEFAULT_ORGANIZER_PIN = "945610";
/** Administrator PIN (mock: checked in the browser until the backend exists). */
const ADMIN_PIN = "561789";

const ALL_CATEGORIES: CategoryId[] = ["objects", "characters", "moroccan"];
const DEFAULT_MAINTENANCE = "The studio is paused for a moment. Please wait for the team's instructions.";

export function initialState(): EventState {
  return {
    // Starts from a timestamp so a reset never reuses an older version number.
    version: Date.now(),
    challenge: { status: "not-started", startedAt: null, durationMin: 40 },
    constraint: null,
    submissionsOpen: false,
    galleryOpen: false,
    votingOpen: false,
    guide: { active: false, color: "cyan", opacity: 0.3, doc: null },
    awards: { bestPixelArt: null, mostCreative: null, revealed: false },
    announcement: null,
    maintenance: { on: false, message: DEFAULT_MAINTENANCE },
    categories: ALL_CATEGORIES,
    registrationOpen: true,
    checkInOpen: true,
  };
}

const defaultSettings = (): Settings => ({ organizerPin: DEFAULT_ORGANIZER_PIN, organizerEpoch: 0 });

function emptyDB(): MockDB {
  return {
    registrations: [],
    participants: [],
    drafts: {},
    submissions: [],
    votes: {},
    nextSubmissionNumber: 1,
    state: initialState(),
    settings: defaultSettings(),
    audit: [],
  };
}

function load(): MockDB {
  try {
    const raw = localStorage.getItem(DB_KEY);
    if (!raw) {
      const db = emptyDB();
      localStorage.setItem(DB_KEY, JSON.stringify(db));
      return db;
    }
    const parsed = JSON.parse(raw) as Partial<MockDB>;
    const base = emptyDB();
    return {
      ...base,
      ...parsed,
      state: { ...base.state, ...parsed.state },
      settings: { ...base.settings, ...parsed.settings },
      audit: parsed.audit ?? [],
    };
  } catch {
    return emptyDB();
  }
}

/** Same-tab listeners (BroadcastChannel and storage events skip the sender). */
const localBus = new EventTarget();

function notify() {
  channel()?.postMessage("changed");
  localBus.dispatchEvent(new Event("changed"));
}

function save(db: MockDB) {
  localStorage.setItem(DB_KEY, JSON.stringify(db));
  notify();
}

function mutate<T>(fn: (db: MockDB) => T): T {
  const db = load();
  const result = fn(db);
  save(db);
  return result;
}

/** Records an action in the activity log (kept to the last 400 entries). */
function log(db: MockDB, actor: AuditEntry["actor"], action: string) {
  db.audit.push({ at: Date.now(), actor, action });
  if (db.audit.length > 400) db.audit.splice(0, db.audit.length - 400);
}

/** Marks a change of the live state so every open page refreshes. */
function bump(db: MockDB) {
  db.state.version++;
}

/** Simulated network round-trip. */
function delay(ms = 220) {
  return new Promise((r) => setTimeout(r, ms));
}

/** The mock pretends to be unreachable when the browser is offline. */
function assertOnline() {
  if (typeof navigator !== "undefined" && !navigator.onLine) throw new ApiError("Offline", 0);
}

let bc: BroadcastChannel | null | undefined;
function channel() {
  if (bc === undefined) bc = typeof BroadcastChannel !== "undefined" ? new BroadcastChannel("pixellab") : null;
  return bc;
}

function uid() {
  return crypto.randomUUID();
}

function sessionCode(existing: Set<string>) {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  for (;;) {
    const bytes = crypto.getRandomValues(new Uint8Array(4));
    const code = "PL-" + [...bytes].map((b) => alphabet[b % alphabet.length]).join("");
    if (!existing.has(code)) return code;
  }
}

const view = (p: ParticipantRecord): ParticipantView => ({
  id: p.id,
  sessionCode: p.sessionCode,
  pseudonym: p.pseudonym,
  category: p.category,
});

/** The participant signed in on this device, if the session is still valid. */
function currentParticipant(db: MockDB): ParticipantRecord | null {
  const raw = localStorage.getItem(SESSION_KEY);
  if (!raw) return null;
  let id = raw;
  let epoch = 0;
  try {
    const parsed = JSON.parse(raw) as { id: string; epoch: number };
    if (parsed && typeof parsed.id === "string") ({ id, epoch } = parsed);
  } catch {
    // Older sessions stored the bare id.
  }
  const p = db.participants.find((x) => x.id === id);
  if (!p || (p.epoch ?? 0) !== epoch) return null;
  const reg = db.registrations.find((r) => r.id === p.registrationId);
  if (!reg || reg.blocked) return null;
  return p;
}

function currentId(): string | null {
  return currentParticipant(load())?.id ?? null;
}

function requireParticipant(db: MockDB): ParticipantRecord {
  const p = currentParticipant(db);
  if (!p) throw new ApiError("Not signed in.", 401);
  return p;
}

function assertNotPaused(db: MockDB) {
  if (db.state.maintenance.on) throw new ApiError(db.state.maintenance.message || DEFAULT_MAINTENANCE, 503);
}

// ---------------------------------------------------------------- roles

export function isAdminSignedIn() {
  return localStorage.getItem(ADMIN_KEY) === "1";
}

/** Hosts (organizer / speaker). The administrator has every host power too. */
export function isOrganizerSignedIn() {
  if (isAdminSignedIn()) return true;
  const raw = localStorage.getItem(ORGANIZER_KEY);
  return !!raw && raw === `org:${load().settings.organizerEpoch}`;
}

function requireOrganizer() {
  if (!isOrganizerSignedIn()) throw new ApiError("Organizers only.", 401);
}

function requireAdmin() {
  if (!isAdminSignedIn()) throw new ApiError("Administrators only.", 401);
}

const actor = (): AuditEntry["actor"] => (isAdminSignedIn() ? "admin" : "host");

// ---------------------------------------------------------------- registration

export async function register(body: Record<string, unknown>): Promise<{ firstName: string }> {
  await delay();
  const { value, errors } = parseRegistration(body);
  if (!value) throw new ApiError("Some fields need attention.", 400, errors);
  return mutate((db) => {
    if (!db.state.registrationOpen) throw new ApiError("Registration is closed for now. Please see the team.", 403);
    if (db.registrations.some((r) => r.phone === value.phone)) {
      throw new ApiError("This phone number is already registered.", 409, {
        phone: "This phone number is already registered.",
      });
    }
    const reg: Registration = { ...(value as RegistrationInput), id: uid(), createdAt: new Date().toISOString() };
    db.registrations.push(reg);
    log(db, "system", `New registration: ${reg.fullName}`);
    return { firstName: reg.fullName.split(" ")[0] };
  });
}

// ---------------------------------------------------------------- access

/** Only registered (and not blocked) phone numbers get in. */
export async function access(phone: string): Promise<ParticipantView> {
  await delay(450);
  const normalized = normalizePhone(phone);
  if (!normalized) throw new ApiError("Enter a valid phone number, e.g. 06 12 34 56 78.", 400);
  return mutate((db) => {
    assertNotPaused(db);
    if (!db.state.checkInOpen) throw new ApiError("Check-in is closed for now. Please wait for the team.", 403);
    const reg = db.registrations.find((r) => r.phone === normalized);
    if (!reg) throw new ApiError("This number is not registered. Please see the welcome desk to register.", 404);
    if (reg.blocked) throw new ApiError("This number can't enter Pixel Lab. Please see the team.", 403);
    let p = db.participants.find((x) => x.registrationId === reg.id);
    if (!p) {
      p = {
        id: uid(),
        sessionCode: sessionCode(new Set(db.participants.map((x) => x.sessionCode))),
        registrationId: reg.id,
        pseudonym: null,
        category: null,
        epoch: 0,
        createdAt: new Date().toISOString(),
      };
      db.participants.push(p);
      log(db, "system", `Check-in: ${reg.fullName} (${p.sessionCode})`);
    }
    localStorage.setItem(SESSION_KEY, JSON.stringify({ id: p.id, epoch: p.epoch ?? 0 }));
    return view(p);
  });
}

export async function signOut() {
  localStorage.removeItem(SESSION_KEY);
}

export type Me = {
  participant: ParticipantView;
  draft: Draft | null;
  submission: { id: string; number: number; title: string; submittedAt: string } | null;
};

/** Returns null when nobody is signed in on this device (or the session was revoked). */
export async function getMe(): Promise<Me | null> {
  await delay(120);
  const db = load();
  const p = currentParticipant(db);
  if (!p) return null;
  const sub = db.submissions.find((s) => s.participantId === p.id);
  return {
    participant: view(p),
    draft: db.drafts[p.id] ?? null,
    submission: sub ? { id: sub.id, number: sub.number, title: sub.title, submittedAt: sub.submittedAt } : null,
  };
}

export async function updateProfile(patch: { pseudonym?: string; category?: CategoryId }): Promise<ParticipantView> {
  await delay();
  return mutate((db) => {
    const p = requireParticipant(db);
    assertNotPaused(db);
    if (patch.pseudonym !== undefined) {
      const pseudonym = cleanText(patch.pseudonym, 20);
      if (pseudonym.length < 2) throw new ApiError("Your pseudonym needs at least 2 characters.", 400);
      p.pseudonym = pseudonym;
    }
    if (patch.category !== undefined) {
      if (!db.state.categories.includes(patch.category)) throw new ApiError("This category is not available.", 403);
      p.category = patch.category;
    }
    const sub = db.submissions.find((s) => s.participantId === p.id);
    if (sub) {
      if (p.pseudonym) sub.pseudonym = p.pseudonym;
      if (p.category) sub.category = p.category;
      bump(db);
    }
    return view(p);
  });
}

// ---------------------------------------------------------------- drafts

export async function saveDraft(input: {
  doc: PixelDoc;
  updatedAt: number;
  before?: Draft["before"];
  layers?: Draft["layers"];
}): Promise<{ updatedAt: number }> {
  await delay(260);
  assertOnline();
  return mutate((db) => {
    const p = requireParticipant(db);
    if (p.draftClearedAt && input.updatedAt < p.draftClearedAt) {
      return { updatedAt: p.draftClearedAt };
    }
    const current = db.drafts[p.id];
    const next: Draft = current ? { ...current } : { doc: input.doc, updatedAt: 0, before: null };
    if (input.updatedAt >= next.updatedAt) {
      next.doc = input.doc;
      next.updatedAt = input.updatedAt;
      next.layers = input.layers ?? null;
    }
    if (input.before && input.before.announcementId !== next.before?.announcementId) next.before = input.before;
    db.drafts[p.id] = next;
    return { updatedAt: next.updatedAt };
  });
}

export async function submit(title: string, doc: PixelDoc) {
  await delay(500);
  assertOnline();
  return mutate((db) => {
    const p = requireParticipant(db);
    assertNotPaused(db);
    if (!db.state.submissionsOpen) throw new ApiError("Submissions are closed for now.", 409);
    if (!p.pseudonym || !p.category) throw new ApiError("Choose a pseudonym and a category first.", 400);
    const clean = cleanText(title, 40);
    if (clean.length < 2) throw new ApiError("Give your artwork a title (2 characters or more).", 400);
    if (doc.data.every((k) => k === 0)) throw new ApiError("Your canvas is empty.", 400);
    const draft = db.drafts[p.id];
    const constraint = db.state.constraint;
    // An empty canvas at announcement time means there is nothing to compare.
    const snapshot =
      constraint && draft?.before?.announcementId === constraint.announcementId ? draft.before.doc : null;
    const before = snapshot && snapshot.data.some((k) => k > 0) ? snapshot : null;
    const now = new Date().toISOString();
    let sub = db.submissions.find((s) => s.participantId === p.id);
    if (sub) {
      Object.assign(sub, {
        title: clean,
        doc,
        before,
        pseudonym: p.pseudonym,
        category: p.category,
        constraintId: constraint?.id ?? null,
        submittedAt: now,
      });
    } else {
      sub = {
        id: uid(),
        participantId: p.id,
        number: db.nextSubmissionNumber++,
        title: clean,
        pseudonym: p.pseudonym,
        category: p.category,
        doc,
        before,
        constraintId: constraint?.id ?? null,
        submittedAt: now,
      };
      db.submissions.push(sub);
    }
    bump(db);
    log(db, "system", `Submission #${sub.number} “${sub.title}” by ${sub.pseudonym}`);
    return { id: sub.id, number: sub.number, title: sub.title, submittedAt: sub.submittedAt };
  });
}

// ---------------------------------------------------------------- live state

export function readLiveState(): EventState {
  return load().state;
}

/**
 * Calls `onChange` whenever the event state changes (host / admin actions).
 * The real backend will push this through a realtime channel.
 */
export function subscribeLive(onChange: (state: EventState) => void): () => void {
  let last = -1;
  const check = () => {
    const s = load().state;
    if (s.version !== last) {
      last = s.version;
      onChange(s);
    }
  };
  check();
  const ch = channel();
  const onMsg = () => check();
  ch?.addEventListener("message", onMsg);
  localBus.addEventListener("changed", onMsg);
  const onStorage = (e: StorageEvent) => e.key === DB_KEY && check();
  window.addEventListener("storage", onStorage);
  const heartbeat = setInterval(() => {
    const id = currentId();
    if (id) {
      try {
        const presence = JSON.parse(localStorage.getItem(PRESENCE_KEY) ?? "{}") as Record<string, number>;
        presence[id] = Date.now();
        localStorage.setItem(PRESENCE_KEY, JSON.stringify(presence));
      } catch {
        localStorage.setItem(PRESENCE_KEY, JSON.stringify({ [id]: Date.now() }));
      }
    }
    check();
  }, 2000);
  return () => {
    ch?.removeEventListener("message", onMsg);
    localBus.removeEventListener("changed", onMsg);
    window.removeEventListener("storage", onStorage);
    clearInterval(heartbeat);
  };
}

/** Calls `onChange` on any data change (admin dashboard). */
export function subscribeData(onChange: () => void): () => void {
  const ch = channel();
  const on = () => onChange();
  ch?.addEventListener("message", on);
  localBus.addEventListener("changed", on);
  const onStorage = (e: StorageEvent) => (e.key === DB_KEY || e.key === PRESENCE_KEY) && onChange();
  window.addEventListener("storage", onStorage);
  return () => {
    ch?.removeEventListener("message", on);
    localBus.removeEventListener("changed", on);
    window.removeEventListener("storage", onStorage);
  };
}

// ---------------------------------------------------------------- gallery

function tally(votes: Record<string, string>) {
  const m = new Map<string, number>();
  for (const sid of Object.values(votes)) m.set(sid, (m.get(sid) ?? 0) + 1);
  return m;
}

export async function getGallery(asOrganizer = false): Promise<GalleryResponse> {
  await delay(160);
  const db = load();
  const organizer = asOrganizer && isOrganizerSignedIn();
  const viewer = currentParticipant(db)?.id ?? null;
  if (!organizer && !viewer) throw new ApiError("Not signed in.", 401);
  if (!organizer) assertNotPaused(db);
  if (!db.state.galleryOpen && !organizer) throw new ApiError("The gallery is not open yet.", 409);
  const entries: GalleryEntry[] = [...db.submissions]
    // Hidden artworks (moderation) stay visible to hosts only.
    .filter((s) => organizer || !s.hidden)
    .sort((a, b) => a.number - b.number)
    .map((s) => ({
      id: s.id,
      number: s.number,
      title: s.title,
      pseudonym: s.pseudonym,
      category: s.category,
      doc: s.doc,
      before: s.before,
      constraintId: s.constraintId,
      mine: s.participantId === viewer,
    }));
  const counts = tally(db.votes);
  const max = Math.max(0, ...counts.values());
  const publicPrize = max > 0 ? [...counts.entries()].filter(([, n]) => n === max).map(([id]) => id) : [];
  const show = db.state.awards.revealed || organizer;
  return {
    entries,
    myVote: viewer ? (db.votes[viewer] ?? null) : null,
    votingOpen: db.state.votingOpen,
    awards: show
      ? { ...db.state.awards, publicPrize }
      : { bestPixelArt: null, mostCreative: null, revealed: false, publicPrize: [] },
  };
}

export async function vote(submissionId: string) {
  await delay();
  return mutate((db) => {
    const p = requireParticipant(db);
    assertNotPaused(db);
    if (!db.state.votingOpen) throw new ApiError("Voting is closed.", 409);
    const sub = db.submissions.find((s) => s.id === submissionId && !s.hidden);
    if (!sub) throw new ApiError("Unknown artwork.", 404);
    if (sub.participantId === p.id) throw new ApiError("You cannot vote for your own artwork.", 403);
    db.votes[p.id] = submissionId;
    if (db.state.awards.revealed) bump(db);
    return { myVote: submissionId };
  });
}

// ---------------------------------------------------------------- hosts

export async function organizerSignIn(pin: string) {
  await delay(400);
  const db = load();
  if (pin.trim() !== db.settings.organizerPin) throw new ApiError("Wrong PIN.", 401);
  localStorage.setItem(ORGANIZER_KEY, `org:${db.settings.organizerEpoch}`);
}

export function organizerSignOut() {
  localStorage.removeItem(ORGANIZER_KEY);
}

export type StatePatch = {
  challenge?: { action?: "start" | "end" | "reset"; durationMin?: number };
  /** Announcing a constraint (even the same one again) starts a new announcement. */
  constraint?: ConstraintId | null;
  submissionsOpen?: boolean;
  galleryOpen?: boolean;
  votingOpen?: boolean;
  guide?: Partial<GuideState>;
  awards?: Partial<Awards>;
};

const onOff = (v: boolean) => (v ? "opened" : "closed");

/** Every host control goes through here. Not delayed: the guide streams. */
export function patchState(patch: StatePatch): EventState {
  requireOrganizer();
  const who = actor();
  return mutate((db) => {
    const s = db.state;
    if (patch.challenge) {
      const c: Partial<ChallengeState> = {};
      if (patch.challenge.action === "start") Object.assign(c, { status: "running", startedAt: Date.now() });
      if (patch.challenge.action === "end") c.status = "ended";
      if (patch.challenge.action === "reset") Object.assign(c, { status: "not-started", startedAt: null });
      if (patch.challenge.durationMin) c.durationMin = Math.min(120, Math.max(5, patch.challenge.durationMin));
      s.challenge = { ...s.challenge, ...c };
      if (patch.challenge.action) log(db, who, `Challenge ${patch.challenge.action === "start" ? `started (${s.challenge.durationMin} min)` : patch.challenge.action === "end" ? "ended" : "reset"}`);
      else if (patch.challenge.durationMin) log(db, who, `Challenge duration set to ${s.challenge.durationMin} min`);
    }
    if (patch.constraint !== undefined) {
      s.constraint = patch.constraint ? { id: patch.constraint, announcementId: uid(), announcedAt: Date.now() } : null;
      log(db, who, patch.constraint ? `Constraint announced: ${patch.constraint}` : "Constraint cleared");
    }
    if (patch.submissionsOpen !== undefined) {
      s.submissionsOpen = patch.submissionsOpen;
      log(db, who, `Submissions ${onOff(patch.submissionsOpen)}`);
    }
    if (patch.galleryOpen !== undefined) {
      s.galleryOpen = patch.galleryOpen;
      log(db, who, `Gallery ${onOff(patch.galleryOpen)}`);
    }
    if (patch.votingOpen !== undefined) {
      s.votingOpen = patch.votingOpen;
      log(db, who, `Public vote ${onOff(patch.votingOpen)}`);
    }
    if (patch.guide) {
      s.guide = { ...s.guide, ...patch.guide };
      // Drawing updates stream continuously: only log the settings.
      if (patch.guide.active !== undefined) log(db, who, `Speaker guide ${patch.guide.active ? "shown" : "hidden"}`);
      if (patch.guide.color) log(db, who, `Speaker guide colour: ${patch.guide.color}`);
      if (patch.guide.doc === null) log(db, who, "Speaker guide cleared");
    }
    if (patch.awards) {
      for (const key of ["bestPixelArt", "mostCreative"] as const) {
        const targetId = patch.awards[key];
        if (targetId) {
          const target = db.submissions.find((x) => x.id === targetId && !x.hidden);
          if (!target) throw new ApiError("Cannot award a hidden or missing artwork.", 400);
        }
      }
      s.awards = { ...s.awards, ...patch.awards };
      if (patch.awards.revealed !== undefined) log(db, who, `Results ${patch.awards.revealed ? "revealed" : "hidden"}`);
      if (patch.awards.bestPixelArt !== undefined) log(db, who, "Best pixel art award updated");
      if (patch.awards.mostCreative !== undefined) log(db, who, "Most creative award updated");
    }
    bump(db);
    return s;
  });
}

export type Overview = {
  registrations: number;
  participants: number;
  online: number;
  byCategory: Partial<Record<CategoryId, number>>;
  votesCast: number;
  submissions: (Omit<GalleryEntry, "mine"> & { submittedAt: string; votes: number; hidden: boolean })[];
};

function onlineIds(): Set<string> {
  try {
    const presence = JSON.parse(localStorage.getItem(PRESENCE_KEY) ?? "{}") as Record<string, number>;
    const now = Date.now();
    return new Set(Object.entries(presence).filter(([, t]) => now - t < 10_000).map(([id]) => id));
  } catch {
    return new Set();
  }
}

export async function getOverview(): Promise<Overview> {
  requireOrganizer();
  const db = load();
  const counts = tally(db.votes);
  const byCategory: Overview["byCategory"] = {};
  for (const p of db.participants) if (p.category) byCategory[p.category] = (byCategory[p.category] ?? 0) + 1;
  const online = onlineIds();
  return {
    registrations: db.registrations.length,
    participants: db.participants.length,
    online: [...online].filter((id) => db.participants.some((p) => p.id === id)).length,
    byCategory,
    votesCast: Object.keys(db.votes).length,
    submissions: [...db.submissions]
      .sort((a, b) => a.number - b.number)
      .map((s) => ({
        id: s.id,
        number: s.number,
        title: s.title,
        pseudonym: s.pseudonym,
        category: s.category,
        doc: s.doc,
        before: s.before,
        constraintId: s.constraintId,
        submittedAt: s.submittedAt,
        votes: counts.get(s.id) ?? 0,
        hidden: !!s.hidden,
      })),
  };
}

/** Clears all event data in this browser (host panel, for rehearsals). */
export function resetMockData() {
  requireOrganizer();
  const keep = load();
  localStorage.removeItem(PRESENCE_KEY);
  localStorage.removeItem(SESSION_KEY);
  // Keep the platform settings (PINs) and the activity log.
  const fresh = emptyDB();
  fresh.settings = keep.settings;
  fresh.audit = keep.audit;
  log(fresh, actor(), "All event data reset (rehearsal)");
  save(fresh);
}

// =========================================================== administrator

export async function adminSignIn(pin: string) {
  await delay(400);
  if (pin.trim() !== ADMIN_PIN) throw new ApiError("Wrong PIN.", 401);
  localStorage.setItem(ADMIN_KEY, "1");
  mutate((db) => log(db, "admin", "Administrator signed in"));
}

export function adminSignOut() {
  localStorage.removeItem(ADMIN_KEY);
}

export type AdminParticipant = ParticipantView & {
  registrationId: string;
  fullName: string;
  phone: string;
  blocked: boolean;
  online: boolean;
  createdAt: string | null;
  draft: { doc: PixelDoc; updatedAt: number; pixels: number; layers: number } | null;
  submissionNumber: number | null;
  votedFor: number | null;
};

export type AdminRegistration = Registration & { participantId: string | null; checkedIn: boolean };

export type AdminSubmission = Submission & { votes: number; fullName: string };

export type AdminSnapshot = {
  state: EventState;
  organizerPin: string;
  registrations: AdminRegistration[];
  participants: AdminParticipant[];
  submissions: AdminSubmission[];
  votes: { voterId: string; voter: string; submissionId: string; number: number | null; title: string }[];
  audit: AuditEntry[];
  online: number;
};

/** Everything the administrator dashboard needs, in one read. */
export function getAdminSnapshot(): AdminSnapshot {
  requireAdmin();
  const db = load();
  const online = onlineIds();
  const counts = tally(db.votes);
  const regById = new Map(db.registrations.map((r) => [r.id, r]));
  const subByParticipant = new Map(db.submissions.map((s) => [s.participantId, s]));
  const subById = new Map(db.submissions.map((s) => [s.id, s]));
  const pseudoOf = (pid: string) => db.participants.find((p) => p.id === pid)?.pseudonym ?? "—";
  return {
    state: db.state,
    organizerPin: db.settings.organizerPin,
    online: [...online].filter((id) => db.participants.some((p) => p.id === id)).length,
    registrations: db.registrations.map((r) => {
      const p = db.participants.find((x) => x.registrationId === r.id);
      return { ...r, participantId: p?.id ?? null, checkedIn: !!p };
    }),
    participants: db.participants.map((p) => {
      const reg = regById.get(p.registrationId);
      const d = db.drafts[p.id];
      const vote = db.votes[p.id];
      return {
        ...view(p),
        registrationId: p.registrationId,
        fullName: reg?.fullName ?? "(deleted registration)",
        phone: reg?.phone ?? "",
        blocked: !!reg?.blocked,
        online: online.has(p.id),
        createdAt: p.createdAt ?? null,
        draft: d
          ? { doc: d.doc, updatedAt: d.updatedAt, pixels: d.doc.data.filter((k) => k > 0).length, layers: d.layers?.length ?? 1 }
          : null,
        submissionNumber: subByParticipant.get(p.id)?.number ?? null,
        votedFor: vote ? (subById.get(vote)?.number ?? null) : null,
      };
    }),
    submissions: [...db.submissions]
      .sort((a, b) => a.number - b.number)
      .map((s) => {
        const p = db.participants.find((x) => x.id === s.participantId);
        return { ...s, votes: counts.get(s.id) ?? 0, fullName: (p && regById.get(p.registrationId)?.fullName) ?? "—" };
      }),
    votes: Object.entries(db.votes).map(([voterId, sid]) => {
      const s = subById.get(sid);
      return { voterId, voter: pseudoOf(voterId), submissionId: sid, number: s?.number ?? null, title: s?.title ?? "(deleted)" };
    }),
    audit: [...db.audit].reverse(),
  };
}

// ---------- registrations

export async function adminSaveRegistration(id: string | null, body: Record<string, unknown>) {
  requireAdmin();
  await delay(150);
  const { value, errors } = parseRegistration(body);
  if (!value) throw new ApiError("Some fields need attention.", 400, errors);
  return mutate((db) => {
    if (db.registrations.some((r) => r.phone === value.phone && r.id !== id)) {
      throw new ApiError("This phone number is already registered.", 409, { phone: "This phone number is already registered." });
    }
    if (id) {
      const reg = db.registrations.find((r) => r.id === id);
      if (!reg) throw new ApiError("Registration not found.", 404);
      Object.assign(reg, value);
      log(db, "admin", `Registration edited: ${reg.fullName}`);
    } else {
      const reg: Registration = { ...(value as RegistrationInput), id: uid(), createdAt: new Date().toISOString() };
      db.registrations.push(reg);
      log(db, "admin", `Registration added: ${reg.fullName}`);
    }
  });
}

/** Deletes a registration and everything linked to it (participant, drawing, artwork, votes). */
export function adminDeleteRegistration(id: string) {
  requireAdmin();
  mutate((db) => {
    const reg = db.registrations.find((r) => r.id === id);
    const p = db.participants.find((x) => x.registrationId === id);
    if (p) removeParticipant(db, p.id);
    db.registrations = db.registrations.filter((r) => r.id !== id);
    log(db, "admin", `Registration deleted: ${reg?.fullName ?? id}`);
  });
}

export function adminSetBlocked(registrationId: string, blocked: boolean) {
  requireAdmin();
  mutate((db) => {
    const reg = db.registrations.find((r) => r.id === registrationId);
    if (!reg) return;
    reg.blocked = blocked;
    bump(db);
    log(db, "admin", `${blocked ? "Blocked" : "Unblocked"}: ${reg.fullName}`);
  });
}

// ---------- participants

function removeParticipant(db: MockDB, pid: string) {
  const sub = db.submissions.find((s) => s.participantId === pid);
  if (sub) {
    db.submissions = db.submissions.filter((s) => s.id !== sub.id);
    for (const [voter, sid] of Object.entries(db.votes)) if (sid === sub.id) delete db.votes[voter];
    if (db.state.awards.bestPixelArt === sub.id) db.state.awards.bestPixelArt = null;
    if (db.state.awards.mostCreative === sub.id) db.state.awards.mostCreative = null;
  }
  delete db.votes[pid];
  delete db.drafts[pid];
  db.participants = db.participants.filter((p) => p.id !== pid);
  bump(db);
}

export function adminUpdateParticipant(id: string, patch: { pseudonym?: string; category?: CategoryId }) {
  requireAdmin();
  mutate((db) => {
    const p = db.participants.find((x) => x.id === id);
    if (!p) throw new ApiError("Participant not found.", 404);
    if (patch.pseudonym !== undefined) {
      const name = cleanText(patch.pseudonym, 20);
      if (name.length < 2) throw new ApiError("A pseudonym needs at least 2 characters.", 400);
      p.pseudonym = name;
    }
    if (patch.category !== undefined) p.category = patch.category;
    const sub = db.submissions.find((s) => s.participantId === id);
    if (sub) {
      if (p.pseudonym) sub.pseudonym = p.pseudonym;
      if (p.category) sub.category = p.category;
    }
    bump(db);
    log(db, "admin", `Participant edited: ${p.sessionCode}${patch.pseudonym ? ` → “${p.pseudonym}”` : ""}${patch.category ? ` → ${patch.category}` : ""}`);
  });
}

/** Signs a participant out of every device (they check in again with their number). */
export function adminSignOutParticipant(id: string) {
  requireAdmin();
  mutate((db) => {
    const p = db.participants.find((x) => x.id === id);
    if (!p) return;
    p.epoch = (p.epoch ?? 0) + 1;
    bump(db);
    log(db, "admin", `Signed out everywhere: ${p.pseudonym ?? p.sessionCode}`);
  });
}

export function adminClearDraft(id: string) {
  requireAdmin();
  mutate((db) => {
    const p = db.participants.find((x) => x.id === id);
    if (p) p.draftClearedAt = Date.now();
    delete db.drafts[id];
    try {
      localStorage.removeItem(`pixellab:draft:${id}`);
    } catch {
      // ignore
    }
    bump(db);
    log(db, "admin", `Drawing cleared: ${p?.pseudonym ?? p?.sessionCode ?? id}`);
  });
}

export function adminDeleteParticipant(id: string) {
  requireAdmin();
  mutate((db) => {
    const p = db.participants.find((x) => x.id === id);
    removeParticipant(db, id);
    log(db, "admin", `Participant deleted: ${p?.pseudonym ?? p?.sessionCode ?? id}`);
  });
}

// ---------- artworks

export function adminUpdateSubmission(id: string, patch: { title?: string; category?: CategoryId; hidden?: boolean }) {
  requireAdmin();
  mutate((db) => {
    const s = db.submissions.find((x) => x.id === id);
    if (!s) throw new ApiError("Artwork not found.", 404);
    if (patch.title !== undefined) {
      const t = cleanText(patch.title, 40);
      if (t.length < 2) throw new ApiError("A title needs at least 2 characters.", 400);
      s.title = t;
    }
    if (patch.category !== undefined) s.category = patch.category;
    if (patch.hidden !== undefined) {
      s.hidden = patch.hidden;
      if (patch.hidden) {
        for (const [voter, sid] of Object.entries(db.votes)) if (sid === id) delete db.votes[voter];
        if (db.state.awards.bestPixelArt === id) db.state.awards.bestPixelArt = null;
        if (db.state.awards.mostCreative === id) db.state.awards.mostCreative = null;
      }
    }
    bump(db);
    log(db, "admin", `Artwork #${s.number} ${patch.hidden === true ? "hidden from the gallery" : patch.hidden === false ? "shown in the gallery" : "edited"}`);
  });
}

export function adminDeleteSubmission(id: string) {
  requireAdmin();
  mutate((db) => {
    const s = db.submissions.find((x) => x.id === id);
    if (!s) return;
    db.submissions = db.submissions.filter((x) => x.id !== id);
    for (const [voter, sid] of Object.entries(db.votes)) if (sid === id) delete db.votes[voter];
    if (db.state.awards.bestPixelArt === id) db.state.awards.bestPixelArt = null;
    if (db.state.awards.mostCreative === id) db.state.awards.mostCreative = null;
    bump(db);
    log(db, "admin", `Artwork #${s.number} “${s.title}” deleted`);
  });
}

// ---------- votes

export function adminDeleteVote(voterId: string) {
  requireAdmin();
  mutate((db) => {
    delete db.votes[voterId];
    bump(db);
    log(db, "admin", "A vote was removed");
  });
}

export function adminResetVotes() {
  requireAdmin();
  mutate((db) => {
    db.votes = {};
    bump(db);
    log(db, "admin", "All votes reset");
  });
}

// ---------- platform settings

export type PlatformPatch = Partial<Pick<EventState, "registrationOpen" | "checkInOpen" | "categories">> & {
  maintenance?: Partial<EventState["maintenance"]>;
};

export function adminUpdatePlatform(patch: PlatformPatch) {
  requireAdmin();
  mutate((db) => {
    const s = db.state;
    if (patch.registrationOpen !== undefined) {
      s.registrationOpen = patch.registrationOpen;
      log(db, "admin", `Registration ${onOff(patch.registrationOpen)}`);
    }
    if (patch.checkInOpen !== undefined) {
      s.checkInOpen = patch.checkInOpen;
      log(db, "admin", `Check-in ${onOff(patch.checkInOpen)}`);
    }
    if (patch.categories) {
      if (!patch.categories.length) throw new ApiError("Keep at least one category.", 400);
      s.categories = ALL_CATEGORIES.filter((c) => patch.categories!.includes(c));
      log(db, "admin", `Categories offered: ${s.categories.join(", ")}`);
    }
    if (patch.maintenance) {
      s.maintenance = { ...s.maintenance, ...patch.maintenance };
      if (patch.maintenance.on !== undefined) log(db, "admin", `Maintenance mode ${patch.maintenance.on ? "ON" : "OFF"}`);
    }
    bump(db);
  });
}

export function adminAnnounce(text: string | null) {
  requireAdmin();
  mutate((db) => {
    const t = text?.trim().slice(0, 240) ?? "";
    db.state.announcement = t ? { id: uid(), text: t, at: Date.now() } : null;
    bump(db);
    log(db, "admin", t ? `Announcement: “${t}”` : "Announcement cleared");
  });
}

export function adminSetOrganizerPin(pin: string) {
  requireAdmin();
  if (!/^\d{4,10}$/.test(pin)) throw new ApiError("The PIN must be 4 to 10 digits.", 400);
  mutate((db) => {
    db.settings.organizerPin = pin;
    log(db, "admin", "Host PIN changed");
  });
}

/** Signs every host out (they need the PIN again). */
export function adminSignOutHosts() {
  requireAdmin();
  mutate((db) => {
    db.settings.organizerEpoch++;
    log(db, "admin", "All hosts signed out");
  });
}

// ---------- data

export function adminExport(): string {
  requireAdmin();
  return JSON.stringify({ app: "pixel-lab", exportedAt: new Date().toISOString(), data: load() }, null, 2);
}

export function adminImport(json: string) {
  requireAdmin();
  let parsed: { app?: string; data?: Partial<MockDB> };
  try {
    parsed = JSON.parse(json);
  } catch {
    throw new ApiError("This file is not a valid backup.", 400);
  }
  const d = parsed.data;
  if (
    parsed.app !== "pixel-lab" ||
    !d ||
    !Array.isArray(d.registrations) ||
    !Array.isArray(d.participants) ||
    !Array.isArray(d.submissions) ||
    !d.state ||
    typeof d.state !== "object"
  ) {
    throw new ApiError("This file is not a Pixel Lab backup.", 400);
  }
  const base = emptyDB();
  const db: MockDB = {
    ...base,
    ...d,
    state: { ...base.state, ...d.state, version: Date.now() },
    settings: { ...base.settings, ...d.settings },
    audit: d.audit ?? [],
  } as MockDB;
  log(db, "admin", "Backup restored");
  save(db);
}

/** Resets the live event (timer, constraint, switches, guide, awards), keeping people and artworks. */
export function adminResetEvent() {
  requireAdmin();
  mutate((db) => {
    const keep = db.state;
    db.state = {
      ...initialState(),
      announcement: keep.announcement,
      maintenance: keep.maintenance,
      categories: keep.categories,
      registrationOpen: keep.registrationOpen,
      checkInOpen: keep.checkInOpen,
    };
    log(db, "admin", "Event state reset");
  });
}

/** Wipes everything (registrations, participants, artworks, votes, settings). */
export function adminResetAll() {
  requireAdmin();
  localStorage.removeItem(PRESENCE_KEY);
  localStorage.removeItem(SESSION_KEY);
  localStorage.removeItem(ORGANIZER_KEY);
  const fresh = emptyDB();
  log(fresh, "admin", "Platform fully reset");
  save(fresh);
}

export function adminClearLog() {
  requireAdmin();
  mutate((db) => {
    db.audit = [];
    log(db, "admin", "Activity log cleared");
  });
}
