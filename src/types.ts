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
  rand(r: Rng): string;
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
  /** Grid tiles created per frame (default 40). */
  tb?: number;
  /** Hide speed and pause controls. */
  nosp?: boolean;
}
