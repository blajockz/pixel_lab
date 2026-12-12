"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { ApiError, getGallery, getMe, getTeamRole, vote } from "@/lib/api";
import { CATEGORIES, categoryName, constraintInfo } from "@/lib/catalog";
import { useLiveState } from "@/lib/use-live";
import type { CategoryId, GalleryEntry, GalleryResponse } from "@/lib/types";
import { Artwork } from "./artwork";
import { N7gdLogo } from "./n7gd-logo";
import { PixelIcon } from "./pixel-icon";
import { Wordmark } from "./scene-shell";
import { Toast } from "./ui";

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
}: {
  entry: GalleryEntry;
  gallery: GalleryResponse;
  projector: boolean;
  canVote: boolean;
  onVote: (id: string) => void;
  voting: boolean;
}) {
  const [showBefore, setShowBefore] = useState(false);
  const awards = gallery.awards.revealed ? awardsFor(entry.id, gallery) : [];
  const isMyVote = gallery.myVote === entry.id;
  const constraint = constraintInfo(entry.constraintId);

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
      <div className="p-3 pb-0">
        <Artwork
          doc={showBefore && entry.before ? entry.before : entry.doc}
          label={`${entry.title} by ${entry.pseudonym}${showBefore ? ", before the constraint" : ""}`}
        />
      </div>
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
  const [allowed, setAllowed] = useState<boolean | null>(null);
  const [gallery, setGallery] = useState<GalleryResponse | null>(null);
  const [closed, setClosed] = useState(false);
  const [filter, setFilter] = useState<CategoryId | "all">("all");
  const [projector, setProjector] = useState(false);
  const [voting, setVoting] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  useEffect(() => {
    Promise.all([getTeamRole(), getMe().catch(() => null)]).then(([role, me]) => {
      const org = role !== null;
      setOrganizer(org);
      setHasParticipant(!!me);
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

  // Reload whenever the organizers change something (gallery, vote, awards).
  const version = live?.version;
  useEffect(() => {
    if (!allowed) return;
    let cancelled = false;
    getGallery(organizer).then(
      (g) => {
        if (cancelled) return;
        setClosed(false);
        setGallery(g);
      },
      (err) => {
        if (cancelled) return;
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
    return () => {
      cancelled = true;
    };
  }, [allowed, version, organizer, reloads, router]);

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

  const entries = gallery?.entries.filter((e) => filter === "all" || e.category === filter) ?? [];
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
          <button type="button" className="btn btn-sm btn-ghost" aria-pressed={projector} onClick={toggleProjector}>
            <PixelIcon name="fit" size={14} /> {projector ? "Exit projector" : "Projector mode"}
          </button>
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
              <span className="ml-auto text-sm text-lilac">
                {entries.length} artwork{entries.length === 1 ? "" : "s"}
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
                  />
                ))}
              </div>
            )}
          </>
        )}
      </main>
      <Toast message={toast} onDone={() => setToast(null)} />
    </div>
  );
}
