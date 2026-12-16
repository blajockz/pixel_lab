// Shared types used by the client and the API routes.
import type { DemoTelemetry } from "./demo-telemetry";

export type CanvasSize = 32 | 64;

/**
 * A pixel artwork in its stored form. `data` holds one entry per cell, row by
 * row: 0 is transparent, k > 0 is colors[k - 1] (a lowercase "#rrggbb").
 */
export type PixelDoc = {
  size: CanvasSize;
  colors: string[];
  data: number[];
  /** Optional RLE-encoded stroke keyframes for time-lapse replay. */
  timelapse?: string[];
};

export type CategoryId = "objects" | "characters" | "moroccan";

export type ConstraintId =
  | "one-hue"
  | "max-3"
  | "warm"
  | "silhouette"
  | "symmetry"
  | "legs"
  | "hidden-power"
  | "moroccan-magic";

export type GuideColor = "cyan" | "magenta";

export type Registration = {
  id: string;
  fullName: string;
  phone: string;
  field: string;
  academicYear: string;
  affiliation: "intern" | "extern";
  school: string | null;
  createdAt: string;
  /** Blocked by an administrator: this number cannot check in. */
  blocked?: boolean;
};

export type RegistrationInput = Omit<Registration, "id" | "createdAt">;

/** What a participant sees about themself. Never contains the phone number. */
export type ParticipantView = {
  id: string;
  sessionCode: string;
  pseudonym: string | null;
  category: CategoryId | null;
};

/** One editor layer, saved with the draft so work can be resumed with its layers. */
export type StoredLayer = { name: string; visible: boolean; locked: boolean; doc: PixelDoc };

export type Draft = {
  /** The flattened artwork (visible layers): what is submitted and shown. */
  doc: PixelDoc;
  /** Client timestamp (ms) of the last edit; the newest copy wins. */
  updatedAt: number;
  /** Snapshot taken when a constraint was announced. */
  before: { doc: PixelDoc; announcementId: string } | null;
  /** Editor layers (optional; absent for single-layer drafts). */
  layers?: StoredLayer[] | null;
};

export type Submission = {
  id: string;
  participantId: string;
  /** Gallery number, stable once assigned. */
  number: number;
  title: string;
  pseudonym: string;
  category: CategoryId;
  doc: PixelDoc;
  before: PixelDoc | null;
  constraintId: ConstraintId | null;
  submittedAt: string;
  /** Hidden from the public gallery by an administrator (moderation). */
  hidden?: boolean;
};

export type ChallengeState = {
  status: "not-started" | "running" | "ended";
  startedAt: number | null;
  durationMin: number;
};

export type GuideState = {
  active: boolean;
  color: GuideColor;
  /** 0.1 – 0.6, default 0.3. */
  opacity: number;
  doc: PixelDoc | null;
  /** Live host tool, settings, symmetry, and chronological learning trail. */
  telemetry?: DemoTelemetry | null;
};

export type Awards = {
  bestPixelArt: string | null;
  mostCreative: string | null;
  /** Whether the results are shown in the gallery. */
  revealed: boolean;
};

export type EventState = {
  version: number;
  challenge: ChallengeState;
  constraint: { id: ConstraintId; announcementId: string; announcedAt: number } | null;
  submissionsOpen: boolean;
  galleryOpen: boolean;
  votingOpen: boolean;
  guide: GuideState;
  awards: Awards;
  // Platform settings controlled by the administrator (visible to everyone):
  /** Message broadcast to every participant (shown as a banner). */
  announcement: { id: string; text: string; at: number } | null;
  /** Maintenance mode: the studio and gallery are paused with a message. */
  maintenance: { on: boolean; message: string };
  /** Categories participants can choose. */
  categories: CategoryId[];
  registrationOpen: boolean;
  checkInOpen: boolean;
};

export type LiveResponse =
  | { unchanged: true; now: number }
  | { unchanged?: false; now: number; state: EventState };

export type GalleryEntry = {
  id: string;
  number: number;
  title: string;
  pseudonym: string;
  category: CategoryId;
  doc: PixelDoc;
  before: PixelDoc | null;
  constraintId: ConstraintId | null;
  mine: boolean;
};

export type PodiumSlot = {
  place: 1 | 2 | 3;
  submissionId: string;
  votes: number;
};

export type GalleryResponse = {
  entries: GalleryEntry[];
  myVote: string | null;
  votingOpen: boolean;
  awards: Awards & { publicPrize: string[]; podium?: PodiumSlot[] };
};
