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

/* ---- Infinite Life: the same rule on an endless plane (no wrap). Cells live in sparse CS×CS chunks. A chunk with live
   cells always has all 8 neighbours, so births at its edge have somewhere to go; empty chunks with no live neighbour are
   dropped. A generation is computed chunk by chunk across frames if it must (time-budgeted) into each chunk's back
   buffer, and every chunk swaps at once at the end, so the picture never mixes generations.
   Starts like a finite unwrapped world of size N and matches it exactly until a cell would be born past its edge. ---- */

interface LChunk extends ChunkBase { c: Uint8Array; n: Uint8Array; readonly a: Uint8Array; live: number; nlive: number }
/** Limits: chunks (48 KB each: 48 MB) and generations. */
const LIFE_CHUNKS = 1024, LIFE_GENS = 1e6;
const NB = [[-1, -1], [0, -1], [1, -1], [-1, 0], [1, 0], [-1, 1], [0, 1], [1, 1]];

export class InfLife implements InfWorld {
  readonly inf = true; readonly B: number; readonly S: number; readonly pal: number[] = [BG];
  readonly chunks = new Map<number, LChunk>(); gen = 0; stopped = '';
  /** Chunks still to compute for the generation in progress (null: none in progress). */
  private work: LChunk[] | null = null; private wi = 0;
  /** Padded (CS+2)² input for one chunk: its cells plus a border copied from its neighbours. */
  private readonly pad = new Uint8Array((CS + 2) * (CS + 2));
  constructor(readonly dna: string, readonly N: number, private readonly bud = 10) {
    const b = bytes(dna); this.B = b[0] << 8 | b[1]; this.S = b[2] << 8 | b[3];
    const h0 = baseHue(dna); for (let a = 1; a <= 8; a++) this.pal.push(hs(h0 + a * 28, .8, Math.max(.35, .85 - a * .07)));
    const dn = (b[4] || 60) / 255, start = seedCells(N, ((b[5] || 0) >> 1) & 7, dn, mulberry(hash('lif-seed:' + seedOf(dna))));
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) if (start[y * N + x]) {
      const ch = this.chunk(x >> CSH, y >> CSH)!, i = ((y & (CS - 1)) << CSH) | (x & (CS - 1)); ch.c[i] = 1; ch.a[i] = 1; ch.live++;
    }
  }
  /** Whether cell (x,y) is alive (for tests). */
  cell(x: number, y: number) { return this.chunks.get(ckey(x >> CSH, y >> CSH))?.c[((y & (CS - 1)) << CSH) | (x & (CS - 1))] ?? 0 }
  get population() { let n = 0; for (const c of this.chunks.values()) n += c.live; return n }
  private chunk(cx: number, cy: number) {
    const k = ckey(cx, cy); let c = this.chunks.get(k);
    if (!c) { if (this.chunks.size >= LIFE_CHUNKS || !chunkOK(cx, cy)) return null; c = { cx, cy, v: 0, c: new Uint8Array(CS * CS), n: new Uint8Array(CS * CS), a: new Uint8Array(CS * CS), live: 0, nlive: 0 }; this.chunks.set(k, c) }
    return c;
  }
  private nb(c: LChunk, k: number) { return this.chunks.get(ckey(c.cx + NB[k][0], c.cy + NB[k][1])) }
  /** Start a generation: give every live chunk its neighbours, then list the chunks that can change. */
  private begin() {
    for (const c of [...this.chunks.values()]) if (c.live) for (const [dx, dy] of NB) if (!this.chunk(c.cx + dx, c.cy + dy)) { this.stopped = 'size limit reached'; return false }
    this.work = [...this.chunks.values()].filter(c => c.live || NB.some((_, k) => this.nb(c, k)?.live)); this.wi = 0;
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
  /** Next generation of chunk ch into ch.n (reads only current buffers, so chunk order doesn't matter). */
  private compute(ch: LChunk) {
    const M = CS + 2, p = this.pad, cur = ch.c, B = this.B, S = this.S;
    for (let y = 0; y < CS; y++) p.set(cur.subarray(y * CS, y * CS + CS), (y + 1) * M + 1);
    const nn = this.nb(ch, 1)?.c, ns = this.nb(ch, 6)?.c, nw = this.nb(ch, 3)?.c, ne = this.nb(ch, 4)?.c;
    for (let x = 0; x < CS; x++) { p[1 + x] = nn ? nn[(CS - 1) * CS + x] : 0; p[(M - 1) * M + 1 + x] = ns ? ns[x] : 0 }
    for (let y = 0; y < CS; y++) { p[(y + 1) * M] = nw ? nw[y * CS + CS - 1] : 0; p[(y + 1) * M + M - 1] = ne ? ne[y * CS] : 0 }
    const q = (k: number, i: number) => this.nb(ch, k)?.c[i] ?? 0;
    p[0] = q(0, CS * CS - 1); p[M - 1] = q(2, (CS - 1) * CS); p[(M - 1) * M] = q(5, CS - 1); p[M * M - 1] = q(7, 0);
    const out = ch.n; let live = 0;
    for (let y = 1; y <= CS; y++) {
      const r = y * M, o = (y - 1) * CS - 1; let c0 = p[r - M] + p[r] + p[r + M], c1 = p[r - M + 1] + p[r + 1] + p[r + M + 1];
      for (let x = 1; x <= CS; x++) {
        const c2 = p[r - M + x + 1] + p[r + x + 1] + p[r + M + x + 1], v = p[r + x], nv = ((v ? S : B) >> (c0 + c1 + c2 - v)) & 1;
        out[o + x] = nv; live += nv; c0 = c1; c1 = c2;
      }
    }
    ch.nlive = live;
  }
  /** End the generation: update ages, swap every computed chunk, drop chunks that are empty with no live neighbour. */
  private finish() {
    for (const ch of this.work!) {
      const c = ch.c, m = ch.n, a = ch.a;
      if (ch.live || ch.nlive) for (let j = 0; j < CS * CS; j++) a[j] = m[j] ? (c[j] ? Math.min(a[j] + 1, 255) : 1) : 0;
      ch.c = m; ch.n = c; ch.live = ch.nlive; ch.v++;
    }
    this.work = null;
    for (const [k, ch] of this.chunks) if (!ch.live && !NB.some((_, i) => this.nb(ch, i)?.live)) this.chunks.delete(k);
    if (++this.gen >= LIFE_GENS) this.stopped = 'generation limit reached';
  }
  patches(r: Rect) {
    const pal = this.pal;
    return chunkPatches(this.chunks, r, (ch, px) => { const c = ch.c, a = ch.a; for (let j = 0; j < CS * CS; j++) px[j] = c[j] ? pal[Math.min(a[j], 8)] : pal[0] });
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
