"use client";

import { useState } from "react";
import { ApiError, updateProfile } from "@/lib/api";
import { briefCopy, type BriefLocale } from "@/lib/brief-i18n";
import { CATEGORIES } from "@/lib/catalog";
import { KITS } from "@/lib/editor/kits";
import { docToGrid, downloadDataUrl, gridToPngDataUrl, safeFilename } from "@/lib/pixels";
import type { CanvasSize, CategoryId, PixelDoc } from "@/lib/types";
import { Artwork } from "../artwork";
import { PixelIcon } from "../pixel-icon";
import { Modal } from "../ui";
import { BriefLanguageSwitcher } from "./brief-language-switcher";
import { useBriefLocale } from "./use-brief-locale";

/**
 * Competition Start Wizard POP-UP, triggered automatically once at the
 * beginning of the challenge:
 *   Step 1 (when warm-up/demo art exists): preview + "Download my demo art" +
 *           confirmation that it's saved locally -> "Clear canvas & choose category"
 *   Step 2: choose your competition category (with small description + ideas),
 *           canvas size, and challenge rules -> start drawing!
 */
export function CompetitionCategoryModal({
  open,
  onClose,
  required = true,
  enabled,
  currentSize,
  demoDoc,
  pseudonym,
  onClearCanvas,
  onComplete,
}: {
  open: boolean;
  onClose: () => void;
  /** When true, the participant must complete the wizard and cannot dismiss it. */
  required?: boolean;
  enabled?: CategoryId[];
  currentSize: CanvasSize;
  /** Non-null when the participant drew something during warm-up/demo. */
  demoDoc: PixelDoc | null;
  pseudonym: string;
  /** Called right as the participant moves from Step 1 (demo save/download) to Step 2 (competition). */
  onClearCanvas: () => void;
  onComplete: (category: CategoryId, size: CanvasSize) => void;
}) {
  const [locale, setLocale] = useBriefLocale();
  const [step, setStep] = useState<"demo" | "category">(demoDoc ? "demo" : "category");
  const [wasOpen, setWasOpen] = useState(open);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) setStep(demoDoc ? "demo" : "category");
  }

  const copy = briefCopy(locale);
  const title = step === "demo" ? copy.competitionModal.demoTitle : copy.competitionModal.title;

  return (
    <Modal
      open={open}
      onClose={onClose}
      dismissible={!required}
      title={title}
      icon={step === "demo" ? "download" : "star"}
      tone={step === "demo" ? "magenta" : "cyan"}
      dir={copy.dir}
      lang={locale}
      wide
    >
      {open && (
        <CompetitionWizardBody
          locale={locale}
          onLocaleChange={setLocale}
          step={step}
          hasDemoStep={!!demoDoc}
          required={required}
          demoDoc={demoDoc}
          pseudonym={pseudonym}
          currentSize={currentSize}
          enabled={enabled}
          onClearAndAdvance={() => {
            onClearCanvas();
            setStep("category");
          }}
          onClose={onClose}
          onComplete={onComplete}
        />
      )}
    </Modal>
  );
}

