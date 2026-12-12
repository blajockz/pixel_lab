"use client";

import { useEffect, useId, useRef, useState } from "react";
import { PALETTE_PRESETS } from "@/lib/catalog";
import { hexToRgb, rgbToHex, usedColors, type Grid } from "@/lib/pixels";
import { PixelIcon } from "../pixel-icon";
import { Panel } from "./parts";

export type Slot = "primary" | "secondary";

function hexToHsv(hex: string): [number, number, number] {
  const [r, g, b] = hexToRgb(hex).map((v) => v / 255);
  const max = Math.max(r, g, b);
  const d = max - Math.min(r, g, b);
  let h = 0;
  if (d) {
    if (max === r) h = ((g - b) / d) % 6;
    else if (max === g) h = (b - r) / d + 2;
    else h = (r - g) / d + 4;
    h *= 60;
    if (h < 0) h += 360;
  }
  return [h, max ? d / max : 0, max];
}

function hsvToHex(h: number, s: number, v: number): string {
  const f = (n: number) => {
    const k = (n + h / 60) % 6;
    return v - v * s * Math.max(0, Math.min(k, 4 - k, 1));
  };
  return rgbToHex(f(5) * 255, f(3) * 255, f(1) * 255);
}

/** Saturation/value square + hue strip + hex field. */
function ColorMixer({ color, onChange, onAdd }: { color: string; onChange: (c: string) => void; onAdd: (c: string) => void }) {
  const [hsv, setHsv] = useState(() => hexToHsv(color));
  const [hex, setHex] = useState(color);
  const lastOut = useRef(color);
  const hexId = useId();

  // Follow outside changes (palette clicks, picker) without fighting the drag.
  useEffect(() => {
    if (color === lastOut.current) return;
    lastOut.current = color;
    setHsv(hexToHsv(color));
    setHex(color);
  }, [color]);

  const emit = (next: [number, number, number]) => {
    setHsv(next);
    const out = hsvToHex(...next);
    lastOut.current = out;
    setHex(out);
    onChange(out);
  };

  const drag = (el: HTMLElement, e: React.PointerEvent, fn: (fx: number, fy: number) => void) => {
    el.setPointerCapture(e.pointerId);
    const move = (ev: PointerEvent | React.PointerEvent) => {
      const r = el.getBoundingClientRect();
      fn(Math.max(0, Math.min(1, (ev.clientX - r.left) / r.width)), Math.max(0, Math.min(1, (ev.clientY - r.top) / r.height)));
    };
    move(e);
    const up = () => {
      el.removeEventListener("pointermove", move);
      el.removeEventListener("pointerup", up);
      el.removeEventListener("pointercancel", up);
      el.removeEventListener("lostpointercapture", up);
    };
    el.addEventListener("pointermove", move);
    el.addEventListener("pointerup", up);
    el.addEventListener("pointercancel", up);
    el.addEventListener("lostpointercapture", up);
  };

  const [h, s, v] = hsv;
  return (
    <div className="space-y-2">
      <div
        role="slider"
        aria-label="Saturation and brightness"
        aria-valuenow={Math.round(s * 100)}
        aria-valuetext={`saturation ${Math.round(s * 100)}%, brightness ${Math.round(v * 100)}%`}
        tabIndex={0}
        className="relative h-28 w-full cursor-crosshair border-2 border-ink"
        style={{
          background: `linear-gradient(to top, #000, transparent), linear-gradient(to right, #fff, hsl(${h} 100% 50%))`,
          touchAction: "none",
        }}
        onPointerDown={(e) => drag(e.currentTarget, e, (fx, fy) => emit([h, fx, 1 - fy]))}
        onKeyDown={(e) => {
          const step = 0.05;
          if (e.key === "ArrowRight") emit([h, Math.min(1, s + step), v]);
          else if (e.key === "ArrowLeft") emit([h, Math.max(0, s - step), v]);
          else if (e.key === "ArrowUp") emit([h, s, Math.min(1, v + step)]);
          else if (e.key === "ArrowDown") emit([h, s, Math.max(0, v - step)]);
          else return;
          e.preventDefault();
        }}
      >
        <span
          className="pointer-events-none absolute h-3 w-3 -translate-x-1/2 -translate-y-1/2 border-2 border-white outline-2 outline-ink"
          style={{ left: `${s * 100}%`, top: `${(1 - v) * 100}%` }}
        />
      </div>
      <div
        role="slider"
        aria-label="Hue"
        aria-valuemin={0}
        aria-valuemax={360}
        aria-valuenow={Math.round(h)}
        tabIndex={0}
        className="relative h-7 w-full cursor-pointer border-2 border-ink lg:h-4"
        style={{ background: "linear-gradient(90deg,#f00,#ff0,#0f0,#0ff,#00f,#f0f,#f00)", touchAction: "none" }}
        onPointerDown={(e) => drag(e.currentTarget, e, (fx) => emit([fx * 359.9, s, v]))}
        onKeyDown={(e) => {
          if (e.key === "ArrowRight") emit([Math.min(359.9, h + 5), s, v]);
          else if (e.key === "ArrowLeft") emit([Math.max(0, h - 5), s, v]);
          else return;
          e.preventDefault();
        }}
      >
        <span className="pointer-events-none absolute -top-1 h-8 w-2 -translate-x-1/2 border-2 border-ink bg-white lg:h-5 lg:w-1.5" style={{ left: `${(h / 360) * 100}%` }} />
      </div>
      <div className="flex items-center gap-2">
        <label htmlFor={hexId} className="text-xs font-semibold text-lilac">
          Hex
        </label>
        <input
          id={hexId}
          className="input !min-h-10 !py-1 font-mono text-base uppercase lg:!min-h-9 lg:text-sm"
          value={hex}
          maxLength={7}
          spellCheck={false}
          onChange={(e) => {
            const v = e.target.value.startsWith("#") ? e.target.value : `#${e.target.value}`;
            setHex(v);
            if (/^#[0-9a-fA-F]{6}$/.test(v)) {
              const c = v.toLowerCase();
              lastOut.current = c;
              setHsv(hexToHsv(c));
              onChange(c);
            }
          }}
        />
        <button type="button" className="btn btn-sm btn-ghost shrink-0" onClick={() => onAdd(color)} title="Add this colour to your palette">
          <PixelIcon name="plus" size={12} /> Add
        </button>
      </div>
    </div>
  );
}

