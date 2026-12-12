"use client";

import { CATEGORIES } from "@/lib/catalog";
import type { Kit } from "@/lib/editor/kits";
import type { ToolId } from "@/lib/editor/tools";
import { PixelIcon, type IconName } from "../pixel-icon";
import { Panel } from "./parts";

function KitButton({
  icon,
  label,
  onClick,
  active,
  accent,
  title,
}: {
  icon: IconName;
  label: string;
  onClick: () => void;
  active?: boolean;
  accent: string;
  title?: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      title={title ?? label}
      className={`flex min-h-[2.75rem] min-w-0 flex-1 flex-col items-center justify-center gap-0.5 border-2 border-ink px-0.5 text-[0.62rem] font-semibold leading-none text-ink shadow-[2px_2px_0_#0b0820] hover:-translate-y-px ${
        active ? "" : "kit-tint-25"
      }`}
      style={{ background: active ? accent : undefined, "--kit-accent": accent } as React.CSSProperties}
    >
      <PixelIcon name={icon} size={15} />
      <span className="max-w-full truncate">{label}</span>
    </button>
  );
}

export type KitActions = {
  tool: ToolId;
  selectTool: (id: ToolId) => void;
  /** Back to the last regular tool (clicking an active kit tool again). */
  leaveKitTool: () => void;
  guide: string;
  onGuide: (id: string) => void;
  usePalette: () => void;
  palettePreset: string;
  // Game items
  centerItem: () => void;
  itemOutline: () => void;
  // Characters
  frontFacing: boolean;
  toggleFrontFacing: () => void;
  groundShadow: () => void;
  // Moroccan
  riadMode: boolean;
  toggleRiad: () => void;
  patternsOn: boolean;
  patternFill: () => void;
};

/** The category's own toolbox: tools, trace guides and one-click helpers. */
export function KitPanel({ kit, a }: { kit: Kit; a: KitActions }) {
  const usingPalette = a.palettePreset === kit.palettePreset;
  const paletteName = kit.id === "characters" ? "skin & hair" : kit.id === "moroccan" ? "Moroccan" : "Pixel Lab";
  // What to draw in this category (shown here only, not on the setup screen).
  const ideas = CATEGORIES.find((c) => c.id === kit.id)?.examples;
  return (
    <Panel title={kit.title} icon={kit.icon} accent={kit.accent}>
      {/* The tip shows on taller screens; it is always available as the panel's tooltip. */}
      {ideas && (
        <p className="mb-1 text-[0.7rem] leading-snug" title={ideas}>
          <span className="font-semibold">Ideas:</span> <span className="text-lilac">{ideas}</span>
        </p>
      )}
      <p className="mb-2 text-[0.7rem] leading-snug text-lilac [@media(max-height:950px)]:hidden">{kit.tip}</p>

      <div className="flex gap-1" title={kit.tip}>
        {kit.tools.map((t) => (
          <KitButton
            key={t.id}
            icon={t.icon}
            label={t.label}
            accent={kit.accent}
            active={a.tool === t.id}
            onClick={() => (a.tool === t.id ? a.leaveKitTool() : a.selectTool(t.id))}
            title={
              a.tool === t.id
                ? `${t.label} is selected: click again to go back to your previous tool`
                : `${t.label}${t.key ? ` (${t.key})` : ""} — ${t.hint}`
            }
          />
        ))}
        {kit.id === "objects" && (
          <>
            <KitButton icon="target" label="Center" accent={kit.accent} onClick={a.centerItem} title="Move the whole drawing to the middle of the canvas" />
            <KitButton icon="outlineAction" label="Outline" accent={kit.accent} onClick={a.itemOutline} title="Add a dark outline around the whole item (on a new layer)" />
          </>
        )}
        {kit.id === "characters" && (
          <>
            <KitButton
              icon="mirror"
              label="Mirror"
              accent={kit.accent}
              active={a.frontFacing}
              onClick={a.toggleFrontFacing}
              title="Front-facing mode: what you draw on one side is mirrored on the other"
            />
            <KitButton icon="shadow" label="Shadow" accent={kit.accent} onClick={a.groundShadow} title="Add a ground shadow under the character (on a new layer)" />
          </>
        )}
        {kit.id === "moroccan" && (
          <>
            <KitButton icon="tiles" label="Riad" accent={kit.accent} active={a.riadMode} onClick={a.toggleRiad} title="Riad mode: left ↔ right symmetry and the 8×8 tile grid" />
            <KitButton icon="fill" label="Patterns" accent={kit.accent} active={a.patternsOn}
              onClick={a.patternFill}
              title={a.patternsOn ? "Patterns are on: click again for a plain fill and your previous tool" : "Fill areas with zellige patterns (choose in the options bar)"}
            />
          </>
        )}
        <KitButton
          icon="fill"
          label="Palette"
          accent={kit.accent}
          active={usingPalette}
          onClick={a.usePalette}
          title={usingPalette ? `Using the ${paletteName} palette: click again to go back to your previous one` : `Use the ${paletteName} palette`}
        />
      </div>

      <label className="mt-2 flex items-center gap-2 text-xs font-semibold">
        <span className="text-lilac">{kit.guideLabel}</span>
        <select className="input !min-h-10 !w-auto flex-1 !py-0 text-base lg:!min-h-8 lg:text-xs" value={a.guide} onChange={(e) => a.onGuide(e.target.value)}>
          {kit.guides.map((g) => (
            <option key={g.id} value={g.id}>
              {g.label}
            </option>
          ))}
        </select>
      </label>
    </Panel>
  );
}
