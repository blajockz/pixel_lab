// Phone numbers must strictly start with 06 or 07 and contain exactly 10 digits.

const VALID_PHONE = /^0[67]\d{8}$/;

export const PHONE_ERROR = "Phone number must start with 06 or 07 and be exactly 10 digits (e.g. 0612345678).";

/** Keeps digits only and clamps to at most 10 digits for form inputs. */
export function sanitizePhoneInput(input: string): string {
  return input.replace(/\D/g, "").slice(0, 10);
}

/** Returns the 10-digit canonical number (06/07 + 8 digits), or null if invalid. */
export function normalizePhone(input: string): string | null {
  const trimmed = input.trim();
  if (!trimmed) return null;
  // Allow only digits and common spacing/punctuation separators (no letters or '+' prefix).
  if (/[^\d\s.\-/()]/.test(trimmed)) return null;
  const digits = trimmed.replace(/\D/g, "");
  return VALID_PHONE.test(digits) ? digits : null;
}

/** Shows a canonical number with spaces, e.g. 06 12 34 56 78. */
export function formatPhone(canonical: string): string {
  if (/^0\d{9}$/.test(canonical)) return canonical.replace(/(\d{2})(?=\d)/g, "$1 ").trim();
  return canonical;
}

/** Hides most digits when a number has to be displayed (e.g. to organizers). */
export function maskPhone(canonical: string): string {
  if (canonical.length < 4) return "••••";
  return "•".repeat(canonical.length - 4) + canonical.slice(-4);
}
