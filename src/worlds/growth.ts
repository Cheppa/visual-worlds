/* Growth: gro:<10 bytes> kind, split chance, split angle, jitter, segment length, segment growth per generation,
   children/star count, generations, tropism(int8), spare.
   Tips grow until they leave the world. Segments lengthen each generation so splits spread across the world,
   and a tip stops splitting once its generation reaches the limit.
   Growth runs in a fixed U×U space and is only scaled to the canvas when plotting, so the random sequence (and the
   shape) is identical at any N: a grid tile grows exactly the tree the full world will. */
import { Base } from './base';
import { byteGenes, bytes, field, hx, level, sgn, slevel, type ByteGene } from '../lib/codec';
import { BG, baseHue, hs } from '../lib/color';
import { cl, hash, mulberry, type Rng } from '../lib/math';
import type { InfWorld, Rect, WorldType } from '../types';
import { chunkOK, chunkPatches, ckey, CS, CSH, type ChunkBase } from './inf';

const gro = (b: number[]) => 'gro:' + hx(b);

/** Simulation space size, in units. One step moves a tip one unit: one pixel at N = U, a short drawn segment above. */
const U = 512, UK = U / 200;

/** A growing tip: position (units), angle, generation, steps since its last split, total steps travelled. */
interface Tip { x: number; y: number; a: number; g: number; s: number; d: number }

/** The tip simulation, independent of how steps are drawn. plot(ox, oy, x, y, g) is called for every step a tip takes,
    from (ox,oy) to (x,y) in units, generation g. Finite worlds drop tips that leave the U×U space; unbounded ones
    (Infinite size) let them go on, until a tip has travelled maxD steps. */
class Tips {
  private rs = 0; private r!: Rng; private A: Tip[] = []; private tg = 0;
  constructor(readonly dna: string, readonly b: number[], private readonly bounded: boolean, private readonly maxD: number) { this.reset() }
  get done() { return !this.A.length }
  get count() { return this.A.length }
  reset() {
    const b = this.b, k = b[0] & 3; this.rs++; this.r = mulberry(hash(this.dna) + this.rs); this.A = []; this.tg = (k === 1 || k === 3) ? Math.PI / 2 : -Math.PI / 2;
    const mk = (x: number, y: number, a: number) => this.A.push({ x, y, a, g: 0, s: 0, d: 0 });
    if (k === 0) mk(U / 2, U - 2, -Math.PI / 2); else if (k === 1) mk(U / 2, 1, Math.PI / 2);
    else if (k === 2) { const m = 3 + ((b[6] >> 2) & 3); for (let i = 0; i < m; i++) mk(U / 2, U / 2, 6.283 * i / m) } else for (let i = 0; i < 3; i++) mk(U * (.25 + .25 * i), 1, Math.PI / 2);
  }
  /** Up to n steps of every tip within bud ms; false if a plot refused (the world is full). */
  step(n: number, bud: number, plot: (ox: number, oy: number, x: number, y: number, g: number) => boolean) {
    if (this.done) return true;
    const b = this.b, r = this.r, ps = (.002 + (b[1] || 0) / 255 * .03) / UK, sp = (5 + (b[2] || 0) / 255 * 70) * Math.PI / 180, jt = (b[3] || 0) / 255 * .25,
      seg = (10 + (b[4] || 0) / 6) * UK, gr = 1.05 + (b[5] || 0) / 255 * .4, nc = 2 + (b[6] & 1), gens = 3 + ((b[7] || 0) >> 6), tr = sgn(b, 8, 1) / 128 * .04;
    /** Tip cap keeps cost and density bounded; a tip circling forever is dropped after maxD steps. */
    const cap = 250, maxD = this.maxD, minSeg = 3 * UK, bounded = this.bounded;
    // Stop only between whole steps, so a time-budget cut never changes the result.
    const t0 = performance.now(); let q = 0;
    const A = this.A;
    while (n-- > 0 && A.length && ((++q & 15) || performance.now() - t0 < bud)) {
      for (let i = A.length - 1; i >= 0; i--) {
        const t = A[i], ox = t.x, oy = t.y; t.a += (r() - .5) * 2 * jt + Math.sin(this.tg - t.a) * tr; t.x += Math.cos(t.a); t.y += Math.sin(t.a); t.s++; t.d++;
        if ((bounded && (t.x < 0 || t.y < 0 || t.x >= U || t.y >= U)) || t.d > maxD) { A.splice(i, 1); continue }
        if (!plot(ox, oy, t.x, t.y, t.g)) return false;
        const sl = Math.max(minSeg, seg * gr ** t.g); // this generation's segment length; random splits need at least half of it
        if (t.g < gens && A.length < cap && (t.s >= sl || (t.s >= sl / 2 && r() < ps))) {
          A.splice(i, 1); for (let k = 0; k < nc; k++) { const f = k / (nc - 1) - .5; A.push({ x: t.x, y: t.y, a: t.a + f * 2 * sp + (r() - .5) * jt, g: t.g + 1, s: 0, d: t.d }) }
        }
      }
    }
    return true;
  }
}

/** Plot one step scaled by k (pixels per unit) with set(x, y): a pixel when k <= 1, else the segment, so trails stay solid. */
function plotStep(ox: number, oy: number, x: number, y: number, k: number, set: (x: number, y: number) => boolean) {
  if (k <= 1) return set(x * k, y * k);
  const x0 = ox * k, y0 = oy * k, dx = x * k - x0, dy = y * k - y0, n = Math.ceil(Math.max(Math.abs(dx), Math.abs(dy)));
  for (let q = 1; q <= n; q++) if (!set(x0 + dx * q / n, y0 + dy * q / n)) return false;
  return true;
}

