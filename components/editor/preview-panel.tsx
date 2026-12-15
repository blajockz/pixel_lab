"use client";

import { useEffect, useRef, useState } from "react";
import { drawGrid, type Grid } from "@/lib/pixels";
import { Panel, Segmented } from "./parts";

const BACKGROUNDS = {
  checker: "",
  dark: "#0f0a26",
  light: "#f7f1e3",
} as const;

/**
 * Live preview at real size (readability is a jury criterion). When the host
 * provides a reference (e.g. the speaker's demo during the challenge), a
 * "Reference" tab appears and is shown as soon as it becomes available.
 */
type Tab = "preview" | "scene" | "reference";

export function PreviewPanel({
  grid,
  size,
  reference,
  scene,
}: {
  grid: Grid;
  size: number;
  reference?: React.ReactNode | null;
  /** Category "in game" scene (inventory, platform, riad…). */
  scene?: React.ReactNode | null;
}) {
  const ref1 = useRef<HTMLCanvasElement>(null);
  const ref2 = useRef<HTMLCanvasElement>(null);
  const [bg, setBg] = useState<keyof typeof BACKGROUNDS>("checker");
  const hasRef = !!reference;
  const hasScene = !!scene;
  const [tab, setTab] = useState<Tab>(hasRef ? "reference" : hasScene ? "scene" : "preview");
  // Switch to the reference when it appears (derived from props, no effect needed).
  const [prevHasRef, setPrevHasRef] = useState(hasRef);
  if (hasRef !== prevHasRef) {
    setPrevHasRef(hasRef);
    setTab(hasRef ? "reference" : hasScene ? "scene" : "preview");
  }
  const showing: Tab = (tab === "reference" && !hasRef) || (tab === "scene" && !hasScene) ? "preview" : tab;
  const tabs: { value: Tab; label: string }[] = [
    ...(hasScene ? [{ value: "scene" as const, label: "In game" }] : []),
    { value: "preview", label: "1× / 3×" },
    ...(hasRef ? [{ value: "reference" as const, label: "Reference" }] : []),
  ];

  useEffect(() => {
    if (showing !== "preview") return;
    for (const c of [ref1.current, ref2.current]) {
      const ctx = c?.getContext("2d");
      if (ctx) drawGrid(ctx, grid, size);
    }
  }, [grid, size, showing]);

  const scale = size === 64 ? 2 : 3;
  const style = (s: number) => ({ width: size * s, height: size * s, background: BACKGROUNDS[bg] || undefined });

  return (
    <Panel title={hasRef ? "Preview & reference" : "Preview"} icon="eye" openWhen={hasRef ? undefined : "(min-height: 860px)"}>
      {tabs.length > 1 && (
        <div className="mb-2">
          <Segmented label="Show" value={showing} onChange={setTab} options={tabs} />
        </div>
      )}
      {showing === "reference" ? (
        reference
      ) : showing === "scene" ? (
        scene
      ) : (
        <div className="flex flex-wrap items-end gap-3" title="Is your subject recognisable this small? The jury checks readability.">
          <figure className="text-center">
            <canvas ref={ref1} width={size} height={size} className={`pixelated border-2 border-ink ${bg === "checker" ? "checker" : ""}`} style={style(1)} />
            <figcaption className="text-[0.65rem] text-lilac">1×</figcaption>
          </figure>
          <figure className="text-center">
            <canvas ref={ref2} width={size} height={size} className={`pixelated border-2 border-ink ${bg === "checker" ? "checker" : ""}`} style={style(scale)} />
            <figcaption className="text-[0.65rem] text-lilac">{scale}×</figcaption>
          </figure>
          <div className="ml-auto flex flex-col gap-1 self-center" role="radiogroup" aria-label="Preview background">
            {(
              [
                ["checker", "None"],
                ["dark", "Dark"],
                ["light", "Light"],
              ] as const
            ).map(([v, l]) => (
              <button
                key={v}
                type="button"
                role="radio"
                aria-checked={bg === v}
                onClick={() => setBg(v)}
                className={`min-h-9 border-2 border-ink px-2 text-xs font-semibold lg:min-h-7 ${bg === v ? "bg-cyan text-ink" : "bg-night-3 text-cream"}`}
              >
                {l}
              </button>
            ))}
          </div>
        </div>
      )}
    </Panel>
  );
}
