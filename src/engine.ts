/* Engine: render loop, cameras, the endless tile grid, and pan/zoom/tap input. Knows worlds only through the World/WorldType contracts. */
import { $ } from './lib/dom';
import { cl, hash, mulberry } from './lib/math';
import { TYPES } from './worlds';
import { isInf, type AnyWorld, type Cam, type InfWorld, type Patch, type World, type WorldType } from './types';
import { BG, css } from './lib/color';
import { CS } from './worlds/inf';
import { layout, type Layout } from './layout';
import { Atlas } from './atlas';

/** Grid tile pitch and drawn tile size, in grid units. */
export const P = 72, TS = 64;

/** Mutable app state shared by engine and UI. `world`, `T` and `page` are set by openWorld() before the first frame. */
export const S = {
  mode: 'w' as 'w' | 'g',
  paused: false,
  /** Steps per second and the fractional-step accumulator. */
  sps: 1000, acc: 0,
  world: null as unknown as AnyWorld,
  T: TYPES.ant as WorldType,
  page: '',
  /** Stage size in CSS pixels and device pixel ratio. */
  W: 300, H: 300, dpr: 1,
  /** World size preset (index into WORLD_SIZES); grid tiles are unaffected. */
  size: 0,
  /** Why the open world isn't infinite although the Infinite size is chosen ('' otherwise). */
  infWhy: '',
};

/** World size presets: multiples of each page's base size (its `N`). k = 0 is Infinite (WorldType.inf). */
export const WORLD_SIZES = [{ label: 'Small', k: 1 }, { label: 'Medium', k: 2 }, { label: 'Large', k: 3 }, { label: 'Infinite', k: 0 }];
export const infSize = () => WORLD_SIZES[S.size].k === 0;
/** Size of a finite open world for type T at the current preset (Infinite falls back to Large). */
export const worldN = (T: WorldType = S.T) => T.N * (WORLD_SIZES[S.size].k || 3);
/** Height of the control panel over the bottom of the stage, plus a margin. */
const ctlH = () => $('ctl').offsetHeight + 6;

/** Build the open world for DNA d of the current type at the current size. Infinite worlds get a starting area N sized
    from the viewport: covering it at the type's starting zoom (sims), or its shorter side above the panel (planes). */
export function makeWorld(d: string): AnyWorld {
  const T = S.T; S.infWhy = '';
  if (infSize()) {
    const I = T.inf, ch = ctlH();
    if (I) { const N = I.cover ? Math.ceil(Math.max(S.W, S.H + ch) / I.z) : Math.max(64, Math.round(Math.min(S.W, S.H - ch) * .95)), w = I.make(d, N); if (w) return w }
    S.infWhy = I?.why ?? 'not available on this page';
  }
  return T.make(d, worldN());
}

export const grid = {
  seed: (Math.random() * 1e9) | 0, src: null as string | null, cache: new Map<string, World>(), sel: null as World | null, rot: 0,
  /** Locked genes per page, and the DNA they are copied from (kept across 🎲; set by Mutate, presets, editors and lock changes). */
  locks: {} as Record<string, string[]>, ref: null as string | null,
  /** Enumerated layout when the locks leave a finite space (null: random tiles; undefined: not computed since the last reset). */
  space: undefined as Layout | null | undefined,
  /** Centre the camera on the map's home tile when the layout is next computed (false after a camera-keeping reset). */
  fit: true,
};

/** The current layout, computed on first use after a reset (when the world for this page exists). Centres the camera on the reference. */
function gridLayout() {
  if (grid.space !== undefined) return grid.space;
  const lk = grid.locks[S.page]; grid.space = null; queueMicrotask(() => on.space(grid.space ?? null));
  if (lk?.length && S.T.space) {
    if (!grid.ref || grid.ref.slice(0, 3) !== S.page) grid.ref = grid.src ?? S.world.dna;
    const sp = S.T.space(grid.ref, lk);
    // Map coordinates are relative to the home tile (0,0): centre the camera there.
    if (sp) { grid.space = layout(sp); if (grid.fit) cams.g = fitMap() }
  }
  grid.fit = true;
  return grid.space;
}
export const cams: Record<'w' | 'g', Cam> = { w: { x: 128, y: 128, z: 2 }, g: { x: 2.5 * P, y: 2.5 * P, z: 1.2 } };
export const cam = () => cams[S.mode];

