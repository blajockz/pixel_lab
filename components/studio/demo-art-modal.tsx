"use client";

import { briefCopy } from "@/lib/brief-i18n";
import { downloadCollectorCard } from "@/lib/collector-card";
import { docToGrid, downloadDataUrl, gridToPngDataUrl, safeFilename } from "@/lib/pixels";
import { Artwork } from "../artwork";
import { PixelIcon } from "../pixel-icon";
import { Modal } from "../ui";
import { BriefLanguageSwitcher } from "./brief-language-switcher";
import type { SavedDemoArt } from "./local-draft";
import { useBriefLocale } from "./use-brief-locale";

/**
 * Lets the participant revisit, download (PNG or Collector Card), or restore
 * their saved warm-up/demo artwork at any point after transitioning into the challenge.
 */
export function DemoArtModal({
  open,
  onClose,
  demo,
  pseudonym,
  onRestore,
  onMessage,
}: {
  open: boolean;
  onClose: () => void;
  demo: SavedDemoArt | null;
  pseudonym: string;
  onRestore: (demo: SavedDemoArt) => void;
  onMessage: (msg: string) => void;
}) {
  const [locale, setLocale] = useBriefLocale();
  const copy = briefCopy(locale);

  return (
    <Modal
      open={open && !!demo}
      onClose={onClose}
      title={copy.demoArchive.title}
      icon="gallery"
      tone="violet"
      dir={copy.dir}
      lang={locale}
    >
      {demo && (
        <div dir={copy.dir} lang={locale} className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="badge !bg-cream-2">
              {copy.demoArchive.savedAtPrefix}{" "}
              {new Date(demo.savedAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
            </span>
            <BriefLanguageSwitcher locale={locale} onChange={setLocale} compact />
          </div>

          <p className="text-sm leading-relaxed">{copy.demoArchive.subtitle}</p>

          <div className="mx-auto w-56">
            <Artwork doc={demo.doc} label="Saved demo artwork" />
            <p className="mt-1 text-center font-mono text-xs text-muted">
              {demo.doc.size}×{demo.doc.size}
            </p>
          </div>

          <div className="grid gap-2 sm:grid-cols-2">
            <button
              type="button"
              className="btn btn-cyan w-full"
              onClick={() => {
                downloadDataUrl(
                  gridToPngDataUrl(docToGrid(demo.doc), demo.doc.size, 16),
                  `${safeFilename(`${pseudonym}-demo-art`)}.png`,
                );
                onMessage(copy.demoArchive.downloadedToast);
              }}
            >
              <PixelIcon name="download" size={15} /> {copy.demoArchive.downloadPng}
            </button>
            <button
              type="button"
              className="btn w-full"
              onClick={() => {
                void downloadCollectorCard({
                  doc: demo.doc,
                  title: "Warm-up Demo",
                  pseudonym,
                  category: null,
                });
                onMessage(copy.demoArchive.cardDownloadedToast);
              }}
            >
              <PixelIcon name="star" size={15} /> {copy.demoArchive.downloadCard}
            </button>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 border-t-2 border-dashed border-ink/30 pt-3">
            <button
              type="button"
              className="btn btn-sm btn-ghost"
              onClick={() => {
                if (!window.confirm(copy.demoArchive.restoreConfirm)) return;
                onRestore(demo);
                onMessage(copy.demoArchive.restoredToast);
                onClose();
              }}
            >
              <PixelIcon name="undo" size={13} /> {copy.demoArchive.restoreToCanvas}
            </button>
            <button type="button" className="btn btn-sm btn-primary" onClick={onClose}>
              {copy.close}
            </button>
          </div>
        </div>
      )}
    </Modal>
  );
}
