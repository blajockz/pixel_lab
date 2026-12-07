// Privileged Supabase client using the SECRET key: it bypasses Row Level
// Security. Server only — `server-only` makes the build fail if a Client
// Component ever imports this file, so the key can't reach the browser.
import "server-only";
import { createClient as createSupabaseClient } from "@supabase/supabase-js";
import { SUPABASE_URL } from "./env";

export function createAdminClient() {
  // SUPABASE_URL is read when the server starts; NEXT_PUBLIC_SUPABASE_URL is
  // frozen into the build, so the plain variable wins when both are set.
  const url = process.env.SUPABASE_URL || SUPABASE_URL;
  const secret = process.env.SUPABASE_SECRET_KEY;
  if (!url || !secret) {
    throw new Error("Supabase is not configured: set SUPABASE_URL (or NEXT_PUBLIC_SUPABASE_URL) and SUPABASE_SECRET_KEY in .env.");
  }
  return createSupabaseClient(url, secret, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}