/** Grid tap callbacks, wired up by the UI. */
export const on = { select: (_d: string) => {}, open: (_d: string) => {}, space: (_L: Layout | null) => {} };

const cv = $<HTMLCanvasElement>('cv'), ctx = cv.getContext('2d')!;

const fitG = (): Cam => ({ x: 2.5 * P, y: 2.5 * P, z: Math.max(.6, S.W / (5 * P)) });
/** Map coordinates are relative to the home tile (0,0): centre on it. */
const fitMap = (): Cam => ({ x: TS / 2, y: TS / 2, z: Math.max(.6, S.W / (5 * P)) });
/** Reset the current view's camera (the ⌂ button): fit the world, or the grid / map home. */
export function fitCam() { if (S.mode === 'w') cams.w = fitW(); else cams.g = grid.space ? fitMap() : fitG() }
/** Camera that fits the world above the control panel. */
export const fitW = (): Cam => {
  const w = S.world, N = w.N, ch = ctlH();
  if (isInf(w)) { const z = S.T.inf?.cover ? S.T.inf.z : 1; return { x: N / 2, y: N / 2 + ch / 2 / z, z } }
  const z = Math.min(S.W, S.H - ch) / N * .95; return { x: N / 2, y: N / 2 + ch / 2 / z, z };
};
/** Zoom limits for the open world. Infinite sims also keep the visible chunk count (and so the drawing per frame) bounded. */
function zoomLimits(): [number, number] {
  const w = S.world, { W, H } = S;
  if (isInf(w)) { const I = S.T.inf!; return [Math.max(I.zmin, I.cover ? Math.sqrt(W * H / MAX_VIS_CHUNKS) / CS : 0), I.zmax] }
  return [Math.min(.5, Math.min(W, H) / w.N * .8), 60];
}
/** Most chunks an infinite sim may have on screen at the lowest zoom. */
const MAX_VIS_CHUNKS = 1200;

/* ---- Tile storage: every cached tile holds an atlas slot; eviction frees both ---- */
const atlas = new Atlas(), slot = new Map<World, number>();
/** Cached tiles at most (sim memory); the atlas may allow fewer for large tiles. */
const MAX_TILES = 900;
/** Tiles drawn last frame, and tiles gathered so far this frame: never evicted. */
let onScreen = new Set<World>(); const gathered = new Set<World>();
/** For tests: cached tiles, slots held, and how many tiles the atlas can hold. */
export const tileStats = () => ({ tiles: grid.cache.size, slots: slot.size, capacity: atlas.capacity });
/** For tests: flush every cached tile into its slot, then read each slot back and count tiles whose pixels differ. */
export function atlasCheck() {
  const n = S.T.tn, c = document.createElement('canvas'); c.width = c.height = n; const cx = c.getContext('2d', { willReadFrequently: true })!; cx.imageSmoothingEnabled = false;
  let bad = 0;
  for (const t of grid.cache.values()) {
    const id = slot.get(t)!; if (t.flush()) atlas.put(id, t.img);
    cx.clearRect(0, 0, n, n); atlas.draw(cx, id, 0, 0, n);
    const a = new Uint32Array(cx.getImageData(0, 0, n, n).data.buffer), b = new Uint32Array(t.img.data.buffer);
    if (a.some((v, i) => v !== b[i])) bad++;
  }
  return { tiles: grid.cache.size, bad };
}
/** Drop every cached tile and its slot (page change, regenerate). */
export function clearTiles() { grid.cache.clear(); slot.clear(); atlas.reset(S.T.tn); grid.sel = null }
/** Evict the oldest off-screen, unselected tiles until at most `keep` remain. */
function evict(keep: number) {
  for (const [k, t] of grid.cache) {
    if (grid.cache.size <= keep) break;
    if (onScreen.has(t) || gathered.has(t) || t === grid.sel) continue;
    grid.cache.delete(k); const id = slot.get(t); if (id !== undefined) { atlas.release(id); slot.delete(t) }
  }
}

