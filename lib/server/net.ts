// Shared network / proxy trust helpers used by both proxy.ts and API routes
// so IP extraction, IPv6 normalization, and HTTPS detection never diverge.
import { isIP } from "node:net";
import type { NextRequest } from "next/server";

/**
 * Whether proxy headers (X-Real-IP, X-Forwarded-For, X-Forwarded-Proto,
 * X-Forwarded-Host) can be trusted. True only on Vercel or when TRUST_PROXY=1.
 */
export function behindTrustedProxy(): boolean {
  return process.env.VERCEL === "1" || process.env.TRUST_PROXY === "1";
}

/**
 * Canonicalizes an IP address string (IPv4 or IPv6): strips brackets and
 * IPv4-mapped IPv6 prefixes, lowercases, and compresses IPv6 to RFC 5952 form.
 */
export function normalizeIp(ip: string): string {
  const v = ip.trim().replace(/^\[|\]$/g, "").toLowerCase();
  if (!v) return "unknown";
  if (v.startsWith("::ffff:")) {
    const mapped = v.slice(7);
    if (isIP(mapped) === 4) return mapped;
  }
  const kind = isIP(v);
  if (kind === 4) return v;
  if (kind === 6) {
    try {
      const host = new URL(`http://[${v}]`).hostname.slice(1, -1);
      if (host.startsWith("::ffff:")) {
        // Convert ::ffff:XXYY:ZZWW back to dotted IPv4 if mapped.
        const parts = host.slice(7).split(":");
        if (parts.length === 2) {
          const hi = parseInt(parts[0], 16);
          const lo = parseInt(parts[1], 16);
          if (!Number.isNaN(hi) && !Number.isNaN(lo)) {
            return `${(hi >> 8) & 255}.${hi & 255}.${(lo >> 8) & 255}.${lo & 255}`;
          }
        }
      }
      return host;
    } catch {
      return v;
    }
  }
  return v;
}

/** Normalized set of IPs exempt from rate limits and automatic bans. */
export function exemptIps(): Set<string> {
  return new Set(
    (process.env.RATE_LIMIT_EXEMPT_IPS ?? "")
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean)
      .map(normalizeIp),
  );
}

let warned = false;
function warnUntrusted() {
  if (warned || process.env.NODE_ENV !== "production") return;
  warned = true;
  console.warn(
    "[security] Client IPs are not trusted (no Vercel, TRUST_PROXY unset): forwarded IP headers are ignored, and automatic IP bans / RATE_LIMIT_EXEMPT_IPS are disabled. Run behind a reverse proxy and set TRUST_PROXY=1.",
  );
}

/**
 * Extracts the client IP address.
 * - When NOT behind a trusted proxy: ignores client-spoofable X-Forwarded-For
 *   and X-Real-IP headers completely (returns "unknown") so callers cannot
 *   rotate headers to bypass per-IP rate limits.
 * - When behind a trusted proxy: respects TRUSTED_IP_HEADER ("x-forwarded-for"
 *   or "x-real-ip", defaulting to x-real-ip then rightmost x-forwarded-for hop).
 */
export function clientIp(headers: Headers): string {
  if (!behindTrustedProxy()) {
    warnUntrusted();
    return "unknown";
  }
  const mode = (process.env.TRUSTED_IP_HEADER ?? "").trim().toLowerCase();
  if (mode !== "x-forwarded-for") {
    const real = headers.get("x-real-ip")?.trim();
    if (real) return normalizeIp(real);
  }
  const xff = headers.get("x-forwarded-for");
  if (xff) {
    const parts = xff.split(",").map((s) => s.trim()).filter(Boolean);
    if (parts.length) return normalizeIp(parts[parts.length - 1]);
  }
  return "unknown";
}

/**
 * Whether the request reached the edge over HTTPS. Only trusts
 * X-Forwarded-Proto (first hop) when behind a trusted proxy.
 */
export function isHttps(req: NextRequest): boolean {
  if (behindTrustedProxy()) {
    const proto = (req.headers.get("x-forwarded-proto") ?? "").split(",")[0].trim().toLowerCase();
    if (proto) return proto === "https";
  }
  return req.nextUrl.protocol === "https:";
}
