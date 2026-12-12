"use client";

import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import splashArt from "@/public/brand/splash.webp";
import sceneArt from "@/public/brand/scene.webp";
import { N7gdLogo } from "./n7gd-logo";
import { PixelIcon } from "./pixel-icon";

const MIN_DURATION = 1500;
/** The bar always completes after this long, even if a preload hangs. */
const MAX_DURATION = 6000;

/** Deterministic pixel accents placed in open sky/tree/lake areas of the 16:9 artwork. */
const STARS = [
  { left: "14%", top: "14%", size: 4, delay: "0s", dur: "2.8s" },
  { left: "26%", top: "9%", size: 3, delay: "0.9s", dur: "3.4s" },
  { left: "34%", top: "20%", size: 3, delay: "1.7s", dur: "2.6s" },
  { left: "65%", top: "13%", size: 4, delay: "0.4s", dur: "3.1s" },
  { left: "73%", top: "24%", size: 3, delay: "1.3s", dur: "2.9s" },
  { left: "92%", top: "11%", size: 3, delay: "2.1s", dur: "3.3s" },
  { left: "8%", top: "27%", size: 3, delay: "1.1s", dur: "2.7s" },
];

const PETALS = [
  { left: "11%", top: "38%", delay: "0s", dur: "7.2s" },
  { left: "18%", top: "46%", delay: "1.6s", dur: "8.4s" },
  { left: "23%", top: "36%", delay: "3.2s", dur: "7.8s" },
  { left: "14%", top: "55%", delay: "4.5s", dur: "6.9s" },
  { left: "27%", top: "49%", delay: "2.4s", dur: "8.1s" },
];

const FIREFLIES = [
  { left: "77%", top: "74%", delay: "0.2s", dur: "3.6s", color: "#ffd966" },
  { left: "83%", top: "68%", delay: "1.4s", dur: "4.2s", color: "#ffd966" },
  { left: "22%", top: "82%", delay: "0.8s", dur: "3.9s", color: "#5ceeff" },
  { left: "69%", top: "84%", delay: "2.1s", dur: "4.4s", color: "#ff99e5" },
];

/**
 * First screen. The artwork is shown exactly as designed; its loading bar and
 * caption are rendered live on top of it (same position, % of the 1600×900
 * artwork) and turn into the "Get Started" button once everything is ready.
 */
