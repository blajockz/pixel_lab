"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ApiError, getGallery, getMe, getTeamRole, vote } from "@/lib/api";
import { CATEGORIES, categoryName, constraintInfo } from "@/lib/catalog";
import { downloadCollectorCard } from "@/lib/collector-card";
import { shuffleForVoter } from "@/lib/gallery-order";
import { useLiveState } from "@/lib/use-live";
import type { CategoryId, GalleryEntry, GalleryResponse } from "@/lib/types";
import { Artwork } from "./artwork";
import { N7gdLogo } from "./n7gd-logo";
import { PixelIcon } from "./pixel-icon";
import { PodiumCeremony } from "./podium-ceremony";
import { Wordmark } from "./scene-shell";
import { TimelapsePlayer } from "./timelapse-player";
import { Modal, Toast } from "./ui";

const AWARD_LABELS = {
  bestPixelArt: "Best pixel art",
  mostCreative: "Most creative",
  publicPrize: "Public prize",
} as const;

function awardsFor(id: string, g: GalleryResponse): string[] {
  const list: string[] = [];
  if (g.awards.bestPixelArt === id) list.push(AWARD_LABELS.bestPixelArt);
  if (g.awards.mostCreative === id) list.push(AWARD_LABELS.mostCreative);
  if (g.awards.revealed && g.awards.publicPrize.includes(id)) list.push(AWARD_LABELS.publicPrize);
  return list;
}

function Card({
  entry,
  gallery,
  projector,
  canVote,
  onVote,
  voting,
  onInspect,
}: {
  entry: GalleryEntry;
  gallery: GalleryResponse;
  projector: boolean;
  canVote: boolean;
  onVote: (id: string) => void;
  voting: boolean;
  onInspect: (entry: GalleryEntry) => void;
}) {
  const [showBefore, setShowBefore] = useState(false);
  const awards = gallery.awards.revealed ? awardsFor(entry.id, gallery) : [];
  const isMyVote = gallery.myVote === entry.id;
  const constraint = constraintInfo(entry.constraintId);
  const hasTimelapse = !!entry.doc.timelapse && entry.doc.timelapse.length > 1;

  return (
    <article
      className={`panel relative flex flex-col ${awards.length ? "!border-sun" : ""} ${isMyVote ? "outline-4 outline-cyan" : ""}`}
      aria-labelledby={`art-${entry.id}`}
    >
      <span className="font-pixel absolute -left-1 -top-1 z-10 border-[3px] border-ink bg-violet px-2 py-0.5 text-lg font-bold text-white">
        #{entry.number}
      </span>
      {awards.length > 0 && (
        <div className="absolute -right-1 -top-1 z-10 flex flex-col items-end gap-1">
          {awards.map((a) => (
            <span key={a} className="badge !bg-sun">
              <PixelIcon name="star" size={12} /> {a}
            </span>
          ))}
        </div>
      )}
      <button
        type="button"
        className="block p-3 pb-0 text-left focus-visible:outline-3 focus-visible:outline-cyan"
        onClick={() => onInspect(entry)}
        title={hasTimelapse ? "Open spotlight & stroke time-lapse replay" : "Open spotlight & collector card"}
      >
        <Artwork
          doc={showBefore && entry.before ? entry.before : entry.doc}
          label={`${entry.title} by ${entry.pseudonym}${showBefore ? ", before the constraint" : ""}`}
        />
      </button>
      <div className="flex flex-1 flex-col gap-2 p-3">
        <div>
          <h3 id={`art-${entry.id}`} className={`font-pixel font-bold leading-tight ${projector ? "text-2xl" : "text-lg"}`}>
            {entry.title}
          </h3>
          <p className="text-sm">
            by <strong>{entry.pseudonym}</strong> · {categoryName(entry.category)}
          </p>
          {constraint && <p className="text-xs text-muted">Constraint: {constraint.name}</p>}
        </div>
        <div className="mt-auto flex flex-wrap gap-2">
          {entry.before && (
            <button
              type="button"
              className="btn btn-sm flex-1"
              aria-pressed={showBefore}
              onClick={() => setShowBefore((b) => !b)}
            >
              {showBefore ? "Show after" : "Show before"}
            </button>
          )}
          {!projector && (
            <button
              type="button"
              className="btn btn-sm btn-ghost"
              onClick={() => onInspect(entry)}
              title={hasTimelapse ? "Watch stroke time-lapse or save Collector Card" : "Save N7GD Collector Card"}
            >
              <PixelIcon name={hasTimelapse ? "play" : "download"} size={13} /> {hasTimelapse ? "Replay" : "Card"}
            </button>
          )}
          {!projector && canVote && gallery.votingOpen && (
            <button
              type="button"
              className={`btn btn-sm flex-1 ${isMyVote ? "btn-cyan" : "btn-magenta"}`}
              aria-pressed={isMyVote}
              disabled={entry.mine || voting}
              onClick={() => !isMyVote && onVote(entry.id)}
            >
              <PixelIcon name={isMyVote ? "check" : "heart"} size={14} />
              {entry.mine ? "Your artwork" : isMyVote ? "Your vote" : "Vote"}
            </button>
          )}
        </div>
      </div>
    </article>
  );
}

