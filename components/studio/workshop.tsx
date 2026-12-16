"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { getMeLite, signOut, type Me } from "@/lib/api";
import { briefCopy } from "@/lib/brief-i18n";
import { DEFAULT_PALETTE, constraintInfo } from "@/lib/catalog";
import {
  docToGrid,
  dominantHue,
  downloadDataUrl,
  emptyDoc,
  emptyGrid,
  gridToDoc,
  gridToPngDataUrl,
  hueShades,
  isEmptyGrid,
  safeFilename,
} from "@/lib/pixels";
import { rulesFor } from "@/lib/rules";
import { diffLatestDemoStroke, type DemoLatestStroke } from "@/lib/demo-colors";
import { appendTimelapseSnapshot } from "@/lib/timelapse";
import { remainingMs, useLiveState, useNow } from "@/lib/use-live";
import { downloadCollectorCard } from "@/lib/collector-card";
import { KITS } from "@/lib/editor/kits";
import type { CanvasSize, CategoryId, Draft, PixelDoc } from "@/lib/types";
import { Editor, type EditorSyncHandle } from "../editor/editor";
import { blankLayer, docStateFrom, resizedState, storedLayers, useDocument } from "../editor/use-document";
import { N7gdLogo } from "../n7gd-logo";
import { PixelIcon } from "../pixel-icon";
import { Wordmark } from "../scene-shell";
import { ChallengeTimer, Modal, Toast } from "../ui";
import { BriefLanguageSwitcher } from "./brief-language-switcher";
import { CanvasSizeDialog } from "./canvas-size-dialog";
import { CompetitionCategoryModal } from "./category-picker-modal";
import { ChallengeBriefModal } from "./challenge-brief-modal";
import { DemoArtModal } from "./demo-art-modal";
import { DemoLearningPanel, DemoLiveBanner, HostToolCanvasBadge, type HostMatchPayload } from "./demo-color-guide";
import {
  clearLocalDraft,
  forgetSyncedLocalDraft,
  markChallengeWizardSeen,
  readLocalDraft,
  readSavedDemoArt,
  writeLocalDraft,
  writeSavedDemoArt,
  type SavedDemoArt,
} from "./local-draft";
import { SubmitDialog } from "./submit-dialog";
import { STATUS_LABEL, useAutosave, type SaveStatus } from "./use-autosave";
import { useBriefLocale } from "./use-brief-locale";

/** Newest copy between this device and the server (respecting admin clears). */
function pickInitial(me: Me): {
  doc: PixelDoc;
  before: Draft["before"];
  layers: Draft["layers"];
  snapshots: PixelDoc[];
  recoveredLocal: boolean;
} {
  const id = me.participant.id;
  let local = readLocalDraft(id);
  if (local && me.draftClearedAt > 0 && local.updatedAt < me.draftClearedAt) {
    clearLocalDraft(id);
    local = null;
  }
  const server = me.draft;
  if (local && (!server || local.updatedAt >= server.updatedAt)) {
    return {
      doc: local.doc,
      before: local.before,
      layers: local.layers ?? null,
      snapshots: local.snapshots ?? [],
      recoveredLocal: !local.synced && local.doc.data.some((k) => k > 0),
    };
  }
  if (server) {
    writeLocalDraft(id, { ...server, snapshots: local?.snapshots, synced: true });
    return {
      doc: server.doc,
      before: server.before,
      layers: server.layers ?? null,
      snapshots: local?.snapshots ?? [],
      recoveredLocal: false,
    };
  }
  return { doc: emptyDoc(32), before: null, layers: null, snapshots: [], recoveredLocal: false };
}

const STATUS_STYLE: Record<SaveStatus, string> = {
  idle: "!bg-night-3 !text-cream",
  local: "!bg-cyan !text-ink",
  saving: "!bg-cream",
  saved: "!bg-success",
  offline: "!bg-sun",
};

