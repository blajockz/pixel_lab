"use client";

import { useState } from "react";
import type { CanvasSize } from "@/lib/types";
import { PixelIcon } from "../pixel-icon";
import { Modal } from "../ui";

const INFO: Record<CanvasSize, string> = {
  32: "Recommended: bold, readable shapes, quicker to finish in 40 minutes.",
  64: "More room for detail (faces, patterns), but about 4× more pixels to draw.",
};

/**
 * Switch between 32×32 and 64×64 during the session. The main action starts
 * a fresh canvas at the new size; resizing the current drawing is offered too.
 */
export function CanvasSizeDialog({
  open,
  onClose,
  size,
  hasWork,
  onStartFresh,
  onResize,
}: {
  open: boolean;
  onClose: () => void;
  size: CanvasSize;
  hasWork: boolean;
  onStartFresh: (to: CanvasSize) => void;
  onResize: (to: CanvasSize) => void;
}) {
  const other: CanvasSize = size === 32 ? 64 : 32;
  const [target, setTarget] = useState<CanvasSize>(other);
  const to = target === size ? other : target;

  return (
    <Modal open={open} onClose={onClose} title="Canvas size" icon="grid">
      <div className="space-y-4">
        <p>
          You are drawing on a{" "}
          <strong className="font-pixel text-lg">
            {size}×{size}
          </strong>{" "}
          canvas.
        </p>

        <fieldset>
          <legend className="label">Switch to</legend>
          <div className="grid grid-cols-2 gap-3">
            {([32, 64] as const).map((s) => (
              <label key={s} className={`choice !flex-col !items-start !gap-1 !p-3 text-left ${s === size ? "!cursor-not-allowed opacity-50" : ""}`}>
                <input
                  type="radio"
                  name="canvas-size"
                  className="sr-only"
                  checked={to === s}
                  disabled={s === size}
                  onChange={() => setTarget(s)}
                />
                <span className="text-lg">
                  {s}×{s} {s === size && <span className="font-sans text-xs font-normal">(current)</span>}
                </span>
                <span className="font-sans text-xs font-normal leading-snug">{INFO[s]}</span>
              </label>
            ))}
          </div>
        </fieldset>

        {hasWork ? (
          <p className="border-2 border-ink bg-sun px-3 py-2 text-sm">
            <strong>Starting fresh erases your current drawing and its layers.</strong> If you change your mind right
            after, press Undo (Ctrl+Z).
          </p>
        ) : (
          <p className="text-sm text-muted">Your canvas is empty, so nothing will be lost.</p>
        )}

        <div className="flex flex-col gap-2">
          <button type="button" className="btn btn-primary w-full" onClick={() => onStartFresh(to)} autoFocus>
            <PixelIcon name="trash" size={14} /> Start fresh at {to}×{to}
          </button>
          {hasWork && (
            <button type="button" className="btn w-full" onClick={() => onResize(to)}>
              Keep my drawing, resized to {to}×{to}
              <span className="font-sans text-xs font-normal">{to > size ? "(no loss)" : "(loses detail)"}</span>
            </button>
          )}
          <button type="button" className="btn btn-ghost w-full" onClick={onClose}>
            Cancel
          </button>
        </div>
      </div>
    </Modal>
  );
}
