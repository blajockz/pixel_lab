// Privileged Supabase client using the SECRET key: it bypasses Row Level
// Security. Server only — `server-only` makes the build fail if a Client
// Component ever imports this file, so the key can't reach the browser.
import "server-only";
import { createClient as createSupabaseClient } from "@supabase/supabase-js";
import { assertSupabaseEnv, SUPABASE_URL } from "./env";

export function createAdminClient() {
  assertSupabaseEnv();
  const secret = process.env.SUPABASE_SECRET_KEY;
  if (!secret) throw new Error("Supabase is not configured: set SUPABASE_SECRET_KEY in .env.local.");
  return createSupabaseClient(SUPABASE_URL, secret, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}
