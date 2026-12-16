"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { TOOL_GROUPS, type ToolGroup, type ToolId } from "@/lib/editor/tools";
import { PixelIcon } from "../pixel-icon";

const LONG_PRESS = 450;

type Open = { group: ToolGroup; vertical: boolean };

/**
 * Aseprite / Photoshop-style toolbar (on the right of the canvas on desktop).
 * One button per tool group shows the group's current tool.
 *
 * - Left-click an inactive group: use its tool. Left-click the active group
 *   again: open its sub-tools.
 * - Right-click a group: open its sub-tools. Keep the right button pressed
 *   and move over the sub-tools: the last one hovered is chosen on release.
 *   After a quick right-click, choose a sub-tool with a right (or left) click.
 * - Touch: long-press a group to open its sub-tools.
 * Groups with a single tool have no sub-tools.
 */
export function Toolbar({
  tool,
  groupTool,
  onSelect,
  kit,
  hostTool,
}: {
  tool: ToolId;
  /** Last tool used in each group. */
  groupTool: Record<string, ToolId>;
  onSelect: (id: ToolId) => void;
  /** Category kit: its tools are added as an extra, colour-marked group. */
  kit?: { title: string; accent: string; tools: ToolGroup["tools"] } | null;
  /** Tool currently active on the host's live demo canvas (highlighted for learners). */
  hostTool?: ToolId | null;
}) {
  const groups: ToolGroup[] = kit ? [...TOOL_GROUPS, { id: "kit", title: kit.title, tools: kit.tools }] : TOOL_GROUPS;
  const [open, setOpen] = useState<Open | null>(null);
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null);
  const [hovered, setHovered] = useState<ToolId | null>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const opener = useRef<HTMLButtonElement | null>(null);
  const hostBtnRef = useRef<HTMLButtonElement | null>(null);
  const press = useRef<{ timer: ReturnType<typeof setTimeout>; fired: boolean; x: number; y: number } | null>(null);
  /** Right button held since it opened the menu: tracks the last hovered sub-tool. */
  const rightDrag = useRef<{ last: ToolId | null } | null>(null);

  // When the host switches tools, gently scroll their highlighted tool into view on the toolbar.
  useEffect(() => {
    if (!hostTool) return;
    hostBtnRef.current?.scrollIntoView({ block: "nearest", inline: "nearest", behavior: "smooth" });
  }, [hostTool]);

  const current = (g: ToolGroup) =>
    g.tools.find((t) => t.id === (g.tools.some((x) => x.id === tool) ? tool : groupTool[g.id])) ?? g.tools[0];

  function openMenu(g: ToolGroup, button: HTMLButtonElement) {
    opener.current = button;
    setPos(null);
    setHovered(null);
    setOpen({ group: g, vertical: window.matchMedia("(min-width: 1024px)").matches });
  }

  function close(focusBack = true) {
    setOpen(null);
    setHovered(null);
    rightDrag.current = null;
    if (focusBack) opener.current?.focus();
  }

  function choose(id: ToolId) {
    onSelect(id);
    close();
  }

  // Place the drop-down beside its button (left of the toolbar on desktop).
  useLayoutEffect(() => {
    const menu = menuRef.current;
    if (!open || !menu || !opener.current) return;
    const r = opener.current.getBoundingClientRect();
    // Layout size (not getBoundingClientRect): the pop-in animation scales the menu.
    const m = { width: menu.offsetWidth, height: menu.offsetHeight };
    const vw = window.visualViewport?.width ?? window.innerWidth;
    const vh = window.visualViewport?.height ?? window.innerHeight;
    let left: number;
    let top: number;
    if (open.vertical) {
      left = r.left - m.width - 8;
      if (left < 8) left = r.right + 8;
      top = Math.min(r.top, vh - m.height - 8);
    } else {
      left = Math.min(Math.max(8, r.left), vw - m.width - 8);
      top = r.top - m.height - 8 >= 8 ? r.top - m.height - 8 : Math.min(r.bottom + 8, vh - m.height - 8);
    }
    setPos({ left: Math.max(8, left), top: Math.max(8, top) });
  }, [open]);

  // Once visible, focus the selected item (keyboard users) unless dragging.
  useEffect(() => {
    if (pos && !rightDrag.current) (menuRef.current?.querySelector('[aria-checked="true"]') as HTMLElement | null)?.focus();
  }, [pos]);

  // Close on outside press / resize / scroll; Escape closes from anywhere.
  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      if (menuRef.current?.contains(e.target as Node) || opener.current?.contains(e.target as Node)) return;
      close(false);
    };
    const onDismiss = () => close(false);
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.stopPropagation();
      close();
    };
    document.addEventListener("pointerdown", onDown, true);
    window.addEventListener("resize", onDismiss);
    window.addEventListener("scroll", onDismiss, true);
    window.visualViewport?.addEventListener("resize", onDismiss);
    window.addEventListener("keydown", onKey, true);
    return () => {
      document.removeEventListener("pointerdown", onDown, true);
      window.removeEventListener("resize", onDismiss);
      window.removeEventListener("scroll", onDismiss, true);
      window.visualViewport?.removeEventListener("resize", onDismiss);
      window.removeEventListener("keydown", onKey, true);
    };
  }, [open]);

  // Right button held after opening: follow the pointer over the sub-tools,
  // pick the last hovered one on release.
  useEffect(() => {
    if (!open) return;
    const toolUnder = (x: number, y: number) => {
      const el = document.elementFromPoint(x, y)?.closest<HTMLElement>("[data-tool]");
      return el && menuRef.current?.contains(el) ? (el.dataset.tool as ToolId) : null;
    };
    const onMove = (e: PointerEvent) => {
      if (!rightDrag.current || !(e.buttons & 2)) return;
      const id = toolUnder(e.clientX, e.clientY);
      if (id && id !== rightDrag.current.last) {
        rightDrag.current.last = id;
        setHovered(id);
      }
    };
    const onUp = (e: PointerEvent) => {
      if (e.button !== 2 || !rightDrag.current) return;
      const last = rightDrag.current.last ?? toolUnder(e.clientX, e.clientY);
      rightDrag.current = null;
      if (last) {
        onSelect(last);
        close();
        return;
      }
      // Quick right-click (nothing hovered): the menu stays open, ready for
      // a click or the keyboard.
      (menuRef.current?.querySelector('[aria-checked="true"]') as HTMLElement | null)?.focus();
    };
    // The browser's own context menu must not appear on release.
    const noMenu = (e: MouseEvent) => {
      if (menuRef.current || rightDrag.current) e.preventDefault();
    };
    window.addEventListener("pointermove", onMove, true);
    window.addEventListener("pointerup", onUp, true);
    window.addEventListener("contextmenu", noMenu, true);
    return () => {
      window.removeEventListener("pointermove", onMove, true);
      window.removeEventListener("pointerup", onUp, true);
      window.removeEventListener("contextmenu", noMenu, true);
    };
  }, [open, onSelect]);

  function onMenuKey(e: React.KeyboardEvent) {
    const items = [...(menuRef.current?.querySelectorAll<HTMLElement>('[role="menuitemradio"]') ?? [])];
    const i = items.indexOf(document.activeElement as HTMLElement);
    if (e.key === "ArrowDown" || e.key === "ArrowRight") items[(i + 1) % items.length]?.focus();
    else if (e.key === "ArrowUp" || e.key === "ArrowLeft") items[(i - 1 + items.length) % items.length]?.focus();
    else if (e.key === "Home") items[0]?.focus();
    else if (e.key === "End") items[items.length - 1]?.focus();
    else if (e.key === "Tab") close(false);
    else return;
    e.preventDefault();
    e.stopPropagation();
  }

  return (
    <nav
      aria-label="Drawing tools"
      className="panel-dark order-2 flex shrink-0 gap-1.5 overflow-x-auto p-1.5 lg:order-3 lg:w-[5rem] lg:flex-col lg:overflow-y-auto lg:overflow-x-hidden"
    >
      {groups.map((g) => {
        const t = current(g);
        const active = g.tools.some((x) => x.id === tool);
        const multi = g.tools.length > 1;
        const expanded = open?.group.id === g.id;
        const isKit = g.id === "kit" && kit;
        const hostSubTool = hostTool ? (g.tools.find((x) => x.id === hostTool) ?? null) : null;
        const isHostGroup = !!hostSubTool;
        const displayTool = isHostGroup && !active && hostSubTool ? hostSubTool : t;
        return (
          <button
            key={g.id}
            ref={isHostGroup ? hostBtnRef : undefined}
            type="button"
            aria-pressed={active}
            aria-haspopup={multi ? "menu" : undefined}
            aria-expanded={multi ? expanded : undefined}
            title={`${isHostGroup && hostSubTool ? `HOST IS USING: ${hostSubTool.label}${hostSubTool.key ? ` (${hostSubTool.key})` : ""} — ` : ""}${displayTool.label}${displayTool.key ? ` (${displayTool.key})` : ""}${multi ? ` — right-click (or click again) for more ${g.title.toLowerCase()}` : ""}`}
            onClick={(e) => {
              if (press.current?.fired) {
                press.current = null;
                return;
              }
              if (active && multi) {
                if (expanded) close(false);
                else openMenu(g, e.currentTarget);
              } else onSelect(displayTool.id);
            }}
            onContextMenu={(e) => {
              e.preventDefault();
              // Keyboard context-menu key (no pointer press): open the list.
              if (multi && !open && !rightDrag.current) openMenu(g, e.currentTarget);
            }}
            onPointerDown={(e) => {
              if (e.pointerType === "mouse") {
                if (e.button !== 2 || !multi) return;
                e.preventDefault();
                rightDrag.current = { last: null };
                openMenu(g, e.currentTarget);
                return;
              }
              if (!multi) return;
              const button = e.currentTarget;
              press.current = {
                fired: false,
                x: e.clientX,
                y: e.clientY,
                timer: setTimeout(() => {
                  if (press.current) press.current.fired = true;
                  openMenu(g, button);
                }, LONG_PRESS),
              };
            }}
            onPointerMove={(e) => {
              if (!press.current || press.current.fired) return;
              if (Math.hypot(e.clientX - press.current.x, e.clientY - press.current.y) > 8) {
                clearTimeout(press.current.timer);
                press.current = null;
              }
            }}
            onPointerUp={() => press.current && !press.current.fired && (clearTimeout(press.current.timer), (press.current = null))}
            onPointerCancel={() => press.current && (clearTimeout(press.current.timer), (press.current = null))}
            onPointerLeave={() => press.current && !press.current.fired && (clearTimeout(press.current.timer), (press.current = null))}
            className={`relative flex min-h-[3.1rem] w-[4rem] shrink-0 select-none flex-col items-center justify-center gap-0.5 border-[3px] border-ink px-0.5 py-1 text-[0.6rem] font-semibold leading-none transition-transform duration-75 [-webkit-touch-callout:none] ${
              active
                ? "translate-x-[2px] translate-y-[2px] bg-cyan text-ink shadow-[1px_1px_0_#0b0820]"
                : isHostGroup
                  ? "bg-sun text-ink hover:-translate-x-px hover:-translate-y-px"
                  : "bg-cream text-ink shadow-[3px_3px_0_#0b0820] hover:-translate-x-px hover:-translate-y-px"
            } ${isHostGroup ? "host-tool-spotlight" : ""} ${isKit ? "lg:mt-1.5" : ""} ${isKit && !active ? "kit-tint-35" : ""}`}
            // Kit tools wear the category colour (with solid fallback for iOS < 16.2).
            style={isKit ? ({ background: active ? kit.accent : undefined, "--kit-accent": kit.accent } as React.CSSProperties) : undefined}
          >
            {isHostGroup && (
              <span
                className="font-pixel w-full border-b border-ink bg-magenta px-0.5 py-px text-center text-[0.52rem] font-bold leading-none text-ink"
                aria-hidden
              >
                ★ HOST
              </span>
            )}
            {isKit && !isHostGroup && (
              <span className="font-pixel absolute top-0 left-0 border-b border-r border-ink bg-ink px-0.5 text-[0.5rem] leading-none text-cream" aria-hidden>
                KIT
              </span>
            )}
            <PixelIcon name={displayTool.icon} size={isHostGroup ? 17 : 20} />
            <span className="max-w-full truncate">{displayTool.label}</span>
            {displayTool.key && (
              <span
                className={`absolute right-0.5 font-mono text-[0.55rem] text-muted ${isHostGroup ? "top-3.5" : "top-0"}`}
                aria-hidden
              >
                {displayTool.key}
              </span>
            )}
            {multi && (
              // Corner triangle: this group holds more tools.
              <span aria-hidden className="absolute bottom-0.5 right-0.5 h-0 w-0 border-b-[7px] border-l-[7px] border-b-ink border-l-transparent" />
            )}
          </button>
        );
      })}

      {open && (
        <div
          ref={menuRef}
          role="menu"
          aria-label={open.group.title}
          onKeyDown={onMenuKey}
          className="pop-in fixed z-50 w-60 border-[3px] border-ink bg-cream text-ink shadow-[6px_6px_0_#0b0820]"
          style={pos ?? { left: 0, top: 0, visibility: "hidden" }}
        >
          <div className="font-pixel border-b-[3px] border-ink bg-violet-deep px-3 py-1.5 text-sm font-bold text-white">{open.group.title}</div>
          <ul className="p-1">
            {open.group.tools.map((t) => {
              const checked = t.id === current(open.group).id;
              const hot = hovered === t.id;
              const isHostItem = hostTool === t.id;
              return (
                <li key={t.id}>
                  <button
                    type="button"
                    role="menuitemradio"
                    aria-checked={checked}
                    data-tool={t.id}
                    onClick={() => choose(t.id)}
                    onContextMenu={(e) => {
                      e.preventDefault();
                      choose(t.id);
                    }}
                    className={`flex w-full items-start gap-2.5 px-2 py-2 text-left focus-visible:outline-3 focus-visible:outline-cyan ${
                      hot ? "bg-magenta" : checked ? "bg-cyan" : isHostItem ? "bg-sun/55 hover:bg-sun/80" : "hover:bg-cream-2"
                    }`}
                  >
                    <PixelIcon name={t.icon} size={20} className="mt-0.5" />
                    <span className="min-w-0 flex-1">
                      <span className="font-pixel flex items-center justify-between gap-1 text-sm font-semibold">
                        <span className="flex items-center gap-1.5">
                          {t.label}
                          {isHostItem && (
                            <span className="border border-ink bg-magenta px-1 text-[0.55rem] font-bold text-ink">
                              HOST
                            </span>
                          )}
                        </span>
                        {t.key && <kbd className="border border-ink bg-white px-1 font-mono text-[0.65rem]">{t.key}</kbd>}
                      </span>
                      <span className="mt-0.5 line-clamp-2 block text-[0.7rem] leading-snug text-muted">{t.hint}</span>
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </nav>
  );
}
