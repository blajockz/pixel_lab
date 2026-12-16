"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { PALETTE_PRESETS } from "@/lib/catalog";
import type { DemoEditorAction, DemoToolSettings } from "@/lib/demo-telemetry";
import {
  clearMasked,
  copyRegion,
  firstBlocked,
  flip,
  invertMask,
  maskAll,
  outline,
  pasteClip,
  replaceColor,
  rotate,
  translate,
  type Clip,
  type Symmetry,
} from "@/lib/editor/raster";
import {
  DEFAULT_OPTIONS,
  KIT_TOOL_FALLBACK,
  SYMMETRY_LABEL,
  TOOLS,
  groupOf,
  type ToolId,
  type ToolOptions,
} from "@/lib/editor/tools";
import { PROPORTIONS, guideMask, kitFor } from "@/lib/editor/kits";
import { ellipsePoints, luminance, usedColors, type Grid } from "@/lib/pixels";
import type { CategoryId } from "@/lib/types";
import { PixelIcon } from "../pixel-icon";
import { CanvasView, type CanvasViewHandle, type GuideLayer, type KitOverlay } from "./canvas-view";
import { KitPanel } from "./kit-panel";
import { ScenePreview } from "./scene-preview";
import { ColorPanel, type Slot } from "./color-panel";
import { ReplaceColorDialog, ShortcutsDialog } from "./dialogs";
import { createHoverStore } from "./hover-store";
import { LayersPanel } from "./layers-panel";
import { MenuButton, type MenuItem } from "./parts";
import { PreviewPanel } from "./preview-panel";
import { BottomBar } from "./status-bar";
import { ToolOptionsBar } from "./tool-options";
import { Toolbar } from "./toolbar";
import { MAX_LAYERS, blankLayer, type DocumentApi } from "./use-document";

export type { GuideLayer } from "./canvas-view";

/** Shared between every editor on the page (studio, organizer guide). */
let clipboard: Clip | null = null;

const PREFS_KEY = "pixellab:editor";

type Prefs = {
  tool: ToolId;
  /** Last tool used in each toolbar group. */
  groupTool: Record<string, ToolId>;
  options: ToolOptions;
  symmetry: Symmetry;
  showGrid: boolean;
  showTiles: boolean;
  preset: string;
  customColors: string[];
  /** Trace guide chosen in each category kit. */
  kitGuide: Record<string, string>;
};

const DEFAULT_PREFS: Prefs = {
  tool: "pencil",
  groupTool: {},
  options: DEFAULT_OPTIONS,
  symmetry: "none",
  showGrid: true,
  showTiles: false,
  preset: "pixel-lab",
  customColors: [],
  kitGuide: {},
};

function loadPrefs(): Prefs {
  if (typeof window === "undefined") return DEFAULT_PREFS;
  try {
    const raw = JSON.parse(localStorage.getItem(PREFS_KEY) ?? "{}") as Partial<Prefs>;
    const known = [...TOOLS, ...KIT_TOOL_FALLBACK].some((t) => t.id === raw.tool);
    const tool = known ? raw.tool! : DEFAULT_PREFS.tool;
    return {
      ...DEFAULT_PREFS,
      ...raw,
      tool,
      groupTool: { ...raw.groupTool },
      kitGuide: { ...raw.kitGuide },
      options: { ...DEFAULT_OPTIONS, ...raw.options },
    };
  } catch {
    return DEFAULT_PREFS;
  }
}

export type EditorSyncHandle = {
  /** Switches the participant's editor tool, options, symmetry, and/or palette to match a host demo step. */
  applyHostTool: (patch: {
    tool?: ToolId;
    settings?: DemoToolSettings;
    symmetry?: Symmetry;
    preset?: string;
  }) => void;
};

export type EditorDemoSnapshot = {
  tool: ToolId;
  options: ToolOptions;
  symmetry: Symmetry;
  preset: string;
  primary: string;
  secondary: string;
};

