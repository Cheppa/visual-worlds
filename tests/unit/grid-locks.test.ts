/* Every grid-lock combination, for every page (and every Ants direction mode), against presets and random references:
   the grid must be a finite map holding exactly the advertised worlds: valid, distinct, with the locked genes of the reference. */
import { describe, expect, it } from 'vitest';
import { TYPES } from '../../src/worlds';
import { layout } from '../../src/layout';
import { mulberry, type Rng } from '../../src/lib/math';
import type { WorldType } from '../../src/types';

/** Full enumeration when the w×h area is at most this; larger maps are sampled. */
const FULL = 1024n, SAMPLE = 200;

const subsets = (genes: string[]) => Array.from({ length: (1 << genes.length) - 1 }, (_, m) => genes.filter((_, i) => (m + 1) >> i & 1));
function refs(T: WorldType) { const r = mulberry(42); return [...Object.values(T.pre), ...Array.from({ length: 4 }, () => T.rand(r))] }
/** Uniform-ish random bigint in [0, n). */
const rbig = (r: Rng, n: bigint) => ((BigInt(r() * 2 ** 32 >>> 0) << 64n) | (BigInt(r() * 2 ** 32 >>> 0) << 32n) | BigInt(r() * 2 ** 32 >>> 0)) % n;

function check(p: string, T: WorldType, ref: string, locked: string[]) {
  const where = `${p} ref=${ref} locked=[${locked}]`;
  const sp = T.space!(ref, locked);
  expect(sp, `${where}: no finite map`).not.toBeNull();
  const lay = layout(sp!), bands = 'bands' in sp! ? sp!.bands : [sp!];
  const total = bands.reduce((t, b) => t + b.axes.reduce((m, a) => m * BigInt(a.n), 1n), 0n);
  expect(lay.count, `${where}: tile count`).toBe(total);
  // home is a real tile, and the map is closed on every side
  const [hx, hy] = lay.home;
  expect(lay.at(0, 0), `${where}: no home tile`).not.toBeNull();
  for (const [i, j] of [[-hx - 1n, 0n], [lay.w - hx, 0n], [0n, -hy - 1n], [0n, lay.h - hy]]) expect(lay.at(i, j), `${where}: tile (${i},${j}) outside the map`).toBeNull();
  // tiles: valid, locked genes equal the reference's, all distinct
  const dnas = new Set<string>(); let seen = 0;
  const visit = (I: bigint, J: bigint) => {
    const d = lay.at(I - hx, J - hy); if (d === null) return; seen++;
    expect(T.valid(d), `${where}: tile (${I},${J}) invalid ${d}`).toBe(true);
    expect(T.lock!(ref, d, locked), `${where}: tile (${I},${J}) ${d} changed a locked gene`).toBe(d);
    dnas.add(d);
  };
  if (lay.w * lay.h <= FULL) { for (let J = 0n; J < lay.h; J++) for (let I = 0n; I < lay.w; I++) visit(I, J); expect(BigInt(seen), `${where}: tiles found`).toBe(total) }
  else { const r = mulberry(7), tried = new Set<string>(); for (let n = 0; n < SAMPLE * 20 && seen < SAMPLE; n++) { const I = rbig(r, lay.w), J = rbig(r, lay.h), k = I + ',' + J; if (!tried.has(k)) { tried.add(k); visit(I, J) } } }
  expect(dnas.size, `${where}: duplicate worlds among ${seen} tiles`).toBe(seen);
  return lay.w * lay.h <= FULL ? 'full' : 'sampled';
}

for (const [p, T] of Object.entries(TYPES)) {
  describe(p, () => {
    if (!T.genes || !T.space || !T.lock) { it.skip('no grid locks'); return }
    const modes = T.modes ? T.modes.options.map((_, i) => i) : [-1];
    for (const m of modes) {
      it(`every lock combination${m >= 0 ? ` (${T.modes!.options[m]})` : ''}`, { timeout: 120_000 }, () => {
        const prev = T.modes?.get(); if (m >= 0) T.modes!.set(m);
        try {
          const tally: Record<string, number> = {};
          for (const ref of refs(T)) {
            const r = m >= 0 ? T.modes!.fit(ref) : ref;
            for (const locked of subsets(T.genes!)) { const k = check(p, T, r, locked); tally[k] = (tally[k] || 0) + 1 }
          }
          console.log(`${p}${m >= 0 ? ' mode ' + m : ''}:`, JSON.stringify(tally));
        } finally { if (prev !== undefined) T.modes!.set(prev) }
      });
    }
  });
}

describe('ant bands', () => {
  it('Langton, colours + strides locked, 2 directions: 340 worlds in bands of 2x2, 4x4, 8x8, 16x16', () => {
    const T = TYPES.ant, prev = T.modes!.get(); T.modes!.set(0);
    try {
      const sp = T.space!(T.pre.Langton, ['Colours', 'Strides'])!, lay = layout(sp);
      expect('bands' in sp && sp.bands.map(b => b.axes.length)).toEqual([2, 4, 6, 8]);
      expect(lay.count).toBe(340n);
      expect(lay.at(0, 0)).toBe(T.pre.Langton); // home is the reference itself
    } finally { T.modes!.set(prev) }
  });
});

describe('ant axis grouping', () => {
  it('1 ant, 3 colours, counts locked (8 directions): turns along x, strides along y = 512 x 64', () => {
    const T = TYPES.ant, prev = T.modes!.get(); T.modes!.set(2);
    try {
      const lay = layout(T.space!('ant:04020602', ['Ants', 'Colours'])!);
      expect([lay.w, lay.h]).toEqual([512n, 64n]);
      // moving along x changes only turns, along y only strides
      const dec = (d: string) => d.slice(6).match(/../g)!.map(h => parseInt(h, 16));
      const h = dec(lay.at(0, 0)!), x = dec(lay.at(1, 0)!), y = dec(lay.at(0, 1)!);
      expect(x.map((b, i) => (b ^ h[i]) & ~7)).toEqual([0, 0, 0]);
      expect(y.map((b, i) => (b ^ h[i]) & 7)).toEqual([0, 0, 0]);
    } finally { T.modes!.set(prev) }
  });
});
