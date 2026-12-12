// Input validation shared by the API routes (and reused for client-side hints).
import type { CanvasSize, PixelDoc, RegistrationInput } from "./types";
import { normalizePhone } from "./phone";
import { parseTimelapse } from "./timelapse";

const HEX = /^#[0-9a-f]{6}$/;

export function isCanvasSize(n: unknown): n is CanvasSize {
  return n === 32 || n === 64;
}

export function parsePixelDoc(value: unknown): PixelDoc | null {
  if (!value || typeof value !== "object") return null;
  const v = value as Record<string, unknown>;
  if (!isCanvasSize(v.size)) return null;
  if (!Array.isArray(v.colors) || v.colors.length > 512) return null;
  const colors = v.colors.map((c) => (typeof c === "string" ? c.toLowerCase() : ""));
  if (!colors.every((c) => HEX.test(c))) return null;
  if (!Array.isArray(v.data) || v.data.length !== v.size * v.size) return null;
  const max = colors.length;
  for (const k of v.data) if (!Number.isInteger(k) || k < 0 || k > max) return null;
  const doc: PixelDoc = { size: v.size, colors, data: v.data as number[] };
  if (v.timelapse !== undefined && v.timelapse !== null) {
    const timelapse = parseTimelapse(v.timelapse, v.size, max);
    if (!timelapse) return null;
    doc.timelapse = timelapse;
  }
  return doc;
}

export function cleanText(value: unknown, max: number): string {
  if (typeof value !== "string") return "";
  return value
    // Strip ASCII/C1 control chars, zero-width chars, and Unicode BiDi overrides.
    .replace(/[\u0000-\u001f\u007f-\u009f]/g, " ")
    .replace(/[\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max);
}

export type FieldErrors = Partial<Record<keyof RegistrationInput, string>>;

export const ACADEMIC_YEARS = [
  "1st year",
  "2nd year",
  "3rd year",
  "4th year",
  "5th year",
  "Master",
  "PhD",
  "Other",
];

export function parseRegistration(body: unknown): { value?: RegistrationInput; errors: FieldErrors } {
  const b = (body ?? {}) as Record<string, unknown>;
  const errors: FieldErrors = {};
  const fullName = cleanText(b.fullName, 80);
  const phone = normalizePhone(typeof b.phone === "string" ? b.phone : "");
  const field = cleanText(b.field, 80);
  const academicYear = cleanText(b.academicYear, 40);
  const affiliation = b.affiliation === "intern" || b.affiliation === "extern" ? b.affiliation : null;
  const school = cleanText(b.school, 120);

  if (fullName.length < 3 || !fullName.includes(" ")) errors.fullName = "Enter your first and last name.";
  if (!phone) errors.phone = "Enter a valid phone number, e.g. 06 12 34 56 78.";
  if (field.length < 2) errors.field = "Enter your field of study.";
  if (!ACADEMIC_YEARS.includes(academicYear)) errors.academicYear = "Choose your academic year.";
  if (!affiliation) errors.affiliation = "Choose Intern or Extern.";
  if (affiliation === "extern" && school.length < 2) errors.school = "Enter the name of your school.";

  if (Object.keys(errors).length) return { errors };
  return {
    errors,
    value: {
      fullName,
      phone: phone!,
      field,
      academicYear,
      affiliation: affiliation!,
      school: affiliation === "extern" ? school : null,
    },
  };
}
