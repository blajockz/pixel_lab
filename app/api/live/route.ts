import type { LiveResponse } from "@/lib/api-types";
import { db, runInBackground } from "@/lib/server/core";
import { liveState } from "@/lib/server/event";
import { route } from "@/lib/server/route";
import { participantTokenHash } from "@/lib/server/sessions";

// Presence: a participant polling this endpoint is "online". Written at
// most every 90 s per session (matching ONLINE_WINDOW_S = 180 s) to spare
// database Disk IO during live events.
const lastTouch = new Map<string, number>();
const TOUCH_EVERY_MS = 90_000;
const MAX_TOUCH_ENTRIES = 10_000;

function touch(hash: string) {
  const now = Date.now();
  if (now - (lastTouch.get(hash) ?? 0) < TOUCH_EVERY_MS) return;
  if (!lastTouch.has(hash) && lastTouch.size >= MAX_TOUCH_ENTRIES) {
    const oldest = lastTouch.keys().next().value;
    if (oldest !== undefined) lastTouch.delete(oldest);
  }
  lastTouch.set(hash, now);
  runInBackground(async () => {
    const { error } = await db().rpc("touch_participant", { p_token_hash: hash });
    if (error) console.error("[presence]", error.message);
  }, "presence");
}

/**
 * Event state for every page (polled). `?v=<version>` answers
 * `{ unchanged: true }` when nothing changed, so most polls are tiny.
 * `now` is the server clock, used by the browsers for the challenge timer.
 */
export const GET = route(async (req): Promise<LiveResponse> => {
  const hash = participantTokenHash(req);
  if (hash) touch(hash);
  const state = await liveState();
  const rawV = req.nextUrl.searchParams.get("v");
  const v = rawV !== null && /^\d+$/.test(rawV) ? Number(rawV) : null;
  const now = Date.now();
  return v !== null && state.version === v ? { now, unchanged: true } : { now, state };
});