export class Grow extends Base {
  readonly b: number[]; readonly pal: number[] = [];
  private readonly tips: Tips;
  constructor(dna: string, N: number) { super(dna, N); this.b = bytes(dna); for (let g = 0; g < 12; g++) this.pal.push(hs(this.h0 + g * 17, .7, .64 - g * .015)); this.tips = new Tips(dna, this.b, true, 4 * U) }
  /** Growth is finished once every tip has left the world. */
  get done() { return this.tips.done }
  reset() { this.tips.reset(); this.px.fill(BG); this.dirty = true }
  step(n: number) {
    if (this.done) return;
    const N = this.N, k = N / U, px = this.px, pal = this.pal; let col = 0;
    const set = (x: number, y: number) => { px[(y | 0) * N + (x | 0)] = col; return true };
    this.tips.step(n, N >= 256 ? 10 : 1, (ox, oy, x, y, g) => { col = pal[Math.min(g, 11)]; return plotStep(ox, oy, x, y, k, set) });
    this.dirty = true;
  }
}

/* ---- Infinite growth: tips never leave the world; they grow until they have travelled INF_D steps. Units scale to
   pixels as in a finite world of size N (the starting area), and pixels live in sparse chunks of generation indices. ---- */

interface GChunk extends ChunkBase { readonly g: Uint8Array }
/** Limits: chunks (16 KB each: 32 MB), and how far a tip may travel (in units; a finite world drops tips after 4U). */
const GRO_CHUNKS = 2048, INF_D = 8 * U;

export class InfGrow implements InfWorld {
  readonly inf = true; readonly pal: number[] = [];
  readonly chunks = new Map<number, GChunk>(); private readonly tips: Tips; stopped = '';
  constructor(readonly dna: string, readonly N: number) {
    const h0 = baseHue(dna); for (let g = 0; g < 12; g++) this.pal.push(hs(h0 + g * 17, .7, .64 - g * .015));
    this.tips = new Tips(dna, bytes(dna), false, INF_D);
  }
  step(n: number) {
    if (this.stopped || this.tips.done) return;
    const k = this.N / U, M = CS - 1; let gi = 0, last: GChunk | undefined;
    const set = (fx: number, fy: number) => {
      const x = Math.floor(fx), y = Math.floor(fy), cx = x >> CSH, cy = y >> CSH;
      if (!last || last.cx !== cx || last.cy !== cy) {
        const key = ckey(cx, cy); last = this.chunks.get(key);
        if (!last) { if (this.chunks.size >= GRO_CHUNKS || !chunkOK(cx, cy)) return false; last = { cx, cy, v: 0, g: new Uint8Array(CS * CS).fill(255) }; this.chunks.set(key, last) }
      }
      last.g[((y & M) << CSH) | (x & M)] = gi; last.v++; return true;
    };
    if (!this.tips.step(n, 10, (ox, oy, x, y, g) => { gi = Math.min(g, 11); return plotStep(ox, oy, x, y, k, set) })) this.stopped = 'size limit reached';
  }
  patches(r: Rect) { const pal = this.pal; return chunkPatches(this.chunks, r, (c, px) => { const g = c.g; for (let i = 0; i < CS * CS; i++) px[i] = g[i] === 255 ? BG : pal[g[i]] }) }
  status() { return (this.tips.done ? 'finished' : `${this.tips.count} growing tips`) + ` · ${this.chunks.size} chunks` + (this.stopped ? ` · ${this.stopped}` : '') }
}

/** Children per split (bit 0), plus the star's arm count (bits 2-3), which is only enumerated when the reference is a star. */
const Children: ByteGene = { i: [6], m: [0b1101], axes: b => [...field(6, 0, 1).axes(b), ...((b[0] & 3) === 2 ? field(6, 2, 2).axes(b) : [])] };

export const growth: WorldType<Grow> = {
  N: 512, tn: 128, sp: 2.5,
  pre: { Oak: gro([0, 60, 110, 40, 110, 190, 0, 200, 40, 0]), Roots: gro([1, 50, 120, 90, 90, 180, 1, 220, 30, 0]), Coral: gro([2, 90, 150, 60, 60, 200, 0, 180, 0, 0]), 'River delta': gro([3, 20, 60, 160, 200, 170, 0, 250, 10, 0]) },
  make: (d, n) => new Grow(d, n), inf: { z: 1, cover: true, zmin: .1, zmax: 60, make: (d, n) => new InfGrow(d, n) }, rand: r => gro(Array.from({ length: 10 }, () => r() * 256 | 0)),
  mut: (d, r) => { const b = bytes(d); for (let k = (r() * 3 + 1) | 0; k > 0; k--) { const i = r() * 10 | 0; b[i] = r() < .4 ? r() * 256 | 0 : cl(b[i] + ((r() * 60 - 30) | 0), 0, 255) } return gro(b) },
  valid: d => /^gro:([0-9a-f]{2}){10}$/i.test(d),
  ...byteGenes('gro', { Shape: field(0, 0, 2), 'Split chance': level(1), 'Split angle': level(2), Jitter: level(3), Segment: level(4), 'Segment growth': level(5), Children, Generations: field(7, 6, 2), Tropism: slevel(8) }),
};
