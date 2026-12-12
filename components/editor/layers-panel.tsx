"use client";

import { useEffect, useRef, useState } from "react";
import type { Layer } from "@/lib/editor/raster";
import { drawGrid } from "@/lib/pixels";
import { PixelIcon } from "../pixel-icon";
import { ActionButton, Panel } from "./parts";
import { MAX_LAYERS, blankLayer, newLayerId, type DocumentApi } from "./use-document";

function Thumb({ layer, size }: { layer: Layer; size: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const ctx = ref.current?.getContext("2d");
    if (ctx) drawGrid(ctx, layer.grid, size);
  }, [layer.grid, size]);
  return <canvas ref={ref} width={size} height={size} className="checker pixelated h-9 w-9 shrink-0 border-2 border-ink" aria-hidden />;
}

export function LayersPanel({ doc }: { doc: DocumentApi }) {
  const { layers, active, size } = doc;
  const [editing, setEditing] = useState<string | null>(null);
  const [draftName, setDraftName] = useState("");

  const update = (i: number, patch: Partial<Layer>) => doc.commit((s) => ({ layers: s.layers.map((l, k) => (k === i ? { ...l, ...patch } : l)) }));

  const add = () =>
    doc.commit((s) => {
      const used = new Set(s.layers.map((l) => l.name));
      let n = s.layers.length + 1;
      while (used.has(`Layer ${n}`)) n++;
      const next = [...s.layers];
      next.splice(s.active + 1, 0, blankLayer(s.size, `Layer ${n}`));
      return { layers: next, active: s.active + 1 };
    });

  const duplicate = () =>
    doc.commit((s) => {
      const src = s.layers[s.active];
      const next = [...s.layers];
      next.splice(s.active + 1, 0, { ...src, id: newLayerId(), name: `${src.name} copy`, locked: false });
      return { layers: next, active: s.active + 1 };
    });

  const activeLayer = layers[active];
  const belowLayer = active > 0 ? layers[active - 1] : null;
  const canDelete = layers.length > 1 && !activeLayer?.locked;
  const canMerge = active > 0 && !activeLayer?.locked && !belowLayer?.locked;

  const remove = () => {
    if (!canDelete) return;
    doc.commit((s) => ({
      layers: s.layers.filter((_, i) => i !== s.active),
      active: Math.max(0, s.active - 1),
    }));
  };

  const move = (dir: 1 | -1) =>
    doc.commit((s) => {
      const j = s.active + dir;
      if (j < 0 || j >= s.layers.length) return {};
      const next = [...s.layers];
      [next[s.active], next[j]] = [next[j], next[s.active]];
      return { layers: next, active: j };
    });

  const mergeDown = () => {
    if (!canMerge) return;
    doc.commit((s) => {
      if (s.active === 0) return {};
      const top = s.layers[s.active];
      const below = s.layers[s.active - 1];
      if (top.locked || below.locked) return {};
      const merged = below.grid.map((c, i) => (top.visible && top.grid[i] ? top.grid[i] : c));
      const next = s.layers.filter((_, i) => i !== s.active);
      next[s.active - 1] = { ...below, grid: merged };
      return { layers: next, active: s.active - 1 };
    });
  };

  const commitName = (i: number) => {
    const name = draftName.trim().slice(0, 24);
    if (name && name !== layers[i].name) update(i, { name });
    setEditing(null);
  };

  // Top layer first, like in most editors.
  const order = layers.map((_, i) => i).reverse();

  return (
    <Panel title="Layers" icon="layers" grow badge={<span className="badge shrink-0">{layers.length}/{MAX_LAYERS}</span>}>
      <ul
        className="max-h-44 space-y-1.5 overflow-y-auto lg:max-h-none lg:min-h-0 lg:flex-1"
        aria-label="Layers, top to bottom"
        title="Double-click a name to rename it. Hidden layers are not exported."
      >
        {order.map((i) => {
          const l = layers[i];
          const isActive = i === active;
          return (
            <li
              key={l.id}
              className={`flex items-center gap-2 border-2 px-1.5 py-1 ${isActive ? "border-cyan bg-night-3" : "border-ink bg-night"}`}
            >
              {editing === l.id ? (
                <div className="flex min-w-0 flex-1 items-center gap-2">
                  <Thumb layer={l} size={size} />
                  <input
                    className="input !min-h-10 !py-0.5 text-base lg:!min-h-8 lg:text-sm"
                    value={draftName}
                    autoFocus
                    maxLength={24}
                    aria-label="Layer name"
                    onChange={(e) => setDraftName(e.target.value)}
                    onBlur={() => commitName(i)}
                    onKeyDown={(e) => {
                      e.stopPropagation();
                      if (e.key === "Enter") commitName(i);
                      if (e.key === "Escape") setEditing(null);
                    }}
                  />
                </div>
              ) : (
                <button
                  type="button"
                  className="flex min-h-10 min-w-0 flex-1 items-center gap-2 text-left lg:min-h-8"
                  aria-pressed={isActive}
                  aria-label={`Select ${l.name}`}
                  onClick={() => doc.patch({ active: i })}
                  onDoubleClick={() => {
                    setEditing(l.id);
                    setDraftName(l.name);
                  }}
                >
                  <Thumb layer={l} size={size} />
                  <span className={`truncate text-sm ${l.visible ? "" : "text-lilac line-through"}`}>{l.name}</span>
                </button>
              )}
              {editing !== l.id && (
                <button
                  type="button"
                  className="grid h-10 w-10 shrink-0 place-items-center border-2 border-ink bg-cream text-ink lg:h-8 lg:w-8"
                  aria-label={`Rename ${l.name}`}
                  title="Rename layer"
                  onClick={() => {
                    setEditing(l.id);
                    setDraftName(l.name);
                  }}
                >
                  <PixelIcon name="pencil" size={14} />
                </button>
              )}
              <button
                type="button"
                className="grid h-10 w-10 shrink-0 place-items-center border-2 border-ink bg-cream text-ink lg:h-8 lg:w-8"
                aria-pressed={l.visible}
                aria-label={l.visible ? `Hide ${l.name}` : `Show ${l.name}`}
                title={l.visible ? "Hide layer" : "Show layer"}
                onClick={() => update(i, { visible: !l.visible })}
              >
                <PixelIcon name={l.visible ? "eye" : "eyeOff"} size={14} />
              </button>
              <button
                type="button"
                className={`grid h-10 w-10 shrink-0 place-items-center border-2 border-ink lg:h-8 lg:w-8 ${l.locked ? "bg-sun text-ink" : "bg-cream text-ink"}`}
                aria-pressed={l.locked}
                aria-label={l.locked ? `Unlock ${l.name}` : `Lock ${l.name}`}
                title={l.locked ? "Unlock layer" : "Lock layer (prevents changes)"}
                onClick={() => update(i, { locked: !l.locked })}
              >
                <PixelIcon name={l.locked ? "lock" : "unlock"} size={14} />
              </button>
            </li>
          );
        })}
      </ul>
      <div className="mt-2 grid shrink-0 grid-cols-3 gap-1 sm:grid-cols-6 [&>button]:min-w-0">
        <ActionButton icon="plus" label="New" onClick={add} disabled={layers.length >= MAX_LAYERS} title="New layer above (Ctrl+Shift+N)" />
        <ActionButton icon="copy" label="Clone" onClick={duplicate} disabled={layers.length >= MAX_LAYERS} title="Duplicate this layer" />
        <ActionButton icon="up" label="Up" onClick={() => move(1)} disabled={active >= layers.length - 1} title="Move layer up" />
        <ActionButton icon="down" label="Down" onClick={() => move(-1)} disabled={active === 0} title="Move layer down" />
        <ActionButton
          icon="merge"
          label="Merge"
          onClick={mergeDown}
          disabled={!canMerge}
          title={activeLayer?.locked || belowLayer?.locked ? "Unlock both layers to merge" : "Merge into the layer below"}
        />
        <ActionButton
          icon="trash"
          label="Delete"
          tone="danger"
          onClick={remove}
          disabled={!canDelete}
          title={activeLayer?.locked ? "Unlock this layer before deleting" : "Delete this layer"}
        />
      </div>
    </Panel>
  );
}
