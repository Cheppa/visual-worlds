/* Controller: which page and world are open, which view mode is active, and the DNA readout. */
import { $, esc } from './lib/dom';
import { look } from './lib/color';
import { cams, fitW, grid, resetGrid, S, worldN } from './engine';
import { favs } from './favourites';
import { TYPES } from './worlds';
import { setPageMode } from './settings';

const lastDNA: Record<string, string> = {};
let curDNA = '';

/** DNA as coloured HTML: by the type's own dhtml, or coloured per byte. Plain in calm mode. */
export function dhtml(d: string) {
  const Y = TYPES[d.slice(0, 3)], h = d.slice(4);
  if (look.calm) return `<span style="color:var(--mu)">${esc(d.slice(0, 4))}</span>${esc(h)}`;
  const body = Y?.dhtml ? Y.dhtml(d) : h.match(/../g)?.map(x => { const b = parseInt(x, 16) || 0; return `<span style="color:hsl(${(b & 7) * 45},75%,${62 - ((b >> 3) & 3) * 8}%)">${esc(x)}</span>` }).join('') || esc(h);
  return `<span style="color:var(--mu)">${esc(d.slice(0, 4))}</span>${body}`;
}

export const currentDNA = () => curDNA;
export function updFav() { $('fv').textContent = favs.has(curDNA) ? '★' : '☆'; $('fl').textContent = '★ ' + favs.all().length }
export function showDNA(d: string) { $<HTMLInputElement>('dna').value = d; curDNA = d; updFav(); $('dv').innerHTML = dhtml(d) }

/** The DNA the controls act on: the selected grid tile in Grid view, else the open world. */
export const focusDNA = () => S.mode === 'g' && grid.sel ? grid.sel.dna : S.world.dna;

/** Last DNA opened on page p, or its first preset. */
export const pageDNA = (p: string) => lastDNA[p] || Object.values(TYPES[p].pre)[0];

function setPage(p: string) {
  if (!TYPES[p] || p === S.page) return; const T = S.T = TYPES[p]; S.page = p; resetGrid(null);
  $('ps').innerHTML = '<option value="">Presets…</option>' + Object.keys(T.pre).map(k => `<option>${esc(k)}</option>`).join('');
  renderMode();
  $('cfg').style.display = T.edit ? '' : 'none'; $('dive').style.display = S.mode === 'w' && T.dive ? '' : 'none';
  $<HTMLInputElement>('sp').value = String(T.sp); onSpeed(); $('sp').parentElement!.style.display = T.nosp ? 'none' : ''; $('pp').style.display = T.nosp ? 'none' : '';
  document.querySelectorAll<HTMLElement>('#tabs button').forEach(b => b.classList.toggle('on', b.dataset.p === p));
  renderLocks();
}

/** Generation-mode selector (Ants: turn directions); hidden for pages without modes. */
export function renderMode() {
  const m = S.T.modes, el = $<HTMLSelectElement>('md'); el.style.display = m ? '' : 'none'; if (!m) return;
  el.title = m.title; el.innerHTML = m.options.map((o, i) => `<option value="${i}"${i === m.get() ? ' selected' : ''}>${esc(o)}</option>`).join('');
}
/** Widen the page's mode if dna needs more than the current one (opening an 8-direction ant switches to 8). */
export function adoptMode(d: string) { const m = TYPES[d.slice(0, 3)]?.modes; if (m && m.of(d) > m.get()) { setPageMode(d.slice(0, 3), m.of(d)); renderMode() } }

/** Open DNA as the world (switching page if needed). Does not change the view mode. */
export function openWorld(d: string) { setPage(d.slice(0, 3)); adoptMode(d); S.world = S.T.make(d, worldN()); lastDNA[S.page] = d; showDNA(d); S.acc = 0; cams.w = fitW() }

export function setMode(m: 'w' | 'g') {
  const T = S.T; S.mode = m; $('ws').style.display = m === 'w' ? '' : 'none'; $('mw').classList.toggle('on', m === 'w'); $('mg').classList.toggle('on', m === 'g'); $('mu').style.display = m === 'g' ? '' : 'none'; $('dive').style.display = m === 'w' && T.dive ? '' : 'none';
  renderHint();
  renderLocks(); showDNA(focusDNA());
}

const SUP = '⁰¹²³⁴⁵⁶⁷⁸⁹';
/** Exact below a million, else ≈ mantissa × 10ⁿ. */
const fmt = (n: bigint) => { if (n < 1000000n) return Number(n).toLocaleString('en'); const s = n.toString(); return `≈${s[0]}.${s[1]} × 10${[...String(s.length - 1)].map(d => SUP[+d]).join('')}` };
/** "8 × 8 = 64 worlds" or "4 bands · 340 worlds" for a grid map. */
export const mapSize = (L: { w: bigint; h: bigint; count: bigint; bands: number }) =>
  (L.bands > 1 ? `${L.bands} bands · ` : `${fmt(L.w)} × ${fmt(L.h)} = `) + fmt(L.count) + (L.count === 1n ? ' world' : ' worlds');
/** The hint line; in Grid view with locks it leads with the map's size. */
export function renderHint() {
  const T = S.T, L = grid.space;
  $('hint').textContent = S.mode === 'g'
    ? (L ? '🔒 ' + mapSize(L) + ' · ' : '') + 'Drag to pan · pinch or wheel to zoom · tap a tile to select, tap again to open'
    : 'Drag to pan · pinch or wheel to zoom' + (T.dive ? ' · Dive re-renders what you see at full detail' : '');
}

/** Lock chips: shown in Grid view for types with lockable genes. */
export function renderLocks() {
  const el = $('locks'), g = S.T.genes, on = grid.locks[S.page] || [];
  el.hidden = S.mode !== 'g' || !g?.length || !S.T.lock;
  if (el.hidden) return;
  el.innerHTML = '<span class="lbl" title="Locked features stay the same in every tile; the rest vary">🔒 Lock</span>'
    + g!.map(k => `<button data-lock="${esc(k)}" class="${on.includes(k) ? 'on' : ''}">${esc(k)}</button>`).join('')
    + (S.T.seed && on.includes('Seed') ? `<span class="lbl">seed</span><input id="lseed" type="text" inputmode="numeric" value="${S.T.seed.get(lockRef())}"><button id="lreseed" title="New random seed for every tile">🎲</button>` : '');
}

/** The DNA locked genes are copied from (falls back to the Mutate source or the open world). */
export const lockRef = () => grid.ref && grid.ref.slice(0, 3) === S.page ? grid.ref : grid.src ?? S.world.dna;

export function onSpeed() { const sps = S.sps = Math.pow(10, +$<HTMLInputElement>('sp').value); $('sl').textContent = sps >= 1000 ? (sps / 1000).toFixed(sps >= 1e4 ? 0 : 1) + 'k/s' : Math.round(sps) + '/s' }