export function Gallery() {
  const router = useRouter();
  const live = useLiveState();
  const [organizer, setOrganizer] = useState(false);
  const [hasParticipant, setHasParticipant] = useState(false);
  const [voterSeed, setVoterSeed] = useState("pixel-lab");
  const [allowed, setAllowed] = useState<boolean | null>(null);
  const [gallery, setGallery] = useState<GalleryResponse | null>(null);
  const [closed, setClosed] = useState(false);
  const [filter, setFilter] = useState<CategoryId | "all">("all");
  const [projector, setProjector] = useState(false);
  const [voting, setVoting] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [ceremonyOpen, setCeremonyOpen] = useState(false);
  const [inspecting, setInspecting] = useState<GalleryEntry | null>(null);
  const [hostShuffle, setHostShuffle] = useState(false);

  useEffect(() => {
    Promise.all([getTeamRole(), getMe().catch(() => null)]).then(([role, me]) => {
      const org = role !== null;
      setOrganizer(org);
      setHasParticipant(!!me);
      if (me?.participant.id) {
        setVoterSeed(me.participant.id);
      } else {
        try {
          const existing = sessionStorage.getItem("pixellab:voter-seed");
          if (existing) setVoterSeed(existing);
          else {
            const fresh = `guest-${Math.random().toString(36).slice(2, 10)}`;
            sessionStorage.setItem("pixellab:voter-seed", fresh);
            setVoterSeed(fresh);
          }
        } catch {
          // Ignore sessionStorage failures in private browsing.
        }
      }
      if (!me && !org) router.replace("/access");
      else setAllowed(true);
    });
  }, [router]);

  useEffect(() => {
    const onFs = () => {
      if (!document.fullscreenElement) setProjector(false);
    };
    document.addEventListener("fullscreenchange", onFs);
    return () => document.removeEventListener("fullscreenchange", onFs);
  }, []);

  const [reloads, setReloads] = useState(0);
  const lastGalleryFetch = useRef(0);
  const galleryTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const fetchGallery = useCallback(
    (cancelledRef: { current: boolean }) => {
      lastGalleryFetch.current = Date.now();
      getGallery(organizer).then(
        (g) => {
          if (cancelledRef.current) return;
          setClosed(false);
          setGallery(g);
        },
        (err) => {
          if (cancelledRef.current) return;
          if (err instanceof ApiError && err.status === 401) {
            router.replace("/access");
            return;
          }
          if (err instanceof ApiError && err.status === 409) {
            setClosed(true);
            setGallery(null);
          }
        },
      );
    },
    [organizer, router],
  );

  // Reload immediately on meaningful gallery/voting/awards phase transitions or own vote.
  const galleryOpen = live?.galleryOpen;
  const votingOpen = live?.votingOpen;
  const awardsKey = live ? `${live.awards.revealed}:${live.awards.bestPixelArt ?? ""}:${live.awards.mostCreative ?? ""}` : "";
  useEffect(() => {
    if (!allowed) return;
    const cancelledRef = { current: false };
    fetchGallery(cancelledRef);
    return () => {
      cancelledRef.current = true;
    };
  }, [allowed, organizer, reloads, galleryOpen, votingOpen, awardsKey, fetchGallery]);

  // For other version bumps (e.g. new submissions or others voting), throttle
  // reloads to at most once every 15 s (10 s for organizers) with jitter so a
  // room of voters does not storm GET /api/gallery on every single vote.
  const version = live?.version;
  useEffect(() => {
    if (!allowed || version === undefined) return;
    if (lastGalleryFetch.current === 0) return;
    const cancelledRef = { current: false };
    const minGap = organizer ? 10_000 : 15_000;
    const elapsed = Date.now() - lastGalleryFetch.current;
    const delay = elapsed >= minGap ? Math.floor(Math.random() * 2_000) : minGap - elapsed + Math.floor(Math.random() * 2_000);
    if (galleryTimer.current) clearTimeout(galleryTimer.current);
    galleryTimer.current = setTimeout(() => {
      galleryTimer.current = null;
      if (!cancelledRef.current && !document.hidden) fetchGallery(cancelledRef);
    }, delay);
    return () => {
      cancelledRef.current = true;
      if (galleryTimer.current) {
        clearTimeout(galleryTimer.current);
        galleryTimer.current = null;
      }
    };
  }, [allowed, version, organizer, fetchGallery]);

  async function onVote(id: string) {
    setVoting(true);
    try {
      await vote(id);
      setToast("Vote saved! You can change it while voting is open.");
      setReloads((n) => n + 1);
    } catch (err) {
      setToast(err instanceof Error ? err.message : "Vote failed.");
    } finally {
      setVoting(false);
    }
  }

  useEffect(() => {
    const onFs = () => {
      if (!document.fullscreenElement) setProjector(false);
    };
    document.addEventListener("fullscreenchange", onFs);
    return () => document.removeEventListener("fullscreenchange", onFs);
  }, []);

  function toggleProjector() {
    const next = !projector;
    setProjector(next);
    const el = document.documentElement;
    if (next) {
      if (typeof el.requestFullscreen === "function") {
        el.requestFullscreen().catch(() => {});
      }
    } else if (document.fullscreenElement && typeof document.exitFullscreen === "function") {
      document.exitFullscreen().catch(() => {});
    }
  }

  // Fair voting order: automatically shuffle for voters while voting is open (deterministic per voter).
  const isShuffled = !!gallery && (!organizer ? gallery.votingOpen && !gallery.awards.revealed : hostShuffle);
  const entries = useMemo(() => {
    const filtered = gallery?.entries.filter((e) => filter === "all" || e.category === filter) ?? [];
    return isShuffled ? shuffleForVoter(filtered, voterSeed) : filtered;
  }, [gallery, filter, isShuffled, voterSeed]);

  const canLaunchCeremony =
    !!gallery &&
    gallery.entries.length > 0 &&
    (gallery.awards.revealed || organizer);
  const open = organizer || live?.galleryOpen;
  const canVote = hasParticipant;

  return (
    <div className="grid-bg min-h-dvh">
      <header
        className="flex flex-wrap items-center gap-3 border-b-4 border-ink bg-night-2 px-4 py-2"
        style={{ paddingTop: "max(0.5rem, env(safe-area-inset-top))" }}
      >
        <N7gdLogo className="w-[64px]" />
        <Wordmark size="sm" />
        <h1 className="font-pixel ml-1 text-xl text-cyan">Gallery</h1>
        <div className="ml-auto flex flex-wrap items-center gap-2">
          {gallery?.votingOpen && <span className="badge !bg-magenta">Voting open</span>}
          {canLaunchCeremony && (
            <button type="button" className="btn btn-sm !bg-sun !text-ink" onClick={() => setCeremonyOpen(true)}>
              <PixelIcon name="star" size={14} /> Podium Ceremony
            </button>
          )}
          <button type="button" className="btn btn-sm btn-ghost" aria-pressed={projector} onClick={toggleProjector}>
            <PixelIcon name="fit" size={14} /> {projector ? "Exit projector" : "Projector mode"}
          </button>
          {organizer && (
            <Link href="/projector" target="_blank" className="btn btn-sm btn-cyan">
              <PixelIcon name="clock" size={14} /> Live screen
            </Link>
          )}
          {!organizer && (
            <Link href="/studio" className="btn btn-sm">
              <PixelIcon name="pencil" size={14} /> My canvas
            </Link>
          )}
          {organizer && (
            <Link href="/organizer" className="btn btn-sm">
              Organizer panel
            </Link>
          )}
        </div>
      </header>

      <main className="mx-auto max-w-[110rem] p-4 sm:p-6">
        {live?.maintenance.on && !organizer ? (
          <div className="panel mx-auto mt-10 max-w-md p-6 text-center">
            <p className="font-pixel mb-3 text-2xl">Gallery paused</p>
            <p>{live.maintenance.message}</p>
          </div>
        ) : !open || closed ? (
          <div className="panel mx-auto mt-10 max-w-md p-6 text-center">
            <p className="font-pixel blink mb-3 text-2xl">Gallery opens soon</p>
            <p className="mb-5">The team will open it once submissions are closed. This page updates by itself.</p>
            <Link href="/studio" className="btn btn-primary">
              Back to my canvas
            </Link>
          </div>
        ) : !gallery ? (
          <p className="font-pixel blink py-16 text-center text-xl text-lilac">Loading gallery…</p>
        ) : (
          <>
            <div className="mb-5 flex flex-wrap items-center gap-2" role="group" aria-label="Filter by category">
              {(["all", ...CATEGORIES.map((c) => c.id)] as const).map((c) => (
                <button
                  key={c}
                  type="button"
                  className="btn btn-sm btn-ghost"
                  aria-pressed={filter === c}
                  onClick={() => setFilter(c)}
                >
                  {c === "all" ? "All" : categoryName(c)}
                </button>
              ))}
              {organizer && (
                <button
                  type="button"
                  className="btn btn-sm btn-ghost"
                  aria-pressed={hostShuffle}
                  onClick={() => setHostShuffle((s) => !s)}
                  title="Toggle randomized order vs gallery number order"
                >
                  {hostShuffle ? "Order: Shuffled" : "Order: #1 → #N"}
                </button>
              )}
              <span className="ml-auto text-sm text-lilac">
                {entries.length} artwork{entries.length === 1 ? "" : "s"}
                {isShuffled && !organizer ? " · fair random order" : ""}
                {gallery.votingOpen && canVote && !projector ? " · one vote each, not for yourself" : ""}
              </span>
            </div>

            {entries.length === 0 ? (
              <p className="panel-dark p-6 text-center">No artworks here yet.</p>
            ) : (
              <div
                className={`grid gap-6 ${
                  projector
                    ? "grid-cols-2 md:grid-cols-3 xl:grid-cols-4"
                    : "grid-cols-1 min-[420px]:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 2xl:grid-cols-5"
                }`}
              >
                {entries.map((e) => (
                  <Card
                    key={e.id}
                    entry={e}
                    gallery={gallery}
                    projector={projector}
                    canVote={canVote}
                    onVote={onVote}
                    voting={voting}
                    onInspect={setInspecting}
                  />
                ))}
              </div>
            )}
          </>
        )}
      </main>

      <Modal
        open={!!inspecting}
        onClose={() => setInspecting(null)}
        title={inspecting ? `#${inspecting.number} · ${inspecting.title}` : ""}
        icon="gallery"
      >
        {inspecting && gallery && (
          <div className="space-y-4">
            <TimelapsePlayer
              doc={inspecting.doc}
              label={`${inspecting.title} by ${inspecting.pseudonym}`}
              autoPlay={!!inspecting.doc.timelapse && inspecting.doc.timelapse.length > 1}
              loop
            />
            <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
              <div>
                <p className="font-semibold">
                  by {inspecting.pseudonym} · {categoryName(inspecting.category)}
                </p>
                {inspecting.constraintId && (
                  <p className="text-xs text-muted">Constraint: {constraintInfo(inspecting.constraintId)?.name}</p>
                )}
              </div>
              <button
                type="button"
                className="btn btn-sm btn-cyan"
                onClick={() => {
                  void downloadCollectorCard({
                    doc: inspecting.doc,
                    title: inspecting.title,
                    pseudonym: inspecting.pseudonym,
                    category: inspecting.category,
                    number: inspecting.number,
                    constraintName: constraintInfo(inspecting.constraintId)?.name ?? null,
                    awards: gallery.awards.revealed ? awardsFor(inspecting.id, gallery) : [],
                  });
                  setToast("Collector Card PNG downloaded!");
                }}
              >
                <PixelIcon name="download" size={14} /> Collector Card
              </button>
            </div>
          </div>
        )}
      </Modal>

      {ceremonyOpen && gallery && <PodiumCeremony gallery={gallery} onClose={() => setCeremonyOpen(false)} />}

      <Toast message={toast} onDone={() => setToast(null)} />
    </div>
  );
}
