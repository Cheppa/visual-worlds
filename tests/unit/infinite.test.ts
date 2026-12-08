/* Infinite worlds: sims match their finite counterparts until they reach the finite world's edge, then keep going
   seamlessly across chunk boundaries (including negative coordinates) instead of wrapping. */
import { describe, expect, it } from 'vitest';
// Finite worlds allocate an ImageData; Node has none.
(globalThis as { ImageData?: unknown }).ImageData ??= class { data: Uint8ClampedArray; constructor(readonly width: number, readonly height: number) { this.data = new Uint8ClampedArray(width * height * 4) } };
import { Ants, InfAnts, ants } from '../../src/worlds/ants';
import { InfLife, Life, life } from '../../src/worlds/life';
import { InfGrow, growth } from '../../src/worlds/growth';
import { CS } from '../../src/worlds/inf';
import { hx } from '../../src/lib/codec';
import { mulberry } from '../../src/lib/math';
import { TYPES } from '../../src/worlds';

/** Life DNA: Conway, given density byte, no wrap, start pattern p, seed. */
const conway = (p: number, dn = 90, seed = 7) => 'lif:' + hx([0, 8, 0, 12, dn, p << 1, seed >> 8, seed & 255]);
/** Finite Life cell (its buffer has a 1-cell border). */
const fcell = (w: Life, x: number, y: number) => (w as unknown as { c: Uint8Array }).c[(y + 1) * (w.N + 2) + x + 1];

describe('infinite Life', () => {
  it('matches an unwrapped finite world while the pattern stays inside it', () => {
    for (const dna of [conway(7), conway(1, 100, 3), conway(2, 80, 11)]) {
      const N = 160, f = new Life(dna, N), g = new InfLife(dna, N, 1e9);
      for (let gen = 0; gen < 40; gen++) {
        for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) if (fcell(f, x, y) !== g.cell(x, y)) throw new Error(`${dna} gen ${gen}: cell ${x},${y} differs`);
        // and the same colours: painted chunks against the finite world's pixels
        for (const p of g.patches({ x0: 0, y0: 0, x1: N, y1: N })) {
          const img = { data: new Uint8ClampedArray(p.pw * p.ph * 4) } as unknown as ImageData; p.paint(img); const px = new Uint32Array(img.data.buffer);
          for (let y = 0; y < p.ph; y++) for (let x = 0; x < p.pw; x++) { const X = p.x + x, Y = p.y + y; if (X < N && Y < N && px[y * p.pw + x] !== f.px[Y * N + X]) throw new Error(`${dna} gen ${gen}: colour ${X},${Y} differs`) }
        }
        f.step(1); g.step(1);
      }
    }
  });
  it('runs the R-pentomino to its known end state: generation 1103, population 116 (gliders cross chunks into negative coordinates)', () => {
    const g = new InfLife(conway(7), 64, 1e9);
    while (g.gen < 1103) g.step(1103 - g.gen);
    expect(g.population).toBe(116);
    const xs = [...g.chunks.values()].map(c => c.cx);
    expect(Math.min(...xs)).toBeLessThan(0);
    // still: one more generation changes only the oscillating blinkers, population stays 116 two generations on
    g.step(2); expect(g.population).toBe(116);
  }, 30000); // 1103 generations over a growing area: a few seconds, more on a busy machine
  it('computes only around what changed: gliders and blinkers cost a few cells, not whole chunks', () => {
    const g = new InfLife(conway(7), 64, 1e9);
    while (g.gen < 3000) g.step(1);
    g.cells = 0; g.step(1);
    expect(g.population).toBe(116); // 6 gliders flying off plus settled debris
    expect(g.cells).toBeLessThan(10000); // of 49 chunks × 16,384 cells
  });
  it('drops empty chunks and refuses rules with birth on 0', () => {
    const g = new InfLife('lif:' + hx([0, 8, 0, 0, 30, 0, 0, 1]), 200, 1e9); // Conway births, no survival: dies out
    for (let i = 0; i < 10; i++) g.step(1);
    expect(g.population).toBe(0); expect(g.chunks.size).toBe(0);
    expect(life.inf!.make('lif:' + hx([0, 9, 0, 12, 90, 0, 0, 1]), 64)).toBeNull();
  });
});

describe('infinite Ants', () => {
  it('matches the finite world before reaching its edge, then leaves it without wrapping', () => {
    const dna = ants.pre.Langton, N = 256, f = new Ants(dna, N), g = new InfAnts(dna, N);
    f.step(6000); g.step(6000);
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) if (f.cells[y * N + x] !== g.cell(x, y)) throw new Error(`cell ${x},${y} differs`);
    expect([g.ents[0].x, g.ents[0].y]).toEqual([f.ents[0].x, f.ents[0].y]);
    // Langton's highway starts near 10,000 steps and runs off diagonally: far past the 256-cell world
    g.step(40000);
    const e = g.ents[0], d = Math.max(Math.abs(e.x - N / 2), Math.abs(e.y - N / 2));
    expect(d).toBeGreaterThan(N);
    expect(g.chunks.size).toBeGreaterThan(4);
    expect(g.steps).toBe(46000);
  });
  it('works for every preset and random ants, across chunk edges in every direction', () => {
    for (const dna of [...Object.values(ants.pre), ...Array.from({ length: 20 }, (_, i) => ants.rand(mulberry(i + 1)))]) {
      const g = new InfAnts(dna, 64); g.step(20000);
      for (const e of g.ents) { expect(Number.isInteger(e.x)).toBe(true); expect(Number.isInteger(e.y)).toBe(true) }
      expect(g.stopped).toBe('');
    }
  });
});

