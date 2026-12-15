import test from "node:test";
import assert from "node:assert/strict";
import { normalizePhone, formatPhone, maskPhone, sanitizePhoneInput } from "@/lib/phone";
import { isCanvasSize, parsePixelDoc, cleanText, parseRegistration, ACADEMIC_YEARS } from "@/lib/validate";
import {
  emptyGrid,
  gridToDoc,
  docToGrid,
  emptyDoc,
  isEmptyGrid,
  usedColors,
  resizeGrid,
  linePoints,
  squareEnd,
  rectPoints,
  ellipsePoints,
  floodFillPoints,
  hexToRgb,
  rgbToHex,
  hslToHex,
  hexToHsl,
  luminance,
  nearestColor,
  hueShades,
  hueDistance,
  dominantHue,
  safeFilename,
} from "@/lib/pixels";
import {
  CATEGORIES,
  CONSTRAINTS,
  SILHOUETTE_COLORS,
  WARM_PALETTE,
  categoryName,
  constraintInfo,
} from "@/lib/catalog";
import { rulesFor } from "@/lib/rules";
import { remainingMs, formatClock } from "@/lib/use-live";

test("phone: accepts only 10-digit numbers starting with 06 or 07", () => {
  assert.equal(normalizePhone("0612345678"), "0612345678");
  assert.equal(normalizePhone("06 12 34 56 78"), "0612345678");
  assert.equal(normalizePhone("07.11.22.33.44"), "0711223344");
  assert.equal(normalizePhone("07-99-88-77-66"), "0799887766");
  assert.equal(sanitizePhoneInput("06 12-34a56 78999"), "0612345678");
});

test("phone: rejects non-06/07, wrong length, or international prefixes", () => {
  assert.equal(normalizePhone(""), null);
  assert.equal(normalizePhone("   "), null);
  assert.equal(normalizePhone("061234567a"), null);
  assert.equal(normalizePhone("061234567"), null); // 9 digits
  assert.equal(normalizePhone("06123456789"), null); // 11 digits
  assert.equal(normalizePhone("0512345678"), null); // starts with 05
  assert.equal(normalizePhone("0812345678"), null); // starts with 08
  assert.equal(normalizePhone("1612345678"), null); // doesn't start with 06/07
  assert.equal(normalizePhone("+212 6 12 34 56 78"), null);
  assert.equal(normalizePhone("00212612345678"), null);
  assert.equal(normalizePhone("+33 6 12 34 56 78"), null);

  assert.equal(formatPhone("0612345678"), "06 12 34 56 78");
  assert.equal(maskPhone("0612345678"), "••••••5678");
  assert.equal(maskPhone("123"), "••••");
});

test("validate: canvas size, cleanText, parsePixelDoc, parseRegistration", () => {
  assert.equal(isCanvasSize(32), true);
  assert.equal(isCanvasSize(64), true);
  assert.equal(isCanvasSize(16), false);
  assert.equal(isCanvasSize("32"), false);

  assert.equal(cleanText("  Hello\x00\tWorld  ", 50), "Hello World");
  assert.equal(cleanText("abcdef", 4), "abcd");
  assert.equal(cleanText(123, 10), "");

  const valid = emptyDoc(32);
  valid.colors = ["#FF00AA"];
  valid.data[0] = 1;
  const parsed = parsePixelDoc(valid);
  assert.ok(parsed);
  assert.deepEqual(parsed.colors, ["#ff00aa"]);
  assert.equal(parsePixelDoc(null), null);
  assert.equal(parsePixelDoc({ size: 16, colors: [], data: [] }), null);
  assert.equal(parsePixelDoc({ size: 32, colors: ["red"], data: new Array(1024).fill(0) }), null);
  assert.equal(parsePixelDoc({ size: 32, colors: ["#112233"], data: new Array(1024).fill(2) }), null);
  assert.equal(parsePixelDoc({ size: 32, colors: ["#112233"], data: new Array(1023).fill(0) }), null);

  const intern = parseRegistration({
    fullName: "Ayoub Test",
    phone: "06 12 34 56 78",
    field: "Computer Science",
    academicYear: ACADEMIC_YEARS[0],
    affiliation: "intern",
    school: "Ignored",
  });
  assert.ok(intern.value);
  assert.equal(intern.value.phone, "0612345678");
  assert.equal(intern.value.school, null);

  const externBad = parseRegistration({
    fullName: "Single",
    phone: "bad",
    field: "A",
    academicYear: "Unknown",
    affiliation: "extern",
    school: "",
  });
  assert.equal(externBad.value, undefined);
  assert.ok(externBad.errors.fullName);
  assert.ok(externBad.errors.phone);
  assert.ok(externBad.errors.field);
  assert.ok(externBad.errors.academicYear);
  assert.ok(externBad.errors.school);
});

