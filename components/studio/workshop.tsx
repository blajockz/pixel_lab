"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { getMe, signOut, type Me } from "@/lib/api";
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
import { Editor } from "../editor/editor";
import { blankLayer, docStateFrom, resizedState, storedLayers, useDocument } from "../editor/use-document";
import { N7gdLogo } from "../n7gd-logo";
import { PixelIcon } from "../pixel-icon";
import { Wordmark } from "../scene-shell";
import { ChallengeTimer, Modal, Toast } from "../ui";
import { CanvasSizeDialog } from "./canvas-size-dialog";
import { CompetitionCategoryModal } from "./category-picker-modal";
import { CategoryTabs } from "./category-tabs";
import { DemoColorInspector, DemoLiveBanner } from "./demo-color-guide";
import { clearLocalDraft, forgetSyncedLocalDraft, readLocalDraft, writeLocalDraft } from "./local-draft";
import { SubmitDialog } from "./submit-dialog";
import { STATUS_LABEL, useAutosave, type SaveStatus } from "./use-autosave";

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
  saving: "!bg-cream",
  saved: "!bg-success",
  offline: "!bg-sun",
};

export function Workshop({ me, onUnauthorized }: { me: Me; onUnauthorized: () => void }) {
  const router = useRouter();
  const participant = me.participant;
  // Category stays null during warm-up/demo and is selected automatically once the competition starts.
  const [category, setCategory] = useState<CategoryId | null>(participant.category);
  const [categoryPromptDismissed, setCategoryPromptDismissed] = useState(false);
  const [categoryPromptOpen, setCategoryPromptOpen] = useState(false);
  const [wasCompetitionStarted, setWasCompetitionStarted] = useState(false);
  const [demoInspectorOpen, setDemoInspectorOpen] = useState(false);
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
  useEffect(() => {
    latestDoc.current = gridToDoc(grid, size);
  }, [grid, size]);
  const live = useLiveState((s) => {
    const id = s.constraint?.announcementId;
    if (!id || beforeId.current === id) return;
    beforeId.current = id;
    const snapshot = { doc: latestDoc.current, announcementId: id };
    setBefore(snapshot);
    record(snapshot.doc, { before: snapshot, immediate: true });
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
  const [dismissedAnnouncement, setDismissedAnnouncement] = useState<string | null>(null);

  // Immediately kick out if the admin blocks or signs out this participant,
  // and clear local canvas if the admin cleared their draft.
  const liveVersion = live?.version;
  useEffect(() => {
    if (liveVersion === undefined) return;
    let cancelled = false;
    getMe().then(
      (m) => {
        if (cancelled) return;
        if (!m) {
          onUnauthorized();
          return;
        }
        if (m.participant.category !== undefined) {
          setCategory((cur) => (m.participant.category !== cur ? m.participant.category : cur));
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
  }, [liveVersion, onUnauthorized, participant.id]);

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
  if (competitionStarted !== wasCompetitionStarted) {
    setWasCompetitionStarted(competitionStarted);
    if (competitionStarted && !category) {
      setCategoryPromptDismissed(false);
    }
  }
  const activeCategory: CategoryId | null = competitionStarted ? category : null;
  const showCategoryModal = categoryPromptOpen || (competitionStarted && !category && !categoryPromptDismissed);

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
    setToast(`Selected ${hex.toUpperCase()} from animator's demo.`);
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
      `${safeFilename(`${participant.pseudonym}-${submission?.title ?? "pixel-lab"}`)}.png`,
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
            <PixelIcon name="user" size={12} /> {participant.pseudonym}
          </span>
          <span className="badge hidden shrink-0 !bg-night-3 !text-cream sm:inline-flex" title="Session ID">
            {participant.sessionCode}
          </span>
          {competitionStarted ? (
            category ? (
              <CategoryTabs
                value={category}
                onChange={setCategory}
                onMessage={setToast}
                submitted={!!submission}
                enabled={live?.categories}
              />
            ) : (
              <button
                type="button"
                className="btn btn-sm shrink-0 !min-h-8 !bg-sun !text-ink"
                onClick={() => setCategoryPromptOpen(true)}
              >
                <PixelIcon name="star" size={13} /> Choose category
              </button>
            )
          ) : (
            <span className="badge shrink-0 !bg-night-3 !text-cyan" title="Categories unlock automatically when the competition starts">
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
          <span className={`badge ${STATUS_STYLE[status]}`} role="status" aria-live="polite">
            {STATUS_LABEL[status]}
          </span>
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
          notice={
            g?.active || info ? (
              <div className="space-y-1.5">
                {g?.active && (
                  <DemoLiveBanner
                    doc={guideDoc}
                    latest={latestDemoStroke}
                    guideVisible={guideVisible}
                    onToggleGuide={() => setGuideVisible((v) => !v)}
                    onPickColor={pickDemoColor}
                    onOpenInspector={() => setDemoInspectorOpen(true)}
                  />
                )}
                {info && (
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-2 border-[3px] border-ink bg-magenta px-3 py-2 text-ink shadow-[4px_4px_0_#0b0820]">
                    <PixelIcon name="bolt" size={20} />
                    <div className="min-w-0 flex-1">
                      <p className="font-pixel font-bold">Constraint: {info.name}</p>
                      <p className="text-sm">{info.instruction}</p>
                      {compliance && <p className="mt-0.5 text-sm font-semibold">⚠ {compliance}</p>}
                    </div>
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
                {guideDoc ? (
                  <DemoColorInspector
                    doc={guideDoc}
                    latest={latestDemoStroke}
                    onPickColor={pickDemoColor}
                    compact
                    surface="dark"
                  />
                ) : (
                  <p className="border-2 border-dashed border-night-3 p-3 text-center text-xs text-lilac">
                    The animator hasn&apos;t shared a demo yet.
                  </p>
                )}
                <p className="text-[0.7rem] text-lilac">
                  Animator&apos;s demo{g?.active ? " — tap any colour or pixel to see its code & position and use it" : ""}.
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
                    pseudonym: participant.pseudonym ?? "Artist",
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
      <Modal open={announcementOpen} onClose={() => setSeenAnnouncement(announcementId)} title="Surprise constraint!" icon="bolt" tone="magenta">
        {info && (
          <div className="space-y-4">
            <p className="pixel-title text-center text-4xl">{info.name}</p>
            <p className="text-center text-lg leading-relaxed">{info.instruction}</p>
            <p className="border-2 border-dashed border-ink bg-cream-2 p-3 text-sm">
              Don&apos;t start over: adapt your drawing. A copy of your work <strong>before the constraint</strong> has been saved for
              the before/after comparison.
              {info.kind === "creative" ? " This is a creative instruction: no tool is locked." : ""}
            </p>
            <button type="button" className="btn btn-primary w-full" onClick={() => setSeenAnnouncement(announcementId)} autoFocus>
              Challenge accepted
            </button>
          </div>
        )}
      </Modal>

      <SubmitDialog
        open={submitOpen}
        onClose={() => setSubmitOpen(false)}
        participant={{ ...participant, category: activeCategory }}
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
        open={showCategoryModal}
        onClose={() => {
          setCategoryPromptOpen(false);
          setCategoryPromptDismissed(true);
        }}
        enabled={live?.categories}
        hasWarmupWork={!isEmptyGrid(grid)}
        onPicked={(picked, wantFresh) => {
          setCategory(picked);
          setCategoryPromptOpen(false);
          setCategoryPromptDismissed(true);
          if (wantFresh) {
            doc.commit({ size, layers: [blankLayer(size, "Layer 1")], active: 0, selection: null });
          }
          setToast(`Category: ${KITS[picked].title.replace(" kit", "")} unlocked! Good luck!`);
        }}
      />

      <Modal
        open={demoInspectorOpen && !!guideDoc}
        onClose={() => setDemoInspectorOpen(false)}
        title="Animator demo · Colours & positions"
        icon="picker"
        tone="cyan"
        wide
      >
        {guideDoc && (
          <DemoColorInspector
            doc={guideDoc}
            latest={latestDemoStroke}
            onPickColor={(hex) => {
              pickDemoColor(hex);
            }}
            surface="light"
          />
        )}
      </Modal>

      <Toast message={toast} onDone={() => setToast(null)} />
    </div>
  );
}
