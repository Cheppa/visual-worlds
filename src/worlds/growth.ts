/* Growth: gro:<10 bytes> kind, split chance, split angle, jitter, segment length, segment growth per generation,
   children/star count, generations, tropism(int8), spare.
   Tips grow until they leave the world. Segments lengthen each generation so splits spread across the world,
   and a tip stops splitting once its generation reaches the limit.
   Growth runs in a fixed U×U space and is only scaled to the canvas when plotting, so the random sequence (and the
   shape) is identical at any N: a grid tile grows exactly the tree the full world will. */
import { Base } from './base';
import { byteGenes, bytes, field, hx, level, sgn, slevel, type ByteGene } from '../lib/codec';
import { BG, hs } from '../lib/color';
import { cl, hash, mulberry, type Rng } from '../lib/math';
import type { WorldType } from '../types';

const gro = (b: number[]) => 'gro:' + hx(b);

/** Simulation space size, in units. One step moves a tip one unit: one pixel at N = U, a short drawn segment above. */
const U = 512, UK = U / 200;

/** A growing tip: position (units), angle, generation, steps since its last split, total steps travelled. */
interface Tip { x: number; y: number; a: number; g: number; s: number; d: number }

export class Grow extends Base {
  readonly b: number[]; readonly pal: number[] = [];
  private rs = 0; private r!: Rng; private A: Tip[] = []; private tg = 0;
  constructor(dna: string, N: number) { super(dna, N); this.b = bytes(dna); for (let g = 0; g < 12; g++) this.pal.push(hs(this.h0 + g * 17, .7, .64 - g * .015)); this.reset() }
  /** Growth is finished once every tip has left the world. */
  get done() { return !this.A.length }
  reset() {
    const b = this.b, k = b[0] & 3; this.rs++; this.r = mulberry(hash(this.dna) + this.rs); this.px.fill(BG); this.A = []; this.tg = (k === 1 || k === 3) ? Math.PI / 2 : -Math.PI / 2;
    const mk = (x: number, y: number, a: number) => this.A.push({ x, y, a, g: 0, s: 0, d: 0 });
    if (k === 0) mk(U / 2, U - 2, -Math.PI / 2); else if (k === 1) mk(U / 2, 1, Math.PI / 2);
    else if (k === 2) { const m = 3 + ((b[6] >> 2) & 3); for (let i = 0; i < m; i++) mk(U / 2, U / 2, 6.283 * i / m) } else for (let i = 0; i < 3; i++) mk(U * (.25 + .25 * i), 1, Math.PI / 2);
    this.dirty = true;
  }
  step(n: number) {
    if (this.done) return;
    const b = this.b, N = this.N, px = N / U, r = this.r, ps = (.002 + (b[1] || 0) / 255 * .03) / UK, sp = (5 + (b[2] || 0) / 255 * 70) * Math.PI / 180, jt = (b[3] || 0) / 255 * .25,
      seg = (10 + (b[4] || 0) / 6) * UK, gr = 1.05 + (b[5] || 0) / 255 * .4, nc = 2 + (b[6] & 1), gens = 3 + ((b[7] || 0) >> 6), tr = sgn(b, 8, 1) / 128 * .04;
    /** Tip cap keeps cost and density bounded; a tip circling forever is dropped after maxD steps. */
    const cap = 250, maxD = 4 * U, minSeg = 3 * UK;
    // Stop only between whole steps, so a time-budget cut never changes the result.
    const t0 = performance.now(), bud = N >= 256 ? 10 : 1; let q = 0;
    const A = this.A;
    while (n-- > 0 && A.length && ((++q & 15) || performance.now() - t0 < bud)) {
      for (let i = A.length - 1; i >= 0; i--) {
        const t = A[i], ox = t.x, oy = t.y; t.a += (r() - .5) * 2 * jt + Math.sin(this.tg - t.a) * tr; t.x += Math.cos(t.a); t.y += Math.sin(t.a); t.s++; t.d++;
        if (t.x < 0 || t.y < 0 || t.x >= U || t.y >= U || t.d > maxD) { A.splice(i, 1); continue }
        const col = this.pal[Math.min(t.g, 11)];
        if (px <= 1) this.px[((t.y * px) | 0) * N + ((t.x * px) | 0)] = col;
        else { // N > U: a step spans several pixels, so draw the segment to keep trails solid
          const x0 = ox * px, y0 = oy * px, dx = t.x * px - x0, dy = t.y * px - y0, k = Math.ceil(Math.max(Math.abs(dx), Math.abs(dy)));
          for (let q = 1; q <= k; q++) this.px[((y0 + dy * q / k) | 0) * N + ((x0 + dx * q / k) | 0)] = col;
        }
        const sl = Math.max(minSeg, seg * gr ** t.g); // this generation's segment length; random splits need at least half of it
        if (t.g < gens && A.length < cap && (t.s >= sl || (t.s >= sl / 2 && r() < ps))) {
          A.splice(i, 1); for (let k = 0; k < nc; k++) { const f = k / (nc - 1) - .5; A.push({ x: t.x, y: t.y, a: t.a + f * 2 * sp + (r() - .5) * jt, g: t.g + 1, s: 0, d: t.d }) }
        }
      }
    }
    this.dirty = true;
  }
}

/** Children per split (bit 0), plus the star's arm count (bits 2-3), which is only enumerated when the reference is a star. */
const Children: ByteGene = { i: [6], m: [0b1101], axes: b => [...field(6, 0, 1).axes(b), ...((b[0] & 3) === 2 ? field(6, 2, 2).axes(b) : [])] };

export const growth: WorldType<Grow> = {
  N: 512, tn: 128, sp: 2.5,
  pre: { Oak: gro([0, 60, 110, 40, 110, 190, 0, 200, 40, 0]), Roots: gro([1, 50, 120, 90, 90, 180, 1, 220, 30, 0]), Coral: gro([2, 90, 150, 60, 60, 200, 0, 180, 0, 0]), 'River delta': gro([3, 20, 60, 160, 200, 170, 0, 250, 10, 0]) },
  make: (d, n) => new Grow(d, n), rand: r => gro(Array.from({ length: 10 }, () => r() * 256 | 0)),
  mut: (d, r) => { const b = bytes(d); for (let k = (r() * 3 + 1) | 0; k > 0; k--) { const i = r() * 10 | 0; b[i] = r() < .4 ? r() * 256 | 0 : cl(b[i] + ((r() * 60 - 30) | 0), 0, 255) } return gro(b) },
  valid: d => /^gro:([0-9a-f]{2}){10}$/i.test(d),
  ...byteGenes('gro', { Shape: field(0, 0, 2), 'Split chance': level(1), 'Split angle': level(2), Jitter: level(3), Segment: level(4), 'Segment growth': level(5), Children, Generations: field(7, 6, 2), Tropism: slevel(8) }),
};
