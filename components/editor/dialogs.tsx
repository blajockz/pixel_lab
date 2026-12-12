"use client";

import { useState } from "react";
import { TOOLS } from "@/lib/editor/tools";
import { usedColors, type Grid } from "@/lib/pixels";
import { PixelIcon } from "../pixel-icon";
import { Modal } from "../ui";

const SHORTCUTS: [string, string][] = [
  ["Ctrl+Z / Ctrl+Y", "Undo / redo"],
  ["Ctrl+C / Ctrl+X / Ctrl+V", "Copy / cut / paste"],
  ["Delete", "Erase the selected pixels"],
  ["Ctrl+A / Ctrl+D", "Select all / deselect"],
  ["Ctrl+Shift+I", "Invert the selection"],
  ["Arrow keys", "Nudge the selection (or layer) by 1 px — Shift: 4 px"],
  ["X", "Swap primary and secondary colours"],
  ["[ / ]", "Smaller / bigger brush"],
  ["Space (hold)", "Pan the canvas with any tool"],
  ["Alt (hold)", "Pick a colour with any brush"],
  ["Right-click", "Draw with the secondary colour"],
  ["Shift (shapes)", "Square, circle or 45° line"],
  ["Ctrl (shapes)", "Draw from the center"],
  ["Shift / Alt (select)", "Add to / remove from the selection"],
  ["+ / − / 0", "Zoom in / out / fit"],
  ["Ctrl+wheel, pinch", "Zoom at the cursor"],
  ["#", "Show / hide the pixel grid"],
  ["Ctrl+Shift+N", "New layer"],
  ["?", "This help"],
];

export function ShortcutsDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  return (
    <Modal open={open} onClose={onClose} title="Tools & shortcuts" icon="help" wide>
      <div className="grid gap-6 md:grid-cols-2">
        <section>
          <h3 className="font-pixel mb-2 text-lg font-bold">Tools</h3>
          <ul className="space-y-2 text-sm">
            {TOOLS.map((t) => (
              <li key={t.id} className="flex gap-2">
                <span className="flex w-28 shrink-0 items-center gap-1.5 font-semibold">
                  <PixelIcon name={t.icon} size={14} /> {t.label}
                  {t.key && <kbd className="ml-auto border border-ink bg-cream-2 px-1 font-mono text-xs">{t.key}</kbd>}
                </span>
                <span className="text-muted">{t.hint}</span>
              </li>
            ))}
          </ul>
        </section>
        <section>
          <h3 className="font-pixel mb-2 text-lg font-bold">Shortcuts</h3>
          <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1.5 text-sm">
            {SHORTCUTS.map(([k, v]) => (
              <div key={k} className="contents">
                <dt>
                  <kbd className="border border-ink bg-cream-2 px-1 font-mono text-xs whitespace-nowrap">{k}</kbd>
                </dt>
                <dd>{v}</dd>
              </div>
            ))}
          </dl>
          <h3 className="font-pixel mb-2 mt-5 text-lg font-bold">Pixel-art tips</h3>
          <ul className="list-disc space-y-1 pl-5 text-sm">
            <li>Start with the silhouette, then the outline, then colours.</li>
            <li>Keep 4 to 8 colours: one base, one shadow, one highlight per material.</li>
            <li>Check the Preview panel: the subject must read at 1×.</li>
            <li>Use a separate layer for the outline so you can fix colours freely.</li>
          </ul>
        </section>
      </div>
    </Modal>
  );
}

/** Replace every pixel of one colour by another, on all layers. */
export function ReplaceColorDialog(props: {
  open: boolean;
  onClose: () => void;
  composite: Grid;
  palette: string[];
  primary: string;
  canUse: (c: string, grid: Grid) => string | null;
  onApply: (from: string, to: string) => void;
}) {
  return (
    <Modal open={props.open} onClose={props.onClose} title="Replace a colour" icon="replace">
      {props.open && <ReplaceColorBody {...props} />}
    </Modal>
  );
}

function ReplaceColorBody({
  onClose,
  composite,
  palette,
  primary,
  canUse,
  onApply,
}: {
  onClose: () => void;
  composite: Grid;
  palette: string[];
  primary: string;
  canUse: (c: string, grid: Grid) => string | null;
  onApply: (from: string, to: string) => void;
}) {
  const used = [...usedColors(composite)];
  const [from, setFrom] = useState<string | null>(null);
  const [to, setTo] = useState<string>(primary);
  const targets = [...new Set([primary, ...palette])];
  const count = from ? composite.filter((c) => c === from).length : 0;
  const blocked = to ? canUse(to, composite.map((c) => (c === from ? "" : c))) : null;

  const chip = (c: string, selected: boolean, onPick: () => void) => (
    <button
      key={c}
      type="button"
      aria-pressed={selected}
      aria-label={c}
      title={c.toUpperCase()}
      onClick={onPick}
      className={`aspect-square min-h-10 border-2 border-ink sm:min-h-8 ${selected ? "outline-3 outline-offset-1 outline-violet" : ""}`}
      style={{ background: c }}
    />
  );

  return (
    <div className="space-y-4">
      <div>
        <p className="label">1. Colour to replace</p>
        {used.length ? (
          <div className="grid grid-cols-6 gap-1.5 sm:grid-cols-8">{used.map((c) => chip(c, c === from, () => setFrom(c)))}</div>
        ) : (
          <p className="text-sm">Your drawing is empty.</p>
        )}
      </div>
      <div>
        <p className="label">2. New colour</p>
        <div className="grid grid-cols-6 gap-1.5 sm:grid-cols-8">{targets.map((c) => chip(c, c === to, () => setTo(c)))}</div>
      </div>
      {from && (
        <p className="text-sm">
          {count} pixel{count === 1 ? "" : "s"} will change, on every layer.
        </p>
      )}
      {blocked && <p className="field-error">{blocked}</p>}
      <div className="flex justify-end gap-3">
        <button type="button" className="btn" onClick={onClose}>
          Cancel
        </button>
        <button
          type="button"
          className="btn btn-primary"
          disabled={!from || !to || from === to || !!blocked}
          onClick={() => {
            onApply(from!, to);
            setFrom(null);
            onClose();
          }}
        >
          Replace
        </button>
      </div>
    </div>
  );
}
