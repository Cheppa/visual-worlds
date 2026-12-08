/* Ants: ant:<hex>. byte0 = (ents-1) | (colours-2)<<2 ; then per entity per colour: turn(3 bits, 8 dirs) | (dist-1)<<3
   The direction mode (2/4/8) limits which turns generation, the editor and the grid map use; it is not part of the DNA. */
import { Base } from './base';
import { bytes, hx } from '../lib/codec';
import { BG, baseHue, css, hs } from '../lib/color';
import { cl, hash, mulberry, type Rng } from '../lib/math';
import type { Apply, Axis, Bands, InfWorld, Rect, Space, WorldType } from '../types';
import { chunkOK, chunkPatches, ckey, CS, CSH, num, type ChunkBase } from './inf';

/** [turn 0..7 in 45° steps clockwise, stride 1..4] */
type Rule = [number, number];
interface Spec { nc: number; ents: Rule[][] }

const DX = [0, 1, 1, 1, 0, -1, -1, -1], DY = [-1, -1, 0, 1, 1, 1, 0, -1];

function encode(s: Spec) { const b = [(s.ents.length - 1) | ((s.nc - 2) << 2)]; for (const e of s.ents) for (const r of e) b.push(r[0] | ((r[1] - 1) << 3)); return 'ant:' + hx(b) }
function decode(d: string): Spec {
  const b = bytes(d), ne = cl((b[0] & 3) + 1, 1, 4), nc = cl(((b[0] >> 2) & 7) + 2, 2, 8); let k = 1; const ents: Rule[][] = [];
  for (let e = 0; e < ne; e++) { const rs: Rule[] = []; for (let c = 0; c < nc; c++) { const x = b[k++] || 0; rs.push([x & 7, ((x >> 3) & 3) + 1]) } ents.push(rs) }
  return { nc, ents };
}

/* ---- Direction modes: which turns generation may use. A grid always uses one mode. ---- */
const MODES = ['2 directions', '4 directions', '8 directions'];
/** Allowed turns per mode: 2 = left/right 90°, 4 = also straight and back, 8 = all 45° steps. */
const ALLOWED = [[2, 6], [0, 2, 4, 6], [0, 1, 2, 3, 4, 5, 6, 7]];
/** Turn draw weights per mode (favouring left/right, which give the most structure). */
const TURNS = [[2, 6], [2, 6, 2, 6, 0, 4], [2, 6, 2, 6, 2, 6, 1, 7, 3, 5, 4, 0]];
/** Snapping a turn into a mode: keeps the turning side (right 1-3, left 5-7); straight goes right, back goes left in 2-mode. */
const SNAP = [[2, 2, 2, 2, 6, 6, 6, 6], [0, 2, 2, 2, 4, 6, 6, 6], [0, 1, 2, 3, 4, 5, 6, 7]];
let mode = 2;
/** Smallest mode whose turns cover every rule of s. */
const modeOf = (s: Spec) => ALLOWED.findIndex(a => s.ents.every(e => e.every(r => a.includes(r[0]))));
const fit = (d: string) => { const s = decode(d); s.ents.forEach(e => e.forEach(r => { r[0] = SNAP[mode][r[0]] })); return encode(s) };

const rRule = (r: Rng): Rule => [TURNS[mode][(r() * TURNS[mode].length) | 0], r() < .8 ? 1 : 2 + ((r() * 3) | 0)];
function rSpec(r: Rng): Spec {
  const nc = 2 + ((r() * 4) | 0), ne = r() < .7 ? 1 : 2 + ((r() * 2) | 0), sh = r() < .5, base = Array.from({ length: nc }, () => rRule(r));
  return { nc, ents: Array.from({ length: ne }, () => sh ? base.map(x => x.slice() as Rule) : Array.from({ length: nc }, () => rRule(r))) };
}
function mutate(s: Spec, r: Rng) {
  const t = structuredClone(s), n = 1 + ((r() * 3) | 0);
  for (let i = 0; i < n; i++) { const e = t.ents[(r() * t.ents.length) | 0]; e[(r() * t.nc) | 0] = rRule(r) }
  if (r() < .15 && t.nc < 8) { t.nc++; t.ents.forEach(e => e.push(rRule(r))) } else if (r() < .15 && t.nc > 2) { t.nc--; t.ents.forEach(e => e.pop()) }
  return t;
}

