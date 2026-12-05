# /// script
# requires-python = ">=3.11"
# dependencies = ["httpx", "numpy", "psycopg[binary]"]
# ///
"""Ingest WEB (public domain, with deuterocanon) + OpenBible.info cross-references.

Outputs:
  public/graph/meta.json   books + verse OSIS ids in index order (index = verses_metadata.id)
  public/graph/edges.bin   Uint16 triples [source, target, weight(int16)], sorted by weight desc
  etl/.cache/embeddings-*.npy  (with --embed) cached verse embeddings, used only to find Apocrypha links
Loads Postgres when DATABASE_URL is set (with --load).

Usage: uv run etl/ingest.py [--embed] [--load]
Env: VOYAGE_API_KEY (for --embed; one-time, offline), DATABASE_URL (for --load)
"""
from __future__ import annotations

import argparse
import json
import os
import re
import sys
import zipfile
from pathlib import Path

import httpx
import numpy as np

ROOT = Path(__file__).resolve().parent.parent
CACHE = ROOT / "etl" / ".cache"
OUT = ROOT / "public" / "graph"
WEB_URL = "https://ebible.org/Scriptures/eng-web_vpl.zip"
XREF_URL = "https://a.openbible.info/data/cross-references.zip"
EMBED_MODEL = os.environ.get("EMBED_MODEL", "voyage-3.5-lite")
EMBED_DIM = 1024
SEMANTIC_K, SEMANTIC_MIN_SIM = 3, 0.5

# (eBible VPL code, OSIS id, USFM id for API.Bible, display name, section). Order = VPL file order.
BOOKS = [
    ("GEN", "Gen", "GEN", "Genesis", "OT"), ("EXO", "Exod", "EXO", "Exodus", "OT"),
    ("LEV", "Lev", "LEV", "Leviticus", "OT"), ("NUM", "Num", "NUM", "Numbers", "OT"),
    ("DEU", "Deut", "DEU", "Deuteronomy", "OT"), ("JOS", "Josh", "JOS", "Joshua", "OT"),
    ("JDG", "Judg", "JDG", "Judges", "OT"), ("RUT", "Ruth", "RUT", "Ruth", "OT"),
    ("1SA", "1Sam", "1SA", "1 Samuel", "OT"), ("2SA", "2Sam", "2SA", "2 Samuel", "OT"),
    ("1KI", "1Kgs", "1KI", "1 Kings", "OT"), ("2KI", "2Kgs", "2KI", "2 Kings", "OT"),
    ("1CH", "1Chr", "1CH", "1 Chronicles", "OT"), ("2CH", "2Chr", "2CH", "2 Chronicles", "OT"),
    ("EZR", "Ezra", "EZR", "Ezra", "OT"), ("NEH", "Neh", "NEH", "Nehemiah", "OT"),
    ("EST", "Esth", "EST", "Esther", "OT"), ("JOB", "Job", "JOB", "Job", "OT"),
    ("PSA", "Ps", "PSA", "Psalms", "OT"), ("PRO", "Prov", "PRO", "Proverbs", "OT"),
    ("ECC", "Eccl", "ECC", "Ecclesiastes", "OT"), ("SOL", "Song", "SNG", "Song of Songs", "OT"),
    ("ISA", "Isa", "ISA", "Isaiah", "OT"), ("JER", "Jer", "JER", "Jeremiah", "OT"),
    ("LAM", "Lam", "LAM", "Lamentations", "OT"), ("EZE", "Ezek", "EZK", "Ezekiel", "OT"),
    ("DAN", "Dan", "DAN", "Daniel", "OT"), ("HOS", "Hos", "HOS", "Hosea", "OT"),
    ("JOE", "Joel", "JOL", "Joel", "OT"), ("AMO", "Amos", "AMO", "Amos", "OT"),
    ("OBA", "Obad", "OBA", "Obadiah", "OT"), ("JON", "Jonah", "JON", "Jonah", "OT"),
    ("MIC", "Mic", "MIC", "Micah", "OT"), ("NAH", "Nah", "NAM", "Nahum", "OT"),
    ("HAB", "Hab", "HAB", "Habakkuk", "OT"), ("ZEP", "Zeph", "ZEP", "Zephaniah", "OT"),
    ("HAG", "Hag", "HAG", "Haggai", "OT"), ("ZEC", "Zech", "ZEC", "Zechariah", "OT"),
    ("MAL", "Mal", "MAL", "Malachi", "OT"),
    ("TOB", "Tob", "TOB", "Tobit", "AP"), ("JDT", "Jdt", "JDT", "Judith", "AP"),
    ("ESG", "AddEsth", "ESG", "Esther (Greek)", "AP"), ("WIS", "Wis", "WIS", "Wisdom of Solomon", "AP"),
    ("SIR", "Sir", "SIR", "Sirach", "AP"), ("BAR", "Bar", "BAR", "Baruch", "AP"),
    ("1MA", "1Macc", "1MA", "1 Maccabees", "AP"), ("2MA", "2Macc", "2MA", "2 Maccabees", "AP"),
    ("1ES", "1Esd", "1ES", "1 Esdras", "AP"), ("PRM", "PrMan", "MAN", "Prayer of Manasseh", "AP"),
    ("PSX", "Ps151", "PS2", "Psalm 151", "AP"), ("3MA", "3Macc", "3MA", "3 Maccabees", "AP"),
    ("4ES", "2Esd", "2ES", "2 Esdras", "AP"), ("4MA", "4Macc", "4MA", "4 Maccabees", "AP"),
    ("DNG", "AddDan", "DAG", "Daniel (Greek)", "AP"),
    ("MAT", "Matt", "MAT", "Matthew", "NT"), ("MAR", "Mark", "MRK", "Mark", "NT"),
    ("LUK", "Luke", "LUK", "Luke", "NT"), ("JOH", "John", "JHN", "John", "NT"),
    ("ACT", "Acts", "ACT", "Acts", "NT"), ("ROM", "Rom", "ROM", "Romans", "NT"),
    ("1CO", "1Cor", "1CO", "1 Corinthians", "NT"), ("2CO", "2Cor", "2CO", "2 Corinthians", "NT"),
    ("GAL", "Gal", "GAL", "Galatians", "NT"), ("EPH", "Eph", "EPH", "Ephesians", "NT"),
    ("PHI", "Phil", "PHP", "Philippians", "NT"), ("COL", "Col", "COL", "Colossians", "NT"),
    ("1TH", "1Thess", "1TH", "1 Thessalonians", "NT"), ("2TH", "2Thess", "2TH", "2 Thessalonians", "NT"),
    ("1TI", "1Tim", "1TI", "1 Timothy", "NT"), ("2TI", "2Tim", "2TI", "2 Timothy", "NT"),
    ("TIT", "Titus", "TIT", "Titus", "NT"), ("PHM", "Phlm", "PHM", "Philemon", "NT"),
    ("HEB", "Heb", "HEB", "Hebrews", "NT"), ("JAM", "Jas", "JAS", "James", "NT"),
    ("1PE", "1Pet", "1PE", "1 Peter", "NT"), ("2PE", "2Pet", "2PE", "2 Peter", "NT"),
    ("1JO", "1John", "1JN", "1 John", "NT"), ("2JO", "2John", "2JN", "2 John", "NT"),
    ("3JO", "3John", "3JN", "3 John", "NT"), ("JUD", "Jude", "JUD", "Jude", "NT"),
    ("REV", "Rev", "REV", "Revelation", "NT"),
]
BY_CODE = {b[0]: b for b in BOOKS}
VPL_LINE = re.compile(r"^(\w{3}) (\d+):(\d+) (.*)$")


