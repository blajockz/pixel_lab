// Live host demo telemetry: tracks every tool, setting, symmetry mode, colour,
// palette, canvas action, and lesson step the host uses in chronological learning order.
import type { IconName } from "@/components/pixel-icon";
import { PALETTE_PRESETS } from "./catalog";
import type { BrushShape, Symmetry } from "./editor/raster";
import {
  BRUSH_TOOLS,
  KIT_TOOL_FALLBACK,
  SHAPE_TOOLS,
  SYMMETRY_LABEL,
  TOOLS,
  toolInfo,
  type ToolId,
  type ToolOptions,
} from "./editor/tools";

export const MAX_DEMO_HISTORY = 60;

export type DemoEditorAction =
  | "flip-h"
  | "flip-v"
  | "rotate-cw"
  | "rotate-ccw"
  | "outline"
  | "replace-color"
  | "new-layer"
  | "undo"
  | "redo"
  | "clear"
  | "canvas-size";

export type DemoToolSettings = {
  brushSize?: number;
  brushShape?: BrushShape;
  pixelPerfect?: boolean;
  dither?: boolean;
  filled?: boolean;
  contiguous?: boolean;
  tolerance?: number;
  shadeMode?: "lighten" | "darken";
  sprayRadius?: number;
};

export type DemoLessonStep = {
  index: number;
  total: number;
  title: string;
};

export type DemoLearningEntry = {
  /** Monotonic 1-based step number in exact chronological learning order. */
  seq: number;
  kind: "tool" | "symmetry" | "palette" | "action" | "step";
  tool?: ToolId;
  action?: DemoEditorAction;
  symmetry?: Symmetry;
  paletteId?: string;
  color?: string;
  secondaryColor?: string;
  detail?: string;
  settings?: DemoToolSettings;
  label?: string;
  /** Number of consecutive grouped uses (e.g. multiple strokes with the same tool & colour). */
  uses: number;
  at: number;
};

export type DemoCurrentState = {
  tool: ToolId;
  symmetry: Symmetry;
  primary: string;
  secondary: string;
  paletteId: string;
  settings: DemoToolSettings;
  detail: string;
  demoStep?: DemoLessonStep | null;
  updatedAt: number;
};

export type DemoTelemetry = {
  current: DemoCurrentState;
  history: DemoLearningEntry[];
};

export type DemoActionMeta = {
  label: string;
  icon: IconName;
  tip: string;
};

export const DEMO_ACTION_META: Record<DemoEditorAction, DemoActionMeta> = {
  "flip-h": { label: "Flip horizontally", icon: "flipH", tip: "Image menu → Flip horizontally" },
  "flip-v": { label: "Flip vertically", icon: "flipV", tip: "Image menu → Flip vertically" },
  "rotate-cw": { label: "Rotate 90° right", icon: "rotateCW", tip: "Image menu → Rotate 90° right" },
  "rotate-ccw": { label: "Rotate 90° left", icon: "rotateCCW", tip: "Image menu → Rotate 90° left" },
  outline: { label: "Add outline", icon: "outlineAction", tip: "Image menu → Add outline (primary colour)" },
  "replace-color": { label: "Replace colour", icon: "replace", tip: "Edit menu → Replace a colour…" },
  "new-layer": { label: "New layer", icon: "layers", tip: "Image menu → New layer (Ctrl+Shift+N)" },
  undo: { label: "Undo", icon: "undo", tip: "Ctrl+Z to step back" },
  redo: { label: "Redo", icon: "redo", tip: "Ctrl+Y to redo" },
  clear: { label: "Clear canvas", icon: "trash", tip: "Started with a clean canvas" },
  "canvas-size": { label: "Canvas size", icon: "grid", tip: "Changed canvas dimensions" },
};

