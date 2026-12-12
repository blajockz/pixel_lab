import { useId } from "react";

/**
 * Pixel-locked atmospheric animation layer for the 1600×900 Pixel Lab scene
 * (shared by the Splash screen and SceneShell welcome pages).
 *
 * All coordinates are in exact 1600×900 artwork pixels so the moving clouds,
 * chimney smoke, jumping lake dolphin, hanging lantern flicker, lake shimmer,
 * stars, petals and fireflies stay aligned on every screen ratio. Pure CSS
 * animations, zero JS timers, and automatically paused under prefers-reduced-motion.
 */

type SmokePuff = {
  /** Negative delay so the plume is already flowing on the first paint. */
  delay: string;
  dur: string;
  variant: "a" | "b" | "c";
};

const SMOKE_PUFFS: SmokePuff[] = [
  { delay: "-0.1s", dur: "4.8s", variant: "a" },
  { delay: "-0.9s", dur: "4.8s", variant: "b" },
  { delay: "-1.7s", dur: "5.0s", variant: "c" },
  { delay: "-2.5s", dur: "4.8s", variant: "a" },
  { delay: "-3.3s", dur: "5.2s", variant: "b" },
  { delay: "-4.1s", dur: "4.8s", variant: "c" },
];

const SMOKE_WISPS = [
  { delay: "-0.5s", dur: "4.2s", x: 1492 },
  { delay: "-2.1s", dur: "4.6s", x: 1502 },
  { delay: "-3.4s", dur: "4.4s", x: 1496 },
];

/** Original extracted pixel-art clouds drifting left-to-right at parallax speeds. */
const DRIFTING_CLOUDS = [
  // Big hero cloud starting near the original left sky position
  { href: "/brand/cloud-left.png", y: 66, w: 557, h: 196, dur: "86s", delay: "-18s", opacity: 0.96 },
  // Medium cloud starting near the original right-mid sky position
  { href: "/brand/cloud-mid.png", y: 278, w: 294, h: 90, dur: "68s", delay: "-49s", opacity: 0.95 },
  // Upper-right cloud drifting below the moon
  { href: "/brand/cloud-mid.png", y: 198, w: 318, h: 97, dur: "74s", delay: "-65s", opacity: 0.9 },
];

const LAKE_SHIMMER = [
  { x: 766, y: 804, w: 66, h: 6, fill: "#ffe6ff", delay: "0s", dur: "3.2s" },
  { x: 752, y: 816, w: 96, h: 6, fill: "#dfb2ff", delay: "-1.1s", dur: "3.8s" },
  { x: 774, y: 830, w: 58, h: 6, fill: "#fff0ff", delay: "-2.2s", dur: "3.0s" },
  { x: 746, y: 844, w: 108, h: 6, fill: "#c992ff", delay: "-0.7s", dur: "4.1s" },
  { x: 768, y: 860, w: 68, h: 6, fill: "#e6beff", delay: "-1.8s", dur: "3.5s" },
  { x: 758, y: 874, w: 84, h: 6, fill: "#b577ff", delay: "-2.9s", dur: "4.3s" },
];

const STARS = [
  { x: 224, y: 126, size: 6, delay: "0s", dur: "2.8s" },
  { x: 416, y: 82, size: 6, delay: "-0.9s", dur: "3.4s" },
  { x: 544, y: 178, size: 6, delay: "-1.7s", dur: "2.6s" },
  { x: 1040, y: 118, size: 6, delay: "-0.4s", dur: "3.1s" },
  { x: 1168, y: 214, size: 6, delay: "-1.3s", dur: "2.9s" },
  { x: 1472, y: 96, size: 6, delay: "-2.1s", dur: "3.3s" },
  { x: 128, y: 242, size: 6, delay: "-1.1s", dur: "2.7s" },
];

const PETALS = [
  { x: 176, y: 342, delay: "-0.4s", dur: "7.2s" },
  { x: 288, y: 414, delay: "-2.0s", dur: "8.4s" },
  { x: 368, y: 324, delay: "-3.6s", dur: "7.8s" },
  { x: 224, y: 495, delay: "-5.1s", dur: "6.9s" },
  { x: 432, y: 441, delay: "-2.8s", dur: "8.1s" },
];

const FIREFLIES = [
  { x: 1232, y: 668, delay: "-0.2s", dur: "3.6s", color: "#ffd966" },
  { x: 1328, y: 612, delay: "-1.4s", dur: "4.2s", color: "#ffd966" },
  { x: 352, y: 738, delay: "-0.8s", dur: "3.9s", color: "#5ceeff" },
  { x: 1104, y: 756, delay: "-2.1s", dur: "4.4s", color: "#ff99e5" },
];

