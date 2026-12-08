import './style.css';
import { atlasCheck, cam, cams, frame, grid, P, patchStats, S, tileStats } from './engine';
import { openWorld, setMode } from './controller';
import { initUI } from './ui';
import { TYPES, validDNA } from './worlds';
import { mulberry } from './lib/math';
import { look } from './lib/color';

initUI();
openWorld(TYPES.ant.pre.Langton); setMode('w'); requestAnimationFrame(frame);

/** Debug/test hook (used by tests/smoke.py). Not an API for the app itself. */
Object.assign(window, { worlds: { S, cams, grid, cam, P, TYPES, validDNA, mulberry, look, tileStats, atlasCheck, patchStats } });