/* ---- Grid: tiles built lazily, seeded per cell; (0,0) is the source itself when mutating ---- */
function getTile(i: number, j: number, budget: { n: number }) {
  const k = i + ',' + j; let t = grid.cache.get(k); if (t) return t;
  const T = S.T, L = gridLayout(); let s: string;
  if (L) { const d = L.at(i, j); if (!d) return null; if (budget.n <= 0) return null; s = d }
  else {
    if (budget.n <= 0) return null;
    if (!grid.ref || grid.ref.slice(0, 3) !== S.page) grid.ref = grid.src ?? S.world.dna;
    // Random tiles get the reference as base, so a type can keep what isn't random (Life's start).
    const r = mulberry(hash(grid.seed + ':' + k)); s = grid.src ? (i === 0 && j === 0 ? grid.src : T.mut(grid.src, r)) : T.rand(r, grid.ref);
    const lk = grid.locks[S.page];
    if (lk?.length && T.lock && s !== grid.src) { // locks that can't be enumerated: random tiles with the locked genes copied in
      const l = T.lock(grid.ref, s, lk); if (T.valid(l)) s = l;
    }
  }
  let id = atlas.alloc(); if (id === null) { evict(Math.max(0, grid.cache.size - 64)); id = atlas.alloc(); if (id === null) return null }
  budget.n--; t = T.make(s, T.tn); grid.cache.set(k, t); slot.set(t, id); return t;
}
/** Rebuild the grid: random worlds when src is null, otherwise mutations of src (which also becomes the lock reference).
    keepCam leaves the camera where it is (🎲, Mutate, editor); otherwise it is fitted to the new grid. */
export function resetGrid(src: string | null, keepCam = false) { grid.src = src; if (src) grid.ref = src; clearTiles(); grid.space = undefined; grid.fit = !keepCam; if (!keepCam) cams.g = fitG() }

/* ---- Frame loop: step accumulator; grid tiles stepped in rotating order within a time budget ---- */
/** ms per frame for creating, stepping and flushing grid tiles; leaves room for drawing within a 60 Hz frame. */
const STEP_BUDGET = 11;
let last = 0;
/** The open world's canvas (worlds own none), and which world it currently holds. */
const wcv = document.createElement('canvas'), wcx = wcv.getContext('2d')!; let wShown: World | null = null;
export function frame(t: number) {
  requestAnimationFrame(frame); const dt = Math.min(.1, (t - last) / 1000 || 0); last = t; let n = 0;
  if (!S.paused) { S.acc += S.sps * dt; n = Math.floor(S.acc); S.acc -= n }
  const { W, H } = S, c = cam();
  if (S.mode === 'g' && grid.space) clampToMap(c, grid.space);
  ctx.setTransform(S.dpr, 0, 0, S.dpr, 0, 0); ctx.clearRect(0, 0, W, H);
  ctx.translate(W / 2, H / 2); ctx.scale(c.z, c.z); ctx.translate(-c.x, -c.y); ctx.imageSmoothingEnabled = c.z < 1;
  if (S.mode === 'w') {
    const w = S.world;
    if (isInf(w)) { drawInf(w, c, n); return }
    w.step(Math.min(n, 5000));
    const fresh = w !== wShown; if (fresh) { wcv.width = wcv.height = w.N; wShown = w }
    if (w.flush() || fresh) wcx.putImageData(w.img, 0, 0); ctx.drawImage(wcv, 0, 0, w.N, w.N);
    if (w.ents) { ctx.fillStyle = '#fff'; for (const e of w.ents) ctx.fillRect(e.x, e.y, 1, 1) }
    return;
  }
  const x0 = Math.floor((c.x - W / 2 / c.z) / P), x1 = Math.floor((c.x + W / 2 / c.z) / P), y0 = Math.floor((c.y - H / 2 / c.z) / P), y1 = Math.floor((c.y + H / 2 / c.z) / P);
  const vis: [number, number, World][] = [], bud = { n: S.T.tb || 40 }, t0 = performance.now();
  gathered.clear();
  for (let j = y0; j <= y1; j++) for (let i = x0; i <= x1; i++) { const tile = getTile(i, j, bud); if (tile) { vis.push([i, j, tile]); gathered.add(tile) } }
  const per = Math.min(n, Math.floor(40000 / Math.max(1, vis.length)));
  const L = vis.length, o0 = (++grid.rot) % Math.max(1, L);
  for (let q = 0; q < L; q++) { const tile = vis[(q + o0) % L][2]; if (performance.now() - t0 > STEP_BUDGET) break; if (per > 0) tile.step(per); if (tile.flush()) atlas.put(slot.get(tile)!, tile.img) }
  for (const [i, j, tile] of vis) {
    atlas.draw(ctx, slot.get(tile)!, i * P, j * P, TS);
    if (tile === grid.sel) { ctx.strokeStyle = '#fff'; ctx.lineWidth = 2 / c.z; ctx.strokeRect(i * P - 1 / c.z, j * P - 1 / c.z, TS + 2 / c.z, TS + 2 / c.z) }
  }
  onScreen = new Set(gathered);
  if (grid.cache.size > MAX_TILES) evict(MAX_TILES - 300);
}

