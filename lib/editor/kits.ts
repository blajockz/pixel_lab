// Category kits: what makes each workshop category different in the studio
// (exclusive tools, stamps, trace guides, palette, preview scene and tips).
import type { IconName } from "@/components/pixel-icon";
import { ellipsePoints, linePoints, rectPoints, type Point } from "../pixels";
import type { CategoryId } from "../types";
import { archPoints, brushOffsets, maskFromPoints, polygonCells, stamp, type Mask, type StampRows } from "./raster";
import type { ToolInfo } from "./tools";

export type Stamp = { id: string; label: string; rows: StampRows };
export type GuideOption = { id: string; label: string };
export type Band = { from: number; to: number; label: string };
export type SceneKind = "inventory" | "platform" | "riad";

export type Kit = {
  id: CategoryId;
  title: string;
  /** Accent colour of the category (panel header, kit tools, tabs). */
  accent: string;
  icon: IconName;
  /** Tools only available in this category. */
  tools: ToolInfo[];
  stamps: Stamp[];
  /** Pattern fills for the Fill tool ("1" primary, "2" secondary). */
  fillPatterns: { id: string; label: string; tile: StampRows }[];
  guideLabel: string;
  guides: GuideOption[];
  palettePreset: string;
  scene: SceneKind;
  tip: string;
};

// ---------------------------------------------------------------- stamps

const SPARKLES: Stamp[] = [
  { id: "glint", label: "Glint", rows: [".1.", "121", ".1."] },
  { id: "star", label: "Star", rows: ["..1..", "..1..", "11211", "..1..", "..1.."] },
  { id: "twinkle", label: "Twinkle", rows: ["1...1", ".1.1.", "..2..", ".1.1.", "1...1"] },
  { id: "shine", label: "Shine", rows: ["21", "1."] },
];

const EYES: Stamp[] = [
  { id: "dots", label: "Dots", rows: ["1.1"] },
  { id: "wide", label: "Wide", rows: ["1...1"] },
  { id: "cute", label: "Cute", rows: ["21.21", "11.11"] },
  { id: "sleepy", label: "Sleepy", rows: ["11.11"] },
  { id: "angry", label: "Angry", rows: ["1...1", ".1.1.", ".2.2."] },
];

const ZELLIGE: Stamp[] = [
  { id: "khatam", label: "Star", rows: ["...1...", ".11111.", ".12221.", "1122211", ".12221.", ".11111.", "...1..."] },
  { id: "diamond", label: "Diamond", rows: ["..1..", ".121.", "12221", ".121.", "..1.."] },
  { id: "rosette", label: "Rosette", rows: [".1.1.", "12221", ".222.", "12221", ".1.1."] },
  { id: "cross", label: "Cross", rows: [".111.", "1.2.1", "12221", "1.2.1", ".111."] },
  { id: "chevron", label: "Chevron", rows: ["1...1", ".1.1.", "..1.."] },
];

// ---------------------------------------------------------------- kits

export const KITS: Record<CategoryId, Kit> = {
  objects: {
    id: "objects",
    title: "Item kit",
    accent: "#ffd23f",
    icon: "potion",
    tools: [
      {
        id: "stamp",
        label: "Sparkle",
        icon: "sparkle",
        key: "T",
        hint: "Click to add a sparkle or glint (primary colour; the center uses the secondary). Makes items look magical and shiny.",
      },
    ],
    stamps: SPARKLES,
    fillPatterns: [],
    guideLabel: "Trace guide",
    guides: [
      { id: "none", label: "None" },
      { id: "potion", label: "Potion" },
      { id: "sword", label: "Sword" },
      { id: "key", label: "Key" },
      { id: "coin", label: "Coin" },
      { id: "chest", label: "Chest" },
      { id: "gem", label: "Gem" },
    ],
    palettePreset: "pixel-lab",
    scene: "inventory",
    tip: "Game items must read instantly: a clear silhouette, a dark outline and one bright highlight.",
  },
  characters: {
    id: "characters",
    title: "Character kit",
    accent: "#ff7ae0",
    icon: "hero",
    tools: [
      {
        id: "stamp",
        label: "Eyes",
        icon: "eyes",
        key: "T",
        hint: "Click on the face to place a pair of eyes (primary colour, secondary for highlights). Choose the style in the options bar.",
      },
    ],
    stamps: EYES,
    fillPatterns: [],
    guideLabel: "Proportions",
    guides: [
      { id: "none", label: "None" },
      { id: "chibi", label: "Chibi" },
      { id: "hero", label: "Hero" },
      { id: "beast", label: "Beast" },
    ],
    palettePreset: "skin",
    scene: "platform",
    tip: "Characters come alive with a big readable head, clear eyes and a ground shadow.",
  },
  moroccan: {
    id: "moroccan",
    title: "Moroccan kit",
    accent: "#2fc4b2",
    icon: "lantern",
    tools: [
      {
        id: "stamp",
        label: "Zellige",
        icon: "zellige",
        key: "T",
        hint: "Click to stamp a zellige motif (primary + secondary colours). Combine with Symmetry and the 8×8 grid for tile patterns.",
      },
      {
        id: "arch",
        label: "Arch",
        icon: "arch",
        key: "A",
        hint: "Drag to draw a Moroccan horseshoe arch (doors, windows, niches). Choose outline or filled in the options bar.",
      },
    ],
    stamps: ZELLIGE,
    fillPatterns: [
      { id: "solid", label: "Solid", tile: ["1"] },
      { id: "zellige", label: "Zellige", tile: ["1221", "2112", "2112", "1221"] },
      { id: "stars", label: "Stars", tile: ["1211", "2221", "1211", "1111"] },
      { id: "stripes", label: "Stripes", tile: ["1122", "2112", "2211", "1221"] },
      { id: "checks", label: "Checks", tile: ["1122", "1122", "2211", "2211"] },
    ],
    guideLabel: "Trace guide",
    guides: [
      { id: "none", label: "None" },
      { id: "arch", label: "Arch" },
      { id: "lantern", label: "Lantern" },
      { id: "tajine", label: "Tajine" },
      { id: "teapot", label: "Teapot" },
    ],
    palettePreset: "moroccan",
    scene: "riad",
    tip: "Moroccan objects love symmetry and repeated patterns: turn on Riad mode and use zellige fills.",
  },
};