export function Splash() {
  const router = useRouter();
  const [progress, setProgress] = useState(0);
  const [ready, setReady] = useState(false);
  const buttonRef = useRef<HTMLAnchorElement>(null);

  useEffect(() => {
    let cancelled = false;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const minDuration = reduced ? 300 : MIN_DURATION;

    // Real work: the next screen, its artwork and the fonts.
    const preload = (src: string) =>
      new Promise<void>((resolve) => {
        const img = new window.Image();
        img.onload = img.onerror = () => resolve();
        img.src = src;
      });
    let done = 0;
    const tasks = [
      preload(sceneArt.src),
      document.fonts.ready.then(() => undefined),
      Promise.resolve(router.prefetch("/access")),
    ];
    tasks.forEach((t) => t.then(() => done++));

    const start = performance.now();
    let frame = 0;
    const tick = (now: number) => {
      if (cancelled) return;
      const time = Math.min(1, (now - start) / minDuration);
      if (now - start > MAX_DURATION) done = tasks.length;
      const work = (done + 1) / (tasks.length + 1);
      // Ease out, and never run ahead of the real work by more than a step.
      const eased = 1 - Math.pow(1 - time, 2.2);
      const value = Math.min(eased, work + 0.15);
      setProgress(value);
      if (time >= 1 && done === tasks.length) {
        setProgress(1);
        setReady(true);
        return;
      }
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => {
      cancelled = true;
      cancelAnimationFrame(frame);
    };
  }, [router]);

  useEffect(() => {
    if (ready) buttonRef.current?.focus();
  }, [ready]);

  const percent = Math.round(progress * 100);

  return (
    <main className="fixed inset-0 overflow-hidden bg-night">
      {/* Low-res blurred fill for the bands above/below the artwork on tall (phone) screens. */}
      <Image
        src={splashArt}
        alt=""
        aria-hidden
        fill
        sizes="15vw"
        className="scale-110 object-cover opacity-75 blur-xl"
      />
      {/* Soft top/bottom vignette so the club logo and bottom bands feel intentional. */}
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0 bg-gradient-to-b from-[#0b0820]/50 via-transparent to-[#0b0820]/45"
      />

      <div className="stage" style={{ containerType: "size" }}>
        {/* Artwork layer (feathered top/bottom on tall phones so there are no hard horizontal seams). */}
        <div className="stage-art absolute inset-0">
          <Image
            src={splashArt}
            alt="Pixel Lab — Create, Draw, Play. A pixel art palette above a night lake, with a blossoming tree and a cosy cabin."
            fill
            preload
            unoptimized
            sizes="(max-aspect-ratio: 16/9) 200vw, 100vw"
            className="select-none"
            draggable={false}
          />

          {/* Subtle ambient glows (moon halo & warm cabin lantern) */}
          <div
            aria-hidden
            className="splash-glow pointer-events-none absolute rounded-full"
            style={{
              right: "4%",
              top: "2%",
              width: "18%",
              height: "30%",
              background: "radial-gradient(circle, rgba(255,214,255,0.22) 0%, transparent 70%)",
            }}
          />
          <div
            aria-hidden
            className="splash-glow pointer-events-none absolute rounded-full"
            style={{
              right: "7%",
              bottom: "10%",
              width: "16%",
              height: "28%",
              animationDelay: "1.6s",
              background: "radial-gradient(circle, rgba(255,190,85,0.24) 0%, transparent 70%)",
            }}
          />

          {/* Twinkling pixel stars, drifting sakura petals & warm fireflies */}
          <div aria-hidden className="pointer-events-none absolute inset-0 overflow-hidden">
            {STARS.map((s, i) => (
              <span
                key={`star-${i}`}
                className="splash-star absolute bg-[#fff5ff]"
                style={{
                  left: s.left,
                  top: s.top,
                  width: s.size,
                  height: s.size,
                  animationDelay: s.delay,
                  animationDuration: s.dur,
                }}
              />
            ))}
            {PETALS.map((p, i) => (
              <span
                key={`petal-${i}`}
                className="splash-petal absolute h-[4px] w-[6px] bg-[#ff9ce3] shadow-[1px_1px_0_#c949a8]"
                style={{
                  left: p.left,
                  top: p.top,
                  animationDelay: p.delay,
                  animationDuration: p.dur,
                }}
              />
            ))}
            {FIREFLIES.map((f, i) => (
              <span
                key={`fly-${i}`}
                className="splash-firefly absolute h-[4px] w-[4px]"
                style={{
                  left: f.left,
                  top: f.top,
                  background: f.color,
                  boxShadow: `0 0 8px ${f.color}`,
                  animationDelay: f.delay,
                  animationDuration: f.dur,
                }}
              />
            ))}
          </div>
        </div>

        {/* Loading bar, drawn where the artwork's bar was. */}
        {!ready && (
          <div
            role="progressbar"
            aria-label="Loading Pixel Lab"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={percent}
            className="absolute"
            style={{ left: "31.1%", top: "70.3%", width: "37.8%", height: "5.9%" }}
          >
            <div
              className="relative h-full w-full overflow-hidden"
              style={{
                background: "#15104d",
                border: "0.45cqw solid #0b0820",
                borderRadius: "1.6cqw",
                boxShadow: "inset 0 0 0 0.2cqw #2a1f7a, 0 0.4cqw 0 rgba(11,8,32,0.7)",
              }}
            >
              <div
                className="splash-bar-fill absolute inset-y-0 left-0"
                style={{
                  width: `${percent}%`,
                  borderRadius: "1.2cqw",
                  transition: "width 80ms steps(3)",
                }}
              />
            </div>
          </div>
        )}

        {ready && (
          <div
            className="splash-cta pop-in absolute flex -translate-x-1/2 -translate-y-1/2 justify-center"
            style={{ left: "50%", top: "73.3%" }}
          >
            {/* A real link: works even before the page's scripts have started. */}
            <Link
              ref={buttonRef}
              href="/access"
              className="btn btn-primary splash-cta-btn overflow-hidden"
              style={{
                width: "max(37.8cqw, 15rem)",
                minHeight: "max(5.6cqw, 3.25rem)",
                fontSize: "max(2.3cqw, 1.25rem)",
                letterSpacing: "0.08em",
              }}
            >
              <PixelIcon name="play" size={16} />
              <span>GET STARTED</span>
            </Link>
          </div>
        )}

        <p
          className={`splash-caption font-pixel absolute -translate-x-1/2 whitespace-nowrap text-center ${
            ready ? "border border-[#9a5cff]/40 bg-[#0b0820]/55 px-3 py-0.5 backdrop-blur-[2px]" : ""
          }`}
          style={{
            left: "50%",
            top: ready ? "82.2%" : "77.4%",
            fontSize: ready ? "max(1.3cqw, 0.85rem)" : "max(2.05cqw, 0.9rem)",
            color: "#efe6ff",
            textShadow: "0 0.2cqw 0 #0b0820",
          }}
          aria-live="polite"
        >
          {ready ? "Registered participants only" : `Loading… ${percent}%`}
        </p>
      </div>

      {/* N7GD club logo */}
      <div
        className="splash-brand absolute left-1/2 flex -translate-x-1/2 flex-col items-center gap-1 sm:left-[max(1.5rem,env(safe-area-inset-left))] sm:translate-x-0 sm:items-start"
        style={{ top: "max(1rem, env(safe-area-inset-top))" }}
      >
        <N7gdLogo preload className="w-[132px] sm:w-[clamp(140px,13vw,230px)]" />
        <span className="font-pixel text-[0.7rem] tracking-[0.25em] text-cyan/90 sm:text-xs">PRESENTS</span>
      </div>
    </main>
  );
}