/**
 * 16-bit pixel-art dolphin sprite (26×12 grid at 4px per pixel = 104×48, centered at 0,0).
 * Sleek arched leaping silhouette with moonlit dorsal highlight, pale belly,
 * rounded melon + snout, swept dorsal/pectoral fins, and forked tail flukes.
 */
const DOLPHIN_PALETTE: Record<string, string> = {
  K: "#0b0820", // crisp dark outline
  H: "#c4f5ff", // moonlit dorsal highlight
  M: "#6ab8f7", // upper body blue
  B: "#3c76c8", // mid shadow blue
  L: "#ede2ff", // pale moonlit belly
  E: "#0b0820", // eye
};

const DOLPHIN_GRID = [
  "..........KKK.............",
  ".........KHHMK............",
  "........KHHMMMK...........",
  "......KKHMMMMMMKKK........",
  "....KKHMMMMMMMMMMHKK......",
  "...KHHMMBBBBMMMMMMHHK.....",
  ".KKKMMBBBLLLLLMMMMEMMK....",
  "KMMKBBBLLLLLLLLMMMMMMKKK..",
  ".KKKBBLLLLKKKLLMMMMMMMBKK.",
  ".KMKBBKKKK..KMBBKKKKKKKK..",
  "..KKK........KMBK.........",
  "..............KK..........",
];

const DOLPHIN_PIXELS = DOLPHIN_GRID.flatMap((row, r) =>
  [...row].flatMap((ch, c) =>
    ch === "."
      ? []
      : [{ x: (c - 13) * 4, y: (r - 6) * 4, fill: DOLPHIN_PALETTE[ch] }],
  ),
);

