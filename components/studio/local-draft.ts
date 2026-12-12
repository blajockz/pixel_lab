"use client";

import type { Draft, PixelDoc } from "@/lib/types";

/** Copy of the participant's work kept on this device (survives refresh/offline). */
export type LocalDraft = {
  doc: PixelDoc;
  updatedAt: number;
  before: Draft["before"];
  layers?: Draft["layers"];
  /** Lightweight stroke snapshots kept locally for time-lapse replay on submit. */
  snapshots?: PixelDoc[];
  /** False until the copy has reached the server. */
  synced: boolean;
};

const PREFIX = "pixellab:draft:";
const key = (participantId: string) => `${PREFIX}${participantId}`;

export function readLocalDraft(participantId: string): LocalDraft | null {
  try {
    const raw = localStorage.getItem(key(participantId));
    return raw ? (JSON.parse(raw) as LocalDraft) : null;
  } catch {
    return null;
  }
}

/**
 * Writes the local backup with progressive quota fallback so low-storage
 * phones never silently drop the participant's artwork:
 * 1) Full draft (doc + layers + snapshots)
 * 2) Prune synced drafts from other participants, retry
 * 3) Drop snapshots, retry
 * 4) Drop layers (keep flattened doc), retry
 */
export function writeLocalDraft(participantId: string, draft: LocalDraft) {
  const k = key(participantId);
  const trySave = (payload: LocalDraft) => {
    localStorage.setItem(k, JSON.stringify(payload));
  };

  try {
    trySave(draft);
    return;
  } catch {
    // Quota exceeded or disabled: try freeing space from old synced drafts first.
  }

  try {
    for (let i = localStorage.length - 1; i >= 0; i--) {
      const other = localStorage.key(i);
      if (!other || !other.startsWith(PREFIX) || other === k) continue;
      try {
        const parsed = JSON.parse(localStorage.getItem(other) ?? "null") as LocalDraft | null;
        if (parsed?.synced) localStorage.removeItem(other);
      } catch {
        localStorage.removeItem(other);
      }
    }
    trySave(draft);
    return;
  } catch {
    // Still tight on quota: strip optional timelapse snapshots, then layers.
  }

  try {
    trySave({ ...draft, snapshots: undefined });
    return;
  } catch {
    // Last resort: keep at least the flattened artwork itself.
  }

  try {
    trySave({ doc: draft.doc, updatedAt: draft.updatedAt, before: null, layers: null, synced: draft.synced });
  } catch {
    // Storage completely unavailable/disabled; server autosave still runs.
  }
}

/**
 * On sign-out (shared tablets): forgets the copy once the server has it.
 * Unsynced work stays, to be sent at the next sign-in on this device.
 */
export function forgetSyncedLocalDraft(participantId: string) {
  try {
    if (readLocalDraft(participantId)?.synced) localStorage.removeItem(key(participantId));
  } catch {
    // Storage disabled: nothing kept.
  }
}

/** Removes any local copy (used when the administrator clears a participant's drawing). */
export function clearLocalDraft(participantId: string) {
  try {
    localStorage.removeItem(key(participantId));
  } catch {
    // Storage disabled: nothing kept.
  }
}