const VALID_TOOL_IDS = new Set<string>([...TOOLS, ...KIT_TOOL_FALLBACK].map((t) => t.id));
const VALID_ACTIONS = new Set<string>(Object.keys(DEMO_ACTION_META));
const VALID_SYMMETRIES = new Set<string>(["none", "vertical", "horizontal", "both"]);
const HEX_RE = /^#[0-9a-f]{6}$/i;

export function isValidToolId(v: unknown): v is ToolId {
  return typeof v === "string" && VALID_TOOL_IDS.has(v);
}

export function isValidDemoAction(v: unknown): v is DemoEditorAction {
  return typeof v === "string" && VALID_ACTIONS.has(v);
}

export function isValidSymmetry(v: unknown): v is Symmetry {
  return typeof v === "string" && VALID_SYMMETRIES.has(v);
}

export function normalizeHex(v: unknown): string | undefined {
  return typeof v === "string" && HEX_RE.test(v) ? v.toLowerCase() : undefined;
}

export function paletteName(id: string | undefined): string {
  if (!id) return "Palette";
  return PALETTE_PRESETS.find((p) => p.id === id)?.name ?? id;
}

/**
 * Extracts only the tool options that matter for `tool`, plus a concise
 * human-readable summary string shown to participants (e.g. "2px · Pixel-perfect").
 */
export function summarizeToolSettings(
  tool: ToolId,
  options: ToolOptions,
): { settings: DemoToolSettings; detail: string } {
  const settings: DemoToolSettings = {};
  const parts: string[] = [];

  if (BRUSH_TOOLS.includes(tool) || SHAPE_TOOLS.includes(tool) || tool === "contour") {
    if (tool !== "spray" && tool !== "fill" && tool !== "gradient") {
      settings.brushSize = options.brushSize;
      parts.push(`${options.brushSize}px`);
      if (options.brushSize > 1 && BRUSH_TOOLS.includes(tool)) {
        settings.brushShape = options.brushShape;
        parts.push(options.brushShape === "circle" ? "Round" : "Square");
      }
    }
  }

  if (tool === "pencil") {
    if (options.pixelPerfect) {
      settings.pixelPerfect = true;
      parts.push("Pixel-perfect");
    }
    if (options.dither) {
      settings.dither = true;
      parts.push("Dither");
    }
  } else if (tool === "spray") {
    settings.sprayRadius = options.sprayRadius;
    parts.push(`Radius ${options.sprayRadius}`);
  } else if (tool === "shade") {
    settings.shadeMode = options.shadeMode;
    parts.push(options.shadeMode === "lighten" ? "Lighten" : "Darken");
  } else if (tool === "fill") {
    settings.contiguous = options.contiguous;
    settings.tolerance = options.tolerance;
    parts.push(options.contiguous ? "Contiguous" : "All matching");
    if (options.tolerance > 0) parts.push(`Tol ${options.tolerance}`);
  } else if (tool === "rect" || tool === "square" || tool === "ellipse" || tool === "circle" || tool === "contour") {
    settings.filled = options.filled;
    parts.push(options.filled ? "Filled" : "Outline");
  }

  return { settings, detail: parts.join(" · ") };
}

/**
 * Formats a concise one-line description of a learning step for banners and tooltips.
 */
