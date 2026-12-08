/* Tile atlas: grid tiles share a few large canvases ("sheets") instead of one canvas each.
   Each tile gets a fixed slot; its pixels are copied into the slot when they change, and the grid draws every tile
   from the sheets. Canvas memory is capped by the sheet count, whatever the number of cached tiles
   (iOS Safari silently blanks canvases past its total canvas-memory limit). */

/** Sheet edge in pixels, and the maximum number of sheets (4 × 2048² × 4 bytes = 64 MB). */
const SHEET = 2048, MAX_SHEETS = 4;

export class Atlas {
  /** Slot edge: tile size plus a 1-pixel gutter on each side (filled with the tile's edge pixels, so smoothing never
      samples a neighbouring slot). */
  private s = 0; private n = 0; private per = 0;
  private sheets: { cv: HTMLCanvasElement; cx: CanvasRenderingContext2D }[] = [];
  private free: number[] = []; private next = 0;

  /** Slots of tile size n. Changing n drops every slot (the grid is rebuilt then anyway). */
  reset(n: number) {
    if (n === this.n) { this.free = []; this.next = 0; for (const sh of this.sheets) sh.cx.clearRect(0, 0, SHEET, SHEET); return }
    this.n = n; this.s = n + 2; this.per = Math.floor(SHEET / this.s) ** 2; this.sheets = []; this.free = []; this.next = 0;
  }
  /** Total slots available (tiles that can be cached at once). */
  get capacity() { return this.per * MAX_SHEETS }

  /** A cleared slot id, or null if every slot is taken. */
  alloc(): number | null {
    let id = this.free.pop();
    if (id === undefined) {
      if (this.next >= this.capacity) return null;
      id = this.next++;
      if (Math.floor(id / this.per) >= this.sheets.length) {
        const cv = document.createElement('canvas'); cv.width = cv.height = SHEET;
        this.sheets.push({ cv, cx: cv.getContext('2d')! });
      }
    }
    const [sh, x, y] = this.pos(id); sh.cx.clearRect(x, y, this.s, this.s); return id;
  }
  release(id: number) { this.free.push(id) }

  /** Copy a tile's pixels into its slot, extruding the edge rows/columns into the gutter. */
  put(id: number, img: ImageData) {
    const [sh, x, y] = this.pos(id), n = this.n, cx = sh.cx;
    cx.putImageData(img, x + 1, y + 1);
    cx.putImageData(img, x, y + 1, 0, 0, 1, n); cx.putImageData(img, x + 2, y + 1, n - 1, 0, 1, n);
    cx.putImageData(img, x + 1, y, 0, 0, n, 1); cx.putImageData(img, x + 1, y + 2, 0, n - 1, n, 1);
  }
  /** Draw slot id into ctx at (dx,dy) with size d. */
  draw(ctx: CanvasRenderingContext2D, id: number, dx: number, dy: number, d: number) {
    const [sh, x, y] = this.pos(id); ctx.drawImage(sh.cv, x + 1, y + 1, this.n, this.n, dx, dy, d, d);
  }

  private pos(id: number): [{ cv: HTMLCanvasElement; cx: CanvasRenderingContext2D }, number, number] {
    const k = id % this.per, row = Math.floor(SHEET / this.s);
    return [this.sheets[Math.floor(id / this.per)], (k % row) * this.s, Math.floor(k / row) * this.s];
  }
}
