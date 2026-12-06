"use client";

import { useEffect, useRef, useState } from "react";
import type { SceneKind } from "@/lib/editor/kits";
import { drawGrid, type Grid } from "@/lib/pixels";

function Art({ grid, size, px, style }: { grid: Grid; size: number; px: number; style?: React.CSSProperties }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const ctx = ref.current?.getContext("2d");
    if (ctx) drawGrid(ctx, grid, size);
  }, [grid, size]);
  return <canvas ref={ref} width={size} height={size} className="pixelated block" style={{ width: px, height: px, ...style }} aria-hidden />;
}

/** Game item: in an inventory slot, and floating as a pickup on the floor. */
function Inventory({ grid, size }: { grid: Grid; size: number }) {
  return (
    <div className="flex gap-2">
      <div className="w-[7.2rem] shrink-0 border-2 border-ink bg-[#2a1d12] p-1" aria-label="Inventory preview">
        <div className="font-pixel mb-1 text-[0.55rem] tracking-widest text-sun">INVENTORY</div>
        <div className="grid grid-cols-3 gap-0.5">
          {Array.from({ length: 6 }, (_, i) => (
            <div key={i} className={`grid aspect-square place-items-center border-2 ${i === 0 ? "border-sun bg-[#5c3a1e]" : "border-[#1a120b] bg-[#3d2817]"}`}>
              {i === 0 && <Art grid={grid} size={size} px={28} />}
            </div>
          ))}
        </div>
      </div>
      <div
        className="relative min-w-0 flex-1 overflow-hidden border-2 border-ink"
        style={{ background: "repeating-linear-gradient(90deg,#3b2a6b 0 16px,#33245e 16px 32px)" }}
        aria-label="Pickup preview"
      >
        <div className="absolute inset-x-0 bottom-0 h-6" style={{ background: "repeating-linear-gradient(90deg,#6b4a2b 0 16px,#5c3f24 16px 32px)" }} />
        <div className="absolute bottom-5 left-1/2 h-1.5 w-9 -translate-x-1/2 rounded-[50%] bg-black/40" />
        <div className="absolute bottom-7 left-1/2 -translate-x-1/2">
          <div className="anim-bob">
            <Art grid={grid} size={size} px={44} />
          </div>
        </div>
      </div>
    </div>
  );
}

/** Character: standing on a platform with an idle bob; can face both ways. */
function Platform({ grid, size }: { grid: Grid; size: number }) {
  const [flip, setFlip] = useState(false);
  return (
    <div className="relative h-28 overflow-hidden border-2 border-ink" style={{ background: "linear-gradient(#3ea6ff 0%, #8fd3ff 75%)" }} aria-label="Character in a game scene">
      <div className="absolute left-3 top-3 h-2.5 w-7 bg-white/80" />
      <div className="absolute right-12 top-6 h-2.5 w-9 bg-white/70" />
      <div className="absolute inset-x-0 bottom-0 h-6 border-t-4 border-[#2f7a3d]" style={{ background: "repeating-linear-gradient(90deg,#8a5a2b 0 14px,#7a4e24 14px 28px)" }} />
      <div className="absolute bottom-5 left-1/2 h-1.5 w-11 -translate-x-1/2 rounded-[50%] bg-black/30" />
      <div className="absolute bottom-6 left-1/2 -translate-x-1/2">
        <div className="anim-bob">
          <Art grid={grid} size={size} px={56} style={{ transform: flip ? "scaleX(-1)" : undefined }} />
        </div>
      </div>
      <button
        type="button"
        onClick={() => setFlip((f) => !f)}
        className="absolute right-1 top-1 border-2 border-ink bg-cream px-1.5 text-[0.65rem] font-bold text-ink"
        aria-label={`Make the character face ${flip ? "right" : "left"}`}
      >
        {flip ? "→ Face right" : "← Face left"}
      </button>
    </div>
  );
}

/** Moroccan: displayed in an arched niche on a zellige wall. */
function Riad({ grid, size }: { grid: Grid; size: number }) {
  return (
    <div
      className="grid h-28 place-items-center overflow-hidden border-2 border-ink"
      style={{
        backgroundColor: "#f6ead2",
        backgroundImage:
          "linear-gradient(45deg,#1f5fa8 25%,transparent 25%,transparent 75%,#1f5fa8 75%),linear-gradient(45deg,#1f5fa8 25%,transparent 25%,transparent 75%,#1f5fa8 75%),linear-gradient(135deg,#2fa37a 12%,transparent 12%,transparent 88%,#2fa37a 88%)",
        backgroundSize: "16px 16px, 16px 16px, 16px 16px",
        backgroundPosition: "0 0, 8px 8px, 0 0",
      }}
      aria-label="Artwork in a riad niche"
    >
      <div className="grid place-items-center border-4 border-[#b5432a] bg-[#f6ead2] px-2 pb-1 pt-3" style={{ borderRadius: "999px 999px 4px 4px" }}>
        <Art grid={grid} size={size} px={64} />
      </div>
    </div>
  );
}

export function ScenePreview({ kind, grid, size }: { kind: SceneKind; grid: Grid; size: number }) {
  if (kind === "inventory") return <Inventory grid={grid} size={size} />;
  if (kind === "platform") return <Platform grid={grid} size={size} />;
  return <Riad grid={grid} size={size} />;
}
