"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { extractDemoColors, type DemoColorInfo, type DemoLatestStroke } from "@/lib/demo-colors";
import { docToGrid, drawGrid } from "@/lib/pixels";
import type { PixelDoc } from "@/lib/types";
import { PixelIcon } from "../pixel-icon";

/**
 * Compact live bar shown right above the participant's canvas while the
 * animator's demo is active: shows the latest drawn colour + positions, every
 * colour used by the animator (swatch, #HEX, positions) clickable to pick, plus
 * 1-tap controls to inspect exact pixel coordinates or hide the canvas overlay.
 */
export function DemoLiveBanner({
  doc,
  latest,
  guideVisible,
  onToggleGuide,
  onPickColor,
  onOpenInspector,
}: {
  doc: PixelDoc | null;
  latest: DemoLatestStroke | null;
  guideVisible: boolean;
  onToggleGuide: () => void;
  onPickColor: (hex: string) => void;
  onOpenInspector: () => void;
}) {
  const colors = useMemo(() => extractDemoColors(doc), [doc]);

  return (
    <div
      className="panel-dark flex flex-wrap items-center gap-x-2.5 gap-y-1.5 border-cyan px-2.5 py-1.5 text-xs"
      role="region"
      aria-label="Animator live demo colours"
    >
      <span className="badge shrink-0 !bg-cyan !text-ink">
        <PixelIcon name="eye" size={12} /> Demo live
      </span>

      {latest && (
        <button
          type="button"
          onClick={() => onPickColor(latest.hex)}
          className="flex shrink-0 items-center gap-1.5 border-2 border-sun bg-night-3 px-2 py-0.5 text-left text-cream hover:bg-[#33246f]"
          title={`Latest drawn by animator: ${latest.hex.toUpperCase()} at ${latest.summary} — click to use this colour`}
        >
          <span className="font-pixel text-[0.65rem] text-sun">NOW</span>
          <span className="inline-block h-4 w-4 shrink-0 border-2 border-ink" style={{ background: latest.hex }} aria-hidden />
          <span className="font-mono font-bold text-cream">{latest.hex.toUpperCase()}</span>
          <span className="font-mono text-[0.7rem] text-cyan">{latest.summary}</span>
        </button>
      )}

      {colors.length > 0 ? (
        <div className="flex min-w-0 flex-1 items-center gap-1.5 overflow-x-auto py-0.5" role="group" aria-label="Colours used by animator">
          {colors.map((c) => (
            <button
              key={c.hex}
              type="button"
              onClick={() => onPickColor(c.hex)}
              className="flex shrink-0 items-center gap-1.5 border-2 border-ink bg-night px-2 py-0.5 text-cream hover:border-cyan"
              title={`Use ${c.hex.toUpperCase()} — ${c.count} px at ${c.summary}`}
            >
              <span className="inline-block h-4 w-4 shrink-0 border border-ink" style={{ background: c.hex }} aria-hidden />
              <span className="font-mono font-semibold">{c.hex.toUpperCase()}</span>
              <span className="hidden font-mono text-[0.68rem] text-lilac sm:inline">{c.summary}</span>
            </button>
          ))}
        </div>
      ) : (
        <span className="min-w-0 flex-1 text-lilac">Waiting for the animator to draw…</span>
      )}

      <div className="ml-auto flex shrink-0 items-center gap-1.5">
        {colors.length > 0 && (
          <button
            type="button"
            className="btn btn-sm btn-cyan !min-h-8 !px-2 !text-xs"
            onClick={onOpenInspector}
            title="Inspect exact pixel positions and colour codes from the animator's demo"
          >
            <PixelIcon name="picker" size={12} /> Positions
          </button>
        )}
        <button
          type="button"
          className="btn btn-sm btn-ghost !min-h-8 !px-2 !text-xs"
          onClick={onToggleGuide}
          title={guideVisible ? "Hide the faint demo overlay on your canvas" : "Show the faint demo overlay on your canvas"}
        >
          <PixelIcon name={guideVisible ? "eyeOff" : "eye"} size={12} />
          <span className="hidden sm:inline">{guideVisible ? "Hide overlay" : "Show overlay"}</span>
        </button>
      </div>
    </div>
  );
}

/**
 * Interactive inspector of the animator's demo drawing:
 * - Shows the live demo in its TRUE colours (not monochrome tinted)
 * - Hover/tap any pixel on the demo to see its exact (x, y) position + colour swatch + #HEX
 * - Select any used colour to highlight ONLY its pixels on the demo grid and inspect all (x, y) coords
 * - Click "Use" to copy that exact colour into the participant's brush
 */
