"use client";
import { useEffect, useRef } from "react";
import { neighbors, type Graph } from "@/lib/graph";

// Macro view: every cross-reference as an arc over a linear canon axis (OT | Apocrypha | NT).
// One instanced WebGL2 draw call; the raw edges.bin buffer is the instance buffer (no conversion).
const SEGMENTS = 24;

const VS = `#version 300 es
in float a_t;
in vec2 a_ends;
uniform float u_n, u_ap, u_nt, u_alpha;
uniform vec3 u_ot, u_apc, u_ntc;
out vec4 v_color;
void main() {
  float x0 = a_ends.x / u_n * 2.0 - 1.0, x1 = a_ends.y / u_n * 2.0 - 1.0;
  float c = (x0 + x1) * 0.5, r = abs(x1 - x0) * 0.5, a = 3.14159265 * a_t;
  float dir = a_ends.x < a_ends.y ? 1.0 : -1.0; // forward refs arc above the axis, backward below
  gl_Position = vec4(c - r * cos(a), dir * r * sin(a) * 0.96, 0.0, 1.0);
  vec3 col = a_ends.x < u_ap ? u_ot : (a_ends.x < u_nt ? u_apc : u_ntc);
  v_color = vec4(col, u_alpha);
}`;
const FS = `#version 300 es
precision mediump float;
in vec4 v_color;
out vec4 o;
void main() { o = v_color; }`;

const hex = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255);
export const SECTION_COLORS = { OT: "#d4a64a", AP: "#34d399", NT: "#818cf8" } as const;

type Props = { graph: Graph; count: number; selected: number | null; dark: boolean; onPick: (verse: number) => void };

