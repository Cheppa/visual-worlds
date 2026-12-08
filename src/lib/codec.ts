import type { Axis, Space } from '../types';
/* Hex-byte DNA codec: "xyz:0a1b..." <-> [10,27,...]. Used by every byte-encoded world. */

export const bytes = (d: string) => { const h = d.slice(4), b: number[] = []; for (let i = 0; i < h.length; i += 2) b.push(parseInt(h.substr(i, 2), 16) || 0); return b };
export const hx = (b: number[]) => b.map(x => x.toString(16).padStart(2, '0')).join('');
/** Read a signed big-endian int of n bytes at offset o. */
export const sgn = (b: number[], o: number, n: number) => { let v = 0; for (let k = 0; k < n; k++) v = v * 256 + (b[o + k] || 0); const m = 2 ** (8 * n); return v >= m / 2 ? v - m : v };
/** Write v as a signed big-endian int of n bytes. */
export const wr = (v: number, n: number) => { const m = 2 ** (8 * n); v = Math.round(v); if (v < 0) v += m; const o: number[] = []; for (let k = n - 1; k >= 0; k--) { o[k] = v % 256; v = Math.floor(v / 256) } return o };

/* ---- Lockable / enumerable genes for byte-encoded DNA ---- */

/** An axis that writes its step into a byte array. */
export interface ByteAxis extends Axis { set(b: number[], v: number): void }
/** A gene: the bytes it owns (copied when locked; `m` limits a byte to some bits, for genes sharing a byte) and its axes for a given reference. */
export interface ByteGene { i: number[]; m?: number[]; axes(b: number[]): ByteAxis[] }

/** A whole byte quantised to n evenly spaced levels (0 and 255 included). */
export const level = (i: number, n = 16): ByteGene => ({ i: [i], axes: b => [{ n, home: Math.round((b[i] || 0) * (n - 1) / 255), set: (c, v) => { c[i] = Math.round(v * 255 / (n - 1)) } }] });
/** A signed byte (int8) quantised to n levels from -128 to 127. */
export const slevel = (i: number, n = 16): ByteGene => ({ i: [i], axes: b => [{ n, home: Math.round((sgn(b, i, 1) + 128) * (n - 1) / 255), set: (c, v) => { c[i] = (Math.round(-128 + v * 255 / (n - 1)) + 256) % 256 } }] });
/** A bit field of a byte: every value enumerated. */
export const field = (i: number, shift: number, nb: number): ByteGene => {
  const m = (1 << nb) - 1;
  return { i: [i], m: [m << shift], axes: b => [{ n: m + 1, home: ((b[i] || 0) >> shift) & m, set: (c, v) => { c[i] = ((c[i] || 0) & ~(m << shift)) | (v << shift) } }] };
};
/** A big-endian integer spread over consecutive bytes, every value enumerated (n values). */
export const whole = (i: number, nbytes: number, n: number): ByteGene => {
  const idx = Array.from({ length: nbytes }, (_, k) => i + k);
  return { i: idx, axes: b => [{ n, home: idx.reduce((v, k) => v * 256 + (b[k] || 0), 0) % n, set: (c, v) => { for (let k = nbytes - 1; k >= 0; k--) { c[i + k] = v & 255; v = Math.floor(v / 256) } } }] };
};

/** WorldType entries (genes, lock, space) for a byte-encoded DNA described by label -> gene. */
export function byteGenes(prefix: string, map: Record<string, ByteGene>) {
  return {
    genes: Object.keys(map),
    lock(base: string, cand: string, genes: string[]) {
      const a = bytes(base), b = bytes(cand);
      for (const g of genes) { const G = map[g]; G?.i.forEach((i, k) => { const m = G.m?.[k] ?? 255; b[i] = ((b[i] ?? 0) & ~m) | ((a[i] ?? 0) & m) }) }
      return prefix + ':' + hx(b);
    },
    space(ref: string, locked: string[]): Space {
      const b = bytes(ref), axes = Object.entries(map).filter(([g]) => !locked.includes(g)).flatMap(([, gene]) => gene.axes(b));
      return { axes, at: v => { const c = b.slice(); axes.forEach((a, k) => a.set(c, v[k])); return prefix + ':' + hx(c) } };
    },
  };
}
