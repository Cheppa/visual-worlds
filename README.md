# Worlds

A generative-visuals playground. Every world is defined by a short **DNA** string, which is also its name. The same DNA always reproduces the same world.

Built with TypeScript and Vite. The result is a single static `dist/index.html` with no runtime dependencies, which works straight from disk or from any static host.

```
npm install
npm run dev       # dev server with hot reload
npm run build     # type-check, then build dist/index.html
```

## Deploying

```
npm run deploy    # build, then upload dist/index.html with wrangler
```

`wrangler.jsonc` serves it as a static-assets-only Worker (no server code) at `visual-worlds.<your subdomain>.workers.dev`, with no custom domain. Run `npx wrangler login` first if wrangler says the login has expired.

## Code layout

```
index.html            page markup (Vite entry)
src/main.ts           entry point
src/types.ts          World / WorldType contracts
src/lib/              shared helpers: rng+hash, colour, DNA byte codec, DOM, formula parser
src/worlds/           Base class, one module per page, registry (index.ts)
src/engine.ts         state, frame loop, cameras, tile grid, pan/zoom input
src/controller.ts     page/world/mode switching, DNA readout
src/ui.ts             control wiring, editor host, favourites panel
src/favourites.ts     localStorage favourites store
```

## Pages

| Page | DNA prefix | What it is |
|---|---|---|
| Ants | `ant:` | Langton-style ants. Each ant has one rule per cell colour: turn plus move distance (1–4). Up to 4 ants and 8 colours. A selector picks 2 (left/right), 4 or 8 turn directions for generation, the grid and the editor. |
| Growth | `gro:` | Branching growth (trees, roots, coral, river deltas) that grows until every branch leaves the world: split chance, angle, jitter, segment length and growth, generations, tropism. |
| Life | `lif:` | Life-like cellular automata. In ⚙, toggle the neighbour counts (0–8) a cell is **born with**, **survives with** and **dies with** (Conway = B3/S23), plus wrap and a start: pattern (random fill, centre soup, symmetric, line, cross, ring, box, R-pentomino), density and seed. 🎲 and Mutate change only the rule and keep your start, and every grid tile uses the open world's start (the seed box in the lock row reseeds them all). Lock **Wrap** in the grid to get every rule as a 512 × 512 map: Born sets along one axis, Survive sets along the other, in numeric order. |
| Fractals | `fra:` | Mandelbrot, Julia, Burning Ship and Tricorn. **Dive** re-renders the current view at full detail. |
| Formula | `for:` | `f(x,y,t)` heatmaps, e.g. `for:sin(r*10-t*3)@0,0,3` (expression @ centre x, centre y, scale). |

Each page has a **World** view (one world, full size) and a **Grid** view. The grid is an endless plane of random or mutated worlds that you can pan and zoom. Tap a tile to select it and tap again to open it.

In the Grid view, **🔒 Lock** chips keep chosen features fixed (for Ants: ant count, colours, turns, strides) and vary the rest. When what's left is a finite set, the grid becomes an ordered map of exactly those worlds, and each tile's position spells out its settings. With only Langton's turns free, for example, you get an 8×8 atlas: x is the turn on colour 0, y the turn on colour 1. A free fractal position becomes a seamless mosaic, and a free Julia constant becomes the Julia-set atlas that traces the Mandelbrot set. Turn 🪩 off for these, so every tile shares a palette.

### Infinite worlds

Choose **Infinite** in the World size selector (World view only) and the world fills the whole screen and has no edges. Ants and Life never wrap, growth keeps going past where a finite world would cut it off, and Fractals and Formula render new detail wherever you pan or zoom, with no Dive needed. A status line under the hint shows progress: steps, generations, chunks in use, or the fractal zoom level.

- The starting area (the ants' positions, Life's start pattern, the growth's root) covers the screen. Until the action reaches the edge of that area, an infinite world behaves exactly like a finite world of that size.
- Ants, Life and Growth store only the parts of the plane they have touched, in 128×128 chunks. To keep memory bounded, each stops cleanly at a limit and the status line says so: Ants at 2,048 chunks or 10⁹ steps, Life at 1,024 chunks or 10⁶ generations, Growth at 2,048 chunks. Growth tips also stop after 8× the finite world's width.
- Fractals and static formulas are drawn as map tiles at the current zoom level, nearest the centre first, with blurrier cached tiles shown until the sharp ones are ready. You can zoom until double precision runs out (about 2³⁸×). Formulas that use `t` render whole frames of the screen instead, so every part shows the same moment. In these worlds, Dive turns the current view into DNA you can save.
- Life rules with birth on 0 neighbours would fill the endless plane at once, so those open at Large instead.

Controls: drag to pan, wheel or pinch to zoom, a World size selector (Small, Medium = 2×, Large = 3×, Infinite; World view only), a speed slider, pause, reset, ⌂ fit camera, 🎲 random, Mutate (in Grid view), presets, ⚙ rule editor (Ants, Life, Formula) ☆ favourites (saved in localStorage) and 🪩 disco colours. Turn 🪩 off to give every world the same colours, so the same rules always look the same. Reset, 🎲 and Mutate leave the camera where it is, so you can compare worlds at the same spot. ⌂ fits the view again.

## Testing

```
npm test
```

This builds the app, then runs `tests/smoke.py` (Python Playwright) against `dist/index.html`. It covers every page in World and Grid view (including the Infinite size), the editors, favourites, Dive and pinch, prints the results and any console errors, and saves screenshots to `/tmp/worlds-*.png`.
