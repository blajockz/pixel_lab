// The current event, id ↔ slug maps, the cached live state and the log.
import "server-only";
import type { AuditEntry } from "@/lib/api-types";
import { parseDemoTelemetry } from "@/lib/demo-telemetry";
import type { CategoryId, ConstraintId, EventState } from "@/lib/types";
import { parsePixelDoc } from "@/lib/validate";
import { check, db, HttpError } from "./core";

// ---------------------------------------------------------------- event

let eventCache: { id: string; at: number } | null = null;
const EVENT_TTL_MS = 300_000;

export async function currentEventId(): Promise<string> {
  if (eventCache && Date.now() - eventCache.at < EVENT_TTL_MS) return eventCache.id;
  const { data } = check(await db().from("app_settings").select("current_event_id").eq("id", true).maybeSingle(), "event");
  if (!data?.current_event_id) throw new HttpError(503, "The event is not configured yet.");
  eventCache = { id: data.current_event_id, at: Date.now() };
  return data.current_event_id;
}

// ---------------------------------------------------------------- slugs

type Refs = {
  categoryId: Map<CategoryId, string>;
  categorySlug: Map<string, CategoryId>;
  constraintId: Map<ConstraintId, string>;
  constraintSlug: Map<string, ConstraintId>;
  awardId: Map<string, string>;
  awardSlug: Map<string, string>;
};

let refsCache: { refs: Refs; at: number } | null = null;
const REFS_TTL_MS = 300_000;

export async function refs(): Promise<Refs> {
  if (refsCache && Date.now() - refsCache.at < REFS_TTL_MS) return refsCache.refs;
  const [cats, cons, awards] = await Promise.all([
    db().from("categories").select("id, slug"),
    db().from("constraints").select("id, slug"),
    db().from("awards").select("id, slug"),
  ]);
  check(cats, "categories");
  check(cons, "constraints");
  check(awards, "awards");
  const r: Refs = {
    categoryId: new Map(cats.data!.filter((c) => c.slug).map((c) => [c.slug as CategoryId, c.id])),
    categorySlug: new Map(cats.data!.filter((c) => c.slug).map((c) => [c.id, c.slug as CategoryId])),
    constraintId: new Map(cons.data!.filter((c) => c.slug).map((c) => [c.slug as ConstraintId, c.id])),
    constraintSlug: new Map(cons.data!.filter((c) => c.slug).map((c) => [c.id, c.slug as ConstraintId])),
    awardId: new Map(awards.data!.filter((a) => a.slug).map((a) => [a.slug as string, a.id])),
    awardSlug: new Map(awards.data!.filter((a) => a.slug).map((a) => [a.id, a.slug as string])),
  };
  refsCache = { refs: r, at: Date.now() };
  return r;
}

// ---------------------------------------------------------------- live state

/**
 * The event state, cached for 2.5 s: with ~100 participants polling,
 * the database sees at most ~0.4 queries per second instead of dozens.
 * Any local mutation calls invalidateLive() so changes are visible immediately.
 */
let liveCache: { state: EventState; at: number } | null = null;
const LIVE_TTL_MS = 2_500;

/**
 * Splits optional embedded demo telemetry (`_telemetry`) stored inside
 * `demo_guides.guide_data` out onto `guide.telemetry` so `guide.doc` stays a
 * clean `PixelDoc | null` without requiring a schema migration.
 */
function normalizeGuide(state: EventState): EventState {
  const rawDoc = state.guide?.doc as (Record<string, unknown> & { _telemetry?: unknown }) | null | undefined;
  if (!rawDoc || typeof rawDoc !== "object") {
    return { ...state, guide: { ...state.guide, doc: null, telemetry: null } };
  }
  const telemetry = parseDemoTelemetry(rawDoc._telemetry);
  const cleanDoc = parsePixelDoc(rawDoc);
  return {
    ...state,
    guide: {
      ...state.guide,
      doc: cleanDoc,
      telemetry,
    },
  };
}

// One database read in flight at a time: when the cache expires under a
// flood of polls, they all wait for the same answer instead of each
// querying the database.
let liveLoading: { promise: Promise<EventState>; gen: number } | null = null;
let liveGen = 0;

async function loadLive(): Promise<EventState> {
  const eventId = await currentEventId();
  const { data } = check(await db().rpc("live_state", { p_event_id: eventId }), "live state");
  if (!data) throw new HttpError(503, "The event is not configured yet.");
  return normalizeGuide(data as EventState);
}

export async function liveState(fresh = false): Promise<EventState> {
  if (!fresh && liveCache && Date.now() - liveCache.at < LIVE_TTL_MS) return liveCache.state;
  if (!fresh && liveLoading && liveLoading.gen === liveGen) return liveLoading.promise;
  const gen = liveGen;
  const promise = loadLive().then((state) => {
    if (gen === liveGen) liveCache = { state, at: Date.now() };
    return state;
  });
  const loading = { promise, gen };
  liveLoading = loading;
  promise.then(
    () => { if (liveLoading === loading) liveLoading = null; },
    () => { if (liveLoading === loading) liveLoading = null; },
  );
  return promise;
}

const liveInvalidationListeners = new Set<() => void>();
const dataChangeListeners = new Set<() => void>();

/** Registers a cache invalidator fired whenever live event state changes. */
export function onLiveInvalidated(fn: () => void) {
  liveInvalidationListeners.add(fn);
}

/** Registers a cache invalidator fired whenever event data (registrations, drafts, feedback…) changes. */
export function onDataChanged(fn: () => void) {
  dataChangeListeners.add(fn);
}

/** Call after non-live-state data writes so admin/overview caches stay fresh. */
export function notifyDataChanged() {
  for (const fn of dataChangeListeners) fn();
}

/** Call after a change so the next read is fresh. */
export function invalidateLive() {
  liveCache = null;
  liveGen++;
  for (const fn of liveInvalidationListeners) fn();
  notifyDataChanged();
}

// ---------------------------------------------------------------- activity log

export async function activity(actor: AuditEntry["actor"], action: string, details?: Record<string, unknown>) {
  try {
    const eventId = await currentEventId();
    await db()
      .from("activity_log")
      .insert({ event_id: eventId, actor, action: action.slice(0, 500), details: details ?? null });
  } catch (e) {
    console.error("[activity]", e);
  }
}
