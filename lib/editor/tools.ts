// Studio tool catalogue: names, icons, shortcuts and beginner-friendly hints.
import type { IconName } from "@/components/pixel-icon";
import type { BrushShape, Symmetry } from "./raster";

export type ToolId =
  | "select-rect"
  | "select-ellipse"
  | "lasso"
  | "wand"
  | "move"
  | "pencil"
  | "eraser"
  | "spray"
  | "shade"
  | "picker"
  | "fill"
  | "gradient"
  | "line"
  | "rect"
  | "square"
  | "ellipse"
  | "circle"
  | "contour"
  | "hand"
  | "zoom"
  // Category kit tools (only available in some categories):
  | "stamp"
  | "arch";

export type ToolInfo = {
  id: ToolId;
  label: string;
  icon: IconName;
  /** Keyboard shortcut shown in tooltips (single key, case-insensitive). */
  key?: string;
  hint: string;
};

/**
 * Tool groups, as in Aseprite: the toolbar shows one button per group with the
 * group's last-used tool; clicking the active group again (or right-click /
 * long-press) opens a drop-down with the other tools of the group.
 */
export type ToolGroup = { id: string; title: string; tools: ToolInfo[] };

export const TOOL_GROUPS: ToolGroup[] = [
  {
    id: "select",
    title: "Selection tools",
    tools: [
      { id: "select-rect", label: "Select", icon: "selectRect", key: "M", hint: "Drag to select a rectangle. Shift: add to the selection. Alt: remove from it. Click outside to deselect." },
      { id: "select-ellipse", label: "Oval sel.", icon: "selectEllipse", hint: "Drag to select an oval area. Shift: add. Alt: remove." },
      { id: "lasso", label: "Lasso", icon: "lasso", key: "K", hint: "Draw around the pixels you want to select. Shift: add. Alt: remove." },
      { id: "wand", label: "Wand", icon: "wand", key: "W", hint: "Click a colour to select that area. Shift: add. Alt: remove." },
    ],
  },
  {
    id: "move",
    title: "Move",
    tools: [
      { id: "move", label: "Move", icon: "move", key: "V", hint: "Drag to move the selection (or the whole layer if nothing is selected). Arrow keys nudge by 1 pixel." },
    ],
  },
  {
    id: "pencil",
    title: "Pencil tools",
    tools: [
      { id: "pencil", label: "Pencil", icon: "pencil", key: "B", hint: "Click or drag to draw. Right-click draws with the secondary colour. Shift+click draws a straight line from the last point." },
      { id: "spray", label: "Spray", icon: "spray", key: "S", hint: "Hold and move to spray scattered pixels: great for texture." },
    ],
  },
  {
    id: "eraser",
    title: "Eraser",
    tools: [
      { id: "eraser", label: "Eraser", icon: "eraser", key: "E", hint: "Drag to erase pixels back to transparent." },
    ],
  },
  {
    id: "picker",
    title: "Colour picker",
    tools: [
      { id: "picker", label: "Picker", icon: "picker", key: "I", hint: "Click a pixel to pick its colour. Right-click picks the secondary colour. Tip: hold Alt with any brush." },
    ],
  },
  {
    id: "fill",
    title: "Fill tools",
    tools: [
      { id: "fill", label: "Fill", icon: "fill", key: "G", hint: "Click an area to fill it. Adjust tolerance or switch off “Contiguous” to recolour every match." },
      { id: "gradient", label: "Gradient", icon: "gradient", key: "J", hint: "Drag across an area: it is filled with a dithered gradient from the primary to the secondary colour." },
    ],
  },
  {
    id: "line",
    title: "Line",
    tools: [
      { id: "line", label: "Line", icon: "line", key: "L", hint: "Drag to draw a straight line. Shift: snap to 45°. Ctrl: from the center." },
    ],
  },
  {
    id: "shapes",
    title: "Shape tools",
    tools: [
      { id: "rect", label: "Rectangle", icon: "rect", key: "U", hint: "Drag to draw a rectangle. Shift: square. Ctrl: from the center." },
      { id: "square", label: "Square", icon: "square", key: "Q", hint: "Drag to draw a square with equal sides. Ctrl: from the center." },
      { id: "ellipse", label: "Ellipse", icon: "ellipse", key: "O", hint: "Drag to draw an ellipse. Shift: circle. Ctrl: from the center." },
      { id: "circle", label: "Circle", icon: "circle", key: "C", hint: "Drag to draw a perfect circle. Ctrl: from the center." },
    ],
  },
  {
    id: "contour",
    title: "Contour",
    tools: [
      { id: "contour", label: "Contour", icon: "contour", key: "D", hint: "Draw a closed freehand shape: it is filled (or outlined) when you release." },
    ],
  },
  {
    id: "effects",
    title: "Effects",
    tools: [
      { id: "shade", label: "Shade", icon: "shade", key: "N", hint: "Paint over pixels to make them lighter or darker using your palette (choose in the options bar)." },
    ],
  },
  {
    id: "view",
    title: "View tools",
    tools: [
      { id: "hand", label: "Hand", icon: "hand", key: "H", hint: "Drag to move around the canvas. Tip: hold Space with any tool." },
      { id: "zoom", label: "Zoom", icon: "zoom", key: "Z", hint: "Click to zoom in, right-click or Alt+click to zoom out. Ctrl+wheel or pinch also zoom." },
    ],
  },
];

