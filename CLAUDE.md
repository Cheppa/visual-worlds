# Worlds — notes for Claude

TypeScript + Vite, no runtime dependencies and no UI framework (vanilla DOM + canvas). The build output is **one static, self-contained `dist/index.html`** (CSS and JS inlined via `vite-plugin-singlefile`, unminified) that opens from `file://`. Keep it that way: no runtime libraries, no framework.

## Commands
- `npm run dev`: dev server with hot reload.
- `npm run build`: type-check (`tsc`), then build `dist/index.html`.
- `npm test`: unit tests, then build, then `python3 tests/smoke.py` against `dist/index.html`. The expected output ends with `ERRORS: none`.
- `npm run typecheck`: `tsc` only.
- `npm run test:unit`: Vitest unit tests (`tests/unit/`). `grid-locks.test.ts` checks every lock combination on every page (and Ants mode): a finite map with exactly the advertised, valid, distinct worlds whose locked genes match the reference. `infinite.test.ts` checks the infinite worlds against their finite counterparts (cell for cell until the edge, and pixel for pixel for planes at zoom 1), plus the R-pentomino's known end state (gen 1103, population 116) across chunk borders.

## Layout (`src/`)
- `main.ts`: entry point. Initialises the UI, opens the first world, starts the frame loop, and exposes `window.worlds` (a debug/test hook used by `tests/smoke.py`; keep its shape in sync with the test).
- `types.ts`: the `World` and `WorldType` contracts.
- `lib/`: shared helpers. `math.ts` (`cl`, `mulberry`, `hash`, `Rng`), `color.ts` (`BG`, `rgb`, `hs`, `css`, `look`, `baseHue`), `codec.ts` (hex-byte DNA: `bytes`, `hx`, `sgn`, `wr`), `dom.ts` (`$`, `esc`), `expr.ts` (Formula parser).
- `worlds/`: `base.ts` (the `Base` class), `inf.ts` (infinite-world building blocks: chunk keys and patches, `Pyramid`, `FrameView`), one module per page, and `index.ts` (the `TYPES` registry and `validDNA`).
- `layout.ts`: pure grid-map layout (axes to x/y, mixed radix), unit-tested.
- `atlas.ts`: shared canvases holding every grid tile's pixels.
- `engine.ts`: the shared state object `S`, cameras, the tile grid, the frame loop, and pan/zoom/tap input.
- `controller.ts`: `openWorld`, `setMode`, `showDNA`, `dhtml` and the page switch.
- `ui.ts`: DOM wiring for the controls, tabs, editor host and favourites panel.
- `favourites.ts`: the localStorage-backed favourites store.
- `settings.ts`: other persisted settings (no-disco mode).