const R: Rule = [2, 1], L: Rule = [6, 1];
const PRESETS: Record<string, Spec> = { 'Langton': { nc: 2, ents: [[R, L]] }, 'LLRR': { nc: 4, ents: [[L, L, R, R]] }, 'RLR': { nc: 3, ents: [[R, L, R]] }, 'Two ants': { nc: 2, ents: [[R, L], [R, L]] }, '8-dir diagonal': { nc: 3, ents: [[[1, 1], [7, 2], [3, 1]]] }, 'Long strides': { nc: 2, ents: [[[2, 1], [6, 2]]] } };

function palette(dna: string, nc: number) { const h0 = baseHue(dna), p = [BG]; for (let i = 1; i < nc; i++) p.push(hs(h0 + 360 * (i - 1) / (nc - 1) * .8, .75, .58)); return p }

interface Ant { x: number; y: number; h: number; rules: Rule[] }

/** Starting ants for an N×N area: the first in the centre, the others near it; headings from the DNA. */
function startAnts(s: Spec, dna: string, N: number): Ant[] {
  // With only 90° turns, start on a straight heading so the ant stays on the square lattice.
  const r = mulberry(hash(dna)), hm = modeOf(s) < 2 ? 6 : 7;
  return s.ents.map((rules, k) => ({ x: (N / 2 + (k ? (r() - .5) * N * .2 : 0)) | 0, y: (N / 2 + (k ? (r() - .5) * N * .2 : 0)) | 0, h: ((r() * 8) | 0) & hm, rules }));
}

export class Ants extends Base {
  readonly spec: Spec; readonly pal: number[]; readonly cells: Uint8Array; readonly ents: Ant[];
  constructor(dna: string, N: number) {
    super(dna, N); const s = this.spec = decode(dna); this.pal = palette(dna, s.nc); this.cells = new Uint8Array(N * N);
    this.ents = startAnts(s, dna, N);
  }
  step(n: number) {
    const N = this.N, c = this.cells, px = this.px, pal = this.pal, nc = this.spec.nc;
    while (n-- > 0) for (const e of this.ents) {
      const i = e.y * N + e.x, v = c[i], ru = e.rules[v]; e.h = (e.h + ru[0]) & 7; const nv = (v + 1) % nc; c[i] = nv; px[i] = pal[nv];
      e.x = ((e.x + DX[e.h] * ru[1]) % N + N) % N; e.y = ((e.y + DY[e.h] * ru[1]) % N + N) % N;
    }
    this.dirty = true;
  }
}

/* ---- Infinite ants: the same ants on an endless plane. Cells live in sparse chunks; an ant keeps a reference to the
   chunk it is in, so a step only looks a chunk up when it crosses into another one. Starts like a finite world of size N
   and matches it exactly until an ant reaches that world's edge (where the finite one would wrap). ---- */

interface AChunk extends ChunkBase { readonly c: Uint8Array }
interface InfAnt extends Ant { ch: AChunk | null }
/** Limits: chunks (16 KB each: 32 MB) and steps. The world stops when either is reached. */
const ANT_CHUNKS = 2048, ANT_STEPS = 1e9;

