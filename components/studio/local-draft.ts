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