export function Workshop({ me, onUnauthorized }: { me: Me; onUnauthorized: () => void }) {
  const router = useRouter();
  const participant = me.participant;
  const [pseudonym, setPseudonym] = useState<string | null>(participant.pseudonym);
  // Category stays null during warm-up/demo and is selected via the Competition Wizard pop-up when the challenge starts.
  const [category, setCategory] = useState<CategoryId | null>(participant.category);
  const [categoryPromptOpen, setCategoryPromptOpen] = useState(false);
  const [wizardDemoDoc, setWizardDemoDoc] = useState<PixelDoc | null>(null);
  const [savedDemo, setSavedDemo] = useState<SavedDemoArt | null>(() => readSavedDemoArt(participant.id));
  const [demoModalOpen, setDemoModalOpen] = useState(false);
  const [demoInspectorOpen, setDemoInspectorOpen] = useState(false);
  const [demoInspectorTab, setDemoInspectorTab] = useState<"order" | "colors">("order");
  const editorSyncRef = useRef<EditorSyncHandle | null>(null);
  const [initial] = useState(() => pickInitial(me));
  const [initialState] = useState(() => docStateFrom(initial.doc.size, docToGrid(initial.doc), initial.layers));
  const doc = useDocument(initialState);
  const grid = doc.composite;
  const size = doc.size;
  const lastClearedAt = useRef(me.draftClearedAt);
  const [toast, setToast] = useState<string | null>(() =>
    initial.recoveredLocal ? "Recovered your unsaved drawing from this device." : null,
  );
  const snapshotsRef = useRef<PixelDoc[]>(initial.snapshots);
  const lastSnapAt = useRef(0);
  const onServerNewer = useCallback(() => {
    setToast("A newer version exists on the server. Reload the page to sync.");
  }, []);
  const { status, record } = useAutosave(participant.id, onUnauthorized, onServerNewer);

  // "Before constraint" version: the drawing as it was when the constraint was announced.
  const [before, setBefore] = useState<Draft["before"]>(initial.before);
  const beforeId = useRef(initial.before?.announcementId ?? null);
  const latestDoc = useRef(initial.doc);
  const latestLayers = useRef<Draft["layers"]>(initial.layers);
  const latestCategory = useRef<CategoryId | null>(participant.category);
  const prevChallengeStatus = useRef<"not-started" | "running" | "ended" | null>(null);
  const archivedRunRef = useRef<string | null>(null);
  useEffect(() => {
    latestDoc.current = gridToDoc(grid, size);
    latestLayers.current = storedLayers(doc.state);
  }, [grid, size, doc.state]);
  useEffect(() => {
    latestCategory.current = category;
  }, [category]);

  const openChallengeWizard = useCallback(
    (startedAt: number | null) => {
      const runKey = `${startedAt ?? "active"}`;
      const currentDoc = latestDoc.current;
      const hasPixels = currentDoc.data.some((k) => k > 0);
      if (hasPixels && archivedRunRef.current !== runKey) {
        archivedRunRef.current = runKey;
        const archived: SavedDemoArt = {
          doc: currentDoc,
          layers: latestLayers.current,
          savedAt: Date.now(),
          challengeStartedAt: startedAt,
        };
        writeSavedDemoArt(participant.id, archived);
        setSavedDemo(archived);
        setWizardDemoDoc(currentDoc);
      } else if (!hasPixels) {
        setWizardDemoDoc(null);
      }
      setCategoryPromptOpen(true);
    },
    [participant.id],
  );

  const live = useLiveState((s) => {
    const id = s.constraint?.announcementId;
    if (id && beforeId.current !== id) {
      beforeId.current = id;
      const snapshot = { doc: latestDoc.current, announcementId: id };
      setBefore(snapshot);
      record(snapshot.doc, { before: snapshot, immediate: true });
    }

    const prev = prevChallengeStatus.current;
    prevChallengeStatus.current = s.challenge.status;
    if (s.challenge.status === "not-started") {
      archivedRunRef.current = null;
      return;
    }

    // Beginning of the challenge: archive warm-up demo art (if any) and show
    // the Competition Wizard pop-up for participants who haven't picked a category yet.
    const isRunning = s.challenge.status === "running";
    if (isRunning && !latestCategory.current && (prev === "not-started" || prev === null)) {
      openChallengeWizard(s.challenge.startedAt);
    }
  });

  const [primary, setPrimary] = useState(DEFAULT_PALETTE[2]);
  const [secondary, setSecondary] = useState(DEFAULT_PALETTE[4]);
  const [hue, setHue] = useState<{ announcementId: string; value: number } | null>(null);
  const [seenAnnouncement, setSeenAnnouncement] = useState(initial.before?.announcementId ?? null);
  const [submitOpen, setSubmitOpen] = useState(false);
  const [submitSnapshots, setSubmitSnapshots] = useState<PixelDoc[]>(initial.snapshots);
  const [submission, setSubmission] = useState(me.submission);
  const [guideVisible, setGuideVisible] = useState(true);
  const [pausedGuide, setPausedGuide] = useState<PixelDoc | null>(null);
  const [wasGuideActive, setWasGuideActive] = useState(false);
  const [exportScale, setExportScale] = useState(16);
  const [confirmSignOut, setConfirmSignOut] = useState(false);
  const [sizeOpen, setSizeOpen] = useState(false);
  const [briefOpen, setBriefOpen] = useState(false);
  const [briefLocale, setBriefLocale] = useBriefLocale();
  const brief = briefCopy(briefLocale);
  const [dismissedAnnouncement, setDismissedAnnouncement] = useState<string | null>(null);

  // Periodically check (lightweight `?lite=1`, no artwork/layers read) whether
  // the admin blocked/signed out this participant, changed pseudonym/category,
  // or cleared the draft. Avoids firing on every `live.version` bump (such as
  // speaker demo strokes or gallery votes), which previously caused a room-wide
  // thundering herd of heavy `artworks` reads.
  const challengeStatus = live?.challenge.status;
  const maintenanceOn = live?.maintenance.on;
  const checkMeLite = useCallback(() => {
    let cancelled = false;
    getMeLite().then(
      (m) => {
        if (cancelled) return;
        if (!m) {
          onUnauthorized();
          return;
        }
        if (m.participant.pseudonym !== undefined) {
          setPseudonym((cur) => (m.participant.pseudonym !== cur ? m.participant.pseudonym : cur));
        }
        if (m.participant.category !== undefined) {
          const nextCat = m.participant.category;
          const prevCat = latestCategory.current;
          if (nextCat !== prevCat) {
            setCategory(nextCat);
            if (nextCat && prevCat) {
              setToast(`Your category was updated to ${KITS[nextCat].title.replace(" kit", "")} by the team.`);
            }
          }
        }
        if (m.draftClearedAt > lastClearedAt.current) {
          lastClearedAt.current = m.draftClearedAt;
          clearLocalDraft(participant.id);
          doc.commit({ size, layers: [blankLayer(size, "Layer 1")], active: 0, selection: null });
          setToast("Your drawing was cleared by the team.");
        }
      },
      () => {},
    );
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [onUnauthorized, participant.id]);

  // Re-check when challenge phase or maintenance flips (e.g. challenge reset clears categories).
  const initialPhaseSync = useRef(true);
  useEffect(() => {
    if (challengeStatus === undefined) return;
    if (initialPhaseSync.current) {
      initialPhaseSync.current = false;
      return;
    }
    const jitter = Math.floor(Math.random() * 4_000);
    let cancelReq: (() => void) | undefined;
    const t = setTimeout(() => {
      cancelReq = checkMeLite();
    }, jitter);
    return () => {
      clearTimeout(t);
      cancelReq?.();
    };
  }, [challengeStatus, maintenanceOn, checkMeLite]);

  // Calm background check every 45 s (only while tab is visible).
  useEffect(() => {
    const id = setInterval(() => {
      if (!document.hidden) checkMeLite();
    }, 45_000);
    return () => clearInterval(id);
  }, [checkMeLite]);

  // ---------------------------------------------------------- autosave & timelapse capture
  // Every change to the pixels or layers (not the selection) is saved locally
  // immediately and mirrored to the server; lightweight keyframes are also
  // captured for stroke time-lapse replay on submit.
  const firstRender = useRef(true);
  const { layers } = doc;
  const docState = doc.state;
  useEffect(() => {
    if (firstRender.current) {
      firstRender.current = false;
      return;
    }
    const nextDoc = gridToDoc(grid, size);
    const now = Date.now();
    if (!isEmptyGrid(grid) && (snapshotsRef.current.length === 0 || now - lastSnapAt.current >= 1800)) {
      lastSnapAt.current = now;
      snapshotsRef.current = appendTimelapseSnapshot(snapshotsRef.current, nextDoc);
    }
    record(nextDoc, { layers: storedLayers(docState), snapshots: snapshotsRef.current });
    // docState changes with the selection too; layers/size/grid are what matter.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [layers, size, grid, record]);

  // Gentle Last Call nudges at 5 min and 1 min left during a running challenge.
  const nowClock = useNow(live?.challenge.status === "running" ? 2000 : 60_000);
  const nudged = useRef<{ five: boolean; one: boolean }>({ five: false, one: false });
  useEffect(() => {
    if (!live || live.challenge.status !== "running") return;
    const left = remainingMs(live.challenge, nowClock);
    if (left === null) return;
    if (left <= 60_000 && left > 0 && !nudged.current.one) {
      nudged.current.one = true;
      setToast("1 minute left — save and submit your pixel art!");
    } else if (left <= 5 * 60_000 && left > 60_000 && !nudged.current.five) {
      nudged.current.five = true;
      setToast("5 minutes left! Finish up your details.");
    }
  }, [live, nowClock]);

  // ---------------------------------------------------------- constraint
  const constraint = live?.constraint ?? null;
  const info = constraintInfo(constraint?.id);
  const announcementId = constraint?.announcementId ?? null;

  // One-hue default: the main hue of the drawing when the constraint arrived.
  const defaultHue = useMemo(() => (before ? dominantHue(docToGrid(before.doc)) : 265), [before]);
  const hueValue = hue && hue.announcementId === announcementId ? hue.value : defaultHue;
  const rules = useMemo(() => rulesFor(constraint?.id, { hue: hueValue, customColors: [] }), [constraint?.id, hueValue]);
  const restricted = rules.customAllowed ? null : rules.palette;
  const activePrimary = restricted && !restricted.includes(primary) ? restricted[0] : primary;
  const activeSecondary = restricted && !restricted.includes(secondary) ? restricted[Math.min(1, restricted.length - 1)] : secondary;
  const compliance = rules.compliance(grid);

  // ---------------------------------------------------------- guide & competition gating
  const competitionStarted = !!live && live.challenge.status !== "not-started";
  const activeCategory: CategoryId | null = competitionStarted ? category : null;

  const g = live?.guide;
  const guideActive = !!g?.active;
  if (guideActive !== wasGuideActive) {
    setWasGuideActive(guideActive);
    if (!guideActive && pausedGuide) setPausedGuide(null);
  }
  const guideDoc = pausedGuide ?? g?.doc ?? null;

  // Detect the animator's latest drawn colour & pixel positions during a live demo.
  const [prevGuideDoc, setPrevGuideDoc] = useState<PixelDoc | null>(null);
  const [latestDemoStroke, setLatestDemoStroke] = useState<DemoLatestStroke | null>(null);
  const liveGuideDoc = g?.active ? (g.doc ?? null) : null;
  if (liveGuideDoc !== prevGuideDoc) {
    setPrevGuideDoc(liveGuideDoc);
    if (!liveGuideDoc) {
      setLatestDemoStroke(null);
    } else if (prevGuideDoc) {
      const diff = diffLatestDemoStroke(prevGuideDoc, liveGuideDoc);
      if (diff) setLatestDemoStroke(diff);
    }
  }

  const guideLayer = useMemo(
    () =>
      g?.active && guideVisible && guideDoc
        ? { grid: docToGrid(guideDoc), size: guideDoc.size, color: g.color, opacity: g.opacity }
        : null,
    [g, guideVisible, guideDoc],
  );
  // Reference image on the left: during the challenge, and whenever the
  // speaker's demo is live (so it can be hidden or paused).
  const showReference = live?.challenge.status === "running" || !!g?.active;

  function pickDemoColor(hex: string) {
    const blocked = rules.check(hex, grid);
    if (blocked) {
      setToast(blocked);
      return;
    }
    setPrimary(hex);
    setToast(`Selected ${hex.toUpperCase()} from host's demo.`);
  }

  function matchHostTool(payload: HostMatchPayload) {
    editorSyncRef.current?.applyHostTool({
      tool: payload.tool,
      settings: payload.settings,
      symmetry: payload.symmetry,
      preset: payload.preset,
    });
    if (payload.primary && !rules.check(payload.primary, grid)) {
      setPrimary(payload.primary);
    }
    if (payload.secondary && !rules.check(payload.secondary, grid)) {
      setSecondary(payload.secondary);
    }
    setToast(payload.label ? `Matched host: ${payload.label}` : "Matched host's current setup!");
  }

  // ---------------------------------------------------------- actions
  /** New blank canvas at the chosen size (one undoable step). */
  function startFresh(to: CanvasSize) {
    doc.commit({ size: to, layers: [blankLayer(to, "Layer 1")], active: 0, selection: null });
    setSizeOpen(false);
    setToast(`New ${to}×${to} canvas. Changed your mind? Press Undo (Ctrl+Z).`);
  }

  function resizeTo(to: CanvasSize) {
    doc.commit(resizedState(doc.state, to));
    setSizeOpen(false);
    setToast(`Drawing resized to ${to}×${to}.`);
  }

  function applyFix() {
    if (!rules.fix) return;
    const fixed = rules.fix.apply(
      doc.layers.map((l) => l.grid),
      grid,
      activePrimary,
    );
    doc.commit((s) => ({ layers: s.layers.map((l, i) => ({ ...l, grid: fixed[i] })) }));
  }

  function exportPng() {
    downloadDataUrl(
      gridToPngDataUrl(grid, size, exportScale),
      `${safeFilename(`${pseudonym ?? "artist"}-${submission?.title ?? "pixel-lab"}`)}.png`,
    );
  }

  const announcementOpen = !!constraint && announcementId !== seenAnnouncement;

  return (
    <div className="grid-bg flex min-h-dvh flex-col lg:h-dvh">
      {/* ------------------------------------------------ top bar */}
      <header
        className="flex flex-wrap items-center gap-x-3 gap-y-1.5 border-b-4 border-ink bg-night-2 px-3 py-2 sm:gap-x-4 sm:gap-y-2 sm:px-4"
        style={{ paddingTop: "max(0.5rem, env(safe-area-inset-top))" }}
      >
        <div className="flex items-center gap-2 sm:gap-3">
          <N7gdLogo className="w-[46px] sm:w-[64px]" />
          <span className="hidden sm:inline-flex">
            <Wordmark size="sm" />
          </span>
        </div>
        <div className="order-3 flex w-full items-center gap-2 overflow-x-auto pb-0.5 text-sm sm:order-none sm:w-auto sm:flex-wrap sm:overflow-visible sm:pb-0">
          <span className="badge shrink-0" title="Pseudonym">
            <PixelIcon name="user" size={12} /> {pseudonym}
          </span>
          <span className="badge hidden shrink-0 !bg-night-3 !text-cream sm:inline-flex" title="Session ID">
            {participant.sessionCode}
          </span>
          {competitionStarted ? (
            category ? (
              <span
                className="badge shrink-0"
                style={{ background: KITS[category].accent, color: "#0b0820" }}
                title={brief.categoryLockedNote}
              >
                <PixelIcon name={KITS[category].icon} size={13} /> {brief.categories[category].name}
              </span>
            ) : (
              <button
                type="button"
                className="btn btn-sm shrink-0 !min-h-8 !bg-sun !text-ink"
                onClick={() => {
                  setWizardDemoDoc(null);
                  setCategoryPromptOpen(true);
                }}
              >
                <PixelIcon name="star" size={13} /> Choose category
              </button>
            )
          ) : (
            <span className="badge shrink-0 !bg-night-3 !text-cyan" title="Categories stay hidden until the challenge starts">
              Demo &amp; warm-up
            </span>
          )}
          <button
            type="button"
            className="badge shrink-0 cursor-pointer !bg-cyan hover:-translate-y-px"
            onClick={() => setSizeOpen(true)}
            title="Canvas size — click to change"
            aria-label={`Canvas ${size} by ${size}. Change canvas size`}
          >
            <PixelIcon name="grid" size={12} /> {size}×{size}
          </button>
        </div>
        <div className="ml-auto flex flex-wrap items-center gap-1.5 sm:gap-2">
          {live && <ChallengeTimer challenge={live.challenge} />}
          <span
            className={`badge ${STATUS_STYLE[status]}`}
            role="status"
            aria-live="polite"
            title="Saved immediately on this device · Cloud backup every 12 minutes"
          >
            {STATUS_LABEL[status]}
          </span>
          <button
            type="button"
            className="btn btn-sm btn-ghost"
            onClick={() => setBriefOpen(true)}
            title="Challenge brief (EN / FR / AR)"
          >
            <PixelIcon name="list" size={14} /> {brief.headerButton}
          </button>
          {savedDemo && (
            <button
              type="button"
              className="btn btn-sm btn-ghost"
              onClick={() => setDemoModalOpen(true)}
              title="View, download, or restore your saved warm-up demo art"
            >
              <PixelIcon name="gallery" size={14} /> {brief.demoArchive.headerButton}
            </button>
          )}
          {live?.galleryOpen && (
            <Link href="/gallery" className="btn btn-sm btn-ghost">
              <PixelIcon name="gallery" size={16} /> Gallery
            </Link>
          )}
          <button
            type="button"
            className="btn btn-sm btn-magenta"
            onClick={() => {
              if (!category && (competitionStarted || live?.submissionsOpen)) {
                setWizardDemoDoc(null);
                setCategoryPromptOpen(true);
                setToast("Choose your category first before submitting.");
                return;
              }
              setSubmitSnapshots([...snapshotsRef.current]);
              setSubmitOpen(true);
            }}
          >
            <PixelIcon name="send" size={16} /> {submission ? "Submitted" : "Submit"}
          </button>
          <button
            type="button"
            className="btn btn-sm btn-ghost !px-2"
            onClick={() => setConfirmSignOut(true)}
            aria-label="Sign out"
            title="Sign out"
          >
            <PixelIcon name="logout" size={16} />
          </button>
        </div>
      </header>

      {/* ------------------------------------------------ announcement from the team */}
      {live?.announcement && live.announcement.id !== dismissedAnnouncement && (
        <div
          role="status"
          className="flex items-center gap-3 border-b-4 border-ink bg-sun px-3 py-2 text-ink sm:px-4"
        >
          <PixelIcon name="bolt" size={18} />
          <p className="min-w-0 flex-1 text-sm font-semibold">
            <span className="font-pixel mr-2">Message from the team:</span>
            {live.announcement.text}
          </p>
          <button
            type="button"
            className="btn btn-sm shrink-0 !min-h-8"
            onClick={() => setDismissedAnnouncement(live.announcement!.id)}
            aria-label="Dismiss the message"
          >
            OK
          </button>
        </div>
      )}

      {/* ------------------------------------------------ maintenance (set by the administrator) */}
      {live?.maintenance.on && (
        <div className="fixed inset-0 z-40 grid place-items-center bg-[#0b0820]/85 p-4" role="alertdialog" aria-labelledby="pause-title">
          <div className="panel pop-in w-full max-w-md text-center">
            <div className="panel-header justify-center">
              <PixelIcon name="pause" size={16} />
              <h2 id="pause-title">Studio paused</h2>
            </div>
            <div className="space-y-3 p-5">
              <p className="text-lg leading-relaxed">{live.maintenance.message}</p>
              <p className="text-sm text-muted">Your work is saved. This screen disappears by itself when the studio reopens.</p>
            </div>
          </div>
        </div>
      )}

      {/* ------------------------------------------------ editor */}
      <main className="flex min-h-0 flex-1 p-2 sm:p-3">
        <Editor
          doc={doc}
          primary={activePrimary}
          secondary={activeSecondary}
          onPrimary={setPrimary}
          onSecondary={setSecondary}
          restrictedPalette={restricted}
          canUse={rules.check}
          forceSymmetry={rules.forceMirror}
          guide={guideLayer}
          onMessage={setToast}
          category={activeCategory}
          hostTool={g?.active ? (g.telemetry?.current.tool ?? null) : null}
          canvasOverlay={
            g?.active && g.telemetry ? (
              <HostToolCanvasBadge telemetry={g.telemetry} onMatchHost={matchHostTool} />
            ) : null
          }
          syncRef={editorSyncRef}
          notice={
            g?.active || info ? (
              <div className="space-y-1.5">
                {g?.active && (
                  <DemoLiveBanner
                    doc={guideDoc}
                    telemetry={g.telemetry}
                    latest={latestDemoStroke}
                    guideVisible={guideVisible}
                    onToggleGuide={() => setGuideVisible((v) => !v)}
                    onPickColor={pickDemoColor}
                    onMatchHost={matchHostTool}
                    onOpenInspector={(initialTab = "order") => {
                      setDemoInspectorTab(initialTab);
                      setDemoInspectorOpen(true);
                    }}
                  />
                )}
                {info && (
                  <div
                    dir={brief.dir}
                    lang={briefLocale}
                    className="flex flex-wrap items-center gap-x-3 gap-y-2 border-[3px] border-ink bg-magenta px-3 py-2 text-ink shadow-[4px_4px_0_#0b0820]"
                  >
                    <PixelIcon name="bolt" size={20} />
                    <div className="min-w-0 flex-1">
                      <p className="font-pixel font-bold">
                        {brief.constraintLivePrefix} {brief.constraints[info.id].name}
                      </p>
                      <p className="text-sm">{brief.constraints[info.id].instruction}</p>
                      {compliance && <p className="mt-0.5 text-sm font-semibold">⚠ {compliance}</p>}
                    </div>
                    <BriefLanguageSwitcher locale={briefLocale} onChange={setBriefLocale} compact />
                    {rules.fix && (
                      <button type="button" className="btn btn-sm" onClick={applyFix}>
                        {rules.fix.label}
                      </button>
                    )}
                  </div>
                )}
              </div>
            ) : null
          }
          colorExtras={
            <>
              {rules.control === "hue" && (
                <div className="mt-3">
                  <label htmlFor="hue" className="label text-sm">
                    Your hue
                  </label>
                  <input
                    id="hue"
                    type="range"
                    min={0}
                    max={359}
                    value={hueValue}
                    onChange={(e) => {
                      const value = Number(e.target.value);
                      setHue({ announcementId: announcementId!, value });
                      setPrimary(hueShades(value)[3]);
                      setSecondary(hueShades(value)[1]);
                    }}
                    className="w-full accent-magenta"
                    style={{ background: "linear-gradient(90deg,#f33,#fd3,#3f6,#3ff,#36f,#f3f,#f33)" }}
                  />
                </div>
              )}
              {rules.control === "silhouette" && (
                <p className="mt-3 text-xs text-lilac">Pick one colour; transparency is your second &quot;colour&quot;.</p>
              )}
            </>
          }
          reference={
            showReference ? (
              <div className="space-y-2">
                {guideDoc || g?.telemetry ? (
                  <DemoLearningPanel
                    doc={guideDoc}
                    telemetry={g?.telemetry}
                    latest={latestDemoStroke}
                    onPickColor={pickDemoColor}
                    onMatchHost={matchHostTool}
                    compact
                    surface="dark"
                  />
                ) : (
                  <p className="border-2 border-dashed border-night-3 p-3 text-center text-xs text-lilac">
                    The host hasn&apos;t shared a demo yet.
                  </p>
                )}
                <p className="text-[0.7rem] text-lilac">
                  Host&apos;s demo{g?.active ? " — follow every tool, colour & position in learning order" : ""}.
                </p>
                {g?.active && (
                  <div className="grid grid-cols-2 gap-1.5">
                    <button type="button" className="btn btn-sm btn-ghost !text-xs" onClick={() => setGuideVisible((v) => !v)}>
                      <PixelIcon name={guideVisible ? "eyeOff" : "eye"} size={12} />
                      {guideVisible ? "Hide on canvas" : "Show on canvas"}
                    </button>
                    <button
                      type="button"
                      className="btn btn-sm btn-ghost !text-xs"
                      onClick={() => setPausedGuide((p) => (p ? null : (g?.doc ?? emptyDoc(size))))}
                    >
                      <PixelIcon name={pausedGuide ? "play" : "pause"} size={12} />
                      {pausedGuide ? "Resume" : "Pause"}
                    </button>
                  </div>
                )}
              </div>
            ) : null
          }
          pageControls={
            <>
              <select
                aria-label="Export scale"
                className="input !min-h-10 !w-auto !py-0 !pl-1.5 text-base lg:!min-h-8 lg:text-xs"
                value={exportScale}
                onChange={(e) => setExportScale(Number(e.target.value))}
              >
                {[1, 8, 16, 32].map((s) => (
                  <option key={s} value={s}>
                    ×{s} ({size * s}px)
                  </option>
                ))}
              </select>
              <button
                type="button"
                className="flex min-h-10 shrink-0 items-center gap-1 border-2 border-ink bg-cream px-2 text-xs font-semibold text-ink disabled:opacity-40 lg:min-h-8"
                onClick={exportPng}
                disabled={isEmptyGrid(grid)}
              >
                <PixelIcon name="download" size={13} /> PNG
              </button>
              <button
                type="button"
                className="flex min-h-10 shrink-0 items-center gap-1 border-2 border-ink bg-cyan px-2 text-xs font-semibold text-ink disabled:opacity-40 lg:min-h-8"
                onClick={() => {
                  void downloadCollectorCard({
                    doc: gridToDoc(grid, size),
                    title: submission?.title ?? "My Pixel Art",
                    pseudonym: pseudonym ?? "Artist",
                    category: activeCategory,
                    number: submission?.number ?? null,
                    constraintName: info?.name ?? null,
                  });
                  setToast("Collector Card PNG downloaded!");
                }}
                disabled={isEmptyGrid(grid)}
                title="Download a shareable 1080×1350 N7GD Collector Card"
              >
                <PixelIcon name="star" size={13} /> Card
              </button>
            </>
          }
          menuExtras={{
            edit: [
              "separator",
              {
                label: "Clear everything",
                icon: "trash",
                danger: true,
                disabled: isEmptyGrid(grid),
                onSelect: () => doc.commit((s) => ({ layers: s.layers.map((l) => ({ ...l, grid: emptyGrid(s.size) })), selection: null })),
              },
            ],
            image: [{ label: "Canvas size…", icon: "grid", onSelect: () => setSizeOpen(true) }],
          }}
        />
      </main>

      {/* ------------------------------------------------ dialogs */}
      <Modal
        open={announcementOpen}
        onClose={() => setSeenAnnouncement(announcementId)}
        title={brief.constraintModalTitle}
        icon="bolt"
        tone="magenta"
        dir={brief.dir}
        lang={briefLocale}
      >
        {info && (
          <div dir={brief.dir} lang={briefLocale} className="space-y-4">
            <div className="flex justify-center">
              <BriefLanguageSwitcher locale={briefLocale} onChange={setBriefLocale} />
            </div>
            <p className="pixel-title text-center text-4xl">{brief.constraints[info.id].name}</p>
            <p className="text-center text-lg leading-relaxed">{brief.constraints[info.id].instruction}</p>
            <p className="border-2 border-dashed border-ink bg-cream-2 p-3 text-sm leading-relaxed">
              {brief.constraintAdaptNote}
              {info.kind === "creative" ? ` ${brief.constraintCreativeNote}` : ""}
            </p>
            <button type="button" className="btn btn-primary w-full" onClick={() => setSeenAnnouncement(announcementId)} autoFocus>
              {brief.constraintAccepted}
            </button>
          </div>
        )}
      </Modal>

      <ChallengeBriefModal
        open={briefOpen}
        onClose={() => setBriefOpen(false)}
        durationMin={live?.challenge.durationMin ?? 40}
        competitionStarted={competitionStarted}
        currentCategory={activeCategory}
        activeConstraintId={constraint?.id ?? null}
      />

      <SubmitDialog
        open={submitOpen}
        onClose={() => setSubmitOpen(false)}
        participant={{ ...participant, pseudonym, category: activeCategory }}
        grid={grid}
        size={size}
        snapshots={submitSnapshots}
        before={before && announcementId === before.announcementId && before.doc.data.some((k) => k > 0) ? before.doc : null}
        constraintName={info?.name ?? null}
        compliance={compliance}
        submissionsOpen={!!live?.submissionsOpen}
        submission={submission}
        onSubmitted={(s) => setSubmission(s)}
        onUnauthorized={onUnauthorized}
      />

      <Modal open={confirmSignOut} onClose={() => setConfirmSignOut(false)} title="Sign out?" icon="logout">
        <p className="mb-4 leading-relaxed">Your work is saved. You can come back on any device with your phone number.</p>
        <div className="flex justify-end gap-3">
          <button type="button" className="btn" onClick={() => setConfirmSignOut(false)}>
            Stay
          </button>
          <button
            type="button"
            className="btn btn-danger"
            onClick={async () => {
              await signOut();
              forgetSyncedLocalDraft(participant.id);
              router.replace("/");
            }}
          >
            Sign out
          </button>
        </div>
      </Modal>

      <CanvasSizeDialog
        open={sizeOpen}
        onClose={() => setSizeOpen(false)}
        size={size}
        hasWork={!isEmptyGrid(grid) || doc.layers.length > 1}
        onStartFresh={startFresh}
        onResize={resizeTo}
      />

      <CompetitionCategoryModal
        open={categoryPromptOpen || (live?.challenge.status === "running" && !category)}
        required={live?.challenge.status === "running" && !category}
        onClose={() => {
          setCategoryPromptOpen(false);
          if (live?.challenge.status === "running" && category) {
            markChallengeWizardSeen(participant.id, live.challenge.startedAt);
          }
        }}
        enabled={live?.categories}
        currentSize={size}
        demoDoc={wizardDemoDoc ?? (live?.challenge.status === "running" && !category && !isEmptyGrid(grid) ? gridToDoc(grid, size) : null)}
        pseudonym={pseudonym ?? "Artist"}
        onClearCanvas={() => {
          if (!isEmptyGrid(grid)) {
            const archived: SavedDemoArt = {
              doc: gridToDoc(grid, size),
              layers: storedLayers(doc.state),
              savedAt: Date.now(),
              challengeStartedAt: live?.challenge.startedAt ?? null,
            };
            writeSavedDemoArt(participant.id, archived);
            setSavedDemo(archived);
          }
          doc.commit({ size, layers: [blankLayer(size, "Layer 1")], active: 0, selection: null });
          snapshotsRef.current = [];
          setBefore(null);
        }}
        onComplete={(picked, chosenSize) => {
          setCategory(picked);
          setCategoryPromptOpen(false);
          setWizardDemoDoc(null);
          if (live?.challenge.status === "running") {
            markChallengeWizardSeen(participant.id, live.challenge.startedAt);
          }
          if (chosenSize !== size) {
            doc.commit({ size: chosenSize, layers: [blankLayer(chosenSize, "Layer 1")], active: 0, selection: null });
          }
          setToast(`Category: ${KITS[picked].title.replace(" kit", "")} unlocked! Good luck!`);
        }}
      />

      <DemoArtModal
        open={demoModalOpen}
        onClose={() => setDemoModalOpen(false)}
        demo={savedDemo}
        pseudonym={pseudonym ?? "Artist"}
        onRestore={(demo) => {
          doc.commit(docStateFrom(demo.doc.size, docToGrid(demo.doc), demo.layers));
        }}
        onMessage={setToast}
      />

      <Modal
        open={demoInspectorOpen && (!!guideDoc || !!g?.telemetry)}
        onClose={() => setDemoInspectorOpen(false)}
        title="Host demo · Learning order & positions"
        icon="list"
        tone="cyan"
        wide
      >
        {(guideDoc || g?.telemetry) && (
          <DemoLearningPanel
            key={demoInspectorTab}
            doc={guideDoc}
            telemetry={g?.telemetry}
            latest={latestDemoStroke}
            initialTab={demoInspectorTab}
            onPickColor={(hex) => {
              pickDemoColor(hex);
            }}
            onMatchHost={(payload) => {
              matchHostTool(payload);
              setDemoInspectorOpen(false);
            }}
            surface="light"
          />
        )}
      </Modal>

      <Toast message={toast} onDone={() => setToast(null)} />
    </div>
  );
}
