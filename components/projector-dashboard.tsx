"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import QRCode from "qrcode";
import { getGallery, getOverview, getTeamRole, type Overview } from "@/lib/api";
import { categoryName, constraintInfo } from "@/lib/catalog";
import { distinctToolsInOrder } from "@/lib/demo-telemetry";
import { SYMMETRY_LABEL, toolInfo } from "@/lib/editor/tools";
import type { GalleryResponse } from "@/lib/types";
import { formatClock, remainingMs, useLiveState, useNow } from "@/lib/use-live";
import { Artwork } from "./artwork";
import { N7gdLogo } from "./n7gd-logo";
import { PixelIcon } from "./pixel-icon";
import { PodiumCeremony } from "./podium-ceremony";
import { Wordmark } from "./scene-shell";

type QrTarget = "off" | "access" | "gallery" | "feedback";

const QR_META: Record<Exclude<QrTarget, "off">, { path: string; title: string; subtitle: string }> = {
  access: { path: "/access", title: "Join Workshop", subtitle: "Scan to check in & draw" },
  gallery: { path: "/gallery", title: "Vote Now!", subtitle: "Scan to open the gallery" },
  feedback: { path: "/feedback", title: "Share Feedback", subtitle: "Scan to rate Pixel Lab" },
};

/**
 * Live room Projector Dashboard for the workshop big screen:
 * - Giant challenge countdown clock + phase & active constraint banner
 * - Live participant/submission progress & freshly submitted artwork mosaic
 * - Toggleable corner QR code (/access, /gallery, /feedback)
 * - 1-click launch into the Podium Reveal Ceremony
 */
