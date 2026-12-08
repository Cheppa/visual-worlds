/* Favourite DNAs, persisted in localStorage. Newest first. */
const KEY = 'worlds.favs';

function load(): string[] {
  try { const v: unknown = JSON.parse(localStorage.getItem(KEY) || '[]'); return Array.isArray(v) ? v.filter((d): d is string => typeof d === 'string') : [] }
  catch { return [] }
}
const list = load();
const save = () => { try { localStorage.setItem(KEY, JSON.stringify(list)) } catch { } };

export const favs = {
  all: (): readonly string[] => list,
  has: (d: string) => list.includes(d),
  toggle(d: string) { const i = list.indexOf(d); if (i < 0) list.unshift(d); else list.splice(i, 1); save() },
  removeAt(i: number) { list.splice(i, 1); save() },
};
