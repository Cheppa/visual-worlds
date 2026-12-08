/* Life-like CA: lif:<B 2 bytes><S 2 bytes><density><flags><seed 2 bytes>
   B/S: bit n = neighbour count n. flags: bit0 wrap, bits1-3 start pattern (PATTERNS). The seed alone drives the random
   start, so worlds with the same density, pattern and seed start identically whatever their rules.
   Older 6-byte DNA (no seed) stays valid; its seed is derived from the DNA. */
import { Base } from './base';
import { byteGenes, bytes, field, hx, whole } from '../lib/codec';
import { BG, baseHue, hs } from '../lib/color';
import { $, esc } from '../lib/dom';
import { cl, hash, mulberry, type Rng } from '../lib/math';
import type { Apply, InfWorld, Rect, WorldType } from '../types';
import { chunkOK, chunkPatches, ckey, CS, CSH, num, type ChunkBase } from './inf';

const mask = (s: number | string) => [...String(s)].reduce((m, ch) => m | 1 << +ch, 0);
const lifeDNA = (B: number, S: number, dn = 70, w = 1, pat = 0, seed = 1) => 'lif:' + hx([B >> 8, B & 255, S >> 8, S & 255, dn, (w & 1) | (pat << 1), seed >> 8, seed & 255]);
/** The fill seed: bytes 6-7, or derived from the DNA for older 6-byte DNA. */
const seedOf = (d: string) => { const b = bytes(d); return b.length >= 8 ? b[6] << 8 | b[7] : hash(d) & 0xffff };
/** DNA with an explicit seed (older DNA gets its derived one). */
const norm = (d: string) => d.length === 16 ? d + hx([seedOf(d) >> 8, seedOf(d) & 255]) : d;
/** d with the start (density, pattern, seed) of `from`: the start is never randomised, mutated or a grid axis. */
const withStart = (d: string, from: string) => { const b = bytes(norm(d)), a = bytes(norm(from)); b[4] = a[4]; b[5] = (b[5] & 1) | (a[5] & 0b1110); b[6] = a[6]; b[7] = a[7]; return 'lif:' + hx(b) };
const withSeed = (d: string, v: number) => { const b = bytes(norm(d)); b[6] = (v >> 8) & 255; b[7] = v & 255; return 'lif:' + hx(b) };

/** Start patterns. Sizes are relative to N so a tile starts like its world. Density applies to the random ones. */
const PATTERNS = ['Random fill', 'Centre soup', 'Symmetric', 'Line', 'Cross', 'Ring', 'Box', 'R-pentomino'];
function seedCells(N: number, kind: number, dn: number, r: Rng) {
  const c = new Uint8Array(N * N), h = N >> 1, set = (x: number, y: number) => { if (x >= 0 && y >= 0 && x < N && y < N) c[y * N + x] = 1 };
  switch (kind) {
    case 0: for (let i = 0; i < N * N; i++) c[i] = r() < dn ? 1 : 0; break;
    case 1: { const k = Math.max(4, Math.round(N * .3)), o = h - (k >> 1); for (let y = 0; y < k; y++) for (let x = 0; x < k; x++) if (r() < dn) set(o + x, o + y); break }
    case 2: { const k = Math.max(3, Math.round(N * .2)); for (let y = 0; y < k; y++) for (let x = 0; x < k; x++) if (r() < dn) { set(h + x, h + y); set(h - 1 - x, h + y); set(h + x, h - 1 - y); set(h - 1 - x, h - 1 - y) } break }
    case 3: { const k = Math.round(N * .3); for (let x = -k; x < k; x++) set(h + x, h); break }
    case 4: { const k = Math.round(N * .15); for (let i = -k; i <= k; i++) { set(h + i, h); set(h, h + i) } break }
    case 5: { const R = N * .25, n = Math.ceil(2 * Math.PI * R * 2); for (let i = 0; i < n; i++) { const t = 2 * Math.PI * i / n; set(Math.round(h + R * Math.cos(t)), Math.round(h + R * Math.sin(t))) } break }
    case 6: { const k = Math.round(N * .25); for (let i = -k; i <= k; i++) { set(h + i, h - k); set(h + i, h + k); set(h - k, h + i); set(h + k, h + i) } break }
    case 7: for (const [x, y] of [[0, -1], [1, -1], [-1, 0], [0, 0], [0, 1]]) set(h + x, h + y); break;
  }
  return c;
}

