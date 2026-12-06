"use client";

import { useState } from "react";
import { ApiError, updateProfile } from "@/lib/api";
import { CATEGORIES } from "@/lib/catalog";
import { KITS } from "@/lib/editor/kits";
import type { CategoryId } from "@/lib/types";
import { PixelIcon } from "../pixel-icon";
import { Modal } from "../ui";

/**
 * Category switcher in the studio header. Each category brings its own kit;
 * switching keeps the drawing (one artwork per participant).
 */
export function CategoryTabs({
  value,
  onChange,
  onMessage,
  submitted,
  enabled,
}: {
  value: CategoryId;
  onChange: (c: CategoryId) => void;
  onMessage: (m: string) => void;
  submitted: boolean;
  /** Categories offered by the administrator (the current one always stays visible). */
  enabled?: CategoryId[];
}) {
  const [pending, setPending] = useState<CategoryId | null>(null);
  const [busy, setBusy] = useState(false);
  const target = CATEGORIES.find((c) => c.id === pending);

  async function confirm() {
    if (!pending) return;
    setBusy(true);
    try {
      await updateProfile({ category: pending });
      onChange(pending);
      onMessage(`Category: ${KITS[pending].title.replace(" kit", "")} — new kit unlocked!`);
      setPending(null);
    } catch (err) {
      onMessage(err instanceof ApiError ? err.message : "Could not change the category. Try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <div className="flex flex-wrap" role="tablist" aria-label="Category">
        {CATEGORIES.filter((c) => !enabled || enabled.includes(c.id) || c.id === value).map((c) => {
          const kit = KITS[c.id];
          const active = c.id === value;
          return (
            <button
              key={c.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => !active && setPending(c.id)}
              title={active ? `Your category: ${c.name}` : `Switch to ${c.name} (${kit.title})`}
              className={`-ml-0.5 flex min-h-8 items-center gap-1.5 border-2 border-ink px-2 text-xs font-bold first:ml-0 ${
                active ? "relative z-10 text-ink" : "bg-night-3 text-cream hover:bg-[#33246f]"
              }`}
              style={active ? { background: kit.accent } : undefined}
            >
              <PixelIcon name={kit.icon} size={13} />
              {c.name}
            </button>
          );
        })}
      </div>

      <Modal open={!!pending} onClose={() => setPending(null)} title="Change category?" icon={pending ? KITS[pending].icon : "star"}>
        {target && pending && (
          <div className="space-y-3">
            <p>
              Switch to <strong>{target.name}</strong>: {target.examples}
            </p>
            <div className="border-2 border-ink px-3 py-2 text-sm" style={{ background: `color-mix(in srgb, ${KITS[pending].accent} 30%, #f7f1e3)` }}>
              <p className="font-pixel mb-1 font-bold">{KITS[pending].title} unlocks:</p>
              <ul className="list-disc space-y-0.5 pl-5">
                {KITS[pending].tools.map((t) => (
                  <li key={t.id}>
                    <strong>{t.label}</strong> tool
                  </li>
                ))}
                <li>{KITS[pending].guideLabel} to trace over</li>
                <li>An “In game” preview</li>
              </ul>
            </div>
            <p className="text-sm text-muted">
              Your drawing stays as it is.{submitted ? " Your submitted artwork will be listed under the new category." : ""}
            </p>
            <div className="flex justify-end gap-3">
              <button type="button" className="btn" onClick={() => setPending(null)}>
                Cancel
              </button>
              <button type="button" className="btn btn-primary" onClick={confirm} disabled={busy}>
                {busy ? "Switching…" : `Switch to ${target.name}`}
              </button>
            </div>
          </div>
        )}
      </Modal>
    </>
  );
}
