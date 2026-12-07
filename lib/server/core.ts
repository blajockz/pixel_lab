// Server core: database client, HTTP errors, client IP, stream-bounded JSON
// parsing, and serverless-safe background task scheduling.
import "server-only";
import { createHash, randomBytes } from "node:crypto";
import { after, type NextRequest } from "next/server";
import type { z } from "zod";
import { createAdminClient } from "@/lib/supabase/admin";
import { behindTrustedProxy, clientIp, isHttps, normalizeIp } from "./net";

export { behindTrustedProxy as ipIsTrusted, clientIp, isHttps, normalizeIp };

// ---------------------------------------------------------------- database

let client: ReturnType<typeof createAdminClient> | null = null;

/** Privileged Supabase client (secret key). Server only. */
export function db() {
  return (client ??= createAdminClient());
}

/** Throws a generic 500 on a database error; narrows the result to its success branch. */
export function check<T extends { error: { message: string; code?: string } | null }>(res: T, what: string): Extract<T, { error: null }> {
  if (res.error) {
    console.error(`[db] ${what}:`, res.error.code, res.error.message);
    throw new HttpError(500, "Something went wrong on the server. Please try again.");
  }
  return res as Extract<T, { error: null }>;
}

/**
 * Fetches all rows of a query in pages (working around PostgREST's 1000-row
 * default cap so backups, snapshots and sweeps never truncate silently).
 */
export async function fetchAll<T>(
  query: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: { message: string; code?: string } | null }>,
  what: string,
  pageSize = 1000,
): Promise<T[]> {
  const out: T[] = [];
  for (let from = 0; ; from += pageSize) {
    const res = await query(from, from + pageSize - 1);
    check(res, what);
    const page = res.data ?? [];
    out.push(...page);
    if (page.length < pageSize) break;
  }
  return out;
}

// ---------------------------------------------------------------- errors

export class HttpError extends Error {
  constructor(
    public status: number,
    message: string,
    public fields?: Record<string, string>,
    public retryAfter?: number,
  ) {
    super(message);
  }
}

// ---------------------------------------------------------------- background

/**
 * Schedules post-response background work using Next.js `after()` so
 * serverless runtimes wait for completion, with a safe fallback outside a
 * Next.js request context (e.g. unit tests).
 */
export function runInBackground(task: () => Promise<void> | void, label = "background") {
  const run = async () => {
    try {
      await task();
    } catch (e) {
      console.error(`[${label}]`, e);
    }
  };
  try {
    after(run);
  } catch {
    void run();
  }
}

// ---------------------------------------------------------------- tokens

export const newToken = () => randomBytes(32).toString("base64url");
export const hashToken = (token: string) => createHash("sha256").update(token).digest("hex");

// ---------------------------------------------------------------- requests

/** Reads a request body as UTF-8 text while aborting immediately past `maxBytes`. */
async function readBoundedText(req: NextRequest, maxBytes: number): Promise<string> {
  if (!req.body) {
    const text = await req.text();
    if (Buffer.byteLength(text) > maxBytes) throw new HttpError(413, "Request too large.");
    return text;
  }
  const reader = req.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel().catch(() => undefined);
        throw new HttpError(413, "Request too large.");
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  return Buffer.concat(chunks, total).toString("utf8");
}

/** Reads and validates a JSON body: Content-Length check, stream size cap, JSON syntax, then schema. */
export async function readJson<S extends z.ZodType>(req: NextRequest, schema: S, maxBytes = 16_384): Promise<z.infer<S>> {
  const rawLen = req.headers.get("content-length");
  if (rawLen !== null) {
    const trimmed = rawLen.trim();
    if (!/^\d+$/.test(trimmed)) throw new HttpError(400, "Invalid Content-Length.");
    if (Number(trimmed) > maxBytes) throw new HttpError(413, "Request too large.");
  }
  const type = req.headers.get("content-type") ?? "";
  if (!type.toLowerCase().startsWith("application/json")) throw new HttpError(415, "Send JSON.");
  const text = await readBoundedText(req, maxBytes);
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    throw new HttpError(400, "Invalid JSON.");
  }
  const parsed = schema.safeParse(data);
  if (!parsed.success) throw new HttpError(400, "Invalid request.");
  return parsed.data;
}

/** Postgres unique violation. */
export const isUniqueViolation = (e: { code?: string } | null | undefined) => e?.code === "23505";