export class Life extends Base {
  readonly B: number; readonly S: number; readonly wrap: number; readonly pal: number[];
  /** Per-call time budget (ms): big world vs grid tile. */
  private readonly bud: number;
  /** Current cells and the next-generation buffer, (N+2)² with a 1-cell border (wrap copies or zeros); cell ages, N². */
  private c: Uint8Array; private n: Uint8Array; private readonly a: Uint8Array;
  constructor(dna: string, N: number) {
    super(dna, N); const b = bytes(dna); this.B = b[0] << 8 | b[1]; this.S = b[2] << 8 | b[3]; this.wrap = b[5] & 1; this.bud = N > 100 ? 10 : .6;
    const M = N + 2, dn = (b[4] || 60) / 255, start = seedCells(N, ((b[5] || 0) >> 1) & 7, dn, mulberry(hash('lif-seed:' + seedOf(dna))));
    this.c = new Uint8Array(M * M); this.n = new Uint8Array(M * M); this.a = start.slice();
    this.pal = [BG]; for (let a = 1; a <= 8; a++) this.pal.push(hs(this.h0 + a * 28, .8, Math.max(.35, .85 - a * .07)));
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) { const v = start[y * N + x]; this.c[(y + 1) * M + x + 1] = v; this.px[y * N + x] = this.pal[v] }
  }
  /** One generation per loop: refresh the wrap border, then slide three column sums along each row (no edge branches). */
  step(n: number) {
    const N = this.N, M = N + 2, w = this.wrap, t0 = performance.now(), a = this.a, px = this.px, pal = this.pal, B = this.B, S = this.S; let c = this.c, m = this.n;
    while (n-- > 0 && performance.now() - t0 < this.bud) {
      if (w) {
        for (let x = 1; x <= N; x++) { c[x] = c[N * M + x]; c[(N + 1) * M + x] = c[M + x] }
        for (let y = 0; y < M; y++) { c[y * M] = c[y * M + N]; c[y * M + N + 1] = c[y * M + 1] }
      }
      for (let y = 1; y <= N; y++) {
        const r = y * M, o = (y - 1) * N - 1; let c0 = c[r - M] + c[r] + c[r + M], c1 = c[r - M + 1] + c[r + 1] + c[r + M + 1];
        for (let x = 1; x <= N; x++) {
          const c2 = c[r - M + x + 1] + c[r + x + 1] + c[r + M + x + 1], i = r + x, v = c[i], nv = ((v ? S : B) >> (c0 + c1 + c2 - v)) & 1, j = o + x;
          m[i] = nv; a[j] = nv ? (v ? Math.min(a[j] + 1, 255) : 1) : 0; px[j] = nv ? pal[Math.min(a[j], 8)] : pal[0]; c0 = c1; c1 = c2;
        }
      }
      [this.c, this.n] = [m, c]; c = this.c; m = this.n;
    }
    this.dirty = true;
  }
}

/* ---- Infinite Life: the same rule on an endless plane (no wrap). Cells live in sparse CS×CS chunks.
   - Each cell byte is its age: 0 dead, 1-8 alive for that many generations (capped at 8, where its colour stops
     changing), so state and colour update in one pass.
   - Work follows activity. Each chunk keeps the rectangle of cells that changed last generation (its dirty rect).
     A cell can only change if something within one cell of it changed, so a generation computes, per chunk, only the
     union of the dirty rects of it and its 8 neighbours, grown by one cell. Settled areas cost nothing and a glider
     costs a few dozen cells.
   - A chunk with live cells always has all 8 neighbours; empty chunks with no live neighbour are dropped.
   - A generation is computed chunk by chunk across frames if it must (time-budgeted) into each chunk's back buffer,
     and the computed rects are copied back at the end, so the picture never mixes generations.
   Starts like a finite unwrapped world of size N and matches it exactly until a cell would be born past its edge. ---- */

