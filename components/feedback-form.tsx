"use client";

import { useEffect, useRef, useState } from "react";
import { ApiError, sendFeedback } from "@/lib/api";
import type { FeedbackBody } from "@/lib/api-types";
import { FEEDBACK, parseFeedback, type FeedbackErrors, type FeedbackField } from "@/lib/feedback";
import { PixelIcon } from "./pixel-icon";

const RATING_WORDS = ["", "Disappointing", "Could be better", "Good", "Great", "Loved it!"];

type Photo = { id: number; url: string; type: "image/jpeg"; data: string; bytes: number };

/** Reads a Blob as base64 (without the data: prefix). */
function toBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result).split(",", 2)[1] ?? "");
    r.onerror = () => reject(r.error);
    r.readAsDataURL(blob);
  });
}

const toBlob = (canvas: HTMLCanvasElement, quality: number) =>
  new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", quality));

type DecodedImage = {
  source: CanvasImageSource;
  width: number;
  height: number;
  cleanup: () => void;
};

/**
 * Decodes an uploaded image across all mobile OSs:
 * 1) createImageBitmap with EXIF orientation (modern Chrome/Safari/Firefox)
 * 2) plain createImageBitmap (older iOS/WebViews that reject the options bag)
 * 3) HTMLImageElement via object URL (fallback for WebViews/Safari HEIC quirks)
 */
async function decodeImage(file: File): Promise<DecodedImage> {
  if (typeof createImageBitmap === "function") {
    try {
      const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
      return { source: bitmap, width: bitmap.width, height: bitmap.height, cleanup: () => bitmap.close() };
    } catch {
      try {
        const bitmap = await createImageBitmap(file);
        return { source: bitmap, width: bitmap.width, height: bitmap.height, cleanup: () => bitmap.close() };
      } catch {
        // Fall through to <img> decoding.
      }
    }
  }
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error("decode failed"));
      el.src = url;
    });
    const width = img.naturalWidth || img.width;
    const height = img.naturalHeight || img.height;
    if (!width || !height) throw new Error("empty image");
    return { source: img, width, height, cleanup: () => URL.revokeObjectURL(url) };
  } catch {
    URL.revokeObjectURL(url);
    throw new Error("This photo format can't be read here. Try a JPEG or PNG.");
  }
}

/**
 * Shrinks a photo in the browser (phones take 5–15 MB pictures): at most
 * 1600 px, JPEG, under the upload limit. Drawing it on a canvas also drops
 * the EXIF data (location…); the server re-encodes it once more anyway.
 */
async function shrink(file: File): Promise<Blob> {
  if (file.type && !file.type.startsWith("image/")) throw new Error("Only photos can be added.");
  if (file.size > FEEDBACK.pickMaxBytes) throw new Error("This photo is too large.");
  const decoded = await decodeImage(file);
  let side: number = FEEDBACK.imageMaxSide;
  try {
    for (let attempt = 0; attempt < 4; attempt++) {
      const scale = Math.min(1, side / Math.max(decoded.width, decoded.height));
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round(decoded.width * scale));
      canvas.height = Math.max(1, Math.round(decoded.height * scale));
      const ctx = canvas.getContext("2d");
      if (!ctx) throw new Error("This photo could not be prepared.");
      ctx.fillStyle = "#fff"; // transparent PNGs: white background in JPEG
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(decoded.source, 0, 0, canvas.width, canvas.height);
      for (const q of [0.85, 0.75, 0.6]) {
        const blob = await toBlob(canvas, q);
        if (blob && blob.size <= FEEDBACK.uploadMaxBytes) return blob;
      }
      side = Math.round(side * 0.75);
    }
  } finally {
    decoded.cleanup();
  }
  throw new Error("This photo is too large.");
}

