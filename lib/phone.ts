// Phone numbers are compared in a canonical form so that "06 12 34 56 78",
// "+212 6-12-34-56-78" and "00212612345678" all match the same registration.

const MOROCCO = "212";

/** Returns the canonical form, or null if the input is not a plausible number. */
export function normalizePhone(input: string): string | null {
  const trimmed = input.trim();
  if (!trimmed) return null;
  if (/[^\d\s+().\-/]/.test(trimmed)) return null;
  // '+' is only valid as the leading international prefix.
  const plusIndex = trimmed.indexOf("+");
  if (plusIndex > 0 || (plusIndex === 0 && trimmed.indexOf("+", 1) !== -1)) return null;

  let digits = trimmed.replace(/\D/g, "");
  const international = trimmed.startsWith("+") || digits.startsWith("00");
  if (digits.startsWith("00")) digits = digits.slice(2);
  if (!digits || /^0+$/.test(digits)) return null;

  // Moroccan numbers: +212 6XXXXXXXX or +212 06XXXXXXXX → 06XXXXXXXX
  if (digits.startsWith(MOROCCO) && digits.length === 12) {
    return "0" + digits.slice(3);
  }
  if (digits.startsWith(MOROCCO + "0") && digits.length === 13) {
    return "0" + digits.slice(4);
  }
  if (!international && digits.length === 10 && digits.startsWith("0")) {
    return digits;
  }
  // Other international numbers (E.164 allows 8–15 digits, never leading 0).
  if (international && !digits.startsWith("0") && digits.length >= 8 && digits.length <= 15) {
    return "+" + digits;
  }
  return null;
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