interface LChunk extends ChunkBase {
  c: Uint8Array; readonly n: Uint8Array; live: number; nlive: number;
  /** Dirty rect from the last generation (x0 > x1: none), the rect being computed, and the new dirty rect. */
  dx0: number; dy0: number; dx1: number; dy1: number;
  rx0: number; ry0: number; rx1: number; ry1: number;
  nx0: number; ny0: number; nx1: number; ny1: number;
}
/** Limits: chunks (32 KB each: 48 MB) and generations. */
const LIFE_CHUNKS = 1536, LIFE_GENS = 1e6;
const NB = [[-1, -1], [0, -1], [1, -1], [-1, 0], [1, 0], [-1, 1], [0, 1], [1, 1]];
const E = CS - 1;

export class InfLife implements InfWorld {
  readonly inf = true; readonly B: number; readonly S: number; readonly pal: number[] = [BG];
  readonly chunks = new Map<number, LChunk>(); gen = 0; stopped = '';
  /** Chunks still to compute for the generation in progress (null: none in progress). */
  private work: LChunk[] | null = null; private wi = 0;
  /** Chunks and cells computed in the last generation (for tests and status). */
  active = 0; cells = 0;
  /** Padded (CS+2)² alive bits for one chunk: its cells plus a border from its neighbours (only the rows in use are filled). */
  private readonly pad = new Uint8Array((CS + 2) * (CS + 2));
  /** The 3×3 neighbourhood of the chunk being computed (index (dy+1)*3 + dx+1). */
  private readonly hood: (LChunk | undefined)[] = new Array(9);
  constructor(readonly dna: string, readonly N: number, private readonly bud = 10) {
    const b = bytes(dna); this.B = b[0] << 8 | b[1]; this.S = b[2] << 8 | b[3];
    const h0 = baseHue(dna); for (let a = 1; a <= 8; a++) this.pal.push(hs(h0 + a * 28, .8, Math.max(.35, .85 - a * .07)));
    const dn = (b[4] || 60) / 255, start = seedCells(N, ((b[5] || 0) >> 1) & 7, dn, mulberry(hash('lif-seed:' + seedOf(dna))));
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) if (start[y * N + x]) {
      const ch = this.chunk(x >> CSH, y >> CSH)!, lx = x & E, ly = y & E; ch.c[(ly << CSH) | lx] = 1; ch.live++;
      ch.dx0 = Math.min(ch.dx0, lx); ch.dy0 = Math.min(ch.dy0, ly); ch.dx1 = Math.max(ch.dx1, lx); ch.dy1 = Math.max(ch.dy1, ly);
    }
  }
  /** Whether cell (x,y) is alive (for tests). */
  cell(x: number, y: number) { return (this.chunks.get(ckey(x >> CSH, y >> CSH))?.c[((y & E) << CSH) | (x & E)] ?? 0) ? 1 : 0 }
  get population() { let n = 0; for (const c of this.chunks.values()) n += c.live; return n }
  private chunk(cx: number, cy: number) {
    const k = ckey(cx, cy); let c = this.chunks.get(k);
    if (!c) {
      if (this.chunks.size >= LIFE_CHUNKS || !chunkOK(cx, cy)) return null;
      c = { cx, cy, v: 0, c: new Uint8Array(CS * CS), n: new Uint8Array(CS * CS), live: 0, nlive: 0, dx0: CS, dy0: CS, dx1: -1, dy1: -1, rx0: 0, ry0: 0, rx1: -1, ry1: -1, nx0: 0, ny0: 0, nx1: -1, ny1: -1 };
      this.chunks.set(k, c);
    }
    return c;
  }
  private at(cx: number, cy: number) { return this.chunks.get(ckey(cx, cy)) }
  /** Start a generation: give every live chunk its neighbours, then work out each chunk's rect to compute. */
  private begin() {
    for (const c of [...this.chunks.values()]) if (c.live) for (const [dx, dy] of NB) if (!this.chunk(c.cx + dx, c.cy + dy)) { this.stopped = 'size limit reached'; return false }
    const work: LChunk[] = [];
    for (const ch of this.chunks.values()) {
      let x0 = CS, y0 = CS, x1 = -1, y1 = -1;
      for (let oy = -1; oy <= 1; oy++) for (let ox = -1; ox <= 1; ox++) {
        const n = ox || oy ? this.at(ch.cx + ox, ch.cy + oy) : ch; if (!n || n.dx0 > n.dx1) continue;
        // n's dirty rect in this chunk's coordinates, grown by one cell, clipped to the chunk
        const a0 = Math.max(0, n.dx0 + ox * CS - 1), b0 = Math.max(0, n.dy0 + oy * CS - 1), a1 = Math.min(E, n.dx1 + ox * CS + 1), b1 = Math.min(E, n.dy1 + oy * CS + 1);
        if (a0 > a1 || b0 > b1) continue;
        if (a0 < x0) x0 = a0; if (b0 < y0) y0 = b0; if (a1 > x1) x1 = a1; if (b1 > y1) y1 = b1;
      }
      ch.rx0 = x0; ch.ry0 = y0; ch.rx1 = x1; ch.ry1 = y1;
      if (x0 <= x1) work.push(ch);
    }
    this.work = work; this.wi = 0;
    return true;
  }
  step(n: number) {
    const t0 = performance.now();
    while (n > 0 && !this.stopped) {
      if (!this.work && !this.begin()) return;
      const w = this.work!;
      while (this.wi < w.length) { this.compute(w[this.wi++]); if (performance.now() - t0 > this.bud) return }
      this.finish(); n--;
      if (performance.now() - t0 > this.bud) return;
    }
  }
  /** Next generation of ch's rect (ages) into ch.n. Reads only current buffers, so chunk order doesn't matter. */
  private compute(ch: LChunk) {
    const M = CS + 2, p = this.pad, B = this.B, S = this.S, H = this.hood, X0 = ch.rx0, Y0 = ch.ry0, X1 = ch.rx1, Y1 = ch.ry1;
    for (let oy = -1; oy <= 1; oy++) for (let ox = -1; ox <= 1; ox++) H[(oy + 1) * 3 + ox + 1] = ox || oy ? this.at(ch.cx + ox, ch.cy + oy) : ch;
    // Alive bits ((age + 7) >> 3: 1 for ages 1-8) for rows Y0-1..Y1+1 and columns X0-1..X1+1, from this chunk or its neighbours.
    const xa = Math.max(0, X0 - 1), xb = Math.min(E, X1 + 1);
    for (let yy = Y0 - 1; yy <= Y1 + 1; yy++) {
      const ry = yy < 0 ? 0 : yy > E ? 2 : 1, ys = (yy & E) << CSH, q = (yy + 1) * M + 1, mid = H[ry * 3 + 1]?.c;
      if (mid) for (let x = xa; x <= xb; x++) p[q + x] = (mid[ys + x] + 7) >> 3; else for (let x = xa; x <= xb; x++) p[q + x] = 0;
      if (X0 === 0) { const l = H[ry * 3]?.c; p[q - 1] = l ? (l[ys + E] + 7) >> 3 : 0 }
      if (X1 === E) { const r = H[ry * 3 + 2]?.c; p[q + CS] = r ? (r[ys] + 7) >> 3 : 0 }
    }
    const cur = ch.c, out = ch.n; let live = 0, nx0 = CS, ny0 = CS, nx1 = -1, ny1 = -1;
    for (let y = Y0; y <= Y1; y++) {
      const r = (y + 1) * M + 1, o = y * CS; let c0 = p[r - M + X0 - 1] + p[r + X0 - 1] + p[r + M + X0 - 1], c1 = p[r - M + X0] + p[r + X0] + p[r + M + X0], rowChg = false;
      for (let x = X0; x <= X1; x++) {
        const c2 = p[r - M + x + 1] + p[r + x + 1] + p[r + M + x + 1], v = p[r + x], nv = ((v ? S : B) >> (c0 + c1 + c2 - v)) & 1, j = o + x, ag = cur[j];
        const na = nv ? (v ? (ag < 8 ? ag + 1 : 8) : 1) : 0;
        out[j] = na; live += nv - v; c0 = c1; c1 = c2;
        if (na !== ag) { rowChg = true; if (x < nx0) nx0 = x; if (x > nx1) nx1 = x }
      }
      if (rowChg) { if (y < ny0) ny0 = y; ny1 = y }
    }
    ch.nlive = ch.live + live; ch.nx0 = nx0; ch.ny0 = ny0; ch.nx1 = nx1; ch.ny1 = ny1;
    this.cells += (X1 - X0 + 1) * (Y1 - Y0 + 1);
  }
  /** End the generation: copy computed rects back, update dirty rects, drop chunks that are empty with no live neighbour. */
  private finish() {
    const w = this.work!;
    for (const ch of this.chunks.values()) { ch.dx0 = CS; ch.dx1 = -1 }
    for (const ch of w) {
      if (ch.nx0 <= ch.nx1) { const c = ch.c, n = ch.n; for (let y = ch.ny0; y <= ch.ny1; y++) { const o = y << CSH; c.set(n.subarray(o + ch.nx0, o + ch.nx1 + 1), o + ch.nx0) } ch.v++ }
      ch.dx0 = ch.nx0; ch.dy0 = ch.ny0; ch.dx1 = ch.nx1; ch.dy1 = ch.ny1; ch.live = ch.nlive;
    }
    this.active = w.length; this.work = null;
    for (const [k, ch] of this.chunks) if (!ch.live && !NB.some(([dx, dy]) => this.at(ch.cx + dx, ch.cy + dy)?.live)) this.chunks.delete(k);
    if (++this.gen >= LIFE_GENS) this.stopped = 'generation limit reached';
  }
  patches(r: Rect) {
    const pal = this.pal;
    return chunkPatches(this.chunks, r, (ch, px) => { const c = ch.c; for (let j = 0; j < CS * CS; j++) px[j] = pal[c[j]] });
  }
  status() { return `generation ${num(this.gen)} · ${num(this.population)} alive · ${this.chunks.size} chunks` + (this.stopped ? ` · ${this.stopped}` : '') }
}