export function DemoColorInspector({
  doc,
  latest,
  onPickColor,
  compact = false,
  surface = "dark",
}: {
  doc: PixelDoc;
  latest?: DemoLatestStroke | null;
  onPickColor: (hex: string) => void;
  compact?: boolean;
  surface?: "dark" | "light";
}) {
  const colors = useMemo(() => extractDemoColors(doc), [doc]);
  const grid = useMemo(() => docToGrid(doc), [doc]);
  const [selectedHex, setSelectedHex] = useState<string | null>(null);
  const [expandedHex, setExpandedHex] = useState<string | null>(null);
  const [hovered, setHovered] = useState<{ x: number; y: number; hex: string | null } | null>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);

  const activeHex = selectedHex && colors.some((c) => c.hex === selectedHex) ? selectedHex : null;

  // Draw the animator's true-colour demo (dimming non-selected pixels when a colour is focused).
  useEffect(() => {
    const c = canvasRef.current;
    const ctx = c?.getContext("2d");
    if (!c || !ctx) return;
    ctx.clearRect(0, 0, doc.size, doc.size);
    if (!activeHex) {
      drawGrid(ctx, grid, doc.size);
      return;
    }
    for (let i = 0; i < grid.length; i++) {
      const hex = grid[i];
      if (!hex) continue;
      const x = i % doc.size;
      const y = (i - x) / doc.size;
      ctx.globalAlpha = hex.toLowerCase() === activeHex ? 1 : 0.16;
      ctx.fillStyle = hex;
      ctx.fillRect(x, y, 1, 1);
    }
    ctx.globalAlpha = 1;
  }, [doc.size, grid, activeHex]);

  function inspectPointer(e: React.PointerEvent<HTMLCanvasElement>) {
    const r = e.currentTarget.getBoundingClientRect();
    const x = Math.max(0, Math.min(doc.size - 1, Math.floor(((e.clientX - r.left) / r.width) * doc.size)));
    const y = Math.max(0, Math.min(doc.size - 1, Math.floor(((e.clientY - r.top) / r.height) * doc.size)));
    const hex = grid[y * doc.size + x] || null;
    setHovered({ x, y, hex });
  }

  return (
    <div className={compact ? "space-y-2.5" : "grid gap-4 md:grid-cols-[minmax(0,18rem)_1fr]"}>
      {/* Left / Top: Interactive true-colour demo canvas */}
      <div className="space-y-2">
        <div className="checker relative mx-auto aspect-square w-full max-w-[18rem] overflow-hidden border-[3px] border-ink bg-white shadow-[4px_4px_0_#0b0820]">
          <canvas
            ref={canvasRef}
            width={doc.size}
            height={doc.size}
            className="pixelated h-full w-full cursor-crosshair touch-none"
            aria-label="Animator's demo drawing in true colours — hover or tap a pixel to inspect its position and colour code"
            onPointerMove={inspectPointer}
            onPointerDown={(e) => {
              inspectPointer(e);
              const r = e.currentTarget.getBoundingClientRect();
              const x = Math.max(0, Math.min(doc.size - 1, Math.floor(((e.clientX - r.left) / r.width) * doc.size)));
              const y = Math.max(0, Math.min(doc.size - 1, Math.floor(((e.clientY - r.top) / r.height) * doc.size)));
              const hex = grid[y * doc.size + x];
              if (hex) {
                setSelectedHex(hex.toLowerCase());
                onPickColor(hex.toLowerCase());
              }
            }}
            onPointerLeave={() => setHovered(null)}
          />
          {hovered && (
            <span
              aria-hidden
              className="pointer-events-none absolute border-2 border-cyan outline-1 outline-ink"
              style={{
                left: `${(hovered.x / doc.size) * 100}%`,
                top: `${(hovered.y / doc.size) * 100}%`,
                width: `${100 / doc.size}%`,
                height: `${100 / doc.size}%`,
              }}
            />
          )}
        </div>

        {/* Pixel coordinate + colour readout */}
        <div className="flex min-h-8 items-center justify-between gap-2 border-2 border-ink bg-night-3 px-2 py-1 text-xs text-cream">
          {hovered ? (
            <>
              <span className="font-mono text-cyan">
                ({hovered.x}, {hovered.y})
              </span>
              {hovered.hex ? (
                <span className="flex items-center gap-1.5 font-mono font-bold">
                  <span className="inline-block h-3.5 w-3.5 border border-ink" style={{ background: hovered.hex }} />
                  {hovered.hex.toUpperCase()}
                </span>
              ) : (
                <span className="text-lilac">Empty</span>
              )}
            </>
          ) : (
            <span className="text-[0.7rem] text-lilac">
              {doc.size}×{doc.size} demo · hover or tap any pixel to inspect &amp; pick
            </span>
          )}
        </div>
      </div>

      {/* Right / Bottom: Colour list with swatches, #HEX codes & exact pixel positions */}
      <div className="space-y-2">
        {latest && (
          <div className="flex flex-wrap items-center gap-2 border-2 border-sun bg-night-3 px-2.5 py-1.5 text-xs text-cream">
            <span className="badge !bg-sun !text-ink">Latest</span>
            <span className="inline-block h-5 w-5 shrink-0 border-2 border-ink" style={{ background: latest.hex }} />
            <span className="font-mono font-bold">{latest.hex.toUpperCase()}</span>
            <span className="font-mono text-cyan">{latest.summary}</span>
            <button type="button" className="btn btn-sm btn-cyan ml-auto !min-h-8 !px-2 !text-xs" onClick={() => onPickColor(latest.hex)}>
              Use
            </button>
          </div>
        )}

        <div className="flex items-center justify-between gap-2">
          <p className={`font-pixel text-sm font-bold ${surface === "light" ? "text-ink" : "text-cream"}`}>
            Used colours ({colors.length})
          </p>
          {activeHex && (
            <button
              type="button"
              className={`text-xs font-semibold underline underline-offset-2 ${surface === "light" ? "text-violet-deep" : "text-cyan"}`}
              onClick={() => setSelectedHex(null)}
            >
              Show all
            </button>
          )}
        </div>

        {colors.length === 0 ? (
          <p className={`border-2 border-dashed p-3 text-center text-xs ${surface === "light" ? "border-ink text-muted" : "border-night-3 text-lilac"}`}>
            No pixels drawn by the animator yet.
          </p>
        ) : (
          <ul className={`space-y-1.5 overflow-y-auto pr-0.5 ${compact ? "max-h-52" : "max-h-[22rem]"}`}>
            {colors.map((c: DemoColorInfo) => {
              const focused = activeHex === c.hex;
              const expanded = expandedHex === c.hex;
              return (
                <li
                  key={c.hex}
                  className={`border-2 p-2 text-xs transition-colors ${
                    focused ? "border-cyan bg-night-3 text-cream" : "border-ink bg-night text-cream"
                  }`}
                >
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setSelectedHex((cur) => (cur === c.hex ? null : c.hex))}
                      className="flex min-w-0 flex-1 items-center gap-2 text-left"
                      title={focused ? "Show full demo" : `Highlight ${c.hex.toUpperCase()} positions on the demo`}
                    >
                      <span
                        className="inline-block h-6 w-6 shrink-0 border-2 border-ink shadow-[2px_2px_0_#0b0820]"
                        style={{ background: c.hex }}
                        aria-hidden
                      />
                      <span className="min-w-0 flex-1">
                        <span className="flex items-center gap-1.5">
                          <span className="font-mono font-bold text-cream">{c.hex.toUpperCase()}</span>
                          <span className="text-[0.68rem] text-lilac">{c.count} px</span>
                        </span>
                        <span className="block truncate font-mono text-[0.7rem] text-cyan">{c.summary}</span>
                      </span>
                    </button>

                    {c.positions.length > 4 && (
                      <button
                        type="button"
                        className="border-2 border-ink bg-night-2 px-1.5 py-1 text-[0.68rem] font-semibold text-lilac hover:text-cream"
                        aria-expanded={expanded}
                        onClick={() => setExpandedHex((cur) => (cur === c.hex ? null : c.hex))}
                        title="Show exact (x, y) coordinates"
                      >
                        {expanded ? "Less" : "Coords"}
                      </button>
                    )}

                    <button
                      type="button"
                      className="btn btn-sm btn-cyan shrink-0 !min-h-8 !px-2 !text-xs"
                      onClick={() => {
                        setSelectedHex(c.hex);
                        onPickColor(c.hex);
                      }}
                    >
                      Use
                    </button>
                  </div>

                  {expanded && (
                    <p className="mt-1.5 max-h-24 overflow-y-auto border-t border-night-3 pt-1.5 font-mono text-[0.68rem] leading-relaxed text-lilac">
                      {c.positions.slice(0, 80).map(([x, y]) => `(${x},${y})`).join(" ")}
                      {c.positions.length > 80 ? ` … +${c.positions.length - 80} more` : ""}
                    </p>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </div>
  );
}
