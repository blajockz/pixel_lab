"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { categoryName, constraintInfo } from "@/lib/catalog";
import { downloadCollectorCard } from "@/lib/collector-card";
import type { GalleryEntry, GalleryResponse } from "@/lib/types";
import { Artwork } from "./artwork";
import { N7gdLogo } from "./n7gd-logo";
import { PixelIcon } from "./pixel-icon";
import { TimelapsePlayer } from "./timelapse-player";

type CeremonySlide =
  | { kind: "intro" }
  | {
      kind: "winner";
      badge: string;
      accent: string;
      entry: GalleryEntry;
      votes?: number;
      subtitle: string;
    }
  | { kind: "summary" };

const CONFETTI_COLORS = ["#8b5cff", "#3ee8ff", "#ff4fd8", "#ffd93d", "#4be38a", "#ffffff"];

/** Lightweight pixel-square confetti burst fired whenever `burstKey` increments. */
function PixelConfetti({ burstKey }: { burstKey: number }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    if (burstKey <= 0) return;
    if (typeof window === "undefined") return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;

    const resize = () => {
      canvas.width = window.innerWidth;
      canvas.height = window.innerHeight;
    };
    resize();
    window.addEventListener("resize", resize);

    type Piece = { x: number; y: number; vx: number; vy: number; size: number; color: string; life: number };
    const pieces: Piece[] = Array.from({ length: 110 }, (_, i) => {
      const fromLeft = i % 2 === 0;
      const spread = (Math.random() - 0.5) * 10;
      return {
        x: fromLeft ? canvas.width * 0.15 : canvas.width * 0.85,
        y: canvas.height * 0.25,
        vx: (fromLeft ? 5 : -5) + spread,
        vy: -9 - Math.random() * 7,
        size: 6 + Math.floor(Math.random() * 6),
        color: CONFETTI_COLORS[i % CONFETTI_COLORS.length],
        life: 1,
      };
    });

    let raf = 0;
    const tick = () => {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      let alive = 0;
      for (const p of pieces) {
        p.x += p.vx;
        p.y += p.vy;
        p.vy += 0.28;
        p.vx *= 0.992;
        p.life -= 0.008;
        if (p.life > 0 && p.y < canvas.height + 20) {
          alive++;
          ctx.globalAlpha = Math.max(0, Math.min(1, p.life));
          ctx.fillStyle = p.color;
          ctx.fillRect(Math.round(p.x), Math.round(p.y), p.size, p.size);
        }
      }
      ctx.globalAlpha = 1;
      if (alive > 0) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("resize", resize);
    };
  }, [burstKey]);

  return <canvas ref={canvasRef} aria-hidden className="pointer-events-none fixed inset-0 z-10 h-full w-full" />;
}

