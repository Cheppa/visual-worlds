/* Fractals: fra:<kind><iters/4><cx int32><cy int32><zoom><julia re int16><julia im int16> ; kind 0 Mandelbrot 1 Julia 2 Burning Ship 3 Tricorn.
   Renders progressively: a time-budgeted batch of rows per flush. */
import { Base } from './base';
import { byteGenes, bytes, field, hx, sgn, wr, type ByteGene } from '../lib/codec';
import { hs } from '../lib/color';
import { cl } from '../lib/math';
import type { InfWorld, Rect, WorldType } from '../types';
import { Pyramid } from './inf';

const fraDNA = (k: number, it: number, cx: number, cy: number, zb: number, jr: number, ji: number) =>
  'fra:' + hx([k, Math.min(255, it / 4 | 0), ...wr(cl(cx, -7.9, 7.9) * 2 ** 28, 4), ...wr(cl(cy, -7.9, 7.9) * 2 ** 28, 4), zb, ...wr(cl(jr, -3.9, 3.9) * 8192, 2), ...wr(cl(ji, -3.9, 3.9) * 8192, 2)]);

export class Fract extends Base {
  readonly k: number; readonly it: number; readonly view: { cx: number; cy: number; sc: number }; readonly jr: number; readonly ji: number; readonly pal: number[];
  private row = 0;
  constructor(dna: string, N: number) {
    super(dna, N); const b = bytes(dna); this.k = b[0] & 3; this.it = Math.max(16, (b[1] || 24) * 4);
    this.view = { cx: sgn(b, 2, 4) / 2 ** 28, cy: sgn(b, 6, 4) / 2 ** 28, sc: 4 * Math.pow(.5, (b[10] || 0) / 8) }; this.jr = sgn(b, 11, 2) / 8192; this.ji = sgn(b, 13, 2) / 8192;
    this.pal = Array.from({ length: 256 }, (_, i) => hs(this.h0 + i * 1.4, .8, .3 + .3 * (.5 + .5 * Math.sin(i / 256 * 18.85))));
  }
  flush() { if (this.row >= this.N) return false; this.render(); return true }
  private render() {
    const N = this.N, { cx, cy, sc } = this.view, k = this.k, it = this.it, t0 = performance.now(), bud = N > 100 ? 14 : 3;
    for (let y0 = this.row; y0 < N && performance.now() - t0 < bud; y0 = ++this.row) for (let x0 = 0; x0 < N; x0++)
      this.px[y0 * N + x0] = shade(k, it, this.jr, this.ji, this.pal, cx + (x0 - N / 2) / N * sc, cy + (y0 - N / 2) / N * sc);
  }
}

/** Colour of point (re, im) for fractal kind k with it iterations (Julia constant jr, ji). */
function shade(k: number, it: number, jr: number, ji: number, pal: number[], re: number, im: number) {
  let zr = 0, zi = 0, cr = re, ci = im; if (k === 1) { zr = re; zi = im; cr = jr; ci = ji }
  // Mandelbrot interior (main cardioid, period-2 bulb): these points never escape, so skip straight to "inside".
  if (k === 0) { const xq = re - .25, q = xq * xq + im * im; if (q * (q + xq) <= .25 * im * im || (re + 1) * (re + 1) + im * im <= .0625) return 0xFF000000 }
  let n = 0; for (; n < it && zr * zr + zi * zi < 256; n++) { let x = zr, y = zi; if (k === 2) { x = Math.abs(x); y = Math.abs(y) } else if (k === 3) y = -y; zr = x * x - y * y + cr; zi = 2 * x * y + ci }
  return n >= it ? 0xFF000000 : pal[(((n + 1 - Math.log2(Math.log(Math.sqrt(zr * zr + zi * zi)))) * 5) | 0) & 255];
}

/** Infinite fractal: the same view as a finite world of size N (world unit = one pixel of it), as an endless tile pyramid,
    so panning and zooming render new detail as you go. Iterations grow with depth. Has the fields `dive` reads. */
export class InfFract implements InfWorld {
  readonly inf = true; readonly k: number; readonly it: number; readonly view: { cx: number; cy: number; sc: number }; readonly jr: number; readonly ji: number; readonly pal: number[];
  private readonly pyr: Pyramid;
  constructor(readonly dna: string, readonly N: number) {
    const f = new Fract(dna, 1); this.k = f.k; this.it = f.it; this.view = f.view; this.jr = f.jr; this.ji = f.ji; this.pal = f.pal;
    const { cx, cy, sc } = this.view, n = 128;
    this.pyr = new Pyramid(n, -4, FRA_LMAX, (t, y, px, o) => {
      const s = 2 ** t.L, it = Math.min(4000, Math.round(this.it * (1 + .12 * Math.max(0, t.L - 1)))), im = cy + ((t.j * n + y) / s - N / 2) / N * sc;
      for (let p = 0; p < n; p++) px[o + p] = shade(this.k, it, this.jr, this.ji, this.pal, cx + ((t.i * n + p) / s - N / 2) / N * sc, im);
    });
  }
  step() {}
  patches(r: Rect, z: number) { return this.pyr.view(r, z) }
  status() { return this.pyr.status() }
}
/** Deepest pyramid level (2^38 pixels per base pixel): about where double precision runs out. */
const FRA_LMAX = 38;