const LR: [number, number | string][] = [[3, 23], [36, 23], [3678, 34678], [2, ''], [3, 12345], [3, 45678], [1357, 1357], [35678, 5678], [36, 125], [4678, 35678]];

/** B/S notation for masks, e.g. B3/S23. */
const notation = (B: number, S: number) => { const dg = (m: number) => { let s = ''; for (let k = 0; k < 9; k++) if (m >> k & 1) s += k; return s }; return `B${dg(B)}/S${dg(S)}` };
/** Known rules by notation, named in the editor. */
const NAMED: Record<string, string> = { B3_S23: 'Conway', B36_S23: 'HighLife', B3678_S34678: 'Day & Night', B2_S: 'Seeds', B3_S12345: 'Maze', B3_S45678: 'Coral', B1357_S1357: 'Replicator', B35678_S5678: 'Diamoeba', B36_S125: '2x2', B4678_S35678: 'Anneal' };

function edit(dna: string, el: HTMLElement, apply: Apply) {
  const b = bytes(norm(dna)), pat = (b[5] >> 1) & 7; let B = b[0] << 8 | b[1], S = b[2] << 8 | b[3];
  /** A row of 0-8 neighbour chips; on(k) says which are lit. */
  const chips = (id: string, on: (k: number) => boolean) => `<div class="chips" data-row="${id}">` + Array.from({ length: 9 }, (_, k) => `<button data-n="${k}" class="${on(k) ? 'on' : ''}">${k}</button>`).join('') + '</div>';
  const ruleHTML = () => { const n = notation(B, S); return `<div class="lrow"><b>Born with</b>${chips('B', k => !!(B >> k & 1))}</div>`
    + `<div class="lrow"><b>Survives with</b>${chips('S', k => !!(S >> k & 1))}</div>`
    + `<div class="lrow"><b>Dies with</b>${chips('D', k => !(S >> k & 1))}</div>`
    + `<span style="color:var(--mu);font-size:12px">Neighbour counts (of 8). An empty cell is born with a lit Born count; a live cell survives with a Survives count and dies otherwise. <b>${n}</b>${NAMED[n.replace('/', '_')] ? ' · ' + NAMED[n.replace('/', '_')] : ''}</span>` };
  el.innerHTML = `<div class="card"><b>Life-like rule</b><div id="lrule">${ruleHTML()}</div><label><input type="checkbox" id="cw"${b[5] & 1 ? ' checked' : ''}> Wrap edges</label></div>`
    + `<div class="card"><b>Start</b><div class="rl">Pattern<select id="cp">${PATTERNS.map((p, i) => `<option value="${i}"${i === pat ? ' selected' : ''}>${esc(p)}</option>`).join('')}</select></div><div class="rl">Density %<input type="text" id="cd" value="${Math.round(b[4] / 2.55)}"></div><div class="rl">Seed<input type="text" id="cz" inputmode="numeric" value="${b[6] << 8 | b[7]}"><button id="czr" title="New random seed">🎲</button></div><span style="color:var(--mu);font-size:12px">Density applies to Random fill, Centre soup and Symmetric. Same density, pattern and seed means the same start for any rule.</span></div>`
    + '<div class="row"><button id="eapp2" class="on">Apply</button><button id="eclose">Close</button></div>';
  el.onchange = null;
  el.onclick = e => {
    const t = e.target as HTMLElement, id = t.id, row = (t.parentElement as HTMLElement | null)?.dataset.row;
    if (row && t.dataset.n) { const bit = 1 << +t.dataset.n; if (row === 'B') B ^= bit; else S ^= bit; $('lrule').innerHTML = ruleHTML(); return } // Dies is the inverse of Survives
    if (id === 'czr') { $<HTMLInputElement>('cz').value = String(Math.random() * 65536 | 0); return }
    if (id !== 'eapp2') return;
    const seed = cl(parseInt($<HTMLInputElement>('cz').value) || 0, 0, 65535);
    if (!apply(lifeDNA(B, S, cl(Math.round(+$<HTMLInputElement>('cd').value * 2.55) || 60, 5, 255), $<HTMLInputElement>('cw').checked ? 1 : 0, +$<HTMLSelectElement>('cp').value, seed))) $('cb').style.borderColor = '#e5484d';
  };
}