export function ProjectorDashboard() {
  const live = useLiveState();
  const now = useNow(500);
  const [isTeam, setIsTeam] = useState(false);
  const [overview, setOverview] = useState<Overview | null>(null);
  const [gallery, setGallery] = useState<GalleryResponse | null>(null);
  const [qrTarget, setQrTarget] = useState<QrTarget>("access");
  const [qrUrl, setQrUrl] = useState<string | null>(null);
  const [fullscreen, setFullscreen] = useState(false);
  const [ceremonyOpen, setCeremonyOpen] = useState(false);

  useEffect(() => {
    void getTeamRole().then((role) => setIsTeam(role !== null));
  }, []);

  useEffect(() => {
    const onFs = () => setFullscreen(!!document.fullscreenElement);
    document.addEventListener("fullscreenchange", onFs);
    return () => document.removeEventListener("fullscreenchange", onFs);
  }, []);

  // Throttle projector overview/gallery fetches to at most once every 10 s so
  // rapid votes or live guide strokes don't re-fetch every artwork continuously.
  const version = live?.version;
  const lastProjectorFetch = useRef(0);
  useEffect(() => {
    let alive = true;
    const runFetch = () => {
      lastProjectorFetch.current = Date.now();
      if (isTeam) {
        Promise.all([getOverview().catch(() => null), getGallery(true).catch(() => null)]).then(([ov, gal]) => {
          if (!alive) return;
          if (ov) setOverview(ov);
          if (gal) setGallery(gal);
        });
      } else if (live?.galleryOpen) {
        getGallery(false)
          .then((gal) => alive && setGallery(gal))
          .catch(() => {});
      }
    };
    const elapsed = Date.now() - lastProjectorFetch.current;
    const delay = lastProjectorFetch.current === 0 || elapsed >= 10_000 ? 0 : 10_000 - elapsed;
    const t = setTimeout(runFetch, delay);
    return () => {
      alive = false;
      clearTimeout(t);
    };
  }, [isTeam, version, live?.galleryOpen]);

  // Generate crisp local QR code data URL for the chosen corner target
  useEffect(() => {
    if (qrTarget === "off") return;
    let alive = true;
    const targetUrl = `${window.location.origin}${QR_META[qrTarget].path}`;
    QRCode.toDataURL(targetUrl, {
      errorCorrectionLevel: "M",
      margin: 2,
      width: 240,
      color: { dark: "#0b0820", light: "#ffffff" },
    })
      .then((url) => alive && setQrUrl(url))
      .catch(() => alive && setQrUrl(null));
    return () => {
      alive = false;
    };
  }, [qrTarget]);

  const toggleFullscreen = () => {
    if (!document.fullscreenElement) {
      document.documentElement.requestFullscreen?.().catch(() => {});
    } else {
      document.exitFullscreen?.().catch(() => {});
    }
  };

  const challenge = live?.challenge;
  const left = challenge ? remainingMs(challenge, now) : null;
  const urgent = challenge?.status === "running" && left !== null && left < 5 * 60_000;
  const constraint = constraintInfo(live?.constraint?.id);

  const phaseLabel = !live
    ? "Connecting…"
    : live.awards.revealed
      ? "Winners Revealed!"
      : live.votingOpen
        ? "Public Voting Open"
        : live.galleryOpen
          ? "Gallery Live"
          : live.submissionsOpen
            ? "Submissions Open"
            : live.challenge.status === "running"
              ? "Drawing Challenge Live"
              : live.challenge.status === "ended"
                ? "Time's Up!"
                : "Warm-up & Check-in";

  // Show newest artworks first in the live mosaic so submissions visibly pop in on screen.
  const recentEntries = useMemo(() => {
    const list = gallery?.entries ?? [];
    return [...list].sort((a, b) => b.number - a.number).slice(0, 12);
  }, [gallery]);

  const participantsCount = overview?.participants ?? 0;
  const submissionsCount = overview?.submissions.filter((s) => !s.hidden).length ?? gallery?.entries.length ?? 0;
  const votesCount = overview?.votesCast ?? 0;
  const submitPct = participantsCount > 0 ? Math.min(100, Math.round((submissionsCount / participantsCount) * 100)) : 0;

  return (
    <div
      className="grid-bg relative flex min-h-dvh flex-col overflow-x-hidden bg-night text-cream"
      style={{
        paddingTop: "max(0.5rem, env(safe-area-inset-top))",
        paddingBottom: "max(1rem, env(safe-area-inset-bottom))",
      }}
    >
      {/* Top projector control bar */}
      <header className="flex flex-wrap items-center gap-3 border-b-4 border-ink bg-night-2 px-4 py-2.5 sm:px-6">
        <div className="flex items-center gap-3">
          <N7gdLogo className="w-[64px]" />
          <Wordmark size="sm" />
        </div>
        <span className="badge !bg-cyan text-sm">{phaseLabel}</span>

        <div className="ml-auto flex flex-wrap items-center gap-1.5">
          {/* Corner QR selector */}
          <div className="flex flex-wrap items-center gap-1" role="group" aria-label="Corner QR code">
            {(["access", "gallery", "feedback", "off"] as const).map((t) => (
              <button
                key={t}
                type="button"
                className="btn btn-sm btn-ghost !text-xs"
                aria-pressed={qrTarget === t}
                onClick={() => setQrTarget(t)}
              >
                <PixelIcon name="qr" size={12} /> {t === "off" ? "Hide QR" : t === "access" ? "Join QR" : t === "gallery" ? "Vote QR" : "Rate QR"}
              </button>
            ))}
          </div>

          {gallery && gallery.entries.length > 0 && (live?.awards.revealed || isTeam) && (
            <button type="button" className="btn btn-sm !bg-sun !text-ink" onClick={() => setCeremonyOpen(true)}>
              <PixelIcon name="star" size={14} /> Podium Ceremony
            </button>
          )}
          <button type="button" className="btn btn-sm btn-ghost" onClick={toggleFullscreen}>
            <PixelIcon name="fit" size={14} /> {fullscreen ? "Exit FS" : "Fullscreen"}
          </button>
          <Link href="/gallery" className="btn btn-sm btn-ghost">
            <PixelIcon name="gallery" size={14} /> Gallery
          </Link>
        </div>
      </header>

      <main className="mx-auto flex w-full max-w-[115rem] flex-1 flex-col gap-5 p-4 sm:p-6">
        {/* Announcement banner */}
        {live?.announcement && (
          <div className="border-[3px] border-ink bg-sun px-4 py-2.5 text-center font-pixel text-lg font-bold text-ink shadow-[4px_4px_0_#0b0820]">
            ★ {live.announcement.text}
          </div>
        )}

        {/* Live host demo tool indicator on the big room screen */}
        {live?.guide.active && live.guide.telemetry?.current && (() => {
          const cur = live.guide.telemetry!.current;
          const activeTool = toolInfo(cur.tool);
          const toolsInOrder = distinctToolsInOrder(live.guide.telemetry!.history);
          return (
            <section
              aria-label="Live host demo tool"
              className="flex flex-wrap items-center gap-3 border-[3px] border-ink bg-night-2 px-4 py-3 text-cream shadow-[5px_5px_0_#0b0820]"
            >
              <span className="badge !bg-magenta !text-ink">
                <PixelIcon name="eye" size={14} /> LIVE DEMO
              </span>
              <div className="flex flex-wrap items-center gap-2 border-[3px] border-ink bg-sun px-3 py-1 text-ink">
                <PixelIcon name={activeTool.icon} size={20} />
                <span className="font-pixel text-xl font-bold">
                  Host is using: {activeTool.label}
                  {activeTool.key ? ` (${activeTool.key})` : ""}
                </span>
                {cur.detail && <span className="text-sm font-semibold">· {cur.detail}</span>}
                {cur.symmetry !== "none" && (
                  <span className="badge !bg-cyan !text-ink">Mirror: {SYMMETRY_LABEL[cur.symmetry]}</span>
                )}
                <span className="inline-flex items-center gap-1 border-2 border-ink bg-night px-2 py-0.5 font-mono text-sm font-bold text-cream">
                  <span className="inline-block h-4 w-4 border border-ink" style={{ background: cur.primary }} aria-hidden />
                  {cur.primary.toUpperCase()}
                </span>
              </div>
              {toolsInOrder.length > 0 && (
                <div className="ml-auto flex flex-wrap items-center gap-1.5 text-xs">
                  <span className="font-pixel uppercase text-lilac">Tools order:</span>
                  {toolsInOrder.map((item, idx) => {
                    const info = toolInfo(item.tool);
                    const isNow = cur.tool === item.tool;
                    return (
                      <span
                        key={item.tool}
                        className={`inline-flex items-center gap-1 border-2 border-ink px-2 py-0.5 font-semibold ${
                          isNow ? "bg-cyan text-ink" : "bg-night-3 text-cream"
                        }`}
                      >
                        {idx + 1}. <PixelIcon name={info.icon} size={12} /> {info.label}
                      </span>
                    );
                  })}
                </div>
              )}
            </section>
          );
        })()}

        {/* Hero row: Giant Countdown Clock + Room Progress + Active Constraint */}
        <section className="grid gap-4 lg:grid-cols-[1.2fr_1fr]">
          <div className="panel-dark flex flex-col items-center justify-center gap-2 p-6 text-center">
            <p className="font-pixel text-sm uppercase tracking-[0.2em] text-lilac">
              {challenge?.status === "running"
                ? "Time Remaining"
                : challenge?.status === "ended"
                  ? "Challenge Complete"
                  : "Pixel Art Workshop"}
            </p>
            <div
              className={`font-pixel font-bold leading-none tracking-wider tabular-nums ${
                urgent
                  ? "animate-pulse text-6xl text-sun sm:text-8xl"
                  : challenge?.status === "ended"
                    ? "text-5xl text-magenta sm:text-7xl"
                    : "text-6xl text-cyan sm:text-8xl"
              }`}
              aria-live="polite"
            >
              {!challenge
                ? "--:--"
                : challenge.status === "not-started"
                  ? `${challenge.durationMin}:00`
                  : challenge.status === "ended" || left === 0
                    ? "00:00"
                    : formatClock(left ?? 0)}
            </div>
            {constraint && (
              <div className="mt-2 inline-flex flex-wrap items-center justify-center gap-2 border-[3px] border-ink bg-magenta px-4 py-1.5 text-ink shadow-[4px_4px_0_#0b0820]">
                <PixelIcon name="bolt" size={16} />
                <span className="font-pixel text-lg font-bold">Constraint: {constraint.name}</span>
                <span className="text-sm font-medium">— {constraint.instruction}</span>
              </div>
            )}
          </div>

          {/* Live Room Counters */}
          <div className="panel-dark flex flex-col justify-between gap-4 p-5">
            <div className="grid grid-cols-3 gap-3 text-center">
              <div className="border-2 border-ink bg-night-3 p-3">
                <div className="font-pixel text-3xl font-bold text-cyan sm:text-4xl">{isTeam ? participantsCount : "—"}</div>
                <div className="text-xs text-lilac">Artists in Room</div>
              </div>
              <div className="border-2 border-ink bg-night-3 p-3">
                <div className="font-pixel text-3xl font-bold text-sun sm:text-4xl">{submissionsCount}</div>
                <div className="text-xs text-lilac">Artworks Submitted</div>
              </div>
              <div className="border-2 border-ink bg-night-3 p-3">
                <div className="font-pixel text-3xl font-bold text-magenta sm:text-4xl">{isTeam ? votesCount : "—"}</div>
                <div className="text-xs text-lilac">Votes Cast</div>
              </div>
            </div>

            {isTeam && participantsCount > 0 ? (
              <div className="space-y-1.5">
                <div className="flex justify-between font-pixel text-sm">
                  <span className="text-lilac">Submission Progress</span>
                  <span className="text-cyan">
                    {submissionsCount} / {participantsCount} ({submitPct}%)
                  </span>
                </div>
                <div className="h-5 w-full overflow-hidden border-[3px] border-ink bg-night">
                  <div
                    className="h-full bg-gradient-to-r from-violet via-magenta to-cyan transition-[width] duration-500"
                    style={{ width: `${submitPct}%` }}
                  />
                </div>
              </div>
            ) : (
              <p className="text-center text-sm text-lilac">
                {isTeam
                  ? "Waiting for participants to check in and submit…"
                  : "Sign in as Organizer/Admin to unlock live room counts and submission previews before gallery opens."}
              </p>
            )}
          </div>
        </section>

        {/* Live Submission Wall */}
        <section className="flex-1 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="font-pixel text-2xl font-bold text-cyan">
              <PixelIcon name="gallery" size={20} className="mr-1.5 inline" />
              Live Submission Feed
            </h2>
            <span className="text-sm text-lilac">Updates automatically in real time</span>
          </div>

          {recentEntries.length === 0 ? (
            <div className="panel-dark flex min-h-[14rem] flex-col items-center justify-center gap-2 p-8 text-center">
              <p className="font-pixel blink text-2xl text-lilac">Waiting for the first pixel artwork…</p>
              <p className="text-sm text-lilac/80">As soon as participants submit from /studio, their drawings appear live here.</p>
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-6">
              {recentEntries.map((entry) => (
                <article key={entry.id} className="panel pop-in flex flex-col p-2.5">
                  <div className="relative">
                    <span className="font-pixel absolute -left-1 -top-1 z-10 border-2 border-ink bg-violet px-1.5 py-0.5 text-sm font-bold text-white">
                      #{entry.number}
                    </span>
                    <Artwork doc={entry.doc} label={`${entry.title} by ${entry.pseudonym}`} />
                  </div>
                  <p className="font-pixel mt-2 truncate text-base font-bold leading-tight">{entry.title}</p>
                  <p className="truncate text-xs text-muted">
                    {entry.pseudonym} · {categoryName(entry.category)}
                  </p>
                </article>
              ))}
            </div>
          )}
        </section>
      </main>

      {/* Floating Corner QR Card */}
      {qrTarget !== "off" && qrUrl && (
        <aside
          className="panel pop-in fixed bottom-4 right-4 z-30 hidden w-48 flex-col items-center gap-1.5 p-3 text-center sm:flex"
          style={{ bottom: "max(1rem, env(safe-area-inset-bottom))" }}
          aria-label={`QR code: ${QR_META[qrTarget].title}`}
        >
          <span className="font-pixel text-sm font-bold text-violet-deep">{QR_META[qrTarget].title}</span>
          {/* eslint-disable-next-line @next/next/no-img-element -- local generated data URL */}
          <img src={qrUrl} alt={QR_META[qrTarget].title} className="pixelated h-36 w-36 border-2 border-ink bg-white" />
          <span className="text-[0.7rem] font-semibold text-ink">{QR_META[qrTarget].subtitle}</span>
        </aside>
      )}

      {ceremonyOpen && gallery && <PodiumCeremony gallery={gallery} onClose={() => setCeremonyOpen(false)} />}
    </div>
  );
}
