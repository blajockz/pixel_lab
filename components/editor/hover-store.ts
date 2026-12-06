"use client";

import { useSyncExternalStore } from "react";

/** Cursor info for the status bar, kept outside React state to avoid re-renders. */
export type HoverInfo = { x: number; y: number; color: string } | null;

export function createHoverStore() {
  let value: HoverInfo = null;
  const listeners = new Set<() => void>();
  return {
    set(next: HoverInfo) {
      if (value?.x === next?.x && value?.y === next?.y && value?.color === next?.color) return;
      value = next;
      listeners.forEach((l) => l());
    },
    get: () => value,
    subscribe(l: () => void) {
      listeners.add(l);
      return () => listeners.delete(l);
    },
  };
}

export type HoverStore = ReturnType<typeof createHoverStore>;

export function useHover(store: HoverStore): HoverInfo {
  return useSyncExternalStore(store.subscribe, store.get, () => null);
}
