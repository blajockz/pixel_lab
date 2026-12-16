"use client";

import { useState } from "react";
import { ApiError, updateProfile } from "@/lib/api";
import { briefCopy } from "@/lib/brief-i18n";
import { CATEGORIES } from "@/lib/catalog";
import { useLiveState } from "@/lib/use-live";
import type { CanvasSize, CategoryId, ParticipantView } from "@/lib/types";
import { PixelIcon } from "../pixel-icon";
import { BriefLanguageSwitcher } from "./brief-language-switcher";
import { useBriefLocale } from "./use-brief-locale";

function StepFrame({
  badge,
  title,
  headerExtra,
  dir,
  lang,
  children,
}: {
  badge: string;
  title: string;
  headerExtra?: React.ReactNode;
  dir?: "ltr" | "rtl";
  lang?: string;
  children: React.ReactNode;
}) {
  return (
    <section dir={dir} lang={lang} className="panel pop-in w-full max-w-2xl" aria-labelledby="step-title">
      <div className="panel-header flex-wrap">
        <span className="badge !bg-cyan">{badge}</span>
        <h2 id="step-title" className="flex-1">
          {title}
        </h2>
        {headerExtra}
      </div>
      <div className="p-5 sm:p-6">{children}</div>
    </section>
  );
}

/** Step 1: public pseudonym (full names are never shown in the gallery). */
export function PseudonymStep({
  participant,
  competitionStarted = true,
  onDone,
}: {
  participant: ParticipantView;
  /** When false (warm-up / demo phase), categories stay hidden until admin starts the competition. */
  competitionStarted?: boolean;
  onDone: (p: ParticipantView) => void;
}) {
  const [value, setValue] = useState(participant.pseudonym ?? "");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (value.trim().length < 2) {
      setError("Your pseudonym needs at least 2 characters.");
      return;
    }
    setBusy(true);
    try {
      onDone(await updateProfile({ pseudonym: value }));
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not save. Try again.");
      setBusy(false);
    }
  }

  return (
    <StepFrame badge={competitionStarted ? "Step 1/2" : "Welcome"} title="Choose your player name">
      <form onSubmit={submit} noValidate className="space-y-4">
        <p className="leading-relaxed">
          This pseudonym is shown in the gallery and during the vote. Your full name stays private.
          {!competitionStarted ? " You will choose your competition category once the team starts the challenge." : ""}
        </p>
        <div>
          <label htmlFor="pseudo" className="label">
            Pseudonym
          </label>
          <input
            id="pseudo"
            className="input"
            maxLength={20}
            autoComplete="nickname"
            placeholder="e.g. PixelFalcon"
            value={value}
            onChange={(e) => {
              setValue(e.target.value);
              setError(null);
            }}
            aria-invalid={!!error}
            aria-describedby={error ? "pseudo-err" : "pseudo-hint"}
            autoFocus
          />
          {error ? (
            <p id="pseudo-err" className="field-error" role="alert">
              {error}
            </p>
          ) : (
            <p id="pseudo-hint" className="mt-1 text-sm text-muted">
              2 to 20 characters.
            </p>
          )}
        </div>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <span className="text-sm">
            Session ID <span className="badge">{participant.sessionCode}</span>
          </span>
          <button type="submit" className="btn btn-primary" disabled={busy}>
            {busy ? "Saving…" : competitionStarted ? "Next" : "Enter studio"}
          </button>
        </div>
      </form>
    </StepFrame>
  );
}

/** Step 2: category and canvas size. */
export function CategoryStep({
  participant,
  onDone,
  onBack,
}: {
  participant: ParticipantView;
  onDone: (p: ParticipantView, size: CanvasSize) => void;
  onBack: () => void;
}) {
  const [locale, setLocale] = useBriefLocale();
  const copy = briefCopy(locale);
  const [category, setCategory] = useState<CategoryId | null>(participant.category);
  const [size, setSize] = useState<CanvasSize>(32);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // Only the categories the administrator offers.
  const live = useLiveState();
  const offered = CATEGORIES.filter((c) => !live || live.categories.includes(c.id));

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!category) {
      setError(copy.setup.pickCategoryError);
      return;
    }
    setBusy(true);
    try {
      onDone(await updateProfile({ category }), size);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : copy.setup.saveError);
      setBusy(false);
    }
  }

  return (
    <StepFrame
      badge={copy.setup.stepBadge}
      title={copy.setup.title}
      dir={copy.dir}
      lang={locale}
      headerExtra={<BriefLanguageSwitcher locale={locale} onChange={setLocale} compact surface="dark" />}
    >
      <form onSubmit={submit} noValidate className="space-y-5">
        <fieldset>
          <legend className="label">{copy.setup.categoryLegend}</legend>
          <div className="grid gap-3 sm:grid-cols-3">
            {offered.map((c, i) => {
              const tr = copy.categories[c.id];
              return (
                <label
                  key={c.id}
                  className={`choice !flex-col !items-start !justify-start !gap-1 !p-3 ${copy.dir === "rtl" ? "text-right" : "text-left"}`}
                >
                  <input
                    type="radio"
                    name="category"
                    value={c.id}
                    className="sr-only"
                    checked={category === c.id}
                    onChange={() => {
                      setCategory(c.id);
                      setError(null);
                    }}
                  />
                  <span className="text-lg">
                    {i + 1}. {tr.name}
                  </span>
                  <span className="font-sans text-xs font-normal leading-snug opacity-85">{tr.examples}</span>
                </label>
              );
            })}
          </div>
        </fieldset>

        <fieldset>
          <legend className="label">{copy.setup.canvasLegend}</legend>
          <div className="grid grid-cols-2 gap-3">
            {([32, 64] as const).map((s) => (
              <label key={s} className="choice">
                <input
                  type="radio"
                  name="size"
                  className="sr-only"
                  checked={size === s}
                  onChange={() => setSize(s)}
                />
                <span dir="ltr">{s} × {s}</span>
                <span className="font-sans text-xs font-normal">{copy.canvasSizes[s].badge}</span>
              </label>
            ))}
          </div>
        </fieldset>

        <ul className="space-y-1 border-2 border-dashed border-ink bg-cream-2 p-3 text-sm leading-relaxed">
          {copy.rules.map((rule) => (
            <li key={rule}>• {rule}</li>
          ))}
        </ul>

        {error && (
          <p className="field-error" role="alert">
            {error}
          </p>
        )}
        <div className="flex justify-between gap-3">
          <button type="button" className="btn" onClick={onBack}>
            {copy.setup.back}
          </button>
          <button type="submit" className="btn btn-primary" disabled={busy}>
            {busy ? copy.setup.saving : copy.setup.startDrawing}
            <PixelIcon name="pencil" size={16} />
          </button>
        </div>
      </form>
    </StepFrame>
  );
}
