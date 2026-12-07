// Wrapper for every API route handler: IP ban check, same-origin check for
// state-changing requests (CSRF), uniform JSON errors without internals,
// and no caching of API responses.
import "server-only";
import { NextResponse, type NextRequest } from "next/server";
import type { ApiErrorBody } from "@/lib/api-types";
import { clientIp, HttpError, ipIsTrusted, isHttps } from "./core";
import { assertNotBanned, securityEvent } from "./security";

export type RouteCtx = { ip: string; params: Record<string, string> };
type Handler = (req: NextRequest, ctx: RouteCtx) => Promise<unknown>;

function expectedOrigin(req: NextRequest): { protocol: string; host: string } | null {
  const forwarded = ipIsTrusted() ? req.headers.get("x-forwarded-host") : null;
  const host = (forwarded ?? req.headers.get("host") ?? "").split(",")[0].trim().toLowerCase();
  if (!host) return null;
  return { protocol: isHttps(req) ? "https:" : "http:", host };
}

function matchesExpected(rawUrl: string, expected: { protocol: string; host: string }): boolean {
  try {
    const u = new URL(rawUrl);
    return u.protocol === expected.protocol && u.host.toLowerCase() === expected.host;
  } catch {
    return false;
  }
}

function sameOrigin(req: NextRequest): boolean {
  // Modern browsers send Sec-Fetch-Site: reject anything other than same-origin
  // or direct navigation ("none"), including sibling subdomains ("same-site").
  const fetchSite = req.headers.get("sec-fetch-site")?.trim().toLowerCase();
  if (fetchSite && fetchSite !== "same-origin" && fetchSite !== "none") return false;

  const expected = expectedOrigin(req);
  const origin = req.headers.get("origin");
  if (origin) {
    if (origin === "null" || !expected) return false;
    return matchesExpected(origin, expected);
  }
  const referer = req.headers.get("referer");
  if (referer) {
    if (!expected) return false;
    return matchesExpected(referer, expected);
  }
  // Non-browser clients send none of Sec-Fetch-Site, Origin, or Referer.
  return true;
}

export function errorResponse(e: unknown): NextResponse {
  if (e instanceof HttpError) {
    const body: ApiErrorBody = { error: e.message };
    if (e.fields) body.fields = e.fields;
    if (e.retryAfter) body.retryAfter = e.retryAfter;
    const res = NextResponse.json(body, { status: e.status });
    if (e.retryAfter) res.headers.set("Retry-After", String(e.retryAfter));
    res.headers.set("Cache-Control", "no-store");
    return res;
  }
  console.error("[api] unexpected error:", e);
  const res = NextResponse.json({ error: "Something went wrong on the server. Please try again." } satisfies ApiErrorBody, {
    status: 500,
  });
  res.headers.set("Cache-Control", "no-store");
  return res;
}

export function route(handler: Handler) {
  return async (req: NextRequest, context?: { params?: Promise<Record<string, string>> }) => {
    const ip = clientIp(req.headers);
    try {
      await assertNotBanned(ip);
      if (req.method !== "GET" && req.method !== "HEAD" && !sameOrigin(req)) {
        await securityEvent(ip, "csrf-blocked", `${req.method} ${req.nextUrl.pathname} from ${req.headers.get("origin") ?? "?"}`);
        throw new HttpError(403, "Cross-site request refused.");
      }
      const params = context?.params ? await context.params : {};
      const out = await handler(req, { ip, params });
      const res = out instanceof NextResponse ? out : NextResponse.json(out ?? { ok: true });
      res.headers.set("Cache-Control", "no-store");
      return res;
    } catch (e) {
      return errorResponse(e);
    }
  };
}
