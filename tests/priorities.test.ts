import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { Overview } from "@/lib/api-types";
import {
  hasSeenChallengeWizard,
  markChallengeWizardSeen,
  readSavedDemoArt,
  writeSavedDemoArt,
} from "@/components/studio/local-draft";
import { BRIEF_COPY, BRIEF_LOCALES, briefCopy, isRtlLocale } from "@/lib/brief-i18n";
import { CATEGORIES, CONSTRAINTS } from "@/lib/catalog";
import { shuffleForVoter } from "@/lib/gallery-order";
import { diffLatestDemoStroke, extractDemoColors, formatPositionsSummary } from "@/lib/demo-colors";
import {
  appendLearningEvent,
  describeLearningEntry,
  distinctToolsInOrder,
  MAX_DEMO_HISTORY,
  parseDemoTelemetry,
  summarizeToolSettings,
  type DemoLearningEntry,
} from "@/lib/demo-telemetry";
import { DEFAULT_OPTIONS } from "@/lib/editor/tools";
import { emptyGrid, gridToDoc } from "@/lib/pixels";
import { buildCeremonySlides, galleryFromOverview } from "@/lib/podium";
import {
  appendTimelapseSnapshot,
  attachTimelapse,
  decodeRleFrame,
  encodeRleFrame,
  MAX_TIMELAPSE_FRAMES,
  unpackTimelapse,
} from "@/lib/timelapse";
import type { EventState, GalleryEntry, GalleryResponse } from "@/lib/types";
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

describe("Animator demo colour & position extraction", () => {
  it("extracts used colours with exact (x, y) coordinates, bounds, and summaries", () => {
    const g = emptyGrid(32);
    g[3 * 32 + 5] = "#ff4fd8";
    g[3 * 32 + 6] = "#ff4fd8";
    for (let x = 10; x <= 14; x++) g[8 * 32 + x] = "#3ee8ff";

    const doc = gridToDoc(g, 32);
    const list = extractDemoColors(doc);
    assert.equal(list.length, 2);
    // Sorted by count descending (#3ee8ff has 5 px, #ff4fd8 has 2 px)
    assert.equal(list[0].hex, "#3ee8ff");
    assert.equal(list[0].count, 5);
    assert.equal(list[0].summary, "x:10–14 y:8");
    assert.equal(list[1].hex, "#ff4fd8");
    assert.deepEqual(list[1].positions, [[5, 3], [6, 3]]);
    assert.equal(list[1].summary, "(5,3) (6,3)");
    assert.equal(formatPositionsSummary([]), "—");
  });

  it("detects the animator's latest painted colour and pixel positions", () => {
    const g1 = emptyGrid(32);
    g1[4 * 32 + 4] = "#8b5cff";
    const g2 = g1.slice();
    g2[10 * 32 + 12] = "#ffd93d";
    g2[10 * 32 + 13] = "#ffd93d";

    const diff = diffLatestDemoStroke(gridToDoc(g1, 32), gridToDoc(g2, 32));
    assert.ok(diff);
    assert.equal(diff.hex, "#ffd93d");
    assert.deepEqual(diff.positions, [[12, 10], [13, 10]]);
    assert.equal(diff.summary, "(12,10) (13,10)");
    // Identical frames produce null diff
    assert.equal(diffLatestDemoStroke(gridToDoc(g2, 32), gridToDoc(g2, 32)), null);
  });
});

describe("Challenge brief EN / FR / AR translations", () => {
  it("provides complete translations for every category, constraint, rule, criterion, and award", () => {
    assert.deepEqual(
      BRIEF_LOCALES.map((l) => l.id),
      ["en", "fr", "ar"],
    );
    assert.equal(isRtlLocale("en"), false);
    assert.equal(isRtlLocale("fr"), false);
    assert.equal(isRtlLocale("ar"), true);

    for (const locale of ["en", "fr", "ar"] as const) {
      const copy = briefCopy(locale);
      assert.equal(copy, BRIEF_COPY[locale]);
      assert.equal(copy.dir, locale === "ar" ? "rtl" : "ltr");
      assert.ok(copy.briefTitle.length > 0);
      assert.ok(copy.briefIntro(40).includes("40"));
      assert.equal(copy.rules.length, 4);
      assert.equal(copy.criteria.length, 4);
      assert.equal(copy.awards.length, 3);

      for (const cat of CATEGORIES) {
        assert.ok(copy.categories[cat.id]?.name.length > 0, `${locale} missing category ${cat.id} name`);
        assert.ok(copy.categories[cat.id]?.description.length > 0, `${locale} missing category ${cat.id} description`);
        assert.ok(copy.categories[cat.id]?.examples.length > 0, `${locale} missing category ${cat.id} examples`);
      }
      assert.ok(copy.competitionModal.downloadDemoPng.length > 0);
      assert.ok(copy.competitionModal.clearAndContinue.length > 0);
      assert.ok(copy.competitionModal.lockWarning.length > 0);
      assert.ok(copy.categoriesHiddenNote.length > 0);
      assert.ok(copy.categoryLockedNote.length > 0);
      assert.ok(copy.demoArchive.restoreToCanvas.length > 0);
      for (const con of CONSTRAINTS) {
        assert.ok(copy.constraints[con.id]?.name.length > 0, `${locale} missing constraint ${con.id} name`);
        assert.ok(copy.constraints[con.id]?.instruction.length > 0, `${locale} missing constraint ${con.id} instruction`);
      }
    }
  });
});

