/* Life-like CA: lif:<B 2 bytes><S 2 bytes><density><flags><seed 2 bytes>
   B/S: bit n = neighbour count n. flags: bit0 wrap, bits1-3 start pattern (PATTERNS). The seed alone drives the random
   start, so worlds with the same density, pattern and seed start identically whatever their rules.
   Older 6-byte DNA (no seed) stays valid; its seed is derived from the DNA. */
import { Base } from './base';
import { byteGenes, bytes, field, hx, level, whole } from '../lib/codec';
import { BG, hs } from '../lib/color';
import { $, esc } from '../lib/dom';
import { cl, hash, mulberry, type Rng } from '../lib/math';
import type { Apply, WorldType } from '../types';

const mask = (s: number | string) => [...String(s)].reduce((m, ch) => m | 1 << +ch, 0);
const lifeDNA = (B: number, S: number, dn = 70, w = 1, pat = 0, seed = 1) => 'lif:' + hx([B >> 8, B & 255, S >> 8, S & 255, dn, (w & 1) | (pat << 1), seed >> 8, seed & 255]);
/** The fill seed: bytes 6-7, or derived from the DNA for older 6-byte DNA. */
const seedOf = (d: string) => { const b = bytes(d); return b.length >= 8 ? b[6] << 8 | b[7] : hash(d) & 0xffff };
/** DNA with an explicit seed (older DNA gets its derived one). */
const norm = (d: string) => d.length === 16 ? d + hx([seedOf(d) >> 8, seedOf(d) & 255]) : d;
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

const LR: [number, number | string][] = [[3, 23], [36, 23], [3678, 34678], [2, ''], [3, 12345], [3, 45678], [1357, 1357], [35678, 5678], [36, 125], [4678, 35678]];

function edit(dna: string, el: HTMLElement, apply: Apply) {
  const b = bytes(norm(dna)), dg = (m: number) => { let s = ''; for (let k = 0; k < 9; k++) if (m >> k & 1) s += k; return s }, pat = (b[5] >> 1) & 7;
  el.innerHTML = `<div class="card"><b>Life-like rule</b><div class="rl">Born with<input type="text" id="cb" value="${dg(b[0] << 8 | b[1])}"></div><div class="rl">Survive with<input type="text" id="cs" value="${dg(b[2] << 8 | b[3])}"></div><label><input type="checkbox" id="cw"${b[5] & 1 ? ' checked' : ''}> Wrap edges</label><span style="color:var(--mu);font-size:12px">Digits are neighbour counts. Conway is born 3, survive 23.</span></div>`
    + `<div class="card"><b>Start</b><div class="rl">Pattern<select id="cp">${PATTERNS.map((p, i) => `<option value="${i}"${i === pat ? ' selected' : ''}>${esc(p)}</option>`).join('')}</select></div><div class="rl">Density %<input type="text" id="cd" value="${Math.round(b[4] / 2.55)}"></div><div class="rl">Seed<input type="text" id="cz" inputmode="numeric" value="${b[6] << 8 | b[7]}"><button id="czr" title="New random seed">🎲</button></div><span style="color:var(--mu);font-size:12px">Density applies to Random fill, Centre soup and Symmetric. Same density, pattern and seed means the same start for any rule.</span></div>`
    + '<div class="row"><button id="eapp2" class="on">Apply</button><button id="eclose">Close</button></div>';
  el.onchange = null;
  el.onclick = e => {
    const id = (e.target as HTMLElement).id;
    if (id === 'czr') { $<HTMLInputElement>('cz').value = String(Math.random() * 65536 | 0); return }
    if (id !== 'eapp2') return;
    const f = (id: string) => $<HTMLInputElement>(id).value.replace(/[^0-8]/g, '');
    const seed = cl(parseInt($<HTMLInputElement>('cz').value) || 0, 0, 65535);
    if (!apply(lifeDNA(mask(f('cb')), mask(f('cs')), cl(Math.round(+$<HTMLInputElement>('cd').value * 2.55) || 60, 5, 255), $<HTMLInputElement>('cw').checked ? 1 : 0, +$<HTMLSelectElement>('cp').value, seed))) $('cb').style.borderColor = '#e5484d';
  };
}

const G = byteGenes('lif', { Born: whole(0, 2, 512), Survive: whole(2, 2, 512), Density: level(4), Wrap: field(5, 0, 1), Pattern: field(5, 1, 3),
  // Noise seed: copied when locked, but never an axis of the grid map (tiles there all keep the reference seed).
  Seed: { i: [6, 7], axes: () => [] } });

export const life: WorldType<Life> = {
  N: 160, tn: 64, sp: 1.3,
  pre: { Conway: lifeDNA(mask(3), mask(23)), HighLife: lifeDNA(mask(36), mask(23)), 'Day & Night': lifeDNA(mask(3678), mask(34678), 128), Seeds: lifeDNA(mask(2), 0, 25), Maze: lifeDNA(mask(3), mask(12345), 40), Coral: lifeDNA(mask(3), mask(45678), 100), Replicator: lifeDNA(mask(1357), mask(1357), 30) },
  make: (d, n) => new Life(d, n),
  rand: r => {
    const dn = 40 + (r() * 90 | 0), pat = r() < .7 ? 0 : 1 + (r() * 7 | 0), seed = r() * 65536 | 0;
    if (r() < .55) { const [b, s] = LR[r() * LR.length | 0]; return lifeDNA(mask(b), mask(s), dn, 1, pat, seed) }
    let B = 0, S = 0; for (let k = 0; k < 9; k++) { if (k && r() < .25) B |= 1 << k; if (r() < .35) S |= 1 << k } return lifeDNA(B || 8, S, dn, r() < .8 ? 1 : 0, pat, seed);
  },
  mut: (d, r) => { const b = bytes(norm(d)), w = r() < .5 ? 0 : 2; let v = b[w] << 8 | b[w + 1]; v ^= 1 << ((r() * 9) | 0); b[w] = v >> 8; b[w + 1] = v & 255; if (r() < .3) b[4] = cl(b[4] + ((r() * 40 - 20) | 0), 20, 160); if (r() < .1) b[5] = (b[5] & 1) | ((r() * 8 | 0) << 1); return 'lif:' + hx(b) },
  valid: d => /^lif:[0-9a-f]{12}([0-9a-f]{4})?$/i.test(d), edit,
  genes: G.genes, lock: (a, b, g) => G.lock(norm(a), norm(b), g), space: (ref, locked) => G.space(norm(ref), locked),
  seed: { get: seedOf, set: withSeed, max: 65535 },
};
