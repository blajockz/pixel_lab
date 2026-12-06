"use client";

import { useEffect, useRef } from "react";
import { formatClock, remainingMs, useNow } from "@/lib/use-live";
import type { ChallengeState } from "@/lib/types";
import { PixelIcon, type IconName } from "./pixel-icon";

/** Retro modal built on <dialog> (focus trap, Esc to close). */
export function Modal({
  open,
  onClose,
  title,
  icon,
  tone = "violet",
  children,
  wide,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  icon?: IconName;
  tone?: "violet" | "magenta" | "cyan";
  children: React.ReactNode;
  wide?: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);

  const header = { violet: "bg-violet-deep text-white", magenta: "bg-magenta text-ink", cyan: "bg-cyan text-ink" }[tone];

  return (
    <dialog
      ref={ref}
      onClose={onClose}
      onClick={(e) => e.target === ref.current && onClose()}
      className={`panel m-auto max-h-[92dvh] w-[calc(100vw-1.5rem)] overflow-hidden p-0 backdrop:bg-[#0b0820]/75 ${
        wide ? "max-w-3xl" : "max-w-lg"
      }`}
    >
      {open && (
        <div className="pop-in flex max-h-[92dvh] flex-col">
          <div className={`panel-header ${header}`}>
            {icon && <PixelIcon name={icon} size={18} />}
            <h2 className="flex-1 text-lg">{title}</h2>
            <button type="button" onClick={onClose} className="p-1" aria-label="Close">
              <PixelIcon name="close" size={18} />
            </button>
          </div>
          <div className="overflow-y-auto p-5">{children}</div>
        </div>
      )}
    </dialog>
  );
}

/** Short status message at the bottom of the screen. */
export function Toast({ message, onDone }: { message: string | null; onDone: () => void }) {
  const done = useRef(onDone);
  useEffect(() => {
    done.current = onDone;
  });
  useEffect(() => {
    if (!message) return;
    const t = setTimeout(() => done.current(), 3500);
    return () => clearTimeout(t);
  }, [message]);
  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-4 z-50 flex justify-center px-4" role="status" aria-live="polite">
      {message && (
        <div className="pop-in max-w-md border-[3px] border-ink bg-sun px-4 py-2.5 text-center text-sm font-semibold text-ink shadow-[4px_4px_0_#0b0820]">
          {message}
        </div>
      )}
    </div>
  );
}

/** Countdown of the 40-minute challenge. */
export function ChallengeTimer({ challenge }: { challenge: ChallengeState }) {
  const now = useNow(500);
  if (challenge.status === "not-started") {
    return (
      <span className="badge !bg-night-3 !text-cream" title="The challenge has not started yet">
        <PixelIcon name="clock" size={14} /> Warm-up
      </span>
    );
  }
  const left = remainingMs(challenge, now);
  if (challenge.status === "ended" || left === 0) {
    return (
      <span className="badge !bg-magenta">
        <PixelIcon name="clock" size={14} /> Time&apos;s up
      </span>
    );
  }
  const urgent = left !== null && left < 5 * 60_000;
  return (
    <span className={`badge font-mono text-sm ${urgent ? "!bg-sun" : "!bg-cyan"}`} aria-label="Time left">
      <PixelIcon name="clock" size={14} /> {formatClock(left ?? 0)}
    </span>
  );
}

export function Switch({
  checked,
  onChange,
  label,
  description,
}: {
  checked: boolean;
  onChange: (v: boolean) => void;
  label: string;
  description?: string;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      onClick={() => onChange(!checked)}
      className="flex w-full items-center gap-3 border-[3px] border-ink bg-night-3 px-3 py-2.5 text-left shadow-[3px_3px_0_#0b0820] focus-visible:outline-3 focus-visible:outline-cyan"
    >
      <span
        className={`relative h-6 w-11 shrink-0 border-[3px] border-ink ${checked ? "bg-success" : "bg-[#4a4560]"}`}
        aria-hidden
      >
        <span
          className={`absolute top-0 h-[18px] w-[18px] bg-cream transition-[left] duration-100 ${checked ? "left-[20px]" : "left-0"}`}
        />
      </span>
      <span className="min-w-0 flex-1">
        <span className="font-pixel block font-semibold">{label}</span>
        {description && <span className="block text-xs text-lilac">{description}</span>}
      </span>
      <span className={`font-pixel text-sm ${checked ? "text-success" : "text-lilac"}`}>{checked ? "ON" : "OFF"}</span>
    </button>
  );
}