describe("Podium ceremony slide order and organizer gallery adapter", () => {
  const sampleDoc = gridToDoc(emptyGrid(32), 32);
  const makeEntry = (id: string, number: number, title: string): GalleryEntry => ({
    id,
    number,
    title,
    pseudonym: `Artist ${number}`,
    category: "objects",
    doc: sampleDoc,
    before: null,
    constraintId: null,
    mine: false,
  });

  const makeState = (bestPixelArt: string | null, mostCreative: string | null): EventState => ({
    version: 5,
    challenge: { status: "ended", startedAt: 1000, durationMin: 40 },
    constraint: null,
    submissionsOpen: false,
    galleryOpen: true,
    votingOpen: false,
    guide: { active: false, color: "cyan", opacity: 0.3, doc: null },
    awards: { bestPixelArt, mostCreative, revealed: false },
    announcement: null,
    maintenance: { on: false, message: "" },
    categories: ["objects", "characters", "moroccan"],
    registrationOpen: true,
    checkInOpen: true,
  });

  it("orders slides by award category: Audience Choice (3rd -> 1st), Jury Selected (Best Artwork -> Most Creative), then 3 equal winners", () => {
    const e1 = makeEntry("sub-1", 1, "Golden Potion");
    const e2 = makeEntry("sub-2", 2, "Neon Knight");
    const e3 = makeEntry("sub-3", 3, "Zellige Lantern");
    const e4 = makeEntry("sub-4", 4, "Pixel Dragon");
    const e5 = makeEntry("sub-5", 5, "Magic Tajine");

    const gallery: GalleryResponse = {
      entries: [e1, e2, e3, e4, e5],
      myVote: null,
      votingOpen: false,
      awards: {
        bestPixelArt: e4.id,
        mostCreative: e5.id,
        revealed: true,
        publicPrize: [e1.id],
        podium: [
          { place: 1, submissionId: e1.id, votes: 15 },
          { place: 2, submissionId: e2.id, votes: 11 },
          { place: 3, submissionId: e3.id, votes: 7 },
        ],
      },
    };

    const slides = buildCeremonySlides(gallery);
    assert.deepEqual(
      slides.map((s) => (s.kind === "category" ? `category:${s.category}` : s.kind === "winner" ? s.awardKey : s.kind)),
      [
        "intro",
        "category:audience",
        "audience-3",
        "audience-2",
        "audience-1",
        "category:jury",
        "bestPixelArt",
        "mostCreative",
        "finale",
      ],
    );

    const finale = slides[slides.length - 1];
    assert.equal(finale.kind, "finale");
    assert.equal(finale.winners.length, 3);
    assert.deepEqual(
      finale.winners.map((w) => [w.awardKey, w.entry?.id]),
      [
        ["audience-1", e1.id],
        ["bestPixelArt", e4.id],
        ["mostCreative", e5.id],
      ],
    );
    assert.equal(finale.winners[0].votes, 15);
  });

  it("handles missing votes or jury picks gracefully and excludes hidden artworks in galleryFromOverview", () => {
    const overview: Overview = {
      registrations: 10,
      participants: 8,
      online: 5,
      byCategory: { objects: 3, moroccan: 2 },
      votesCast: 12,
      submissions: [
        { ...makeEntry("s1", 1, "Hidden Entry"), submittedAt: "2026-12-16T00:00:00Z", votes: 99, hidden: true, compliance: null },
        { ...makeEntry("s2", 2, "Second Most"), submittedAt: "2026-12-16T00:00:00Z", votes: 5, hidden: false, compliance: null },
        { ...makeEntry("s3", 3, "Top Voted"), submittedAt: "2026-12-16T00:00:00Z", votes: 9, hidden: false, compliance: null },
        { ...makeEntry("s4", 4, "Tied Five"), submittedAt: "2026-12-16T00:00:00Z", votes: 5, hidden: false, compliance: null },
        { ...makeEntry("s5", 5, "Zero Votes"), submittedAt: "2026-12-16T00:00:00Z", votes: 0, hidden: false, compliance: null },
      ],
    };

    const g = galleryFromOverview(overview, makeState("s5", null));
    assert.equal(g.entries.length, 4);
    assert.ok(!g.entries.some((e) => e.id === "s1"));
    assert.deepEqual(g.awards.publicPrize, ["s3"]);
    assert.deepEqual(g.awards.podium, [
      { place: 1, submissionId: "s3", votes: 9 },
      { place: 2, submissionId: "s2", votes: 5 },
      { place: 3, submissionId: "s4", votes: 5 },
    ]);

    const slides = buildCeremonySlides(g);
    const finale = slides[slides.length - 1];
    assert.equal(finale.kind, "finale");
    assert.deepEqual(
      finale.winners.map((w) => w.entry?.id ?? null),
      ["s3", "s5", null],
    );
  });
});

