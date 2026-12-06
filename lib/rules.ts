// How each surprise constraint affects the editor: which colours are offered,
// which are blocked, whether mirror drawing is forced, and a one-click helper
// that adapts the existing drawing (the constraint must enrich the work, not
// force a restart).
import { DEFAULT_PALETTE, SILHOUETTE_COLORS, WARM_PALETTE } from "./catalog";
import {
  hexToHsl,
  hueDistance,
  hueShades,
  nearestColor,
  usedColors,
  HUE_SHADES,
  type Grid,
} from "./pixels";
import type { ConstraintId } from "./types";

export type Rules = {
  palette: string[];
  /** Whether the custom colour picker is available. */
  customAllowed: boolean;
  /** Returns why `color` cannot be used on `grid`, or null if it can. */
  check: (color: string, grid: Grid) => string | null;
  forceMirror: boolean;
  /** Extra control shown with the palette. */
  control: "hue" | "silhouette" | null;
  /**
   * Adapts the existing artwork to the constraint. Works on every layer at
   * once; decisions that depend on the whole picture use the flattened view.
   */
  fix: { label: string; apply: (layers: Grid[], composite: Grid, color: string) => Grid[] } | null;
  /** Describes how the drawing breaks the constraint, or null. */
  compliance: (grid: Grid) => string | null;
};

export type RuleOptions = { hue: number; customColors: string[] };

const free: Rules = {
  palette: DEFAULT_PALETTE,
  customAllowed: true,
  check: () => null,
  forceMirror: false,
  control: null,
  fix: null,
  compliance: () => null,
};

const map = (grid: Grid, fn: (c: string) => string) => grid.map((c) => (c ? fn(c) : c));
/** Same colour mapping applied to every layer. */
const mapAll = (layers: Grid[], fn: (c: string) => string) => layers.map((g) => map(g, fn));

export function rulesFor(constraint: ConstraintId | null | undefined, opts: RuleOptions): Rules {
  const base = { ...free, palette: [...DEFAULT_PALETTE, ...opts.customColors] };
  switch (constraint) {
    case "one-hue": {
      const shades = hueShades(opts.hue);
      const ok = (c: string) => {
        if (shades.includes(c)) return true;
        const [h, s] = hexToHsl(c);
        return s >= 0.15 && hueDistance(h, opts.hue) <= 12;
      };
      return {
        ...base,
        palette: shades,
        customAllowed: false,
        control: "hue",
        check: (c) => (ok(c) ? null : "One colour only: use a shade of the chosen hue."),
        fix: {
          label: "Convert my drawing to this hue",
          apply: (layers) =>
            mapAll(layers, (c) => {
              const [, , l] = hexToHsl(c);
              let best = 0;
              HUE_SHADES.forEach((v, i) => {
                if (Math.abs(v - l) < Math.abs(HUE_SHADES[best] - l)) best = i;
              });
              return shades[best];
            }),
        },
        compliance: (grid) =>
          [...usedColors(grid)].some((c) => !ok(c)) ? "Some pixels are not shades of the chosen hue." : null,
      };
    }
    case "max-3":
      return {
        ...base,
        check: (c, grid) => {
          const used = usedColors(grid);
          return used.has(c) || used.size < 3
            ? null
            : "3 colours max: reuse one of your 3 colours, or erase one completely first.";
        },
        fix: {
          label: "Keep my 3 main colours",
          apply: (layers, composite) => {
            const counts = new Map<string, number>();
            for (const c of composite) if (c) counts.set(c, (counts.get(c) ?? 0) + 1);
            const keep = [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 3).map(([c]) => c);
            return keep.length ? mapAll(layers, (c) => nearestColor(c, keep)) : layers;
          },
        },
        compliance: (grid) => {
          const n = usedColors(grid).size;
          return n > 3 ? `Your drawing uses ${n} colours (3 max).` : null;
        },
      };
    case "warm":
      return {
        ...base,
        palette: WARM_PALETTE,
        customAllowed: false,
        check: (c) => (WARM_PALETTE.includes(c) ? null : "Warm colours only: pick one from the warm palette."),
        fix: {
          label: "Convert to warm colours",
          apply: (layers) => mapAll(layers, (c) => nearestColor(c, WARM_PALETTE)),
        },
        compliance: (grid) =>
          [...usedColors(grid)].some((c) => !WARM_PALETTE.includes(c)) ? "Some pixels are not warm colours." : null,
      };
    case "silhouette":
      return {
        ...base,
        palette: SILHOUETTE_COLORS,
        customAllowed: false,
        control: "silhouette",
        check: (c, grid) => {
          const used = usedColors(grid);
          return used.size === 0 || (used.size === 1 && used.has(c))
            ? null
            : "Silhouette: one single colour. Turn your drawing into a silhouette first.";
        },
        fix: {
          label: "Turn my drawing into a silhouette",
          apply: (layers, _composite, color) => mapAll(layers, () => color),
        },
        compliance: (grid) => (usedColors(grid).size > 1 ? "A silhouette uses one single colour." : null),
      };
    case "symmetry":
      return {
        ...base,
        forceMirror: true,
        fix: {
          label: "Mirror the left half to the right",
          apply: (layers) =>
            layers.map((grid) => {
              const size = Math.round(Math.sqrt(grid.length));
              const out = grid.slice();
              for (let y = 0; y < size; y++)
                for (let x = 0; x < size / 2; x++) out[y * size + (size - 1 - x)] = grid[y * size + x];
              return out;
            }),
        },
        compliance: (grid) => {
          const size = Math.round(Math.sqrt(grid.length));
          for (let y = 0; y < size; y++)
            for (let x = 0; x < size / 2; x++)
              if (grid[y * size + x] !== grid[y * size + (size - 1 - x)])
                return "Your drawing is not symmetrical left ↔ right yet.";
          return null;
        },
      };
    default:
      return base;
  }
}
