"use client";

import { create } from "qrcode";
import { useMemo, useSyncExternalStore } from "react";
import { downloadDataUrl } from "@/lib/pixels";
import { N7gdLogo } from "./n7gd-logo";
import { PixelIcon } from "./pixel-icon";
import { Wordmark } from "./scene-shell";

const QUIET = 4; // blank modules around the code (required by scanners)

// The address phones must open. NEXT_PUBLIC_SITE_URL wins (set it when this
// page is opened through another address than the one participants use);
// otherwise the address this page was opened with.
const CONFIGURED = (process.env.NEXT_PUBLIC_SITE_URL ?? "").trim().replace(/\/+$/, "");
const noop = () => () => {};
const useOrigin = () =>
  useSyncExternalStore(
    noop,
    () => CONFIGURED || window.location.origin,
    () => null,
  );

/** Addresses a phone can't reach (this computer only). */
const isLocalOnly = (url: string) => {
  try {
    const host = new URL(url).hostname;
    return host === "localhost" || host === "[::1]" || host.startsWith("127.") || host === "0.0.0.0";
  } catch {
    return true;
  }
};

function useQr(text: string | null) {
  return useMemo(() => {
    if (!text) return null;
    const { modules } = create(text, { errorCorrectionLevel: "M" });
    const size = modules.size;
    let d = "";
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) if (modules.get(y, x)) d += `M${x + QUIET} ${y + QUIET}h1v1h-1z`;
    }
    return { size: size + QUIET * 2, d, dark: (x: number, y: number) => !!modules.get(y, x), modules: size };
  }, [text]);
}

/**
 * Full-screen QR code (projector or printed poster) that opens /feedback, so
 * people at the activity just scan it and leave their feedback.
 */
export function FeedbackQr() {
  const origin = useOrigin();
  const url = origin ? `${origin}/feedback` : null;
  const qr = useQr(url);

  function downloadPng() {
    if (!qr) return;
    const scale = 24;
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = qr.size * scale;
    const ctx = canvas.getContext("2d")!;
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = "#000";
    for (let y = 0; y < qr.modules; y++) {
      for (let x = 0; x < qr.modules; x++) if (qr.dark(x, y)) ctx.fillRect((x + QUIET) * scale, (y + QUIET) * scale, scale, scale);
    }
    downloadDataUrl(canvas.toDataURL("image/png"), "pixel-lab-feedback-qr.png");
  }

  return (
    <div className="grid-bg flex min-h-dvh flex-col items-center justify-center gap-6 px-4 py-8 print:bg-white print:text-black">
      <header className="flex flex-col items-center gap-3 text-center">
        <N7gdLogo className="w-[110px] print:hidden" />
        <h1>
          <Wordmark />
        </h1>
        <p className="font-pixel text-[clamp(1.3rem,3.4vw,2.2rem)] font-bold text-cream print:text-black">
          Scan to give your feedback
        </p>
      </header>

      <div className="panel w-[min(78vmin,560px)] p-4 sm:p-6 print:shadow-none">
        <div className="aspect-square w-full bg-white">
          {qr ? (
            <svg
              viewBox={`0 0 ${qr.size} ${qr.size}`}
              className="block h-full w-full"
              shapeRendering="crispEdges"
              role="img"
              aria-label={`QR code that opens ${url}`}
            >
              <rect width={qr.size} height={qr.size} fill="#fff" />
              <path d={qr.d} fill="#000" />
            </svg>
          ) : null}
        </div>
      </div>

      <div className="flex flex-col items-center gap-3 text-center">
        <p className="flex items-center gap-2 text-lilac print:text-black">
          <PixelIcon name="star" size={16} className="text-sun" />
          Rate the workshop · tell us what you liked · add photos
        </p>
        {url && <p className="font-mono text-lg font-semibold break-all text-cream print:text-black">{url}</p>}
        {url && isLocalOnly(url) && (
          <p className="panel-dark max-w-xl px-4 py-3 text-sm text-sun print:hidden" role="alert">
            This address only works on this computer, so phones can&apos;t open it. Open this page with the address
            participants use (e.g. the network IP or the public domain), or set <code>NEXT_PUBLIC_SITE_URL</code>.
          </p>
        )}
        <div className="flex flex-wrap justify-center gap-3 print:hidden">
          <button type="button" className="btn btn-ghost" onClick={() => window.print()}>
            Print
          </button>
          <button type="button" className="btn btn-ghost" onClick={downloadPng} disabled={!qr}>
            <PixelIcon name="download" size={16} /> Download PNG
          </button>
        </div>
      </div>
    </div>
  );
}
