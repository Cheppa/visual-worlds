/* Formula: for:<expr>@cx,cy,scale ; variables x y t r a. */
import { Base } from './base';
import { BG, baseHue, hs } from '../lib/color';
import { $, esc } from '../lib/dom';
import { compile, FUNCS, type Env } from '../lib/expr';
import type { Rng } from '../lib/math';
import type { Apply, Axis, InfWorld, Rect, WorldType } from '../types';
import { FrameView, Pyramid } from './inf';

const VARS = (): Env => ({ x: 0, y: 0, t: 0, r: 0, a: 0 });
const fok = (d: string) => { try { compile(d.slice(4).split('@')[0], VARS()); return true } catch { return false } };

export class Form extends Base {
  readonly src: string; readonly view: { cx: number; cy: number; sc: number }; readonly pal: number[];
  private readonly env = VARS(); private readonly f: (() => number) | null; private readonly dyn: boolean; private t = 0;
  /** Whether the expression reads r / a: computing them per pixel costs more than many expressions. */
  private readonly useR: boolean; private readonly useA: boolean;
  constructor(dna: string, N: number) {
    super(dna, N); const [m, v] = dna.slice(4).replace(/\s/g, '').split('@'), q = (v || '0,0,3').split(',').map(Number);
    this.src = m; this.view = { cx: q[0] || 0, cy: q[1] || 0, sc: q[2] || 3 };
    const used = new Set<string>(); let f = null; try { f = compile(m, this.env, used) } catch { } this.f = f; this.useR = used.has('r'); this.useA = used.has('a');
    this.dyn = /\bt\b/.test(m); this.pal = Array.from({ length: 256 }, (_, i) => hs(this.h0 + i * 1.3, .8, .2 + .45 * (.5 + .5 * Math.sin(i / 256 * 6.283))));
  }
  /** Frames render progressively into a back buffer within a time budget and are shown only when complete,
      so large worlds stay responsive and never show a half-drawn frame (they just animate at a lower rate). */
  private back: Uint32Array | null = null; private row = -1; private passT = 0;
  step(n: number) { if (this.dyn) { this.t += n * .001; this.dirty = true } }
  flush() {
    if (!this.f) { if (!this.dirty) return false; this.dirty = false; this.px.fill(0xFF3030B0); return true }
    if (this.row < 0) { if (!this.dirty) return false; this.dirty = false; this.row = 0; this.passT = this.t; this.back ??= new Uint32Array(this.N * this.N) }
    if (!this.render()) return false;
    this.px.set(this.back!); this.row = -1; return true;
  }
  /** Continue the current frame; true once every row is done. Checks the clock every 8 rows. */
  private render() {
    const N = this.N, { cx, cy, sc } = this.view, e = this.env, f = this.f!, useR = this.useR, useA = this.useA, out = this.back!;
    const t0 = performance.now(), bud = N >= 256 ? 10 : 3, start = this.row;
    e.t = this.passT;
    for (let y0 = start; y0 < N; y0 = ++this.row) {
      if (y0 !== start && (y0 & 7) === 0 && performance.now() - t0 > bud) return false;
      for (let x0 = 0; x0 < N; x0++) {
        const x = cx + (x0 - N / 2) / N * sc, y = cy - (y0 - N / 2) / N * sc; e.x = x; e.y = y;
        if (useR) e.r = Math.sqrt(x * x + y * y); if (useA) e.a = Math.atan2(y, x); const u = f() * .5 + .5;
        out[y0 * N + x0] = isFinite(u) ? this.pal[((u < 0 || u >= 1 ? u - Math.floor(u) : u) * 255) | 0] : BG;
      }
    }
    return true;
  }
}

/** Infinite formula: the same plane as a finite world of size N (world unit = one pixel of it), without edges.
    Static formulas render as an endless tile pyramid; formulas of t render whole frames of the visible area (shown when
    complete, so the picture never mixes times). Has the fields `dive` reads. */
