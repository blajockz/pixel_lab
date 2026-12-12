import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { shuffleForVoter } from "@/lib/gallery-order";
import { emptyGrid, gridToDoc } from "@/lib/pixels";
import {
  appendTimelapseSnapshot,
  attachTimelapse,
  decodeRleFrame,
  encodeRleFrame,
  MAX_TIMELAPSE_FRAMES,
  unpackTimelapse,
} from "@/lib/timelapse";
import { parsePixelDoc } from "@/lib/validate";

describe("Priority 1: deterministic voter gallery shuffle", () => {
  const entries = Array.from({ length: 12 }, (_, i) => ({ id: `sub-${String(i + 1).padStart(2, "0")}`, number: i + 1 }));

  it("is stable for the same voter regardless of input order", () => {
    const a = shuffleForVoter(entries, "voter-alpha").map((e) => e.id);
    const b = shuffleForVoter([...entries].reverse(), "voter-alpha").map((e) => e.id);
    assert.deepEqual(a, b);
  });

  it("produces distinct fair orders for different voters without dropping entries", () => {
    const a = shuffleForVoter(entries, "voter-1").map((e) => e.id);
    const b = shuffleForVoter(entries, "voter-2").map((e) => e.id);
    assert.notDeepEqual(a, b);
    assert.deepEqual([...a].sort(), [...entries.map((e) => e.id)].sort());
  });
});

describe("Priority 5: stroke time-lapse RLE codec & validation", () => {
  it("roundtrips RLE frames and rejects malformed or overflowing frames", () => {
    const data = [0, 0, 0, 1, 2, 2, 0, 0];
    const rle = encodeRleFrame(data);
    assert.equal(rle, "0x3,1,2x2,0x2");
    assert.deepEqual(decodeRleFrame(rle, 8, 2), data);
    // Rejects invalid color index
    assert.equal(decodeRleFrame(rle, 8, 1), null);
    // Rejects wrong length
    assert.equal(decodeRleFrame(rle, 9, 2), null);
    // Rejects non-RLE junk
    assert.equal(decodeRleFrame("0x3,DROP", 8, 2), null);
  });

  it("captures, thins, packs, validates, and replays stroke keyframes with earlier colors intact", () => {
    const g1 = emptyGrid(32);
    g1[0] = "#ff0000";
    g1[1] = "#ff0000";
    g1[2] = "#ff0000";

    const g2 = g1.slice();
    // Paint over the initial red sketch with blue in the final artwork
    g2[0] = "#0000ff";
    g2[1] = "#0000ff";
    g2[2] = "#0000ff";
    g2[3] = "#00ff00";

    let snaps = appendTimelapseSnapshot([], gridToDoc(g1, 32));
    // Duplicate/tiny diff should not bloat history
    snaps = appendTimelapseSnapshot(snaps, gridToDoc(g1, 32));
    assert.equal(snaps.length, 1);

    const packed = attachTimelapse(g2, 32, snaps);
    assert.ok(packed.timelapse && packed.timelapse.length === 2);

    // Server-side parsePixelDoc accepts valid timelapse and rejects corrupted ones
    const parsed = parsePixelDoc(packed);
    assert.ok(parsed && parsed.timelapse?.length === 2);
    assert.equal(parsePixelDoc({ ...packed, timelapse: ["999x1024"] }), null);

    // Unpacked replay preserves the earlier red sketch frame before turning blue/green
    const replayed = unpackTimelapse(parsed!);
    assert.equal(replayed.length, 2);
    assert.equal(replayed[0][0], "#ff0000");
    assert.equal(replayed[1][0], "#0000ff");
    assert.equal(replayed[1][3], "#00ff00");
  });

  it("evenly thins snapshots when exceeding MAX_TIMELAPSE_FRAMES", () => {
    let snaps: ReturnType<typeof gridToDoc>[] = [];
    for (let k = 0; k < 40; k++) {
      const g = emptyGrid(32);
      for (let i = 0; i <= k * 4; i++) g[i % (32 * 32)] = "#8b5cff";
      snaps = appendTimelapseSnapshot(snaps, gridToDoc(g, 32));
    }
    assert.equal(snaps.length, MAX_TIMELAPSE_FRAMES);
  });
});
