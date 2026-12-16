// First line of defence, before any page or API route runs:
//   - bounded flood limiter (in memory, per instance): per valid session
//     token and per IP, with time-throttled sweep and hard memory cap;
//   - API hygiene: allowed methods, Content-Length validation and size cap;
//   - security headers, including the Content-Security-Policy and HSTS.
// Persistent limits and admin-manageable IP bans live in Postgres
// (lib/server/security.ts).
import { NextResponse, type NextRequest } from "next/server";
import { behindTrustedProxy, clientIp, exemptIps, isHttps } from "@/lib/server/net";

type Window = { start: number; count: number };
const windows = new Map<string, Window>();
const WINDOW_MS = 60_000;
const MAX_WINDOWS = 20_000;
const SWEEP_INTERVAL_MS = 10_000;
let lastSweep = 0;

// One venue = many participants behind the same public IP (NAT), so the
// per-IP ceiling stays generous enough for a shared Wi-Fi room while each
// session is throttled much more strictly to protect database Disk IO.
const LIMITS = {
  apiPerSession: 180,
  // ~100 devices polling every 3–5s + occasional actions ≈ 2,000/min: keep headroom without allowing floods.
  apiPerIp: 9000,
  pagesPerIp: 2000,
};

const TOKEN_RE = /^[A-Za-z0-9_-]{43}$/;

function validSessionCookie(req: NextRequest): string | null {
  for (const name of ["__Host-pl_sid", "pl_sid", "__Host-pl_team", "pl_team"]) {
    const v = req.cookies.get(name)?.value;
    if (v && TOKEN_RE.test(v)) return v;
  }
  return null;
}

/** Counts a hit; returns the seconds to wait if over `max`, else 0. */
function hit(key: string, max: number, now: number): number {
  let w = windows.get(key);
  if (!w || now - w.start >= WINDOW_MS) {
    if (!w && windows.size >= MAX_WINDOWS) {
      // Hard cap on memory: evict oldest entry in O(1).
      const oldest = windows.keys().next().value;
      if (oldest !== undefined) windows.delete(oldest);
    }
    w = { start: now, count: 0 };
    windows.set(key, w);
  }
  w.count++;
  return w.count > max ? Math.ceil((w.start + WINDOW_MS - now) / 1000) : 0;
}

function sweep(now: number) {
  if (windows.size < 4_000 || now - lastSweep < SWEEP_INTERVAL_MS) return;
  lastSweep = now;
  for (const [k, w] of windows) if (now - w.start >= WINDOW_MS) windows.delete(k);
}

function tooMany(retryAfter: number, api: boolean) {
  const body = api
    ? JSON.stringify({ error: "Too many requests. Please slow down.", retryAfter })
    : "Too many requests. Please wait a moment and reload.";
  return new NextResponse(body, {
    status: 429,
    headers: {
      "Retry-After": String(retryAfter),
      "Content-Type": api ? "application/json" : "text/plain; charset=utf-8",
      "Cache-Control": "no-store",
    },
  });
}

const API_METHODS = new Set(["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS"]);
// Pages are only read: the app has no Server Actions, so anything else is a probe.
const PAGE_METHODS = new Set(["GET", "HEAD"]);
const MAX_URL_LENGTH = 2048;
// What vulnerability scanners look for (secrets, source, other stacks): answered
// with a bare 404 before any rendering or database work.
const PROBE_RE =
  /(^|\/)\.(?!well-known\/)|\.(php\d?|aspx?|jsp|cgi|pl|env|ini|sql|bak|old|orig|swp|log|ya?ml|toml|lock|map|ts|tsx|py|sh|conf|config|git|svn|ds_store)$|^\/(wp-|wordpress|phpmyadmin|pma|cgi-bin|vendor|node_modules|server-status|actuator|xmlrpc|owa|boaform|hnap1|solr|jenkins|console|telescope|debug|_profiler)/i;
// Developer-only pages: invisible online unless a team member is signed in.
const DEV_ONLY = ["/docs"];
const MAX_API_BODY = 30_000_000; // backup restore; each route has its own lower cap