export class InfAnts implements InfWorld {
  readonly inf = true; readonly spec: Spec; readonly pal: number[]; readonly ents: InfAnt[];
  readonly chunks = new Map<number, AChunk>(); steps = 0; stopped = '';
  constructor(readonly dna: string, readonly N: number) {
    const s = this.spec = decode(dna); this.pal = palette(dna, s.nc); this.ents = startAnts(s, dna, N).map(a => ({ ...a, ch: null }));
  }
  /** Colour of cell (x,y) (for tests). */
  cell(x: number, y: number) { return this.chunks.get(ckey(x >> CSH, y >> CSH))?.c[((y & (CS - 1)) << CSH) | (x & (CS - 1))] ?? 0 }
  private chunk(cx: number, cy: number) {
    const k = ckey(cx, cy); let c = this.chunks.get(k);
    if (!c) { if (this.chunks.size >= ANT_CHUNKS || !chunkOK(cx, cy)) return null; c = { cx, cy, v: 0, c: new Uint8Array(CS * CS) }; this.chunks.set(k, c) }
    return c;
  }
  step(n: number) {
    const nc = this.spec.nc, M = CS - 1;
    n = Math.min(n, ANT_STEPS - this.steps);
    while (n-- > 0 && !this.stopped) {
      for (const e of this.ents) {
        const cx = e.x >> CSH, cy = e.y >> CSH; let ch = e.ch;
        if (!ch || ch.cx !== cx || ch.cy !== cy) { ch = e.ch = this.chunk(cx, cy); if (!ch) { this.stopped = 'size limit reached'; return } }
        const i = ((e.y & M) << CSH) | (e.x & M), v = ch.c[i], ru = e.rules[v]; e.h = (e.h + ru[0]) & 7; ch.c[i] = (v + 1) % nc; ch.v++;
        e.x += DX[e.h] * ru[1]; e.y += DY[e.h] * ru[1];
      }
      if (++this.steps >= ANT_STEPS) this.stopped = 'step limit reached';
    }
  }
  patches(r: Rect) { const pal = this.pal; return chunkPatches(this.chunks, r, (c, px) => { const s = c.c; for (let i = 0; i < CS * CS; i++) px[i] = pal[s[i]] }) }
  status() { return `${num(this.steps)} steps · ${this.chunks.size} chunks` + (this.stopped ? ` · ${this.stopped}` : '') }
}

/* ---- Rule editor: per ant, per colour: turn + stride ---- */
const TL = ['Straight', 'Right 45°', 'Right 90°', 'Right 135°', 'Back (180°)', 'Left 135°', 'Left 90°', 'Left 45°'];
const opts = (a: string[], v: number) => a.map((l, i) => `<option value="${i}"${i === v ? ' selected' : ''}>${l}</option>`).join('');
/** Turn options for the current mode (plus the rule's own turn if it is outside the mode). */
const turnOpts = (v: number) => [...new Set([...ALLOWED[mode], v])].sort((a, b) => a - b).map(i => `<option value="${i}"${i === v ? ' selected' : ''}>${TL[i]}</option>`).join('');

function edit(dna: string, el: HTMLElement, apply: Apply) {
  const es = decode(dna);
  const render = () => {
    const pal = palette(encode(es), es.nc);
    let h = `<div class="row"><b>Ants</b><select id="en">${opts(['1', '2', '3', '4'], es.ents.length - 1)}</select><b>Colours</b><select id="ec">${opts(['2', '3', '4', '5', '6', '7', '8'], es.nc - 2)}</select></div>`;
    es.ents.forEach((en, k) => {
      h += `<div class="card"><b>Ant ${k + 1}</b>`;
      en.forEach((r, c) => { h += `<div class="rl"><i class="sw" style="background:${css(pal[c])}"></i><select data-e="${k}" data-c="${c}" data-k="t">${turnOpts(r[0])}</select><select data-e="${k}" data-c="${c}" data-k="d">${opts(['1 cell', '2 cells', '3 cells', '4 cells'], r[1] - 1)}</select></div>` });
      h += '</div>';
    });
    h += '<div class="row"><button id="eapply" class="on">Apply</button><button id="eclose">Close</button><span style="color:var(--mu);font-size:12px">Each colour: when an ant stands on it, turn then move. The cell then steps to the next colour.</span></div>';
    el.innerHTML = h;
  };
  el.onchange = e => {
    const t = e.target as HTMLSelectElement, d = t.dataset;
    if (t.id === 'en') { const n = +t.value + 1; while (es.ents.length < n) es.ents.push(es.ents[0].map(r => r.slice() as Rule)); es.ents.length = n }
    else if (t.id === 'ec') { const n = +t.value + 2; es.ents.forEach(en => { while (en.length < n) en.push([2, 1]); en.length = n }); es.nc = n }
    else if (d.k === 't') es.ents[+d.e!][+d.c!][0] = +t.value;
    else if (d.k === 'd') es.ents[+d.e!][+d.c!][1] = +t.value + 1;
    else return;
    render();
  };
  el.onclick = e => { if ((e.target as HTMLElement).id === 'eapply') apply(encode(es)) };
  render();
}

/** Rule for ant e, colour c of s, wrapping around when s has fewer ants or colours. */
const rule = (s: Spec, e: number, c: number) => { const en = s.ents[e % s.ents.length]; return en[c % en.length] };

