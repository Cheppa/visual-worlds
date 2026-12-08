/* Infinite-world building blocks (the Infinite world size).
   - Sims (Ants, Life, Growth) keep their state in sparse CS×CS chunks keyed by chunk coordinates; chunkPatches()
     hands the engine the visible ones. Each chunk carries a version v that the sim bumps when it changes.
   - Planes (Fractals, static Formula) use a Pyramid: map-style tiles per zoom level, rendered progressively nearest
     the centre first, with cached coarser/finer tiles drawn underneath while new ones fill in.
   - Animated planes (Formula with t) use a FrameView: whole screen-sized frames rendered into a back buffer and shown
     only when complete, so every part of the picture shows the same time.
   Nothing here touches the DOM (no ImageData construction), so the sims are unit-testable in Node. */
import { cl } from '../lib/math';
import type { Patch, Rect } from '../types';

/** Chunk edge in cells, and its log2. */
export const CS = 128, CSH = 7;
/** Chunk coordinates stay within ±LIM so keys are exact integers (±1.3e8 cells: far beyond any memory cap). */
const LIM = 1 << 20;
export const ckey = (cx: number, cy: number) => (cx + LIM) * (2 * LIM) + (cy + LIM);
export const chunkOK = (cx: number, cy: number) => cx > -LIM && cx < LIM - 1 && cy > -LIM && cy < LIM - 1;

export interface ChunkBase { readonly cx: number; readonly cy: number; v: number }

/** Patches for the chunks of map overlapping r. paint(c, px) fills the CS×CS pixels (ABGR) of chunk c. */
export function chunkPatches<C extends ChunkBase>(map: Map<number, C>, r: Rect, paint: (c: C, px: Uint32Array) => void): Patch[] {
  const x0 = Math.floor(r.x0 / CS), x1 = Math.floor(r.x1 / CS), y0 = Math.floor(r.y0 / CS), y1 = Math.floor(r.y1 / CS), out: Patch[] = [];
  const add = (c: C) => out.push({ key: 'c' + ckey(c.cx, c.cy), x: c.cx * CS, y: c.cy * CS, w: CS, h: CS, pw: CS, ph: CS, v: c.v, paint: img => paint(c, new Uint32Array(img.data.buffer)) });
  if ((x1 - x0 + 1) * (y1 - y0 + 1) > map.size) { for (const c of map.values()) if (c.cx >= x0 && c.cx <= x1 && c.cy >= y0 && c.cy <= y1) add(c) }
  else for (let cy = y0; cy <= y1; cy++) for (let cx = x0; cx <= x1; cx++) { const c = map.get(ckey(cx, cy)); if (c) add(c) }
  return out;
}

/** Formats counts for status lines: 12,345 / 1.2M. */
export const num = (n: number) => n < 1e6 ? Math.round(n).toLocaleString('en') : (n / 1e6).toFixed(n < 1e7 ? 1 : 0) + 'M';

/* ---- Tile pyramid ---- */

/** A pyramid tile: level L (2^L pixels per world unit), index (i,j), pixels rendered up to `row`. */
export interface PTile { readonly L: number; readonly i: number; readonly j: number; readonly px: Uint32Array; row: number; v: number; used: number }

/** Map-style tiles over an endless plane. row(t, y, px, o) renders pixel row y of tile t into px from offset o: pixel p of
    that row samples world point ((t.i*n + p) / 2^L, (t.j*n + y) / 2^L). */
export class Pyramid {
  private tiles = new Map<string, PTile>(); private frame = 0; private todo = 0; private L = 0;
  constructor(readonly n: number, readonly lmin: number, readonly lmax: number,
    private readonly row: (t: PTile, y: number, px: Uint32Array, o: number) => void,
    /** ms per frame for rendering, and the most tiles kept (n=128: 64 KB each). */
    private readonly bud = 9, private readonly max = 400) {}

  /** Level for zoom z (device pixels per world unit): tiles at or slightly above screen resolution. */
  level(z: number) { return cl(Math.ceil(Math.log2(z) - .25), this.lmin, this.lmax) }

  view(r: Rect, z: number): Patch[] {
    const L = this.L = this.level(z), out: Patch[] = [], f = ++this.frame;
    // Back to front: coarser complete tiles, then finer complete ones, then this level (partial tiles show their done rows).
    for (let d = 4; d >= 1; d--) this.cover(r, L - d, out, null);
    this.cover(r, L + 1, out, null);
    const need: PTile[] = []; this.cover(r, L, out, need);
    this.todo = need.length;
    if (need.length) {
      const mx = (r.x0 + r.x1) / 2, my = (r.y0 + r.y1) / 2, s = this.n / 2 ** L, d = (t: PTile) => Math.hypot((t.i + .5) * s - mx, (t.j + .5) * s - my);
      need.sort((a, b) => d(a) - d(b));
      const t0 = performance.now(), n = this.n;
      for (const t of need) {
        if (performance.now() - t0 > this.bud) break;
        while (t.row < n) { this.row(t, t.row, t.px, t.row * n); t.row++; if (performance.now() - t0 > this.bud) break }
        t.v++; if (t.row >= n) this.todo--;
      }
    }
    if (this.tiles.size > this.max) this.evict(f);
    return out;
  }

