"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { drawGrid } from "@/lib/pixels";
import { unpackTimelapse } from "@/lib/timelapse";
import type { PixelDoc } from "@/lib/types";
import { PixelIcon } from "./pixel-icon";

/**
 * Crisp nearest-neighbor stroke time-lapse player for any PixelDoc that
 * contains recorded keyframes (`doc.timelapse`). Falls back seamlessly to the
 * final static artwork when only 1 frame exists.
 */
export function TimelapsePlayer({
  doc,
  label,
  autoPlay = false,
  loop = true,
  compact = false,
  className = "",
}: {
  doc: PixelDoc;
  label: string;
  autoPlay?: boolean;
  loop?: boolean;
  compact?: boolean;
  className?: string;
}) {
  const frames = useMemo(() => unpackTimelapse(doc), [doc]);
  const hasReplay = frames.length > 1;
  const [index, setIndex] = useState(() => (autoPlay && hasReplay ? 0 : frames.length - 1));
  const [playing, setPlaying] = useState(autoPlay && hasReplay);
  const [speed, setSpeed] = useState<1 | 2>(1);
  const canvasRef = useRef<HTMLCanvasElement>(null);

  // Reset when a different artwork is loaded
  const [prevDoc, setPrevDoc] = useState(doc);
  if (doc !== prevDoc) {
    setPrevDoc(doc);
    setIndex(autoPlay && frames.length > 1 ? 0 : frames.length - 1);
    setPlaying(autoPlay && frames.length > 1);
  }

  const safeIndex = Math.min(index, frames.length - 1);

  useEffect(() => {
    const c = canvasRef.current;
    const ctx = c?.getContext("2d");
    const frame = frames[safeIndex];
    if (!c || !ctx || !frame) return;
    drawGrid(ctx, frame, doc.size);
  }, [frames, safeIndex, doc.size]);

  useEffect(() => {
    if (!playing || frames.length <= 1) return;
    const isFinal = safeIndex === frames.length - 1;
    // Pause slightly longer on the finished artwork before looping back to frame 0.
    const delay = isFinal ? 1400 : Math.round(240 / speed);
    const id = setTimeout(() => {
      if (isFinal) {
        if (loop) setIndex(0);
        else setPlaying(false);
      } else {
        setIndex((n) => Math.min(frames.length - 1, n + 1));
      }
    }, delay);
    return () => clearTimeout(id);
  }, [playing, safeIndex, frames.length, speed, loop]);

  return (
    <div className={`space-y-2 ${className}`}>
      <div className="checker relative aspect-square w-full overflow-hidden border-[3px] border-ink bg-white shadow-[4px_4px_0_#0b0820]">
        <canvas ref={canvasRef} width={doc.size} height={doc.size} role="img" aria-label={label} className="pixelated h-full w-full" />
        {hasReplay && (
          <span className="font-pixel absolute bottom-1.5 right-1.5 border-2 border-ink bg-night/85 px-1.5 py-0.5 text-[0.65rem] text-cyan">
            {safeIndex + 1} / {frames.length}
          </span>
        )}
      </div>

      {hasReplay && (
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            className="btn btn-sm btn-cyan !min-h-9 !px-2.5 text-xs"
            onClick={() => {
              if (!playing && safeIndex >= frames.length - 1) setIndex(0);
              setPlaying((p) => !p);
            }}
          >
            <PixelIcon name={playing ? "pause" : "play"} size={12} />
            {playing ? "Pause" : safeIndex >= frames.length - 1 ? "Replay" : "Play"}
          </button>
          {!compact && (
            <button
              type="button"
              className="btn btn-sm btn-ghost !min-h-9 !px-2 text-xs"
              onClick={() => setSpeed((s) => (s === 1 ? 2 : 1))}
              title="Toggle replay speed"
            >
              {speed}×
            </button>
          )}
          <input
            type="range"
            min={0}
            max={frames.length - 1}
            value={safeIndex}
            aria-label="Time-lapse step"
            className="min-w-0 flex-1 accent-cyan"
            onChange={(e) => {
              setPlaying(false);
              setIndex(Number(e.target.value));
            }}
          />
        </div>
      )}
    </div>
  );
}
