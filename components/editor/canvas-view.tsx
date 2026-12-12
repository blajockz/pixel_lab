"use client";

import { forwardRef, useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState } from "react";
import {
  brushOffsets,
  closedPath,
  combineMasks,
  compose,
  ditherOn,
  ditheredGradient,
  firstBlocked,
  inBounds,
  maskFromPoints,
  maskOutlinePath,
  mirrorPoints,
  patternSlot,
  polygonCells,
  regionMask,
  shadeColor,
  shapePoints,
  stamp,
  stampCells,
  translate,
  type Mask,
  type ShapeKind,
  type StampRows,
  type Symmetry,
} from "@/lib/editor/raster";
import { BRUSH_TOOLS, COLOR_TOOLS, SELECT_TOOLS, SHAPE_TOOLS, ZOOM_STEPS, type ToolId, type ToolOptions } from "@/lib/editor/tools";
import { drawGrid, hexToRgb, linePoints, luminance, type Grid, type Point } from "@/lib/pixels";
import type { GuideColor } from "@/lib/types";
import type { HoverStore } from "./hover-store";
import type { DocumentApi } from "./use-document";

export type GuideLayer = { grid: Grid; size: number; color: GuideColor; opacity: number };

/** Category kit guide drawn over the canvas (never part of the artwork). */
export type KitOverlay = {
  color: string;
  /** Shape to trace over. */
  mask?: Mask | null;
  /** Horizontal zones (fractions of the height), e.g. head / body / legs. */
  bands?: { from: number; to: number; label: string }[];
};

export type CanvasViewHandle = {
  zoomIn: () => void;
  zoomOut: () => void;
  fit: () => void;
};

type Props = {
  doc: DocumentApi;
  tool: ToolId;
  options: ToolOptions;
  primary: string;
  secondary: string;
  symmetry: Symmetry;
  showGrid: boolean;
  showTiles: boolean;
  guide: GuideLayer | null;
  /** Colours the shade tool may use. */
  palette: string[];
  canUse: (color: string, composite: Grid) => string | null;
  onBlocked: (message: string) => void;
  onPick: (color: string, slot: "primary" | "secondary") => void;
  onZoomChange: (cell: number) => void;
  /** Space held (temporary hand tool), set by the editor's key handler. */
  spaceHeld: React.RefObject<boolean>;
  hover: HoverStore;
  /** Current stamp of the category kit (for the Stamp tool). */
  stampRows?: StampRows | null;
  /** Pattern tile used by the Fill tool, or null for a solid fill. */
  fillTile?: StampRows | null;
  overlay?: KitOverlay | null;
};

type Stroke =
  | {
      kind: "paint";
      pointerId: number;
      color: string;
      base: Grid;
      working: Grid;
      last: Point;
      trail: Point[];
      perfect: boolean;
      offsets: Point[];
      shadeCache?: Map<string, string | null>;
      shaded?: Set<number>;
      spray?: ReturnType<typeof setInterval>;
      cursor: Point;
    }
  | { kind: "shape"; pointerId: number; color: string; start: Point; last: Point; shape: ShapeKind }
  | { kind: "gradient"; pointerId: number; start: Point; last: Point; c0: string; c1: string; region: Mask }
  | { kind: "contour"; pointerId: number; color: string; points: Point[] }
  | { kind: "select"; pointerId: number; start: Point; last: Point; mode: SelectMode; oval: boolean; moved: boolean }
  | { kind: "lasso"; pointerId: number; points: Point[]; mode: SelectMode }
  | { kind: "move"; pointerId: number; start: Point; base: Grid; baseMask: Mask | null; delta: Point }
  | { kind: "pan"; pointerId: number; x: number; y: number; left: number; top: number }
  | {
      kind: "tap";
      pointerId: number;
      tool: "zoom" | "picker" | "wand" | "fill" | "stamp";
      at: Point;
      clientX: number;
      clientY: number;
      secondary: boolean;
      altKey: boolean;
      shiftKey: boolean;
      moved: boolean;
    };

type SelectMode = "replace" | "add" | "subtract";

const GUIDE_TINTS: Record<GuideColor, [string, string]> = {
  cyan: ["#0a7d91", "#b8f7ff"],
  magenta: ["#8a1670", "#ffc4f2"],
};

const nearestStep = (cell: number, dir: 1 | -1) =>
  dir > 0 ? (ZOOM_STEPS.find((z) => z > cell) ?? ZOOM_STEPS.at(-1)!) : ([...ZOOM_STEPS].reverse().find((z) => z < cell) ?? 1);

