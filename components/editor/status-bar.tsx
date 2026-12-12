"use client";

import { maskBounds, type Mask } from "@/lib/editor/raster";
import { toolInfo, type ToolId } from "@/lib/editor/tools";
import { PixelIcon } from "../pixel-icon";
import type { HoverStore } from "./hover-store";
import { useHover } from "./hover-store";

function ViewButton({
  icon,
  label,
  onClick,
  active,
  title,
}: {
  icon: Parameters<typeof PixelIcon>[0]["name"];
  label: string;
  onClick: () => void;
  active?: boolean;
  title?: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      aria-label={title ?? label}
      title={title ?? label}
      className={`flex min-h-10 shrink-0 items-center gap-1 border-2 border-ink px-2 text-xs font-semibold lg:min-h-8 ${
        active ? "bg-cyan text-ink" : "bg-night-3 text-cream hover:bg-[#33246f]"
      }`}
    >
      <PixelIcon name={icon} size={13} /> {label}
    </button>
  );
}

/**
 * Bottom bar: page/view properties (zoom, grids, canvas, export) and cursor
 * information (position, colour under the cursor, selection size).
 */
export function BottomBar({
  hover,
  tool,
  selection,
  size,
  zoom,
  layerName,
  showGrid,
  showTiles,
  onToggleGrid,
  onToggleTiles,
  onZoomIn,
  onZoomOut,
  onFit,
  extras,
  hint,
}: {
  hover: HoverStore;
  tool: ToolId;
  selection: Mask | null;
  size: number;
  zoom: number;
  layerName: string;
  showGrid: boolean;
  showTiles: boolean;
  onToggleGrid: () => void;
  onToggleTiles: () => void;
  onZoomIn: () => void;
  onZoomOut: () => void;
  onFit: () => void;
  /** Page-level controls from the host page (canvas size, export…). */
  extras?: React.ReactNode;
  /** Hint for the current tool (kit tools have their own). */
  hint?: string;
}) {
  const toolHint = hint ?? toolInfo(tool).hint;
  const h = useHover(hover);
  const b = selection ? maskBounds(selection, size) : null;
  return (
    <div className="panel-dark flex min-h-11 items-center gap-3 overflow-x-auto px-2 py-1 text-xs" role="toolbar" aria-label="View and page">
      {/* Cursor info (hidden on touch/phones where hover doesn't exist so zoom & grid stay immediately visible) */}
      <div className="flex shrink-0 items-center gap-3">
        <span className="hidden w-[8.5ch] font-mono tabular-nums text-cream sm:inline" aria-label="Cursor position">
          {h ? `x${String(h.x).padStart(3, " ")} y${String(h.y).padStart(3, " ")}` : "x  – y  –"}
        </span>
        <span className="hidden w-[9.5ch] items-center gap-1.5 font-mono sm:flex">
          <span className="checker inline-block h-3.5 w-3.5 shrink-0 border border-ink" style={h?.color ? { background: h.color } : undefined} aria-hidden />
          {h ? (h.color ? h.color.toUpperCase() : "none") : "—"}
        </span>
        {b && (
          <span className="text-cyan">
            Sel. {b.w}×{b.h}
          </span>
        )}
        <span className="hidden text-lilac 2xl:inline">Layer: {layerName}</span>
      </div>

      <span className="hidden min-w-0 flex-1 truncate text-lilac 2xl:block" title={toolHint}>
        {toolHint}
      </span>

      {/* Page properties */}
      <div className="flex shrink-0 items-center gap-1.5 sm:ml-auto sm:border-l-2 sm:border-night-3 sm:pl-3">
        {extras}
        <ViewButton icon="grid" label="Grid" active={showGrid} onClick={onToggleGrid} title="Pixel grid (#)" />
        <ViewButton icon="tiles" label="8×8" active={showTiles} onClick={onToggleTiles} title="8×8 guide grid" />
      </div>
      <div className="flex shrink-0 items-center gap-1.5 border-l-2 border-night-3 pl-3" role="group" aria-label="Zoom">
        <ViewButton icon="zoomOut" label="" onClick={onZoomOut} title="Zoom out (−)" />
        <span className="font-pixel min-w-[5ch] text-center text-sm" aria-live="polite" aria-label="Zoom level">
          {zoom * 100}%
        </span>
        <ViewButton icon="zoomIn" label="" onClick={onZoomIn} title="Zoom in (+)" />
        <ViewButton icon="fit" label="Fit" onClick={onFit} title="Fit to screen (0)" />
      </div>
    </div>
  );
}
