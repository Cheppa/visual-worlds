export type Rng = () => number;

export const cl = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));

/** Seeded PRNG in [0,1). Same seed, same sequence: worlds must stay reproducible from their DNA. */
export function mulberry(a: number): Rng {
  return () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296 };
}

/** FNV-1a string hash, unsigned 32-bit. */
export function hash(s: string) { let h = 2166136261; for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619); return h >>> 0 }