export function describeLearningEntry(entry: DemoLearningEntry): {
  title: string;
  icon: IconName;
  shortcut?: string;
  tip: string;
  subtitle: string;
} {
  if (entry.kind === "tool" && entry.tool) {
    const info = toolInfo(entry.tool);
    const bits: string[] = [];
    if (entry.detail) bits.push(entry.detail);
    if (entry.symmetry && entry.symmetry !== "none") bits.push(`Mirror: ${SYMMETRY_LABEL[entry.symmetry]}`);
    if (entry.color) bits.push(entry.color.toUpperCase());
    return {
      title: info.label,
      icon: info.icon,
      shortcut: info.key,
      tip: info.hint,
      subtitle: bits.join(" · "),
    };
  }
  if (entry.kind === "symmetry") {
    const sym = entry.symmetry ?? "none";
    const icon: IconName = sym === "horizontal" ? "mirrorH" : sym === "both" ? "mirrorBoth" : "mirror";
    return {
      title: sym === "none" ? "Symmetry: Off" : `Symmetry: ${SYMMETRY_LABEL[sym]}`,
      icon,
      tip:
        sym === "none"
          ? "Drawing without mirroring."
          : "Symmetry menu in the top tool bar mirrors every pixel you draw automatically.",
      subtitle: entry.detail ?? "",
    };
  }
  if (entry.kind === "palette") {
    const name = paletteName(entry.paletteId);
    return {
      title: `Palette: ${name}`,
      icon: "picker",
      tip: "Switch colour presets from the dropdown in the Colours panel.",
      subtitle: entry.detail ?? "",
    };
  }
  if (entry.kind === "step") {
    return {
      title: entry.label || "Demo step",
      icon: "star",
      tip: "Follow along with the host's current workshop stage.",
      subtitle: entry.detail ?? "",
    };
  }
  const action = entry.action && DEMO_ACTION_META[entry.action] ? DEMO_ACTION_META[entry.action] : null;
  return {
    title: entry.label || action?.label || "Canvas action",
    icon: action?.icon ?? "bolt",
    tip: action?.tip ?? "Triggered from the editor menu.",
    subtitle: entry.detail ?? (entry.color ? entry.color.toUpperCase() : ""),
  };
}

export type DemoEventInput =
  | {
      kind: "tool";
      tool: ToolId;
      symmetry: Symmetry;
      color?: string;
      secondaryColor?: string;
      detail?: string;
      settings?: DemoToolSettings;
      at?: number;
    }
  | {
      kind: "symmetry";
      symmetry: Symmetry;
      at?: number;
    }
  | {
      kind: "palette";
      paletteId: string;
      at?: number;
    }
  | {
      kind: "action";
      action: DemoEditorAction;
      color?: string;
      detail?: string;
      label?: string;
      at?: number;
    }
  | {
      kind: "step";
      label: string;
      detail?: string;
      at?: number;
    };

function sameStep(a: DemoLearningEntry, b: DemoEventInput): boolean {
  if (a.kind !== b.kind) return false;
  switch (b.kind) {
    case "tool":
      return (
        a.tool === b.tool &&
        (a.symmetry ?? "none") === b.symmetry &&
        (a.color ?? "") === (b.color?.toLowerCase() ?? "") &&
        (a.detail ?? "") === (b.detail ?? "")
      );
    case "symmetry":
      return a.symmetry === b.symmetry;
    case "palette":
      return a.paletteId === b.paletteId;
    case "step":
      return (a.label ?? "") === b.label;
    case "action":
      return a.action === b.action && (a.detail ?? "") === (b.detail ?? "");
  }
}

/**
 * Appends a new event to the ordered learning trail, coalescing consecutive
 * identical uses (e.g. multiple strokes with the exact same tool, settings,
 * symmetry & colour) while preserving exact chronological learning order.
 */
export function appendLearningEvent(history: DemoLearningEntry[], input: DemoEventInput): DemoLearningEntry[] {
  const at = input.at ?? Date.now();
  const last = history[history.length - 1];
  if (last && sameStep(last, input)) {
    const updated: DemoLearningEntry = { ...last, uses: last.uses + 1, at };
    return [...history.slice(0, -1), updated];
  }

  const nextSeq = (last?.seq ?? 0) + 1;
  let entry: DemoLearningEntry;
  if (input.kind === "tool") {
    entry = {
      seq: nextSeq,
      kind: "tool",
      tool: input.tool,
      symmetry: input.symmetry,
      color: normalizeHex(input.color),
      secondaryColor: normalizeHex(input.secondaryColor),
      detail: input.detail || undefined,
      settings: input.settings,
      uses: 1,
      at,
    };
  } else if (input.kind === "symmetry") {
    entry = {
      seq: nextSeq,
      kind: "symmetry",
      symmetry: input.symmetry,
      uses: 1,
      at,
    };
  } else if (input.kind === "palette") {
    entry = {
      seq: nextSeq,
      kind: "palette",
      paletteId: input.paletteId,
      uses: 1,
      at,
    };
  } else if (input.kind === "step") {
    entry = {
      seq: nextSeq,
      kind: "step",
      label: input.label.slice(0, 80),
      detail: input.detail?.slice(0, 80),
      uses: 1,
      at,
    };
  } else {
    entry = {
      seq: nextSeq,
      kind: "action",
      action: input.action,
      color: normalizeHex(input.color),
      detail: input.detail?.slice(0, 80),
      label: input.label?.slice(0, 80),
      uses: 1,
      at,
    };
  }

  const next = [...history, entry];
  return next.length > MAX_DEMO_HISTORY ? next.slice(next.length - MAX_DEMO_HISTORY) : next;
}

