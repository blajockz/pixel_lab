"use client";

import type { Kit } from "@/lib/editor/kits";
import { BRUSH_TOOLS, SHAPE_TOOLS, SELECT_TOOLS, toolInfo, type ToolId, type ToolInfo, type ToolOptions } from "@/lib/editor/tools";
import { PixelIcon } from "../pixel-icon";
import { Segmented, Slider, Stepper, Toggle } from "./parts";

/** Options for the current tool, shown above the canvas. */
export function ToolOptionsBar({
  tool,
  options,
  onChange,
  hasSelection,
  kit,
  info: infoOverride,
}: {
  tool: ToolId;
  options: ToolOptions;
  onChange: (patch: Partial<ToolOptions>) => void;
  hasSelection: boolean;
  /** Category kit, for stamps and pattern fills. */
  kit?: Kit | null;
  /** Kit-specific name/icon of the tool. */
  info?: ToolInfo;
}) {
  const info = infoOverride ?? toolInfo(tool);
  const stampId = kit?.stamps.some((s) => s.id === options.stamp) ? options.stamp : kit?.stamps[0]?.id;
  const patterns = kit?.fillPatterns ?? [];
  const patternId = patterns.some((p) => p.id === options.fillPattern) ? options.fillPattern : "solid";
  const set = <K extends keyof ToolOptions>(k: K) => (v: ToolOptions[K]) => onChange({ [k]: v } as Partial<ToolOptions>);
  const usesBrush = (BRUSH_TOOLS.includes(tool) && tool !== "spray") || SHAPE_TOOLS.includes(tool) || tool === "contour";

  return (
    <div
      className="flex shrink-0 items-center gap-2"
      role="toolbar"
      aria-label={`${info.label} options`}
    >
      <span className="font-pixel hidden shrink-0 items-center gap-1.5 border-r-2 border-night-3 pr-3 text-sm font-bold text-cyan 2xl:flex">
        <PixelIcon name={info.icon} size={16} /> {info.label}
      </span>

      {usesBrush && (
        <>
          <Stepper label="Size" value={options.brushSize} min={1} max={16} onChange={set("brushSize")} />
          {options.brushSize > 1 && (
            <Segmented
              label="Shape"
              value={options.brushShape}
              onChange={set("brushShape")}
              options={[
                { value: "square", label: "Square", icon: "filled" },
                { value: "circle", label: "Round", icon: "circleFilled" },
              ]}
            />
          )}
        </>
      )}

      {(tool === "pencil" || tool === "eraser") && (
        <Toggle
          label="Pixel perfect"
          icon="pixelPerfect"
          checked={options.pixelPerfect}
          onChange={set("pixelPerfect")}
          title="Removes the extra corner pixels of curved strokes (1px brush)"
        />
      )}

      {(tool === "pencil" || tool === "spray" || tool === "fill" || SHAPE_TOOLS.includes(tool) || tool === "contour") && (
        <Toggle
          label="Dither"
          icon="dither"
          checked={options.dither}
          onChange={set("dither")}
          title="Paint in a checkerboard pattern (classic pixel-art shading)"
        />
      )}

      {tool === "spray" && (
        <>
          <Stepper label="Radius" value={options.sprayRadius} min={1} max={12} onChange={set("sprayRadius")} />
          <Stepper label="Density" value={options.sprayDensity} min={1} max={12} onChange={set("sprayDensity")} suffix="" />
        </>
      )}

      {tool === "shade" && (
        <Segmented
          label="Mode"
          value={options.shadeMode}
          onChange={set("shadeMode")}
          options={[
            { value: "darken", label: "Darken" },
            { value: "lighten", label: "Lighten" },
          ]}
        />
      )}

      {(SHAPE_TOOLS.includes(tool) && tool !== "line") || tool === "contour" ? (
        <Segmented
          label="Style"
          value={options.filled ? "filled" : "outline"}
          onChange={(v) => onChange({ filled: v === "filled" })}
          options={[
            { value: "outline", label: "Outline", icon: "outline" },
            { value: "filled", label: "Filled", icon: "filled" },
          ]}
        />
      ) : null}

      {tool === "stamp" && kit && (
        <Segmented
          label={info.label}
          value={stampId ?? ""}
          onChange={set("stamp")}
          options={kit.stamps.map((s) => ({ value: s.id, label: s.label, title: `${s.label} stamp` }))}
        />
      )}

      {tool === "fill" && patterns.length > 0 && (
        <Segmented
          label="Pattern"
          value={patternId}
          onChange={set("fillPattern")}
          options={patterns.map((p) => ({ value: p.id, label: p.label, title: p.id === "solid" ? "Plain fill" : `${p.label} pattern (primary + secondary colours)` }))}
        />
      )}

      {(tool === "fill" || tool === "wand") && (
        <>
          <Slider label="Tolerance" value={options.tolerance} min={0} max={128} onChange={set("tolerance")} />
          <Toggle
            label="Contiguous"
            checked={options.contiguous}
            onChange={set("contiguous")}
            title="On: only the connected area. Off: every pixel of that colour."
          />
          <Toggle label="Diagonals" checked={options.diagonal} onChange={set("diagonal")} title="Also spread through diagonal neighbours" />
        </>
      )}

      {SELECT_TOOLS.includes(tool) && (
        <Segmented
          label="Mode"
          value={options.selectMode}
          onChange={set("selectMode")}
          options={[
            { value: "replace", label: "New" },
            { value: "add", label: "Add", title: "Add to the selection (or hold Shift)" },
            { value: "subtract", label: "Remove", title: "Remove from the selection (or hold Alt)" },
          ]}
        />
      )}

      {tool === "zoom" && (
        <Segmented
          label="Zoom"
          value={options.zoomMode}
          onChange={set("zoomMode")}
          options={[
            { value: "in", label: "In (+)", icon: "zoomIn" },
            { value: "out", label: "Out (−)", icon: "zoomOut" },
          ]}
        />
      )}

      {tool === "move" && (
        <span className="hidden shrink-0 text-xs text-lilac 2xl:inline">
          {hasSelection ? "Moves the selected pixels." : "Nothing selected: moves the whole layer."}
        </span>
      )}

      {tool === "gradient" && (
        <span className="hidden shrink-0 text-xs text-lilac 2xl:inline">
          From primary to secondary colour{hasSelection ? ", inside the selection" : ", inside the area you start on"}.
        </span>
      )}

      {hasSelection && !SELECT_TOOLS.includes(tool) && tool !== "move" && (
        <span className="badge hidden shrink-0 !bg-lilac 2xl:inline-flex">Painting limited to the selection</span>
      )}
    </div>
  );
}