  /** Push patches for level-L tiles over r. need: create missing tiles and collect unfinished ones; null: complete cached tiles only. */
  private cover(r: Rect, L: number, out: Patch[], need: PTile[] | null) {
    if (L < this.lmin || L > this.lmax) return;
    const n = this.n, s = n / 2 ** L, i0 = Math.floor(r.x0 / s), i1 = Math.floor(r.x1 / s), j0 = Math.floor(r.y0 / s), j1 = Math.floor(r.y1 / s);
    if ((i1 - i0 + 1) * (j1 - j0 + 1) > 4096) return; // a fallback level far coarser/finer than needed: skip
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const k = L + ',' + i + ',' + j; let t = this.tiles.get(k);
      if (!t) { if (!need) continue; t = { L, i, j, px: new Uint32Array(n * n), row: 0, v: 0, used: 0 }; this.tiles.set(k, t) }
      if (!need && t.row < n) continue;
      t.used = this.frame; if (need && t.row < n) need.push(t);
      if (t.row === 0 && need) continue; // nothing to show yet
      const tt = t; out.push({ key: 'p' + k, x: i * s, y: j * s, w: s, h: s, pw: n, ph: n, v: t.v, paint: img => new Uint32Array(img.data.buffer).set(tt.px) });
    }
  }

  /** Drop the least recently used tiles not drawn this frame. */
  private evict(f: number) {
    const old = [...this.tiles].filter(([, t]) => t.used !== f).sort((a, b) => a[1].used - b[1].used);
    for (const [k] of old) { if (this.tiles.size <= this.max * .75) break; this.tiles.delete(k) }
  }

  status() { return `zoom level ${this.L}` + (this.todo ? ` · rendering ${this.todo} tile${this.todo > 1 ? 's' : ''}` : '') }
}

/* ---- Whole-frame view (animated planes) ---- */

/** Renders whole frames of the visible rect (plus a margin) into a back buffer, rows within a time budget, and shows each
    frame only when complete. row(r, pw, ph, y, px, o) renders pixel row y of a pw×ph frame over world rect r.
    Set `dirty` when the content changed (time advanced); a camera move also starts a new frame. */
export class FrameView {
  dirty = true;
  private pass: { r: Rect; pw: number; ph: number; px: Uint32Array; y: number } | null = null;
  private shown: { r: Rect; pw: number; ph: number; px: Uint32Array; v: number } | null = null;
  private last: Rect | null = null; private frames = 0;
  constructor(private readonly row: (r: Rect, pw: number, ph: number, y: number, px: Uint32Array, o: number) => void,
    /** Most pixels per frame (resolution drops below device pixels past this), and ms per animation frame. */
    private readonly maxPx = 6e5, private readonly bud = 8) {}

  view(r: Rect, z: number): Patch[] {
    const moved = !this.last || r.x0 !== this.last.x0 || r.y0 !== this.last.y0 || r.x1 !== this.last.x1 || r.y1 !== this.last.y1; this.last = r;
    if (!this.pass && (this.dirty || moved)) {
      this.dirty = false;
      const mw = (r.x1 - r.x0) * .08, mh = (r.y1 - r.y0) * .08, R = { x0: r.x0 - mw, y0: r.y0 - mh, x1: r.x1 + mw, y1: r.y1 + mh };
      const w = (R.x1 - R.x0) * z, h = (R.y1 - R.y0) * z, f = Math.min(1, Math.sqrt(this.maxPx / Math.max(1, w * h)));
      const pw = Math.max(1, Math.round(w * f)), ph = Math.max(1, Math.round(h * f));
      this.pass = { r: R, pw, ph, px: new Uint32Array(pw * ph), y: 0 };
    }
    const p = this.pass;
    if (p) {
      const t0 = performance.now();
      while (p.y < p.ph) { this.row(p.r, p.pw, p.ph, p.y, p.px, p.y * p.pw); p.y++; if ((p.y & 3) === 0 && performance.now() - t0 > this.bud) break }
      if (p.y >= p.ph) { this.shown = { r: p.r, pw: p.pw, ph: p.ph, px: p.px, v: ++this.frames }; this.pass = null }
    }
    const s = this.shown; if (!s) return [];
    return [{ key: 'f', x: s.r.x0, y: s.r.y0, w: s.r.x1 - s.r.x0, h: s.r.y1 - s.r.y0, pw: s.pw, ph: s.ph, v: s.v, paint: img => new Uint32Array(img.data.buffer).set(s.px) }];
  }

  status() { return `frame ${this.frames}` + (this.pass ? ` · drawing ${Math.round(100 * this.pass.y / this.pass.ph)}%` : '') }
}
