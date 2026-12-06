// Supabase client for Client Components (browser). Uses the publishable key:
// every table it touches must be protected by Row Level Security.
import { createBrowserClient } from "@supabase/ssr";
import { assertSupabaseEnv, SUPABASE_ANON_KEY, SUPABASE_URL } from "./env";

export function createClient() {
  assertSupabaseEnv();
  return createBrowserClient(SUPABASE_URL, SUPABASE_ANON_KEY);
}