/** Grid locks. Counts decide the shape of the result; missing rules wrap around the other spec's rules. */
function lock(base: string, cand: string, genes: string[]) {
  const a = decode(base), b = decode(cand), L = (g: string) => genes.includes(g);
  const nc = L('Colours') ? a.nc : b.nc, ne = L('Ants') ? a.ents.length : b.ents.length;
  const ents = Array.from({ length: ne }, (_, e) => Array.from({ length: nc }, (_, c): Rule => {
    const ra = rule(a, e, c), rb = rule(b, e, c); return [L('Turns') ? ra[0] : rb[0], L('Strides') ? ra[1] : rb[1]];
  }));
  return encode({ nc, ents });
}

/** s resized to ne ants × nc colours, reusing its rules in order. */
const resize = (s: Spec, ne: number, nc: number): Spec => ({ nc, ents: Array.from({ length: ne }, (_, e) => Array.from({ length: nc }, (_, c) => rule(s, e, c).slice() as Rule)) });

/** Free turn and/or stride axes over every rule slot of s: turns step through the mode's allowed turns, strides 1-4. */
function rulesSpace(s: Spec, T: boolean, St: boolean): Space {
  const A = ALLOWED[mode], slots: { e: number; c: number; k: 0 | 1 }[] = [], axes: Axis[] = [];
  s.ents.forEach((en, e) => en.forEach((r, c) => {
    // With both free, group by kind: turns along x, strides along y (a row is every turn combination).
    const both = T && St;
    if (T) { slots.push({ e, c, k: 0 }); axes.push({ n: A.length, home: Math.max(0, A.indexOf(SNAP[mode][r[0]])), dim: both ? 'x' : undefined }) }
    if (St) { slots.push({ e, c, k: 1 }); axes.push({ n: 4, home: r[1] - 1, dim: both ? 'y' : undefined }) }
  }));
  return { axes, at: v => { const t = structuredClone(s); slots.forEach((sl, i) => { t.ents[sl.e][sl.c][sl.k] = sl.k ? v[i] + 1 : A[v[i]] }); return encode(t) } };
}

/** Every lock combination is a finite map:
    - rules locked, counts free: ant count (1-4) and/or colour count (2-8) axes, rules reused in order;
    - otherwise one band per free count combination (ants ascending, then colours), each the turn/stride axes of its rule slots. */
function space(ref: string, locked: string[]): Space | Bands {
  const L = (g: string) => locked.includes(g), s = decode(ref), fe = !L('Ants'), fc = !L('Colours'), T = !L('Turns'), St = !L('Strides');
  if (!T && !St) {
    const axes: Axis[] = [];
    if (fe) axes.push({ n: 4, home: s.ents.length - 1 });
    if (fc) axes.push({ n: 7, home: s.nc - 2 });
    return { axes, at: v => encode(resize(s, fe ? v[0] + 1 : s.ents.length, fc ? v[fe ? 1 : 0] + 2 : s.nc)) };
  }
  const nes = fe ? [1, 2, 3, 4] : [s.ents.length], ncs = fc ? [2, 3, 4, 5, 6, 7, 8] : [s.nc], bands: Space[] = []; let home = 0;
  for (const ne of nes) for (const nc of ncs) { if (ne === s.ents.length && nc === s.nc) home = bands.length; bands.push(rulesSpace(resize(s, ne, nc), T, St)) }
  return bands.length === 1 ? bands[0] : { bands, home };
}

export const ants: WorldType<Ants> = {
  N: 256, tn: 64, sp: 3,
  pre: Object.fromEntries(Object.entries(PRESETS).map(([k, v]) => [k, encode(v)])),
  make: (d, n) => new Ants(d, n), rand: r => encode(rSpec(r)), mut: (d, r) => encode(mutate(decode(d), r)),
  valid: d => /^ant:([0-9a-f]{2})+$/i.test(d), edit,
  genes: ['Ants', 'Colours', 'Turns', 'Strides'], lock, space,
  inf: { z: 2, cover: true, zmin: .1, zmax: 60, make: (d, n) => new InfAnts(d, n) },
  modes: { options: MODES, title: 'Turn directions', get: () => mode, set: i => { mode = i }, of: d => modeOf(decode(d)), fit },
};
