// Categories and surprise constraints, as defined in the PIXEL LAB brief.
import type { CategoryId, ConstraintId } from "./types";

export const CATEGORIES: {
  id: CategoryId;
  name: string;
  examples: string;
  icon: string;
}[] = [
  {
    id: "objects",
    name: "Game items",
    examples: "Potion, sword, key, treasure chest, coin or magic item.",
    icon: "potion",
  },
  {
    id: "characters",
    name: "Characters",
    examples: "Hero, monster, animal or side character (NPC).",
    icon: "hero",
  },
  {
    id: "moroccan",
    name: "Moroccan touch",
    examples: "Teapot, tajine, lantern, traditional door or an everyday object revisited.",
    icon: "lantern",
  },
];

export function categoryName(id: CategoryId | null | undefined): string {
  return CATEGORIES.find((c) => c.id === id)?.name ?? "—";
}

export type ConstraintKind = "technical" | "creative";

export const CONSTRAINTS: {
  id: ConstraintId;
  name: string;
  kind: ConstraintKind;
  instruction: string;
}[] = [
  {
    id: "one-hue",
    name: "One colour only",
    kind: "technical",
    instruction: "Your palette is limited to a single hue and its shades.",
  },
  {
    id: "max-3",
    name: "3 colours max",
    kind: "technical",
    instruction: "Your artwork may use at most 3 colours. A 4th colour is blocked.",
  },
  {
    id: "warm",
    name: "Warm colours",
    kind: "technical",
    instruction: "Only the warm palette (reds, oranges, yellows, browns) is available.",
  },
  {
    id: "silhouette",
    name: "Silhouette only",
    kind: "technical",
    instruction: "One solid colour plus transparency: make the shape tell the story.",
  },
  {
    id: "symmetry",
    name: "Symmetry",
    kind: "technical",
    instruction: "Mirror drawing is switched on: everything you draw is reflected.",
  },
  {
    id: "legs",
    name: "Give it legs",
    kind: "creative",
    instruction: "Add legs to your subject, whatever it is.",
  },
  {
    id: "hidden-power",
    name: "Hidden power",
    kind: "creative",
    instruction: "Show a special ability visually.",
  },
  {
    id: "moroccan-magic",
    name: "Moroccan magic",
    kind: "creative",
    instruction: "Add a fantastic Moroccan reference to your artwork.",
  },
];

export function constraintInfo(id: ConstraintId | null | undefined) {
  return CONSTRAINTS.find((c) => c.id === id) ?? null;
}

/** Default palette: 16 colours covering skin, metal, nature and magic. */
export const DEFAULT_PALETTE = [
  "#140f2b",
  "#3b2a6b",
  "#7c4dff",
  "#c39bff",
  "#f6f0e1",
  "#ffffff",
  "#9aa3b5",
  "#4a5468",
  "#e8323e",
  "#ff8a3d",
  "#ffd23f",
  "#8a5a2b",
  "#3fbf5f",
  "#1f7a6b",
  "#3ea6ff",
  "#ff5fc8",
];

export const WARM_PALETTE = [
  "#3d1414",
  "#7a1f1f",
  "#c22f2f",
  "#ff4d3d",
  "#ff8a3d",
  "#ffb347",
  "#ffd23f",
  "#fff0a8",
  "#5c3317",
  "#8a5a2b",
  "#c98a4b",
  "#f2c79b",
];

export const SILHOUETTE_COLORS = ["#140f2b", "#3b2a6b", "#7c4dff", "#e8323e", "#1f7a6b", "#ffffff"];

/** Palette presets offered in the studio (when no constraint restricts colours). */
export const PALETTE_PRESETS: { id: string; name: string; colors: string[] }[] = [
  { id: "pixel-lab", name: "Pixel Lab 16", colors: DEFAULT_PALETTE },
  {
    id: "moroccan",
    name: "Moroccan",
    colors: ["#1b2a4a", "#1f5fa8", "#3ea6ff", "#0f6b5c", "#2fa37a", "#b5432a", "#d9683b", "#e8a33d", "#f4d27a", "#f6ead2", "#7a3b2e", "#3a1f1a"],
  },
  {
    id: "nature",
    name: "Nature",
    colors: ["#14231a", "#1f4a2c", "#2f7a3d", "#5bb04f", "#a6d96a", "#3b2a1a", "#6b4a2b", "#a77b4f", "#d9b98c", "#3a6ea5", "#8fc3e8", "#f2f2e6"],
  },
  {
    id: "cool",
    name: "Cool",
    colors: ["#0d1030", "#1d2b6b", "#2f4fc2", "#3ea6ff", "#7fe0ff", "#d4f6ff", "#2b1d5c", "#5b3cc4", "#9b7bff", "#0f6b6b", "#2fc4b2", "#b8fff0"],
  },
  { id: "warm", name: "Warm", colors: WARM_PALETTE },
  {
    id: "skin",
    name: "Skin & hair",
    colors: ["#3b2219", "#5c3a26", "#8a5a3c", "#b77d55", "#d9a37a", "#f2c9a0", "#ffe3c8", "#1a1a1a", "#4a3426", "#a0522d", "#e2b84a", "#c0392b"],
  },
  {
    id: "greys",
    name: "Greys",
    colors: ["#000000", "#1c1c24", "#383846", "#555566", "#777788", "#9a9aa8", "#c0c0cc", "#e4e4ec", "#ffffff"],
  },
];