export const CanvasView = forwardRef<CanvasViewHandle, Props>(function CanvasView(props, ref) {
  const { doc, showGrid, showTiles, symmetry, guide } = props;
  const size = doc.size;
  const scrollRef = useRef<HTMLDivElement>(null);
  const surfaceRef = useRef<HTMLDivElement>(null);
  const artRef = useRef<HTMLCanvasElement>(null);
  const guideRef = useRef<HTMLCanvasElement>(null);
  const kitRef = useRef<HTMLCanvasElement>(null);
  const previewRef = useRef<HTMLCanvasElement>(null);
  const stroke = useRef<Stroke | null>(null);
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const pinch = useRef<{ d0: number; cell0: number; mid: { x: number; y: number } } | null>(null);
  const lastPaint = useRef<Point | null>(null);
  const anchor = useRef<{ rx: number; ry: number; ax: number; ay: number } | null>(null);
  const [fitCell, setFitCell] = useState(8);
  const [userCell, setUserCell] = useState<number | null>(null);
  const [liveMask, setLiveMask] = useState<Mask | null | undefined>(undefined);
  const [lassoPath, setLassoPath] = useState<string | null>(null);
  const [panning, setPanning] = useState(false);
  const latest = useRef(props);
  useLayoutEffect(() => {
    latest.current = props;
  });

  const cell = userCell ?? fitCell;
  const px = cell * size;

  // ------------------------------------------------------------ zoom
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => {
      const avail = Math.min(el.clientWidth, el.clientHeight) - 24;
      setFitCell(Math.max(1, Math.floor(avail / size)));
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [size]);

  useEffect(() => {
    latest.current.onZoomChange(cell);
  }, [cell]);

  /** Changes the zoom, keeping the art pixel under (ax, ay) in place. */
  function setZoom(next: number, ax?: number, ay?: number) {
    const s = surfaceRef.current?.getBoundingClientRect();
    const sc = scrollRef.current?.getBoundingClientRect();
    if (s && sc) {
      const x = ax ?? sc.left + sc.width / 2;
      const y = ay ?? sc.top + sc.height / 2;
      anchor.current = { rx: (x - s.left) / s.width, ry: (y - s.top) / s.height, ax: x, ay: y };
    }
    setUserCell(Math.max(1, Math.min(64, Math.round(next))));
  }

  useLayoutEffect(() => {
    const a = anchor.current;
    const s = surfaceRef.current?.getBoundingClientRect();
    const el = scrollRef.current;
    anchor.current = null;
    if (!a || !s || !el) return;
    el.scrollLeft += s.left + a.rx * s.width - a.ax;
    el.scrollTop += s.top + a.ry * s.height - a.ay;
  }, [cell]);

  useImperativeHandle(ref, () => ({
    zoomIn: () => setZoom(nearestStep(cell, 1)),
    zoomOut: () => setZoom(nearestStep(cell, -1)),
    fit: () => {
      anchor.current = null;
      setUserCell(null);
    },
  }));

  // Ctrl/⌘ + wheel (and trackpad pinch) zooms at the cursor.
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      if (!e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      const current = surfaceRef.current ? surfaceRef.current.getBoundingClientRect().width / size : 8;
      setZoom(nearestStep(Math.round(current), e.deltaY < 0 ? 1 : -1), e.clientX, e.clientY);
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, [size]);

  // ------------------------------------------------------------ rendering
  const renderArt = (grid: Grid) => {
    const ctx = artRef.current?.getContext("2d");
    if (ctx) drawGrid(ctx, grid, size);
  };

  useEffect(() => {
    if (!stroke.current) renderArt(doc.composite);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [doc.composite, size]);

  useEffect(() => {
    const canvas = guideRef.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx || !guide) return;
    canvas.width = guide.size;
    canvas.height = guide.size;
    const [dark, light] = GUIDE_TINTS[guide.color].map(hexToRgb);
    const img = ctx.createImageData(guide.size, guide.size);
    guide.grid.forEach((c, i) => {
      if (!c) return;
      const t = luminance(c);
      for (let k = 0; k < 3; k++) img.data[i * 4 + k] = dark[k] + (light[k] - dark[k]) * t;
      img.data[i * 4 + 3] = 255;
    });
    ctx.putImageData(img, 0, 0);
  }, [guide]);

  // Kit trace guide: faint fill, stronger edge cells.
  const overlayMask = props.overlay?.mask ?? null;
  const overlayColor = props.overlay?.color ?? "#ffffff";
  useEffect(() => {
    const ctx = kitRef.current?.getContext("2d");
    if (!ctx) return;
    ctx.clearRect(0, 0, size, size);
    if (!overlayMask) return;
    ctx.fillStyle = overlayColor;
    const at = (x: number, y: number) => inBounds(size, x, y) && overlayMask[y * size + x] === 1;
    for (let y = 0; y < size; y++)
      for (let x = 0; x < size; x++) {
        if (!at(x, y)) continue;
        const edge = !at(x - 1, y) || !at(x + 1, y) || !at(x, y - 1) || !at(x, y + 1);
        ctx.globalAlpha = edge ? 0.55 : 0.16;
        ctx.fillRect(x, y, 1, 1);
      }
    ctx.globalAlpha = 1;
  }, [overlayMask, overlayColor, size]);

  const clearPreview = () => previewRef.current?.getContext("2d")?.clearRect(0, 0, size, size);

  function drawPreview(points: Point[], color: string, alpha = 0.85) {
    const ctx = previewRef.current?.getContext("2d");
    if (!ctx) return;
    ctx.clearRect(0, 0, size, size);
    ctx.globalAlpha = alpha;
    ctx.fillStyle = color || "#ffffff";
    for (const [x, y] of points) if (inBounds(size, x, y)) ctx.fillRect(x, y, 1, 1);
    ctx.globalAlpha = 1;
  }

  // ------------------------------------------------------------ helpers
  function cellAt(e: { clientX: number; clientY: number }): Point {
    const r = artRef.current!.getBoundingClientRect();
    return [Math.floor(((e.clientX - r.left) / r.width) * size), Math.floor(((e.clientY - r.top) / r.height) * size)];
  }
  const clamp = ([x, y]: Point): Point => [Math.max(0, Math.min(size - 1, x)), Math.max(0, Math.min(size - 1, y))];

  /** Applies brush, symmetry, selection and dither to raw points. */
  function footprint(points: Point[], offsets: Point[], dither: boolean): Point[] {
    const sel = latest.current.doc.selection;
    return mirrorPoints(stamp(points, offsets), size, latest.current.symmetry).filter(
      ([x, y]) => inBounds(size, x, y) && (!sel || sel[y * size + x]) && (!dither || ditherOn(x, y)),
    );
  }

  /** Stamp cells (with colours) at a point, mirrored and limited to the selection. */
  function stampPlacement(at: Point, c1: string, c2: string): { pt: Point; color: string }[] {
    const p = latest.current;
    const rows = p.stampRows;
    if (!rows) return [];
    const sel = p.doc.selection;
    const out: { pt: Point; color: string }[] = [];
    for (const { pt, slot } of stampCells(rows, at[0], at[1])) {
      for (const m of mirrorPoints([pt], size, p.symmetry)) {
        if (!inBounds(size, m[0], m[1]) || (sel && !sel[m[1] * size + m[0]])) continue;
        out.push({ pt: m, color: slot === 1 ? c1 : c2 });
      }
    }
    return out;
  }

  function liveComposite(working: Grid): Grid {
    const d = latest.current.doc;
    return compose(
      d.layers.map((l, i) => (i === d.active ? { ...l, grid: working } : l)),
      size,
    );
  }

  /** Can the active layer be edited? Reports why not. */
  function editable(): boolean {
    const layer = latest.current.doc.activeLayer;
    if (layer.locked) {
      latest.current.onBlocked(`“${layer.name}” is locked. Unlock it in the Layers panel to draw on it.`);
      return false;
    }
    if (!layer.visible) {
      latest.current.onBlocked(`“${layer.name}” is hidden. Show it in the Layers panel to draw on it.`);
      return false;
    }
    return true;
  }

  function allowed(colors: string[]): boolean {
    const p = latest.current;
    const reason = firstBlocked(colors, p.doc.composite, p.canUse);
    if (reason) {
      p.onBlocked(reason);
      return false;
    }
    return true;
  }

  // ------------------------------------------------------------ paint strokes
  function paintPoints(s: Extract<Stroke, { kind: "paint" }>, raw: Point[]) {
    const p = latest.current;
    const tool = p.tool;
    if (tool === "shade") {
      const available = p.palette;
      for (const [x, y] of footprint(raw, s.offsets, false)) {
        const i = y * size + x;
        if (s.shaded!.has(i) || !s.working[i]) continue;
        s.shaded!.add(i);
        const from = s.working[i];
        let to = s.shadeCache!.get(from);
        if (to === undefined) {
          to = shadeColor(from, available, p.options.shadeMode);
          if (to && p.canUse(to, liveComposite(s.working))) to = null;
          s.shadeCache!.set(from, to);
        }
        if (to) s.working[i] = to;
      }
      return;
    }
    for (const [x, y] of footprint(raw, s.offsets, p.options.dither && tool !== "eraser")) s.working[y * size + x] = s.color;
  }

  /** Pixel-perfect: drops the corner pixel of L-shaped steps in 1px strokes. */
  function perfectStep(s: Extract<Stroke, { kind: "paint" }>, pt: Point) {
    const t = s.trail;
    const last = t[t.length - 1];
    if (last && last[0] === pt[0] && last[1] === pt[1]) return;
    if (t.length >= 2) {
      const a = t[t.length - 2];
      const b = last;
      const orthoAB = Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]) === 1;
      const orthoBC = Math.abs(b[0] - pt[0]) + Math.abs(b[1] - pt[1]) === 1;
      const diagAC = Math.abs(a[0] - pt[0]) === 1 && Math.abs(a[1] - pt[1]) === 1;
      if (orthoAB && orthoBC && diagAC) {
        for (const [x, y] of footprint([b], s.offsets, false)) s.working[y * size + x] = s.base[y * size + x];
        t.pop();
      }
    }
    t.push(pt);
    paintPoints(s, [pt]);
  }

  function extendPaint(s: Extract<Stroke, { kind: "paint" }>, to: Point) {
    const pts = linePoints(s.last[0], s.last[1], to[0], to[1]).slice(1);
    if (s.perfect) for (const pt of pts) perfectStep(s, pt);
    else paintPoints(s, pts);
    s.last = to;
  }

  function sprayBurst(s: Extract<Stroke, { kind: "paint" }>) {
    const { sprayRadius: r, sprayDensity: n } = latest.current.options;
    const pts: Point[] = [];
    for (let k = 0; k < n; k++) {
      const a = Math.random() * Math.PI * 2;
      const d = Math.sqrt(Math.random()) * r;
      pts.push([Math.round(s.cursor[0] + Math.cos(a) * d), Math.round(s.cursor[1] + Math.sin(a) * d)]);
    }
    paintPoints(s, pts);
    renderArt(liveComposite(s.working));
  }

  // ------------------------------------------------------------ pointer events
  function effectiveTool(e: React.PointerEvent): ToolId {
    const t = latest.current.tool;
    if (latest.current.spaceHeld.current || e.button === 1) return "hand";
    if (e.altKey && (COLOR_TOOLS.includes(t) || t === "eraser" || t === "shade")) return "picker";
    return t;
  }

  function cancel() {
    const s = stroke.current;
    stroke.current = null;
    if (s?.kind === "paint" && s.spray) clearInterval(s.spray);
    clearPreview();
    setLiveMask(undefined);
    setLassoPath(null);
    setPanning(false);
    renderArt(latest.current.doc.composite);
  }

  function runInstantTool(
    tool: "zoom" | "picker" | "wand" | "fill" | "stamp",
    at: Point,
    clientX: number,
    clientY: number,
    secondary: boolean,
    altKey: boolean,
    shiftKey: boolean,
  ) {
    const p = latest.current;
    const color = secondary ? p.secondary : p.primary;
    if (tool === "zoom") {
      const zoomOut = p.options.zoomMode === "out" ? !(secondary || altKey) : secondary || altKey;
      setZoom(nearestStep(cell, zoomOut ? -1 : 1), clientX, clientY);
      return;
    }
    if (tool === "picker") {
      if (!inBounds(size, at[0], at[1])) return;
      const c = p.doc.composite[at[1] * size + at[0]];
      if (c) p.onPick(c, secondary ? "secondary" : "primary");
      return;
    }
    if (tool === "wand") {
      const mode: SelectMode = altKey ? "subtract" : shiftKey ? "add" : p.options.selectMode;
      if (!inBounds(size, at[0], at[1])) return;
      const m = regionMask(p.doc.composite, size, at[0], at[1], {
        tolerance: p.options.tolerance,
        contiguous: p.options.contiguous,
        diagonal: p.options.diagonal,
      });
      p.doc.commit({ selection: combineMasks(p.doc.selection, m, mode) });
      return;
    }
    if (!editable()) return;
    if (tool === "fill") {
      const tile = p.fillTile ?? null;
      const other = secondary ? p.primary : p.secondary;
      if (!inBounds(size, at[0], at[1]) || !allowed(tile ? [color, other] : [color])) return;
      const grid = p.doc.activeLayer.grid;
      const starts = mirrorPoints([at], size, p.symmetry);
      const next = grid.slice();
      let changed = false;
      for (const [sx, sy] of starts) {
        const region = regionMask(grid, size, sx, sy, {
          tolerance: p.options.tolerance,
          contiguous: p.options.contiguous,
          diagonal: p.options.diagonal,
          limit: p.doc.selection,
        });
        for (let i = 0; i < region.length; i++) {
          if (!region[i]) continue;
          const x = i % size;
          const y = (i - x) / size;
          if (!tile && p.options.dither && !ditherOn(x, y)) continue;
          const c = tile && patternSlot(tile, x, y) === 2 ? other : color;
          if (next[i] !== c) {
            next[i] = c;
            changed = true;
          }
        }
      }
      if (changed) p.doc.setActiveGrid(next);
      return;
    }
    if (tool === "stamp") {
      const rows = p.stampRows;
      if (!rows || !inBounds(size, at[0], at[1])) return;
      const other = secondary ? p.primary : p.secondary;
      const cells = stampPlacement(at, color, other);
      if (!cells.length || !allowed([...new Set(cells.map((c) => c.color))])) return;
      const next = p.doc.activeLayer.grid.slice();
      for (const { pt, color: c } of cells) next[pt[1] * size + pt[0]] = c;
      p.doc.setActiveGrid(next);
    }
  }

  function onPointerDown(e: React.PointerEvent) {
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    // Two fingers: pinch to zoom and pan instead of drawing.
    if (pointers.current.size === 2) {
      cancel();
      const [p1, p2] = [...pointers.current.values()];
      pinch.current = {
        d0: Math.hypot(p1.x - p2.x, p1.y - p2.y) || 1,
        cell0: surfaceRef.current ? surfaceRef.current.getBoundingClientRect().width / size : cell,
        mid: { x: (p1.x + p2.x) / 2, y: (p1.y + p2.y) / 2 },
      };
      return;
    }
    if (pointers.current.size > 2) return;
    if (e.pointerType === "mouse" && e.button !== 0 && e.button !== 2 && e.button !== 1) return;

    const p = latest.current;
    const tool = effectiveTool(e);
    const secondary = e.button === 2;
    const at = cellAt(e);
    const color = secondary ? p.secondary : p.primary;
    const el = scrollRef.current!;
    try {
      surfaceRef.current!.setPointerCapture(e.pointerId);
    } catch {
      // Ignore synthetic/released pointer capture errors on mobile browsers.
    }
    clearPreview();

    if (tool === "hand") {
      stroke.current = { kind: "pan", pointerId: e.pointerId, x: e.clientX, y: e.clientY, left: el.scrollLeft, top: el.scrollTop };
      setPanning(true);
      return;
    }

    // On touch, defer single-tap tools until pointerup so finger 1 of a 2-finger pinch never commits accidentally.
    if (
      e.pointerType === "touch" &&
      (tool === "zoom" || tool === "picker" || tool === "wand" || tool === "fill" || tool === "stamp")
    ) {
      stroke.current = {
        kind: "tap",
        pointerId: e.pointerId,
        tool,
        at,
        clientX: e.clientX,
        clientY: e.clientY,
        secondary,
        altKey: e.altKey,
        shiftKey: e.shiftKey,
        moved: false,
      };
      return;
    }

    if (tool === "zoom" || tool === "picker" || tool === "wand" || tool === "fill" || tool === "stamp") {
      runInstantTool(tool, at, e.clientX, e.clientY, secondary, e.altKey, e.shiftKey);
      return;
    }

    // Selection tools work on what you see and never modify pixels.
    if (SELECT_TOOLS.includes(tool)) {
      const mode: SelectMode = e.altKey ? "subtract" : e.shiftKey ? "add" : p.options.selectMode;
      if (tool === "lasso") {
        stroke.current = { kind: "lasso", pointerId: e.pointerId, points: [clamp(at)], mode };
        return;
      }
      stroke.current = { kind: "select", pointerId: e.pointerId, start: clamp(at), last: clamp(at), mode, oval: tool === "select-ellipse", moved: false };
      return;
    }

    if (!editable()) return;

    if (tool === "move") {
      stroke.current = {
        kind: "move",
        pointerId: e.pointerId,
        start: at,
        base: p.doc.activeLayer.grid,
        baseMask: p.doc.selection,
        delta: [0, 0],
      };
      return;
    }

    if (tool === "gradient") {
      if (!inBounds(size, at[0], at[1])) return;
      const c0 = secondary ? p.secondary : p.primary;
      const c1 = secondary ? p.primary : p.secondary;
      if (!allowed([c0, c1])) return;
      const region =
        p.doc.selection ??
        regionMask(p.doc.activeLayer.grid, size, at[0], at[1], { tolerance: 0, contiguous: true, diagonal: false });
      stroke.current = { kind: "gradient", pointerId: e.pointerId, start: at, last: at, c0, c1, region };
      drawGradientPreview(stroke.current);
      return;
    }

    if (SHAPE_TOOLS.includes(tool)) {
      if (!allowed([color])) return;
      stroke.current = { kind: "shape", pointerId: e.pointerId, color, start: at, last: at, shape: tool as ShapeKind };
      drawShapePreview(stroke.current, e);
      return;
    }

    if (tool === "contour") {
      if (!allowed([color])) return;
      stroke.current = { kind: "contour", pointerId: e.pointerId, color, points: [at] };
      return;
    }

    // Freehand brushes: pencil, eraser, spray, shade.
    if (BRUSH_TOOLS.includes(tool)) {
      const brushColor = tool === "eraser" ? "" : color;
      if (tool !== "eraser" && tool !== "shade" && !allowed([brushColor])) return;
      const base = p.doc.activeLayer.grid;
      const s: Extract<Stroke, { kind: "paint" }> = {
        kind: "paint",
        pointerId: e.pointerId,
        color: brushColor,
        base,
        working: base.slice(),
        last: at,
        trail: [],
        perfect: p.options.pixelPerfect && p.options.brushSize === 1 && (tool === "pencil" || tool === "eraser"),
        offsets: tool === "spray" ? [[0, 0]] : brushOffsets(p.options.brushSize, p.options.brushShape),
        cursor: at,
      };
      if (tool === "shade") {
        s.shadeCache = new Map();
        s.shaded = new Set();
      }
      stroke.current = s;
      if (tool === "spray") {
        sprayBurst(s);
        s.spray = setInterval(() => stroke.current === s && sprayBurst(s), 45);
        return;
      }
      // Shift+click: straight line from the end of the previous stroke.
      if (e.shiftKey && lastPaint.current && tool !== "shade") {
        s.last = lastPaint.current;
        paintPoints(s, [s.last]);
        extendPaint(s, at);
      } else if (s.perfect) perfectStep(s, at);
      else paintPoints(s, [at]);
      renderArt(liveComposite(s.working));
    }
  }

  function drawShapePreview(s: Extract<Stroke, { kind: "shape" }>, e: { shiftKey: boolean; ctrlKey: boolean; metaKey: boolean }) {
    const p = latest.current;
    const pts = shapePoints(s.shape, s.start, s.last, {
      filled: p.options.filled,
      constrain: e.shiftKey,
      fromCenter: e.ctrlKey || e.metaKey,
    });
    const offsets: Point[] = p.options.filled ? [[0, 0]] : brushOffsets(p.options.brushSize, p.options.brushShape);
    drawPreview(footprint(pts, offsets, p.options.dither), s.color);
  }

  function gradientCells(s: Extract<Stroke, { kind: "gradient" }>): Map<number, string> {
    const p = latest.current;
    const base = ditheredGradient(s.region, size, s.start, s.last, s.c0, s.c1);
    if (p.symmetry === "none") return base;
    const sel = p.doc.selection;
    const out = new Map<number, string>();
    for (const [i, c] of base) {
      const x = i % size;
      const y = (i - x) / size;
      for (const [mx, my] of mirrorPoints([[x, y]], size, p.symmetry)) {
        if (!inBounds(size, mx, my)) continue;
        const mi = my * size + mx;
        if (sel && !sel[mi]) continue;
        out.set(mi, c);
      }
    }
    return out;
  }

  function drawGradientPreview(s: Extract<Stroke, { kind: "gradient" }>) {
    const ctx = previewRef.current?.getContext("2d");
    if (!ctx) return;
    ctx.clearRect(0, 0, size, size);
    for (const [i, c] of gradientCells(s)) {
      if (!c) continue;
      ctx.fillStyle = c;
      ctx.fillRect(i % size, Math.floor(i / size), 1, 1);
    }
  }

  function onPointerMove(e: React.PointerEvent) {
    if (pointers.current.has(e.pointerId)) pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });

    // Pinch zoom + pan.
    if (pinch.current && pointers.current.size === 2) {
      const [p1, p2] = [...pointers.current.values()];
      const d = Math.hypot(p1.x - p2.x, p1.y - p2.y);
      const mid = { x: (p1.x + p2.x) / 2, y: (p1.y + p2.y) / 2 };
      const el = scrollRef.current!;
      el.scrollLeft -= mid.x - pinch.current.mid.x;
      el.scrollTop -= mid.y - pinch.current.mid.y;
      pinch.current.mid = mid;
      const next = Math.round(pinch.current.cell0 * (d / pinch.current.d0));
      if (next !== cell) setZoom(next, mid.x, mid.y);
      return;
    }

    const p = latest.current;
    const at = cellAt(e);
    const s = stroke.current;

    // Hover: status bar + brush preview.
    if (inBounds(size, at[0], at[1])) p.hover.set({ x: at[0], y: at[1], color: p.doc.composite[at[1] * size + at[0]] });
    else p.hover.set(null);
    if (!s) {
      showHoverPreview(at);
      return;
    }
    if (s.pointerId !== e.pointerId) return;

    switch (s.kind) {
      case "tap": {
        if (Math.hypot(e.clientX - s.clientX, e.clientY - s.clientY) > 18) s.moved = true;
        return;
      }
      case "pan": {
        const el = scrollRef.current!;
        el.scrollLeft = s.left - (e.clientX - s.x);
        el.scrollTop = s.top - (e.clientY - s.y);
        return;
      }
      case "paint": {
        s.cursor = at;
        if (p.tool === "spray") return;
        if (at[0] === s.last[0] && at[1] === s.last[1]) return;
        extendPaint(s, at);
        renderArt(liveComposite(s.working));
        return;
      }
      case "shape": {
        const c = clamp(at);
        s.last = c;
        drawShapePreview(s, e);
        return;
      }
      case "gradient": {
        s.last = at;
        drawGradientPreview(s);
        return;
      }
      case "contour": {
        const c = clamp(at);
        const last = s.points[s.points.length - 1];
        if (c[0] === last[0] && c[1] === last[1]) return;
        s.points.push(...linePoints(last[0], last[1], c[0], c[1]).slice(1));
        drawPreview(closedPath(s.points), s.color, 0.7);
        return;
      }
      case "select": {
        const c = clamp(at);
        if (c[0] === s.last[0] && c[1] === s.last[1]) return;
        s.last = c;
        s.moved = true;
        setLiveMask(selectMask(s));
        return;
      }
      case "lasso": {
        const c = clamp(at);
        const last = s.points[s.points.length - 1];
        if (c[0] === last[0] && c[1] === last[1]) return;
        s.points.push(c);
        setLassoPath(`M${s.points.map(([x, y]) => `${x + 0.5} ${y + 0.5}`).join("L")}Z`);
        return;
      }
      case "move": {
        const delta: Point = [at[0] - s.start[0], at[1] - s.start[1]];
        if (delta[0] === s.delta[0] && delta[1] === s.delta[1]) return;
        s.delta = delta;
        const moved = translate(s.base, size, s.baseMask, delta[0], delta[1]);
        renderArt(liveComposite(moved.grid));
        if (s.baseMask) setLiveMask(moved.mask);
        return;
      }
    }
  }

  function selectMask(s: Extract<Stroke, { kind: "select" }>): Mask {
    const pts = shapePoints(s.oval ? "ellipse" : "rect", s.start, s.last, { filled: true, constrain: false, fromCenter: false });
    return maskFromPoints(pts, size);
  }

  function showHoverPreview(at: Point) {
    const p = latest.current;
    if (!inBounds(size, at[0], at[1]) || p.spaceHeld.current) {
      clearPreview();
      return;
    }
    const t = p.tool;
    if (t === "stamp") {
      // Show the motif in its real colours before clicking.
      const ctx = previewRef.current?.getContext("2d");
      if (!ctx) return;
      ctx.clearRect(0, 0, size, size);
      ctx.globalAlpha = 0.7;
      for (const { pt, color } of stampPlacement(at, p.primary, p.secondary)) {
        ctx.fillStyle = color || "#ffffff";
        ctx.fillRect(pt[0], pt[1], 1, 1);
      }
      ctx.globalAlpha = 1;
      return;
    }
    if (BRUSH_TOOLS.includes(t) && t !== "spray") {
      const pts = footprint([at], brushOffsets(p.options.brushSize, p.options.brushShape), false);
      drawPreview(pts, t === "eraser" ? "#ffffff" : t === "shade" ? "#000000" : p.primary, t === "pencil" ? 0.6 : 0.35);
    } else if (COLOR_TOOLS.includes(t)) {
      drawPreview(mirrorPoints([at], size, p.symmetry), p.primary, 0.6);
    } else clearPreview();
  }

  function onPointerUp(e: React.PointerEvent) {
    pointers.current.delete(e.pointerId);
    if (pinch.current) {
      if (pointers.current.size === 0) pinch.current = null;
      return;
    }
    const s = stroke.current;
    if (!s || s.pointerId !== e.pointerId) return;
    stroke.current = null;
    const p = latest.current;
    const d = p.doc;
    clearPreview();

    switch (s.kind) {
      case "tap":
        if (!s.moved) runInstantTool(s.tool, s.at, s.clientX, s.clientY, s.secondary, s.altKey, s.shiftKey);
        return;
      case "pan":
        setPanning(false);
        return;
      case "paint": {
        if (s.spray) clearInterval(s.spray);
        lastPaint.current = s.last;
        if (s.working.some((c, i) => c !== s.base[i])) d.setActiveGrid(s.working);
        else renderArt(d.composite);
        return;
      }
      case "shape": {
        const pts = shapePoints(s.shape, s.start, s.last, {
          filled: p.options.filled,
          constrain: e.shiftKey,
          fromCenter: e.ctrlKey || e.metaKey,
        });
        const offsets: Point[] = p.options.filled ? [[0, 0]] : brushOffsets(p.options.brushSize, p.options.brushShape);
        applyPoints(footprint(pts, offsets, p.options.dither), s.color);
        return;
      }
      case "gradient": {
        const next = d.activeLayer.grid.slice();
        for (const [i, c] of gradientCells(s)) next[i] = c;
        d.setActiveGrid(next);
        return;
      }
      case "contour": {
        const outlinePts = closedPath(s.points);
        const pts = p.options.filled ? [...polygonCells(s.points, size), ...outlinePts] : outlinePts;
        applyPoints(footprint(pts, p.options.filled ? [[0, 0]] : brushOffsets(p.options.brushSize, p.options.brushShape), p.options.dither), s.color);
        return;
      }
      case "select": {
        setLiveMask(undefined);
        // A simple click (no drag) clears the selection.
        if (!s.moved) {
          if (s.mode === "replace" && d.selection) d.commit({ selection: null });
          return;
        }
        d.commit({ selection: combineMasks(d.selection, selectMask(s), s.mode) });
        return;
      }
      case "lasso": {
        setLassoPath(null);
        if (s.points.length < 3) {
          if (s.mode === "replace" && d.selection) d.commit({ selection: null });
          return;
        }
        const cells = [...polygonCells(s.points, size), ...closedPath(s.points)];
        d.commit({ selection: combineMasks(d.selection, maskFromPoints(cells, size), s.mode) });
        return;
      }
      case "move": {
        setLiveMask(undefined);
        if (!s.delta[0] && !s.delta[1]) return;
        const moved = translate(s.base, size, s.baseMask, s.delta[0], s.delta[1]);
        d.setActiveGrid(moved.grid, s.baseMask ? moved.mask : undefined);
        return;
      }
    }
  }

  function applyPoints(points: Point[], color: string) {
    const d = latest.current.doc;
    const next = d.activeLayer.grid.slice();
    let changed = false;
    for (const [x, y] of points) {
      const i = y * size + x;
      if (next[i] !== color) {
        next[i] = color;
        changed = true;
      }
    }
    if (changed) d.setActiveGrid(next);
  }

  function onPointerCancel(e: React.PointerEvent) {
    pointers.current.delete(e.pointerId);
    if (pointers.current.size < 2) pinch.current = null;
    if (stroke.current?.pointerId === e.pointerId) cancel();
  }

  const cancelRef = useRef(cancel);
  useLayoutEffect(() => {
    cancelRef.current = cancel;
  });

  // Block Safari's native page pinch-zoom gesture when pinching on the canvas surface.
  useEffect(() => {
    const surface = surfaceRef.current;
    if (!surface) return;
    const stopGesture = (e: Event) => e.preventDefault();
    surface.addEventListener("gesturestart", stopGesture, { passive: false });
    surface.addEventListener("gesturechange", stopGesture, { passive: false });
    return () => {
      surface.removeEventListener("gesturestart", stopGesture);
      surface.removeEventListener("gesturechange", stopGesture);
    };
  }, []);

  // Escape cancels the gesture in progress.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && stroke.current) {
        e.stopPropagation();
        cancelRef.current();
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, []);

  // ------------------------------------------------------------ overlays
  const shownMask = liveMask === undefined ? doc.selection : liveMask;
  const selectionPath = useMemo(() => (shownMask ? maskOutlinePath(shownMask, size) : ""), [shownMask, size]);
  const tool = props.tool;
  const cursor = panning
    ? "grabbing"
    : tool === "hand"
      ? "grab"
      : tool === "zoom"
        ? "zoom-in"
        : tool === "move"
          ? "move"
          : tool === "picker"
            ? "copy"
            : "crosshair";

  return (
    <div ref={scrollRef} className="flex h-full w-full overflow-auto overscroll-contain p-3" style={{ touchAction: "pan-x pan-y" }}>
      <div
        ref={surfaceRef}
        className="checker relative m-auto shrink-0 select-none border-[3px] border-ink shadow-[6px_6px_0_#0b0820] [-webkit-touch-callout:none]"
        style={{ width: px + 6, height: px + 6, cursor, touchAction: "none" }}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerCancel}
        onPointerLeave={() => {
          props.hover.set(null);
          if (!stroke.current) clearPreview();
        }}
        onContextMenu={(e) => e.preventDefault()}
      >
        <canvas ref={artRef} width={size} height={size} className="pixelated absolute inset-0 h-full w-full" />
        {guide && (
          <canvas
            ref={guideRef}
            className="pixelated pointer-events-none absolute inset-0 h-full w-full"
            style={{ opacity: guide.opacity }}
            aria-hidden
          />
        )}
        <canvas ref={kitRef} width={size} height={size} className="pixelated pointer-events-none absolute inset-0 h-full w-full" aria-hidden />
        {props.overlay?.bands?.map((b) => (
          <div
            key={b.label}
            className="pointer-events-none absolute inset-x-0 border-y-2 border-dashed"
            style={{ top: `${b.from * 100}%`, height: `${(b.to - b.from) * 100}%`, borderColor: overlayColor, background: `${overlayColor}14` }}
            aria-hidden
          >
            <span className="font-pixel absolute left-1 top-1 px-1 text-[0.65rem] font-bold text-ink" style={{ background: overlayColor }}>
              {b.label}
            </span>
          </div>
        ))}
        <canvas ref={previewRef} width={size} height={size} className="pixelated pointer-events-none absolute inset-0 h-full w-full" aria-hidden />
        {showGrid && cell >= 6 && (
          <div
            className="pointer-events-none absolute inset-0"
            style={{
              backgroundImage:
                "linear-gradient(to right, rgba(20,15,43,0.14) 1px, transparent 1px), linear-gradient(to bottom, rgba(20,15,43,0.14) 1px, transparent 1px)",
              backgroundSize: `${cell}px ${cell}px`,
            }}
          />
        )}
        {showTiles && (
          <div
            className="pointer-events-none absolute inset-0"
            style={{
              backgroundImage:
                "linear-gradient(to right, rgba(124,77,255,0.55) 1px, transparent 1px), linear-gradient(to bottom, rgba(124,77,255,0.55) 1px, transparent 1px)",
              backgroundSize: `${cell * 8}px ${cell * 8}px`,
            }}
          />
        )}
        {(symmetry === "vertical" || symmetry === "both") && (
          <div className="pointer-events-none absolute inset-y-0 left-1/2 w-0 -translate-x-1/2 border-l-2 border-dashed border-magenta" aria-hidden />
        )}
        {(symmetry === "horizontal" || symmetry === "both") && (
          <div className="pointer-events-none absolute inset-x-0 top-1/2 h-0 -translate-y-1/2 border-t-2 border-dashed border-magenta" aria-hidden />
        )}
        {(selectionPath || lassoPath) && (
          <svg className="pointer-events-none absolute inset-0 h-full w-full overflow-visible" viewBox={`0 0 ${size} ${size}`} aria-hidden>
            {[selectionPath, lassoPath].filter(Boolean).map((d, i) => (
              <g key={i}>
                <path d={d!} fill="none" stroke="#ffffff" strokeWidth={2} vectorEffect="non-scaling-stroke" />
                <path d={d!} fill="none" stroke="#0b0820" strokeWidth={2} strokeDasharray="4 4" vectorEffect="non-scaling-stroke" className="marching-ants" />
              </g>
            ))}
          </svg>
        )}
      </div>
    </div>
  );
});
