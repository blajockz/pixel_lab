"use client";

import { useCallback, useSyncExternalStore } from "react";
import type { BriefLocale } from "@/lib/brief-i18n";

const STORAGE_KEY = "pixellab:brief-locale";
const listeners = new Set<() => void>();
let cachedLocale: BriefLocale | null = null;
let storageBound = false;

function parseLocale(raw: string | null): BriefLocale {
  return raw === "fr" || raw === "ar" ? raw : "en";
}

function readLocale(): BriefLocale {
  if (typeof window === "undefined") return "en";
  if (cachedLocale !== null) return cachedLocale;
  try {
    cachedLocale = parseLocale(window.localStorage.getItem(STORAGE_KEY));
  } catch {
    cachedLocale = "en";
  }
  return cachedLocale;
}

function writeLocale(next: BriefLocale) {
  cachedLocale = next;
  if (typeof window !== "undefined") {
    try {
      window.localStorage.setItem(STORAGE_KEY, next);
    } catch {
      // Ignore storage errors in private browsing.
    }
  }
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  if (!storageBound && typeof window !== "undefined") {
    storageBound = true;
    window.addEventListener("storage", (e) => {
      if (e.key !== STORAGE_KEY) return;
      cachedLocale = parseLocale(e.newValue);
      for (const l of listeners) l();
    });
  }
  return () => {
    listeners.delete(listener);
  };
}

const getServerLocale = (): BriefLocale => "en";

/** Shared EN / FR / AR preference for the challenge brief, synced across modals and tabs. */
export function useBriefLocale(): [BriefLocale, (next: BriefLocale) => void] {
  const locale = useSyncExternalStore(subscribe, readLocale, getServerLocale);
  const setLocale = useCallback((next: BriefLocale) => writeLocale(next), []);
  return [locale, setLocale];
}