function CompetitionWizardBody({
  locale,
  onLocaleChange,
  step,
  hasDemoStep,
  required,
  demoDoc,
  pseudonym,
  currentSize,
  enabled,
  onClearAndAdvance,
  onClose,
  onComplete,
}: {
  locale: BriefLocale;
  onLocaleChange: (next: BriefLocale) => void;
  step: "demo" | "category";
  hasDemoStep: boolean;
  required: boolean;
  demoDoc: PixelDoc | null;
  pseudonym: string;
  currentSize: CanvasSize;
  enabled?: CategoryId[];
  onClearAndAdvance: () => void;
  onClose: () => void;
  onComplete: (category: CategoryId, size: CanvasSize) => void;
}) {
  const copy = briefCopy(locale);
  const offered = CATEGORIES.filter((c) => !enabled || enabled.includes(c.id));
  const [downloaded, setDownloaded] = useState(false);
  const [selected, setSelected] = useState<CategoryId | null>(null);
  const [size, setSize] = useState<CanvasSize>(currentSize);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  function downloadDemoPng() {
    if (!demoDoc) return;
    downloadDataUrl(
      gridToPngDataUrl(docToGrid(demoDoc), demoDoc.size, 16),
      `${safeFilename(`${pseudonym}-demo-art`)}.png`,
    );
    setDownloaded(true);
  }

  async function confirm(e: React.FormEvent) {
    e.preventDefault();
    if (!selected) {
      setError(copy.competitionModal.pickCategoryError);
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await updateProfile({ category: selected });
      onComplete(selected, size);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : copy.competitionModal.saveError);
      setBusy(false);
    }
  }

  return (
    <div dir={copy.dir} lang={locale} className="space-y-4">
      {/* Top wizard bar: step indicators + EN/FR/AR switcher */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b-2 border-dashed border-ink/30 pb-3">
        {hasDemoStep ? (
          <div className="flex flex-wrap items-center gap-1.5" aria-label="Wizard progress">
            <span className={`badge ${step === "demo" ? "!bg-magenta" : "!bg-success"}`}>
              {step === "category" && <PixelIcon name="check" size={11} />}
              {copy.competitionModal.stepDemoLabel}
            </span>
            <span aria-hidden className="font-pixel text-xs text-muted">
              {copy.dir === "rtl" ? "←" : "→"}
            </span>
            <span className={`badge ${step === "category" ? "!bg-cyan" : "!bg-cream-2 text-muted"}`}>
              {copy.competitionModal.stepCategoryLabel}
            </span>
          </div>
        ) : (
          <span className="badge !bg-cyan">
            <PixelIcon name="star" size={12} /> {copy.competitionModal.categoryLegend}
          </span>
        )}
        <BriefLanguageSwitcher locale={locale} onChange={onLocaleChange} />
      </div>

      {step === "demo" && demoDoc ? (
        <div className="grid items-center gap-5 sm:grid-cols-[13rem_1fr]">
          <div className="mx-auto w-full max-w-[13rem] space-y-1.5">
            <Artwork doc={demoDoc} label="Your warm-up demo artwork" />
            <p className="text-center font-mono text-xs text-muted">
              {demoDoc.size}×{demoDoc.size}
            </p>
          </div>

          <div className="space-y-4">
            <p className="leading-relaxed">{copy.competitionModal.demoIntro}</p>

            <div className="flex flex-wrap items-center gap-2.5">
              <button type="button" className="btn btn-cyan" onClick={downloadDemoPng}>
                <PixelIcon name="download" size={16} />
                {copy.competitionModal.downloadDemoPng}
              </button>
              {downloaded && (
                <span className="badge !bg-success">
                  <PixelIcon name="check" size={12} /> {copy.competitionModal.downloadedBadge}
                </span>
              )}
            </div>

            <p className="border-2 border-dashed border-ink bg-cream-2 p-2.5 text-xs leading-relaxed">
              <PixelIcon name="check" size={12} className="mr-1 inline" />
              {copy.competitionModal.savedLocallyNote}
            </p>

            <div className="flex flex-wrap justify-end gap-2 pt-1">
              <button
                type="button"
                className="btn btn-primary w-full sm:w-auto"
                onClick={onClearAndAdvance}
                autoFocus
              >
                <PixelIcon name="play" size={15} />
                {copy.competitionModal.clearAndContinue}
              </button>
            </div>
          </div>
        </div>
      ) : (
        <form onSubmit={confirm} noValidate className="space-y-4">
          <p className="leading-relaxed">{copy.competitionModal.intro}</p>

          <fieldset>
            <legend className="label">{copy.competitionModal.categoryLegend}</legend>
            <div className="grid gap-3 sm:grid-cols-3">
              {offered.map((c, i) => {
                const kit = KITS[c.id];
                const tr = copy.categories[c.id];
                const active = selected === c.id;
                return (
                  <label
                    key={c.id}
                    className={`choice !flex-col !items-start !justify-start !gap-1.5 !p-3 ${
                      copy.dir === "rtl" ? "text-right" : "text-left"
                    }`}
                    style={active ? { background: kit.accent, color: "#0b0820" } : undefined}
                  >
                    <input
                      type="radio"
                      name="competition-category"
                      value={c.id}
                      className="sr-only"
                      checked={active}
                      onChange={() => {
                        setSelected(c.id);
                        setError(null);
                      }}
                    />
                    <span className="flex items-center gap-1.5 text-lg">
                      <PixelIcon name={kit.icon} size={16} />
                      {i + 1}. {tr.name}
                    </span>
                    <span className="font-sans text-xs font-semibold leading-snug">{tr.description}</span>
                    <span className="font-sans text-[0.72rem] font-normal leading-snug opacity-85">
                      {copy.examplesLabel} {tr.examples}
                    </span>
                  </label>
                );
              })}
            </div>
          </fieldset>

          <fieldset>
            <legend className="label">{copy.competitionModal.canvasLegend}</legend>
            <div className="grid grid-cols-2 gap-3">
              {([32, 64] as const).map((s) => (
                <label key={s} className="choice !flex-col !gap-0.5 !py-2">
                  <input
                    type="radio"
                    name="wizard-canvas-size"
                    className="sr-only"
                    checked={size === s}
                    onChange={() => setSize(s)}
                  />
                  <span dir="ltr" className="text-base">
                    {s} × {s}
                  </span>
                  <span className="font-sans text-xs font-normal opacity-85">{copy.canvasSizes[s].badge}</span>
                </label>
              ))}
            </div>
          </fieldset>

          <div className="border-2 border-dashed border-ink bg-cream-2 p-3 text-sm">
            <p className="font-pixel mb-1 font-bold">{copy.rulesHeading}</p>
            <ul className="space-y-0.5 leading-relaxed">
              {copy.rules.map((rule) => (
                <li key={rule}>• {rule}</li>
              ))}
            </ul>
          </div>

          <p className="flex items-start gap-2 border-2 border-ink bg-sun/85 px-3 py-2 text-xs font-semibold leading-snug text-ink">
            <PixelIcon name="lock" size={14} className="mt-0.5 shrink-0" />
            <span>{copy.competitionModal.lockWarning}</span>
          </p>

          {error && (
            <p className="field-error" role="alert">
              {error}
            </p>
          )}

          <div className="flex flex-wrap justify-end gap-3">
            {!required && (
              <button type="button" className="btn" onClick={onClose} disabled={busy}>
                {copy.competitionModal.later}
              </button>
            )}
            <button type="submit" className="btn btn-primary" disabled={busy}>
              <PixelIcon name="pencil" size={16} />
              {busy ? copy.competitionModal.saving : copy.competitionModal.confirm}
            </button>
          </div>
        </form>
      )}
    </div>
  );
}