/** 1–5 stars, as a radio group (keyboard: arrows; screen readers: "3 stars, Good"). */
function StarRating({
  value,
  onChange,
  invalid,
}: {
  value: number;
  onChange: (v: number) => void;
  invalid: boolean;
}) {
  const [hover, setHover] = useState(0);
  const shown = hover || value;
  return (
    <fieldset aria-describedby={invalid ? "fb-rating-error" : undefined} aria-invalid={invalid}>
      <legend className="label">
        How was Pixel Lab? <span className="text-[#b3122e]">*</span>
      </legend>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <div className="flex gap-1" role="radiogroup" aria-required="true" onMouseLeave={() => setHover(0)}>
          {[1, 2, 3, 4, 5].map((n) => (
            <label
              key={n}
              className={`grid h-12 w-12 cursor-pointer place-items-center border-[3px] border-ink transition-transform duration-75 has-[:focus-visible]:outline-3 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-cyan sm:h-14 sm:w-14 ${
                n <= shown ? "bg-sun text-ink shadow-[3px_3px_0_#0b0820]" : "bg-white text-[#c9c3d9] shadow-[3px_3px_0_#0b0820]"
              } ${hover === n ? "-translate-y-0.5" : ""}`}
              onMouseEnter={() => setHover(n)}
            >
              <input
                id={n === 1 ? "fb-rating" : undefined}
                type="radio"
                name="rating"
                value={n}
                className="sr-only"
                checked={value === n}
                onChange={() => onChange(n)}
                aria-label={`${n} star${n > 1 ? "s" : ""}, ${RATING_WORDS[n]}`}
              />
              <PixelIcon name="star" size={28} />
            </label>
          ))}
        </div>
        <span className="font-pixel min-h-6 text-lg font-semibold" aria-hidden>
          {RATING_WORDS[shown]}
        </span>
      </div>
    </fieldset>
  );
}

