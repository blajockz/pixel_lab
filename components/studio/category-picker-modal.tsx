"use client";

import { useState } from "react";
import { ApiError, updateProfile } from "@/lib/api";
import { CATEGORIES } from "@/lib/catalog";
import { KITS } from "@/lib/editor/kits";
import type { CategoryId } from "@/lib/types";
import { PixelIcon } from "../pixel-icon";
import { Modal } from "../ui";

/**
 * Shown automatically inside the Studio the moment the admin starts the
 * competition (when the participant entered during warm-up/demo without a
 * category yet). Lets them choose a category and optionally start fresh.
 */
export function CompetitionCategoryModal({
  open,
  onClose,
  enabled,
  hasWarmupWork,
  onPicked,
}: {
  open: boolean;
  onClose: () => void;
  enabled?: CategoryId[];
  hasWarmupWork: boolean;
  onPicked: (category: CategoryId, startFresh: boolean) => void;
}) {
  return (
    <Modal open={open} onClose={onClose} title="Competition started! Pick your category" icon="star" tone="cyan" wide>
      {open && (
        <CompetitionCategoryBody
          onClose={onClose}
          enabled={enabled}
          hasWarmupWork={hasWarmupWork}
          onPicked={onPicked}
        />
      )}
    </Modal>
  );
}

function CompetitionCategoryBody({
  onClose,
  enabled,
  hasWarmupWork,
  onPicked,
}: {
  onClose: () => void;
  enabled?: CategoryId[];
  hasWarmupWork: boolean;
  onPicked: (category: CategoryId, startFresh: boolean) => void;
}) {
  const offered = CATEGORIES.filter((c) => !enabled || enabled.includes(c.id));
  const [selected, setSelected] = useState<CategoryId | null>(null);
  const [startFresh, setStartFresh] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function confirm(e: React.FormEvent) {
    e.preventDefault();
    if (!selected) {
      setError("Pick a category to join the competition.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await updateProfile({ category: selected });
      onPicked(selected, startFresh);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not save your category. Try again.");
      setBusy(false);
    }
  }

  return (
    <form onSubmit={confirm} noValidate className="space-y-4">
      <p className="leading-relaxed">
        The competition is now live! Choose the category you want to compete in. Each category unlocks its own starter kit
        and guides.
      </p>

      <fieldset>
        <legend className="label">Choose your category</legend>
        <div className="grid gap-3 sm:grid-cols-3">
          {offered.map((c, i) => {
            const kit = KITS[c.id];
            const active = selected === c.id;
            return (
              <label
                key={c.id}
                className="choice !flex-col !items-start !justify-start !gap-1.5 !p-3 text-left"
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
                  {i + 1}. {c.name}
                </span>
                <span className="font-sans text-xs font-normal leading-snug opacity-90">{c.examples}</span>
              </label>
            );
          })}
        </div>
      </fieldset>

      {hasWarmupWork && (
        <label className="flex cursor-pointer items-start gap-2.5 border-2 border-dashed border-ink bg-cream-2 p-3 text-sm">
          <input
            type="checkbox"
            checked={startFresh}
            onChange={(e) => setStartFresh(e.target.checked)}
            className="mt-0.5 h-5 w-5 shrink-0 accent-violet"
          />
          <span>
            <strong>Start with a fresh blank canvas</strong> (clears your warm-up / demo drawing — undoable with Ctrl+Z).
          </span>
        </label>
      )}

      {error && (
        <p className="field-error" role="alert">
          {error}
        </p>
      )}

      <div className="flex flex-wrap justify-end gap-3">
        <button type="button" className="btn" onClick={onClose} disabled={busy}>
          Later
        </button>
        <button type="submit" className="btn btn-primary" disabled={busy}>
          <PixelIcon name="pencil" size={16} />
          {busy ? "Saving…" : "Confirm category"}
        </button>
      </div>
    </form>
  );
}
