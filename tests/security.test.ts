// Backend security, edge-case, and production-parity unit/component tests.
import test from "node:test";
import assert from "node:assert/strict";
import { NextRequest } from "next/server";
import { z } from "zod";
import { normalizePhone } from "@/lib/phone";
import { cleanText } from "@/lib/validate";
import { clientIp, isHttps, normalizeIp } from "@/lib/server/net";
import { HttpError, readJson } from "@/lib/server/core";
import { route } from "@/lib/server/route";
import { clearMemoryRateLimits, hitMemory, LIMITS } from "@/lib/server/security";
import { participantTokenHash } from "@/lib/server/sessions";
import { AUTOSAVE_INTERVAL_MS } from "@/components/studio/use-autosave";
import { renderPng, renderPngAsync } from "@/lib/server/png";
import { buildOpenApiSpec, ESSENTIAL_PAGES } from "@/lib/openapi";
import { GET as getOpenApi } from "@/app/api/openapi/route";
import { proxy } from "@/proxy";

function withEnv(vars: Record<string, string | undefined>, fn: () => void | Promise<void>) {
  const saved: Record<string, string | undefined> = {};
  for (const [k, v] of Object.entries(vars)) {
    saved[k] = process.env[k];
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
  const restore = () => {
    for (const [k, v] of Object.entries(saved)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  };
  try {
    const res = fn();
    if (res && typeof (res as Promise<void>).finally === "function") {
      return (res as Promise<void>).finally(restore);
    }
    restore();
  } catch (e) {
    restore();
    throw e;
  }
}

test("net & proxy: untrusted mode ignores spoofed IP and proto headers", () => {
  withEnv({ TRUST_PROXY: undefined, VERCEL: undefined, TRUSTED_IP_HEADER: undefined }, () => {
    const h = new Headers({ "x-forwarded-for": "1.2.3.4", "x-real-ip": "5.6.7.8" });
    assert.equal(clientIp(h), "unknown");

    const req = new NextRequest("http://pixellab.local/api/live", {
      headers: { "x-forwarded-proto": "https", "x-forwarded-for": "1.2.3.4" },
    });
    assert.equal(isHttps(req), false);
    const res = proxy(req);
    assert.equal(res.headers.get("strict-transport-security"), null);
    assert.ok(!res.headers.get("content-security-policy")?.includes("upgrade-insecure-requests"));
  });
});

test("net & proxy: trusted proxy parity for IPv6 canonicalization, header selection, and multi-hop HTTPS", () => {
  withEnv({ TRUST_PROXY: "1", VERCEL: undefined, TRUSTED_IP_HEADER: undefined }, () => {
    assert.equal(normalizeIp("2001:0DB8::0001"), "2001:db8::1");
    assert.equal(normalizeIp("::ffff:203.0.113.7"), "203.0.113.7");
    assert.equal(normalizeIp("[2001:DB8::1]"), "2001:db8::1");

    const h = new Headers({ "x-real-ip": "2001:0DB8::0001", "x-forwarded-for": "198.51.100.1, 203.0.113.9" });
    assert.equal(clientIp(h), "2001:db8::1");

    // Multi-hop x-forwarded-proto must agree between core.isHttps and proxy.ts HSTS.
    const req = new NextRequest("http://pixellab.example/api/live", {
      headers: { "x-forwarded-proto": "https, http", "x-real-ip": "203.0.113.9" },
    });
    assert.equal(isHttps(req), true);
    const res = proxy(req);
    assert.ok(res.headers.get("strict-transport-security")?.includes("max-age=63072000"));
    assert.ok(res.headers.get("content-security-policy")?.includes("upgrade-insecure-requests"));
  });

  withEnv({ TRUST_PROXY: "1", VERCEL: undefined, TRUSTED_IP_HEADER: "x-forwarded-for" }, () => {
    // Proxies like ALB/CloudFront that don't strip X-Real-IP use last X-Forwarded-For hop.
    const h = new Headers({ "x-real-ip": "1.1.1.1", "x-forwarded-for": "198.51.100.1, 203.0.113.9" });
    assert.equal(clientIp(h), "203.0.113.9");
  });
});

test("proxy: rejects invalid Content-Length and stays fast under high-cardinality traffic", () => {
  withEnv({ TRUST_PROXY: "1", VERCEL: undefined }, () => {
    for (const bad of ["not-a-number", "-5", "12.34", ""]) {
      const r = new NextRequest("http://localhost:3000/api/access", {
        method: "POST",
        headers: { "content-length": bad, "x-real-ip": "203.0.113.10" },
      });
      assert.equal(proxy(r).status, 400, `expected 400 for content-length=${JSON.stringify(bad)}`);
    }
    const tooBig = new NextRequest("http://localhost:3000/api/admin/import", {
      method: "POST",
      headers: { "content-length": "30000001", "x-real-ip": "203.0.113.10" },
    });
    assert.equal(proxy(tooBig).status, 413);

    // High-cardinality forged cookies + distinct IPs stay O(1) bounded without O(N^2) sweep lag.
    const t0 = performance.now();
    for (let i = 0; i < 21_000; i++) {
      const r = new NextRequest("http://localhost:3000/api/live", {
        headers: {
          "x-real-ip": `198.51.${Math.floor(i / 250)}.${i % 250}`,
          cookie: `pl_sid=invalid-short-${i}`,
        },
      });
      proxy(r);
    }
    const tHot0 = performance.now();
    for (let i = 0; i < 100; i++) {
      const r = new NextRequest("http://localhost:3000/api/live", {
        headers: { "x-real-ip": `203.0.113.${(i % 200) + 1}` },
      });
      proxy(r);
    }
    const hotPerReqMs = (performance.now() - tHot0) / 100;
    const totalMs = performance.now() - t0;
    assert.ok(hotPerReqMs < 1, `proxy degraded after 21k entries: ${hotPerReqMs.toFixed(2)}ms/req (total ${totalMs.toFixed(0)}ms)`);
  });
});

test("route CSRF: enforces scheme, case-insensitive Host, Sec-Fetch-Site, and Referer", async () => {
  await withEnv({ TRUST_PROXY: undefined, VERCEL: undefined }, async () => {
    const okHandler = route(async () => ({ ok: true }));

    // Uppercase Host header with matching lowercase Origin must succeed.
    const upperHost = new NextRequest("https://Example.COM/api/vote", {
      method: "POST",
      headers: { host: "Example.COM", origin: "https://example.com", "sec-fetch-site": "same-origin" },
    });
    assert.equal((await okHandler(upperHost)).status, 200);

    // HTTP Origin targeting HTTPS endpoint must be rejected.
    const schemeMismatch = new NextRequest("https://pixellab.example/api/vote", {
      method: "POST",
      headers: { host: "pixellab.example", origin: "http://pixellab.example" },
    });
    assert.equal((await okHandler(schemeMismatch)).status, 403);

    // same-site (e.g. sibling subdomain) without Origin must be rejected.
    const sameSite = new NextRequest("https://pixellab.example/api/vote", {
      method: "POST",
      headers: { host: "pixellab.example", "sec-fetch-site": "same-site" },
    });
    assert.equal((await okHandler(sameSite)).status, 403);

    // Cross-origin Referer without Origin must be rejected.
    const badReferer = new NextRequest("https://pixellab.example/api/vote", {
      method: "POST",
      headers: { host: "pixellab.example", referer: "https://evil.example/page" },
    });
    assert.equal((await okHandler(badReferer)).status, 403);
  });
});

test("sessions: empty __Host- cookie does not shadow valid non-prefixed cookie", () => {
  const validToken = "A".repeat(43);
  const req = new NextRequest("http://localhost:3000/api/live", {
    headers: { cookie: `__Host-pl_sid=; pl_sid=${validToken}` },
  });
  assert.ok(participantTokenHash(req));

  const badReq = new NextRequest("http://localhost:3000/api/live", {
    headers: { cookie: `pl_sid=too-short` },
  });
  assert.equal(participantTokenHash(badReq), null);
});

test("core readJson: stream-bounded size enforcement and Content-Length validation", async () => {
  const schema = z.strictObject({ a: z.string() });

  const badLen = new NextRequest("http://localhost:3000/api/test", {
    method: "POST",
    headers: { "content-type": "application/json", "content-length": "-10" },
    body: JSON.stringify({ a: "ok" }),
  });
  await assert.rejects(() => readJson(badLen, schema, 100), (e: unknown) => e instanceof HttpError && e.status === 400);

  // Oversized stream without Content-Length aborts with 413.
  const oversized = new NextRequest("http://localhost:3000/api/test", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ a: "x".repeat(500) }),
  });
  await assert.rejects(() => readJson(oversized, schema, 100), (e: unknown) => e instanceof HttpError && e.status === 413);
});

