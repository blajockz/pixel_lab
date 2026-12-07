"use client";

import type { Draft, PixelDoc } from "@/lib/types";

/** Copy of the participant's work kept on this device (survives refresh/offline). */
export type LocalDraft = {
  doc: PixelDoc;
  updatedAt: number;
  before: Draft["before"];
  layers?: Draft["layers"];
  /** False until the copy has reached the server. */
  synced: boolean;
};

const key = (participantId: string) => `pixellab:draft:${participantId}`;

export function readLocalDraft(participantId: string): LocalDraft | null {
  try {
    const raw = localStorage.getItem(key(participantId));
    return raw ? (JSON.parse(raw) as LocalDraft) : null;
  } catch {
    return null;
  }
}

export function writeLocalDraft(participantId: string, draft: LocalDraft) {
  try {
    localStorage.setItem(key(participantId), JSON.stringify(draft));
  } catch {
    // Storage full or disabled: the server copy is still attempted.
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
