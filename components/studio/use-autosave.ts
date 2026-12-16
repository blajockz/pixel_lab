"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ApiError, saveDraft, serverNow } from "@/lib/api";
import type { Draft, PixelDoc } from "@/lib/types";
import { readLocalDraft, writeLocalDraft, type LocalDraft } from "./local-draft";

export type SaveStatus = "saved" | "local" | "saving" | "offline" | "idle";

/** Server cloud-backup interval: 12 minutes (work is saved locally on every edit). */
export const AUTOSAVE_INTERVAL_MS = 12 * 60_000;
/** Retry failed cloud backups at most once per minute. */
const RETRY_MS = 60_000;
/** Minimum gap between tab-hide flushes so quick mobile app switches don't spam the DB. */
const MIN_HIDE_FLUSH_GAP_MS = 2 * 60_000;
/** Random spread (0–5 s) on event-wide immediate saves (e.g. surprise constraint). */
const IMMEDIATE_JITTER_MS = 5_000;

/**
 * Autosave: every change is written to this device immediately (localStorage),
 * and backed up to the server every 12 minutes (plus on page exit and surprise
 * constraint snapshots). If offline, the work stays local and syncs later.
 */
export function useAutosave(
  participantId: string,
  onUnauthorized: () => void,
  onServerNewer?: (serverUpdatedAt: number) => void,
) {
  const [status, setStatus] = useState<SaveStatus>("idle");
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const inFlight = useRef(false);
  const lastSyncAt = useRef(0);
  const backoffUntil = useRef(0);
  const syncedBeforeId = useRef<string | null>(null);

  const sync = useCallback(async () => {
    if (inFlight.current) return;
    if (Date.now() < backoffUntil.current) return;
    const initial = readLocalDraft(participantId);
    if (!initial || initial.synced) return;
    inFlight.current = true;
    if (timer.current) {
      clearTimeout(timer.current);
      timer.current = null;
    }
    try {
      const local = readLocalDraft(participantId);
      if (!local || local.synced) return;
      setStatus("saving");
      const beforeToSend =
        local.before && local.before.announcementId !== syncedBeforeId.current ? local.before : undefined;
      let res: { updatedAt: number };
      try {
        res = await saveDraft({
          doc: local.doc,
          updatedAt: local.updatedAt,
          ...(beforeToSend !== undefined ? { before: beforeToSend } : {}),
          layers: local.layers ?? null,
        });
      } catch (err) {
        if (err instanceof ApiError && err.status === 401) onUnauthorized();
        if (err instanceof ApiError && err.status === 429) {
          backoffUntil.current = Date.now() + Math.max(60, err.retryAfter ?? 60) * 1000;
          setStatus("local");
          return;
        }
        setStatus("offline");
        return;
      }
      lastSyncAt.current = Date.now();
      if (beforeToSend?.announcementId) syncedBeforeId.current = beforeToSend.announcementId;
      // Server kept a newer copy (another device or admin clear): do not mark stale local data as saved.
      if (res.updatedAt > local.updatedAt) {
        setStatus("idle");
        onServerNewer?.(res.updatedAt);
        return;
      }
      const now = readLocalDraft(participantId);
      if (now && now.updatedAt === local.updatedAt && now.before?.announcementId === local.before?.announcementId) {
        writeLocalDraft(participantId, { ...now, synced: true });
        setStatus("saved");
      } else {
        // User kept drawing while the backup was in flight: keep local and schedule next 12-min backup.
        setStatus("local");
        timer.current = setTimeout(() => void sync(), AUTOSAVE_INTERVAL_MS);
      }
    } finally {
      inFlight.current = false;
    }
  }, [participantId, onUnauthorized, onServerNewer]);

  /** Records a change locally at once; schedules a server backup every 12 minutes. */
  const record = useCallback(
    (doc: PixelDoc, opts?: { before?: Draft["before"]; layers?: Draft["layers"]; snapshots?: PixelDoc[]; immediate?: boolean }) => {
      const prev = readLocalDraft(participantId);
      const next: LocalDraft = {
        doc,
        // Server clock: compared with the server's own timestamps (admin clears).
        updatedAt: Math.max(serverNow(), (prev?.updatedAt ?? 0) + 1),
        before: opts?.before !== undefined ? opts.before : (prev?.before ?? null),
        layers: opts?.layers !== undefined ? opts.layers : (prev?.layers ?? null),
        snapshots: opts?.snapshots !== undefined ? opts.snapshots : prev?.snapshots,
        synced: false,
      };
      writeLocalDraft(participantId, next);
      setStatus((s) => (s === "offline" ? "offline" : s === "saving" ? "saving" : "local"));

      if (opts?.immediate) {
        if (timer.current) clearTimeout(timer.current);
        const jitter = Math.floor(Math.random() * IMMEDIATE_JITTER_MS);
        timer.current = setTimeout(() => void sync(), jitter);
      } else if (!timer.current) {
        // Start a single 12-minute window from the first unsynced edit so
        // continuous drawing still gets backed up on schedule.
        timer.current = setTimeout(() => void sync(), AUTOSAVE_INTERVAL_MS);
      }
    },
    [participantId, sync],
  );

  // Sync any unsynced local work left from a previous visit; flush on exit
  // and retry periodically if a backup failed.
  useEffect(() => {
    const initial = setTimeout(() => {
      const local = readLocalDraft(participantId);
      if (local && !local.synced) void sync();
    }, 2_000);
    const onOnline = () => {
      const local = readLocalDraft(participantId);
      if (local && !local.synced && Date.now() - lastSyncAt.current >= MIN_HIDE_FLUSH_GAP_MS) {
        void sync();
      }
    };
    const flushKeepalive = (force: boolean) => {
      const local = readLocalDraft(participantId);
      if (!local || local.synced) return;
      if (!force && Date.now() - lastSyncAt.current < MIN_HIDE_FLUSH_GAP_MS) return;
      if (Date.now() < backoffUntil.current) return;
      const beforeToSend =
        local.before && local.before.announcementId !== syncedBeforeId.current ? local.before : undefined;
      const body = JSON.stringify({
        doc: local.doc,
        updatedAt: local.updatedAt,
        ...(beforeToSend !== undefined ? { before: beforeToSend } : {}),
        layers: local.layers ?? null,
      });
      lastSyncAt.current = Date.now();
      // Browser keepalive cap is ~64 KB; fall back to normal sync if larger.
      if (body.length < 60_000) {
        void fetch("/api/draft", {
          method: "PUT",
          credentials: "same-origin",
          keepalive: true,
          headers: { "Content-Type": "application/json" },
          body,
        }).catch(() => {});
      } else {
        void sync();
      }
    };
    const onPageHide = () => flushKeepalive(true);
    const onVisibility = () => {
      if (document.visibilityState === "hidden") flushKeepalive(false);
    };
    window.addEventListener("online", onOnline);
    window.addEventListener("pagehide", onPageHide);
    document.addEventListener("visibilitychange", onVisibility);
    const id = setInterval(() => {
      const local = readLocalDraft(participantId);
      if (!local || local.synced) return;
      // Only retry here if no timer is pending (e.g. after an offline/failed save).
      if (!timer.current) void sync();
    }, RETRY_MS);
    return () => {
      clearTimeout(initial);
      window.removeEventListener("online", onOnline);
      window.removeEventListener("pagehide", onPageHide);
      document.removeEventListener("visibilitychange", onVisibility);
      clearInterval(id);
      if (timer.current) {
        clearTimeout(timer.current);
        timer.current = null;
      }
    };
  }, [participantId, sync]);

  return { status, record, syncNow: sync };
}

export const STATUS_LABEL: Record<SaveStatus, string> = {
  idle: "Ready",
  local: "Saved on device",
  saving: "Backing up…",
  saved: "Backed up",
  offline: "Offline — saved on device",
};