/** Public feedback form (/feedback, opened from the QR code on /qr). */
export function FeedbackForm() {
  const [rating, setRating] = useState(0);
  const [comment, setComment] = useState("");
  const [fullName, setFullName] = useState("");
  const [photos, setPhotos] = useState<Photo[]>([]);
  const [preparing, setPreparing] = useState(0);
  const [errors, setErrors] = useState<FeedbackErrors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const nextId = useRef(1);
  const urls = useRef(new Set<string>());

  // Free the photo previews when leaving the page.
  useEffect(() => {
    const all = urls.current;
    return () => all.forEach((u) => URL.revokeObjectURL(u));
  }, []);

  const clearError = (key: FeedbackField) => {
    if (errors[key]) setErrors((e) => ({ ...e, [key]: undefined }));
  };

  async function addPhotos(files: FileList | null) {
    if (!files?.length) return;
    clearError("images");
    const room = FEEDBACK.maxImages - photos.length - preparing;
    const picked = Array.from(files).slice(0, Math.max(0, room));
    if (files.length > picked.length) {
      setErrors((e) => ({ ...e, images: `You can add up to ${FEEDBACK.maxImages} photos.` }));
    }
    setPreparing((n) => n + picked.length);
    for (const file of picked) {
      try {
        const blob = await shrink(file);
        const url = URL.createObjectURL(blob);
        urls.current.add(url);
        const data = await toBase64(blob);
        const photo: Photo = { id: nextId.current++, url, type: "image/jpeg", data, bytes: blob.size };
        setPhotos((p) => [...p, photo]);
      } catch (err) {
        setErrors((e) => ({ ...e, images: err instanceof Error ? err.message : "This photo could not be added." }));
      } finally {
        setPreparing((n) => n - 1);
      }
    }
  }

  function removePhoto(id: number) {
    setPhotos((list) => {
      const gone = list.find((p) => p.id === id);
      if (gone) {
        URL.revokeObjectURL(gone.url);
        urls.current.delete(gone.url);
      }
      return list.filter((p) => p.id !== id);
    });
    clearError("images");
  }

  function focusFirstError(errs: FeedbackErrors) {
    const order: FeedbackField[] = ["rating", "comment", "fullName", "images"];
    const key = order.find((k) => errs[k]);
    if (key === "images") fileInput.current?.focus();
    else if (key) document.getElementById(`fb-${key}`)?.focus();
  }

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    // Honeypot: people never see this field; naive bots fill it in.
    const website = String(new FormData(e.currentTarget).get("website") ?? "");
    setFormError(null);
    const local = parseFeedback({ rating, comment, fullName });
    if (!local.value) {
      setErrors(local.errors);
      focusFirstError(local.errors);
      return;
    }
    if (preparing) return;
    setBusy(true);
    try {
      const body: FeedbackBody = {
        rating,
        comment,
        ...(fullName.trim() ? { fullName } : {}),
        ...(photos.length ? { images: photos.map((p) => ({ type: p.type, data: p.data })) } : {}),
        ...(website ? { website } : {}),
      };
      await sendFeedback(body);
      photos.forEach((p) => {
        URL.revokeObjectURL(p.url);
        urls.current.delete(p.url);
      });
      setSent(true);
      window.scrollTo({ top: 0 });
    } catch (err) {
      if (err instanceof ApiError && err.fields) {
        const fields = err.fields as FeedbackErrors;
        setErrors(fields);
        focusFirstError(fields);
      } else {
        setFormError(err instanceof Error ? err.message : "Your feedback could not be sent. Please try again.");
      }
    } finally {
      setBusy(false);
    }
  }

  if (sent) {
    return (
      <section className="panel pop-in w-full max-w-xl" aria-labelledby="fb-thanks">
        <div className="panel-header">
          <PixelIcon name="heart" size={18} />
          <h2 id="fb-thanks">Thank you!</h2>
        </div>
        <div className="space-y-4 p-6 text-center">
          <div className="flex justify-center gap-1 text-sun" aria-label={`${rating} out of 5 stars`}>
            {[1, 2, 3, 4, 5].map((n) => (
              <PixelIcon key={n} name="star" size={30} className={n <= rating ? "" : "text-[#c9c3d9]"} />
            ))}
          </div>
          <p className="text-lg leading-relaxed">
            Your feedback reached the N7GD team. It helps us make the next Pixel Lab even better.
          </p>
          <button
            type="button"
            className="btn btn-ghost"
            onClick={() => {
              setRating(0);
              setComment("");
              setFullName("");
              setPhotos([]);
              setErrors({});
              setSent(false);
            }}
          >
            <PixelIcon name="plus" size={14} /> Send another
          </button>
        </div>
      </section>
    );
  }

  const left = FEEDBACK.commentMax - comment.length;
  const full = photos.length + preparing >= FEEDBACK.maxImages;

  return (
    <section className="panel pop-in w-full max-w-xl" aria-labelledby="fb-title">
      <div className="panel-header">
        <PixelIcon name="star" size={18} />
        <h2 id="fb-title">Share your feedback</h2>
      </div>

      <form onSubmit={onSubmit} noValidate className="space-y-5 p-5 sm:p-6">
        <div aria-hidden="true" className="pointer-events-none absolute -left-[9999px] h-px w-px overflow-hidden opacity-0">
          <label htmlFor="fb-website">Website (leave empty)</label>
          <input id="fb-website" name="website" type="text" tabIndex={-1} autoComplete="off" defaultValue="" />
        </div>

        <div>
          <StarRating
            value={rating}
            invalid={!!errors.rating}
            onChange={(v) => {
              setRating(v);
              clearError("rating");
            }}
          />
          {errors.rating && (
            <p id="fb-rating-error" className="field-error">
              {errors.rating}
            </p>
          )}
        </div>

        <div>
          <label htmlFor="fb-comment" className="label">
            Your comment <span className="text-[#b3122e]">*</span>
          </label>
          <textarea
            id="fb-comment"
            className="input min-h-32 resize-y leading-relaxed"
            rows={5}
            maxLength={FEEDBACK.commentMax}
            placeholder="What did you enjoy? What could we improve?"
            value={comment}
            onChange={(e) => {
              setComment(e.target.value);
              clearError("comment");
            }}
            aria-invalid={!!errors.comment}
            aria-describedby={errors.comment ? "fb-comment-error fb-comment-count" : "fb-comment-count"}
          />
          <div className="flex items-start gap-3">
            {errors.comment && (
              <p id="fb-comment-error" className="field-error flex-1">
                {errors.comment}
              </p>
            )}
            <p id="fb-comment-count" className={`ml-auto mt-1 text-xs ${left < 50 ? "font-semibold text-[#b3122e]" : "text-muted"}`}>
              {left} characters left
            </p>
          </div>
        </div>

        <div>
          <label htmlFor="fb-fullName" className="label">
            Full name <span className="font-sans text-sm font-normal text-muted">(optional)</span>
          </label>
          <input
            id="fb-fullName"
            className="input"
            autoComplete="name"
            maxLength={FEEDBACK.nameMax}
            placeholder="Leave empty to stay anonymous"
            value={fullName}
            onChange={(e) => {
              setFullName(e.target.value);
              clearError("fullName");
            }}
            aria-invalid={!!errors.fullName}
            aria-describedby={errors.fullName ? "fb-fullName-error" : undefined}
          />
          {errors.fullName && (
            <p id="fb-fullName-error" className="field-error">
              {errors.fullName}
            </p>
          )}
        </div>

        <div>
          <p className="label" id="fb-photos-label">
            Photos <span className="font-sans text-sm font-normal text-muted">(optional, up to {FEEDBACK.maxImages})</span>
          </p>
          <div className="grid grid-cols-3 gap-3" aria-labelledby="fb-photos-label">
            {photos.map((p, i) => (
              <div key={p.id} className="relative aspect-square border-[3px] border-ink bg-night-3 shadow-[3px_3px_0_#0b0820]">
                {/* eslint-disable-next-line @next/next/no-img-element -- local blob: preview */}
                <img src={p.url} alt={`Photo ${i + 1}`} className="h-full w-full object-cover" />
                <button
                  type="button"
                  className="absolute -right-2 -top-2 grid h-10 w-10 cursor-pointer place-items-center border-[3px] border-ink bg-[#ffd6dc] text-ink sm:h-8 sm:w-8"
                  aria-label={`Remove photo ${i + 1}`}
                  onClick={() => removePhoto(p.id)}
                >
                  <PixelIcon name="close" size={12} />
                </button>
              </div>
            ))}
            {Array.from({ length: preparing }, (_, i) => (
              <div
                key={`prep-${i}`}
                className="grid aspect-square place-items-center border-[3px] border-dashed border-ink bg-cream-2 text-sm font-semibold"
                aria-live="polite"
              >
                Preparing…
              </div>
            ))}
            {!full && (
              <button
                type="button"
                className="grid aspect-square cursor-pointer place-items-center gap-1 border-[3px] border-dashed border-ink bg-white p-2 text-center text-sm font-semibold text-ink hover:bg-cream-2 focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-cyan"
                onClick={() => fileInput.current?.click()}
                aria-describedby={errors.images ? "fb-images-error" : undefined}
              >
                <span className="flex flex-col items-center gap-1">
                  <PixelIcon name="plus" size={22} />
                  Add photo
                </span>
              </button>
            )}
          </div>
          <input
            ref={fileInput}
            type="file"
            accept="image/*"
            multiple
            className="sr-only"
            tabIndex={-1}
            aria-hidden="true"
            onChange={(e) => {
              void addPhotos(e.target.files);
              e.target.value = "";
            }}
          />
          {errors.images && (
            <p id="fb-images-error" className="field-error">
              {errors.images}
            </p>
          )}
        </div>

        {formError && (
          <p className="field-error" role="alert">
            {formError}
          </p>
        )}

        <button type="submit" className="btn btn-primary btn-lg w-full" disabled={busy || preparing > 0}>
          {busy ? "Sending…" : preparing ? "Preparing photos…" : (
            <>
              <PixelIcon name="send" size={18} /> Send feedback
            </>
          )}
        </button>
        <p className="text-center text-xs text-muted">
          <span className="text-[#b3122e]">*</span> Required. Your feedback is only read by the N7GD team.
        </p>
      </form>
    </section>
  );
}
