import { guard } from "@/lib/server/guard";
import { chapterOf, getPassage, PassageError } from "@/lib/server/scripture";

// GET /api/passage?verse=<verseId>&t=esv|niv  -> the whole chapter containing that verse
export async function GET(req: Request) {
  const caller = await guard(req);
  if (caller instanceof Response) return caller;

  const q = new URL(req.url).searchParams;
  const verse = Number(q.get("verse"));
  const t = q.get("t") === "niv" ? "niv" : "esv";
  if (!Number.isInteger(verse)) return Response.json({ error: "bad verse" }, { status: 400 });

  try {
    const [start, end] = chapterOf(verse);
    // private + no-store: licensed text must not land in shared/CDN caches
    return Response.json(await getPassage(t, start, end), { headers: { "Cache-Control": "private, no-store" } });
  } catch (e) {
    if (e instanceof PassageError) return Response.json({ error: e.message }, { status: e.status });
    throw e;
  }
}