def fetch_zip_member(url: str, suffix: str) -> str:
    CACHE.mkdir(parents=True, exist_ok=True)
    path = CACHE / url.rsplit("/", 1)[1]
    if not path.exists():
        print(f"downloading {url}", file=sys.stderr)
        path.write_bytes(httpx.get(url, follow_redirects=True, timeout=120).raise_for_status().content)
    with zipfile.ZipFile(path) as z:
        name = next(n for n in z.namelist() if n.endswith(suffix))
        return z.read(name).decode("utf-8-sig")


def parse_vpl(text: str) -> list[dict]:
    verses, seen = [], set()
    for line in text.splitlines():
        m = VPL_LINE.match(line.strip())
        if not m:
            continue
        code, ch, v, body = m[1], int(m[2]), int(m[3]), m[4].strip()
        book = BY_CODE.get(code)
        if book is None:
            raise ValueError(f"unknown book code {code!r}; add it to BOOKS")
        osis = f"{book[1]}.{ch}.{v}"
        if osis in seen or ch < 1 or v < 1:
            continue  # skip duplicate/zero-numbered lines rather than corrupt the dense index
        seen.add(osis)
        verses.append({"id": len(verses), "osis": osis, "book": book[1], "chapter": ch,
                       "verse": v, "section": book[4], "text": body})
    return verses


def parse_xrefs(text: str, index: dict[str, int]) -> tuple[list[tuple[int, int, int]], int]:
    """OpenBible rows: 'From<TAB>To<TAB>Votes'. A 'To' range maps to its first verse."""
    edges, dropped = {}, 0
    for line in text.splitlines()[1:]:
        parts = line.split("\t")
        if len(parts) < 3:
            continue
        src, dst = index.get(parts[0]), index.get(parts[1].split("-")[0])
        if src is None or dst is None or src == dst:
            dropped += 1
            continue
        w = max(-32768, min(32767, int(parts[2])))
        edges[(src, dst)] = max(w, edges.get((src, dst), -32768))
    return [(s, d, w) for (s, d), w in edges.items()], dropped