export const kitFor = (category: CategoryId | null | undefined): Kit | null => (category ? KITS[category] : null);

// ---------------------------------------------------------------- guides

/** Body proportions for character guides (fractions of the canvas height). */
export const PROPORTIONS: Record<string, Band[]> = {
  chibi: [
    { from: 0.08, to: 0.52, label: "Head" },
    { from: 0.52, to: 0.8, label: "Body" },
    { from: 0.8, to: 0.97, label: "Legs" },
  ],
  hero: [
    { from: 0.05, to: 0.32, label: "Head" },
    { from: 0.32, to: 0.66, label: "Body" },
    { from: 0.66, to: 0.97, label: "Legs" },
  ],
  beast: [
    { from: 0.15, to: 0.45, label: "Head" },
    { from: 0.45, to: 0.78, label: "Body" },
    { from: 0.78, to: 0.97, label: "Paws" },
  ],
};

const thick = (pts: Point[], w: number) => stamp(pts, brushOffsets(w, "circle"));

/** Simple shapes to trace over (never added to the artwork). */
export function guideMask(id: string, size: number): Mask | null {
  const s = size;
  const p = (v: number) => Math.round(v * s);
  const c = p(0.5);
  const w = s >= 64 ? 2 : 1;
  let pts: Point[] = [];
  switch (id) {
    case "coin":
      pts = ellipsePoints(p(0.22), p(0.22), p(0.78), p(0.78), true);
      break;
    case "gem":
      pts = polygonCells(
        [
          [c, p(0.15)],
          [p(0.8), p(0.38)],
          [c, p(0.85)],
          [p(0.2), p(0.38)],
        ],
        s,
      );
      break;
    case "potion":
      pts = [
        ...ellipsePoints(p(0.24), p(0.4), p(0.76), p(0.9), true),
        ...rectPoints(p(0.42), p(0.2), p(0.58), p(0.44), true),
        ...rectPoints(p(0.38), p(0.12), p(0.62), p(0.2), true),
      ];
      break;
    case "sword":
      pts = [
        ...thick(linePoints(p(0.3), p(0.7), p(0.85), p(0.15)), w + 2),
        ...thick(linePoints(p(0.18), p(0.58), p(0.42), p(0.82)), w + 1),
        ...thick(linePoints(p(0.3), p(0.7), p(0.12), p(0.88)), w + 1),
      ];
      break;
    case "key":
      pts = [
        ...ellipsePoints(p(0.12), p(0.12), p(0.46), p(0.46), true),
        ...thick(linePoints(p(0.38), p(0.38), p(0.85), p(0.85)), w + 1),
        ...thick(linePoints(p(0.62), p(0.62), p(0.72), p(0.52)), w + 1),
        ...thick(linePoints(p(0.74), p(0.74), p(0.84), p(0.64)), w + 1),
      ];
      break;
    case "chest":
      pts = [...rectPoints(p(0.14), p(0.45), p(0.86), p(0.85), true), ...ellipsePoints(p(0.14), p(0.25), p(0.86), p(0.62), true)];
      break;
    case "arch":
      pts = archPoints(p(0.22), p(0.08), p(0.78), p(0.94), true);
      break;
    case "lantern":
      pts = [
        ...polygonCells(
          [
            [c, p(0.05)],
            [p(0.7), p(0.28)],
            [p(0.3), p(0.28)],
          ],
          s,
        ),
        ...polygonCells(
          [
            [p(0.3), p(0.28)],
            [p(0.7), p(0.28)],
            [p(0.76), p(0.62)],
            [c, p(0.92)],
            [p(0.24), p(0.62)],
          ],
          s,
        ),
      ];
      break;
    case "tajine":
      pts = [
        ...polygonCells(
          [
            [c, p(0.12)],
            [p(0.8), p(0.66)],
            [p(0.2), p(0.66)],
          ],
          s,
        ),
        ...ellipsePoints(p(0.44), p(0.06), p(0.56), p(0.18), true),
        ...ellipsePoints(p(0.1), p(0.6), p(0.9), p(0.8), true),
      ];
      break;
    case "teapot":
      pts = [
        ...ellipsePoints(p(0.28), p(0.38), p(0.72), p(0.86), true),
        ...ellipsePoints(p(0.38), p(0.26), p(0.62), p(0.42), true),
        ...ellipsePoints(p(0.46), p(0.16), p(0.54), p(0.27), true),
        ...thick(linePoints(p(0.68), p(0.66), p(0.9), p(0.4)), w + 1),
        ...ellipsePoints(p(0.12), p(0.46), p(0.34), p(0.72), false),
      ];
      break;
    default:
      return null;
  }
  return maskFromPoints(pts, s);
}
