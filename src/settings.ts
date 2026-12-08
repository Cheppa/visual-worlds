/* User settings persisted in localStorage. Loaded on import, before any world is built. */
import { look } from './lib/color';
import { TYPES } from './worlds';
import { S, WORLD_SIZES } from './engine';

const get = (k: string) => { try { return localStorage.getItem(k) } catch { return null } };
const put = (k: string, v: string) => { try { localStorage.setItem(k, v) } catch { } };

const CALM = 'worlds.calm';
look.calm = get(CALM) === '1';
export function setCalm(v: boolean) { look.calm = v; put(CALM, v ? '1' : '0') }

/* Per-page generation modes (e.g. Ants' turn directions) */
const MODE = (p: string) => 'worlds.mode.' + p;
for (const [p, T] of Object.entries(TYPES)) { const v = get(MODE(p)); if (T.modes && v !== null && +v >= 0 && +v < T.modes.options.length) T.modes.set(+v) }
export function setPageMode(p: string, i: number) { TYPES[p].modes?.set(i); put(MODE(p), String(i)) }

/* World size preset (Small / Medium / Large) */
const SIZE = 'worlds.size';
{ const v = Number(get(SIZE)); if (v > 0 && v < WORLD_SIZES.length) S.size = v }
export function setWorldSize(i: number) { S.size = i; put(SIZE, String(i)) }
