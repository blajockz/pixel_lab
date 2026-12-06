"use client";

import { useCallback, useMemo, useState } from "react";
import { compose, type Layer, type Mask } from "@/lib/editor/raster";
import { docToGrid, emptyGrid, gridToDoc, resizeGrid, type Grid } from "@/lib/pixels";
import type { CanvasSize, StoredLayer } from "@/lib/types";

export type DocState = {
  size: CanvasSize;
  /** Bottom (index 0) to top. */
  layers: Layer[];
  active: number;
  selection: Mask | null;
};

const LIMIT = 120;
export const MAX_LAYERS = 8;

let seq = 0;
export const newLayerId = () => `l${Date.now().toString(36)}${(seq++).toString(36)}`;

export function blankLayer(size: CanvasSize, name: string, grid?: Grid): Layer {
  return { id: newLayerId(), name, visible: true, locked: false, grid: grid ?? emptyGrid(size) };
}

/** Builds an editor document from a saved flat drawing (and its layers, if any). */
export function docStateFrom(size: CanvasSize, grid: Grid, layers?: StoredLayer[] | null): DocState {
  const restored =
    layers && layers.length
      ? layers
          .filter((l) => l.doc.size === size)
          .map((l) => ({ id: newLayerId(), name: l.name, visible: l.visible, locked: l.locked, grid: docToGrid(l.doc) }))
      : [];
  return {
    size,
    layers: restored.length ? restored : [blankLayer(size, "Layer 1", grid)],
    active: Math.max(0, restored.length - 1),
    selection: null,
  };
}

export function storedLayers(state: DocState): StoredLayer[] {
  return state.layers.map((l) => ({ name: l.name, visible: l.visible, locked: l.locked, doc: gridToDoc(l.grid, state.size) }));
}

/** Resizes every layer (32 ↔ 64), keeping the artwork. */
export function resizedState(state: DocState, to: CanvasSize): DocState {
  return {
    size: to,
    layers: state.layers.map((l) => ({ ...l, grid: resizeGrid(l.grid, state.size, to) })),
    active: state.active,
    selection: null,
  };
}

/** The artwork with layers, selection and undo/redo (every edit is one step). */
export function useDocument(initial: DocState) {
  const [hist, setHist] = useState({ present: initial, past: [] as DocState[], future: [] as DocState[] });
  const state = hist.present;

  const commit = useCallback((next: Partial<DocState> | ((s: DocState) => Partial<DocState>)) => {
    setHist((h) => {
      const patch = typeof next === "function" ? next(h.present) : next;
      const present = { ...h.present, ...patch };
      present.active = Math.max(0, Math.min(present.layers.length - 1, present.active));
      return { past: [...h.past.slice(-LIMIT + 1), h.present], present, future: [] };
    });
  }, []);

  /** Changes that should not be undone separately (e.g. picking the active layer). */
  const patch = useCallback((next: Partial<DocState>) => {
    setHist((h) => ({ ...h, present: { ...h.present, ...next } }));
  }, []);

  const undo = useCallback(() => {
    setHist((h) =>
      h.past.length ? { past: h.past.slice(0, -1), present: h.past[h.past.length - 1], future: [h.present, ...h.future] } : h,
    );
  }, []);

  const redo = useCallback(() => {
    setHist((h) => (h.future.length ? { past: [...h.past, h.present], present: h.future[0], future: h.future.slice(1) } : h));
  }, []);

  const reset = useCallback((s: DocState) => setHist({ present: s, past: [], future: [] }), []);

  /** Replaces the active layer's pixels (and optionally the selection). */
  const setActiveGrid = useCallback(
    (grid: Grid, selection?: Mask | null) => {
      commit((s) => ({
        layers: s.layers.map((l, i) => (i === s.active ? { ...l, grid } : l)),
        ...(selection !== undefined ? { selection } : {}),
      }));
    },
    [commit],
  );

  const composite = useMemo(() => compose(state.layers, state.size), [state.layers, state.size]);

  return {
    state,
    size: state.size,
    layers: state.layers,
    active: state.active,
    activeLayer: state.layers[state.active],
    selection: state.selection,
    composite,
    commit,
    patch,
    setActiveGrid,
    undo,
    redo,
    reset,
    canUndo: hist.past.length > 0,
    canRedo: hist.future.length > 0,
    historySize: hist.past.length,
  };
}

export type DocumentApi = ReturnType<typeof useDocument>;
