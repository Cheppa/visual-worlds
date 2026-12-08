/* UI wiring: toolbar and controls, tabs, the editor host and the favourites panel. */
import { $ } from './lib/dom';
import { look } from './lib/color';
import { setCalm, setPageMode, setWorldSize } from './settings';
import { cams, clearTiles, fitCam, grid, on, resetGrid, S, WORLD_SIZES } from './engine';
import { adoptMode, currentDNA, dhtml, focusDNA, lockRef, onSpeed, openWorld, pageDNA, renderHint, renderLocks, renderStatus, setMode, showDNA, updFav } from './controller';
import type { World } from './types';
import { favs } from './favourites';
import { validDNA } from './worlds';

const flashBad = (el: HTMLElement) => { el.style.borderColor = '#e5484d'; setTimeout(() => el.style.borderColor = '', 700) };

export function initUI() {
  /* Grid taps */
  on.select = showDNA;
  on.open = d => { openWorld(d); setMode('w') };
  on.space = renderHint;

  /* DNA box */
  const go = () => { const v = $<HTMLInputElement>('dna').value.trim().toLowerCase(); if (!validDNA(v)) return flashBad($('dna')); openWorld(v); setMode('w') };
  $('go').onclick = go; $('dna').onkeydown = e => { if (e.key === 'Enter') go() };

  /* Controls */
  $<HTMLSelectElement>('ps').onchange = e => { const s = e.target as HTMLSelectElement, d = S.T.pre[s.value]; s.value = ''; if (!d) return; if (S.mode === 'w') openWorld(d); else { adoptMode(d); resetGrid(d) } };
  $('pp').onclick = () => { S.paused = !S.paused; $('pp').textContent = S.paused ? '▶' : '⏸' };
  // Reset, 🎲 and Mutate keep the camera; ⌂ resets it.
  $('rs').onclick = () => { if (S.mode === 'w') openWorld(S.world.dna, true); else { clearTiles(); showDNA(S.world.dna) } };
  $('rn').onclick = () => { if (S.mode === 'w') openWorld(S.T.rand(Math.random, S.world.dna), true); else { grid.seed = (Math.random() * 1e9) | 0; resetGrid(null, true) } };
  $('mu').onclick = () => resetGrid(focusDNA(), true);
  $('fc').onclick = fitCam;
  $('mw').onclick = () => setMode('w'); $('mg').onclick = () => setMode('g');
  $('sp').oninput = onSpeed;
  // Infinite fractal/formula worlds carry the same view fields (view, N, k, it, ...) that dive() reads.
  $('dive').onclick = () => { if (S.T.dive) openWorld(S.T.dive(S.world as World, cams.w, S.W, S.H)) };
  document.querySelectorAll<HTMLElement>('#tabs button').forEach(b => b.onclick = () => { const p = b.dataset.p!; if (p === S.page) return; openWorld(pageDNA(p)); setMode(S.mode) });

  /* Grid locks: toggling one re-generates the tiles around the current focus (selected tile, Mutate source, or world).
     If the free genes form a finite space the grid becomes an ordered map of it, centred on that reference. */
  const regrid = () => { clearTiles(); grid.space = undefined; renderLocks(); showDNA(S.world.dna) };
  /** Locked seed: editable; every tile gets it. */
  const reseed = (v: number) => {
    const sd = S.T.seed; if (!sd) return; v = Math.max(0, Math.min(sd.max, v | 0));
    grid.ref = sd.set(lockRef(), v); if (grid.src) grid.src = sd.set(grid.src, v); regrid();
  };
  $('locks').onchange = e => { if ((e.target as HTMLElement).id === 'lseed') reseed(parseInt((e.target as HTMLInputElement).value) || 0) };
  $('locks').onclick = e => {
    if ((e.target as HTMLElement).id === 'lreseed') return reseed(Math.random() * ((S.T.seed?.max ?? 0) + 1));
    const k = (e.target as HTMLElement).dataset.lock; if (!k) return;
    const cur = grid.locks[S.page] || [], ref = grid.src ?? focusDNA();
    grid.locks[S.page] = cur.includes(k) ? cur.filter(x => x !== k) : [...cur, k];
    grid.ref = ref; regrid();
  };

  /* Generation mode (Ants: 2/4/8 directions): snap the world, the grid source and the lock reference into it, regenerate the grid */
  $<HTMLSelectElement>('md').onchange = e => {
    const m = S.T.modes; if (!m) return; setPageMode(S.page, +(e.target as HTMLSelectElement).value);
    const d = m.fit(S.world.dna); if (d !== S.world.dna) openWorld(d, true);
    if (grid.src) grid.src = m.fit(grid.src); if (grid.ref) grid.ref = m.fit(grid.ref);
    regrid();
  };

  /* World size: rebuild the open world at the new size (grid tiles keep theirs) */
  const ws = $<HTMLSelectElement>('ws');
  ws.innerHTML = WORLD_SIZES.map((z, i) => `<option value="${i}"${i === S.size ? ' selected' : ''}>${z.label}</option>`).join('');
  ws.onchange = () => { setWorldSize(+ws.value); openWorld(S.world.dna) };
  setInterval(renderStatus, 300);

  /* Disco toggle: rebuild the world and grid tiles so their palettes pick up the new mode (camera kept) */
  const dc = $('dc');
  dc.classList.toggle('on', !look.calm);
  dc.onclick = () => {
    setCalm(!look.calm); dc.classList.toggle('on', !look.calm);
    openWorld(S.world.dna, true);
    clearTiles(); showDNA(focusDNA());
  };

  /* Editor host: the world type builds its editor in #ed and calls back with new DNA */
  const ed = $('ed');
  $('cfg').onclick = () => {
    if (!S.T.edit) return;
    S.T.edit(focusDNA(), ed, n => { if (!validDNA(n)) return false; ed.hidden = true; if (S.mode === 'g') resetGrid(n, true); else openWorld(n, true); return true });
    ed.hidden = false;
  };
  ed.addEventListener('click', e => { if ((e.target as HTMLElement).id === 'eclose') ed.hidden = true });

  /* Favourites */
  const fp = $('fp');
  const renderFp = () => {
    const list = favs.all();
    fp.innerHTML = '<div class="row"><b>Favourites</b><span style="flex:1"></span><button id="fclose">Close</button></div>' + (list.length
      ? list.map((d, i) => `<div class="card"><div style="font:12px ui-monospace,monospace;word-break:break-all">${dhtml(d)}</div><div class="row"><button data-o="${i}" class="on">Open</button><button data-g="${i}">Use in grid</button><button data-x="${i}">Remove</button></div></div>`).join('')
      : '<p style="color:var(--mu)">Nothing saved yet. Tap ☆ to save the current DNA.</p>');
  };
  $('fv').onclick = () => { favs.toggle(currentDNA()); updFav() };
  $('fl').onclick = () => { renderFp(); fp.hidden = false };
  fp.onclick = e => {
    const el = e.target as HTMLElement, t = el.dataset;
    if (el.id === 'fclose') fp.hidden = true;
    else if (t.o !== undefined) { const d = favs.all()[+t.o]; if (!validDNA(d)) return; openWorld(d); setMode('w'); fp.hidden = true }
    else if (t.g !== undefined) { const d = favs.all()[+t.g]; if (!validDNA(d)) return; openWorld(d); resetGrid(d); setMode('g'); fp.hidden = true }
    else if (t.x !== undefined) { favs.removeAt(+t.x); updFav(); renderFp() }
  };
}
