"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { adminClearFeedback, adminDeleteFeedback, ApiError, feedbackPhotoUrl, getAdminFeedback, type FeedbackItem } from "@/lib/api";
import type { AdminSnapshot } from "@/lib/api-types";
import { Card, Stat } from "../organizer/organizer";
import { PixelIcon } from "../pixel-icon";
import type { Act, AskConfirm } from "./admin";
import { downloadCsv, fmtTime, RowButton, SectionTitle } from "./shared";

function Stars({ value, size = 14 }: { value: number; size?: number }) {
  return (
    <span className="inline-flex gap-0.5" role="img" aria-label={`${value} out of 5 stars`}>
      {[1, 2, 3, 4, 5].map((n) => (
        <PixelIcon key={n} name="star" size={size} className={n <= value ? "text-sun" : "text-[#4a4560]"} />
      ))}
    </span>
  );
}

/** Visitor feedback from /feedback (QR code on /qr): ratings, comments, photos. */
export function FeedbackAdmin({ snap, act, ask }: { snap: AdminSnapshot; act: Act; ask: AskConfirm }) {
  const [items, setItems] = useState<FeedbackItem[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [stars, setStars] = useState(0);
  const [photo, setPhoto] = useState<{ id: string; n: number; count: number } | null>(null);

  const load = useCallback(async () => {
    try {
      setItems(await getAdminFeedback());
      setError(null);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Feedback could not be loaded.");
    }
  }, []);

  // Reload when the count in the snapshot changes (new feedback, deletions).
  useEffect(() => {
    let alive = true;
    getAdminFeedback()
      .then((list) => alive && (setItems(list), setError(null)))
      .catch((err) => alive && setError(err instanceof ApiError ? err.message : "Feedback could not be loaded."));
    return () => {
      alive = false;
    };
  }, [snap.feedbackCount]);

  const all = items ?? [];
  const average = all.length ? all.reduce((s, f) => s + f.rating, 0) / all.length : 0;
  const dist = [5, 4, 3, 2, 1].map((n) => ({ n, count: all.filter((f) => f.rating === n).length }));
  const list = all.filter((f) => !stars || f.rating === stars);
  const withPhotos = all.filter((f) => f.images > 0).length;

  return (
    <div className="space-y-4">
      <SectionTitle icon="star" title="Feedback">
        <Link href="/qr" target="_blank" className="btn btn-sm btn-cyan">
          <PixelIcon name="qr" size={14} /> QR code
        </Link>
        <Link href="/feedback" target="_blank" className="btn btn-sm btn-ghost">
          <PixelIcon name="eye" size={14} /> Open form
        </Link>
        <button
          type="button"
          className="btn btn-sm btn-ghost"
          disabled={!all.length}
          onClick={() =>
            downloadCsv(
              [
                ["Time", "Rating", "Full name", "Comment", "Photos"],
                ...all.map((f) => [new Date(f.createdAt).toLocaleString(), f.rating, f.fullName ?? "", f.comment, f.images]),
              ],
              "pixel-lab-feedback.csv",
            )
          }
        >
          <PixelIcon name="download" size={14} /> CSV
        </button>
        <button
          type="button"
          className="btn btn-sm btn-danger"
          disabled={!all.length}
          onClick={() =>
            ask({
              title: "Delete all feedback?",
              danger: true,
              typeToConfirm: "DELETE",
              confirmLabel: "Delete all",
              message: `All ${all.length} feedback entries and their photos are deleted for good. Download the CSV first if you want to keep them.`,
              onConfirm: async () => {
                if (await act(() => adminClearFeedback(), "All feedback deleted")) void load();
              },
            })
          }
        >
          <PixelIcon name="trash" size={14} /> Delete all
        </button>
      </SectionTitle>

      <p className="text-sm text-lilac">
        People scan the QR code on <code>/qr</code> (project it or print it) and land on <code>/feedback</code>: a star
        rating and a comment are required, the name and up to 3 photos are optional. No account is needed.
      </p>

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Stat label="Feedback" value={all.length} />
        <Stat label="Average" value={all.length ? `${average.toFixed(1)} / 5` : "—"} />
        <Stat label="5 stars" value={dist[0].count} />
        <Stat label="With photos" value={withPhotos} />
      </div>

      <Card title="Ratings" icon="star">
        <ul className="space-y-1.5 text-sm">
          {dist.map(({ n, count }) => (
            <li key={n} className="flex items-center gap-3">
              <Stars value={n} size={12} />
              <span className="h-3 flex-1 border-2 border-ink bg-night-3">
                <span className="block h-full bg-sun" style={{ width: `${all.length ? (count / all.length) * 100 : 0}%` }} />
              </span>
              <span className="w-8 text-right font-mono">{count}</span>
            </li>
          ))}
        </ul>
      </Card>

      <div className="flex flex-wrap gap-1.5" role="group" aria-label="Filter by rating">
        {[0, 5, 4, 3, 2, 1].map((n) => (
          <button key={n} type="button" className="btn btn-sm btn-ghost !min-h-10" aria-pressed={stars === n} onClick={() => setStars(n)}>
            {n === 0 ? "All" : `${n} ★`}
          </button>
        ))}
      </div>

      {error && (
        <p className="panel-dark p-4 text-center text-danger" role="alert">
          {error}{" "}
          <button type="button" className="underline" onClick={() => void load()}>
            Retry
          </button>
        </p>
      )}
      {items === null && !error ? (
        <p className="panel-dark p-6 text-center">Loading…</p>
      ) : list.length === 0 ? (
        <p className="panel-dark p-6 text-center">{all.length ? "No feedback with this rating." : "No feedback yet."}</p>
      ) : (
        <ul className="grid gap-3 lg:grid-cols-2">
          {list.map((f) => (
            <li key={f.id} className="panel-dark flex flex-col gap-2 p-3">
              <div className="flex flex-wrap items-center gap-2">
                <Stars value={f.rating} />
                <span className="font-semibold">{f.fullName ?? <span className="text-lilac italic">Anonymous</span>}</span>
                <span className="ml-auto text-xs text-lilac">{fmtTime(f.createdAt)}</span>
                <RowButton
                  icon="trash"
                  label="Delete"
                  tone="danger"
                  onClick={() =>
                    ask({
                      title: "Delete this feedback?",
                      danger: true,
                      confirmLabel: "Delete",
                      message: "The comment and its photos are deleted for good.",
                      onConfirm: async () => {
                        if (await act(() => adminDeleteFeedback(f.id), "Feedback deleted")) {
                          setItems((l) => l?.filter((x) => x.id !== f.id) ?? l);
                        }
                      },
                    })
                  }
                />
              </div>
              <p className="whitespace-pre-wrap break-words leading-relaxed">{f.comment}</p>
              {f.images > 0 && (
                <div className="flex gap-2">
                  {Array.from({ length: f.images }, (_, i) => (
                    <button
                      key={i}
                      type="button"
                      className="h-20 w-20 overflow-hidden border-2 border-ink bg-night-3 hover:-translate-y-px"
                      onClick={() => setPhoto({ id: f.id, n: i + 1, count: f.images })}
                      aria-label={`Open photo ${i + 1}`}
                    >
                      {/* eslint-disable-next-line @next/next/no-img-element -- private, authenticated image route */}
                      <img src={feedbackPhotoUrl(f.id, i + 1)} alt="" loading="lazy" className="h-full w-full object-cover" />
                    </button>
                  ))}
                </div>
              )}
            </li>
          ))}
        </ul>
      )}

      {photo && (
        <div
          className="fixed inset-0 z-50 flex h-dvh flex-col items-center justify-center gap-3 overflow-hidden bg-[rgba(11,8,32,0.88)] p-4"
          style={{
            paddingTop: "max(1rem, env(safe-area-inset-top))",
            paddingBottom: "max(1rem, env(safe-area-inset-bottom))",
          }}
          role="dialog"
          aria-modal="true"
          aria-label={`Photo ${photo.n} of ${photo.count}`}
          onClick={() => setPhoto(null)}
          onKeyDown={(e) => {
            if (e.key === "Escape") setPhoto(null);
            if (e.key === "ArrowRight" && photo.n < photo.count) setPhoto({ ...photo, n: photo.n + 1 });
            if (e.key === "ArrowLeft" && photo.n > 1) setPhoto({ ...photo, n: photo.n - 1 });
          }}
        >
          <div className="flex min-h-0 w-full flex-1 items-center justify-center">
            {/* eslint-disable-next-line @next/next/no-img-element -- private, authenticated image route */}
            <img
              src={feedbackPhotoUrl(photo.id, photo.n)}
              alt={`Feedback photo ${photo.n}`}
              className="max-h-full max-w-full border-4 border-ink object-contain"
              onClick={(e) => e.stopPropagation()}
            />
          </div>
          <div className="flex shrink-0 flex-wrap justify-center gap-2" onClick={(e) => e.stopPropagation()}>
            <button type="button" className="btn btn-sm" disabled={photo.n <= 1} onClick={() => setPhoto({ ...photo, n: photo.n - 1 })}>
              Previous
            </button>
            <span className="font-pixel self-center text-cream">
              {photo.n} / {photo.count}
            </span>
            <button type="button" className="btn btn-sm" disabled={photo.n >= photo.count} onClick={() => setPhoto({ ...photo, n: photo.n + 1 })}>
              Next
            </button>
            <button type="button" className="btn btn-sm btn-primary" autoFocus onClick={() => setPhoto(null)}>
              <PixelIcon name="close" size={12} /> Close
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
