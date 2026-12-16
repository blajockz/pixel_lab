// Request / response types shared by the browser client (lib/api.ts) and the
// server (lib/server/*, app/api/*). Pure types: safe to import anywhere.
import type {
  CategoryId,
  ConstraintId,
  Draft,
  EventState,
  GalleryEntry,
  GuideState,
  Awards,
  ParticipantView,
  PixelDoc,
  Registration,
  Submission,
} from "./types";

export type TeamRole = "host" | "admin";

export type Me = {
  participant: ParticipantView;
  draft: Draft | null;
  draftClearedAt: number;
  submission: { id: string; number: number; title: string; submittedAt: string } | null;
};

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

export type Overview = {
  registrations: number;
  participants: number;
  online: number;
  byCategory: Partial<Record<CategoryId, number>>;
  votesCast: number;
  submissions: (Omit<GalleryEntry, "mine"> & {
    submittedAt: string;
    votes: number;
    hidden: boolean;
    compliance: string | null;
  })[];
};

export type AuditEntry = { at: number; actor: "admin" | "host" | "system"; action: string };

export type AdminParticipant = ParticipantView & {
  registrationId: string;
  fullName: string;
  phone: string;
  field: string;
  academicYear: string;
  affiliation: "intern" | "extern";
  school: string | null;
  blocked: boolean;
  online: boolean;
  createdAt: string | null;
  draft: { doc: PixelDoc; updatedAt: number; pixels: number; layers: number } | null;
  submissionNumber: number | null;
  votedFor: number | null;
};

export type AdminRegistration = Registration & {
  participantId: string | null;
  checkedIn: boolean;
  pseudonym: string | null;
  category: CategoryId | null;
  online: boolean;
};

export type AdminSubmission = Submission & { votes: number; fullName: string; compliance: string | null };

export type SecurityBan = {
  ip: string;
  reason: string;
  bannedUntil: number;
  createdBy: "system" | "admin";
  /** The participant an administrator banned (their network was banned with them). */
  participant: { id: string; label: string } | null;
  /** Participants who checked in from this address. */
  people: string[];
};
export type SecurityEvent = { id: number; ip: string | null; kind: string; detail: string | null; at: number; people: string[] };

/**
 * Result of banning a participant. The account is always blocked; their
 * network address is banned too only when that hits nobody else:
 *   banned: address banned · shared: other participants use it (venue Wi-Fi)
 *   unknown: no trusted client IP (TRUST_PROXY unset) · none: no check-in on
 *   record (e.g. since a backup restore) · own: the admin's own
 *   address · exempt: listed in RATE_LIMIT_EXEMPT_IPS.
 */
export type BanUserResult = {
  ok: true;
  participant: string;
  network: "banned" | "shared" | "unknown" | "none" | "own" | "exempt";
  sharedWith: number;
};

export type AdminSnapshot = {
  state: EventState;
  registrations: AdminRegistration[];
  participants: AdminParticipant[];
  submissions: AdminSubmission[];
  votes: { voterId: string; voter: string; submissionId: string; number: number | null; title: string }[];
  audit: AuditEntry[];
  online: number;
  security: { bans: SecurityBan[]; events: SecurityEvent[]; hostSessions: number };
  /** Number of feedback entries (the list itself is read on the Feedback tab). */
  feedbackCount: number;
};

/** Body of POST /api/feedback. Photos are base64 (already shrunk by the browser). */
export type FeedbackBody = {
  fullName?: string;
  rating: number;
  comment: string;
  images?: { type: "image/jpeg" | "image/png" | "image/webp"; data: string }[];
  /** Honeypot: people never see it. */
  website?: string;
};

/** One entry of GET /api/admin/feedback. Photos: GET /api/admin/feedback/<id>/<index>. */
export type FeedbackItem = {
  id: string;
  fullName: string | null;
  rating: number;
  comment: string;
  images: number;
  createdAt: string;
};

export type PlatformPatch = Partial<Pick<EventState, "registrationOpen" | "checkInOpen" | "categories">> & {
  maintenance?: Partial<EventState["maintenance"]>;
};

/** Body of POST /api/admin/[action]: one entry per administrator action. */
export type AdminActions = {
  "save-registration": { id: string | null; body: Record<string, unknown> };
  "delete-registration": { id: string };
  "set-blocked": { registrationId: string; blocked: boolean };
  "update-participant": { id: string; pseudonym?: string; category?: CategoryId | null };
  "sign-out-participant": { id: string };
  "clear-draft": { id: string };
  "delete-participant": { id: string };
  "update-submission": { id: string; title?: string; category?: CategoryId; hidden?: boolean };
  "delete-submission": { id: string };
  "delete-vote": { voterId: string };
  "reset-votes": Record<string, never>;
  "update-platform": PlatformPatch;
  announce: { text: string | null };
  "set-host-pin": { pin: string };
  "set-admin-pin": { currentPin: string; pin: string };
  "sign-out-hosts": Record<string, never>;
  "reset-event": Record<string, never>;
  "reset-all": Record<string, never>;
  "clear-log": Record<string, never>;
  "unban-ip": { ip: string };
  "ban-user": { participantId: string; minutes: number; reason?: string };
  "unban-user": { participantId: string };
  "delete-feedback": { id: string };
  "clear-feedback": Record<string, never>;
};

export type AdminAction = keyof AdminActions;

/** GET /api/live response. `now` is the server clock (ms) for timers. */
export type LiveResponse = { now: number; unchanged: true } | { now: number; unchanged?: false; state: EventState };

/** Error body of every API route. */
export type ApiErrorBody = { error: string; fields?: Record<string, string>; retryAfter?: number };
