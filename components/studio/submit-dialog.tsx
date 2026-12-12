"use client";

import { useState } from "react";
import { ApiError, submit, type Me } from "@/lib/api";
import { categoryName } from "@/lib/catalog";
import { downloadCollectorCard } from "@/lib/collector-card";
import { isEmptyGrid, type Grid } from "@/lib/pixels";
import { attachTimelapse } from "@/lib/timelapse";
import type { CanvasSize, ParticipantView, PixelDoc } from "@/lib/types";
import { Artwork } from "../artwork";
import { PixelIcon } from "../pixel-icon";
import { Modal } from "../ui";

type Props = {
  open: boolean;
  onClose: () => void;
  participant: ParticipantView;
  grid: Grid;
  size: CanvasSize;
  snapshots?: PixelDoc[];
  before: PixelDoc | null;
  constraintName: string | null;
  compliance: string | null;
  submissionsOpen: boolean;
  submission: Me["submission"];
  onSubmitted: (s: NonNullable<Me["submission"]>) => void;
  onUnauthorized: () => void;
};

/** Preview, title and final submission (separate from autosave). */
export function SubmitDialog(props: Props) {
  return (
    <Modal open={props.open} onClose={props.onClose} title="Submit your artwork" icon="send" wide>
      {props.open && <SubmitDialogBody {...props} />}
    </Modal>
  );
}

function SubmitDialogBody({
  onClose,
  participant,
  grid,
  size,
  snapshots,
  before,
  constraintName,
  compliance,
  submissionsOpen,
  submission,
  onSubmitted,
  onUnauthorized,
}: Props) {
  const [title, setTitle] = useState(submission?.title ?? "");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [justSubmitted, setJustSubmitted] = useState(false);
  const empty = isEmptyGrid(grid);
  const doc = attachTimelapse(grid, size, snapshots ?? []);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (title.trim().length < 2) {
      setError("Give your artwork a title (2 characters or more).");
      return;
    }
    setBusy(true);
    try {
      const s = await submit(title, doc);
      onSubmitted(s);
      setJustSubmitted(true);
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) onUnauthorized();
      setError(
        err instanceof ApiError && err.status === 0
          ? "You are offline. Your work is safe on this device: try again when the connection is back."
          : err instanceof Error
            ? err.message
            : "Submission failed.",
      );
    } finally {
      setBusy(false);
    }
  }

  return justSubmitted && submission ? (
    <div className="space-y-4 text-center">
      <p className="pixel-title text-4xl">#{submission.number}</p>
      <p className="text-lg">
        <strong>{submission.title}</strong> is in the gallery list. You can still improve it and submit again while
        submissions are open: your entry will be replaced.
      </p>
      <div className="flex flex-wrap justify-center gap-3">
        <button
          type="button"
          className="btn btn-cyan"
          onClick={() =>
            void downloadCollectorCard({
              doc,
              title: submission.title,
              pseudonym: participant.pseudonym ?? "Artist",
              category: participant.category,
              number: submission.number,
              constraintName,
            })
          }
        >
          <PixelIcon name="star" size={16} /> Download Collector Card
        </button>
        <button type="button" className="btn btn-primary" onClick={onClose} autoFocus>
          Back to my canvas
        </button>
      </div>
    </div>
  ) : (
    <form onSubmit={onSubmit} noValidate className="grid gap-5 sm:grid-cols-[1fr_1fr]">
      <div className="space-y-3">
        {before ? (
          <div className="grid grid-cols-2 gap-3">
            <figure>
              <Artwork doc={before} label="Before the constraint" />
              <figcaption className="mt-1 text-center text-xs font-semibold">Before constraint</figcaption>
            </figure>
            <figure>
              <Artwork doc={doc} label="Your artwork now" />
              <figcaption className="mt-1 text-center text-xs font-semibold">After</figcaption>
            </figure>
          </div>
        ) : (
          <Artwork doc={doc} label="Preview of your artwork" />
        )}
        <p className="text-center text-xs text-muted">
          {size}×{size} · exported as PNG
        </p>
      </div>

      <div className="flex flex-col gap-4">
        <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-sm">
          <dt className="font-semibold">Artist</dt>
          <dd>{participant.pseudonym}</dd>
          <dt className="font-semibold">Category</dt>
          <dd>{categoryName(participant.category)}</dd>
          <dt className="font-semibold">Constraint</dt>
          <dd>{constraintName ?? "—"}</dd>
        </dl>
        <div>
          <label htmlFor="art-title" className="label">
            Title of your artwork
          </label>
          <input
            id="art-title"
            className="input"
            maxLength={40}
            placeholder="e.g. Midnight Potion"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            aria-invalid={!!error}
          />
        </div>
        {compliance && (
          <p className="border-2 border-ink bg-sun px-3 py-2 text-sm">
            ⚠ {compliance} You can still submit; the jury will judge how the constraint was used.
          </p>
        )}
        {!submissionsOpen && (
          <p className="border-2 border-dashed border-ink bg-cream-2 px-3 py-2 text-sm">
            Submissions are not open yet. Keep drawing: the team will open them at the end of the challenge.
          </p>
        )}
        {submission && (
          <p className="text-sm">
            Already submitted as <strong>#{submission.number}</strong> “{submission.title}”. Submitting again replaces
            it.
          </p>
        )}
        {error && (
          <p className="field-error" role="alert">
            {error}
          </p>
        )}
        <button
          type="submit"
          className="btn btn-magenta btn-lg mt-auto w-full"
          disabled={busy || empty || !submissionsOpen}
        >
          {busy ? "Sending…" : empty ? "Canvas is empty" : submission ? "Submit again" : "Submit"}
        </button>
      </div>
    </form>
  );
}
