"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { extractDemoColors, type DemoColorInfo, type DemoLatestStroke } from "@/lib/demo-colors";
import {
  describeLearningEntry,
  distinctToolsInOrder,
  type DemoLearningEntry,
  type DemoTelemetry,
  type DemoToolSettings,
} from "@/lib/demo-telemetry";
import type { Symmetry } from "@/lib/editor/raster";
import { SYMMETRY_LABEL, toolInfo, type ToolId } from "@/lib/editor/tools";
import { docToGrid, drawGrid } from "@/lib/pixels";
import type { PixelDoc } from "@/lib/types";
import { PixelIcon } from "../pixel-icon";

export type HostMatchPayload = {
  tool?: ToolId;
  settings?: DemoToolSettings;
  symmetry?: Symmetry;
  preset?: string;
  primary?: string;
  secondary?: string;
  label?: string;
};

/**
 * Compact floating HUD chip pinned over the top-left of the participant's canvas
 * while the host demo is live, so learners immediately see when the host switches
 * tools (e.g. Pencil -> Line) without taking their eyes off the canvas.
 */
export function HostToolCanvasBadge({
  telemetry,
  onMatchHost,
}: {
  telemetry: DemoTelemetry | null | undefined;
  onMatchHost: (payload: HostMatchPayload) => void;
}) {
  const current = telemetry?.current;
  if (!current) return null;
  const info = toolInfo(current.tool);
  return (
    <div
      key={`${current.tool}-${current.detail}-${current.symmetry}`}
      className="pop-in pointer-events-auto inline-flex max-w-full flex-wrap items-center gap-1.5 border-[3px] border-ink bg-night-2/95 px-2.5 py-1 text-xs text-cream shadow-[4px_4px_0_#0b0820] backdrop-blur-[2px]"
      role="status"
      aria-live="polite"
    >
      <span className="inline-block h-2 w-2 shrink-0 animate-pulse bg-magenta" aria-hidden />
      <span className="font-pixel text-[0.65rem] uppercase text-cyan">Host:</span>
      <span className="inline-flex items-center gap-1 font-pixel text-sm font-bold text-sun">
        <PixelIcon name={info.icon} size={14} />
        {info.label}
      </span>
      {info.key && (
        <kbd className="border border-ink bg-cream px-1 font-mono text-[0.62rem] font-bold text-ink">
          {info.key}
        </kbd>
      )}
      {current.detail && <span className="text-[0.68rem] text-lilac">· {current.detail}</span>}
      {current.symmetry !== "none" && (
        <span className="badge !bg-sun !py-0 !text-[0.62rem] !text-ink">
          {SYMMETRY_LABEL[current.symmetry]}
        </span>
      )}
      <span
        className="inline-block h-3.5 w-3.5 shrink-0 border border-ink"
        style={{ background: current.primary }}
        title={current.primary.toUpperCase()}
        aria-hidden
      />
      <button
        type="button"
        className="btn btn-sm btn-magenta !min-h-6 !px-1.5 !py-0 !text-[0.65rem]"
        onClick={() =>
          onMatchHost({
            tool: current.tool,
            settings: current.settings,
            symmetry: current.symmetry,
            preset: current.paletteId,
            primary: current.primary,
            secondary: current.secondary,
            label: `${info.label}${info.key ? ` (${info.key})` : ""}`,
          })
        }
      >
        Use
      </button>
    </div>
  );
}

/**
 * Compact live Host Demo HUD shown right above the participant's canvas while
 * the host's demo is active:
 *   - Shows what tool, shortcut, settings, symmetry & colour the host is using RIGHT NOW
 *   - Pops a brief educational callout whenever the host switches tools or runs an action
 *   - Displays the chronological learning trail in order (#1 -> #N) — every chip clickable
 *   - Displays colours used by the host + 1-click "Match host" & full Learning Log inspector
 */
