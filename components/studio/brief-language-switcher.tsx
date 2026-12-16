"use client";

import { BRIEF_LOCALES, briefCopy, type BriefLocale } from "@/lib/brief-i18n";

/** Compact EN / FR / العربية segmented switcher for the challenge brief and constraint screens. */
export function BriefLanguageSwitcher({
  locale,
  onChange,
  compact = false,
  surface = "light",
}: {
  locale: BriefLocale;
  onChange: (next: BriefLocale) => void;
  compact?: boolean;
  surface?: "light" | "dark";
}) {
  const copy = briefCopy(locale);

  return (
    <div
      className="inline-flex shrink-0 items-center"
      dir="ltr"
      role="group"
      aria-label={copy.langLabel}
    >
      {BRIEF_LOCALES.map((item) => {
        const active = item.id === locale;
        return (
          <button
            key={item.id}
            type="button"
            aria-pressed={active}
            lang={item.id}
            title={item.label}
            onClick={() => onChange(item.id)}
            className={`-ml-0.5 border-2 border-ink font-semibold first:ml-0 transition-colors focus-visible:outline-2 focus-visible:outline-cyan ${
              compact ? "min-h-7 px-2 py-0.5 text-xs" : "min-h-9 px-2.5 py-1 text-xs sm:text-sm"
            } ${
              active
                ? "relative z-10 bg-cyan text-ink shadow-[2px_2px_0_#0b0820]"
                : surface === "dark"
                  ? "bg-night-3 text-cream hover:bg-[#33246f]"
                  : "bg-cream-2 text-ink hover:bg-white"
            }`}
          >
            {item.id === "ar" ? "العربية" : item.code}
          </button>
        );
      })}
    </div>
  );
}