export function ColorPanel({
  primary,
  secondary,
  onColor,
  onSwap,
  composite,
  palette,
  customAllowed,
  canUse,
  preset,
  onPreset,
  onAddColor,
  onReplace,
  children,
}: {
  primary: string;
  secondary: string;
  onColor: (c: string, slot: Slot) => void;
  onSwap: () => void;
  composite: Grid;
  /** Colours offered (constraint palette, or preset + custom colours). */
  palette: string[];
  customAllowed: boolean;
  canUse: (c: string, grid: Grid) => string | null;
  preset: string;
  onPreset: (id: string) => void;
  onAddColor: (c: string) => void;
  onReplace: () => void;
  children?: React.ReactNode;
}) {
  const [target, setTarget] = useState<Slot>("primary");
  const [mixerOpen, setMixerOpen] = useState(false);
  const used = usedColors(composite);
  const usedList = [...used];
  const swatches = [...new Set(palette)];
  const current = target === "primary" ? primary : secondary;

  const swatch = (c: string, opts?: { small?: boolean }) => {
    const blocked = canUse(c, composite);
    const isPrimary = c === primary;
    const isSecondary = c === secondary;
    return (
      <button
        key={c}
        type="button"
        aria-label={`${c}${isPrimary ? ", primary" : ""}${isSecondary ? ", secondary" : ""}${blocked ? ", not available" : ""}`}
        title={blocked ?? `${c.toUpperCase()} — click: ${target}, right-click: secondary`}
        onClick={() => onColor(c, target)}
        onContextMenu={(e) => {
          e.preventDefault();
          onColor(c, "secondary");
        }}
        className={`relative aspect-square border-2 border-ink transition-transform duration-75 hover:-translate-y-0.5 ${
          opts?.small ? "min-h-9 lg:min-h-6" : "min-h-10 lg:min-h-7"
        } ${isPrimary ? "z-10 outline-3 outline-offset-1 outline-cyan" : isSecondary ? "outline-2 outline-offset-1 outline-magenta" : ""} ${
          blocked ? "opacity-35" : ""
        }`}
        style={{ background: c }}
      >
        {blocked && (
          <span className="absolute inset-0 grid place-items-center text-base font-bold text-ink" aria-hidden>
            ×
          </span>
        )}
      </button>
    );
  };

  return (
    <Panel
      title="Colours"
      icon="fill"
      badge={
        <span className={`badge shrink-0 ${used.size > 8 ? "!bg-sun" : ""}`} title="Recommended: 4 to 8 colours" aria-live="polite">
          {used.size} used
        </span>
      }
    >
      {/* Primary / secondary */}
      <div className="flex items-center gap-3">
        <div className="relative h-12 w-16 shrink-0" role="radiogroup" aria-label="Colour slot">
          <button
            type="button"
            role="radio"
            aria-checked={target === "secondary"}
            aria-label={`Secondary colour (${secondary || "none"})`}
            onClick={() => setTarget("secondary")}
            title="Secondary colour (right-click / gradient end)"
            className={`absolute bottom-0 right-0 h-9 w-9 border-[3px] border-ink ${target === "secondary" ? "outline-3 outline-cyan" : ""}`}
            style={{ background: secondary || "transparent" }}
          />
          <button
            type="button"
            role="radio"
            aria-checked={target === "primary"}
            aria-label={`Primary colour (${primary})`}
            onClick={() => setTarget("primary")}
            title="Primary colour"
            className={`absolute left-0 top-0 z-10 h-9 w-9 border-[3px] border-ink shadow-[2px_2px_0_#0b0820] ${
              target === "primary" ? "outline-3 outline-cyan" : ""
            }`}
            style={{ background: primary }}
          />
        </div>
        <div className="min-w-0 flex-1 space-y-0.5 text-xs">
          <p>
            <span className="font-semibold">Primary</span> <span className="font-mono uppercase">{primary}</span>
          </p>
          <p>
            <span className="font-semibold">Secondary</span> <span className="font-mono uppercase">{secondary}</span>
          </p>
        </div>
        <button type="button" onClick={onSwap} className="btn btn-sm btn-ghost shrink-0 !min-h-10 !px-2.5 !text-xs lg:!min-h-8 lg:!px-2" title="Swap colours (X)">
          <PixelIcon name="swap" size={12} /> Swap
        </button>
      </div>
      {/* Palette */}
      <div
        className="mt-2 flex items-center gap-1.5"
        title={`Palette clicks set the ${target} colour. Right-click sets the secondary. Recommended: 4 to 8 colours.`}
      >
        {customAllowed ? (
          <select
            aria-label="Palette preset"
            className="input !min-h-10 !w-auto min-w-0 flex-1 !py-0.5 text-base lg:!min-h-8 lg:text-xs"
            value={preset}
            onChange={(e) => onPreset(e.target.value)}
          >
            {PALETTE_PRESETS.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        ) : (
          <span className="badge flex-1 !bg-magenta">Constraint palette</span>
        )}
        {customAllowed && (
          <button
            type="button"
            className="btn btn-sm btn-ghost shrink-0 !min-h-10 !px-2.5 !text-xs lg:!min-h-8 lg:!px-2"
            aria-expanded={mixerOpen}
            onClick={() => setMixerOpen((o) => !o)}
            title="Mix a custom colour"
          >
            <PixelIcon name="picker" size={12} /> {mixerOpen ? "Close" : "Mix"}
          </button>
        )}
      </div>
      {customAllowed && mixerOpen && (
        <div className="mt-2">
          <ColorMixer color={current} onChange={(c) => onColor(c, target)} onAdd={onAddColor} />
        </div>
      )}
      <div className="mt-2 grid grid-cols-6 gap-1.5 sm:grid-cols-8" role="group" aria-label="Palette">
        {swatches.map((c) => swatch(c))}
      </div>

      {/* Colours in the drawing (one compact row) */}
      {usedList.length > 0 && (
        <div className="mt-2 flex items-center gap-1.5 border-t-2 border-night-3 pt-2">
          <span className="shrink-0 text-[0.7rem] font-semibold" title="Colours in your drawing">
            Used
          </span>
          <div className="flex min-w-0 flex-1 gap-1.5 overflow-x-auto [&>button]:w-9 [&>button]:shrink-0 lg:gap-1 lg:[&>button]:w-6">
            {usedList.slice(0, 40).map((c) => swatch(c, { small: true }))}
          </div>
          <button type="button" className="shrink-0 text-[0.7rem] font-semibold text-cyan underline underline-offset-2" onClick={onReplace}>
            Replace…
          </button>
        </div>
      )}
      {children}
    </Panel>
  );
}