export function DemoLiveBanner({
  doc,
  telemetry,
  latest,
  guideVisible,
  onToggleGuide,
  onPickColor,
  onMatchHost,
  onOpenInspector,
}: {
  doc: PixelDoc | null;
  telemetry: DemoTelemetry | null | undefined;
  latest: DemoLatestStroke | null;
  guideVisible: boolean;
  onToggleGuide: () => void;
  onPickColor: (hex: string) => void;
  onMatchHost: (payload: HostMatchPayload) => void;
  onOpenInspector: (initialTab?: "order" | "colors") => void;
}) {
  const colors = useMemo(() => extractDemoColors(doc), [doc]);
  const current = telemetry?.current ?? null;
  const history = useMemo(() => telemetry?.history ?? [], [telemetry]);
  const currentTool = current ? toolInfo(current.tool) : null;
  const newestEntry = history.length > 0 ? history[history.length - 1] : null;
  const newestSeq = newestEntry?.seq ?? 0;

  // Brief non-blocking callout when the host switches to a new tool / action / step.
  // Keyed purely on `newestSeq` so drawing strokes with the same tool (incrementing `uses`)
  // never cancel the callout before it finishes showing.
  const [calloutEntry, setCalloutEntry] = useState<DemoLearningEntry | null>(null);
  const newestEntryRef = useRef<DemoLearningEntry | null>(newestEntry);
  useEffect(() => {
    newestEntryRef.current = newestEntry;
  });
  const lastSeenSeq = useRef<number>(newestSeq);
  useEffect(() => {
    if (newestSeq === 0 || newestSeq === lastSeenSeq.current) return;
    lastSeenSeq.current = newestSeq;
    const entry = newestEntryRef.current;
    if (!entry) return;
    const show = setTimeout(() => setCalloutEntry(entry), 0);
    const hide = setTimeout(() => setCalloutEntry((cur) => (cur?.seq === newestSeq ? null : cur)), 5500);
    return () => {
      clearTimeout(show);
      clearTimeout(hide);
    };
  }, [newestSeq]);

  const calloutDesc = calloutEntry ? describeLearningEntry(calloutEntry) : null;
  const trailPreview = history.slice(-8);

  return (
    <div className="space-y-1.5" role="region" aria-label="Host live demo guide">
      <div className="panel-dark space-y-1.5 border-cyan px-2.5 py-1.5 text-xs">
        {/* Row 1: Live host tool + settings + colour + Match host + controls */}
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1.5">
          <span className="badge shrink-0 !bg-cyan !text-ink">
            <PixelIcon name="eye" size={12} /> Demo live
          </span>

          {current && currentTool ? (
            <div className="flex flex-wrap items-center gap-1.5 border-[3px] border-ink bg-sun px-2 py-0.5 text-ink shadow-[2px_2px_0_#0b0820]">
              <span className="inline-block h-2 w-2 animate-pulse rounded-none bg-magenta outline outline-1 outline-ink" aria-hidden />
              <span className="font-pixel text-[0.68rem] font-bold uppercase">Host tool:</span>
              <span className="inline-flex items-center gap-1 font-pixel text-sm font-bold">
                <PixelIcon name={currentTool.icon} size={15} />
                {currentTool.label}
              </span>
              {currentTool.key && (
                <kbd className="border border-ink bg-cream px-1 font-mono text-[0.65rem] font-bold text-ink">
                  {currentTool.key}
                </kbd>
              )}
              {current.detail && <span className="font-semibold text-ink/80">· {current.detail}</span>}
              {current.symmetry !== "none" && (
                <span className="badge !bg-cyan !py-0 !text-[0.65rem] !text-ink">
                  Mirror: {SYMMETRY_LABEL[current.symmetry]}
                </span>
              )}
              <button
                type="button"
                onClick={() => onPickColor(current.primary)}
                className="inline-flex items-center gap-1 border border-ink bg-night px-1.5 py-0.5 font-mono text-[0.7rem] font-bold text-cream hover:border-cyan"
                title={`Host colour: ${current.primary.toUpperCase()} — click to pick`}
              >
                <span className="inline-block h-3.5 w-3.5 border border-ink" style={{ background: current.primary }} aria-hidden />
                {current.primary.toUpperCase()}
              </button>
              <button
                type="button"
                className="btn btn-sm btn-primary !min-h-6 !px-2 !py-0 !text-[0.7rem]"
                title={`Switch your editor to ${currentTool.label} with the host's settings and colour`}
                onClick={() =>
                  onMatchHost({
                    tool: current.tool,
                    settings: current.settings,
                    symmetry: current.symmetry,
                    preset: current.paletteId,
                    primary: current.primary,
                    secondary: current.secondary,
                    label: `${currentTool.label}${currentTool.key ? ` (${currentTool.key})` : ""}`,
                  })
                }
              >
                Use {currentTool.label}
              </button>
            </div>
          ) : latest ? (
            <button
              type="button"
              onClick={() => onPickColor(latest.hex)}
              className="flex shrink-0 items-center gap-1.5 border-2 border-sun bg-night-3 px-2 py-0.5 text-left text-cream hover:bg-[#33246f]"
              title={`Latest drawn by host: ${latest.hex.toUpperCase()} at ${latest.summary} — click to use this colour`}
            >
              <span className="font-pixel text-[0.65rem] text-sun">NOW</span>
              <span className="inline-block h-4 w-4 shrink-0 border-2 border-ink" style={{ background: latest.hex }} aria-hidden />
              <span className="font-mono font-bold text-cream">{latest.hex.toUpperCase()}</span>
              <span className="font-mono text-[0.7rem] text-cyan">{latest.summary}</span>
            </button>
          ) : (
            <span className="text-lilac">Waiting for the host to start drawing…</span>
          )}

          {current?.demoStep && (
            <span
              className="badge max-w-[18rem] truncate !bg-violet !text-white"
              title={`Step ${current.demoStep.index + 1}/${current.demoStep.total}: ${current.demoStep.title}`}
            >
              <PixelIcon name="star" size={11} />
              Step {current.demoStep.index + 1}/{current.demoStep.total}: {current.demoStep.title}
            </span>
          )}

          <div className="ml-auto flex shrink-0 items-center gap-1.5">
            <button
              type="button"
              className="btn btn-sm btn-cyan !min-h-8 !px-2 !text-xs"
              onClick={() => onOpenInspector("order")}
              title="Open the host's full learning order timeline, tools used, and exact pixel positions"
            >
              <PixelIcon name="list" size={12} />
              <span>Steps ({history.length})</span>
            </button>
            {colors.length > 0 && (
              <button
                type="button"
                className="btn btn-sm btn-ghost !min-h-8 !px-2 !text-xs"
                onClick={() => onOpenInspector("colors")}
                title="Inspect exact pixel positions and colour codes from the host's demo"
              >
                <PixelIcon name="picker" size={12} />
                <span className="hidden sm:inline">Positions</span>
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

        {/* Row 2: Chronological learning trail (#1 -> #N) + quick used colours */}
        {(trailPreview.length > 0 || colors.length > 0) && (
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 border-t border-night-3 pt-1">
            {trailPreview.length > 0 && (
              <div
                className="flex min-w-0 flex-1 items-center gap-1 overflow-x-auto py-0.5"
                role="list"
                aria-label="Tools and steps used by the host in learning order"
              >
                <span className="font-pixel shrink-0 text-[0.65rem] uppercase text-lilac">Order:</span>
                {history.length > trailPreview.length && (
                  <button
                    type="button"
                    onClick={() => onOpenInspector("order")}
                    className="shrink-0 border border-night-3 bg-night px-1.5 py-0.5 text-[0.65rem] text-cyan hover:border-cyan"
                    title="View earlier learning steps"
                  >
                    +{history.length - trailPreview.length} earlier
                  </button>
                )}
                {trailPreview.map((entry, idx) => {
                  const desc = describeLearningEntry(entry);
                  const isLatest = idx === trailPreview.length - 1;
                  const canApply = entry.kind === "tool" || entry.kind === "symmetry" || entry.kind === "palette";
                  return (
                    <span key={entry.seq} role="listitem" className="flex shrink-0 items-center gap-1">
                      {idx > 0 && (
                        <span aria-hidden className="text-[0.65rem] text-lilac/60">
                          →
                        </span>
                      )}
                      <button
                        type="button"
                        onClick={() => {
                          if (!canApply) {
                            onOpenInspector("order");
                            return;
                          }
                          onMatchHost({
                            tool: entry.tool,
                            settings: entry.settings,
                            symmetry: entry.symmetry,
                            preset: entry.paletteId,
                            primary: entry.color,
                            secondary: entry.secondaryColor,
                            label: desc.title,
                          });
                        }}
                        className={`inline-flex items-center gap-1 border px-1.5 py-0.5 text-[0.7rem] transition-colors ${
                          isLatest
                            ? "border-sun bg-sun/20 font-semibold text-cream"
                            : "border-ink bg-night text-cream/90 hover:border-cyan"
                        }`}
                        title={`Step #${entry.seq}: ${desc.title}${desc.subtitle ? ` (${desc.subtitle})` : ""} — ${canApply ? "click to apply" : "click for details"}`}
                      >
                        <span className="font-mono text-[0.62rem] text-cyan">#{entry.seq}</span>
                        <PixelIcon name={desc.icon} size={11} />
                        <span className="max-w-[7.5rem] truncate">{desc.title}</span>
                        {entry.color && (
                          <span
                            className="inline-block h-2.5 w-2.5 shrink-0 border border-ink"
                            style={{ background: entry.color }}
                            aria-hidden
                          />
                        )}
                      </button>
                    </span>
                  );
                })}
              </div>
            )}

            {colors.length > 0 && (
              <div
                className="flex shrink-0 items-center gap-1 overflow-x-auto border-l border-night-3 pl-2"
                role="group"
                aria-label="Colours used by host"
              >
                {colors.slice(0, 6).map((c) => (
                  <button
                    key={c.hex}
                    type="button"
                    onClick={() => onPickColor(c.hex)}
                    className="flex h-6 items-center gap-1 border-2 border-ink bg-night px-1 text-cream hover:border-cyan"
                    title={`Use ${c.hex.toUpperCase()} — ${c.count} px at ${c.summary}`}
                  >
                    <span className="inline-block h-3.5 w-3.5 shrink-0 border border-ink" style={{ background: c.hex }} aria-hidden />
                    <span className="hidden font-mono text-[0.65rem] xl:inline">{c.hex.toUpperCase()}</span>
                  </button>
                ))}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Non-blocking live callout whenever the host switches to a new tool / action / step */}
      {calloutEntry && calloutDesc && (
        <div
          key={calloutEntry.seq}
          role="status"
          aria-live="polite"
          className="pop-in flex flex-wrap items-center gap-2 border-[3px] border-ink bg-sun px-3 py-1.5 text-xs text-ink shadow-[4px_4px_0_#0b0820]"
        >
          <span className="badge !bg-ink !text-sun">#{calloutEntry.seq}</span>
          <PixelIcon name={calloutDesc.icon} size={16} />
          <div className="min-w-0 flex-1">
            <span className="font-pixel text-sm font-bold">
              Host used: {calloutDesc.title}
              {calloutDesc.shortcut ? ` (${calloutDesc.shortcut})` : ""}
            </span>
            {calloutDesc.subtitle && <span className="ml-1.5 font-mono text-[0.72rem] font-semibold">· {calloutDesc.subtitle}</span>}
            <p className="truncate text-[0.72rem] opacity-90">{calloutDesc.tip}</p>
          </div>
          {(calloutEntry.kind === "tool" || calloutEntry.kind === "symmetry" || calloutEntry.kind === "palette") && (
            <button
              type="button"
              className="btn btn-sm btn-primary !min-h-7 !px-2.5 !text-xs"
              onClick={() => {
                onMatchHost({
                  tool: calloutEntry.tool,
                  settings: calloutEntry.settings,
                  symmetry: calloutEntry.symmetry,
                  preset: calloutEntry.paletteId,
                  primary: calloutEntry.color,
                  secondary: calloutEntry.secondaryColor,
                  label: calloutDesc.title,
                });
                setCalloutEntry(null);
              }}
            >
              Try {calloutDesc.title}
            </button>
          )}
          <button
            type="button"
            className="grid h-6 w-6 place-items-center border border-ink bg-cream text-ink hover:bg-cream-2"
            onClick={() => setCalloutEntry(null)}
            aria-label="Dismiss notification"
          >
            <PixelIcon name="close" size={11} />
          </button>
        </div>
      )}
    </div>
  );
}

/**
 * Full tabbed Host Demo Inspector & Learning Order panel:
 *   - Tab 1 ("Learning Order"): every tool, setting, symmetry, palette, colour,
 *     canvas action, and lesson step used by the host in exact chronological order,
 *     plus an ordered summary of distinct tools introduced so far.
 *   - Tab 2 ("Colours & Positions"): interactive true-colour pixel inspector with (x, y) coords.
 */
export function DemoLearningPanel({
  doc,
  telemetry,
  latest,
  onPickColor,
  onMatchHost,
  initialTab = "order",
  compact = false,
  surface = "dark",
}: {
  doc: PixelDoc | null;
  telemetry: DemoTelemetry | null | undefined;
  latest?: DemoLatestStroke | null;
  onPickColor: (hex: string) => void;
  onMatchHost: (payload: HostMatchPayload) => void;
  initialTab?: "order" | "colors";
  compact?: boolean;
  surface?: "dark" | "light";
}) {
  const history = useMemo(() => telemetry?.history ?? [], [telemetry]);
  const [tab, setTab] = useState<"order" | "colors">(
    initialTab === "colors" && doc ? "colors" : history.length > 0 || !doc ? "order" : initialTab,
  );
  const [newestFirst, setNewestFirst] = useState(false);

  const toolsUsed = useMemo(() => distinctToolsInOrder(history), [history]);
  const orderedHistory = useMemo(() => (newestFirst ? [...history].reverse() : history), [history, newestFirst]);
  const current = telemetry?.current ?? null;
  const currentTool = current ? toolInfo(current.tool) : null;

  const mutedText = surface === "light" ? "text-muted" : "text-lilac";
  const headingText = surface === "light" ? "text-ink" : "text-cream";

  return (
    <div className="space-y-3">
      {/* Mode switcher */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex gap-1.5" role="tablist" aria-label="Host demo views">
          <button
            type="button"
            role="tab"
            aria-selected={tab === "order"}
            className={`btn btn-sm !min-h-8 !px-2.5 !text-xs ${tab === "order" ? "btn-primary" : "btn-ghost"}`}
            onClick={() => setTab("order")}
          >
            <PixelIcon name="list" size={12} /> Learning order ({history.length})
          </button>
          {doc && (
            <button
              type="button"
              role="tab"
              aria-selected={tab === "colors"}
              className={`btn btn-sm !min-h-8 !px-2.5 !text-xs ${tab === "colors" ? "btn-cyan" : "btn-ghost"}`}
              onClick={() => setTab("colors")}
            >
              <PixelIcon name="picker" size={12} /> Canvas &amp; colours
            </button>
          )}
        </div>

        {tab === "order" && history.length > 1 && (
          <button
            type="button"
            className={`text-xs font-semibold underline underline-offset-2 ${surface === "light" ? "text-violet-deep" : "text-cyan"}`}
            onClick={() => setNewestFirst((v) => !v)}
          >
            {newestFirst ? "Order: Newest first" : "Order: Step 1 → Latest"}
          </button>
        )}
      </div>

      {tab === "order" ? (
        <div className="space-y-3">
          {/* Live current host status */}
          {current && currentTool && (
            <div className="border-[3px] border-ink bg-night-3 p-2.5 text-xs text-cream shadow-[3px_3px_0_#0b0820]">
              <div className="flex flex-wrap items-center gap-2">
                <span className="badge !bg-magenta !text-ink">ACTIVE NOW</span>
                <span className="font-pixel flex items-center gap-1 text-base font-bold text-sun">
                  <PixelIcon name={currentTool.icon} size={15} /> {currentTool.label}
                  {currentTool.key ? ` (${currentTool.key})` : ""}
                </span>
                {current.detail && <span className="text-cyan">· {current.detail}</span>}
                {current.symmetry !== "none" && (
                  <span className="badge !bg-sun !text-ink">Mirror: {SYMMETRY_LABEL[current.symmetry]}</span>
                )}
                <span className="inline-flex items-center gap-1 font-mono font-bold">
                  <span className="inline-block h-4 w-4 border border-ink" style={{ background: current.primary }} aria-hidden />
                  {current.primary.toUpperCase()}
                </span>
                <button
                  type="button"
                  className="btn btn-sm btn-cyan ml-auto !min-h-7 !px-2 !text-xs"
                  onClick={() =>
                    onMatchHost({
                      tool: current.tool,
                      settings: current.settings,
                      symmetry: current.symmetry,
                      preset: current.paletteId,
                      primary: current.primary,
                      secondary: current.secondary,
                      label: currentTool.label,
                    })
                  }
                >
                  Match host
                </button>
              </div>
              <p className="mt-1 text-[0.72rem] leading-snug text-lilac">{currentTool.hint}</p>
            </div>
          )}

          {/* Ordered toolkit summary (distinct tools in order of introduction) */}
          {toolsUsed.length > 0 && (
            <div className="space-y-1.5">
              <p className={`font-pixel text-xs font-bold uppercase tracking-wide ${headingText}`}>
                Tools used in order ({toolsUsed.length})
              </p>
              <div className="flex flex-wrap gap-1.5">
                {toolsUsed.map((item, idx) => {
                  const info = toolInfo(item.tool);
                  const isCurrent = current?.tool === item.tool;
                  return (
                    <button
                      key={item.tool}
                      type="button"
                      onClick={() =>
                        onMatchHost({
                          tool: item.tool,
                          settings: item.lastSettings,
                          symmetry: item.lastSymmetry,
                          primary: item.lastColor,
                          label: info.label,
                        })
                      }
                      className={`inline-flex items-center gap-1.5 border-2 border-ink px-2 py-1 text-xs font-semibold transition-transform hover:-translate-y-px ${
                        isCurrent ? "bg-sun text-ink shadow-[2px_2px_0_#0b0820]" : "bg-night text-cream hover:border-cyan"
                      }`}
                      title={`First used at step #${item.firstSeq} (${item.totalUses}×). Click to try ${info.label}.`}
                    >
                      <span className={`font-mono text-[0.65rem] ${isCurrent ? "text-ink/80" : "text-cyan"}`}>{idx + 1}.</span>
                      <PixelIcon name={info.icon} size={13} />
                      <span>{info.label}</span>
                      {info.key && (
                        <kbd className="border border-ink bg-cream px-1 font-mono text-[0.6rem] text-ink">{info.key}</kbd>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Chronological step-by-step learning log */}
          <div className="space-y-1.5">
            <p className={`font-pixel text-xs font-bold uppercase tracking-wide ${headingText}`}>
              Full step-by-step demo trail
            </p>
            {orderedHistory.length === 0 ? (
              <p className={`border-2 border-dashed p-3 text-center text-xs ${surface === "light" ? "border-ink text-muted" : "border-night-3 text-lilac"}`}>
                As soon as the host selects a tool, changes a setting, or draws, every step appears here in learning order.
              </p>
            ) : (
              <ol className={`space-y-1.5 overflow-y-auto pr-0.5 ${compact ? "max-h-56" : "max-h-[24rem]"}`}>
                {orderedHistory.map((entry) => {
                  const desc = describeLearningEntry(entry);
                  const isNewest = entry.seq === history[history.length - 1]?.seq;
                  const canApply = entry.kind === "tool" || entry.kind === "symmetry" || entry.kind === "palette";
                  return (
                    <li
                      key={entry.seq}
                      className={`border-2 p-2 text-xs ${
                        isNewest
                          ? "border-sun bg-night-3 text-cream"
                          : entry.kind === "step"
                            ? "border-cyan bg-violet-deep/80 text-white"
                            : "border-ink bg-night text-cream"
                      }`}
                    >
                      <div className="flex items-start gap-2">
                        <span
                          className={`font-pixel mt-0.5 inline-flex h-5 min-w-6 shrink-0 items-center justify-center border border-ink px-1 text-[0.7rem] font-bold ${
                            isNewest ? "bg-sun text-ink" : "bg-night-2 text-cyan"
                          }`}
                        >
                          #{entry.seq}
                        </span>
                        <div className="min-w-0 flex-1 space-y-0.5">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <PixelIcon name={desc.icon} size={13} />
                            <span className="font-pixel text-sm font-bold">{desc.title}</span>
                            {desc.shortcut && (
                              <kbd className="border border-ink bg-cream px-1 font-mono text-[0.62rem] text-ink">
                                {desc.shortcut}
                              </kbd>
                            )}
                            {entry.color && (
                              <button
                                type="button"
                                onClick={() => onPickColor(entry.color!)}
                                className="inline-flex items-center gap-1 border border-ink bg-night-2 px-1 py-0.5 font-mono text-[0.65rem] text-cream hover:border-cyan"
                                title={`Pick ${entry.color.toUpperCase()}`}
                              >
                                <span
                                  className="inline-block h-3 w-3 border border-ink"
                                  style={{ background: entry.color }}
                                  aria-hidden
                                />
                                {entry.color.toUpperCase()}
                              </button>
                            )}
                            {entry.uses > 1 && (
                              <span className="font-mono text-[0.65rem] text-lilac">×{entry.uses}</span>
                            )}
                          </div>
                          {desc.subtitle && <p className="font-mono text-[0.7rem] text-cyan">{desc.subtitle}</p>}
                          {!compact && <p className="text-[0.72rem] leading-snug text-lilac">{desc.tip}</p>}
                        </div>
                        {canApply && (
                          <button
                            type="button"
                            className="btn btn-sm btn-cyan shrink-0 !min-h-7 !px-2 !text-[0.7rem]"
                            onClick={() =>
                              onMatchHost({
                                tool: entry.tool,
                                settings: entry.settings,
                                symmetry: entry.symmetry,
                                preset: entry.paletteId,
                                primary: entry.color,
                                secondary: entry.secondaryColor,
                                label: desc.title,
                              })
                            }
                          >
                            Use
                          </button>
                        )}
                      </div>
                    </li>
                  );
                })}
              </ol>
            )}
          </div>
          {!compact && (
            <p className={`text-xs ${mutedText}`}>
              Tip: The glowing <strong className="text-magenta">HOST</strong> badge on your right-hand toolbar always points to the tool the host is demonstrating right now.
            </p>
          )}
        </div>
      ) : doc ? (
        <DemoColorInspector
          doc={doc}
          latest={latest}
          onPickColor={onPickColor}
          compact={compact}
          surface={surface}
        />
      ) : (
        <p className={`border-2 border-dashed p-4 text-center text-xs ${mutedText}`}>
          The host hasn&apos;t drawn pixels on the demo canvas yet.
        </p>
      )}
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
