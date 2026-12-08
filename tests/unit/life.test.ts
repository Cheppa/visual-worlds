/* Life: the start (density, pattern, seed) is never randomised, mutated or varied across a grid; only the rule is. */
import { describe, expect, it } from 'vitest';
import { life } from '../../src/worlds/life';
import { layout } from '../../src/layout';
import { bytes, hx } from '../../src/lib/codec';
import { mulberry } from '../../src/lib/math';

/** The start bytes: density, pattern bits, seed. */
const start = (d: string) => { const b = bytes(d); return [b[4], b[5] & 0b1110, b[6], b[7]].join(',') };
const ring = 'lif:' + hx([0, 8, 0, 12, 140, (5 << 1) | 1, 0x12, 0x34]); // Conway, ring start, density 140, seed 0x1234

describe('Life start is kept', () => {
  it('🎲 and Mutate change only the rule', () => {
    const r = mulberry(5), rules = new Set<string>();
    for (let k = 0; k < 200; k++) {
      const d = life.rand(r, ring); expect(life.valid(d)).toBe(true); expect(start(d)).toBe(start(ring)); rules.add(d.slice(4, 12));
      const m = life.mut(d, r); expect(start(m)).toBe(start(ring)); expect(m.slice(4, 12)).not.toBe(d.slice(4, 12));
    }
    expect(rules.size).toBeGreaterThan(50);
  });
  it('random grids with locks keep the reference start', () => {
    const r = mulberry(9);
    for (const g of [['Born'], ['Survive'], ['Wrap'], ['Born', 'Wrap']]) for (let k = 0; k < 50; k++) expect(start(life.lock!(ring, life.rand(r), g))).toBe(start(ring));
  });
  it('with Wrap locked the grid is every Born × Survive rule, in numeric order, all with the same start', () => {
    const L = layout(life.space!(ring, ['Wrap']));
    expect(L.count).toBe(512n * 512n);
    const [hx0, hy0] = L.home, at = (i: number, j: number) => L.at(BigInt(i) - hx0, BigInt(j) - hy0)!;
    const B = (d: string) => { const b = bytes(d); return b[0] << 8 | b[1] }, S = (d: string) => { const b = bytes(d); return b[2] << 8 | b[3] };
    for (const [i, j] of [[0, 0], [1, 0], [0, 1], [511, 511], [137, 300]]) expect(start(at(i, j))).toBe(start(ring));
    // one axis steps Born, the other Survive
    const dx = [B(at(1, 0)) - B(at(0, 0)), S(at(1, 0)) - S(at(0, 0))], dy = [B(at(0, 1)) - B(at(0, 0)), S(at(0, 1)) - S(at(0, 0))];
    expect([dx, dy].map(v => v.filter(x => x !== 0).length)).toEqual([1, 1]);
    expect(Math.abs(dx[0]) + Math.abs(dy[0])).toBe(1);
  });
  it('lock chips are the rule genes only', () => { expect(life.genes).toEqual(['Born', 'Survive', 'Wrap']) });
});
