/* Grid layout for an enumerable gene space: pure (no DOM), so it is unit-tested directly.
   Index arithmetic is BigInt, and tile coordinates are relative to the home tile (the reference), so even astronomically
   large spaces stay exact and finite where the camera is: the camera never leaves small float coordinates near home. */
import type { Bands, Space } from './types';

/** A finite space on the grid. w×h in tiles (bands may leave cells empty), count = real tiles, at(i,j) relative to home. */
export interface Layout {
  w: bigint; h: bigint; count: bigint; bands: number;
  /** Home's absolute position; tile (0,0) is home. */
  home: [bigint, bigint];
  at(i: number | bigint, j: number | bigint): string | null;
}

const big = (n: number | bigint) => typeof n === 'bigint' ? n : BigInt(Math.trunc(n));

/** One space: axes with a preferred dim first, the rest balancing the two sides; mixed radix per side (first axis fastest). */
function single(sp: Space) {
  const xs: number[] = [], ys: number[] = []; let w = 1n, h = 1n;
  sp.axes.forEach((a, k) => { if (a.dim === 'x') { xs.push(k); w *= BigInt(a.n) } else if (a.dim === 'y') { ys.push(k); h *= BigInt(a.n) } });
  sp.axes.forEach((a, k) => { if (a.dim) return; if (w <= h) { xs.push(k); w *= BigInt(a.n) } else { ys.push(k); h *= BigInt(a.n) } });
  const digits = (idx: bigint, ks: number[], v: number[]) => { for (const k of ks) { const n = BigInt(sp.axes[k].n); v[k] = Number(idx % n); idx /= n } };
  const pos = (ks: number[]) => { let p = 0n, m = 1n; for (const k of ks) { p += BigInt(sp.axes[k].home) * m; m *= BigInt(sp.axes[k].n) } return p };
  return {
    w, h, home: [pos(xs), pos(ys)] as [bigint, bigint],
    abs(I: bigint, J: bigint) { if (I < 0n || J < 0n || I >= w || J >= h) return null; const v: number[] = []; digits(I, xs, v); digits(J, ys, v); return sp.at(v) },
  };
}

/** Lay out a space, or bands stacked top to bottom with one empty row between them. */
export function layout(sp: Space | Bands): Layout {
  const parts = 'bands' in sp ? sp.bands.map(single) : [single(sp)], homeBand = 'bands' in sp ? sp.home : 0;
  const y0: bigint[] = []; let h = 0n, w = 0n, count = 0n;
  parts.forEach((p, k) => { if (k) h += 1n; y0.push(h); h += p.h; if (p.w > w) w = p.w; count += p.w * p.h });
  const hb = parts[homeBand], home: [bigint, bigint] = [hb.home[0], y0[homeBand] + hb.home[1]];
  return {
    w, h, count, home, bands: parts.length,
    at(i, j) {
      const I = home[0] + big(i), J = home[1] + big(j);
      for (let k = 0; k < parts.length; k++) if (J >= y0[k] && J < y0[k] + parts[k].h) return parts[k].abs(I, J - y0[k]);
      return null;
    },
  };
}