export type LearnedToolSummary = {
  tool: ToolId;
  firstSeq: number;
  lastSeq: number;
  totalUses: number;
  lastColor?: string;
  lastDetail?: string;
  lastSettings?: DemoToolSettings;
  lastSymmetry?: Symmetry;
};

/**
 * Returns every distinct tool used by the host in exact order of first appearance,
 * so learners get an instant ordered overview of the toolkit covered in the demo.
 */
export function distinctToolsInOrder(history: DemoLearningEntry[]): LearnedToolSummary[] {
  const byTool = new Map<ToolId, LearnedToolSummary>();
  for (const e of history) {
    if (e.kind !== "tool" || !e.tool) continue;
    const existing = byTool.get(e.tool);
    if (!existing) {
      byTool.set(e.tool, {
        tool: e.tool,
        firstSeq: e.seq,
        lastSeq: e.seq,
        totalUses: e.uses,
        lastColor: e.color,
        lastDetail: e.detail,
        lastSettings: e.settings,
        lastSymmetry: e.symmetry,
      });
    } else {
      existing.lastSeq = e.seq;
      existing.totalUses += e.uses;
      if (e.color) existing.lastColor = e.color;
      if (e.detail !== undefined) existing.lastDetail = e.detail;
      if (e.settings) existing.lastSettings = e.settings;
      if (e.symmetry) existing.lastSymmetry = e.symmetry;
    }
  }
  return [...byTool.values()];
}

function cleanStr(v: unknown, max: number): string | undefined {
  if (typeof v !== "string") return undefined;
  const s = v.replace(/[\u0000-\u001f\u007f-\u009f]/g, " ").replace(/\s+/g, " ").trim().slice(0, max);
  return s || undefined;
}

function parseSettings(raw: unknown): DemoToolSettings {
  if (!raw || typeof raw !== "object") return {};
  const r = raw as Record<string, unknown>;
  const out: DemoToolSettings = {};
  if (typeof r.brushSize === "number" && Number.isInteger(r.brushSize) && r.brushSize >= 1 && r.brushSize <= 16) {
    out.brushSize = r.brushSize;
  }
  if (r.brushShape === "square" || r.brushShape === "circle") out.brushShape = r.brushShape;
  if (typeof r.pixelPerfect === "boolean") out.pixelPerfect = r.pixelPerfect;
  if (typeof r.dither === "boolean") out.dither = r.dither;
  if (typeof r.filled === "boolean") out.filled = r.filled;
  if (typeof r.contiguous === "boolean") out.contiguous = r.contiguous;
  if (typeof r.tolerance === "number" && Number.isInteger(r.tolerance) && r.tolerance >= 0 && r.tolerance <= 255) {
    out.tolerance = r.tolerance;
  }
  if (r.shadeMode === "lighten" || r.shadeMode === "darken") out.shadeMode = r.shadeMode;
  if (typeof r.sprayRadius === "number" && Number.isInteger(r.sprayRadius) && r.sprayRadius >= 1 && r.sprayRadius <= 16) {
    out.sprayRadius = r.sprayRadius;
  }
  return out;
}