export default function ArcCanvas({ graph, count, selected, dark, onPick }: Props) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const update = useRef<(s: { count: number; selected: number | null; dark: boolean }) => void>(undefined);

  useEffect(() => {
    const el = canvas.current!;
    const gl = el.getContext("webgl2", { antialias: true, premultipliedAlpha: false });
    if (!gl) return;
    const prog = gl.createProgram()!;
    for (const [type, src] of [[gl.VERTEX_SHADER, VS], [gl.FRAGMENT_SHADER, FS]] as const) {
      const sh = gl.createShader(type)!;
      gl.shaderSource(sh, src);
      gl.compileShader(sh);
      if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(sh) ?? "shader");
      gl.attachShader(prog, sh);
    }
    gl.linkProgram(prog);
    gl.useProgram(prog);
    const u = (name: string) => gl.getUniformLocation(prog, name);
    const aT = gl.getAttribLocation(prog, "a_t"), aEnds = gl.getAttribLocation(prog, "a_ends");

    const tBuf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, tBuf);
    gl.bufferData(gl.ARRAY_BUFFER, Float32Array.from({ length: SEGMENTS + 1 }, (_, i) => i / SEGMENTS), gl.STATIC_DRAW);

    const allBuf = gl.createBuffer(), hiBuf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, allBuf);
    gl.bufferData(gl.ARRAY_BUFFER, graph.edges, gl.STATIC_DRAW);

    const vaoFor = (buf: WebGLBuffer, stride: number) => {
      const vao = gl.createVertexArray()!;
      gl.bindVertexArray(vao);
      gl.bindBuffer(gl.ARRAY_BUFFER, tBuf);
      gl.enableVertexAttribArray(aT);
      gl.vertexAttribPointer(aT, 1, gl.FLOAT, false, 0, 0);
      gl.bindBuffer(gl.ARRAY_BUFFER, buf);
      gl.enableVertexAttribArray(aEnds);
      gl.vertexAttribPointer(aEnds, 2, gl.UNSIGNED_SHORT, false, stride, 0);
      gl.vertexAttribDivisor(aEnds, 1);
      gl.bindVertexArray(null);
      return vao;
    };
    const allVao = vaoFor(allBuf!, 6), hiVao = vaoFor(hiBuf!, 4);

    gl.uniform1f(u("u_n"), graph.n);
    gl.uniform1f(u("u_ap"), graph.apStart);
    gl.uniform1f(u("u_nt"), graph.ntStart);
    gl.enable(gl.BLEND);

    let state = { count, selected, dark };
    const render = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const w = Math.round(el.clientWidth * dpr), h = Math.round(el.clientHeight * dpr);
      if (el.width !== w || el.height !== h) { el.width = w; el.height = h; }
      gl.viewport(0, 0, w, h);
      const bg = state.dark ? [0.04, 0.05, 0.08] : [0.98, 0.97, 0.95];
      gl.clearColor(bg[0], bg[1], bg[2], 1);
      gl.clear(gl.COLOR_BUFFER_BIT);
      // Additive glow on dark; plain alpha on light (additive would wash out to white).
      gl.blendFunc(gl.SRC_ALPHA, state.dark ? gl.ONE : gl.ONE_MINUS_SRC_ALPHA);
      const dim = state.selected !== null ? 0.35 : 1;
      gl.uniform1f(u("u_alpha"), Math.min(0.6, 40 / Math.max(state.count, 1) ** 0.6) * dim);
      const cols = state.dark ? SECTION_COLORS : { OT: "#a16207", AP: "#047857", NT: "#4338ca" };
      gl.uniform3fv(u("u_ot"), hex(cols.OT));
      gl.uniform3fv(u("u_apc"), hex(cols.AP));
      gl.uniform3fv(u("u_ntc"), hex(cols.NT));
      gl.bindVertexArray(allVao);
      gl.drawArraysInstanced(gl.LINE_STRIP, 0, SEGMENTS + 1, state.count);

      if (state.selected !== null) {
        const nb = neighbors(graph, state.selected, 400);
        const pairs = new Uint16Array(nb.flatMap((x) => [state.selected!, x.id]));
        gl.bindBuffer(gl.ARRAY_BUFFER, hiBuf);
        gl.bufferData(gl.ARRAY_BUFFER, pairs, gl.DYNAMIC_DRAW);
        gl.uniform1f(u("u_alpha"), 0.9);
        gl.bindVertexArray(hiVao);
        gl.drawArraysInstanced(gl.LINE_STRIP, 0, SEGMENTS + 1, nb.length);
      }
      gl.bindVertexArray(null);
    };
    // Static scene: redraw only when inputs or size change, never on a loop.
    update.current = (s) => { state = s; requestAnimationFrame(render); };
    const ro = new ResizeObserver(() => requestAnimationFrame(render));
    ro.observe(el);
    // Don't loseContext() here: a canvas has one WebGL context, and StrictMode re-runs this effect on the same canvas.
    return () => { ro.disconnect(); update.current = undefined; gl.deleteBuffer(allBuf); gl.deleteBuffer(hiBuf); gl.deleteBuffer(tBuf); };
  }, [graph]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    update.current?.({ count, selected, dark });
  }, [count, selected, dark]);

  const pick = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const center = ((e.clientX - rect.left) / rect.width) * graph.n;
    const slop = Math.max(1, (8 / rect.width) * graph.n); // ~8px touch tolerance
    // Snap to the best-connected verse near the tap so taps land on something meaningful.
    let best = Math.round(center), bestDeg = -1;
    for (let v = Math.max(0, Math.floor(center - slop)); v <= Math.min(graph.n - 1, center + slop); v++) {
      const d = graph.off[v + 1] - graph.off[v];
      if (d > bestDeg) { bestDeg = d; best = v; }
    }
    onPick(best);
  };

  return (
    <canvas
      ref={canvas}
      onPointerUp={pick}
      className="h-full w-full cursor-crosshair touch-none"
      role="img"
      aria-label={`Arc diagram of ${count.toLocaleString()} cross-references. Tap a point on the axis to open that verse.`}
    />
  );
}