export const TOOLS: ToolInfo[] = TOOL_GROUPS.flatMap((g) => g.tools);
/** Toolbar group id of a tool ("kit" for category kit tools). */
export const groupOf = (id: ToolId): string => TOOL_GROUPS.find((g) => g.tools.some((t) => t.id === id))?.id ?? "kit";
/** Generic descriptions of the category kit tools (kits give them their own names). */
export const KIT_TOOL_FALLBACK: ToolInfo[] = [
  { id: "stamp", label: "Stamp", icon: "sparkle", key: "T", hint: "Click to stamp the chosen motif (primary and secondary colours)." },
  { id: "arch", label: "Arch", icon: "arch", key: "A", hint: "Drag to draw a horseshoe arch." },
];

export const toolInfo = (id: ToolId): ToolInfo => TOOLS.find((t) => t.id === id) ?? KIT_TOOL_FALLBACK.find((t) => t.id === id)!;

export const BRUSH_TOOLS: ToolId[] = ["pencil", "eraser", "spray", "shade"];
export const SHAPE_TOOLS: ToolId[] = ["line", "rect", "square", "ellipse", "circle", "arch"];
export const SELECT_TOOLS: ToolId[] = ["select-rect", "select-ellipse", "lasso", "wand"];
/** Tools that put the primary/secondary colour on the canvas. */
export const COLOR_TOOLS: ToolId[] = ["pencil", "spray", "fill", "gradient", "contour", "stamp", ...SHAPE_TOOLS];

export type ToolOptions = {
  brushSize: number;
  brushShape: BrushShape;
  pixelPerfect: boolean;
  dither: boolean;
  filled: boolean;
  tolerance: number;
  contiguous: boolean;
  diagonal: boolean;
  sprayRadius: number;
  sprayDensity: number;
  shadeMode: "lighten" | "darken";
  selectMode: "replace" | "add" | "subtract";
  zoomMode: "in" | "out";
  /** Current stamp of the category kit (sparkle, eyes, zellige…). */
  stamp: string;
  /** Pattern used by the Fill tool (Moroccan kit), "solid" otherwise. */
  fillPattern: string;
};

export const DEFAULT_OPTIONS: ToolOptions = {
  brushSize: 1,
  brushShape: "square",
  pixelPerfect: false,
  dither: false,
  filled: false,
  tolerance: 0,
  contiguous: true,
  diagonal: false,
  sprayRadius: 4,
  sprayDensity: 4,
  shadeMode: "darken",
  selectMode: "replace",
  zoomMode: "in",
  stamp: "",
  fillPattern: "solid",
};

export const SYMMETRY_LABEL: Record<Symmetry, string> = {
  none: "Off",
  vertical: "Left ↔ right",
  horizontal: "Top ↕ bottom",
  both: "Both",
};

/** Zoom ladder: screen pixels per art pixel. */
export const ZOOM_STEPS = [1, 2, 3, 4, 5, 6, 8, 10, 12, 14, 16, 20, 24, 28, 32, 40, 48, 64];