/** Only the rule varies across a grid: every tile takes its start (density, pattern, seed) from the reference.
    With Wrap locked, the map is every Born set × every Survive set (512 × 512), in numeric order. */
const G = byteGenes('lif', { Born: whole(0, 2, 512), Survive: whole(2, 2, 512), Wrap: field(5, 0, 1) });

export const life: WorldType<Life> = {
  N: 160, tn: 64, sp: 1.3,
  pre: { Conway: lifeDNA(mask(3), mask(23)), HighLife: lifeDNA(mask(36), mask(23)), 'Day & Night': lifeDNA(mask(3678), mask(34678), 128), Seeds: lifeDNA(mask(2), 0, 25), Maze: lifeDNA(mask(3), mask(12345), 40), Coral: lifeDNA(mask(3), mask(45678), 100), Replicator: lifeDNA(mask(1357), mask(1357), 30) },
  make: (d, n) => new Life(d, n),
  // A random rule; the start comes from base when there is one (🎲 never changes the start).
  rand: (r, base) => {
    let dn = 40 + (r() * 90 | 0), pat = r() < .7 ? 0 : 1 + (r() * 7 | 0), seed = r() * 65536 | 0;
    if (base?.startsWith('lif:')) { const b = bytes(norm(base)); dn = b[4]; pat = (b[5] >> 1) & 7; seed = b[6] << 8 | b[7] }
    if (r() < .55) { const [b, s] = LR[r() * LR.length | 0]; return lifeDNA(mask(b), mask(s), dn, 1, pat, seed) }
    let B = 0, S = 0; for (let k = 0; k < 9; k++) { if (k && r() < .25) B |= 1 << k; if (r() < .35) S |= 1 << k } return lifeDNA(B || 8, S, dn, r() < .8 ? 1 : 0, pat, seed);
  },
  // Flips one neighbour count of Born or Survive; the start stays.
  mut: (d, r) => { const b = bytes(norm(d)), w = r() < .5 ? 0 : 2; let v = b[w] << 8 | b[w + 1]; v ^= 1 << ((r() * 9) | 0); b[w] = v >> 8; b[w + 1] = v & 255; return 'lif:' + hx(b) },
  valid: d => /^lif:[0-9a-f]{12}([0-9a-f]{4})?$/i.test(d), edit,
  genes: G.genes, lock: (a, b, g) => withStart(G.lock(norm(a), norm(b), g), a), space: (ref, locked) => G.space(norm(ref), locked),
  seed: { get: seedOf, set: withSeed, max: 65535 },
  // Birth on 0 neighbours would fill the endless plane in one generation.
  inf: { z: 3, cover: true, zmin: .1, zmax: 60, make: (d, n) => (bytes(d)[1] & 1) ? null : new InfLife(d, n), why: 'rules with birth on 0 neighbours fill an endless plane' },
};