## Architecture
- **World contract:** `new X(dna, N)`, then `step(n)`, `flush()` and `N`. `flush()` brings the N×N `img` (ImageData) up to date and returns whether it changed. Worlds own no canvas: the engine copies `img` into the world canvas or a grid atlas slot. Optional `ents` holds ant markers. Extend `Base`: it gives you `img`, a Uint32 pixel view (`px`, ABGR), `h0` (base hue from `baseHue`) and a dirty-flag `flush`.
- **`WorldType`** (see `types.ts`): `N`, `tn`, `sp`, `pre`, `make`, `rand`, `mut` and `valid`. Optional: `edit(dna, el, apply)` (builds an editor in `el`, owns `el.onclick`/`el.onchange`, and calls `apply(newDNA)`, which returns false when the DNA is invalid), `dive`, `dhtml`, `tb` and `nosp`. ⚙ only shows when `edit` exists.
- **Adding a world:** create `src/worlds/foo.ts` exporting a `WorldType<Foo>`, register it in `worlds/index.ts` under its prefix, and add a tab button in `index.html`.
- **State:** ES module bindings can't be reassigned by importers, so mutable app state (`mode`, `world`, `T`, `page`, `paused`, `sps`, stage size) lives on the `S` object in `engine.ts`. The engine calls back into the UI through `on.select` and `on.open` (set in `ui.ts`) to avoid an import cycle.
- **Grid:** tiles are lazily created per cell `(i,j)` with seed `hash(grid.seed + ':' + i,j)`, cached in `grid.cache` (at most 900; the oldest off-screen tiles are evicted first), and created/stepped/flushed within `STEP_BUDGET` (11 ms) per frame in rotating order. Tile pixels live in `atlas.ts`: up to 4 shared 2048² sheets with one slot per tile and an edge-extruded 1 px gutter, which caps canvas memory (iOS Safari blanks canvases past its limit). Always clear tiles through `clearTiles()` so slots are released. In map mode the camera is clamped to the map, and the hint shows its size (`mapSize`).
- **Grid locks** (`genes`, `lock`, `space` on `WorldType`): the 🔒 chips lock genes per page (`grid.locks`), with values copied from `grid.ref` (the selected tile, Mutate source or open world). **Every lock combination must give a finite map**: `space(ref, locked)` returns the free genes as `Axis` lists (or `Bands`, stacked spaces such as one per ant/colour count), and `layout.ts` lays them out. Axes with a `dim` go on that side, the rest balance x and y, and each side is mixed radix. Index maths is BigInt and tile coordinates are relative to the home tile (the reference) at (0,0), so huge spaces stay exact and bounded. Tiles exist only inside the map. Grids without locks stay random/mutated. Byte-encoded types describe genes with the `level`/`slevel`/`field`/`whole` helpers and `byteGenes` in `lib/codec.ts` (`m` masks a gene to its own bits when genes share a byte); continuous bytes are quantised to 16 levels. Formula's free expression keeps its shape and varies its variables and single-argument functions.
- **DNA encodings** are documented at the top of each world module. Palettes must take their hue from `baseHue(dna)` (or `Base.h0`), never from `hash(dna)` directly: that is what makes the 🪩 no-disco mode (`look.calm`, persisted by `settings.ts`) give every world the same colours.
- **Grid tiles vs. opened worlds:** tiles simulate the same DNA at tile size. Fractals, Formula and Growth (which simulates in a fixed 512-unit space) match their world exactly. Ants and Life depend on canvas size (wrap-around, random fill), so their tiles show the same rules in a smaller universe.
- **Generation modes** (`modes` on `WorldType`, Ants' 2/4/8 directions): not part of the DNA. They limit `rand`/`mut`/`edit`/`space`, are persisted per page by `settings.ts`, widen automatically when an opened world needs more (`adoptMode`), and snap the world and grid reference when changed (`fit`).
- **Seeds:** a `seed` entry on `WorldType` (Life) puts an editable seed box in the lock row: while a `Seed` gene is locked, or always when the type has no `Seed` gene (the seed is shared by every tile).
- **Non-random settings:** `rand(r, base)` gets the open world (World view) or `grid.ref` (grid tiles), so a type can keep what isn't meant to be random. Life keeps its start (density, pattern, seed): `rand` takes it from base, `mut` only flips a rule bit, `lock` always copies it (`withStart`), and its genes are only Born, Survive and Wrap. `openWorld` makes the open world `grid.ref` and rebuilds a random grid (same seed) so tiles follow it.
- **Compatibility:** changing `rand`, `mut`, an encoding or a world's rules changes what saved favourites and grid seeds produce.
- **World sizes:** `WORLD_SIZES` in `engine.ts` (Small/Medium/Large = 1×/2×/3× each page's `N`, persisted by `settings.ts`) sets the open world's size via `worldN()`. Grid tiles keep `tn`. Worlds must work at any N: Growth draws segments when N > its 512-unit space, and Formula renders frames progressively into a back buffer, showing only complete frames.
- **Infinite size** (`WORLD_SIZES` entry with `k: 0`, World view only; `WorldType.inf`, `InfWorld` and `Patch` in `types.ts`): `makeWorld()` in `engine.ts` builds an `InfWorld` whose starting area `N` comes from the viewport. For sims (`cover`), N covers the stage at `inf.z`. For planes, N is the finite fit at zoom 1. If `inf.make` returns null (Life with B0, an unparseable formula), the world opens at Large and `S.infWhy` explains why in the status line (`#st`, `renderStatus`).
  - World units match a finite world of size N, so `fitW`, `dive` and the start match. Infinite fractal and formula classes carry the same `view`/`N`/... fields that `dive` reads.
  - `patches(rect, z)` returns what to draw, back to front (z is in device pixels per world unit). `drawInf` keeps one canvas per patch key in an LRU capped at `PATCH_BYTES`, repaints a canvas only when its version `v` changes (within `PAINT_BUDGET`), fills the stage with `BG`, and snaps patch rects to device pixels so neighbours meet without seams.
  - Sims store state in sparse `CS`×`CS` (128) chunks keyed by `ckey`, and bump a chunk's `v` when it changes. They stop at chunk and step limits (constants in each module) and say so in `status()`.
  - Infinite Life:
    - A cell byte is its age: 0 dead, 1–8 alive, capped at 8 where the colour stops changing. State and colour update in one pass.
    - Work follows activity. Each chunk keeps a dirty rect (the cells that changed last generation). A generation computes, per chunk, only the union of its own and its neighbours' dirty rects grown by one cell, so settled areas cost nothing and a glider costs a few dozen cells.
    - A generation can span frames (time-budgeted). Computed rects are copied back at the end, so the picture never mixes generations.
    - A live chunk always has its 8 neighbours; empty chunks with no live neighbour are dropped.
    - `active`/`cells` count the work done in the last generation (tests use them).
  - Planes use `Pyramid`: level = ceil(log2 z − .25). Missing tiles are rendered nearest the centre first, while complete coarser and finer cached tiles are drawn underneath. Animated formulas use `FrameView`, which renders whole frames and shows them only when complete.
  - Zoom limits are `inf.zmin`/`zmax`; for sims, zmin is also raised so at most `MAX_VIS_CHUNKS` chunks fit on screen.
- **Camera:** reset, 🎲, Mutate, editor Apply, the mode selector and 🪩 keep the camera (`openWorld(d, true)`, `resetGrid(src, true)`; `grid.fit` stops a rebuilt map from re-centring). Only ⌂ (`fitCam`), opening another world or page, presets, Dive, favourites and size changes fit it.
- **Long-running work must be time-budgeted** (see Life, Grow, Fract progressive rows), never unbounded per frame.

## Gotchas
- `tests/smoke.py` tests the **built** file. Run `npm test`, not the Python script alone, after changing `src/`.
- Growth's tip simulation (`Tips`) is shared by the finite and infinite worlds: keep its random-number call order unchanged, or saved Growth DNA draws different trees.
- Playwright's browsers live in `/opt/ms-playwright`, set through `PLAYWRIGHT_BROWSERS_PATH` in `/etc/environment`. In a shell started before that was set, prefix the command with it. Where that isn't set up, use a project venv (gitignored): `python3 -m venv .venv && .venv/bin/pip install playwright && .venv/bin/playwright install chromium` (browsers go to `~/.cache/ms-playwright`), then `npm run build && .venv/bin/python tests/smoke.py`, since `npm test` calls the system `python3`.
- The Formula parser is hand-written (no `eval`, no `new Function`). Keep it that way.
  - `parse()` builds a tree. `compile()` turns it into a per-call closure, used for validation and as the reference. `compileRow()` evaluates a whole row per node: constants fold, `y`/`t` parts run once per row, and each one-argument function has its own written-out loop.
  - Worlds render through `Rows` in `formula.ts`, which skips `r`/`a` unless the expression reads them.
  - `tests/unit/expr.test.ts` checks that the row and per-call results are bit-identical. Extend it when adding functions or operators.
- Optimisations must not change output: compare pixels against a build from before the change, with `performance.now` frozen so time budgets can't cut work short.
