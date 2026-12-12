"use client";

import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { PixelIcon, type IconName } from "../pixel-icon";

/** Collapsible side panel with the retro dark surface. */
export function Panel({
  title,
  icon,
  badge,
  defaultOpen = true,
  openWhen,
  accent,
  grow,
  children,
}: {
  title: string;
  icon: IconName;
  badge?: React.ReactNode;
  defaultOpen?: boolean;
  /** Media query: the panel opens when it matches and closes when it stops matching. */
  openWhen?: string;
  /** Colours the header (e.g. the category kit colour). */
  accent?: string;
  /** On desktop, take the remaining height of the column (content scrolls inside). */
  grow?: boolean;
  children: React.ReactNode;
}) {
  const [open, setOpen] = useState(() =>
    openWhen && typeof window !== "undefined" ? window.matchMedia(openWhen).matches : defaultOpen,
  );
  const id = useId();

  // Follow the screen (e.g. collapse on short screens) while still letting people toggle.
  useEffect(() => {
    if (!openWhen) return;
    const mq = window.matchMedia(openWhen);
    const onChange = () => setOpen(mq.matches);
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, [openWhen]);
  return (
    <section
      className={`panel-dark ${grow && open ? "lg:flex lg:min-h-[9.75rem] lg:flex-1 lg:flex-col" : "shrink-0"}`}
      style={accent ? { borderColor: accent } : undefined}
    >
      <div
        className={`flex items-center gap-2 border-b-[3px] border-ink pr-2 ${accent ? "text-ink" : "bg-night-3"}`}
        style={accent ? { background: accent } : undefined}
      >
        <button
          type="button"
          aria-expanded={open}
          aria-controls={id}
          onClick={() => setOpen((o) => !o)}
          className="font-pixel flex min-h-9 flex-1 items-center gap-2 px-3 text-left text-base font-semibold focus-visible:outline-3 focus-visible:outline-cyan"
        >
          <PixelIcon name={icon} size={14} />
          <span className="flex-1">{title}</span>
          <span aria-hidden className={`text-xs transition-transform ${open ? "rotate-90" : ""}`}>
            ▶
          </span>
        </button>
        {badge}
      </div>
      {open && (
        <div id={id} className={`p-2.5 ${grow ? "lg:flex lg:min-h-0 lg:flex-1 lg:flex-col" : ""}`}>
          {children}
        </div>
      )}
    </section>
  );
}

/** Small labelled square button used in the action bar and panels. */
export function ActionButton({
  icon,
  label,
  onClick,
  disabled,
  active,
  title,
  tone,
}: {
  icon: IconName;
  label: string;
  onClick: () => void;
  disabled?: boolean;
  active?: boolean;
  title?: string;
  tone?: "danger";
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-pressed={active}
      title={title ?? label}
      className={`flex min-h-[2.9rem] min-w-[3.1rem] shrink-0 flex-col items-center justify-center gap-0.5 border-2 border-ink px-1.5 py-1 text-[0.66rem] font-semibold leading-none transition-transform duration-75 disabled:cursor-not-allowed disabled:opacity-35 ${
        active
          ? "translate-x-px translate-y-px bg-cyan text-ink shadow-[1px_1px_0_#0b0820]"
          : tone === "danger"
            ? "bg-[#ffd6dc] text-ink shadow-[2px_2px_0_#0b0820] hover:enabled:-translate-y-px"
            : "bg-cream text-ink shadow-[2px_2px_0_#0b0820] hover:enabled:-translate-y-px"
      }`}
    >
      <PixelIcon name={icon} size={16} />
      <span className="whitespace-nowrap">{label}</span>
    </button>
  );
}

export function Toggle({
  label,
  icon,
  checked,
  onChange,
  title,
}: {
  label: string;
  icon?: IconName;
  checked: boolean;
  onChange: (v: boolean) => void;
  title?: string;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      title={title}
      onClick={() => onChange(!checked)}
      className={`flex min-h-9 shrink-0 items-center gap-1 border-2 border-ink px-1.5 text-xs font-semibold ${
        checked ? "bg-cyan text-ink" : "bg-night-3 text-cream"
      }`}
    >
      {icon && <PixelIcon name={icon} size={14} />}
      {label}
    </button>
  );
}

export function Stepper({
  label,
  value,
  min,
  max,
  onChange,
  suffix = "px",
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  onChange: (v: number) => void;
  suffix?: string;
}) {
  return (
    <div className="flex shrink-0 items-center gap-1" role="group" aria-label={label}>
      <span className="text-xs font-semibold text-lilac">{label}</span>
      <button
        type="button"
        className="grid h-9 w-8 place-items-center border-2 border-ink bg-cream text-ink disabled:opacity-35"
        onClick={() => onChange(Math.max(min, value - 1))}
        disabled={value <= min}
        aria-label={`Decrease ${label.toLowerCase()}`}
      >
        <PixelIcon name="minus" size={12} />
      </button>
      <output className="font-pixel min-w-[3.2ch] text-center text-sm" aria-live="polite">
        {value}
        <span className="font-sans text-[0.65rem] text-lilac">{suffix}</span>
      </output>
      <button
        type="button"
        className="grid h-9 w-8 place-items-center border-2 border-ink bg-cream text-ink disabled:opacity-35"
        onClick={() => onChange(Math.min(max, value + 1))}
        disabled={value >= max}
        aria-label={`Increase ${label.toLowerCase()}`}
      >
        <PixelIcon name="plus" size={12} />
      </button>
    </div>
  );
}

export function Segmented<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T;
  options: { value: T; label: string; icon?: IconName; title?: string }[];
  onChange: (v: T) => void;
}) {
  return (
    <div className="flex shrink-0 items-center gap-1" role="radiogroup" aria-label={label}>
      {/* The choices explain themselves on smaller screens; the group keeps its accessible name. */}
      <span className="hidden text-xs font-semibold text-lilac 2xl:inline">{label}</span>
      <div className="flex">
        {options.map((o) => (
          <button
            key={o.value}
            type="button"
            role="radio"
            aria-checked={value === o.value}
            title={o.title ?? o.label}
            onClick={() => onChange(o.value)}
            className={`-ml-0.5 flex min-h-9 items-center gap-1 border-2 border-ink px-1.5 text-xs font-semibold first:ml-0 ${
              value === o.value ? "relative z-10 bg-cyan text-ink" : "bg-night-3 text-cream"
            }`}
          >
            {o.icon && <PixelIcon name={o.icon} size={14} />}
            {o.label}
          </button>
        ))}
      </div>
    </div>
  );
}

