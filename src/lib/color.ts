/* Pixels are Uint32 in ABGR order (little-endian RGBA bytes in ImageData). */
import { hash } from './math';

/** Shared dark background (#101216). */
export const BG = 0xFF161210;

export function rgb(h: number, s: number, l: number) {
  h = ((h % 360) + 360) % 360; const a = s * Math.min(l, 1 - l), f = (n: number) => { const k = (n + h / 30) % 12; return l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1)) };
  return [f(0), f(8), f(4)].map(v => Math.round(v * 255));
}
/** HSL to an ABGR pixel. */
export const hs = (h: number, s: number, l: number) => { const [r, g, b] = rgb(h, s, l); return (0xFF000000 | b << 16 | g << 8 | r) >>> 0 };
/** ABGR pixel to a CSS hex colour. */
export const css = (p: number) => '#' + [p & 255, (p >> 8) & 255, (p >> 16) & 255].map(x => x.toString(16).padStart(2, '0')).join('');

/** Colour mode. Disco: each world's base hue comes from its DNA hash. Calm (no disco): every world shares one hue,
    so the same rules always look the same. Persisted by settings.ts; worlds read it when they are built. */
export const look = { calm: false };
const CALM_HUE = 205;
/** Base hue for a world's palette. */
export const baseHue = (dna: string) => look.calm ? CALM_HUE : hash(dna) % 360;
