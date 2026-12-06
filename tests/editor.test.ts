import test from "node:test";
import assert from "node:assert/strict";
import { DEFAULT_PALETTE } from "@/lib/catalog";
import { emptyGrid } from "@/lib/pixels";
import { rulesFor } from "@/lib/rules";
import {
  compose,
  brushOffsets,
  mirrorPoints,
  ditherOn,
  snapAngle,
  archPoints,
  stampCells,
  patternSlot,
  shapePoints,
  polygonCells,
  closedPath,
  regionMask,
  ditheredGradient,
  shadeColor,
  firstBlocked,
  replaceColor,
  maskFromPoints,
  combineMasks,
  maskIsEmpty,
  maskAll,
  invertMask,
  maskBounds,
  maskOutlinePath,
  translate,
  flip,
  rotate,
  outline,
  copyRegion,
  pasteClip,
  clearMasked,
} from "@/lib/editor/raster";
import { KITS, kitFor, guideMask } from "@/lib/editor/kits";

test("raster: compose, brushes, symmetry, shapes, stamps and patternSlot", () => {
  const l1 = emptyGrid(32);
  l1[0] = "#111111";
  l1[1] = "#222222";
  const l2 = emptyGrid(32);
  l2[1] = "#333333";
  const comp = compose(
    [
      { id: "1", name: "L1", visible: true, locked: false, grid: l1 },
      { id: "2", name: "L2", visible: true, locked: false, grid: l2 },
    ],
    32,
  );
  assert.equal(comp[0], "#111111");
  assert.equal(comp[1], "#333333");

  assert.equal(brushOffsets(1, "square").length, 1);
  assert.equal(brushOffsets(3, "square").length, 9);
  assert.ok(brushOffsets(5, "circle").length < 25);
  assert.equal(mirrorPoints([[1, 2]], 32, "both").length, 4);
  assert.equal(ditherOn(0, 0), true);
  assert.equal(ditherOn(0, 1), false);
  assert.deepEqual(snapAngle([0, 0], [10, 2]), [10, 0]);
  assert.ok(archPoints(4, 4, 20, 26, false).length > 10);
  assert.equal(shapePoints("square", [2, 2], [6, 3], { filled: true, constrain: false, fromCenter: false }).length, 25);
  assert.ok(polygonCells([[2, 2], [8, 2], [8, 8], [2, 8]], 32).length > 0);
  assert.ok(closedPath([[0, 0], [3, 0], [3, 3]]).length > 3);
  assert.equal(stampCells([".1.", "121", ".1."], 5, 5).length, 5);

  assert.equal(patternSlot(["12", "21"], 1, 0), 2);
  assert.equal(patternSlot(["12", "21"], -1, -1), 1);
});

test("raster: transforms, masks, regionMask, gradient, shade, firstBlocked and outline", () => {
  const g = emptyGrid(32);
  g[2 * 32 + 3] = "#ff0000";
  g[2 * 32 + 4] = "#00ff00";

  const moved = translate(g, 32, null, 2, 1);
  assert.equal(moved.grid[3 * 32 + 5], "#ff0000");
  assert.equal(moved.grid[2 * 32 + 3], "");

  let cur = g;
  for (let i = 0; i < 4; i++) cur = rotate(cur, 32, null, "cw").grid;
  assert.deepEqual(cur, g);

  const flipped = flip(flip(g, 32, null, "h").grid, 32, null, "h").grid;
  assert.deepEqual(flipped, g);

  const m1 = maskFromPoints([[0, 0], [1, 0]], 32);
  const m2 = maskFromPoints([[1, 0], [2, 0]], 32);
  const added = combineMasks(m1, m2, "add")!;
  assert.deepEqual(maskBounds(added, 32), { x0: 0, y0: 0, x1: 2, y1: 0, w: 3, h: 1 });
  const sub = combineMasks(m1, m2, "subtract")!;
  assert.deepEqual(maskBounds(sub, 32), { x0: 0, y0: 0, x1: 0, y1: 0, w: 1, h: 1 });
  assert.equal(invertMask(maskAll(32), 32), null);
  assert.ok(maskOutlinePath(m1, 32).length > 0);

  const region = regionMask(g, 32, 3, 2, { tolerance: 0, contiguous: true, diagonal: false });
  assert.equal(region[2 * 32 + 3], 1);
  assert.equal(region[2 * 32 + 4], 0);

  const grad = ditheredGradient(maskAll(32), 32, [0, 0], [31, 0], "#000000", "#ffffff");
  assert.equal(grad.size, 1024);

  assert.ok(shadeColor("#7c4dff", DEFAULT_PALETTE, "darken"));
  assert.ok(shadeColor("#7c4dff", DEFAULT_PALETTE, "lighten"));

  // Full canvas (no transparent pixels) with 2 colours under max-3 constraint
  const fullCanvas = new Array<string>(32 * 32).fill("#111111");
  fullCanvas[0] = "#222222";
  const max3 = rulesFor("max-3", { hue: 0, customColors: [] });
  assert.ok(firstBlocked(["#333333", "#444444"], fullCanvas, max3.check));
  assert.equal(firstBlocked(["#333333"], fullCanvas, max3.check), null);

  // Outline works on tightly masked pasted shapes
  const clip = { x: 10, y: 10, w: 2, h: 2, cells: ["#ff0000", "#ff0000", "#ff0000", "#ff0000"] };
  const pasted = pasteClip(emptyGrid(32), 32, clip);
  assert.ok(pasted.mask);
  const outlined = outline(pasted.grid, 32, pasted.mask, "#000000");
  assert.equal(outlined.filter((c, i) => c !== pasted.grid[i]).length, 8);

  assert.equal(replaceColor(["#aa0000", ""], "#aa0000", "#bb0000")[0], "#bb0000");
  assert.equal(clearMasked(["#aa0000", "#bb0000"], new Uint8Array([1, 0]))[0], "");
  assert.equal(copyRegion(emptyGrid(32), 32, null), null);
});

test("kits: all kits and trace guides generate non-empty masks at 32 and 64", () => {
  assert.equal(kitFor(null), null);
  for (const cat of ["objects", "characters", "moroccan"] as const) {
    const kit = KITS[cat];
    assert.ok(kit);
    for (const g of kit.guides) {
      if (g.id === "none" || cat === "characters") continue;
      for (const sz of [32, 64] as const) {
        const m = guideMask(g.id, sz);
        assert.ok(m && !maskIsEmpty(m), `Guide ${g.id} at ${sz} should be non-empty`);
      }
    }
  }
  assert.equal(guideMask("nonexistent", 32), null);
});