/* ---- Infinite worlds: the world fills the stage; each patch gets a cached canvas, repainted when its version changes ---- */
/** Canvas memory for patches (evicting least recently drawn past it), and ms per frame for repainting patches. */
const PATCH_BYTES = 96 << 20, PAINT_BUDGET = 6, BG_CSS = css(BG);
const pcache = new Map<string, { cv: HTMLCanvasElement; cx: CanvasRenderingContext2D; v: number; used: number }>();
let pframe = 0, pbytes = 0, pWorld: InfWorld | null = null;
/** Reusable ImageData per patch size. */
const scratch = new Map<string, ImageData>();
function scratchImg(w: number, h: number) {
  const k = w + 'x' + h; let im = scratch.get(k);
  if (!im) { if (scratch.size > 8) scratch.clear(); im = new ImageData(w, h); scratch.set(k, im) }
  return im;
}
const dropCanvas = (cv: HTMLCanvasElement) => { pbytes -= cv.width * cv.height * 4; cv.width = cv.height = 0 };
function clearPatches() { for (const e of pcache.values()) dropCanvas(e.cv); pcache.clear() }
/** The canvas for patch p, repainted if stale and the paint budget allows (a stale canvas is still drawn); null if none yet. */
function patchCanvas(p: Patch, t0: number) {
  let e = pcache.get(p.key);
  if (e && (e.v === p.v || performance.now() - t0 > PAINT_BUDGET)) { e.used = pframe; return e.cv }
  if (!e) {
    if (performance.now() - t0 > PAINT_BUDGET) return null;
    const cv = document.createElement('canvas'); cv.width = cv.height = 0; e = { cv, cx: cv.getContext('2d')!, v: -1, used: pframe }; pcache.set(p.key, e);
  }
  if (e.cv.width !== p.pw || e.cv.height !== p.ph) { pbytes -= e.cv.width * e.cv.height * 4; e.cv.width = p.pw; e.cv.height = p.ph; pbytes += p.pw * p.ph * 4 }
  const img = scratchImg(p.pw, p.ph); p.paint(img); e.cx.putImageData(img, 0, 0); e.v = p.v; e.used = pframe;
  return e.cv;
}
function evictPatches() {
  const old = [...pcache].filter(([, e]) => e.used !== pframe).sort((a, b) => a[1].used - b[1].used);
  for (const [k, e] of old) { if (pbytes <= PATCH_BYTES * .75) break; dropCanvas(e.cv); pcache.delete(k) }
}
/** For tests: patch canvases cached and their bytes. */
export const patchStats = () => ({ patches: pcache.size, bytes: pbytes });
/** Step and draw an infinite world over the whole stage. Patch rects snap to device pixels so neighbours meet exactly. */
function drawInf(w: InfWorld, c: Cam, n: number) {
  if (w !== pWorld) { clearPatches(); pWorld = w }
  w.step(Math.min(n, 5000));
  const { W, H, dpr } = S, z = c.z * dpr, ox = cv.width / 2 - c.x * z, oy = cv.height / 2 - c.y * z;
  ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.fillStyle = BG_CSS; ctx.fillRect(0, 0, cv.width, cv.height);
  const ps = w.patches({ x0: c.x - W / 2 / c.z, y0: c.y - H / 2 / c.z, x1: c.x + W / 2 / c.z, y1: c.y + H / 2 / c.z }, z), t0 = performance.now(); pframe++;
  for (const p of ps) {
    const pc = patchCanvas(p, t0); if (!pc) continue;
    const X0 = Math.round(ox + p.x * z), X1 = Math.round(ox + (p.x + p.w) * z), Y0 = Math.round(oy + p.y * z), Y1 = Math.round(oy + (p.y + p.h) * z);
    if (X1 <= X0 || Y1 <= Y0) continue;
    // Cells stay crisp when enlarged; plane tiles (rendered near screen resolution) and shrunk cells are smoothed.
    ctx.imageSmoothingEnabled = p.key[0] !== 'c' || X1 - X0 < p.pw; ctx.drawImage(pc, X0, Y0, X1 - X0, Y1 - Y0);
  }
  if (w.ents) { ctx.setTransform(z, 0, 0, z, ox, oy); ctx.fillStyle = '#fff'; for (const e of w.ents) ctx.fillRect(e.x, e.y, 1, 1) }
  if (pbytes > PATCH_BYTES) evictPatches();
}