/** Validates and normalizes untrusted DemoTelemetry JSON (API input or stored DB jsonb). */
export function parseDemoTelemetry(raw: unknown): DemoTelemetry | null {
  if (!raw || typeof raw !== "object") return null;
  const obj = raw as Record<string, unknown>;
  if (!obj.current || typeof obj.current !== "object") return null;
  const cur = obj.current as Record<string, unknown>;

  if (!isValidToolId(cur.tool)) return null;
  const symmetry: Symmetry = isValidSymmetry(cur.symmetry) ? cur.symmetry : "none";
  const primary = normalizeHex(cur.primary) ?? "#8b5cff";
  const secondary = normalizeHex(cur.secondary) ?? "#ffffff";
  const paletteId = cleanStr(cur.paletteId, 40) ?? "pixel-lab";
  const detail = cleanStr(cur.detail, 80) ?? "";
  const updatedAt = typeof cur.updatedAt === "number" && Number.isFinite(cur.updatedAt) ? Math.round(cur.updatedAt) : 0;

  let demoStep: DemoLessonStep | null = null;
  if (cur.demoStep && typeof cur.demoStep === "object") {
    const ds = cur.demoStep as Record<string, unknown>;
    const title = cleanStr(ds.title, 80);
    if (
      title &&
      typeof ds.index === "number" &&
      Number.isInteger(ds.index) &&
      ds.index >= 0 &&
      typeof ds.total === "number" &&
      Number.isInteger(ds.total) &&
      ds.total >= 1 &&
      ds.total <= 30
    ) {
      demoStep = { index: ds.index, total: ds.total, title };
    }
  }

  const history: DemoLearningEntry[] = [];
  if (Array.isArray(obj.history)) {
    for (const item of obj.history.slice(-MAX_DEMO_HISTORY)) {
      if (!item || typeof item !== "object") continue;
      const e = item as Record<string, unknown>;
      const kind = e.kind;
      if (kind !== "tool" && kind !== "symmetry" && kind !== "palette" && kind !== "action" && kind !== "step") continue;
      const seq = typeof e.seq === "number" && Number.isInteger(e.seq) && e.seq > 0 ? e.seq : history.length + 1;
      const uses = typeof e.uses === "number" && Number.isInteger(e.uses) && e.uses > 0 ? Math.min(999, e.uses) : 1;
      const at = typeof e.at === "number" && Number.isFinite(e.at) ? Math.round(e.at) : 0;
      if (kind === "tool" && !isValidToolId(e.tool)) continue;
      if (kind === "action" && !isValidDemoAction(e.action)) continue;
      history.push({
        seq,
        kind,
        ...(kind === "tool" ? { tool: e.tool as ToolId } : {}),
        ...(kind === "action" ? { action: e.action as DemoEditorAction } : {}),
        ...(isValidSymmetry(e.symmetry) ? { symmetry: e.symmetry } : {}),
        ...(cleanStr(e.paletteId, 40) ? { paletteId: cleanStr(e.paletteId, 40) } : {}),
        ...(normalizeHex(e.color) ? { color: normalizeHex(e.color) } : {}),
        ...(normalizeHex(e.secondaryColor) ? { secondaryColor: normalizeHex(e.secondaryColor) } : {}),
        ...(cleanStr(e.detail, 80) ? { detail: cleanStr(e.detail, 80) } : {}),
        ...(e.settings && typeof e.settings === "object" ? { settings: parseSettings(e.settings) } : {}),
        ...(cleanStr(e.label, 80) ? { label: cleanStr(e.label, 80) } : {}),
        uses,
        at,
      });
    }
  }

  return {
    current: {
      tool: cur.tool,
      symmetry,
      primary,
      secondary,
      paletteId,
      settings: parseSettings(cur.settings),
      detail,
      demoStep,
      updatedAt,
    },
    history,
  };
}
