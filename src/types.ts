import type { Rng } from './lib/math';

/** A world: built from DNA at size N, advanced by step(n); flush() brings its N×N pixels (img) up to date and reports a change. */
export interface World {
  readonly dna: string;
  readonly N: number;
  readonly img: ImageData;
  step(n: number): void;
  flush(): boolean;
  /** Optional markers drawn on top (ants). */
  ents?: { x: number; y: number }[];
}

export interface Cam { x: number; y: number; z: number }

/** A rectangle in world units (x0,y0 inclusive, x1,y1 exclusive). */
export interface Rect { x0: number; y0: number; x1: number; y1: number }
/** One drawable piece of an infinite world: a pw×ph image covering the world rect (x, y, w, h).
    The engine caches one canvas per key and calls paint() only when v changed since it last painted that key. */
export interface Patch { key: string; x: number; y: number; w: number; h: number; pw: number; ph: number; v: number; paint(img: ImageData): void }
/** A world without edges (the Infinite world size). World units match the finite world of size N, so N is the size of
    the starting area; the world itself extends without bound in every direction. */
export interface InfWorld {
  readonly dna: string;
  readonly N: number;
  readonly inf: true;
  step(n: number): void;
  /** Patches to draw for the visible rect r at zoom z (device pixels per world unit), back to front. Time-budgeted:
      may return incomplete content and finish it on later frames. */
  patches(r: Rect, z: number): Patch[];
  ents?: { x: number; y: number }[];
  /** One status line: progress, size, and whether a limit stopped the world. */
  status(): string;
}
export type AnyWorld = World | InfWorld;
export const isInf = (w: AnyWorld): w is InfWorld => 'inf' in w;

/** Called by an editor with new DNA. Returns false if the DNA is invalid (the editor stays open). */
export type Apply = (dna: string) => boolean;

/** One dimension of an enumerable gene space: n steps, the step nearest the reference DNA, and an optional preferred grid axis. */
export interface Axis { n: number; home: number; dim?: 'x' | 'y' }
/** The finite space of worlds left free by grid locks: at(v) builds the DNA for step v[k] on each axis. */
export interface Space { axes: Axis[]; at(v: number[]): string }
/** Several spaces shown as stacked bands (e.g. one per ant/colour count); home is the band holding the reference. */
export interface Bands { bands: Space[]; home: number }

/** One page of the app, registered under its 3-letter DNA prefix. */
export interface WorldType<W extends World = World> {
  /** World size in World view, and tile size in Grid view. */
  N: number; tn: number;
  /** Default speed, log10 steps per second. */
  sp: number;
  /** Presets: name -> DNA. */
  pre: Record<string, string>;
  make(dna: string, N: number): W;
  /** A random world. base (the current world, or the grid's reference) lets a type keep settings that are not part of
      the randomness (Life keeps its start). */
  rand(r: Rng, base?: string): string;
  mut(dna: string, r: Rng): string;
  valid(dna: string): boolean;
  /** Build an editor into el (owning el.onclick/onchange) and call apply with the result. */
  edit?(dna: string, el: HTMLElement, apply: Apply): void;
  /** DNA that re-renders what the camera currently shows at full detail. */
  dive?(w: W, cam: Cam, W: number, H: number): string;
  /** Custom coloured HTML for the DNA body (after the prefix). */
  dhtml?(dna: string): string;
  /** Features a user can lock in Grid view, in display order (labels double as keys). */
  genes?: string[];
  /** cand with the listed genes copied from base. Both are valid DNA of this type. */
  lock?(base: string, cand: string, genes: string[]): string;
  /** The free genes (all but `locked`) around ref as a finite space (or bands). Every lock combination must give one; null only for types without maps. */
  space?(ref: string, locked: string[]): Space | Bands | null;
  /** A generation mode for the page (Ants: turn directions). Not part of the DNA: it limits rand/mut/edit/space.
      of(dna) is the smallest mode that covers dna; fit(dna) snaps dna into the current mode. */
  modes?: { options: string[]; title: string; get(): number; set(i: number): void; of(dna: string): number; fit(dna: string): string };
  /** A seed gene ('Seed') that stays editable while locked in the grid. */
  seed?: { get(dna: string): number; set(dna: string, v: number): string; max: number };
  /** Infinite world size. z: starting zoom (CSS pixels per world unit). cover: the starting area N covers the whole
      viewport at zoom z (sims); otherwise N is the viewport's shorter side at zoom 1 (views of a plane, like the finite fit).
      zmin/zmax: zoom limits (zmin is raised further so a frame never draws too many chunks). make returns null when the
      DNA can't be infinite (the finite Large size is used instead) and the reason goes in `why`. */
  inf?: { z: number; cover: boolean; zmin: number; zmax: number; make(dna: string, N: number): InfWorld | null; why?: string };
  /** Grid tiles created per frame (default 40). */
  tb?: number;
  /** Hide speed and pause controls. */
  nosp?: boolean;
}