/** Interesting Mandelbrot spots for random worlds. */
const MP = [[-.7436447, .1318252], [-.1011, .9563], [-1.2564, .0254], [.2549, .0005], [-1.7499, 0], [-.16, 1.0405]];

/** Position as a seamless mosaic: neighbouring tiles show neighbouring views (one view width apart), up to ±40 views or the set's extent. */
const Position: ByteGene = {
  i: [2, 3, 4, 5, 6, 7, 8, 9],
  axes(b) {
    const sc = 4 * Math.pow(.5, (b[10] || 0) / 8), cx = sgn(b, 2, 4) / 2 ** 28, cy = sgn(b, 6, 4) / 2 ** 28, k = Math.min(40, Math.ceil(2.5 / sc)), n = 2 * k + 1;
    const ax = (o: number, c0: number, dim: 'x' | 'y') => ({ n, home: k, dim, set: (c: number[], v: number) => { c.splice(o, 4, ...wr(cl(c0 + (v - k) * sc, -7.9, 7.9) * 2 ** 28, 4)) } });
    return [ax(2, cx, 'x'), ax(6, cy, 'y')];
  },
};
/** Julia constant as an atlas over [-1.6, 1.6]²: the layout traces the Mandelbrot set. */
const JuliaC: ByteGene = {
  i: [11, 12, 13, 14],
  axes(b) {
    const n = 33, st = 3.2 / (n - 1), h = (v: number) => cl(Math.round((v + 1.6) / st), 0, n - 1);
    const ax = (o: number, c0: number, dim: 'x' | 'y') => ({ n, home: h(c0), dim, set: (c: number[], v: number) => { c.splice(o, 2, ...wr((-1.6 + v * st) * 8192, 2)) } });
    return [ax(11, sgn(b, 11, 2) / 8192, 'x'), ax(13, sgn(b, 13, 2) / 8192, 'y')];
  },
};

export const fractals: WorldType<Fract> = {
  N: 320, tn: 48, sp: 3, tb: 12, nosp: true,
  pre: { Mandelbrot: fraDNA(0, 100, -.5, 0, 0, 0, 0), Seahorse: fraDNA(0, 300, -.7436447, .1318252, 60, 0, 0), Julia: fraDNA(1, 150, 0, 0, 3, -.8, .156), 'Burning ship': fraDNA(2, 200, -1.75, -.03, 6, 0, 0), Tricorn: fraDNA(3, 120, 0, 0, 4, 0, 0) },
  make: (d, n) => new Fract(d, n),
  rand: r => {
    const k = r() * 4 | 0;
    if (k === 1) { const a = r() * 6.283, m = .72 + r() * .1; return fraDNA(1, 150, 0, 0, 3 + (r() * 10 | 0), m * Math.cos(a), m * Math.sin(a)) }
    if (k === 2) return fraDNA(2, 200, -1.75 + (r() - .5) * .1, -.03 + (r() - .5) * .1, 30 + (r() * 40 | 0), 0, 0);
    if (k === 3) { const zb = 4 + (r() * 30 | 0), a = r() * 6.283, d = r() * 1.1; return fraDNA(3, 160, d * Math.cos(a), d * Math.sin(a), zb, 0, 0) }
    const p = MP[r() * MP.length | 0], zb = 8 + (r() * 50 | 0), sc = 4 * Math.pow(.5, zb / 8); return fraDNA(0, 200, p[0] + (r() - .5) * sc * .5, p[1] + (r() - .5) * sc * .5, zb, 0, 0);
  },
  mut: (d, r) => { const b = bytes(d), k = b[0] & 3, sc = 4 * Math.pow(.5, b[10] / 8), j = k === 1 ? .12 : 0; return fraDNA(r() < .1 ? r() * 4 | 0 : k, b[1] * 4, sgn(b, 2, 4) / 2 ** 28 + (r() - .5) * sc * .6, sgn(b, 6, 4) / 2 ** 28 + (r() - .5) * sc * .6, cl(b[10] + ((r() * 16 - 8) | 0), 0, 255), sgn(b, 11, 2) / 8192 + (r() - .5) * j, sgn(b, 13, 2) / 8192 + (r() - .5) * j) },
  valid: d => /^fra:([0-9a-f]{2}){15}$/i.test(d),
  ...byteGenes('fra', { Kind: field(0, 0, 2), Iterations: { i: [1], axes: b => [{ n: 8, home: cl(Math.round((b[1] || 0) / 25) - 1, 0, 7), set: (c, v) => { c[1] = 25 * (v + 1) } }] }, Position, Zoom: { i: [10], axes: b => [{ n: 32, home: Math.round((b[10] || 0) / 8), set: (c, v) => { c[10] = Math.min(255, v * 8) } }] }, 'Julia c': JuliaC }),
  inf: { z: 1, cover: false, zmin: 1 / 16, zmax: 2 ** (FRA_LMAX - 1), make: (d, n) => new InfFract(d, n) },
  dive: (w, c, W, H) => { const v = w.view, N = w.N, sc = v.sc * Math.min(W, H) / c.z / N; return fraDNA(w.k, Math.min(1020, Math.round(w.it * 1.2)), v.cx + (c.x - N / 2) / N * v.sc, v.cy + (c.y - N / 2) / N * v.sc, cl(Math.round(8 * Math.log2(4 / sc)), 0, 255), w.jr, w.ji) },
};
