"use client";

import { briefCopy, isRtlLocale } from "@/lib/brief-i18n";
import { CATEGORIES, constraintInfo } from "@/lib/catalog";
import { KITS } from "@/lib/editor/kits";
import type { CategoryId, ConstraintId } from "@/lib/types";
import { PixelIcon } from "../pixel-icon";
import { Modal } from "../ui";
import { BriefLanguageSwitcher } from "./brief-language-switcher";
import { useBriefLocale } from "./use-brief-locale";

/**
 * Full Challenge Brief modal accessible anytime from the Studio header.
 * Supports instant EN / FR / AR switching with automatic RTL layout for Arabic.
 */
export function ChallengeBriefModal({
  open,
  onClose,
  durationMin = 40,
  competitionStarted = false,
  currentCategory,
  activeConstraintId,
}: {
  open: boolean;
  onClose: () => void;
  durationMin?: number;
  competitionStarted?: boolean;
  currentCategory?: CategoryId | null;
  activeConstraintId?: ConstraintId | null;
}) {
  const [locale, setLocale] = useBriefLocale();
  const copy = briefCopy(locale);
  const rtl = isRtlLocale(locale);
  const activeConstraint = constraintInfo(activeConstraintId);
  const translatedConstraint = activeConstraint ? copy.constraints[activeConstraint.id] : null;
  const chosenCat = competitionStarted && currentCategory ? CATEGORIES.find((c) => c.id === currentCategory) ?? null : null;

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={copy.briefTitle}
      icon="list"
      tone="violet"
      dir={copy.dir}
      lang={locale}
      wide
    >
      <div dir={copy.dir} lang={locale} className="space-y-4">
        {/* Top bar: language selector + key metadata badges */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b-2 border-dashed border-ink/30 pb-3">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="badge !bg-cyan">
              <PixelIcon name="clock" size={12} /> {copy.durationBadge(durationMin)}
            </span>
            <span className="badge !bg-sun">
              <PixelIcon name="grid" size={12} /> {copy.canvasBadge}
            </span>
          </div>
          <BriefLanguageSwitcher locale={locale} onChange={setLocale} />
        </div>

        {/* Brief intro */}
        <p className="text-sm leading-relaxed sm:text-base">{copy.briefIntro(durationMin)}</p>

        {/* Active surprise constraint callout (or explanation before reveal) */}
        {activeConstraint && translatedConstraint ? (
          <section className="border-[3px] border-ink bg-magenta p-3 text-ink shadow-[4px_4px_0_#0b0820]">
            <div className="flex flex-wrap items-center gap-2">
              <PixelIcon name="bolt" size={16} />
              <h3 className="font-pixel text-base font-bold">
                {copy.constraintHeading} · {translatedConstraint.name}
              </h3>
              <span className="badge !bg-cream text-xs">{copy.constraintKinds[activeConstraint.kind]}</span>
            </div>
            <p className="mt-1 text-sm font-medium leading-relaxed">{translatedConstraint.instruction}</p>
            <p className="mt-1.5 text-xs opacity-90">
              {copy.constraintAdaptNote}
              {activeConstraint.kind === "creative" ? ` ${copy.constraintCreativeNote}` : ""}
            </p>
          </section>
        ) : (
          <section className="border-2 border-dashed border-ink bg-cream-2 p-3 text-sm">
            <h3 className="font-pixel mb-1 flex items-center gap-1.5 text-sm font-bold">
              <PixelIcon name="bolt" size={14} /> {copy.constraintHeading}
            </h3>
            <p className="leading-relaxed text-ink/90">{copy.constraintPending}</p>
          </section>
        )}

        {/* Categories stay hidden until the challenge starts; once chosen, only the participant's locked category is shown. */}
        {!competitionStarted ? (
          <section className="border-2 border-dashed border-ink bg-cream-2 p-3 text-sm">
            <h3 className="font-pixel mb-1 flex items-center gap-1.5 text-sm font-bold">
              <PixelIcon name="lock" size={14} /> {copy.categoriesHeading}
            </h3>
            <p className="leading-relaxed text-ink/90">{copy.categoriesHiddenNote}</p>
          </section>
        ) : chosenCat ? (
          <section className="space-y-2">
            <h3 className="font-pixel text-base font-bold">{copy.yourLockedCategoryHeading}</h3>
            {(() => {
              const kit = KITS[chosenCat.id];
              const tr = copy.categories[chosenCat.id];
              return (
                <div
                  className="border-[3px] border-ink p-3 shadow-[3px_3px_0_#0b0820]"
                  style={{ background: `color-mix(in srgb, ${kit.accent} 32%, #fffaf0)` }}
                >
                  <div className="flex items-center gap-1.5">
                    <span
                      className="inline-flex h-6 w-6 shrink-0 items-center justify-center border-2 border-ink"
                      style={{ background: kit.accent }}
                    >
                      <PixelIcon name={kit.icon} size={13} />
                    </span>
                    <span className="font-pixel text-sm font-bold">{tr.name}</span>
                    <span className={`badge !bg-sun !text-[0.65rem] ${rtl ? "mr-auto" : "ml-auto"}`}>
                      <PixelIcon name="lock" size={10} /> {copy.yourCategoryTag}
                    </span>
                  </div>
                  <p className="mt-1.5 text-xs font-semibold leading-snug text-ink">{tr.description}</p>
                  <p className="mt-1 text-[0.72rem] leading-relaxed text-ink/80">
                    {copy.examplesLabel} {tr.examples}
                  </p>
                  <p className="mt-2 text-xs text-muted">{copy.categoryLockedNote}</p>
                </div>
              );
            })()}
          </section>
        ) : null}

        {/* Rules + Judging criteria */}
        <div className="grid gap-3 md:grid-cols-2">
          <section className="border-2 border-ink bg-cream-2 p-3">
            <h3 className="font-pixel mb-2 flex items-center gap-1.5 text-sm font-bold">
              <PixelIcon name="check" size={14} /> {copy.rulesHeading}
            </h3>
            <ul className="space-y-1.5 text-sm leading-relaxed">
              {copy.rules.map((rule) => (
                <li key={rule} className="flex items-start gap-2">
                  <span aria-hidden className="mt-1.5 inline-block h-1.5 w-1.5 shrink-0 bg-violet-deep" />
                  <span>{rule}</span>
                </li>
              ))}
            </ul>
          </section>

          <section className="border-2 border-ink bg-cream-2 p-3">
            <h3 className="font-pixel mb-2 flex items-center gap-1.5 text-sm font-bold">
              <PixelIcon name="star" size={14} /> {copy.criteriaHeading}
            </h3>
            <ul className="space-y-1.5 text-sm leading-relaxed">
              {copy.criteria.map((cr) => (
                <li key={cr.name}>
                  <strong>{cr.name}:</strong> {cr.description}
                </li>
              ))}
            </ul>
          </section>
        </div>

        {/* 3 Winner Awards */}
        <section className="space-y-2">
          <h3 className="font-pixel text-sm font-bold">{copy.awardsHeading}</h3>
          <div className="grid gap-2 sm:grid-cols-3">
            {copy.awards.map((aw, i) => (
              <div
                key={aw.name}
                className="border-2 border-ink bg-white p-2.5 text-xs leading-snug shadow-[2px_2px_0_#0b0820]"
              >
                <span
                  className={`badge mb-1 !text-[0.7rem] ${
                    i === 0 ? "!bg-sun" : i === 1 ? "!bg-cyan" : "!bg-magenta"
                  }`}
                >
                  <PixelIcon name={i === 0 ? "heart" : "star"} size={11} /> {aw.name}
                </span>
                <p className="text-ink/85">{aw.description}</p>
              </div>
            ))}
          </div>
        </section>

        <div className="flex justify-end pt-1">
          <button type="button" className="btn btn-primary" onClick={onClose}>
            {copy.close}
          </button>
        </div>
      </div>
    </Modal>
  );
}