export type EditorProps = {
  doc: DocumentApi;
  primary: string;
  secondary: string;
  onPrimary: (c: string) => void;
  onSecondary: (c: string) => void;
  /** Colours imposed by a constraint, or null when the palette is free. */
  restrictedPalette: string[] | null;
  /** Why a colour can't be used on the (flattened) artwork, or null. */
  canUse: (color: string, composite: Grid) => string | null;
  /** Symmetry required by a constraint. */
  forceSymmetry?: boolean;
  guide?: GuideLayer | null;
  notice?: React.ReactNode;
  /** Extra controls inside the colour panel (e.g. the constraint hue). */
  colorExtras?: React.ReactNode;
  /** Reference image (e.g. the speaker's demo while the challenge runs), shown on the left. */
  reference?: React.ReactNode | null;
  /** Extra panels in the left column (e.g. the organizer's guide controls). */
  leftPanels?: React.ReactNode;
  /** Page-level controls for the bottom bar (canvas size, export…). */
  pageControls?: React.ReactNode;
  /** Extra entries for the top-bar menus. */
  menuExtras?: { edit?: MenuItem[]; image?: MenuItem[] };
  /** Workshop category: brings its own kit (tools, guides, preview scene). */
  category?: CategoryId | null;
  /** Tool currently active in the host's live demo (highlighted on the participant's toolbar). */
  hostTool?: ToolId | null;
  /** Optional floating HUD overlay rendered over the top corner of the canvas viewport. */
  canvasOverlay?: React.ReactNode;
  /** Imperative ref so the studio can apply a 1-click "Match host tool" preset. */
  syncRef?: React.RefObject<EditorSyncHandle | null>;
  /** Fires whenever the host changes tool, options, symmetry, palette preset, or colours. */
  onDemoStateChange?: (snap: EditorDemoSnapshot) => void;
  /** Fires whenever the host runs a canvas action (flip, rotate, outline, new layer, undo, redo, replace colour). */
  onDemoAction?: (action: DemoEditorAction, detail?: string) => void;
  onMessage: (message: string) => void;
};

