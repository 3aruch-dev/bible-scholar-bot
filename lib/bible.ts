// Shared (client + server) helpers over public/graph/meta.json.
export type Section = "OT" | "AP" | "NT";
export type Book = { osis: string; usfm: string; name: string; section: Section };
export type Meta = { books: Book[]; verses: string[] };

export type Index = {
  meta: Meta;
  byOsis: Map<string, number>;
  bookOf: Map<string, Book>;
};

export function buildIndex(meta: Meta): Index {
  return {
    meta,
    byOsis: new Map(meta.verses.map((v, i) => [v, i])),
    bookOf: new Map(meta.books.map((b) => [b.osis, b])),
  };
}

export function splitOsis(osis: string) {
  const [book, ch, v] = osis.split(".");
  return { book, chapter: Number(ch), verse: Number(v) };
}

/** "John.3.16" -> "John 3:16" */
export function label(ix: Index, osis: string) {
  const { book, chapter, verse } = splitOsis(osis);
  return `${ix.bookOf.get(book)?.name ?? book} ${chapter}:${verse}`;
}

export function sectionOf(ix: Index, osis: string): Section | undefined {
  return ix.bookOf.get(splitOsis(osis).book)?.section;
}

const norm = (s: string) => s.toLowerCase().replace(/[\s.]/g, "");

/** Parse user input like "1 John 3:16", "jn 3.16", "Sir 24:3" or an OSIS id. Returns a verse index or null. */
export function parseRef(ix: Index, input: string): number | null {
  const direct = ix.byOsis.get(input.trim());
  if (direct !== undefined) return direct;
  const m = input.trim().match(/^(.+?)\s*(\d+)(?:[:.](\d+))?$/);
  if (!m) return null;
  const q = norm(m[1]);
  const book =
    ix.meta.books.find((b) => norm(b.name) === q || norm(b.osis) === q) ??
    ix.meta.books.find((b) => norm(b.name).startsWith(q) || norm(b.osis).startsWith(q));
  if (!book) return null;
  return ix.byOsis.get(`${book.osis}.${m[2]}.${m[3] ?? 1}`) ?? null;
}
