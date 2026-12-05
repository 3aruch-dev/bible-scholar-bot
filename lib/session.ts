"use client";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";

// Public anon key by design; the server verifies the resulting JWT on every API call.
let client: SupabaseClient | undefined;
const supabase = () => (client ??= createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!));

/** Access token for API calls: the existing session, or a frictionless anonymous guest session. */
export async function accessToken(): Promise<string> {
  if (!process.env.NEXT_PUBLIC_SUPABASE_URL) throw new Error("Sign-in is not configured on this server yet.");
  const { data } = await supabase().auth.getSession();
  if (data.session) return data.session.access_token;
  const { data: anon, error } = await supabase().auth.signInAnonymously();
  if (error || !anon.session) throw new Error("Could not start a guest session");
  return anon.session.access_token;
}