export function Editor({
  doc,
  primary,
  secondary,
  onPrimary,
  onSecondary,
  restrictedPalette,
  canUse,
  forceSymmetry,
  guide,
  notice,
  colorExtras,
  reference,
  leftPanels,
  pageControls,
  menuExtras,
  category,
  hostTool,
  canvasOverlay,
  syncRef,
  onDemoStateChange,
  onDemoAction,
  onMessage,
}: EditorProps) {
  const [prefs, setPrefs] = useState<Prefs>(loadPrefs);
  const [zoom, setZoom] = useState(8);
  const [help, setHelp] = useState(false);
  const [replaceOpen, setReplaceOpen] = useState(false);
  const canvasRef = useRef<CanvasViewHandle>(null);
  const spaceHeld = useRef(false);
  const hover = useMemo(() => createHoverStore(), []);
  const { options, showGrid, showTiles } = prefs;
  const kit = kitFor(category);
  // Kit tools only exist in their own category.
  const kitTool = kit?.tools.find((t) => t.id === prefs.tool) ?? null;
  const tool: ToolId = TOOLS.some((t) => t.id === prefs.tool) || kitTool ? prefs.tool : "pencil";
  // Last regular (non-kit) tool: clicking an active kit tool again goes back to it.
  const lastBaseTool = useRef<ToolId>("pencil");
  // What the kit's Palette and Patterns buttons go back to when clicked again.
  const presetBeforeKit = useRef<string | null>(null);
  const toolBeforePatterns = useRef<ToolId>("pencil");
  useEffect(() => {
    if (!kitTool) lastBaseTool.current = tool;
  }, [tool, kitTool]);
  const symmetry: Symmetry =
    forceSymmetry && (prefs.symmetry === "none" || prefs.symmetry === "horizontal") ? "vertical" : prefs.symmetry;

  useEffect(() => {
    try {
      localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
    } catch {
      // ignore (private mode)
    }
  }, [prefs]);

  const set = useCallback((patch: Partial<Prefs>) => setPrefs((p) => ({ ...p, ...patch })), []);
  /** Selects a tool and remembers it as its group's current tool. */
  const selectTool = useCallback(
    (id: ToolId) => setPrefs((p) => ({ ...p, tool: id, groupTool: { ...p.groupTool, [groupOf(id)]: id } })),
    [],
  );
  const setOptions = useCallback((patch: Partial<ToolOptions>) => setPrefs((p) => ({ ...p, options: { ...p.options, ...patch } })), []);

  const preset = PALETTE_PRESETS.find((p) => p.id === prefs.preset) ?? PALETTE_PRESETS[0];

  // Expose 1-click "Match host tool" synchronization for participant studios.
  useEffect(() => {
    if (!syncRef) return;
    syncRef.current = {
      applyHostTool: ({ tool: nextTool, settings: nextSettings, symmetry: nextSymmetry, preset: nextPreset }) => {
        setPrefs((p) => {
          const next = { ...p };
          if (nextTool) {
            next.tool = nextTool;
            next.groupTool = { ...p.groupTool, [groupOf(nextTool)]: nextTool };
          }
          if (nextSettings) {
            next.options = { ...p.options, ...nextSettings };
          }
          if (nextSymmetry !== undefined) {
            next.symmetry = forceSymmetry && (nextSymmetry === "none" || nextSymmetry === "horizontal") ? "vertical" : nextSymmetry;
          }
          if (nextPreset && !restrictedPalette && PALETTE_PRESETS.some((x) => x.id === nextPreset)) {
            next.preset = nextPreset;
          }
          return next;
        });
      },
    };
    return () => {
      syncRef.current = null;
    };
  }, [syncRef, forceSymmetry, restrictedPalette]);

  // Report live tool/options/symmetry/palette/colour changes to the host demo broadcaster.
  const onDemoStateRef = useRef(onDemoStateChange);
  useEffect(() => {
    onDemoStateRef.current = onDemoStateChange;
  });
  useEffect(() => {
    onDemoStateRef.current?.({
      tool,
      options,
      symmetry,
      preset: preset.id,
      primary,
      secondary,
    });
  }, [tool, options, symmetry, preset.id, primary, secondary]);

  const palette = useMemo(
    () => restrictedPalette ?? [...preset.colors, ...prefs.customColors],
    [restrictedPalette, preset, prefs.customColors],
  );
  const shadePalette = useMemo(
    () => [...new Set([...palette, ...usedColors(doc.composite)])],
    [palette, doc.composite],
  );

  // ------------------------------------------------------------ category kit
  const stampRows = kit ? (kit.stamps.find((s) => s.id === options.stamp) ?? kit.stamps[0])?.rows ?? null : null;
  const fillTile =
    kit && tool === "fill" ? (kit.fillPatterns.find((p) => p.id === options.fillPattern && p.id !== "solid")?.tile ?? null) : null;
  const kitGuide = kit ? (prefs.kitGuide[kit.id] ?? "none") : "none";
  const overlay = useMemo<KitOverlay | null>(() => {
    if (!kit || kitGuide === "none") return null;
    if (kit.id === "characters") return PROPORTIONS[kitGuide] ? { color: kit.accent, bands: PROPORTIONS[kitGuide] } : null;
    return { color: kit.accent, mask: guideMask(kitGuide, doc.size) };
  }, [kit, kitGuide, doc.size]);
  const kitToolsRef = useRef(kit?.tools ?? []);
  useEffect(() => {
    kitToolsRef.current = kit?.tools ?? [];
  });

  /** Darkest available colour: used for outlines and shadows. */
  const darkest = () => [...shadePalette].sort((a, b) => luminance(a) - luminance(b))[0] ?? "#140f2b";

  /** Bounding box of everything drawn (all visible layers). */
  const drawnBounds = () => {
    let x0: number = doc.size;
    let y0: number = doc.size;
    let x1 = -1;
    let y1 = -1;
    doc.composite.forEach((c, i) => {
      if (!c) return;
      const x = i % doc.size;
      const y = (i - x) / doc.size;
      x0 = Math.min(x0, x);
      y0 = Math.min(y0, y);
      x1 = Math.max(x1, x);
      y1 = Math.max(y1, y);
    });
    return x1 < 0 ? null : { x0, y0, x1, y1 };
  };

  /** Adds a new layer (at the top or the bottom) holding the given cells. */
  const addKitLayer = (name: string, cells: number[], color: string, where: "top" | "bottom") => {
    const reason = firstBlocked([color], doc.composite, canUse);
    if (reason) return onMessage(reason);
    if (doc.layers.length >= MAX_LAYERS) return onMessage(`${MAX_LAYERS} layers maximum: merge or delete a layer first.`);
    const layer = blankLayer(doc.size, name);
    for (const i of cells) layer.grid[i] = color;
    doc.commit((s) => ({
      layers: where === "top" ? [...s.layers, layer] : [layer, ...s.layers],
      active: where === "top" ? s.layers.length : 0,
    }));
    onMessage(`Added on a new layer “${name}” — hide or delete it in Layers if you don't like it.`);
  };

  const kitActions = {
    centerItem: () => {
      const b = drawnBounds();
      if (!b) return onMessage("Draw something first, then center it.");
      if (doc.layers.some((l) => l.locked)) return onMessage("Unlock all layers to move the whole item.");
      const dx = Math.floor((doc.size - (b.x1 - b.x0 + 1)) / 2) - b.x0;
      const dy = Math.floor((doc.size - (b.y1 - b.y0 + 1)) / 2) - b.y0;
      if (!dx && !dy) return onMessage("Your item is already centered.");
      doc.commit((s) => ({ layers: s.layers.map((l) => ({ ...l, grid: translate(l.grid, s.size, null, dx, dy).grid })), selection: null }));
    },
    itemOutline: () => {
      const n = doc.size;
      const g = doc.composite;
      const cells: number[] = [];
      for (let i = 0; i < g.length; i++) {
        if (g[i]) continue;
        const x = i % n;
        const y = (i - x) / n;
        const near = [
          [x - 1, y],
          [x + 1, y],
          [x, y - 1],
          [x, y + 1],
        ].some(([a, b]) => a >= 0 && b >= 0 && a < n && b < n && g[b * n + a]);
        if (near) cells.push(i);
      }
      if (!cells.length) return onMessage("Draw your item first, then add the outline.");
      addKitLayer("Outline", cells, darkest(), "top");
    },
    groundShadow: () => {
      const b = drawnBounds();
      if (!b) return onMessage("Draw your character first, then add a shadow.");
      const n = doc.size;
      const w = b.x1 - b.x0 + 1;
      const half = Math.max(2, Math.round(w * 0.45));
      const cx = Math.round((b.x0 + b.x1) / 2);
      const h = n >= 64 ? 2 : 1;
      const y = Math.min(n - 1 - h, b.y1);
      const pts = ellipsePoints(cx - half, y, cx + half, y + h, true);
      const cells = pts.filter(([x, yy]) => x >= 0 && yy >= 0 && x < n && yy < n).map(([x, yy]) => yy * n + x);
      addKitLayer("Shadow", cells, darkest(), "bottom");
    },
  };

  const setColor = useCallback(
    (c: string, slot: Slot) => (slot === "primary" ? onPrimary(c) : onSecondary(c)),
    [onPrimary, onSecondary],
  );

  // ------------------------------------------------------------ actions
  const editable = () => {
    const l = doc.activeLayer;
    if (l.locked || !l.visible) {
      onMessage(`“${l.name}” is ${l.locked ? "locked" : "hidden"}. Change it in the Layers panel first.`);
      return false;
    }
    return true;
  };

  const actions = {
    undo: () => {
      if (!doc.canUndo) return;
      doc.undo();
      onDemoAction?.("undo");
    },
    redo: () => {
      if (!doc.canRedo) return;
      doc.redo();
      onDemoAction?.("redo");
    },
    copy: () => {
      const clip = copyRegion(doc.activeLayer.grid, doc.size, doc.selection);
      if (!clip) return onMessage("Nothing to copy on this layer.");
      clipboard = clip;
      onMessage(doc.selection ? "Copied the selection." : "Copied the whole layer.");
    },
    cut: () => {
      if (!doc.selection) return onMessage("Select an area first (Select tool), then cut.");
      if (!editable()) return;
      const clip = copyRegion(doc.activeLayer.grid, doc.size, doc.selection);
      if (!clip) return onMessage("Nothing to cut here.");
      clipboard = clip;
      doc.setActiveGrid(clearMasked(doc.activeLayer.grid, doc.selection));
    },
    paste: () => {
      if (!clipboard) return onMessage("Nothing to paste yet: copy something first.");
      if (!editable()) return;
      const reason = firstBlocked(clipboard.cells, doc.composite, canUse);
      if (reason) return onMessage(reason);
      const pasted = pasteClip(doc.activeLayer.grid, doc.size, clipboard);
      doc.setActiveGrid(pasted.grid, pasted.mask);
      selectTool("move");
      onMessage("Pasted! Drag it with the Move tool, or use the arrow keys.");
    },
    remove: () => {
      if (!doc.selection) return onMessage("Select an area first, then press Delete.");
      if (!editable()) return;
      doc.setActiveGrid(clearMasked(doc.activeLayer.grid, doc.selection));
    },
    selectAll: () => doc.commit({ selection: maskAll(doc.size) }),
    deselect: () => doc.selection && doc.commit({ selection: null }),
    invert: () => doc.commit({ selection: invertMask(doc.selection, doc.size) }),
    flip: (axis: "h" | "v") => {
      if (!editable()) return;
      const r = flip(doc.activeLayer.grid, doc.size, doc.selection, axis);
      doc.setActiveGrid(r.grid, doc.selection ? r.mask : undefined);
      onDemoAction?.(axis === "h" ? "flip-h" : "flip-v");
    },
    rotate: (dir: "cw" | "ccw") => {
      if (!editable()) return;
      const r = rotate(doc.activeLayer.grid, doc.size, doc.selection, dir);
      doc.setActiveGrid(r.grid, doc.selection ? r.mask : undefined);
      onDemoAction?.(dir === "cw" ? "rotate-cw" : "rotate-ccw");
    },
    outline: () => {
      if (!editable()) return;
      const reason = firstBlocked([primary], doc.composite, canUse);
      if (reason) return onMessage(reason);
      const next = outline(doc.activeLayer.grid, doc.size, doc.selection, primary);
      if (next.every((c, i) => c === doc.activeLayer.grid[i])) return onMessage("Nothing to outline on this layer.");
      doc.setActiveGrid(next);
      onDemoAction?.("outline", primary.toUpperCase());
    },
    nudge: (dx: number, dy: number) => {
      if (!editable()) return;
      const r = translate(doc.activeLayer.grid, doc.size, doc.selection, dx, dy);
      doc.setActiveGrid(r.grid, doc.selection ? r.mask : undefined);
    },
    newLayer: () => {
      if (doc.layers.length >= MAX_LAYERS) return onMessage(`${MAX_LAYERS} layers maximum.`);
      const layerName = `Layer ${doc.layers.length + 1}`;
      doc.commit((s) => {
        const next = [...s.layers];
        next.splice(s.active + 1, 0, blankLayer(s.size, layerName));
        return { layers: next, active: s.active + 1 };
      });
      onDemoAction?.("new-layer", layerName);
    },
  };
  const actionsRef = useRef(actions);
  useEffect(() => {
    actionsRef.current = actions;
  });

  const onSwap = () => {
    onPrimary(secondary);
    onSecondary(primary);
  };
  const onSwapRef = useRef(onSwap);
  const optionsRef = useRef(options);
  const showGridRef = useRef(showGrid);
  const toolRef = useRef(tool);
  const hasSelectionRef = useRef(!!doc.selection);
  useEffect(() => {
    onSwapRef.current = onSwap;
    optionsRef.current = options;
    showGridRef.current = showGrid;
    toolRef.current = tool;
    hasSelectionRef.current = !!doc.selection;
  });

  // ------------------------------------------------------------ keyboard
  useEffect(() => {
    const typing = (t: EventTarget | null) =>
      t instanceof HTMLElement && !!t.closest("input, textarea, select, [contenteditable]");
    const onDown = (e: KeyboardEvent) => {
      if (typing(e.target) || document.querySelector('dialog[open], [role="alertdialog"]')) return;
      const a = actionsRef.current;
      const mod = e.ctrlKey || e.metaKey;
      const k = e.key.toLowerCase();
      if (e.key === " ") {
        spaceHeld.current = true;
        e.preventDefault();
        return;
      }
      if (mod) {
        const map: Record<string, () => void> = {
          z: e.shiftKey ? a.redo : a.undo,
          y: a.redo,
          c: a.copy,
          x: a.cut,
          v: a.paste,
          a: a.selectAll,
          d: a.deselect,
        };
        if (e.shiftKey && k === "i") map.i = a.invert;
        if (e.shiftKey && k === "n") map.n = a.newLayer;
        const fn = map[k];
        if (fn) {
          e.preventDefault();
          fn();
        }
        return;
      }
      if (e.altKey) return;
      const arrows: Record<string, [number, number]> = { arrowleft: [-1, 0], arrowright: [1, 0], arrowup: [0, -1], arrowdown: [0, 1] };
      if (arrows[k]) {
        if (!hasSelectionRef.current && toolRef.current !== "move") return;
        e.preventDefault();
        const step = e.shiftKey ? 4 : 1;
        a.nudge(arrows[k][0] * step, arrows[k][1] * step);
        return;
      }
      if (k === "delete" || k === "backspace") return void (e.preventDefault(), a.remove());
      if (k === "escape") return a.deselect();
      if (k === "x") return onSwapRef.current();
      if (k === "[") return setOptions({ brushSize: Math.max(1, optionsRef.current.brushSize - 1) });
      if (k === "]") return setOptions({ brushSize: Math.min(16, optionsRef.current.brushSize + 1) });
      if (k === "+" || k === "=") return canvasRef.current?.zoomIn();
      if (k === "-") return canvasRef.current?.zoomOut();
      if (k === "0") return canvasRef.current?.fit();
      if (e.key === "#") return set({ showGrid: !showGridRef.current });
      if (e.key === "?") return setHelp(true);
      const t = [...TOOLS, ...kitToolsRef.current].find((x) => x.key?.toLowerCase() === k);
      if (t) selectTool(t.id);
    };
    const onUp = (e: KeyboardEvent) => {
      if (e.key === " ") spaceHeld.current = false;
    };
    const onBlur = () => (spaceHeld.current = false);
    window.addEventListener("keydown", onDown);
    window.addEventListener("keyup", onUp);
    window.addEventListener("blur", onBlur);
    return () => {
      window.removeEventListener("keydown", onDown);
      window.removeEventListener("keyup", onUp);
      window.removeEventListener("blur", onBlur);
    };
  }, [set, setOptions, selectTool]);

  const hasSel = !!doc.selection;
  const layerWord = hasSel ? "selection" : "layer";

  const editItems: MenuItem[] = [
    { label: "Undo", icon: "undo", shortcut: "Ctrl+Z", disabled: !doc.canUndo, onSelect: doc.undo },
    { label: "Redo", icon: "redo", shortcut: "Ctrl+Y", disabled: !doc.canRedo, onSelect: doc.redo },
    "separator",
    { label: "Cut", icon: "cut", shortcut: "Ctrl+X", disabled: !hasSel, onSelect: actions.cut },
    { label: "Copy", icon: "copy", shortcut: "Ctrl+C", onSelect: actions.copy },
    { label: "Paste", icon: "paste", shortcut: "Ctrl+V", onSelect: actions.paste },
    { label: "Delete selection", icon: "trash", shortcut: "Del", disabled: !hasSel, onSelect: actions.remove },
    "separator",
    { label: "Replace a colour…", icon: "replace", onSelect: () => setReplaceOpen(true) },
    ...(menuExtras?.edit ?? []),
  ];
  const selectItems: MenuItem[] = [
    { label: "Select all", icon: "selectAll", shortcut: "Ctrl+A", onSelect: actions.selectAll },
    { label: "Deselect", icon: "deselect", shortcut: "Ctrl+D", disabled: !hasSel, onSelect: actions.deselect },
    { label: "Invert selection", icon: "invertSel", shortcut: "Ctrl+Shift+I", onSelect: actions.invert },
  ];
  const imageItems: MenuItem[] = [
    { label: `Flip ${layerWord} horizontally`, icon: "flipH", onSelect: () => actions.flip("h") },
    { label: `Flip ${layerWord} vertically`, icon: "flipV", onSelect: () => actions.flip("v") },
    { label: `Rotate ${layerWord} 90° left`, icon: "rotateCCW", onSelect: () => actions.rotate("ccw") },
    { label: `Rotate ${layerWord} 90° right`, icon: "rotateCW", onSelect: () => actions.rotate("cw") },
    "separator",
    { label: "Add outline (primary colour)", icon: "outlineAction", onSelect: actions.outline },
    { label: "New layer", icon: "layers", shortcut: "Ctrl+Shift+N", disabled: doc.layers.length >= MAX_LAYERS, onSelect: actions.newLayer },
    ...(menuExtras?.image ?? []),
  ];

  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col gap-2 lg:flex-row">
      {/* Left: colours, layers, preview / reference */}
      <aside className="order-3 flex shrink-0 flex-col gap-2 lg:order-1 lg:min-h-0 lg:w-[18.5rem] lg:overflow-y-auto">
        {kit && (
          <KitPanel
            kit={kit}
            a={{
              tool,
              selectTool,
              leaveKitTool: () => selectTool(lastBaseTool.current),
              guide: kitGuide,
              onGuide: (id) => set({ kitGuide: { ...prefs.kitGuide, [kit.id]: id } }),
              palettePreset: preset.id,
              usePalette: () => {
                if (restrictedPalette) return onMessage("The surprise constraint sets your palette for now.");
                if (preset.id !== kit.palettePreset) {
                  presetBeforeKit.current = preset.id;
                  return set({ preset: kit.palettePreset });
                }
                // Already on: go back to the palette used before (or the default one).
                const back =
                  presetBeforeKit.current && presetBeforeKit.current !== kit.palettePreset
                    ? presetBeforeKit.current
                    : kit.palettePreset !== PALETTE_PRESETS[0].id
                      ? PALETTE_PRESETS[0].id
                      : null;
                if (!back) return onMessage(`${preset.name} is the default palette: pick another one from the palette menu under Colours.`);
                presetBeforeKit.current = null;
                set({ preset: back });
              },
              centerItem: kitActions.centerItem,
              itemOutline: kitActions.itemOutline,
              frontFacing: symmetry === "vertical" || symmetry === "both",
              toggleFrontFacing: () => {
                if (forceSymmetry) return onMessage("The symmetry constraint keeps left ↔ right mirroring on.");
                set({ symmetry: symmetry === "vertical" || symmetry === "both" ? "none" : "vertical" });
              },
              groundShadow: kitActions.groundShadow,
              riadMode: (symmetry === "vertical" || symmetry === "both") && showTiles,
              toggleRiad: () => {
                const on = (symmetry === "vertical" || symmetry === "both") && showTiles;
                if (on && forceSymmetry) {
                  set({ showTiles: false });
                  onMessage("8×8 grid off; the symmetry constraint keeps left ↔ right mirroring on.");
                  return;
                }
                set(on ? { symmetry: "none", showTiles: false } : { symmetry: "vertical", showTiles: true });
              },
              patternsOn: tool === "fill" && options.fillPattern !== "solid",
              patternFill: () => {
                if (tool === "fill" && options.fillPattern !== "solid") {
                  // Already on: plain fill again, and back to the tool used before.
                  setOptions({ fillPattern: "solid" });
                  return selectTool(toolBeforePatterns.current);
                }
                toolBeforePatterns.current = tool === "fill" ? lastBaseTool.current : tool;
                selectTool("fill");
                if (options.fillPattern === "solid") setOptions({ fillPattern: "zellige" });
              },
            }}
          />
        )}
        <ColorPanel
          primary={primary}
          secondary={secondary}
          onColor={setColor}
          onSwap={onSwap}
          composite={doc.composite}
          palette={palette}
          customAllowed={!restrictedPalette}
          canUse={canUse}
          preset={preset.id}
          onPreset={(id) => set({ preset: id })}
          onAddColor={(c) => {
            if (palette.includes(c)) return onMessage("This colour is already in your palette.");
            set({ customColors: [...prefs.customColors, c].slice(-16) });
          }}
          onReplace={() => setReplaceOpen(true)}
        >
          {colorExtras}
        </ColorPanel>
        <LayersPanel doc={doc} />
        <PreviewPanel
          key={kit?.id ?? "none"}
          grid={doc.composite}
          size={doc.size}
          reference={reference}
          scene={kit ? <ScenePreview kind={kit.scene} grid={doc.composite} size={doc.size} /> : null}
        />
        {leftPanels}
      </aside>

      {/* Centre: tool properties, canvas, page properties */}
      <section aria-label="Canvas" className="order-1 flex min-h-0 min-w-0 flex-1 flex-col gap-2 lg:order-2">
        {/* One long row: history, menus and the current tool's properties. */}
        <div className="panel-dark flex min-h-12 items-center gap-1.5 overflow-x-auto px-2 py-1.5" role="toolbar" aria-label="Tool properties">
          <div className="flex shrink-0 gap-1">
            <button type="button" className="btn btn-sm btn-ghost !px-2" onClick={actions.undo} disabled={!doc.canUndo} title="Undo (Ctrl+Z)" aria-label="Undo">
              <PixelIcon name="undo" size={14} />
            </button>
            <button type="button" className="btn btn-sm btn-ghost !px-2" onClick={actions.redo} disabled={!doc.canRedo} title="Redo (Ctrl+Y)" aria-label="Redo">
              <PixelIcon name="redo" size={14} />
            </button>
          </div>
          <div className="flex shrink-0 gap-1">
            <MenuButton label="Edit" items={editItems} />
            <MenuButton label="Select" items={selectItems} />
            <MenuButton label="Image" items={imageItems} />
          </div>
          <span className="h-7 w-0.5 shrink-0 bg-night-3" aria-hidden />
          <ToolOptionsBar tool={tool} options={options} onChange={setOptions} hasSelection={hasSel} kit={kit} info={kitTool ?? undefined} />
          <div className="ml-auto flex shrink-0 border-l-2 border-night-3 pl-2">
            <MenuButton
              label={`Symmetry: ${SYMMETRY_LABEL[symmetry]}`}
              icon={symmetry === "horizontal" ? "mirrorH" : symmetry === "both" ? "mirrorBoth" : "mirror"}
              compact
              title={
                forceSymmetry
                  ? `Symmetry: ${SYMMETRY_LABEL[symmetry]} (the constraint requires a left ↔ right mirror)`
                  : `Symmetry: ${SYMMETRY_LABEL[symmetry]} — mirror what you draw`
              }
              items={(Object.keys(SYMMETRY_LABEL) as Symmetry[])
                .filter((m) => !forceSymmetry || m === "vertical" || m === "both")
                .map((m) => ({
                  label: SYMMETRY_LABEL[m],
                  icon: m === symmetry ? "check" : m === "horizontal" ? "mirrorH" : m === "both" ? "mirrorBoth" : m === "none" ? undefined : "mirror",
                  onSelect: () => set({ symmetry: m }),
                }))}
            />
          </div>
          <button type="button" className="btn btn-sm btn-ghost shrink-0 !px-2" onClick={() => setHelp(true)} title="Tools & shortcuts (?)">
            <PixelIcon name="help" size={14} /> <span className="hidden 2xl:inline">Help</span>
          </button>
        </div>

        {notice}

        <div className="panel-dark grid-bg relative h-[min(100vw,62dvh)] min-h-[18rem] lg:h-auto lg:min-h-0 lg:flex-1">
          {canvasOverlay && (
            <div className="pointer-events-none absolute left-2 top-2 right-2 z-20 flex flex-wrap items-start justify-between gap-2">
              {canvasOverlay}
            </div>
          )}
          <CanvasView
            ref={canvasRef}
            doc={doc}
            tool={tool}
            options={options}
            primary={primary}
            secondary={secondary}
            symmetry={symmetry}
            showGrid={showGrid}
            showTiles={showTiles}
            guide={guide ?? null}
            palette={shadePalette}
            canUse={canUse}
            onBlocked={onMessage}
            onPick={(c, slot) => {
              setColor(c, slot);
              if (tool === "picker") selectTool("pencil");
            }}
            onZoomChange={setZoom}
            spaceHeld={spaceHeld}
            hover={hover}
            stampRows={stampRows}
            fillTile={fillTile}
            overlay={overlay}
          />
        </div>
        <BottomBar
          hover={hover}
          tool={tool}
          selection={doc.selection}
          size={doc.size}
          zoom={zoom}
          layerName={doc.activeLayer.name}
          showGrid={showGrid}
          showTiles={showTiles}
          onToggleGrid={() => {
            const next = !showGrid;
            set({ showGrid: next });
            if (next && zoom < 6) onMessage("Pixel grid appears once zoomed in (600% or higher).");
          }}
          onToggleTiles={() => set({ showTiles: !showTiles })}
          onZoomIn={() => canvasRef.current?.zoomIn()}
          onZoomOut={() => canvasRef.current?.zoomOut()}
          onFit={() => canvasRef.current?.fit()}
          extras={pageControls}
          hint={kitTool?.hint}
        />

        {/* Compact mobile colour strip so phone users can pick colours right beside the canvas without scrolling below the fold. */}
        <div className="panel-dark flex items-center gap-2 px-2 py-1.5 lg:hidden" role="group" aria-label="Quick colours">
          <button
            type="button"
            onClick={onSwap}
            className="relative h-10 w-10 shrink-0"
            title="Swap primary and secondary colours"
            aria-label={`Swap primary (${primary}) and secondary (${secondary}) colours`}
          >
            <span className="absolute bottom-0 right-0 h-6 w-6 border-2 border-ink" style={{ background: secondary }} />
            <span className="absolute left-0 top-0 h-7 w-7 border-2 border-ink shadow-[2px_2px_0_#0b0820]" style={{ background: primary }} />
          </button>
          <div className="flex min-w-0 flex-1 gap-1.5 overflow-x-auto py-0.5">
            {palette.map((c) => {
              const blocked = !!canUse(c, doc.composite);
              const isPrimary = c.toLowerCase() === primary.toLowerCase();
              return (
                <button
                  key={c}
                  type="button"
                  aria-label={`Pick ${c}${isPrimary ? " (current)" : ""}`}
                  onClick={() => setColor(c, "primary")}
                  className={`h-9 w-9 shrink-0 border-2 border-ink ${isPrimary ? "outline-2 outline-offset-1 outline-cyan" : ""} ${blocked ? "opacity-35" : ""}`}
                  style={{ background: c }}
                />
              );
            })}
          </div>
        </div>
      </section>

      {/* Right: tools (Aseprite-style groups with sub-tool drop-downs) */}
      <Toolbar tool={tool} groupTool={prefs.groupTool} onSelect={selectTool} kit={kit} hostTool={hostTool} />

      <ShortcutsDialog open={help} onClose={() => setHelp(false)} />
      <ReplaceColorDialog
        open={replaceOpen}
        onClose={() => setReplaceOpen(false)}
        composite={doc.composite}
        palette={palette}
        primary={primary}
        canUse={canUse}
        onApply={(from, to) => {
          doc.commit((s) => ({ layers: s.layers.map((l) => ({ ...l, grid: replaceColor(l.grid, from, to) })) }));
          onDemoAction?.("replace-color", `${from.toUpperCase()} → ${to.toUpperCase()}`);
        }}
      />
    </div>
  );
}
