# Worlds — notes for Claude

The app is a single self-contained `index.html` (vanilla JS and canvas, no dependencies). Keep it that way unless asked to split it.

## Architecture
- **World contract:** `new X(dna, N)`, then `step(n)`, `flush()` (draws to `this.cv`, an N×N offscreen canvas) and `N`. Optional `ents` holds ant markers. `Base` gives you an ImageData, a Uint32 pixel view (`px`, ABGR) and a canvas.
- **`TYPES` registry** (one entry per page, keyed by the 3-letter DNA prefix): `N` (world size), `tn` (tile size), `sp` (default log10 speed), `pre` (presets as DNA), `make`, `rand(rng)`, `mut(dna, rng)`, `valid(dna)`. Optional keys: `cfg` (has an editor), `dive`, `tb` (tiles created per frame), `nosp` (hide speed controls).
- **Engine:** a `frame()` loop with step accumulator, and per-mode cameras (`cams.w` and `cams.g`). Pan, wheel and pinch go through pointer events in `zoomAt`.
- **Grid:** tiles are lazily created per cell `(i,j)` with seed `hash(grid.seed + ':' + i,j)`, cached in `grid.cache` with LRU-ish eviction, and stepped within a 14 ms frame budget in rotating order.
- **DNA encodings** are documented in comments above each world class. The palette is derived from `hash(dna)`.
- **Long-running work must be time-budgeted** (see Life, Grow, Fract progressive rows), never unbounded per frame.

## Gotchas
- Everything is in one script scope, so duplicate top-level `let`/`const` names will blank the whole app. Check the parse with:
  `node -e "const s=require('fs').readFileSync('index.html','utf8');new Function(s.match(/<script>([\s\S]*)<\/script>/)[1])"`
- Run `python tests/smoke.py` after changes. The expected output ends with `ERRORS: none`.
- The Formula parser is hand-written (no `eval`). Keep it that way.
