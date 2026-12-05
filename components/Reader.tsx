"use client";
import { useEffect, useState } from "react";
import { label, sectionOf, splitOsis } from "@/lib/bible";
import type { Graph } from "@/lib/graph";
import { accessToken } from "@/lib/session";

type Passage = { text: string; translation: string; copyright: string };

export default function Reader({ graph, verse }: { graph: Graph; verse: number | null }) {
  const [t, setT] = useState<"esv" | "niv">("esv");
  const [state, setState] = useState<{ key?: string; passage?: Passage; error?: string }>({});
  const key = `${verse}:${t}`;
  const loading = verse !== null && state.key !== key;
  const osis = verse === null ? null : graph.ix.meta.verses[verse];
  const isAp = osis ? sectionOf(graph.ix, osis) === "AP" : false;

  useEffect(() => {
    if (verse === null) return;
    const ctrl = new AbortController();
    (async () => {
      const res = await fetch(`/api/passage?verse=${verse}&t=${t}`, {
        headers: { Authorization: `Bearer ${await accessToken()}` },
        signal: ctrl.signal,
      });
      const body = await res.json();
      setState(res.ok ? { key, passage: body } : { key, error: body.error ?? `Error ${res.status}` });
    })().catch((e) => e.name !== "AbortError" && setState({ key, error: e.message }));
    return () => ctrl.abort();
  }, [graph, verse, t, key]);

  if (verse === null || !osis) {
    return <p className="p-4 text-sm text-slate-500">Pick a verse on the graph, or search for a reference.</p>;
  }
  const { book, chapter } = splitOsis(osis);
  return (
    <div className="h-full overflow-y-auto p-4">
      <div className="mb-3 flex items-baseline justify-between gap-3">
        <h2 className="text-base font-semibold tracking-tight">
          {graph.ix.bookOf.get(book)?.name} {chapter}
          <span className="ml-2 text-xs font-normal text-slate-500">focus {label(graph.ix, osis)}</span>
        </h2>
        {isAp ? (
          <span className="text-xs text-emerald-700 dark:text-emerald-400">WEB · Apocrypha</span>
        ) : (
          <div role="radiogroup" aria-label="Translation" className="flex rounded-md border border-slate-900/15 text-xs dark:border-white/15">
            {(["esv", "niv"] as const).map((x) => (
              <button key={x} role="radio" aria-checked={t === x} onClick={() => setT(x)}
                className={`px-2 py-1 uppercase ${t === x ? "bg-slate-900 text-white dark:bg-white dark:text-slate-900" : ""}`}>
                {x}
              </button>
            ))}
          </div>
        )}
      </div>
      {loading && <p className="animate-pulse text-sm text-slate-500">Loading…</p>}
      {!loading && state.error && <p className="text-sm text-red-600 dark:text-red-400" role="alert">{state.error}</p>}
      {!loading && state.passage && (
        <>
          <p className="font-serif text-[1.05rem] leading-8 whitespace-pre-line">{state.passage.text}</p>
          <p className="mt-4 text-[11px] leading-snug text-slate-500">{state.passage.copyright}</p>
        </>
      )}
    </div>
  );
}
