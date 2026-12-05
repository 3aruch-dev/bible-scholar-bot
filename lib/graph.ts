import { buildIndex, type Index, type Meta } from "./bible";

export type Graph = {
  ix: Index;
  n: number; // verse count
  edges: Uint16Array; // [src, dst, weight] triples, weight-desc; read weight via weights
  weights: Int16Array;
  edgeCount: number;
  apStart: number; // first Apocrypha verse id
  ntStart: number; // first NT verse id
  // undirected adjacency (CSR): neighbors of v are adj[off[v]..off[v+1]], sorted by weight desc
  off: Uint32Array;
  adj: Uint32Array; // neighbor verse id
  adjW: Int16Array;
};

export async function loadGraph(): Promise<Graph> {
  const [meta, buf] = await Promise.all([
    fetch("/graph/meta.json").then((r) => r.json() as Promise<Meta>),
    fetch("/graph/edges.bin").then((r) => r.arrayBuffer()),
  ]);
  return buildGraph(meta, buf);
}

export function buildGraph(meta: Meta, buf: ArrayBuffer): Graph {
  const ix = buildIndex(meta);
  const edges = new Uint16Array(buf), weights = new Int16Array(buf);
  const n = meta.verses.length, edgeCount = edges.length / 3;
  const firstOf = (s: string) => meta.verses.findIndex((v) => ix.bookOf.get(v.split(".")[0])?.section === s);

  // Edges are already weight-desc, so filling CSR in edge order keeps each neighbor list sorted.
  const deg = new Uint32Array(n + 1);
  for (let i = 0; i < edgeCount; i++) { deg[edges[3 * i]]++; deg[edges[3 * i + 1]]++; }
  const off = new Uint32Array(n + 1);
  for (let v = 0; v < n; v++) off[v + 1] = off[v] + deg[v];
  const fill = off.slice(0, n), adj = new Uint32Array(off[n]), adjW = new Int16Array(off[n]);
  for (let i = 0; i < edgeCount; i++) {
    const a = edges[3 * i], b = edges[3 * i + 1], w = weights[3 * i + 2];
    adj[fill[a]] = b; adjW[fill[a]++] = w;
    adj[fill[b]] = a; adjW[fill[b]++] = w;
  }
  return { ix, n, edges, weights, edgeCount, apStart: firstOf("AP"), ntStart: firstOf("NT"), off, adj, adjW };
}

/** Top neighbors of v (deduped, since a pair can be referenced in both directions). */
export function neighbors(g: Graph, v: number, limit: number): { id: number; w: number }[] {
  const out: { id: number; w: number }[] = [], seen = new Set<number>();
  for (let i = g.off[v]; i < g.off[v + 1] && out.length < limit; i++) {
    if (!seen.has(g.adj[i])) { seen.add(g.adj[i]); out.push({ id: g.adj[i], w: g.adjW[i] }); }
  }
  return out;
}

/** Minimum weight among the first `count` edges: the threshold the slider represents. */
export const thresholdAt = (g: Graph, count: number) => g.weights[3 * Math.max(0, Math.min(count, g.edgeCount) - 1) + 2];
