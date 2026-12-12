"use client";

import { useEffect, useRef, useState } from "react";
import { serverNow, subscribeLive } from "./api";
import type { ChallengeState, EventState } from "./types";

/**
 * Event state pushed by the organizers (guide, constraint, timers, switches).
 * `onState` runs for every new state, e.g. to react to an announcement.
 */
export function useLiveState(onState?: (state: EventState) => void): EventState | null {
  const [state, setState] = useState<EventState | null>(null);
  const listener = useRef(onState);
  useEffect(() => {
    listener.current = onState;
  });
  useEffect(
    () =>
      subscribeLive((s) => {
        setState(s);
        listener.current?.(s);
      }),
    [],
  );
  return state;
}

/**
 * Re-renders every `ms` milliseconds; returns the current time (server clock).
 * Starts at 0 during SSR/prerender so Next.js 16 Cache Components never calls
 * Date.now() synchronously during render, then syncs immediately on mount.
 */
export function useNow(ms = 1000): number {
  const [now, setNow] = useState(0);
  useEffect(() => {
    const tick = () => setNow(serverNow());
    const init = setTimeout(tick, 0);
    const id = setInterval(tick, ms);
    return () => {
      clearTimeout(init);
      clearInterval(id);
    };
  }, [ms]);
  return now;
}

export function remainingMs(c: ChallengeState, now: number): number | null {
  if (c.status !== "running" || c.startedAt === null) return null;
  if (now <= 0) return c.durationMin * 60_000;
  return Math.max(0, c.startedAt + c.durationMin * 60_000 - now);
}

export function formatClock(ms: number): string {
  const s = Math.ceil(ms / 1000);
  return `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;
}