test("pixels: grid/doc roundtrip, resize, shapes, floodFill, colours, safeFilename", () => {
  const g = emptyGrid(32);
  assert.equal(isEmptyGrid(g), true);
  g[0] = "#ff0000";
  g[33] = "#00ff00";
  assert.equal(isEmptyGrid(g), false);
  assert.deepEqual([...usedColors(g)], ["#ff0000", "#00ff00"]);

  const doc = gridToDoc(g, 32);
  assert.deepEqual(doc.colors, ["#ff0000", "#00ff00"]);
  assert.deepEqual(docToGrid(doc), g);

  const up = resizeGrid(g, 32, 64);
  assert.equal(up.length, 64 * 64);
  assert.equal(up[0], "#ff0000");
  assert.equal(up[65], "#ff0000");
  assert.deepEqual(resizeGrid(up, 64, 32), g);

  assert.deepEqual(linePoints(0, 0, 2, 0), [[0, 0], [1, 0], [2, 0]]);
  assert.deepEqual(squareEnd(2, 2, 5, 3), [5, 5]);
  assert.equal(rectPoints(0, 0, 3, 3, true).length, 16);
  assert.equal(rectPoints(0, 0, 3, 3, false).length, 12);
  assert.ok(ellipsePoints(0, 0, 5, 5, true).length > ellipsePoints(0, 0, 5, 5, false).length);

  const fg = emptyGrid(32);
  fg[0] = "#111111";
  fg[1] = "#111111";
  fg[32] = "#111111";
  assert.equal(floodFillPoints(fg, 32, 0, 0).length, 3);

  assert.deepEqual(hexToRgb("#140f2b"), [20, 15, 43]);
  assert.equal(rgbToHex(20, 15, 43), "#140f2b");
  assert.equal(hslToHex(...hexToHsl("#ff0000")), "#ff0000");
  assert.ok(Math.abs(luminance("#ffffff") - 1) < 1e-12);
  assert.equal(luminance("#000000"), 0);
  assert.equal(nearestColor("#ff0001", ["#0000ff", "#ff0000"]), "#ff0000");
  assert.equal(hueDistance(350, 10), 20);
  assert.equal(hueShades(180).length, 7);
  assert.equal(dominantHue(emptyGrid(32)), 265);
  assert.equal(safeFilename("Café Étoile #1!"), "cafe-etoile-1");
  assert.equal(safeFilename("!!!"), "pixel-lab");
});

test("catalog & rules: technical constraints and symmetry compliance", () => {
  assert.equal(CATEGORIES.length, 3);
  assert.equal(CONSTRAINTS.length, 8);
  assert.equal(categoryName("objects"), "Game items");
  assert.equal(categoryName(null), "—");
  assert.equal(constraintInfo("max-3")?.kind, "technical");

  const g = emptyGrid(32);
  g[0] = "#e8323e";
  g[1] = "#3ea6ff";
  g[2] = "#3fbf5f";
  g[3] = "#ffd23f";

  const max3 = rulesFor("max-3", { hue: 0, customColors: [] });
  assert.ok(max3.compliance(g));
  assert.ok(max3.check("#ffffff", g));
  assert.equal(max3.check("#e8323e", g), null);
  assert.equal(max3.compliance(max3.fix!.apply([g], g, "#e8323e")[0]), null);

  const warm = rulesFor("warm", { hue: 0, customColors: [] });
  assert.equal(warm.customAllowed, false);
  assert.ok(warm.compliance(g));
  assert.equal(warm.compliance(warm.fix!.apply([g], g, WARM_PALETTE[0])[0]), null);

  const oneHue = rulesFor("one-hue", { hue: 200, customColors: [] });
  assert.equal(oneHue.customAllowed, false);
  assert.ok(oneHue.compliance(g));
  assert.equal(oneHue.compliance(oneHue.fix!.apply([g], g, oneHue.palette[0])[0]), null);

  const sil = rulesFor("silhouette", { hue: 0, customColors: [] });
  assert.ok(sil.compliance(g));
  assert.equal(sil.compliance(sil.fix!.apply([g], g, SILHOUETTE_COLORS[0])[0]), null);

  const sym = rulesFor("symmetry", { hue: 0, customColors: [] });
  assert.equal(sym.forceMirror, true);
  assert.ok(sym.compliance(g));
  const [symFixed] = sym.fix!.apply([g], g, "#e8323e");
  assert.equal(sym.compliance(symFixed), null);
});

test("use-live helpers: remainingMs and formatClock", () => {
  assert.equal(remainingMs({ status: "not-started", startedAt: null, durationMin: 40 }, 1000), null);
  assert.equal(remainingMs({ status: "running", startedAt: 1000, durationMin: 1 }, 31000), 30000);
  assert.equal(remainingMs({ status: "running", startedAt: 1000, durationMin: 1 }, 999999), 0);
  assert.equal(formatClock(65000), "01:05");
  assert.equal(formatClock(0), "00:00");
});