export function SceneEffects({ variant = "scene" }: { variant?: "splash" | "scene" }) {
  const uid = useId();
  const cloudMaskId = `${uid}-cloud-mask`;
  const logoBlurId = `${uid}-logo-blur`;
  const lakeClipId = `${uid}-lake-clip`;

  return (
    <div aria-hidden className="pointer-events-none absolute inset-0 overflow-hidden">
      {/* Soft ambient radial glows (moon halo, hanging porch lantern, cozy cabin windows) */}
      <div
        className="splash-glow absolute rounded-full"
        style={{
          left: "79%",
          top: "3%",
          width: "17%",
          height: "30%",
          background: "radial-gradient(circle, rgba(255,214,255,0.22) 0%, transparent 70%)",
        }}
      />
      <div
        className="scene-lantern absolute rounded-full"
        style={{
          left: "74.5%",
          top: "66.5%",
          width: "9%",
          height: "16%",
          background: "radial-gradient(circle, rgba(255,204,92,0.42) 0%, rgba(255,148,48,0.14) 45%, transparent 72%)",
        }}
      />
      <div
        className="splash-glow absolute rounded-full"
        style={{
          left: "82.5%",
          top: "63%",
          width: "14%",
          height: "24%",
          animationDelay: "-1.8s",
          background: "radial-gradient(circle, rgba(255,186,76,0.2) 0%, transparent 70%)",
        }}
      />

      {/* Pixel-exact 1600×900 SVG layer: drifting clouds, chimney smoke, jumping dolphin, lake shimmer, stars, petals */}
      <svg
        viewBox="0 0 1600 900"
        preserveAspectRatio="none"
        shapeRendering="crispEdges"
        className="absolute inset-0 h-full w-full"
      >
        <defs>
          {/* Soft blur used only to feather the palette cutout on the splash screen */}
          <filter id={logoBlurId}>
            <feGaussianBlur stdDeviation="16" />
          </filter>

          {/* Clouds glide behind the moon (and behind the central Pixel Lab palette on the splash screen). */}
          <mask id={cloudMaskId}>
            <rect x={0} y={0} width={1600} height={900} fill="white" />
            <circle cx={1404} cy={142} r={92} fill="black" />
            {variant === "splash" && (
              <ellipse cx={810} cy={230} rx={245} ry={165} fill="black" filter={`url(#${logoBlurId})`} />
            )}
          </mask>

          {/* Waterline clip so the dolphin emerges cleanly out of and plunges back into the lake (y=848). */}
          <clipPath id={lakeClipId}>
            <rect x={0} y={0} width={1600} height={848} />
          </clipPath>
        </defs>

        {/* Moving pixel-art clouds */}
        <g mask={`url(#${cloudMaskId})`}>
          {DRIFTING_CLOUDS.map((c, i) => (
            <g
              key={`cloud-${i}`}
              className="scene-cloud"
              style={{ animationDuration: c.dur, animationDelay: c.delay }}
            >
              <image
                href={c.href}
                x={0}
                y={c.y}
                width={c.w}
                height={c.h}
                opacity={c.opacity}
                style={{ imageRendering: "pixelated" }}
              />
            </g>
          ))}
        </g>

        {/* Rising pixel-art smoke puffs from the exact chimney mouth (1496, 452) */}
        <g>
          {SMOKE_PUFFS.map((p, i) => (
            <g
              key={`puff-${i}`}
              className={`scene-smoke scene-smoke-${p.variant}`}
              style={{ animationDelay: p.delay, animationDuration: p.dur }}
            >
              <rect x={1488} y={432} width={18} height={18} fill="#c896fb" />
              <rect x={1482} y={438} width={30} height={12} fill="#b57ef2" />
              <rect x={1494} y={426} width={18} height={12} fill="#9c60e8" />
              <rect x={1490} y={444} width={14} height={8} fill="#dfb8ff" />
            </g>
          ))}
          {SMOKE_WISPS.map((w, i) => (
            <rect
              key={`wisp-${i}`}
              x={w.x}
              y={442}
              width={6}
              height={6}
              fill="#b07af0"
              className="scene-smoke-wisp"
              style={{ animationDelay: w.delay, animationDuration: w.dur }}
            />
          ))}
        </g>

        {/* Lake moonlight reflection horizontal pixel shimmer */}
        <g>
          {LAKE_SHIMMER.map((s, i) => (
            <rect
              key={`shimmer-${i}`}
              x={s.x}
              y={s.y}
              width={s.w}
              height={s.h}
              fill={s.fill}
              className="scene-shimmer"
              style={{ animationDelay: s.delay, animationDuration: s.dur }}
            />
          ))}
        </g>

        {/* Jumping pixel-art dolphin in the open lake between the moonlight reflection and dock */}
        <g clipPath={`url(#${lakeClipId})`}>
          <g className="scene-dolphin">
            {DOLPHIN_PIXELS.map((px, i) => (
              <rect key={`dp-${i}`} x={px.x} y={px.y} width={4} height={4} fill={px.fill} />
            ))}
          </g>
        </g>

        {/* Synchronized launch splash & water ripple at (858, 846) */}
        <g className="scene-splash-launch">
          <rect x={834} y={845} width={48} height={4} fill="#e6dcff" />
          <rect x={844} y={851} width={28} height={3} fill="#9beeff" />
          <rect x={842} y={836} width={5} height={5} fill="#ffeaff" />
          <rect x={854} y={828} width={4} height={6} fill="#9beeff" />
          <rect x={866} y={832} width={5} height={5} fill="#ffeaff" />
          <rect x={875} y={839} width={4} height={4} fill="#c996ff" />
        </g>

        {/* Synchronized dive-in splash & water ripple at (1002, 846) */}
        <g className="scene-splash-dive">
          <rect x={976} y={845} width={54} height={4} fill="#ffeaff" />
          <rect x={986} y={851} width={34} height={3} fill="#9beeff" />
          <rect x={980} y={836} width={5} height={5} fill="#c996ff" />
          <rect x={990} y={826} width={5} height={6} fill="#ffeaff" />
          <rect x={1002} y={822} width={5} height={6} fill="#9beeff" />
          <rect x={1014} y={828} width={5} height={5} fill="#ffeaff" />
          <rect x={1023} y={837} width={4} height={4} fill="#c996ff" />
        </g>

        {/* Twinkling pixel stars */}
        <g>
          {STARS.map((s, i) => (
            <rect
              key={`star-${i}`}
              x={s.x}
              y={s.y}
              width={s.size}
              height={s.size}
              fill="#fff5ff"
              className="splash-star"
              style={{ animationDelay: s.delay, animationDuration: s.dur }}
            />
          ))}
        </g>

        {/* Drifting sakura petals */}
        <g>
          {PETALS.map((p, i) => (
            <g
              key={`petal-${i}`}
              className="splash-petal"
              style={{ animationDelay: p.delay, animationDuration: p.dur }}
            >
              <rect x={p.x} y={p.y} width={10} height={6} fill="#ff9ce3" />
              <rect x={p.x + 4} y={p.y + 4} width={6} height={4} fill="#c949a8" />
            </g>
          ))}
        </g>

        {/* Warm shore fireflies */}
        <g>
          {FIREFLIES.map((f, i) => (
            <rect
              key={`fly-${i}`}
              x={f.x}
              y={f.y}
              width={6}
              height={6}
              fill={f.color}
              className="splash-firefly"
              style={{ animationDelay: f.delay, animationDuration: f.dur }}
            />
          ))}
        </g>
      </svg>
    </div>
  );
}
