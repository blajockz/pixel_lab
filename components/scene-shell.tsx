import Image from "next/image";
import sceneArt from "@/public/brand/scene.webp";
import { N7gdLogo } from "./n7gd-logo";
import { SceneEffects } from "./scene-effects";

/** "PIXEL LAB" wordmark styled like the splash title. */
export function Wordmark({ size = "lg" }: { size?: "lg" | "sm" }) {
  return (
    <span
      className={`pixel-title inline-block whitespace-nowrap ${
        size === "lg" ? "text-[clamp(2.6rem,8vw,4.75rem)]" : "text-2xl"
      }`}
    >
      Pixel <span className="text-[#9a5cff]">Lab</span>
    </span>
  );
}

/**
 * Page frame for the welcome-flow pages: the splash scenery (without its
 * title block) behind a centered panel, with the N7GD logo and the wordmark.
 */
export function SceneShell({
  children,
  tagline = "Create • Draw • Play",
}: {
  children: React.ReactNode;
  tagline?: string;
}) {
  return (
    <div className="relative isolate flex min-h-dvh flex-col">
      <div className="fixed inset-0 -z-10 overflow-hidden bg-night">
        {/* Exact 16:9 cover box anchored at 50% 70% so SceneEffects stay pixel-locked to scene.webp. */}
        <div className="scene-cover">
          <Image
            src={sceneArt}
            alt=""
            fill
            preload
            unoptimized
            sizes="100vw"
            className="select-none"
            draggable={false}
          />
          <SceneEffects />
        </div>
        {/* Keeps the panel readable without hiding the scenery. */}
        <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_center,rgba(15,10,38,0.25),rgba(15,10,38,0.7))]" />
      </div>

      <header
        className="flex items-start justify-between gap-4 px-4 sm:px-6"
        style={{ paddingTop: "max(1rem, env(safe-area-inset-top))" }}
      >
        <N7gdLogo className="w-[112px] sm:w-[150px]" />
      </header>

      <main
        className="flex flex-1 flex-col items-center justify-center px-4 pt-4 sm:pt-0"
        style={{ paddingBottom: "max(2.5rem, env(safe-area-inset-bottom))" }}
      >
        <div className="mb-6 flex flex-col items-center text-center">
          <h1>
            <Wordmark />
          </h1>
          <p className="font-pixel mt-3 text-[clamp(1rem,2.6vw,1.4rem)] text-[#e9dcff] [text-shadow:0_2px_0_#0b0820]">
            {tagline}
          </p>
        </div>
        {children}
      </main>
    </div>
  );
}
