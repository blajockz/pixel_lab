"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { categoryName, constraintInfo } from "@/lib/catalog";
import { downloadCollectorCard } from "@/lib/collector-card";
import { buildCeremonySlides } from "@/lib/podium";
import type { GalleryResponse } from "@/lib/types";
import { Artwork } from "./artwork";
import { N7gdLogo } from "./n7gd-logo";
import { PixelIcon } from "./pixel-icon";
import { TimelapsePlayer } from "./timelapse-player";

const CONFETTI_COLORS = ["#8b5cff", "#3ee8ff", "#ff4fd8", "#ffd93d", "#4be38a", "#ffffff"];

/** Lightweight pixel-square confetti burst fired whenever `burstKey` increments. */
function PixelConfetti({ burstKey, intensity = "normal" }: { burstKey: number; intensity?: "normal" | "grand" }) {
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

    const count = intensity === "grand" ? 170 : 95;
    type Piece = { x: number; y: number; vx: number; vy: number; size: number; color: string; life: number };
    const pieces: Piece[] = Array.from({ length: count }, (_, i) => {
      const origin = intensity === "grand" ? i % 3 : i % 2;
      const startX =
        origin === 0 ? canvas.width * 0.14 : origin === 1 ? canvas.width * 0.86 : canvas.width * 0.5;
      const baseVx = origin === 0 ? 5.5 : origin === 1 ? -5.5 : 0;
      const spread = (Math.random() - 0.5) * 11;
      return {
        x: startX,
        y: origin === 2 ? canvas.height * 0.18 : canvas.height * 0.25,
        vx: baseVx + spread,
        vy: -9 - Math.random() * 8,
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
        p.vy += 0.26;
        p.vx *= 0.992;
        p.life -= 0.0075;
        if (p.life > 0 && p.y < canvas.height + 24) {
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
  }, [burstKey, intensity]);

  return <canvas ref={canvasRef} aria-hidden className="pointer-events-none fixed inset-0 z-10 h-full w-full" />;
}

/**
 * Full-screen Podium Ceremony organized by award category:
 *   1. Intro
 *   2. Audience Choice (3rd -> 2nd -> 1st)
 *   3. Jury Selected (Best Artwork, Most Creative)
 *   4. Grand Finale: All 3 winning artworks (1st Audience, Best Artwork, Most Creative)
 *      aligned horizontally as equal champions.
 */
export function PodiumCeremony({ gallery, onClose }: { gallery: GalleryResponse; onClose: () => void }) {
  const slides = useMemo(() => buildCeremonySlides(gallery), [gallery]);
  const [index, setIndex] = useState(0);
  const [fullscreen, setFullscreen] = useState(false);

  const safeIndex = Math.min(index, slides.length - 1);
  const slide = slides[safeIndex];

  const confettiBurst = slide.kind === "winner" || slide.kind === "finale" ? safeIndex : 0;
  const confettiIntensity: "normal" | "grand" =
    slide.kind === "finale" || (slide.kind === "winner" && slide.grandReveal) ? "grand" : "normal";

  // Chapter anchor indices so the organizer can see progress or jump directly to any award category.
  const chapters = useMemo(() => {
    const audienceIdx = slides.findIndex((s) => s.kind === "category" && s.category === "audience");
    const juryIdx = slides.findIndex((s) => s.kind === "category" && s.category === "jury");
    const finaleIdx = slides.findIndex((s) => s.kind === "finale");
    return [
      { id: "intro", label: "Intro", start: 0, end: audienceIdx > 0 ? audienceIdx - 1 : 0 },
      {
        id: "audience",
        label: "Audience Choice",
        start: audienceIdx,
        end: juryIdx > audienceIdx ? juryIdx - 1 : audienceIdx,
      },
      {
        id: "jury",
        label: "Jury Selected",
        start: juryIdx,
        end: finaleIdx > juryIdx ? finaleIdx - 1 : juryIdx,
      },
      { id: "finale", label: "3 Winners", start: finaleIdx, end: finaleIdx },
    ].filter((c) => c.start >= 0);
  }, [slides]);

  useEffect(() => {
    const onFs = () => setFullscreen(!!document.fullscreenElement);
    document.addEventListener("fullscreenchange", onFs);
    return () => document.removeEventListener("fullscreenchange", onFs);
  }, []);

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

  const toggleFullscreen = () => {
    if (!document.fullscreenElement) {
      document.documentElement.requestFullscreen?.().catch(() => {});
    } else {
      document.exitFullscreen?.().catch(() => {});
    }
  };

  const nextLabel =
    slide.kind === "category"
      ? slide.category === "audience"
        ? slide.hasWinners
          ? "Reveal 3rd → 1st →"
          : "Skip to Jury Selected →"
        : slide.hasWinners
          ? "Reveal Jury Picks →"
          : "Go to Winners Lineup →"
      : safeIndex === slides.length - 2
        ? "Show All 3 Winners →"
        : "Next Reveal →";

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
      <PixelConfetti burstKey={confettiBurst} intensity={confettiIntensity} />

      {/* Top ceremony bar */}
      <header className="relative z-20 flex flex-wrap items-center justify-between gap-2 px-4 py-2 sm:px-6">
        <div className="flex items-center gap-3">
          <N7gdLogo className="w-[52px] sm:w-[72px]" />
          <span className="font-pixel text-base text-cyan sm:text-xl">WINNERS CEREMONY</span>
        </div>

        {/* Category progress & quick chapter jumps */}
        <nav className="hidden items-center gap-1 lg:flex" aria-label="Ceremony sections">
          {chapters.map((ch) => {
            const active = safeIndex >= ch.start && safeIndex <= ch.end;
            const passed = safeIndex > ch.end;
            return (
              <button
                key={ch.id}
                type="button"
                aria-current={active ? "step" : undefined}
                onClick={() => setIndex(ch.start)}
                className={`border-2 border-ink px-2.5 py-1 font-pixel text-xs font-bold transition-colors ${
                  active
                    ? "bg-sun text-ink shadow-[2px_2px_0_#0b0820]"
                    : passed
                      ? "bg-violet-deep text-cream hover:bg-violet"
                      : "bg-night-3 text-lilac hover:bg-[#33246f] hover:text-cream"
                }`}
              >
                {ch.label}
              </button>
            );
          })}
        </nav>

        <div className="flex items-center gap-2">
          <span className="badge !bg-night-3 !text-cream">
            {safeIndex + 1} / {slides.length}
          </span>
          <button
            type="button"
            className="btn btn-sm btn-ghost hidden sm:inline-flex"
            onClick={toggleFullscreen}
            title={fullscreen ? "Exit fullscreen" : "Enter fullscreen"}
          >
            <PixelIcon name="fit" size={14} /> {fullscreen ? "Exit FS" : "Fullscreen"}
          </button>
          <button type="button" className="btn btn-sm btn-ghost" onClick={onClose}>
            <PixelIcon name="close" size={14} /> Exit
          </button>
        </div>
      </header>

      {/* Center stage */}
      <main className="relative z-20 flex min-h-0 flex-1 flex-col items-center justify-center overflow-y-auto px-4 py-3 sm:px-8">
        {slide.kind === "intro" && (
          <div className="ceremony-reveal max-w-3xl space-y-6 text-center">
            <span className="badge !bg-sun !px-4 !py-1.5 text-sm">
              <PixelIcon name="star" size={14} /> N7GD PIXEL ART WORKSHOP
            </span>
            <h1 className="pixel-title text-4xl sm:text-6xl">And the winners are…</h1>
            <p className="text-base text-lilac sm:text-xl">
              {gallery.entries.length} pixel artwork{gallery.entries.length === 1 ? "" : "s"} created live tonight. Press{" "}
              <kbd className="border-2 border-ink bg-night-3 px-2 py-0.5 font-mono text-sm text-cyan">Space</kbd> or click
              below to begin the ceremony!
            </p>
            <div className="mx-auto grid max-w-2xl gap-2.5 sm:grid-cols-3">
              <div className="panel-dark border-sun/80 p-3 text-center">
                <p className="font-pixel text-xs text-sun">CATEGORY 1</p>
                <p className="font-pixel mt-0.5 text-base font-bold text-cream">Audience Choice</p>
                <p className="text-xs text-lilac">3rd → 2nd → 1st</p>
              </div>
              <div className="panel-dark border-cyan/80 p-3 text-center">
                <p className="font-pixel text-xs text-cyan">CATEGORY 2</p>
                <p className="font-pixel mt-0.5 text-base font-bold text-cream">Jury Selected</p>
                <p className="text-xs text-lilac">Best Artwork &amp; Most Creative</p>
              </div>
              <div className="panel-dark border-magenta/80 p-3 text-center">
                <p className="font-pixel text-xs text-magenta">FINALE</p>
                <p className="font-pixel mt-0.5 text-base font-bold text-cream">All 3 Winners</p>
                <p className="text-xs text-lilac">Champions Lineup</p>
              </div>
            </div>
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

        {slide.kind === "category" && (
          <div key={safeIndex} className="ceremony-reveal max-w-3xl space-y-6 text-center">
            <span
              className="inline-flex items-center gap-2 border-[3px] border-ink px-4 py-1.5 font-pixel text-sm font-bold text-ink shadow-[4px_4px_0_#0b0820]"
              style={{ background: slide.accent }}
            >
              <PixelIcon name={slide.category === "audience" ? "heart" : "star"} size={15} />
              {slide.stepLabel}
            </span>
            <h2 className="pixel-title text-4xl sm:text-6xl">{slide.title}</h2>
            <p className="mx-auto max-w-xl text-base text-lilac sm:text-xl">{slide.subtitle}</p>
            <div className="flex flex-wrap items-center justify-center gap-3 pt-1">
              {slide.teasers.map((t, idx) => (
                <div
                  key={t.label}
                  className="podium-card-in panel-dark flex min-w-[9.5rem] flex-col items-center gap-1.5 px-4 py-3"
                  style={{ animationDelay: `${idx * 120}ms`, borderColor: t.accent }}
                >
                  <span
                    className="badge !text-xs"
                    style={{ background: t.accent, color: "#0b0820" }}
                  >
                    {t.label}
                  </span>
                  <span className="font-pixel text-2xl text-lilac/80">? ? ?</span>
                </div>
              ))}
            </div>
            {!slide.hasWinners && (
              <p className="text-sm text-sun">
                {slide.category === "audience"
                  ? "No audience votes recorded yet."
                  : "No jury picks selected yet."}
              </p>
            )}
            <div>
              <button
                type="button"
                className="btn btn-lg btn-primary"
                onClick={() => setIndex((n) => Math.min(slides.length - 1, n + 1))}
                autoFocus
              >
                <PixelIcon name="play" size={16} /> {nextLabel}
              </button>
            </div>
          </div>
        )}

        {slide.kind === "winner" && (
          <div
            key={safeIndex}
            className="ceremony-reveal grid w-full max-w-4xl items-center gap-6 md:grid-cols-[minmax(0,22rem)_1fr]"
          >
            <div
              className="mx-auto w-full max-w-[22rem] p-2"
              style={
                slide.grandReveal
                  ? {
                      boxShadow: `0 0 36px ${slide.accent}55`,
                      border: `3px solid ${slide.accent}`,
                      background: "rgba(24, 16, 56, 0.85)",
                    }
                  : undefined
              }
            >
              <TimelapsePlayer
                doc={slide.entry.doc}
                label={`${slide.entry.title} by ${slide.entry.pseudonym}`}
                autoPlay
                loop
              />
            </div>

            <div className="space-y-4 text-center md:text-left">
              <div className="flex flex-wrap items-center justify-center gap-2 md:justify-start">
                <span className="badge !bg-night-3 !text-lilac">{slide.categoryLabel}</span>
                <span
                  className="inline-flex items-center gap-2 border-[3px] border-ink px-3 py-1 font-pixel text-sm font-bold text-ink shadow-[4px_4px_0_#0b0820] sm:text-base"
                  style={{ background: slide.accent }}
                >
                  <PixelIcon name={slide.category === "audience" ? "heart" : "star"} size={16} /> {slide.badge}
                </span>
              </div>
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

        {slide.kind === "finale" && (
          <div key={safeIndex} className="w-full max-w-6xl space-y-5 text-center">
            <div className="ceremony-reveal space-y-2">
              <span className="badge !bg-sun !px-4 !py-1 text-sm">
                <PixelIcon name="star" size={14} /> PIXEL LAB WINNERS
              </span>
              <h2 className="pixel-title text-3xl sm:text-5xl">All Three Champions!</h2>
              <p className="text-sm text-lilac sm:text-base">
                1st in Audience Choice · Best Artwork · Most Creative
              </p>
            </div>

            {/* Equal horizontal lineup of all 3 winning artworks */}
            <div className="grid grid-cols-1 items-stretch gap-5 md:grid-cols-3">
              {slide.winners.map((slot, idx) => (
                <article
                  key={slot.awardKey}
                  className="podium-card-in panel-dark flex h-full flex-col justify-between gap-3 p-4 text-center"
                  style={{
                    animationDelay: `${idx * 170}ms`,
                    borderColor: slot.accent,
                    boxShadow: `inset 0 0 0 2px #241957, 5px 5px 0 rgba(11, 8, 32, 0.9), 0 0 26px ${slot.accent}40`,
                  }}
                >
                  <div className="space-y-1.5">
                    <span
                      className="inline-flex items-center gap-1.5 border-[3px] border-ink px-3 py-1 font-pixel text-xs font-bold text-ink shadow-[3px_3px_0_#0b0820] sm:text-sm"
                      style={{ background: slot.accent }}
                    >
                      <PixelIcon name={slot.icon} size={13} /> {slot.badge}
                    </span>
                    <p className="font-pixel text-xs uppercase tracking-widest text-lilac">{slot.title}</p>
                  </div>

                  {slot.entry ? (
                    <>
                      <div className="mx-auto w-full max-w-[14rem]">
                        <Artwork
                          doc={slot.entry.doc}
                          label={`${slot.entry.title} by ${slot.entry.pseudonym}`}
                        />
                      </div>
                      <div className="space-y-1">
                        <h3 className="font-pixel truncate text-xl font-bold text-cream" title={slot.entry.title}>
                          {slot.entry.title}
                        </h3>
                        <p className="font-pixel text-lg text-cyan">by {slot.entry.pseudonym}</p>
                        <div className="flex flex-wrap items-center justify-center gap-1.5 pt-1">
                          <span className="badge !bg-violet !text-white">#{slot.entry.number}</span>
                          <span className="badge">{categoryName(slot.entry.category)}</span>
                          {slot.votes !== undefined && (
                            <span className="badge !bg-magenta">
                              <PixelIcon name="heart" size={11} /> {slot.votes}
                            </span>
                          )}
                        </div>
                      </div>
                      <button
                        type="button"
                        className="btn btn-sm btn-ghost mx-auto w-full"
                        onClick={() => {
                          const entry = slot.entry!;
                          void downloadCollectorCard({
                            doc: entry.doc,
                            title: entry.title,
                            pseudonym: entry.pseudonym,
                            category: entry.category,
                            number: entry.number,
                            constraintName: constraintInfo(entry.constraintId)?.name ?? null,
                            awards: [slot.badge],
                          });
                        }}
                      >
                        <PixelIcon name="download" size={13} /> Winner Card
                      </button>
                    </>
                  ) : (
                    <div className="flex min-h-[14rem] flex-1 flex-col items-center justify-center border-2 border-dashed border-night-3 p-4 text-sm text-lilac">
                      <PixelIcon name={slot.icon} size={22} className="mb-2 opacity-60" />
                      <p>
                        {slot.awardKey === "audience-1"
                          ? "No audience votes yet."
                          : "Not selected by jury yet."}
                      </p>
                    </div>
                  )}
                </article>
              ))}
            </div>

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
            {nextLabel}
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