export function Slider({
  label,
  value,
  min,
  max,
  onChange,
  format,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  onChange: (v: number) => void;
  format?: (v: number) => string;
}) {
  const id = useId();
  return (
    <div className="flex shrink-0 items-center gap-1.5">
      <label htmlFor={id} className="text-xs font-semibold text-lilac">
        {label}
      </label>
      <input
        id={id}
        type="range"
        min={min}
        max={max}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        className="w-16 accent-cyan"
      />
      <output htmlFor={id} className="font-pixel min-w-[3ch] text-sm">
        {format ? format(value) : value}
      </output>
    </div>
  );
}

export type MenuItem =
  | { label: string; icon?: IconName; shortcut?: string; disabled?: boolean; danger?: boolean; onSelect: () => void }
  | "separator";

/** Compact drop-down menu (Edit, Select, Image…) for the editor's top bar. */
export function MenuButton({
  label,
  items,
  icon,
  compact,
  title,
}: {
  label: string;
  items: MenuItem[];
  icon?: IconName;
  /** Show only the icon below 2xl screens (the label stays as accessible name). */
  compact?: boolean;
  title?: string;
}) {
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null);
  const button = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    if (!open || !button.current || !menu.current) return;
    const r = button.current.getBoundingClientRect();
    const w = menu.current.offsetWidth;
    const h = menu.current.offsetHeight;
    const vw = window.visualViewport?.width ?? window.innerWidth;
    const vh = window.visualViewport?.height ?? window.innerHeight;
    setPos({
      left: Math.max(8, Math.min(r.left, vw - w - 8)),
      top: r.bottom + 6 + h > vh ? Math.max(8, r.top - h - 6) : r.bottom + 6,
    });
  }, [open]);

  useEffect(() => {
    if (pos) (menu.current?.querySelector('[role="menuitem"]:not(:disabled)') as HTMLElement | null)?.focus();
  }, [pos]);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      if (menu.current?.contains(e.target as Node) || button.current?.contains(e.target as Node)) return;
      setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.stopPropagation();
      setOpen(false);
      button.current?.focus();
    };
    const onDismiss = () => setOpen(false);
    document.addEventListener("pointerdown", onDown, true);
    window.addEventListener("keydown", onKey, true);
    window.addEventListener("resize", onDismiss);
    window.addEventListener("scroll", onDismiss, true);
    window.visualViewport?.addEventListener("resize", onDismiss);
    return () => {
      document.removeEventListener("pointerdown", onDown, true);
      window.removeEventListener("keydown", onKey, true);
      window.removeEventListener("resize", onDismiss);
      window.removeEventListener("scroll", onDismiss, true);
      window.visualViewport?.removeEventListener("resize", onDismiss);
    };
  }, [open]);

  const onMenuKey = (e: React.KeyboardEvent) => {
    const list = [...(menu.current?.querySelectorAll<HTMLElement>('[role="menuitem"]:not(:disabled)') ?? [])];
    const i = list.indexOf(document.activeElement as HTMLElement);
    if (e.key === "ArrowDown") list[(i + 1) % list.length]?.focus();
    else if (e.key === "ArrowUp") list[(i - 1 + list.length) % list.length]?.focus();
    else if (e.key === "Tab") setOpen(false);
    else return;
    e.preventDefault();
    e.stopPropagation();
  };

  return (
    <>
      <button
        ref={button}
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => {
          setPos(null);
          setOpen((o) => !o);
        }}
        aria-label={compact ? label : undefined}
        title={title ?? label}
        className={`flex min-h-9 shrink-0 items-center gap-1 border-2 border-ink px-2 text-sm font-bold ${
          open ? "bg-cyan text-ink" : "bg-night-3 text-cream hover:bg-[#33246f]"
        }`}
      >
        {icon && <PixelIcon name={icon} size={14} />}
        <span className={compact ? "hidden 2xl:inline" : undefined}>{label}</span>
        <span aria-hidden className="text-[0.6rem]">
          ▼
        </span>
      </button>
      {open && (
        <div
          ref={menu}
          role="menu"
          aria-label={label}
          onKeyDown={onMenuKey}
          className="pop-in fixed z-50 min-w-56 border-[3px] border-ink bg-cream p-1 text-ink shadow-[6px_6px_0_#0b0820]"
          style={pos ?? { left: 0, top: 0, visibility: "hidden" }}
        >
          {items.map((it, i) =>
            it === "separator" ? (
              <div key={i} role="separator" className="my-1 border-t-2 border-cream-2" />
            ) : (
              <button
                key={it.label}
                type="button"
                role="menuitem"
                disabled={it.disabled}
                onClick={() => {
                  setOpen(false);
                  it.onSelect();
                }}
                className={`flex w-full items-center gap-2.5 px-2 py-1.5 text-left text-sm font-semibold hover:bg-cream-2 focus-visible:bg-cyan focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-40 ${
                  it.danger ? "text-[#b3122e]" : ""
                }`}
              >
                <span className="w-4">{it.icon && <PixelIcon name={it.icon} size={14} />}</span>
                <span className="flex-1">{it.label}</span>
                {it.shortcut && <kbd className="font-mono text-[0.68rem] text-muted">{it.shortcut}</kbd>}
              </button>
            ),
          )}
        </div>
      )}
    </>
  );
}