export class InfForm implements InfWorld {
  readonly inf = true; readonly src: string; readonly view: { cx: number; cy: number; sc: number }; readonly pal: number[];
  private readonly env = VARS(); private readonly f: () => number; private readonly useR: boolean; private readonly useA: boolean;
  private readonly dyn: boolean; private t = 0; private passT = 0;
  private readonly pyr: Pyramid | null = null; private readonly fv: FrameView | null = null;
  constructor(readonly dna: string, readonly N: number) {
    const [m, v] = dna.slice(4).replace(/\s/g, '').split('@'), q = (v || '0,0,3').split(',').map(Number);
    this.src = m; this.view = { cx: q[0] || 0, cy: q[1] || 0, sc: q[2] || 3 };
    const used = new Set<string>(); this.f = compile(m, this.env, used); this.useR = used.has('r'); this.useA = used.has('a');
    this.dyn = /\bt\b/.test(m); const h0 = baseHue(dna); this.pal = Array.from({ length: 256 }, (_, i) => hs(h0 + i * 1.3, .8, .2 + .45 * (.5 + .5 * Math.sin(i / 256 * 6.283))));
    const { cx, cy, sc } = this.view;
    if (this.dyn) this.fv = new FrameView((r, pw, ph, y, px, o) => {
      if (y === 0) this.passT = this.t;
      const sx = (r.x1 - r.x0) / pw, wy = r.y0 + y * (r.y1 - r.y0) / ph;
      this.row(px, o, pw, this.passT, i => cx + (r.x0 + i * sx - N / 2) / N * sc, cy - (wy - N / 2) / N * sc);
    });
    else { const n = 128; this.pyr = new Pyramid(n, -6, 30, (tl, y, px, o) => { const s = 2 ** tl.L; this.row(px, o, n, 0, i => cx + ((tl.i * n + i) / s - N / 2) / N * sc, cy - ((tl.j * n + y) / s - N / 2) / N * sc) }) }
  }
  /** One row of n pixels at height y, x from xs(i). Same maths as the finite render. */
  private row(out: Uint32Array, o: number, n: number, t: number, xs: (i: number) => number, y: number) {
    const e = this.env, f = this.f, useR = this.useR, useA = this.useA, pal = this.pal; e.t = t; e.y = y;
    for (let i = 0; i < n; i++) {
      const x = xs(i); e.x = x; if (useR) e.r = Math.sqrt(x * x + y * y); if (useA) e.a = Math.atan2(y, x); const u = f() * .5 + .5;
      out[o + i] = isFinite(u) ? pal[((u < 0 || u >= 1 ? u - Math.floor(u) : u) * 255) | 0] : BG;
    }
  }
  step(n: number) { if (this.dyn) { this.t += n * .001; this.fv!.dirty = true } }
  patches(r: Rect, z: number) { return this.pyr ? this.pyr.view(r, z) : this.fv!.view(r, z) }
  status() { return this.pyr ? this.pyr.status() : this.fv!.status() }
}

const FA = ['x', 'y', 'r', 'a', 't'], FF = ['sin', 'cos', 'abs', 'fract'];
/** Single-argument functions, interchangeable in the grid map. */
const UNARY = ['sin', 'cos', 'tan', 'abs', 'sqrt', 'exp', 'log', 'floor', 'sign', 'fract'];
const fgen = (r: Rng, d: number): string => { if (d <= 0 || r() < .12) return r() < .25 ? String(1 + (r() * 6 | 0)) : FA[r() * 5 | 0]; const q = r(); return q < .65 ? `(${fgen(r, d - 1)}${'+-*'[r() * 3 | 0]}${fgen(r, d - 1)})` : `${FF[r() * 4 | 0]}(${fgen(r, d - 1)})` };

function edit(dna: string, el: HTMLElement, apply: Apply) {
  el.innerHTML = `<div class="card"><b>f(x,y,t)</b><input type="text" id="cf" value="${esc(dna.slice(4).split('@')[0])}"><span style="color:var(--mu);font-size:12px">Variables x y t r a. Functions ${Object.keys(FUNCS).join(' ')}. Operators + - * / ^ and pi. Write * for multiply.</span></div>`
    + '<div class="row"><button id="eapp2" class="on">Apply</button><button id="eclose">Close</button></div>';
  el.onchange = null;
  el.onclick = e => {
    if ((e.target as HTMLElement).id !== 'eapp2') return;
    if (!apply('for:' + $<HTMLInputElement>('cf').value.replace(/\s/g, '').toLowerCase() + '@' + (dna.split('@')[1] || '0,0,3'))) $('cf').style.borderColor = '#e5484d';
  };
}

