"use client";
import { useEffect, useMemo, useRef } from "react";
import { label, splitOsis, type Section } from "@/lib/bible";
import { neighbors, type Graph } from "@/lib/graph";
import { SECTION_COLORS } from "./ArcCanvas";

// Micro view: radial ego-network. Ring 1 = direct cross-references, ring 2 = their strongest links.
type Node = { id: number; ring: 0 | 1 | 2; angle: number; parent: number; w: number };
export type Edge = { a: number; b: number };

const RING1 = 24, RING2_PER = 3;

function layout(g: Graph, center: number, depth: 1 | 2): Node[] {
  // Ring 1 sorted by canonical order so the circle reads like the Bible, Genesis -> Revelation.
  const r1 = neighbors(g, center, RING1).sort((a, b) => a.id - b.id);
  const nodes: Node[] = [{ id: center, ring: 0, angle: 0, parent: -1, w: 0 }];
  const seen = new Set([center, ...r1.map((x) => x.id)]);
  r1.forEach((x, i) => nodes.push({ id: x.id, ring: 1, angle: (i / r1.length) * Math.PI * 2 - Math.PI / 2, parent: center, w: x.w }));
  if (depth === 2) {
    const step = (Math.PI * 2) / Math.max(r1.length, 1);
    for (const p of nodes.filter((n) => n.ring === 1)) {
      const kids = neighbors(g, p.id, 12).filter((x) => !seen.has(x.id)).slice(0, RING2_PER);
      kids.forEach((k, j) => {
        seen.add(k.id);
        nodes.push({ id: k.id, ring: 2, angle: p.angle + (j - (kids.length - 1) / 2) * step * 0.3, parent: p.id, w: k.w });
      });
    }
  }
  return nodes;
}

const shortLabel = (g: Graph, id: number) => {
  const o = g.ix.meta.verses[id], { book, chapter, verse } = splitOsis(o);
  return `${book} ${chapter}:${verse}`;
};

type Props = {
  graph: Graph;
  center: number;
  depth: 1 | 2;
  dark: boolean;
  selectedEdge: Edge | null;
  onSelectEdge: (e: Edge) => void;
};

export default function EgoCanvas({ graph, center, depth, dark, selectedEdge, onSelectEdge }: Props) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const nodes = useMemo(() => layout(graph, center, depth), [graph, center, depth]);
  const positions = useRef(new Map<number, [number, number]>());

  useEffect(() => {
    const el = canvas.current!, ctx = el.getContext("2d")!;
    const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
    const start = performance.now(), DURATION = reduce ? 0 : 450;
    let frame = 0;

    const paint = (now: number) => {
      const dpr = Math.min(devicePixelRatio || 1, 2);
      const W = el.clientWidth, H = el.clientHeight;
      if (el.width !== W * dpr) { el.width = W * dpr; el.height = H * dpr; }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, W, H);
      const t = DURATION ? Math.min(1, (now - start) / DURATION) : 1, ease = 1 - (1 - t) ** 3;
      const R = Math.min(W, H) * 0.5 - 40, cx = W / 2, cy = H / 2;
      const radius = { 0: 0, 1: R * (depth === 2 ? 0.55 : 0.85), 2: R * 0.95 };
      const pos = positions.current;
      pos.clear();
      for (const n of nodes) pos.set(n.id, [cx + Math.cos(n.angle) * radius[n.ring] * ease, cy + Math.sin(n.angle) * radius[n.ring] * ease]);

      const sel = (n: Node) => selectedEdge && ((selectedEdge.a === n.parent && selectedEdge.b === n.id) || (selectedEdge.b === n.parent && selectedEdge.a === n.id));
      const maxW = Math.max(1, ...nodes.map((n) => n.w));
      for (const n of nodes) {
        if (n.ring === 0) continue;
        const [x0, y0] = pos.get(n.parent)!, [x1, y1] = pos.get(n.id)!;
        ctx.strokeStyle = sel(n) ? (dark ? "#fde68a" : "#b45309") : dark ? "rgba(226,232,240,0.25)" : "rgba(30,41,59,0.22)";
        ctx.lineWidth = sel(n) ? 3 : 0.75 + 2.5 * Math.max(0, n.w) / maxW;
        ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x1, y1); ctx.stroke();
      }
      ctx.font = `11px ${getComputedStyle(el).fontFamily}`;
      ctx.textBaseline = "middle";
      for (const n of nodes) {
        const [x, y] = pos.get(n.id)!;
        const section = graph.ix.bookOf.get(splitOsis(graph.ix.meta.verses[n.id]).book)?.section as Section;
        ctx.fillStyle = SECTION_COLORS[section];
        ctx.beginPath(); ctx.arc(x, y, n.ring === 0 ? 9 : n.ring === 1 ? 6 : 4, 0, Math.PI * 2); ctx.fill();
        if (n.ring < 2 && t === 1) {
          ctx.fillStyle = dark ? "#e2e8f0" : "#1e293b";
          const right = Math.cos(n.angle) >= 0 || n.ring === 0;
          ctx.textAlign = n.ring === 0 ? "center" : right ? "left" : "right";
          const text = n.ring === 0 ? label(graph.ix, graph.ix.meta.verses[n.id]) : shortLabel(graph, n.id);
          ctx.fillText(text, n.ring === 0 ? x : x + (right ? 10 : -10), n.ring === 0 ? y - 18 : y);
        }
      }
      if (t < 1) frame = requestAnimationFrame(paint);
    };
    frame = requestAnimationFrame(paint);
    const ro = new ResizeObserver(() => { cancelAnimationFrame(frame); frame = requestAnimationFrame(paint); });
    ro.observe(el);
    return () => { cancelAnimationFrame(frame); ro.disconnect(); };
  }, [graph, nodes, depth, dark, selectedEdge]);

  const pick = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const px = e.clientX - rect.left, py = e.clientY - rect.top;
    let best: Node | null = null, bestD = 22 * 22; // generous touch radius
    for (const n of nodes) {
      const p = positions.current.get(n.id);
      if (!p || n.ring === 0) continue;
      const d = (p[0] - px) ** 2 + (p[1] - py) ** 2;
      if (d < bestD) { bestD = d; best = n; }
    }
    if (best) onSelectEdge({ a: best.parent, b: best.id });
  };

  return (
    <div className="relative h-full w-full">
      <canvas ref={canvas} onPointerUp={pick} className="h-full w-full touch-none" aria-hidden />
      {/* Accessible equivalent of the canvas: every connection as a button. */}
      <ul className="sr-only">
        {nodes.filter((n) => n.ring > 0).map((n) => (
          <li key={`${n.parent}-${n.id}`}>
            <button onClick={() => onSelectEdge({ a: n.parent, b: n.id })}>
              {label(graph.ix, graph.ix.meta.verses[n.parent])} connects to {label(graph.ix, graph.ix.meta.verses[n.id])}
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
