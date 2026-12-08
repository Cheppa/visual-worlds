/* The world registry: one page per entry, keyed by its 3-letter DNA prefix. Tab order in index.html matches. */
import type { WorldType } from '../types';
import { ants } from './ants';
import { growth } from './growth';
import { life } from './life';
import { fractals } from './fractals';
import { formula } from './formula';

export const TYPES: Record<string, WorldType> = { ant: ants, gro: growth, lif: life, fra: fractals, for: formula };

export const validDNA = (d: unknown): d is string => typeof d === 'string' && !!TYPES[d.slice(0, 3)]?.valid(d);