export const formula: WorldType<Form> = {
  N: 256, tn: 40, sp: 3, tb: 16,
  pre: { Ripples: 'for:sin(r*10-t*3)@0,0,3', Interference: 'for:sin(x*10+t)+sin(y*10-t)@0,0,3', Spiral: 'for:sin(a*3+r*8-t*2)@0,0,3', Plasma: 'for:sin(x*3+t)+sin(y*4-t)+sin((x+y)*2+t)@0,0,4', Hyperbolas: 'for:sin(x*y*6+t)@0,0,3', Moire: 'for:sin(x*x*20-y*y*20+t)@0,0,2' },
  make: (d, n) => new Form(d, n),
  inf: { z: 1, cover: false, zmin: 1 / 64, zmax: 2 ** 29, make: (d, n) => fok(d) ? new InfForm(d, n) : null, why: 'the formula does not parse' },
  rand: r => { for (let k = 0; k < 20; k++) { const e = fgen(r, 3); if (/[xyra]/.test(e.replace(/\b(sin|cos|abs|fract)\b/g, ''))) return `for:sin(${e}*${2 + (r() * 6 | 0)})@0,0,${2 + (r() * 4 | 0)}` } return 'for:sin(r*8-t)@0,0,3' },
  mut: (d, r) => { const m = d.split('@'), re = /\b(x|y|r|a|t|\d)\b/g, n = (m[0].match(re) || []).length, k = r() * n | 0; let i = 0; m[0] = m[0].replace(re, s => i++ === k ? (r() < .7 ? FA[r() * 5 | 0] : String(1 + (r() * 6 | 0))) : s); const o = m.join('@'); return fok(o) ? o : d },
  valid: d => /^for:[a-z0-9+\-*\/^().,@\s]+$/i.test(d) && fok(d), edit,
  genes: ['Expression', 'View'],
  // Expression free: its shape stays, and each variable (x y r a t) and each single-argument function becomes an axis.
  // View free: a seamless mosaic (neighbouring tiles one view apart, ±40 views). Every combination is finite.
  space: (ref, locked) => {
    const [e0, v0] = ref.slice(4).split('@'), view = v0 || '0,0,3', q = view.split(',').map(Number), cx = q[0] || 0, cy = q[1] || 0, sc = q[2] || 3;
    const toks: { at: number; len: number; opts: string[] }[] = [], axes: Axis[] = [];
    if (!locked.includes('Expression')) for (const m of e0.matchAll(/[a-z][a-z0-9]*/g)) {
      const t = m[0], call = e0[m.index + t.length] === '(', opts = call ? (UNARY.includes(t) ? UNARY : null) : (FA.includes(t) ? FA : null);
      if (opts) { toks.push({ at: m.index, len: t.length, opts }); axes.push({ n: opts.length, home: opts.indexOf(t) }) }
    }
    const k = 40, mosaic = !locked.includes('View'), f = (x: number) => +x.toPrecision(6);
    if (mosaic) axes.push({ n: 2 * k + 1, home: k, dim: 'x' }, { n: 2 * k + 1, home: k, dim: 'y' });
    return {
      axes, at: v => {
        let e = e0; for (let i = toks.length - 1; i >= 0; i--) e = e.slice(0, toks[i].at) + toks[i].opts[v[i]] + e.slice(toks[i].at + toks[i].len);
        const n = toks.length; return `for:${e}@` + (mosaic ? `${f(cx + (v[n] - k) * sc)},${f(cy - (v[n + 1] - k) * sc)},${sc}` : view);
      },
    };
  },
  lock: (base, cand, genes) => { const a = base.slice(4).split('@'), b = cand.slice(4).split('@'); return 'for:' + (genes.includes('Expression') ? a[0] : b[0]) + '@' + (genes.includes('View') ? a[1] || '0,0,3' : b[1] || '0,0,3') },
  dive: (w, c, W, H) => { const v = w.view, N = w.N; return 'for:' + w.src + '@' + [v.cx + (c.x - N / 2) / N * v.sc, v.cy - (c.y - N / 2) / N * v.sc, v.sc * Math.min(W, H) / c.z / N].map(x => +x.toPrecision(6)).join(',') },
  dhtml: d => [...d.slice(4)].map(ch => `<span style="color:hsl(${ch.charCodeAt(0) * 37 % 360},70%,62%)">${esc(ch)}</span>`).join(''),
};