def pack_edges(edges: list[tuple[int, int, int]]) -> bytes:
    """Interleaved uint16 [src, dst, weight] sorted by weight desc; weight is read as int16 client-side."""
    arr = np.array(sorted(edges, key=lambda e: -e[2]), dtype=np.int32).reshape(-1, 3)
    assert arr.size == 0 or arr[:, :2].max() < 65536, "verse index exceeds uint16"
    return arr.astype(np.int16).view(np.uint16).tobytes() if arr.size else b""


def embed(verses: list[dict]) -> np.ndarray:
    path = CACHE / f"embeddings-{EMBED_MODEL}.npy"
    if path.exists():
        cached = np.load(path)
        if len(cached) == len(verses):
            return cached
    key = os.environ["VOYAGE_API_KEY"]
    out, batch = [], 128
    with httpx.Client(timeout=120, headers={"Authorization": f"Bearer {key}"}) as c:
        for i in range(0, len(verses), batch):
            chunk = [f"{v['osis']}: {v['text']}" for v in verses[i:i + batch]]
            r = c.post("https://api.voyageai.com/v1/embeddings", json={
                "input": chunk, "model": EMBED_MODEL, "input_type": "document", "output_dimension": EMBED_DIM})
            r.raise_for_status()
            out.extend(d["embedding"] for d in sorted(r.json()["data"], key=lambda d: d["index"]))
            print(f"embedded {min(i + batch, len(verses))}/{len(verses)}", file=sys.stderr)
    emb = np.asarray(out, dtype=np.float32)
    emb /= np.linalg.norm(emb, axis=1, keepdims=True)
    np.save(path, emb)
    return emb


def semantic_links(verses: list[dict], emb: np.ndarray) -> list[tuple[int, int, int]]:
    """Each Apocrypha verse -> its top-K most similar canonical verses."""
    ap = np.array([v["id"] for v in verses if v["section"] == "AP"])
    canon = np.array([v["id"] for v in verses if v["section"] != "AP"])
    links = []
    for start in range(0, len(ap), 512):
        ids = ap[start:start + 512]
        sims = emb[ids] @ emb[canon].T
        top = np.argpartition(-sims, SEMANTIC_K, axis=1)[:, :SEMANTIC_K]
        for row, src in enumerate(ids):
            for j in top[row]:
                if sims[row, j] >= SEMANTIC_MIN_SIM:
                    links.append((int(src), int(canon[j]), int(round(float(sims[row, j]) * 100))))
    return links


def load_db(verses, xrefs, semantic) -> None:
    import psycopg
    with psycopg.connect(os.environ["DATABASE_URL"]) as conn, conn.cursor() as cur:
        cur.execute("truncate cross_references, verses_metadata")
        with cur.copy("copy verses_metadata (id, osis, book, chapter, verse, section, web_text) from stdin") as cp:
            for v in verses:
                cp.write_row((v["id"], v["osis"], v["book"], v["chapter"], v["verse"], v["section"], v["text"]))
        with cur.copy("copy cross_references (source_id, target_id, weight, rel_type) from stdin") as cp:
            for s, d, w in xrefs:
                cp.write_row((s, d, w, "unclassified"))
            for s, d, w in semantic:
                cp.write_row((s, d, w, "semantic"))
    print(f"loaded {len(verses)} verses, {len(xrefs) + len(semantic)} edges", file=sys.stderr)


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--embed", action="store_true", help="embed WEB text (needs VOYAGE_API_KEY) and add semantic Apocrypha links")
    ap.add_argument("--load", action="store_true", help="load Postgres (needs DATABASE_URL)")
    args = ap.parse_args()

    verses = parse_vpl(fetch_zip_member(WEB_URL, "_vpl.txt"))
    index = {v["osis"]: v["id"] for v in verses}
    xrefs, dropped = parse_xrefs(fetch_zip_member(XREF_URL, ".txt"), index)
    print(f"{len(verses)} verses, {len(xrefs)} cross-refs ({dropped} rows unmapped)", file=sys.stderr)

    emb = embed(verses) if args.embed else None
    semantic = semantic_links(verses, emb) if emb is not None else []
    print(f"{len(semantic)} semantic Apocrypha links", file=sys.stderr)

    OUT.mkdir(parents=True, exist_ok=True)
    meta = {"books": [{"osis": b[1], "usfm": b[2], "name": b[3], "section": b[4]} for b in BOOKS],
            "verses": [v["osis"] for v in verses]}
    (OUT / "meta.json").write_text(json.dumps(meta, separators=(",", ":")))
    # shortcut: semantic weights (similarity*100) share the vote scale so one slider filters both; split if users find it misleading.
    (OUT / "edges.bin").write_bytes(pack_edges(xrefs + semantic))
    print(f"wrote {OUT}", file=sys.stderr)

    if args.load:
        load_db(verses, xrefs, semantic)


if __name__ == "__main__":
    main()
