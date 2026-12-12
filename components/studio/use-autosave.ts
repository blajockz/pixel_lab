"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ApiError, saveDraft, serverNow } from "@/lib/api";
import type { Draft, PixelDoc } from "@/lib/types";
import { readLocalDraft, writeLocalDraft, type LocalDraft } from "./local-draft";

export type SaveStatus = "saved" | "saving" | "offline" | "idle";

const DEBOUNCE = 900;
const RETRY = 8000;

/**
 * Autosave: every change is written to this device at once, then sent to the
 * server shortly after the last gesture. If that fails the work stays local
 * and is re-sent when the connection comes back.
 */
export function useAutosave(
  participantId: string,
  onUnauthorized: () => void,
  onServerNewer?: (serverUpdatedAt: number) => void,
) {
  const [status, setStatus] = useState<SaveStatus>("idle");
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const inFlight = useRef(false);

  const sync = useCallback(async () => {
    if (inFlight.current) return;
    inFlight.current = true;
    try {
      // Loops if the drawing changed while a save was in progress.
      for (;;) {
        const local = readLocalDraft(participantId);
        if (!local || local.synced) return;
        setStatus("saving");
        let res: { updatedAt: number };
        try {
          res = await saveDraft({ doc: local.doc, updatedAt: local.updatedAt, before: local.before, layers: local.layers ?? null });
        } catch (err) {
          if (err instanceof ApiError && err.status === 401) onUnauthorized();
          setStatus("offline");
          return;
        }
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
          return;
        }
      }
    } finally {
      inFlight.current = false;
    }
  }, [participantId, onUnauthorized, onServerNewer]);

  /** Records a change. `before` replaces the "before constraint" snapshot. */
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
      setStatus((s) => (s === "offline" ? "offline" : "saving"));
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(sync, opts?.immediate ? 0 : DEBOUNCE);
    },
    [participantId, sync],
  );

  // Send anything left from a previous visit; retry when back online and
  // flush on tab hide / pagehide so quick mobile app switches don't lose strokes.
  useEffect(() => {
    const initial = setTimeout(sync, 0);
    const onOnline = () => void sync();
    const flushKeepalive = () => {
      const local = readLocalDraft(participantId);
      if (!local || local.synced) return;
      const body = JSON.stringify({
        doc: local.doc,
        updatedAt: local.updatedAt,
        before: local.before,
        layers: local.layers ?? null,
      });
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
    const onVisibility = () => {
      if (document.visibilityState === "hidden") flushKeepalive();
    };
    window.addEventListener("online", onOnline);
    window.addEventListener("pagehide", flushKeepalive);
    document.addEventListener("visibilitychange", onVisibility);
    const id = setInterval(() => {
      const local = readLocalDraft(participantId);
      if (local && !local.synced) void sync();
    }, RETRY);
    return () => {
      clearTimeout(initial);
      window.removeEventListener("online", onOnline);
      window.removeEventListener("pagehide", flushKeepalive);
      document.removeEventListener("visibilitychange", onVisibility);
      clearInterval(id);
      if (timer.current) clearTimeout(timer.current);
    };
  }, [participantId, sync]);

  return { status, record };
}

export const STATUS_LABEL: Record<SaveStatus, string> = {
  idle: "Ready",
  saving: "Saving…",
  saved: "Saved",
  offline: "Offline — saved on this device",
};
