"use client";

import { useState } from "react";
import { docToGrid, downloadBlob, downloadDataUrl, gridToPngDataUrl, safeFilename } from "@/lib/pixels";
import type { PixelDoc } from "@/lib/types";
import { buildZip } from "@/lib/zip";
import { PixelIcon, type IconName } from "../pixel-icon";
import { Modal } from "../ui";

export const fmtTime = (ts: number | string | null | undefined) =>
  ts ? new Date(ts).toLocaleString(undefined, { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" }) : "—";

export function downloadText(text: string, filename: string, type = "text/plain") {
  const url = URL.createObjectURL(new Blob([text], { type }));
  downloadDataUrl(url, filename);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** CSV with a UTF-8 BOM so Excel opens accents correctly. */
export function downloadCsv(rows: (string | number | null | undefined)[][], filename: string) {
  const esc = (v: string | number | null | undefined) => {
    const raw = v === null || v === undefined ? "" : String(v);
    // Neutralize leading spreadsheet formula characters (=, +, -, @, tab, CR).
    const s = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
    return /[",\n;]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  downloadText("﻿" + rows.map((r) => r.map(esc).join(",")).join("\n"), filename, "text/csv;charset=utf-8");
}

export function downloadPng(doc: PixelDoc, name: string) {
  downloadDataUrl(gridToPngDataUrl(docToGrid(doc), doc.size, 16), `${safeFilename(name)}.png`);
}

function dataUrlToBytes(dataUrl: string): Uint8Array {
  const base64 = dataUrl.split(",", 2)[1] ?? "";
  const bin = atob(base64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes;
}

/** Packs all artworks into a single .zip download (works on iOS Safari & Android Chrome). */
export function downloadPngZip(items: { doc: PixelDoc; name: string }[], filename = "pixel-lab-artworks.zip") {
  const entries = items.map(({ doc, name }) => ({
    name: `${safeFilename(name)}.png`,
    data: dataUrlToBytes(gridToPngDataUrl(docToGrid(doc), doc.size, 16)),
  }));
  const bytes = buildZip(entries);
  downloadBlob(new Blob([bytes.buffer as ArrayBuffer], { type: "application/zip" }), filename);
}

/** Small icon + label button used in admin tables. */
export function RowButton({
  icon,
  label,
  onClick,
  tone,
  disabled,
  title,
}: {
  icon: IconName;
  label: string;
  onClick: () => void;
  tone?: "danger" | "warn" | "ok";
  disabled?: boolean;
  title?: string;
}) {
  const bg = tone === "danger" ? "bg-[#ffd6dc]" : tone === "warn" ? "bg-sun" : tone === "ok" ? "bg-success" : "bg-cream";
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      title={title ?? label}
      className={`flex min-h-10 shrink-0 items-center gap-1 border-2 border-ink px-2.5 text-xs font-semibold text-ink shadow-[2px_2px_0_#0b0820] hover:enabled:-translate-y-px disabled:opacity-40 sm:min-h-8 sm:px-1.5 sm:text-[0.7rem] ${bg}`}
    >
      <PixelIcon name={icon} size={12} /> {label}
    </button>
  );
}

export type ConfirmRequest = {
  title: string;
  message: React.ReactNode;
  confirmLabel: string;
  danger?: boolean;
  /** Ask the user to type this word to confirm (for destructive actions). */
  typeToConfirm?: string;
  onConfirm: () => void;
};

/** Confirmation dialog, optionally requiring a typed word. */
export function ConfirmDialog({ request, onClose }: { request: ConfirmRequest | null; onClose: () => void }) {
  const [typed, setTyped] = useState("");
  const ok = !request?.typeToConfirm || typed.trim().toUpperCase() === request.typeToConfirm;
  return (
    <Modal
      open={!!request}
      onClose={() => {
        setTyped("");
        onClose();
      }}
      title={request?.title ?? ""}
      icon={request?.danger ? "trash" : "help"}
    >
      {request && (
        <div className="space-y-4">
          <div className="leading-relaxed">{request.message}</div>
          {request.typeToConfirm && (
            <div>
              <label htmlFor="type-confirm" className="label">
                Type {request.typeToConfirm} to confirm
              </label>
              <input id="type-confirm" className="input font-mono" value={typed} onChange={(e) => setTyped(e.target.value)} autoFocus />
            </div>
          )}
          <div className="flex justify-end gap-3">
            <button
              type="button"
              className="btn"
              onClick={() => {
                setTyped("");
                onClose();
              }}
            >
              Cancel
            </button>
            <button
              type="button"
              className={`btn ${request.danger ? "btn-danger" : "btn-primary"}`}
              disabled={!ok}
              onClick={() => {
                setTyped("");
                onClose();
                request.onConfirm();
              }}
            >
              {request.confirmLabel}
            </button>
          </div>
        </div>
      )}
    </Modal>
  );
}

export function SectionTitle({ icon, title, children }: { icon: IconName; title: string; children?: React.ReactNode }) {
  return (
    <div className="mb-3 flex flex-wrap items-center gap-3">
      <h2 className="font-pixel flex items-center gap-2 text-xl font-bold">
        <PixelIcon name={icon} size={18} /> {title}
      </h2>
      <div className="ml-auto flex flex-wrap items-center gap-2">{children}</div>
    </div>
  );
}