/** Full-screen Projector Podium Ceremony: unveils 3rd -> 2nd -> 1st + Jury picks + Time-Lapse + Confetti. */
export function PodiumCeremony({ gallery, onClose }: { gallery: GalleryResponse; onClose: () => void }) {
  const byId = useMemo(() => new Map(gallery.entries.map((e) => [e.id, e])), [gallery.entries]);

  const podiumItems = useMemo(() => {
    const raw = gallery.awards.podium ?? [];
    return raw
      .map((slot) => ({ ...slot, entry: byId.get(slot.submissionId) }))
      .filter((x): x is typeof x & { entry: GalleryEntry } => !!x.entry);
  }, [gallery.awards.podium, byId]);

  const slides = useMemo<CeremonySlide[]>(() => {
    const list: CeremonySlide[] = [{ kind: "intro" }];
    // Public podium: 3rd -> 2nd -> 1st for maximum suspense
    const order: { place: 1 | 2 | 3; badge: string; accent: string; subtitle: string }[] = [
      { place: 3, badge: "3RD PLACE · PUBLIC CHOICE", accent: "#f59e0b", subtitle: "Bronze Podium Winner" },
      { place: 2, badge: "2ND PLACE · PUBLIC CHOICE", accent: "#cbd5e1", subtitle: "Silver Podium Winner" },
      { place: 1, badge: "1ST PLACE · PUBLIC CHAMPION", accent: "#ffd93d", subtitle: "Crowd Favorite Champion!" },
    ];
    for (const meta of order) {
      const slot = podiumItems.find((p) => p.place === meta.place);
      if (slot) {
        list.push({
          kind: "winner",
          badge: meta.badge,
          accent: meta.accent,
          entry: slot.entry,
          votes: slot.votes,
          subtitle: meta.subtitle,
        });
      }
    }
    const creative = gallery.awards.mostCreative ? byId.get(gallery.awards.mostCreative) : null;
    if (creative) {
      list.push({
        kind: "winner",
        badge: "JURY AWARD · MOST CREATIVE",
        accent: "#ff4fd8",
        entry: creative,
        subtitle: "Selected by the N7GD Jury",
      });
    }
    const best = gallery.awards.bestPixelArt ? byId.get(gallery.awards.bestPixelArt) : null;
    if (best) {
      list.push({
        kind: "winner",
        badge: "JURY AWARD · BEST PIXEL ART",
        accent: "#3ee8ff",
        entry: best,
        subtitle: "Selected by the N7GD Jury",
      });
    }
    list.push({ kind: "summary" });
    return list;
  }, [podiumItems, gallery.awards.mostCreative, gallery.awards.bestPixelArt, byId]);

  const [index, setIndex] = useState(0);
  const safeIndex = Math.min(index, slides.length - 1);
  const slide = slides[safeIndex];
  const confettiBurst = slide.kind === "intro" ? 0 : safeIndex;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
      else if (e.key === "ArrowRight" || e.key === " ") {
        e.preventDefault();
        setIndex((n) => Math.min(slides.length - 1, n + 1));
      } else if (e.key === "ArrowLeft") {
        e.preventDefault();
        setIndex((n) => Math.max(0, n - 1));
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose, slides.length]);

  const first = podiumItems.find((p) => p.place === 1);
  const second = podiumItems.find((p) => p.place === 2);
  const third = podiumItems.find((p) => p.place === 3);

  return (
    <div
      className="grid-bg fixed inset-0 z-50 flex h-dvh flex-col overflow-hidden bg-night text-cream"
      style={{
        paddingTop: "max(0.75rem, env(safe-area-inset-top))",
        paddingBottom: "max(0.75rem, env(safe-area-inset-bottom))",
      }}
      role="dialog"
      aria-modal="true"
      aria-label="Pixel Lab Winners Ceremony"
    >
      <PixelConfetti burstKey={confettiBurst} />

      {/* Top ceremony bar */}
      <header className="relative z-20 flex items-center justify-between gap-3 px-4 py-2 sm:px-6">
        <div className="flex items-center gap-3">
          <N7gdLogo className="w-[56px] sm:w-[76px]" />
          <span className="font-pixel text-base text-cyan sm:text-xl">WINNERS CEREMONY</span>
        </div>
        <div className="flex items-center gap-2">
          <span className="badge !bg-night-3 !text-cream">
            {safeIndex + 1} / {slides.length}
          </span>
          <button type="button" className="btn btn-sm btn-ghost" onClick={onClose}>
            <PixelIcon name="close" size={14} /> Exit
          </button>
        </div>
      </header>

      {/* Center stage */}
      <main className="relative z-20 flex min-h-0 flex-1 flex-col items-center justify-center overflow-y-auto px-4 py-3 sm:px-8">
        {slide.kind === "intro" && (
          <div className="pop-in max-w-2xl space-y-6 text-center">
            <span className="badge !bg-sun !px-4 !py-1.5 text-sm">
              <PixelIcon name="star" size={14} /> N7GD PIXEL ART WORKSHOP
            </span>
            <h1 className="pixel-title text-4xl sm:text-6xl">And the winners are…</h1>
            <p className="text-base text-lilac sm:text-xl">
              {gallery.entries.length} pixel artwork{gallery.entries.length === 1 ? "" : "s"} created live tonight. Press{" "}
              <kbd className="border-2 border-ink bg-night-3 px-2 py-0.5 font-mono text-sm text-cyan">Space</kbd> or click below to unveil the podium!
            </p>
            <div>
              <button
                type="button"
                className="btn btn-lg btn-magenta"
                onClick={() => setIndex(Math.min(slides.length - 1, 1))}
                autoFocus
              >
                <PixelIcon name="play" size={18} /> Start Podium Reveal
              </button>
            </div>
          </div>
        )}

        {slide.kind === "winner" && (
          <div key={safeIndex} className="pop-in grid w-full max-w-4xl items-center gap-6 md:grid-cols-[minmax(0,22rem)_1fr]">
            <div className="mx-auto w-full max-w-[22rem]">
              <TimelapsePlayer
                doc={slide.entry.doc}
                label={`${slide.entry.title} by ${slide.entry.pseudonym}`}
                autoPlay
                loop
              />
            </div>

            <div className="space-y-4 text-center md:text-left">
              <span
                className="inline-flex items-center gap-2 border-[3px] border-ink px-3 py-1 font-pixel text-sm font-bold text-ink shadow-[4px_4px_0_#0b0820] sm:text-base"
                style={{ background: slide.accent }}
              >
                <PixelIcon name="star" size={16} /> {slide.badge}
              </span>
              <h2 className="pixel-title text-3xl sm:text-5xl">{slide.entry.title}</h2>
              <p className="font-pixel text-2xl text-cyan sm:text-3xl">by {slide.entry.pseudonym}</p>
              <div className="flex flex-wrap justify-center gap-2 md:justify-start">
                <span className="badge !bg-violet !text-white">#{slide.entry.number}</span>
                <span className="badge">{categoryName(slide.entry.category)}</span>
                {slide.votes !== undefined && (
                  <span className="badge !bg-magenta">
                    <PixelIcon name="heart" size={12} /> {slide.votes} vote{slide.votes === 1 ? "" : "s"}
                  </span>
                )}
                {slide.entry.doc.timelapse && slide.entry.doc.timelapse.length > 1 && (
                  <span className="badge !bg-cyan">
                    <PixelIcon name="play" size={12} /> Live Stroke Replay
                  </span>
                )}
              </div>
              <p className="text-sm text-lilac">{slide.subtitle}</p>
              <div className="pt-1">
                <button
                  type="button"
                  className="btn btn-sm btn-cyan"
                  onClick={() =>
                    void downloadCollectorCard({
                      doc: slide.entry.doc,
                      title: slide.entry.title,
                      pseudonym: slide.entry.pseudonym,
                      category: slide.entry.category,
                      number: slide.entry.number,
                      constraintName: constraintInfo(slide.entry.constraintId)?.name ?? null,
                      awards: [slide.badge],
                    })
                  }
                >
                  <PixelIcon name="download" size={14} /> Download Winner Card
                </button>
              </div>
            </div>
          </div>
        )}

        {slide.kind === "summary" && (
          <div className="pop-in w-full max-w-5xl space-y-6 text-center">
            <h2 className="pixel-title text-3xl sm:text-5xl">Pixel Lab Podium</h2>
            {podiumItems.length === 0 ? (
              <p className="text-lilac">No votes recorded yet.</p>
            ) : (
              <div className="grid items-end gap-4 sm:grid-cols-3">
                {/* 2nd place (left) */}
                <div className="order-2 sm:order-1">
                  {second && (
                    <div className="panel-dark space-y-2 p-3">
                      <span className="badge !bg-[#cbd5e1]">2ND PLACE · {second.votes} ♥</span>
                      <Artwork doc={second.entry.doc} label={second.entry.title} className="mx-auto max-w-[11rem]" />
                      <p className="font-pixel text-lg font-bold text-cream">{second.entry.title}</p>
                      <p className="text-sm text-cyan">{second.entry.pseudonym}</p>
                    </div>
                  )}
                </div>
                {/* 1st place (center, raised) */}
                <div className="order-1 sm:order-2 sm:-translate-y-4">
                  {first && (
                    <div className="panel-dark space-y-2 border-sun p-4 shadow-[0_0_28px_rgba(255,217,61,0.35)]">
                      <span className="badge !bg-sun">🏆 1ST PLACE · {first.votes} ♥</span>
                      <Artwork doc={first.entry.doc} label={first.entry.title} className="mx-auto max-w-[13rem]" />
                      <p className="font-pixel text-xl font-bold text-sun">{first.entry.title}</p>
                      <p className="text-base font-semibold text-cyan">{first.entry.pseudonym}</p>
                    </div>
                  )}
                </div>
                {/* 3rd place (right) */}
                <div className="order-3">
                  {third && (
                    <div className="panel-dark space-y-2 p-3">
                      <span className="badge !bg-[#f59e0b]">3RD PLACE · {third.votes} ♥</span>
                      <Artwork doc={third.entry.doc} label={third.entry.title} className="mx-auto max-w-[11rem]" />
                      <p className="font-pixel text-lg font-bold text-cream">{third.entry.title}</p>
                      <p className="text-sm text-cyan">{third.entry.pseudonym}</p>
                    </div>
                  )}
                </div>
              </div>
            )}
            <p className="font-pixel text-sm text-lilac">Thank you for creating with N7GD · Pixel Lab!</p>
          </div>
        )}
      </main>

      {/* Bottom controls */}
      <footer className="relative z-20 flex items-center justify-center gap-3 px-4 py-2">
        <button
          type="button"
          className="btn btn-sm btn-ghost"
          disabled={safeIndex <= 0}
          onClick={() => setIndex((n) => Math.max(0, n - 1))}
        >
          ← Previous
        </button>
        {safeIndex < slides.length - 1 ? (
          <button
            type="button"
            className="btn btn-sm btn-primary"
            onClick={() => setIndex((n) => Math.min(slides.length - 1, n + 1))}
          >
            Next Reveal →
          </button>
        ) : (
          <button type="button" className="btn btn-sm btn-cyan" onClick={() => setIndex(0)}>
            Replay Ceremony
          </button>
        )}
      </footer>
    </div>
  );
}