describe("Challenge transition: demo art archive & once-per-challenge wizard flag", () => {
  it("saves and reads demo artwork and tracks the wizard popup once per challenge start", () => {
    const store = new Map<string, string>();
    const prevStorage = globalThis.localStorage;
    Object.defineProperty(globalThis, "localStorage", {
      configurable: true,
      value: {
        get length() {
          return store.size;
        },
        key: (i: number) => [...store.keys()][i] ?? null,
        getItem: (k: string) => store.get(k) ?? null,
        setItem: (k: string, v: string) => {
          store.set(k, v);
        },
        removeItem: (k: string) => {
          store.delete(k);
        },
      },
    });
    try {
      const g = emptyGrid(32);
      g[5] = "#3ee8ff";
      const demoDoc = gridToDoc(g, 32);

      assert.equal(readSavedDemoArt("p-1"), null);
      writeSavedDemoArt("p-1", { doc: demoDoc, savedAt: 1700000000000, challengeStartedAt: 1700000001000 });
      const loaded = readSavedDemoArt("p-1");
      assert.ok(loaded);
      assert.deepEqual(loaded.doc, demoDoc);
      assert.equal(loaded.challengeStartedAt, 1700000001000);

      assert.equal(hasSeenChallengeWizard("p-1", 1700000001000), false);
      markChallengeWizardSeen("p-1", 1700000001000);
      assert.equal(hasSeenChallengeWizard("p-1", 1700000001000), true);
      // A brand-new challenge start timestamp resets the one-time popup cleanly.
      assert.equal(hasSeenChallengeWizard("p-1", 1700009999000), false);
      // Separate participants are tracked independently.
      assert.equal(hasSeenChallengeWizard("p-2", 1700000001000), false);
    } finally {
      Object.defineProperty(globalThis, "localStorage", { configurable: true, value: prevStorage });
    }
  });
});