function securityHeaders(res: NextResponse, req: NextRequest) {
  const https = isHttps(req);
  const dev = process.env.NODE_ENV === "development";
  const csp = [
    "default-src 'self'",
    // Next.js bootstraps the page with small inline scripts; external
    // scripts are only ours (and carry SRI hashes).
    `script-src 'self' 'unsafe-inline'${dev ? " 'unsafe-eval'" : ""}`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "font-src 'self'",
    "connect-src 'self'",
    "media-src 'self'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
    "frame-src 'none'",
    "worker-src 'self' blob:",
    // No inline event handlers (onclick=…): React never uses them, injected HTML would.
    "script-src-attr 'none'",
    "manifest-src 'self'",
    ...(https ? ["upgrade-insecure-requests"] : []),
  ].join("; ");
  const h = res.headers;
  h.set("Content-Security-Policy", csp);
  h.set("X-Content-Type-Options", "nosniff");
  h.set("X-Frame-Options", "DENY");
  h.set("Referrer-Policy", "strict-origin-when-cross-origin");
  h.set("Permissions-Policy", "camera=(), microphone=(), geolocation=(), payment=(), usb=(), interest-cohort=()");
  h.set("Cross-Origin-Opener-Policy", "same-origin");
  h.set("Cross-Origin-Resource-Policy", "same-origin");
  h.set("X-DNS-Prefetch-Control", "off");
  h.set("X-Permitted-Cross-Domain-Policies", "none");
  h.set("Origin-Agent-Cluster", "?1");
  // The legacy XSS auditor did more harm than good; the CSP replaces it.
  h.set("X-XSS-Protection", "0");
  if (https) h.set("Strict-Transport-Security", "max-age=63072000; includeSubDomains");
  return res;
}

function notFound() {
  return new NextResponse("Not found", { status: 404, headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" } });
}

export function proxy(req: NextRequest) {
  const now = Date.now();
  const trusted = behindTrustedProxy();
  const ip = clientIp(req.headers);
  const api = req.nextUrl.pathname.startsWith("/api/");

  if (!(trusted && exemptIps().has(ip))) {
    let wait = 0;
    if (api) {
      const session = validSessionCookie(req);
      if (session) wait = hit(`s:${session}`, LIMITS.apiPerSession, now);
      wait = Math.max(wait, hit(`ip-api:${ip}`, LIMITS.apiPerIp, now));
    } else {
      wait = hit(`ip-page:${ip}`, LIMITS.pagesPerIp, now);
    }
    sweep(now);
    if (wait) return securityHeaders(tooMany(wait, api), req);
  }

  const path = req.nextUrl.pathname;
  if (req.url.length > MAX_URL_LENGTH) return securityHeaders(new NextResponse(null, { status: 414 }), req);
  if (PROBE_RE.test(path)) return securityHeaders(notFound(), req);
  if (!api && !PAGE_METHODS.has(req.method)) {
    return securityHeaders(new NextResponse(null, { status: 405, headers: { Allow: "GET, HEAD" } }), req);
  }
  if (
    process.env.NODE_ENV !== "development" &&
    DEV_ONLY.some((p) => path === p || path.startsWith(p + "/")) &&
    !req.cookies.get("__Host-pl_team") &&
    !req.cookies.get("pl_team")
  ) {
    return securityHeaders(notFound(), req);
  }

  if (api) {
    if (!API_METHODS.has(req.method)) return securityHeaders(new NextResponse(null, { status: 405 }), req);
    const rawLen = req.headers.get("content-length");
    if (rawLen !== null) {
      const trimmed = rawLen.trim();
      if (!/^\d+$/.test(trimmed)) return securityHeaders(new NextResponse(null, { status: 400 }), req);
      if (Number(trimmed) > MAX_API_BODY) return securityHeaders(new NextResponse(null, { status: 413 }), req);
    }
  }

  return securityHeaders(NextResponse.next(), req);
}

export const config = {
  // Everything except Next.js build assets (immutable, served from cache).
  matcher: ["/((?!_next/static|_next/image).*)"],
};
