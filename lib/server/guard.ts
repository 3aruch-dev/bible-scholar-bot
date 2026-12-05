import "server-only";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { Ratelimit } from "@upstash/ratelimit";
import { Redis } from "@upstash/redis";

// Lazy singletons so `next build` can import routes without secrets present.
let _redis: Redis | undefined;
let _db: SupabaseClient | undefined;
export const redis = () => (_redis ??= Redis.fromEnv());
export const db = () =>
  (_db ??= createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, {
    auth: { persistSession: false, autoRefreshToken: false },
  }));

const LIMITS = {
  ip: [150, "1 m"], // all API traffic, checked before any auth round trip
  "passage:ip": [30, "1 m"], // guests are free to mint, so the per-IP cap is the real guest limit
  "passage:guest": [60, "1 m"],
  "passage:member": [120, "1 m"],
  // ESV API: 60/min, 1,000/hour, 5,000/day per key. Stay under each.
  "quota:esv": [50, "1 m"],
  "quota:esv:hour": [900, "1 h"],
  "quota:esv:day": [4500, "1 d"],
  "quota:niv": [50, "1 m"],
  "quota:niv:hour": [900, "1 h"],
} as const;
type LimitName = keyof typeof LIMITS;
const limiters = new Map<LimitName, Ratelimit>();

export async function limit(name: LimitName, id: string) {
  let rl = limiters.get(name);
  if (!rl) {
    const [n, w] = LIMITS[name];
    rl = new Ratelimit({ redis: redis(), limiter: Ratelimit.slidingWindow(n, w), prefix: `rl:${name}` });
    limiters.set(name, rl);
  }
  return (await rl.limit(id)).success;
}

/** All of the named limits must pass (each still consumes a token). */
export async function limitAll(names: LimitName[], id: string) {
  return (await Promise.all(names.map((n) => limit(n, id)))).every(Boolean);
}

const deny = (status: number, error: string) => Response.json({ error }, { status });

function originAllowed(req: Request) {
  const allowed = (process.env.ALLOWED_ORIGINS || new URL(req.url).origin).split(",").map((s) => s.trim()).filter(Boolean);
  const origin = req.headers.get("origin");
  if (origin) return allowed.includes(origin);
  // Same-origin GETs may omit Origin; browsers always send Sec-Fetch-Site.
  return req.headers.get("sec-fetch-site") === "same-origin";
}

/** Client IP as set by the platform (Vercel sets x-real-ip). IPv6 is keyed on its /64, since one host owns the whole block. */
export function clientIp(req: Request): string | null {
  const ip = req.headers.get("x-real-ip") ?? req.headers.get("x-forwarded-for")?.split(",")[0].trim();
  if (!ip) return null;
  return ip.includes(":") ? ip.split(":").slice(0, 4).join(":") + "::/64" : ip;
}

export type Caller = { userId: string; tier: "guest" | "member"; ip: string };

/** Origin check, IP limit, Supabase session (anonymous or signed-in), then per-user limits. */
export async function guard(req: Request): Promise<Caller | Response> {
  if (!originAllowed(req)) return deny(403, "origin not allowed");

  const ip = clientIp(req);
  if (!ip) return deny(400, "cannot identify client");
  if (!(await limit("ip", ip))) return deny(429, "too many requests");

  const token = req.headers.get("authorization")?.replace(/^Bearer /, "");
  if (!token) return deny(401, "missing session");
  const { data, error } = await db().auth.getUser(token);
  if (error || !data.user) return deny(401, "invalid session");
  // Member tier only for confirmed identities; otherwise throwaway sign-ups would get member limits.
  const member = !data.user.is_anonymous && !!(data.user.email_confirmed_at || data.user.phone_confirmed_at || data.user.identities?.some((i) => i.provider !== "email"));
  const caller: Caller = { userId: data.user.id, tier: member ? "member" : "guest", ip };

  if (caller.tier === "guest" && !(await limit("passage:ip", ip))) return deny(429, "too many requests; sign in for more");
  if (!(await limit(`passage:${caller.tier}`, caller.userId))) return deny(429, "rate limit reached");
  return caller;
}
