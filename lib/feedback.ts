// Feedback form rules, shared by the browser (instant feedback) and the
// server (checked again on every request). The database checks them a third
// time (constraints on public.feedback).
import { cleanText } from "./validate";

export const FEEDBACK = {
  nameMax: 80,
  commentMin: 3,
  commentMax: 1000,
  maxImages: 3,
  /** Accepted photo types, before the browser shrinks them. */
  imageTypes: ["image/jpeg", "image/png", "image/webp"] as const,
  /** Largest photo picked on the device (before shrinking). */
  pickMaxBytes: 25 * 1024 * 1024,
  /** Largest photo sent to the server (after shrinking in the browser). */
  uploadMaxBytes: 900 * 1024,
  /** Longest side of a photo, in pixels. */
  imageMaxSide: 1600,
} as const;

export type FeedbackImageType = (typeof FEEDBACK.imageTypes)[number];

export type FeedbackInput = { fullName: string | null; rating: number; comment: string };
export type FeedbackField = "fullName" | "rating" | "comment" | "images";
export type FeedbackErrors = Partial<Record<FeedbackField, string>>;

/** Like cleanText, but keeps line breaks (at most one empty line in a row). */
export function cleanMultiline(value: unknown, max: number): string {
  if (typeof value !== "string") return "";
  return value
    .replace(/\r\n?/g, "\n")
    .replace(/[\u0000-\u0009\u000b-\u001f\u007f-\u009f]/g, " ")
    .replace(/[​-‏‪-‮⁦-⁩﻿]/g, "")
    .replace(/[^\S\n]+/g, " ")
    .replace(/ *\n */g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim()
    .slice(0, max)
    .trim();
}

/** Rating and comment are required; the name is optional. */
export function parseFeedback(body: unknown): { value?: FeedbackInput; errors: FeedbackErrors } {
  const b = (body && typeof body === "object" ? body : {}) as Record<string, unknown>;
  const errors: FeedbackErrors = {};

  const rating = b.rating;
  if (typeof rating !== "number" || !Number.isInteger(rating) || rating < 1 || rating > 5) {
    errors.rating = "Choose from 1 to 5 stars.";
  }

  const rawComment = typeof b.comment === "string" ? b.comment : "";
  const comment = cleanMultiline(rawComment, FEEDBACK.commentMax + 1);
  if (comment.length < FEEDBACK.commentMin) errors.comment = "Write a few words about your experience.";
  else if (comment.length > FEEDBACK.commentMax) errors.comment = `Keep it under ${FEEDBACK.commentMax} characters.`;

  const rawName = typeof b.fullName === "string" ? b.fullName : "";
  const fullName = cleanText(rawName, FEEDBACK.nameMax + 1);
  if (fullName.length > FEEDBACK.nameMax) errors.fullName = `Keep it under ${FEEDBACK.nameMax} characters.`;
  else if (fullName && !/\p{L}/u.test(fullName)) errors.fullName = "Enter a name, or leave this empty.";

  if (Object.keys(errors).length) return { errors };
  return { value: { fullName: fullName || null, rating: rating as number, comment }, errors };
}
