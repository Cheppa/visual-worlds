# Worlds — notes for Claude

TypeScript + Vite, no runtime dependencies and no UI framework (vanilla DOM + canvas). The build output is **one static, self-contained `dist/index.html`** (CSS and JS inlined via `vite-plugin-singlefile`, unminified) that opens from `file://`. Keep it that way: no runtime libraries, no framework.

## Commands
- `npm run dev`: dev server with hot reload.
- `npm run build`: type-check (`tsc`), then build `dist/index.html`.
- `npm test`: unit tests, then build, then `python3 tests/smoke.py` against `dist/index.html`. The expected output ends with `ERRORS: none`.
- `npm run typecheck`: `tsc` only.
- `npm run test:unit`: Vitest unit tests (`tests/unit/`). `grid-locks.test.ts` checks every lock combination on every page (and Ants mode): a finite map with exactly the advertised, valid, distinct worlds whose locked genes match the reference.

## Layout (`src/`)
- `main.ts`: entry point. Initialises the UI, opens the first world, starts the frame loop, and exposes `window.worlds` (a debug/test hook used by `tests/smoke.py`; keep its shape in sync with the test).
- `types.ts`: the `World` and `WorldType` contracts.
- `lib/`: shared helpers. `math.ts` (`cl`, `mulberry`, `hash`, `Rng`), `color.ts` (`BG`, `rgb`, `hs`, `css`, `look`, `baseHue`), `codec.ts` (hex-byte DNA: `bytes`, `hx`, `sgn`, `wr`), `dom.ts` (`$`, `esc`), `expr.ts` (Formula parser).
- `worlds/`: `base.ts` (the `Base` class), one module per page, and `index.ts` (the `TYPES` registry and `validDNA`).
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
- **Seeds:** a `seed` entry on `WorldType` (Life) keeps a locked `Seed` gene editable from the lock row. Seed genes are never map axes.
- **Compatibility:** changing `rand`, `mut`, an encoding or a world's rules changes what saved favourites and grid seeds produce.
- **World sizes:** `WORLD_SIZES` in `engine.ts` (Small/Medium/Large = 1×/2×/3× each page's `N`, persisted by `settings.ts`) sets the open world's size via `worldN()`. Grid tiles keep `tn`. Worlds must work at any N: Growth draws segments when N > its 512-unit space, and Formula renders frames progressively into a back buffer, showing only complete frames.
- **Long-running work must be time-budgeted** (see Life, Grow, Fract progressive rows), never unbounded per frame.

## Gotchas
- `tests/smoke.py` tests the **built** file. Run `npm test`, not the Python script alone, after changing `src/`.
- Playwright's browsers live in `/opt/ms-playwright`, set through `PLAYWRIGHT_BROWSERS_PATH` in `/etc/environment`. In a shell started before that was set, prefix the command with it.
- The Formula parser is hand-written (no `eval`). Keep it that way. Keep its function calls fixed-arity (no spread per call) and report used variables, so `render()` can skip `r`/`a`: both are measurable per-pixel costs.
- Optimisations must not change output: compare pixels against a build from before the change, with `performance.now` frozen so time budgets can't cut work short.
