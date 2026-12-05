import meta from "@/public/graph/meta.json";
import { buildIndex, splitOsis, type Meta } from "@/lib/bible";
import "server-only";
import { db, limitAll, redis } from "./guard";

export const ix = buildIndex(meta as Meta);
export type Translation = "esv" | "niv";
export const MAX_VERSES = 180; // one chapter at most (Ps 119 = 176); ESV terms cap a query at 500 verses
const TTL_SECONDS = 60 * 60; // ephemeral only: never persist licensed text beyond this
const ESV_NOTICE =
  "Scripture quotations are from the ESV® Bible (The Holy Bible, English Standard Version®), © 2001 by Crossway, a publishing ministry of Good News Publishers. Used by permission. All rights reserved.";

export type Passage = { text: string; translation: "ESV" | "NIV" | "WEB"; copyright: string };

export class PassageError extends Error {
  constructor(message: string, readonly status = 400) {
    super(message);
  }
}

/** The whole chapter containing a verse id. Only whole chapters are served, so the cache key space stays ~1,400 chapters. */
export function chapterOf(verse: number): [number, number] {
  if (!ix.meta.verses[verse]) throw new PassageError("unknown verse");
  const prefix = (i: number) => ix.meta.verses[i]?.replace(/\.\d+$/, "");
  const p = prefix(verse);
  let a = verse, b = verse;
  while (a > 0 && prefix(a - 1) === p) a--;
  while (b < ix.meta.verses.length - 1 && prefix(b + 1) === p) b++;
  return [a, b];
}

/** Validate a [start, end] verse-id range: same book and chapter, at most MAX_VERSES. */
export function checkRange(start: number, end: number) {
  const a = ix.meta.verses[start], b = ix.meta.verses[end];
  if (!a || !b || end < start) throw new PassageError("unknown verse range");
  if (end - start + 1 > MAX_VERSES) throw new PassageError(`at most ${MAX_VERSES} verses per request`);
  const sa = splitOsis(a), sb = splitOsis(b);
  if (sa.book !== sb.book || sa.chapter !== sb.chapter) throw new PassageError("range must stay within one chapter");
  return { book: ix.bookOf.get(sa.book)!, chapter: sa.chapter, v1: sa.verse, v2: sb.verse };
}

async function webText(ids: number[]): Promise<Map<number, string>> {
  const { data, error } = await db().from("verses_metadata").select("id, web_text").in("id", ids);
  if (error) throw new PassageError("database unavailable", 502);
  return new Map(data.map((r) => [r.id as number, r.web_text as string]));
}

const esvBook = (name: string) => (name === "Song of Songs" ? "Song of Solomon" : name);

async function esv(queries: string[]): Promise<string[]> {
  const key = process.env.ESV_API_KEY;
  if (!key) throw new PassageError("ESV not configured", 503);
  if (!(await limitAll(["quota:esv", "quota:esv:hour", "quota:esv:day"], "global"))) throw new PassageError("ESV quota busy, try again shortly", 429);
  const url = new URL("https://api.esv.org/v3/passage/text/");
  url.search = new URLSearchParams({
    q: queries.join(";"),
    "include-passage-references": "false",
    "include-first-verse-numbers": "true",
    "include-footnotes": "false",
    "include-headings": "false",
    "include-short-copyright": "false",
    "indent-poetry": "false",
  }).toString();
  const res = await fetch(url, { headers: { Authorization: `Token ${key}` }, cache: "no-store", signal: AbortSignal.timeout(8000) });
  if (!res.ok) { console.error("ESV API error", res.status); throw new PassageError("Scripture service unavailable", 502); }
  return ((await res.json()).passages as string[]).map((p) => p.trim());
}

async function niv(book: string, chapter: number, v1: number, v2: number): Promise<{ text: string; copyright: string }> {
  const key = process.env.BIBLE_API_KEY, bible = process.env.NIV_BIBLE_ID;
  if (!key || !bible) throw new PassageError("NIV not configured", 503);
  if (!(await limitAll(["quota:niv", "quota:niv:hour"], "global"))) throw new PassageError("NIV quota busy, try again shortly", 429);
  const base = process.env.BIBLE_API_BASE ?? "https://rest.api.bible/v1";
  const id = `${book}.${chapter}.${v1}-${book}.${chapter}.${v2}`;
  const qs = "content-type=text&include-notes=false&include-titles=false&include-chapter-numbers=false&include-verse-numbers=true";
  const res = await fetch(`${base}/bibles/${bible}/passages/${id}?${qs}`, { headers: { "api-key": key }, cache: "no-store", signal: AbortSignal.timeout(8000) });
  if (!res.ok) { console.error("API.Bible error", res.status); throw new PassageError("Scripture service unavailable", 502); }
  const { data } = await res.json();
  return { text: String(data.content).trim(), copyright: String(data.copyright ?? "NIV® © Biblica, Inc.") };
}

const hasKey = (t: Translation) => (t === "esv" ? !!process.env.ESV_API_KEY : !!(process.env.BIBLE_API_KEY && process.env.NIV_BIBLE_ID));

/** One chapter-bounded passage. Apocrypha, and any translation without a configured key, come from our public-domain WEB text. */
export async function getPassage(t: Translation, start: number, end: number): Promise<Passage> {
  const { book, chapter, v1, v2 } = checkRange(start, end);
  if (book.section === "AP" || !hasKey(t)) {
    const texts = await webText(Array.from({ length: end - start + 1 }, (_, i) => start + i));
    const body = [...texts.entries()].sort((a, b) => a[0] - b[0])
      .map(([id, s]) => `[${splitOsis(ix.meta.verses[id]).verse}] ${s}`).join(" ");
    return { text: body, translation: "WEB", copyright: "World English Bible (public domain)" };
  }
  const key = `p:${t}:${start}:${end}`;
  const cached = await redis().get<Passage>(key);
  if (cached) return cached;
  const passage: Passage = t === "esv"
    ? { text: (await esv([`${esvBook(book.name)} ${chapter}:${v1}-${v2}`]))[0] ?? "", translation: "ESV", copyright: ESV_NOTICE }
    : { ...(await niv(book.usfm, chapter, v1, v2)), translation: "NIV" };
  await redis().set(key, passage, { ex: TTL_SECONDS });
  return passage;
}
