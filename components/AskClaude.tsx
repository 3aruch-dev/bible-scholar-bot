"use client";
import { useState } from "react";
import { buildPrompt, claudeUrl } from "@/lib/askClaude";
import { label } from "@/lib/bible";
import type { Graph } from "@/lib/graph";

export default function AskClaude({ graph, focus }: { graph: Graph; focus: number[] }) {
  const [question, setQuestion] = useState("");
  const [copied, setCopied] = useState(false);

  if (focus.length === 0) {
    return <p className="p-4 text-sm text-slate-500">Pick a verse or a connection on the graph, then ask Claude about it.</p>;
  }
  const prompt = buildPrompt(graph, focus, question);
  const copy = async () => {
    await navigator.clipboard.writeText(prompt);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <div className="flex h-full flex-col gap-3 overflow-y-auto p-4 text-sm">
      <p>
        <span className="text-slate-500">About </span>
        <span className="font-medium">{focus.map((id) => label(graph.ix, graph.ix.meta.verses[id])).join(" ↔ ")}</span>
      </p>
      <label htmlFor="q" className="sr-only">Your question (optional)</label>
      <textarea
        id="q"
        value={question}
        onChange={(e) => setQuestion(e.target.value)}
        maxLength={1500}
        rows={3}
        placeholder={focus.length === 2 ? "Optional: your own question about this link" : "Optional: your own question about this verse"}
        className="rounded-md border border-slate-900/15 bg-transparent px-3 py-2 text-base outline-none focus:border-indigo-500 sm:text-sm dark:border-white/15"
      />
      <div className="flex gap-2">
        <a href={claudeUrl(prompt)} target="_blank" rel="noopener noreferrer"
          className="rounded-md bg-indigo-600 px-3 py-2 font-medium text-white hover:bg-indigo-500">
          Ask Claude ↗
        </a>
        <button onClick={copy} className="rounded-md border border-slate-900/15 px-3 py-2 dark:border-white/15" aria-live="polite">
          {copied ? "Copied" : "Copy prompt"}
        </button>
      </div>
      <p className="text-xs text-slate-500">Opens claude.ai in a new tab with this prompt filled in. You review and send it from your own Claude account.</p>
      <details className="text-xs text-slate-500">
        <summary className="cursor-pointer">Preview prompt</summary>
        <pre className="mt-2 whitespace-pre-wrap font-sans">{prompt}</pre>
      </details>
    </div>
  );
}
