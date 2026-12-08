import { BG, baseHue } from '../lib/color';
import type { World } from '../types';

/** Common world plumbing: an N×N ImageData with a Uint32 view (px, ABGR) and a dirty flag. Worlds own no canvas:
    the engine copies `img` into a grid atlas slot or the world canvas whenever flush() reports a change. */
export class Base implements World {
  readonly img: ImageData;
  readonly px: Uint32Array;
  protected dirty = true;
  /** Base hue for the palette (from the DNA, or shared in calm mode). */
  protected readonly h0: number;
  constructor(readonly dna: string, readonly N: number) {
    this.img = new ImageData(N, N); this.px = new Uint32Array(this.img.data.buffer);
    this.h0 = baseHue(dna); this.px.fill(BG);
  }
  step(_n: number) {}
  /** Bring img up to date; true if it changed since the last flush. */
  flush() { const d = this.dirty; this.dirty = false; return d }
}