describe("Host live demo telemetry & ordered learning trail", () => {
  it("summarizes tool-specific settings concisely for learners", () => {
    const pencil = summarizeToolSettings("pencil", { ...DEFAULT_OPTIONS, brushSize: 2, brushShape: "circle", pixelPerfect: true });
    assert.equal(pencil.detail, "2px · Round · Pixel-perfect");
    assert.equal(pencil.settings.brushSize, 2);
    assert.equal(pencil.settings.pixelPerfect, true);

    const circle = summarizeToolSettings("circle", { ...DEFAULT_OPTIONS, filled: true });
    assert.equal(circle.detail, "1px · Filled");

    const shade = summarizeToolSettings("shade", { ...DEFAULT_OPTIONS, shadeMode: "lighten" });
    assert.equal(shade.detail, "1px · Lighten");

    const fill = summarizeToolSettings("fill", { ...DEFAULT_OPTIONS, contiguous: false, tolerance: 20 });
    assert.equal(fill.detail, "All matching · Tol 20");
  });

  it("records tools, symmetry, colours, and actions in chronological learning order while coalescing repeated strokes", () => {
    let h: DemoLearningEntry[] = [];
    h = appendLearningEvent(h, { kind: "tool", tool: "pencil", symmetry: "none", color: "#140f2b", detail: "1px", at: 100 });
    // Consecutive identical stroke coalesces into uses = 2 instead of spamming duplicates.
    h = appendLearningEvent(h, { kind: "tool", tool: "pencil", symmetry: "none", color: "#140f2b", detail: "1px", at: 200 });
    assert.equal(h.length, 1);
    assert.equal(h[0].uses, 2);
    assert.equal(h[0].seq, 1);

    h = appendLearningEvent(h, { kind: "symmetry", symmetry: "vertical", at: 300 });
    h = appendLearningEvent(h, { kind: "tool", tool: "circle", symmetry: "vertical", color: "#8b5cff", detail: "1px · Outline", at: 400 });
    h = appendLearningEvent(h, { kind: "tool", tool: "fill", symmetry: "vertical", color: "#3ee8ff", detail: "Contiguous", at: 500 });
    h = appendLearningEvent(h, { kind: "action", action: "outline", color: "#140f2b", detail: "#140F2B", at: 600 });
    h = appendLearningEvent(h, { kind: "tool", tool: "pencil", symmetry: "vertical", color: "#ffffff", detail: "1px", at: 700 });

    assert.deepEqual(
      h.map((e) => `${e.seq}:${e.kind}:${e.tool ?? e.action ?? e.symmetry}`),
      ["1:tool:pencil", "2:symmetry:vertical", "3:tool:circle", "4:tool:fill", "5:action:outline", "6:tool:pencil"],
    );

    const tools = distinctToolsInOrder(h);
    assert.deepEqual(
      tools.map((t) => `${t.tool}@${t.firstSeq}(${t.totalUses})`),
      ["pencil@1(3)", "circle@3(1)", "fill@4(1)"],
    );

    const described = describeLearningEntry(h[3]);
    assert.equal(described.title, "Fill");
    assert.equal(described.shortcut, "G");
    assert.ok(described.subtitle.includes("#3EE8FF"));
  });

  it("validates untrusted DemoTelemetry payloads and enforces MAX_DEMO_HISTORY", () => {
    assert.equal(parseDemoTelemetry(null), null);
    assert.equal(parseDemoTelemetry({ current: { tool: "not-a-tool" }, history: [] }), null);

    const oversized = Array.from({ length: MAX_DEMO_HISTORY + 15 }, (_, i) => ({
      seq: i + 1,
      kind: "tool",
      tool: i % 2 === 0 ? "pencil" : "fill",
      color: "#8B5CFF",
      uses: 1,
      at: 1000 + i,
    }));

    const parsed = parseDemoTelemetry({
      current: {
        tool: "shade",
        symmetry: "vertical",
        primary: "#FF4FD8",
        secondary: "#FFFFFF",
        paletteId: "pixel-lab",
        settings: { brushSize: 3, shadeMode: "darken" },
        detail: "3px · Darken",
        demoStep: { index: 3, total: 7, title: "Add shadows" },
        updatedAt: 5000,
      },
      history: [...oversized, { seq: 999, kind: "tool", tool: "invalid-tool" }],
    });

    assert.ok(parsed);
    assert.equal(parsed.current.tool, "shade");
    assert.equal(parsed.current.primary, "#ff4fd8");
    assert.equal(parsed.current.demoStep?.title, "Add shadows");
    // Invalid entry dropped, total capped at MAX_DEMO_HISTORY.
    assert.equal(parsed.history.length, MAX_DEMO_HISTORY - 1);
    assert.ok(parsed.history.every((e) => e.tool === "pencil" || e.tool === "fill"));
  });

  it("roundtrips embedded _telemetry cleanly alongside or without a PixelDoc", () => {
    let h: DemoLearningEntry[] = [];
    h = appendLearningEvent(h, { kind: "tool", tool: "pencil", symmetry: "none", color: "#8b5cff", detail: "1px", at: 10 });
    h = appendLearningEvent(h, { kind: "tool", tool: "line", symmetry: "none", color: "#8b5cff", detail: "1px", at: 20 });
    const telemetry = {
      current: {
        tool: "line" as const,
        symmetry: "none" as const,
        primary: "#8b5cff",
        secondary: "#ff4fd8",
        paletteId: "pixel-lab",
        settings: { brushSize: 1 },
        detail: "1px",
        demoStep: { index: 0, total: 7, title: "Block the overall shape of the potion" },
        updatedAt: 20,
      },
      history: h,
    };

    // Case 1: tool switch before any pixels are drawn ({ _telemetry })
    const rawOnlyTelemetry: Record<string, unknown> = { _telemetry: telemetry };
    assert.equal(parsePixelDoc(rawOnlyTelemetry), null);
    const parsedOnly = parseDemoTelemetry(rawOnlyTelemetry._telemetry);
    assert.equal(parsedOnly?.current.tool, "line");
    assert.equal(parsedOnly?.history.length, 2);

    // Case 2: tool switch with an existing PixelDoc ({ ...doc, _telemetry })
    const g = emptyGrid(32);
    g[0] = "#8b5cff";
    const doc = gridToDoc(g, 32);
    const rawCombined: Record<string, unknown> = { ...doc, _telemetry: telemetry };
    const cleanDoc = parsePixelDoc(rawCombined);
    const parsedCombined = parseDemoTelemetry(rawCombined._telemetry);
    assert.deepEqual(cleanDoc, doc);
    assert.equal(parsedCombined?.current.tool, "line");
  });
});
