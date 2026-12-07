# Worlds

A generative-visuals playground. Every world is defined by a short **DNA** string, which is also its name. The same DNA always reproduces the same world.

Open `index.html` in a browser. There's no build step and no dependencies.

## Pages

| Page | DNA prefix | What it is |
|---|---|---|
| Ants | `ant:` | Langton-style ants. Each ant has one rule per cell colour: turn (8 directions) plus move distance (1–4). Up to 4 ants and 8 colours. |
| Growth | `gro:` | Branching growth (trees, roots, coral, river deltas): split chance, angle, jitter, segment length, decay, tropism. |
| Life | `lif:` | Life-like cellular automata, using any B/S rule (Conway = B3/S23), with start density and wrap. |
| Fractals | `fra:` | Mandelbrot, Julia, Burning Ship and Tricorn. **Dive** re-renders the current view at full detail. |
| Formula | `for:` | `f(x,y,t)` heatmaps, e.g. `for:sin(r*10-t*3)@0,0,3` (expression @ centre x, centre y, scale). |

Each page has a **World** view (one world, full size) and a **Grid** view. The grid is an endless plane of random or mutated worlds that you can pan and zoom. Tap a tile to select it and tap again to open it.

Controls: drag to pan, wheel or pinch to zoom, a speed slider, pause, reset, 🎲 random, Mutate (in Grid view), presets, ⚙ rule editor (Ants, Life, Formula) and ☆ favourites (saved in localStorage).

## Testing

```
pip install playwright && playwright install chromium
python tests/smoke.py
```

This runs every page in World and Grid view and exercises the editors, favourites, Dive and pinch. It prints results and any console errors, and saves screenshots to `/tmp/worlds-*.png`.
