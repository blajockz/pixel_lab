"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { StatePatch } from "@/lib/api";
import { DEFAULT_PALETTE } from "@/lib/catalog";
import {
  appendLearningEvent,
  describeLearningEntry,
  summarizeToolSettings,
  type DemoCurrentState,
  type DemoEditorAction,
  type DemoEventInput,
  type DemoLearningEntry,
  type DemoLessonStep,
  type DemoTelemetry,
} from "@/lib/demo-telemetry";
import { SYMMETRY_LABEL, toolInfo } from "@/lib/editor/tools";
import { docToGrid, emptyGrid, gridToDoc, isEmptyGrid } from "@/lib/pixels";
import type { EventState } from "@/lib/types";
import { Editor, type EditorDemoSnapshot } from "../editor/editor";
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

function lessonStepAt(index: number): DemoLessonStep {
  return { index, total: DEMO_STEPS.length, title: DEMO_STEPS[index] ?? DEMO_STEPS[0] };
}

/**
 * The speaker draws here with the full studio editor. Every change of the
 * flattened drawing AND every tool, setting, symmetry, palette, canvas action,
 * and lesson step is broadcast live to participants in chronological learning order.
 */
export function GuidePanel({ state, run }: { state: EventState; run: (p: StatePatch, msg?: string) => void }) {
  const guide = state.guide;
  const [initial] = useState(() =>
    guide.doc ? docStateFrom(guide.doc.size, docToGrid(guide.doc)) : docStateFrom(32, emptyGrid(32)),
  );
  const doc = useDocument(initial);
  const { composite, size } = doc;
  const [primary, setPrimary] = useState(guide.telemetry?.current.primary ?? DEFAULT_PALETTE[2]);
  const [secondary, setSecondary] = useState(guide.telemetry?.current.secondary ?? DEFAULT_PALETTE[4]);
  const [toast, setToast] = useState<string | null>(null);
  const [step, setStep] = useState<number>(guide.telemetry?.current.demoStep?.index ?? 0);
  const canUse = useCallback(() => null, []);

  // Live host telemetry state (current tool/settings + ordered learning history).
  const [history, setHistory] = useState<DemoLearningEntry[]>(() => guide.telemetry?.history ?? []);
  const historyRef = useRef<DemoLearningEntry[]>(history);
  const stepRef = useRef<number>(step);
  const guideActiveRef = useRef<boolean>(guide.active);
  const serverToolRef = useRef<string | null>(guide.telemetry?.current.tool ?? null);
  const latestSnapRef = useRef<EditorDemoSnapshot | null>(null);
  const prevSnapRef = useRef<EditorDemoSnapshot | null>(null);
  const [currentSnapshot, setCurrentSnapshot] = useState<DemoCurrentState | null>(() => guide.telemetry?.current ?? null);

  useEffect(() => {
    historyRef.current = history;
  }, [history]);
  useEffect(() => {
    stepRef.current = step;
  }, [step]);
  const serverTool = guide.telemetry?.current.tool ?? null;
  useEffect(() => {
    guideActiveRef.current = guide.active;
    serverToolRef.current = serverTool;
  }, [guide.active, serverTool]);

  const buildCurrent = useCallback((snap: EditorDemoSnapshot, demoStepIndex = stepRef.current): DemoCurrentState => {
    const { settings, detail } = summarizeToolSettings(snap.tool, snap.options);
    return {
      tool: snap.tool,
      symmetry: snap.symmetry,
      primary: snap.primary.toLowerCase(),
      secondary: snap.secondary.toLowerCase(),
      paletteId: snap.preset,
      settings,
      detail,
      demoStep: lessonStepAt(demoStepIndex),
      updatedAt: Date.now(),
    };
  }, []);

  const guidePushTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const queuedGuidePatch = useRef<Partial<NonNullable<StatePatch["guide"]>> | null>(null);

  useEffect(() => {
    return () => {
      if (guidePushTimer.current) clearTimeout(guidePushTimer.current);
    };
  }, []);

  // Coalesce rapid strokes, color picks, and slider drags into at most one DB
  // write every 1.2 s so a live demo does not flood Supabase Disk IO.
  const pushGuide = useCallback(
    (patch: Partial<NonNullable<StatePatch["guide"]>>, opts?: { immediate?: boolean; msg?: string }) => {
      if (opts?.immediate) {
        if (guidePushTimer.current) {
          clearTimeout(guidePushTimer.current);
          guidePushTimer.current = null;
        }
        const merged = { ...(queuedGuidePatch.current ?? {}), ...patch };
        queuedGuidePatch.current = null;
        run({ guide: merged }, opts.msg);
        return;
      }
      // When the guide is hidden, don't write strokes/telemetry to the DB;
      // toggling "Show to participants" on sends the full canvas & trail at once.
      if (!guideActiveRef.current) return;
      queuedGuidePatch.current = { ...(queuedGuidePatch.current ?? {}), ...patch };
      if (!guidePushTimer.current) {
        guidePushTimer.current = setTimeout(() => {
          guidePushTimer.current = null;
          const next = queuedGuidePatch.current;
          queuedGuidePatch.current = null;
          if (next) run({ guide: next });
        }, 1_200);
      }
    },
    [run],
  );

  const publishTelemetry = useCallback(
    (
      snap: EditorDemoSnapshot,
      nextHistory: DemoLearningEntry[],
      extraPatch?: Partial<NonNullable<StatePatch["guide"]>>,
      msg?: string,
      demoStepIndex = stepRef.current,
      immediate = false,
    ) => {
      const current = buildCurrent(snap, demoStepIndex);
      const telemetry: DemoTelemetry = { current, history: nextHistory };
      historyRef.current = nextHistory;
      setHistory(nextHistory);
      setCurrentSnapshot(current);
      pushGuide({ ...extraPatch, telemetry }, { immediate: immediate || !!msg, msg });
    },
    [buildCurrent, pushGuide],
  );

  const recordEvent = useCallback(
    (event: DemoEventInput, extraPatch?: Partial<NonNullable<StatePatch["guide"]>>, msg?: string, demoStepIndex = stepRef.current) => {
      const snap = latestSnapRef.current;
      const nextHistory = appendLearningEvent(historyRef.current, event);
      if (!snap) {
        historyRef.current = nextHistory;
        setHistory(nextHistory);
        if (extraPatch) pushGuide(extraPatch, { immediate: !!msg, msg });
        return;
      }
      publishTelemetry(snap, nextHistory, extraPatch, msg, demoStepIndex, !!msg);
    },
    [publishTelemetry, pushGuide],
  );

  // Track every tool switch, option change, symmetry toggle, palette change, or colour update.
  const handleDemoStateChange = useCallback(
    (snap: EditorDemoSnapshot) => {
      const prev = prevSnapRef.current;
      latestSnapRef.current = snap;
      prevSnapRef.current = snap;

      const { settings, detail } = summarizeToolSettings(snap.tool, snap.options);

      // Initial mount: seed current state, and if the guide is already live while
      // the server lacks or has a different tool, publish immediately so users see it.
      if (!prev) {
        const current = buildCurrent(snap);
        setCurrentSnapshot(current);
        let nextHistory = historyRef.current;
        if (nextHistory.length === 0) {
          nextHistory = appendLearningEvent([], {
            kind: "tool",
            tool: snap.tool,
            symmetry: snap.symmetry,
            color: snap.primary,
            secondaryColor: snap.secondary,
            detail,
            settings,
          });
          historyRef.current = nextHistory;
          setHistory(nextHistory);
        }
        if (guideActiveRef.current && serverToolRef.current !== snap.tool) {
          publishTelemetry(snap, nextHistory);
        }
        return;
      }

      const prevSummary = summarizeToolSettings(prev.tool, prev.options);
      let nextHistory = historyRef.current;
      let shouldPublish = false;

      if (snap.symmetry !== prev.symmetry) {
        nextHistory = appendLearningEvent(nextHistory, { kind: "symmetry", symmetry: snap.symmetry });
        shouldPublish = true;
      }
      if (snap.preset !== prev.preset) {
        nextHistory = appendLearningEvent(nextHistory, { kind: "palette", paletteId: snap.preset });
        shouldPublish = true;
      }
      if (snap.tool !== prev.tool || detail !== prevSummary.detail) {
        nextHistory = appendLearningEvent(nextHistory, {
          kind: "tool",
          tool: snap.tool,
          symmetry: snap.symmetry,
          color: snap.primary,
          secondaryColor: snap.secondary,
          detail,
          settings,
        });
        shouldPublish = true;
      } else if (snap.primary !== prev.primary || snap.secondary !== prev.secondary) {
        // Update live current colour right away so participants see colour picks immediately.
        shouldPublish = true;
      }

      if (shouldPublish) {
        publishTelemetry(snap, nextHistory);
      }
    },
    [buildCurrent, publishTelemetry],
  );

  const handleDemoAction = useCallback(
    (action: DemoEditorAction, detail?: string) => {
      recordEvent({
        kind: "action",
        action,
        color: action === "outline" ? latestSnapRef.current?.primary : undefined,
        detail,
      });
    },
    [recordEvent],
  );

  // Publish every canvas change together with the active tool + colour step in learning order.
  const first = useRef(true);
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    const nextDoc = gridToDoc(composite, size);
    const snap = latestSnapRef.current;
    if (!snap) {
      pushGuide({ doc: nextDoc });
      return;
    }
    const { settings, detail } = summarizeToolSettings(snap.tool, snap.options);
    const nextHistory = appendLearningEvent(historyRef.current, {
      kind: "tool",
      tool: snap.tool,
      symmetry: snap.symmetry,
      color: snap.primary,
      secondaryColor: snap.secondary,
      detail,
      settings,
    });
    publishTelemetry(snap, nextHistory, { doc: nextDoc });
  }, [composite, size, pushGuide, publishTelemetry]);

  const activeToolInfo = currentSnapshot ? toolInfo(currentSnapshot.tool) : null;
  const recentTrail = history.slice(-4);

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
        onDemoStateChange={handleDemoStateChange}
        onDemoAction={handleDemoAction}
        onMessage={setToast}
        notice={
          <div
            className={`flex flex-wrap items-center gap-x-3 gap-y-1.5 border-[3px] border-ink px-3 py-2 text-ink shadow-[4px_4px_0_#0b0820] ${
              guide.active ? (guide.color === "cyan" ? "bg-cyan" : "bg-magenta") : "bg-cream-2"
            }`}
          >
            <div className="flex items-center gap-2">
              <PixelIcon name={guide.active ? "eye" : "eyeOff"} size={18} />
              <span className="font-pixel font-bold">
                {guide.active ? "Live: participants see canvas & tools" : "Guide is off: participants don't see this demo"}
              </span>
            </div>

            {activeToolInfo && currentSnapshot && (
              <div className="flex flex-wrap items-center gap-1.5 border-2 border-ink bg-cream px-2 py-0.5 text-xs font-semibold text-ink">
                <PixelIcon name={activeToolInfo.icon} size={13} />
                <span className="font-pixel">
                  {activeToolInfo.label}
                  {activeToolInfo.key ? ` (${activeToolInfo.key})` : ""}
                </span>
                {currentSnapshot.detail && <span className="text-muted">· {currentSnapshot.detail}</span>}
                {currentSnapshot.symmetry !== "none" && (
                  <span className="badge !bg-sun !py-0 !text-[0.65rem]">Mirror: {SYMMETRY_LABEL[currentSnapshot.symmetry]}</span>
                )}
                <span
                  className="inline-block h-3.5 w-3.5 border border-ink"
                  style={{ background: currentSnapshot.primary }}
                  aria-hidden
                />
                <span className="font-mono text-[0.7rem]">{currentSnapshot.primary.toUpperCase()}</span>
              </div>
            )}

            <div className="ml-auto flex items-center gap-2">
              <span className="badge !bg-night-3 !text-cream">
                {history.length} learning step{history.length === 1 ? "" : "s"}
              </span>
              {history.length > 0 && (
                <button
                  type="button"
                  className="btn btn-sm !min-h-7 !px-2 !text-xs"
                  title="Clear the recorded learning trail so participants see a fresh step #1"
                  onClick={() => {
                    const snap = latestSnapRef.current;
                    if (snap) {
                      const { settings, detail } = summarizeToolSettings(snap.tool, snap.options);
                      const fresh = appendLearningEvent([], {
                        kind: "tool",
                        tool: snap.tool,
                        symmetry: snap.symmetry,
                        color: snap.primary,
                        secondaryColor: snap.secondary,
                        detail,
                        settings,
                      });
                      publishTelemetry(snap, fresh, undefined, "Learning trail reset");
                    } else {
                      setHistory([]);
                      run({ guide: { telemetry: null } }, "Learning trail reset");
                    }
                  }}
                >
                  Reset trail
                </button>
              )}
            </div>
          </div>
        }
        leftPanels={
          <>
            <Panel title="Guide broadcast" icon="eye">
              <div className="space-y-3">
                <Switch
                  checked={guide.active}
                  onChange={(v) => {
                    const snap = latestSnapRef.current;
                    if (v && snap) {
                      publishTelemetry(
                        snap,
                        historyRef.current,
                        { active: true, doc: gridToDoc(composite, size) },
                        "Guide started — participants see your tools & canvas live",
                      );
                    } else {
                      run({ guide: { active: v } }, v ? "Guide started" : "Guide stopped");
                    }
                  }}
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
                    onChange={(e) => pushGuide({ opacity: Number(e.target.value) / 100 })}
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
                        recordEvent({ kind: "action", action: "canvas-size", detail: `${s}×${s}` });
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
                  onClick={() => {
                    doc.commit((s) => ({ layers: s.layers.map((l) => ({ ...l, grid: emptyGrid(s.size) })), selection: null }));
                    recordEvent({ kind: "action", action: "clear" });
                  }}
                >
                  <PixelIcon name="trash" size={14} /> Clear demo (undoable)
                </button>
              </div>
            </Panel>

            <Panel title="Potion demo · 20 min" icon="star">
              <p className="mb-2 text-xs text-lilac">Clicking a step announces it live in participants&apos; learning order.</p>
              <ol className="space-y-1.5 text-sm">
                {DEMO_STEPS.map((s, i) => (
                  <li key={s}>
                    <button
                      type="button"
                      onClick={() => {
                        setStep(i);
                        recordEvent(
                          { kind: "step", label: `Step ${i + 1}/${DEMO_STEPS.length}: ${s}` },
                          undefined,
                          `Announced step ${i + 1}: ${s}`,
                          i,
                        );
                      }}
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

            {recentTrail.length > 0 && (
              <Panel title={`Live trail (${history.length})`} icon="list">
                <ol className="space-y-1 text-xs">
                  {recentTrail.map((entry) => {
                    const desc = describeLearningEntry(entry);
                    return (
                      <li key={entry.seq} className="flex items-center gap-1.5 border border-night-3 bg-night px-2 py-1">
                        <span className="font-pixel text-cyan">#{entry.seq}</span>
                        <PixelIcon name={desc.icon} size={12} />
                        <span className="min-w-0 flex-1 truncate font-semibold text-cream">{desc.title}</span>
                        {entry.color && (
                          <span
                            className="inline-block h-3 w-3 shrink-0 border border-ink"
                            style={{ background: entry.color }}
                            aria-hidden
                          />
                        )}
                      </li>
                    );
                  })}
                </ol>
              </Panel>
            )}
          </>
        }
      />
      <Toast message={toast} onDone={() => setToast(null)} />
    </>
  );
}
