"use client";

import { useEffect, useRef } from "react";
import { docToGrid, drawGrid } from "@/lib/pixels";
import type { PixelDoc } from "@/lib/types";

/** Read-only, crisp rendering of a saved artwork at any size. */
export function Artwork({ doc, label, className }: { doc: PixelDoc; label: string; className?: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const ctx = ref.current?.getContext("2d");
    if (!ctx) return;
    ctx.clearRect(0, 0, doc.size, doc.size);
    drawGrid(ctx, docToGrid(doc), doc.size);
  }, [doc]);
  return (
    <div className={`checker aspect-square border-[3px] border-ink ${className ?? ""}`}>
      <canvas
        ref={ref}
        width={doc.size}
        height={doc.size}
        role="img"
        aria-label={label}
        className="pixelated block h-full w-full"
      />
    </div>
  );
}