test("phone & validate: reject degenerate phone inputs and strip BiDi/zero-width/NUL chars", () => {
  assert.equal(normalizePhone("000000000000"), null);
  assert.equal(normalizePhone("0000000000"), null);
  assert.equal(normalizePhone("06+12345678"), null);
  assert.equal(normalizePhone("+212+612345678"), null);
  assert.equal(normalizePhone("00012345678"), null);
  assert.equal(normalizePhone("0512345678"), null);
  assert.equal(normalizePhone("06123456789"), null);
  assert.equal(normalizePhone("+33 6 12 34 56 78"), null);
  assert.equal(normalizePhone("06 12 34 56 78"), "0612345678");
  assert.equal(normalizePhone("0712345678"), "0712345678");

  assert.equal(cleanText("Alice\u0000 \u202EBob\u200B", 40), "Alice Bob");
  assert.equal(cleanText("A\u200b\ufeffB", 40), "AB");
});

test("png: async PNG rendering matches sync output and produces valid PNG signature", async () => {
  const doc = { size: 32 as const, colors: ["#ff00aa", "#00ff88"], data: new Array(32 * 32).fill(0) };
  doc.data[0] = 1;
  doc.data[33] = 2;
  const syncBuf = renderPng(doc, 8);
  const asyncBuf = await renderPngAsync(doc, 8);
  assert.deepEqual(asyncBuf, syncBuf);
  assert.deepEqual([...asyncBuf.subarray(0, 8)], [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
});

test("openapi: documents essential navigation pages and API routes safely", async () => {
  const paths = ESSENTIAL_PAGES.map((p) => p.path);
  assert.deepEqual(paths, ["/", "/register", "/access", "/organizer", "/admin", "/qr", "/feedback"]);

  const spec = buildOpenApiSpec("https://pixellab.example");
  assert.equal(spec.openapi, "3.0.3");
  assert.equal(spec.servers[0].url, "https://pixellab.example");
  for (const requiredPath of [
    "/api/live",
    "/api/register",
    "/api/access",
    "/api/me",
    "/api/team/session",
    "/api/host/overview",
    "/api/host/state",
    "/api/admin/snapshot",
    "/api/admin/{action}",
    "/api/admin/export",
    "/api/admin/import",
    "/api/feedback",
    "/api/admin/feedback",
    "/api/admin/feedback/{id}/{n}",
  ]) {
    assert.ok(requiredPath in spec.paths, `missing ${requiredPath} in OpenAPI spec`);
  }

  // Untrusted x-forwarded-host must be ignored by GET /api/openapi.
  await withEnv({ TRUST_PROXY: undefined, VERCEL: undefined, NODE_ENV: "development" }, async () => {
    const req = new NextRequest("http://localhost:3000/api/openapi", {
      headers: { host: "localhost:3000", "x-forwarded-host": "evil.example" },
    });
    const res = await getOpenApi(req);
    assert.equal(res.status, 200);
    const json = (await res.json()) as { servers: { url: string }[] };
    assert.equal(json.servers[0].url, "http://localhost:3000");
  });

  // Outside development the map of the API is for a signed-in administrator only.
  await withEnv({ TRUST_PROXY: undefined, VERCEL: undefined, NODE_ENV: "production" }, async () => {
    const res = await getOpenApi(new NextRequest("http://localhost:3000/api/openapi", { headers: { host: "localhost:3000" } }));
    assert.equal(res.status, 404);
  });
});

test("proxy: scanner probes, page methods, long URLs and developer pages", () => {
  withEnv({ TRUST_PROXY: undefined, VERCEL: undefined, NODE_ENV: "production" }, () => {
    const at = (path: string, init?: ConstructorParameters<typeof NextRequest>[1]) => proxy(new NextRequest("http://localhost:3000" + path, init)).status;
    for (const probe of ["/.env", "/.git/config", "/wp-login.php", "/index.php", "/backup.sql", "/app/page.tsx", "/static/app.js.map", "/phpmyadmin/", "/admin/.env.local", "/cgi-bin/x"]) {
      assert.equal(at(probe), 404, probe);
    }
    for (const page of ["/", "/studio", "/admin", "/organizer", "/feedback", "/qr", "/register", "/access", "/.well-known/security.txt"]) {
      assert.equal(at(page), 200, page);
    }
    assert.equal(at("/studio", { method: "POST" }), 405, "pages are read-only (no Server Actions)");
    assert.equal(at("/?q=" + "a".repeat(3000)), 414);
    assert.equal(at("/docs"), 404, "developer docs hidden online");
    assert.equal(at("/docs", { headers: { cookie: "pl_team=" + "a".repeat(43) } }), 200);
    const home = proxy(new NextRequest("http://localhost:3000/"));
    const csp = home.headers.get("content-security-policy") ?? "";
    assert.ok(csp, `no CSP (status ${home.status}, headers ${[...home.headers.keys()].join(",")})`);
    assert.match(csp, /script-src-attr\s'none'/);
    assert.match(csp, /object-src\s'none'/);
    assert.match(csp, /frame-ancestors\s'none'/);
  });
});

test("disk-io protections: slower limits, in-memory session limiter, and 10-15 min autosave", () => {
  // Autosave interval stays inside the requested 10–15 minute range.
  assert.ok(AUTOSAVE_INTERVAL_MS >= 10 * 60_000 && AUTOSAVE_INTERVAL_MS <= 15 * 60_000);

  // Key session rate limits are strictly slower than before.
  assert.ok(LIMITS.draft.max <= 15);
  assert.ok(LIMITS.gallery.max <= 20);
  assert.ok(LIMITS.vote.max <= 10);
  assert.ok(LIMITS.host.max <= 180);
  assert.ok(LIMITS.admin.max <= 180);

  // In-memory rate limiter enforces fixed window + peek without touching Postgres.
  clearMemoryRateLimits();
  const t0 = 1_000_000;
  assert.equal(hitMemory("k1", 2, 60, true, t0).allowed, true);
  assert.equal(hitMemory("k1", 2, 60, false, t0).allowed, true);
  assert.equal(hitMemory("k1", 2, 60, false, t0 + 1000).allowed, true);
  assert.equal(hitMemory("k1", 2, 60, true, t0 + 2000).allowed, false);
  const blocked = hitMemory("k1", 2, 60, false, t0 + 2000);
  assert.equal(blocked.allowed, false);
  assert.equal(blocked.hits, 3);
  assert.ok(blocked.retryAfter > 0 && blocked.retryAfter <= 60);
  // Window resets cleanly after 60 s.
  assert.equal(hitMemory("k1", 2, 60, false, t0 + 60_000).allowed, true);

  // Proxy enforces the tighter per-session API ceiling (180/min).
  withEnv({ TRUST_PROXY: "1", VERCEL: undefined }, () => {
    const token = "Z".repeat(43);
    let limited = 0;
    for (let i = 0; i < 190; i++) {
      const r = new NextRequest("http://localhost:3000/api/live", {
        headers: { "x-real-ip": "203.0.113.77", cookie: `pl_sid=${token}` },
      });
      if (proxy(r).status === 429) limited++;
    }
    assert.ok(limited >= 10, `expected session to be rate-limited after 180 reqs, got ${limited} 429s`);
  });
});
