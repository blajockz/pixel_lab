import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { buildZip, crc32 } from "@/lib/zip";

describe("ZIP archive builder", () => {
  it("computes standard IEEE 802.3 CRC32", () => {
    const data = new TextEncoder().encode("123456789");
    assert.equal(crc32(data), 0xcbf43926);
  });

  it("produces a valid store-mode ZIP archive with deduplicated names", () => {
    const a = new TextEncoder().encode("hello");
    const b = new TextEncoder().encode("world!");
    const zip = buildZip([
      { name: "art.png", data: a },
      { name: "art.png", data: b },
    ]);
    const view = new DataView(zip.buffer, zip.byteOffset, zip.byteLength);

    // Local file header signature
    assert.equal(view.getUint32(0, true), 0x04034b50);
    // End of central directory signature (last 22 bytes)
    const eocdOffset = zip.length - 22;
    assert.equal(view.getUint32(eocdOffset, true), 0x06054b50);
    // Total entries = 2
    assert.equal(view.getUint16(eocdOffset + 8, true), 2);
    assert.equal(view.getUint16(eocdOffset + 10, true), 2);

    const ascii = new TextDecoder().decode(zip);
    assert.ok(ascii.includes("art.png"));
    assert.ok(ascii.includes("art-2.png"));
    assert.ok(ascii.includes("hello"));
    assert.ok(ascii.includes("world!"));
  });
});
