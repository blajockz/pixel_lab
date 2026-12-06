"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { StatePatch } from "@/lib/api";
import { DEFAULT_PALETTE } from "@/lib/catalog";
import { docToGrid, emptyGrid, gridToDoc, isEmptyGrid } from "@/lib/pixels";
import type { EventState } from "@/lib/types";
import { Editor } from "../editor/editor";
import { Panel } from "../editor/parts";
import { blankLayer, docStateFrom, useDocument } from "../editor/use-document";
import { PixelIcon } from "../pixel-icon";
import { Switch, Toast } from "../ui";

const DEMO_STEPS = [
  "Block the overall shape of the potion",
  "Draw a clean outline",
  "Pick a palette of 4 to 6 colours",
  "Add shadows",
  "Add highlights",
  "Finish the details",
  "Show the PNG export",
];

/**
 * The speaker draws here with the full studio editor. Every change of the
 * flattened drawing is sent to participants, where it appears as a
 * translucent cyan or magenta layer they cannot edit.
 */
export function GuidePanel({ state, run }: { state: EventState; run: (p: StatePatch, msg?: string) => void }) {
  const guide = state.guide;
  const [initial] = useState(() =>
    guide.doc ? docStateFrom(guide.doc.size, docToGrid(guide.doc)) : docStateFrom(32, emptyGrid(32)),
  );
  const doc = useDocument(initial);
  const { composite, size } = doc;
  const [primary, setPrimary] = useState(DEFAULT_PALETTE[2]);
  const [secondary, setSecondary] = useState(DEFAULT_PALETTE[4]);
  const [toast, setToast] = useState<string | null>(null);
  const [step, setStep] = useState(0);
  const canUse = useCallback(() => null, []);

  // Publish every change (strokes, shapes, undo/redo, layers, clear).
  const first = useRef(true);
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    run({ guide: { doc: gridToDoc(composite, size) } });
  }, [composite, size, run]);

  return (
    <>
      <Editor
        doc={doc}
        primary={primary}
        secondary={secondary}
        onPrimary={setPrimary}
        onSecondary={setSecondary}
        restrictedPalette={null}
        canUse={canUse}
        onMessage={setToast}
        notice={
          <div
            className={`flex flex-wrap items-center gap-2 border-[3px] border-ink px-3 py-2 text-ink shadow-[4px_4px_0_#0b0820] ${
              guide.active ? (guide.color === "cyan" ? "bg-cyan" : "bg-magenta") : "bg-cream-2"
            }`}
          >
            <PixelIcon name={guide.active ? "eye" : "eyeOff"} size={18} />
            <span className="font-pixel font-bold">
              {guide.active ? "Live: participants see this canvas" : "Guide is off: participants don't see this canvas"}
            </span>
          </div>
        }
        leftPanels={
          <>
            <Panel title="Guide broadcast" icon="eye">
              <div className="space-y-3">
                <Switch
                  checked={guide.active}
                  onChange={(v) => run({ guide: { active: v } }, v ? "Guide started" : "Guide stopped")}
                  label="Show to participants"
                />
                <div>
                  <span className="label text-sm">Guide colour</span>
                  <div className="grid grid-cols-2 gap-2">
                    {(["cyan", "magenta"] as const).map((c) => (
                      <button
                        key={c}
                        type="button"
                        className={`btn btn-sm ${c === "cyan" ? "btn-cyan" : "btn-magenta"}`}
                        aria-pressed={guide.color === c}
                        onClick={() => run({ guide: { color: c } })}
                      >
                        {c === "cyan" ? "Cyan" : "Magenta"}
                      </button>
                    ))}
                  </div>
                </div>
                <div>
                  <label htmlFor="g-op" className="label flex justify-between text-sm">
                    <span>Opacity</span>
                    <span>{Math.round(guide.opacity * 100)}%</span>
                  </label>
                  <input
                    id="g-op"
                    type="range"
                    min={10}
                    max={60}
                    step={5}
                    value={Math.round(guide.opacity * 100)}
                    onChange={(e) => run({ guide: { opacity: Number(e.target.value) / 100 } })}
                    className="w-full accent-cyan"
                  />
                  <p className="text-xs text-lilac">Recommended: 20 to 40 %.</p>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  {([32, 64] as const).map((s) => (
                    <button
                      key={s}
                      type="button"
                      className="btn btn-sm"
                      aria-pressed={size === s}
                      onClick={() => {
                        if (s === size) return;
                        if (!isEmptyGrid(composite) && !window.confirm("Start a new demo canvas? The current one is cleared (undo restores it).")) return;
                        doc.commit({ size: s, layers: [blankLayer(s, "Layer 1")], active: 0, selection: null });
                      }}
                    >
                      {s}×{s}
                    </button>
                  ))}
                </div>
                <button
                  type="button"
                  className="btn btn-sm btn-ghost w-full"
                  disabled={isEmptyGrid(composite)}
                  onClick={() => doc.commit((s) => ({ layers: s.layers.map((l) => ({ ...l, grid: emptyGrid(s.size) })), selection: null }))}
                >
                  <PixelIcon name="trash" size={14} /> Clear demo (undoable)
                </button>
              </div>
            </Panel>

            <Panel title="Potion demo · 20 min" icon="star">
              <ol className="space-y-1.5 text-sm">
                {DEMO_STEPS.map((s, i) => (
                  <li key={s}>
                    <button
                      type="button"
                      onClick={() => setStep(i)}
                      className={`flex w-full items-center gap-2 border-2 px-2 py-1 text-left ${
                        i === step ? "border-ink bg-cyan text-ink" : i < step ? "border-transparent text-lilac line-through" : "border-transparent"
                      }`}
                    >
                      <span className="font-pixel w-5">{i + 1}</span> {s}
                    </button>
                  </li>
                ))}
              </ol>
            </Panel>
          </>
        }
      />
      <Toast message={toast} onDone={() => setToast(null)} />
    </>
  );
}
