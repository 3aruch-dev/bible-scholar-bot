"use client";
import { useEffect, useState, useSyncExternalStore } from "react";
import { label, parseRef } from "@/lib/bible";
import { loadGraph, thresholdAt, type Graph } from "@/lib/graph";
import ArcCanvas, { SECTION_COLORS } from "./ArcCanvas";
import { buildPrompt, claudeUrl } from "@/lib/askClaude";
import AskClaude from "./AskClaude";
import EgoCanvas, { type Edge } from "./EgoCanvas";
import Reader from "./Reader";

const darkQuery = () => matchMedia("(prefers-color-scheme: dark)");
const useDark = () =>
  useSyncExternalStore(
    (cb) => { darkQuery().addEventListener("change", cb); return () => darkQuery().removeEventListener("change", cb); },
    () => darkQuery().matches,
    () => true,
  );

// Slider is logarithmic: 1,000 strongest links up to every link.
const MIN_EDGES = 1000;
const toCount = (s: number, total: number) => Math.round(MIN_EDGES * (total / MIN_EDGES) ** s);

type Tab = "reader" | "ask";
const SHEET = { peek: 72, half: 50, full: 88 }; // px, vh, vh

export default function Workspace() {
  const [graph, setGraph] = useState<Graph | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [slider, setSlider] = useState(0.35);
  const [verse, setVerse] = useState<number | null>(null);
  const [view, setView] = useState<"macro" | "micro">("macro");
  const [depth, setDepth] = useState<1 | 2>(1);
  const [edge, setEdge] = useState<Edge | null>(null);
  const [tab, setTab] = useState<Tab>("reader");
  const [split, setSplit] = useState(40); // desktop left pane %
  const [sheet, setSheet] = useState<keyof typeof SHEET>("peek");
  const [query, setQuery] = useState("");
  const dark = useDark();

  useEffect(() => { loadGraph().then(setGraph, (e) => setLoadError(String(e))); }, []);

  if (loadError) return <p className="p-6 text-red-600" role="alert">Could not load the cross-reference graph: {loadError}</p>;
  if (!graph) return <p className="grid h-dvh place-items-center text-sm text-slate-500">Loading 344,000 cross-references…</p>;

  const count = toCount(slider, graph.edgeCount);
  const focusVerse = (v: number) => { setVerse(v); setView("micro"); setEdge(null); };
  const focus = edge ? [edge.a, edge.b] : verse !== null ? [verse] : [];


  const toolbar = (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-slate-900/10 px-3 py-2 text-xs dark:border-white/10">
      <form onSubmit={(e) => { e.preventDefault(); const v = parseRef(graph.ix, query); if (v !== null) { focusVerse(v); setQuery(""); } }} className="flex">
        <label htmlFor="ref" className="sr-only">Go to verse</label>
        <input id="ref" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Go to… e.g. Isa 53:5, Sir 24:3"
          className="w-48 rounded-md border border-slate-900/15 bg-transparent px-2 py-1.5 text-base outline-none focus:border-indigo-500 sm:text-xs dark:border-white/15" />
      </form>
      {view === "macro" ? (
        <label className="flex items-center gap-2">
          <span className="text-slate-500">Links</span>
          <input type="range" min={0} max={1} step={0.001} value={slider} onChange={(e) => setSlider(Number(e.target.value))} className="w-36 accent-indigo-500" aria-valuetext={`${count} links`} />
          <span className="tabular-nums">{count.toLocaleString()} <span className="text-slate-500">(≥{thresholdAt(graph, count)} votes)</span></span>
        </label>
      ) : (
        <>
          <button onClick={() => { setView("macro"); setEdge(null); }} className="rounded-md border border-slate-900/15 px-2 py-1 dark:border-white/15">← Whole canon</button>
          <div role="radiogroup" aria-label="Depth" className="flex rounded-md border border-slate-900/15 dark:border-white/15">
            {([1, 2] as const).map((d) => (
              <button key={d} role="radio" aria-checked={depth === d} onClick={() => setDepth(d)} className={`px-2 py-1 ${depth === d ? "bg-slate-900 text-white dark:bg-white dark:text-slate-900" : ""}`}>{d}-hop</button>
            ))}
          </div>
        </>
      )}
      <span className="ml-auto hidden gap-3 sm:flex">
        {(["OT", "AP", "NT"] as const).map((s) => (
          <span key={s} className="flex items-center gap-1"><i className="inline-block size-2 rounded-full" style={{ background: SECTION_COLORS[s] }} />{{ OT: "Old Testament", AP: "Apocrypha", NT: "New Testament" }[s]}</span>
        ))}
      </span>
    </div>
  );

  const canvas = (
    <div className="relative min-h-0 flex-1">
      {view === "macro" ? (
        <ArcCanvas graph={graph} count={count} selected={verse} dark={dark} onPick={focusVerse} />
      ) : (
        <EgoCanvas graph={graph} center={verse!} depth={depth} dark={dark} selectedEdge={edge} onSelectEdge={setEdge} />
      )}
      {edge && (
        <div className="absolute inset-x-3 top-3 mx-auto max-w-md rounded-lg border border-slate-900/10 bg-white/95 p-3 text-sm shadow-lg backdrop-blur dark:border-white/10 dark:bg-slate-900/95">
          <p className="font-medium">{label(graph.ix, graph.ix.meta.verses[edge.a])} ↔ {label(graph.ix, graph.ix.meta.verses[edge.b])}</p>
          <div className="mt-2 flex gap-2">
            <a href={claudeUrl(buildPrompt(graph, [edge.a, edge.b], ""))} target="_blank" rel="noopener noreferrer" className="rounded-md bg-indigo-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-indigo-500">Ask Claude why ↗</a>
            <button onClick={() => focusVerse(edge.b)} className="rounded-md border border-slate-900/15 px-3 py-1.5 text-xs dark:border-white/15">Center on {label(graph.ix, graph.ix.meta.verses[edge.b])}</button>
            <button onClick={() => setEdge(null)} className="ml-auto px-2 text-xs text-slate-500" aria-label="Close">✕</button>
          </div>
        </div>
      )}
    </div>
  );

  const tabs = (
    <div role="tablist" className="flex gap-1 px-3 pt-2 text-sm">
      {(["reader", "ask"] as const).map((t) => (
        <button key={t} role="tab" aria-selected={tab === t} onClick={() => { setTab(t); setSheet((s) => (s === "peek" ? "half" : s)); }}
          className={`rounded-md px-3 py-1.5 font-medium capitalize ${tab === t ? "bg-slate-900/10 dark:bg-white/10" : "text-slate-500"}`}>
          {t === "ask" ? "Ask Claude" : "Reader"}
        </button>
      ))}
      <a href="https://www.openbible.info/labs/cross-references/" target="_blank" rel="noopener" className="ml-auto self-center text-[11px] text-slate-500 hover:underline">
        Cross-refs: OpenBible.info (CC-BY)
      </a>
    </div>
  );
  // Both panels stay mounted so a typed question survives tab switches.
  const panels = (
    <div className="relative min-h-0 flex-1">
      <div className={tab === "reader" ? "h-full" : "hidden"}><Reader graph={graph} verse={verse} /></div>
      <div className={tab === "ask" ? "h-full" : "hidden"}><AskClaude graph={graph} focus={focus} /></div>
    </div>
  );

  const startDrag = (e: React.PointerEvent) => {
    const move = (ev: PointerEvent) => setSplit(Math.min(70, Math.max(25, (ev.clientX / innerWidth) * 100)));
    const up = () => { removeEventListener("pointermove", move); removeEventListener("pointerup", up); };
    addEventListener("pointermove", move);
    addEventListener("pointerup", up);
    e.preventDefault();
  };
  const cycleSheet = () => setSheet((s) => (s === "peek" ? "half" : s === "half" ? "full" : "peek"));

  // One responsive tree (never two): mobile = graph behind a fixed bottom sheet; md+ = resizable split.
  const vars = { "--split": `${split}%`, "--sheet": sheet === "peek" ? `${SHEET.peek}px` : `${SHEET[sheet]}dvh` } as React.CSSProperties;
  return (
    <main className="h-dvh overflow-hidden md:flex" style={vars}>
      <section className="fixed inset-x-0 bottom-0 z-10 flex h-(--sheet) flex-col rounded-t-2xl border-t border-slate-900/10 bg-white shadow-2xl transition-[height] duration-300 motion-reduce:transition-none md:static md:z-auto md:h-full md:w-(--split) md:min-w-0 md:rounded-none md:border-t-0 md:border-r md:shadow-none md:transition-none dark:border-white/10 dark:bg-slate-950">
        <button onClick={cycleSheet} aria-label={`Resize panel (now ${sheet})`} className="flex justify-center py-2 md:hidden">
          <span className="h-1.5 w-10 rounded-full bg-slate-400/60" />
        </button>
        <header className="hidden px-4 pt-3 text-sm font-semibold tracking-tight md:block">Bible Scholar</header>
        {tabs}
        <div className={`min-h-0 flex-1 flex-col ${sheet === "peek" ? "hidden md:flex" : "flex"}`}>{panels}</div>
      </section>
      <div role="separator" aria-orientation="vertical" aria-valuenow={Math.round(split)} tabIndex={0}
        onPointerDown={startDrag}
        onKeyDown={(e) => { if (e.key === "ArrowLeft") setSplit((s) => Math.max(25, s - 2)); if (e.key === "ArrowRight") setSplit((s) => Math.min(70, s + 2)); }}
        className="hidden w-1.5 cursor-col-resize hover:bg-indigo-500/40 focus:bg-indigo-500/40 focus:outline-none md:block" />
      <section className="flex h-full min-w-0 flex-col pb-[72px] md:flex-1 md:pb-0">{toolbar}{canvas}</section>
    </main>
  );
}