describe('infinite Growth', () => {
  it('grows past the finite world and finishes', () => {
    for (const dna of Object.values(growth.pre)) {
      const g = new InfGrow(dna, 512); let k = 0;
      while (!g.status().startsWith('finished') && !g.stopped && k++ < 20000) g.step(100);
      expect(g.status()).toMatch(/^finished/);
      const out = [...g.chunks.values()].some(c => c.cx < 0 || c.cy < 0 || c.cx >= 512 / CS || c.cy >= 512 / CS);
      expect(out, dna).toBe(true);
    }
  });
});

describe('infinite registry', () => {
  it('every page offers Infinite', () => { for (const [p, T] of Object.entries(TYPES)) expect(T.inf, p).toBeTruthy() });
});

/* ---- Planes: the pyramid at zoom 1 reproduces the finite world pixel for pixel ---- */
import { Fract, InfFract, fractals } from '../../src/worlds/fractals';
import { Form, InfForm, formula } from '../../src/worlds/formula';
import type { InfWorld, Patch } from '../../src/types';

/** Render an infinite plane over [0,N)² at zoom z until done; return its pixels at world resolution (z = 1). */
function planePixels(w: InfWorld, N: number) {
  const r = { x0: 0, y0: 0, x1: N, y1: N }; let ps: Patch[] = [];
  for (let k = 0; k < 10000 && (w.patches(r, 1), /rendering/.test(w.status())); k++);
  ps = w.patches(r, 1); // patches are listed before a frame's rendering, so list them once more when done
  const out = new Uint32Array(N * N);
  for (const p of ps) {
    const img = { data: new Uint8ClampedArray(p.pw * p.ph * 4), width: p.pw, height: p.ph } as unknown as ImageData; p.paint(img);
    const px = new Uint32Array(img.data.buffer);
    for (let y = 0; y < p.ph; y++) for (let x = 0; x < p.pw; x++) { const X = p.x + x, Y = p.y + y; if (X >= 0 && Y >= 0 && X < N && Y < N) out[Y * N + X] = px[y * p.pw + x] }
  }
  return out;
}

describe('infinite planes', () => {
  it('Fractals and static Formula match the finite world at zoom 1', () => {
    const N = 200;
    for (const dna of [...Object.values(fractals.pre)]) {
      const f = new Fract(dna, N); while (f.flush());
      expect(planePixels(new InfFract(dna, N), N).every((v, i) => v === f.px[i]), dna).toBe(true);
    }
    for (const dna of ['for:sin(x*y*6)@0,0,3', 'for:sin(r*10)+cos(a*5)@0.5,-0.2,2']) {
      const f = new Form(dna, N); for (let k = 0; k < 1000; k++) f.flush();
      expect(planePixels(new InfForm(dna, N), N).every((v, i) => v === f.px[i]), dna).toBe(true);
    }
  });
  it('pyramid levels follow the zoom, and tiles stay bounded', () => {
    const w = new InfFract(fractals.pre.Mandelbrot, 300);
    for (const [z, L] of [[1, 0], [2, 1], [3, 2], [1 / 4, -2], [2 ** 30, 30]] as const) { w.patches({ x0: 0, y0: 0, x1: 300 / z, y1: 300 / z }, z); expect(w.status()).toMatch(new RegExp(`zoom level ${L}\\b`)) }
    // pan far away at a deep level for many frames: the tile cache evicts instead of growing without bound
    for (let k = 0; k < 300; k++) w.patches({ x0: k * 2, y0: 0, x1: k * 2 + 3, y1: 3 }, 2 ** 8);
    expect((w as unknown as { pyr: { tiles: Map<string, unknown> } }).pyr.tiles.size).toBeLessThanOrEqual(400);
  });
  it('animated Formula shows whole frames, a new one after time advances', () => {
    const w = new InfForm(formula.pre.Ripples, 256), r = { x0: 0, y0: 0, x1: 256, y1: 256 };
    let ps: Patch[] = []; for (let k = 0; k < 1000 && !(ps = w.patches(r, 2)).length; k++);
    expect(ps.length).toBe(1); const v0 = ps[0].v; expect(ps[0].pw * ps[0].ph).toBeLessThanOrEqual(6e5);
    w.step(100); let v = v0; for (let k = 0; k < 1000 && v === v0; k++) v = w.patches(r, 2)[0].v;
    expect(v).toBe(v0 + 1);
  });
});