/** Keep the grid camera's centre over the map, so its edges can come to mid-screen but no further. */
function clampToMap(c: Cam, L: Layout) {
  const x0 = -Number(L.home[0]) * P, y0 = -Number(L.home[1]) * P;
  c.x = cl(c.x, x0, x0 + Number(L.w) * P - (P - TS)); c.y = cl(c.y, y0, y0 + Number(L.h) * P - (P - TS));
}

/* ---- Pan / zoom (mouse, wheel, touch pinch) ---- */
export function zoomAt(sx: number, sy: number, f: number) {
  const c = cam(), { W, H } = S, [lo, hi] = S.mode === 'g' ? [.3, 60] : zoomLimits(), wx = c.x + (sx - W / 2) / c.z, wy = c.y + (sy - H / 2) / c.z;
  c.z = cl(c.z * f, lo, hi); c.x = wx - (sx - W / 2) / c.z; c.y = wy - (sy - H / 2) / c.z;
}
const ptrs = new Map<number, { x: number; y: number }>();
/** Current gesture: start time and accumulated movement (a tap is short and still). */
let gest = { t: 0, mv: 0 };
cv.onpointerdown = e => { cv.setPointerCapture(e.pointerId); ptrs.set(e.pointerId, { x: e.offsetX, y: e.offsetY }); if (ptrs.size === 1) gest = { t: performance.now(), mv: 0 }; else gest.mv = 99 };
cv.onpointermove = e => {
  const p = ptrs.get(e.pointerId); if (!p) return; const c = cam();
  if (ptrs.size === 1) { c.x -= (e.offsetX - p.x) / c.z; c.y -= (e.offsetY - p.y) / c.z; gest.mv += Math.abs(e.offsetX - p.x) + Math.abs(e.offsetY - p.y) }
  else {
    const q = [...ptrs.entries()].find(([id]) => id !== e.pointerId)![1];
    const od = Math.hypot(p.x - q.x, p.y - q.y), mx0 = (p.x + q.x) / 2, my0 = (p.y + q.y) / 2, nd = Math.hypot(e.offsetX - q.x, e.offsetY - q.y), mx = (e.offsetX + q.x) / 2, my = (e.offsetY + q.y) / 2;
    c.x -= (mx - mx0) / c.z; c.y -= (my - my0) / c.z; zoomAt(mx, my, nd / Math.max(od, 1));
  }
  p.x = e.offsetX; p.y = e.offsetY;
};
cv.onpointerup = e => { if (ptrs.size === 1 && gest.mv < 8 && performance.now() - gest.t < 500) tap(e.offsetX, e.offsetY); ptrs.delete(e.pointerId) };
cv.onpointercancel = e => ptrs.delete(e.pointerId);
cv.addEventListener('wheel', e => { e.preventDefault(); zoomAt(e.offsetX, e.offsetY, Math.exp(-e.deltaY * .0015)) }, { passive: false });
document.addEventListener('gesturestart', e => e.preventDefault());

/** Tap a grid tile: the first tap selects it, a second tap opens it. */
function tap(sx: number, sy: number) {
  if (S.mode !== 'g') return; const c = cam(), wx = c.x + (sx - S.W / 2) / c.z, wy = c.y + (sy - S.H / 2) / c.z, i = Math.floor(wx / P), j = Math.floor(wy / P);
  if (wx - i * P > TS || wy - j * P > TS) return; const t = grid.cache.get(i + ',' + j); if (!t) return;
  if (grid.sel === t) on.open(t.dna); else { grid.sel = t; on.select(t.dna) }
}

const stage = $('stage');
const measure = () => { S.W = stage.clientWidth; S.H = stage.clientHeight; S.dpr = window.devicePixelRatio || 1; cv.width = S.W * S.dpr; cv.height = S.H * S.dpr };
new ResizeObserver(measure).observe(stage); measure(); cams.g = fitG();
