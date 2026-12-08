/* The row evaluator must give bit-identical results to the per-pixel compiler for every expression. */
import { describe, expect, it } from 'vitest';
import { compile, compileRow, type RowEnv } from '../../src/lib/expr';
import { formula } from '../../src/worlds/formula';
import { mulberry } from '../../src/lib/math';

const same = (a: number, b: number) => Object.is(a, b) || (Number.isNaN(a) && Number.isNaN(b));
const HAND = ['x', 'y', 't', '3', 'pi', '-x', '--y', '+x', 'x^2', '2^x', 'y^t', 'x^y^2', '-x^2', 'sin(x)*cos(y)', 'sin(r*10-t*3)', 'atan2(y,x)+a',
  'min(x,y)', 'max(x,y,t)', 'min(3)', 'max(x)', 'pow(x,2)', 'mod(x*7,3)', 'mod(y,x)', 'fract(x*y)', 'sign(x)', 'floor(y*3)', 'log(x)', 'sqrt(x-y)', 'exp(x*y)', 'tan(x)',
  '1/x', 'x/0', '0/0*x', 'y*2+t', 'sin(y)', 'sin(y*t+pi)', '(x+1)*(y-1)/(t+.5)', 'abs(sin(a*3)-r)', 'sin(x*3+t)+sin(y*4-t)+sin((x+y)*2+t)'];

describe('compileRow matches compile', () => {
  it('on hand-picked, preset, random and mutated expressions', () => {
    const rng = mulberry(11), exprs = [...HAND, ...Object.values(formula.pre).map(d => d.slice(4).split('@')[0])];
    for (let k = 0; k < 300; k++) { let d = formula.rand(rng); for (let m = k % 4; m > 0; m--) d = formula.mut(d, rng); exprs.push(d.slice(4).split('@')[0]) }
    const n = 77, X = new Float64Array(n);
    for (const s of exprs) {
      const env = { x: 0, y: 0, t: 0, r: 0, a: 0 }, f = compile(s, env);
      const renv: RowEnv = { x: X, r: new Float64Array(n), a: new Float64Array(n), y: 0, t: 0 }, g = compileRow(s, renv);
      for (const [y, t] of [[0, 0], [.37, 1.5], [-2.2, 100], [1e-9, -3]]) {
        for (let i = 0; i < n; i++) { const x = i === 0 ? 0 : (i - 38) * .061 + (i % 5 === 0 ? 1e-12 : 0); X[i] = x; renv.r[i] = Math.sqrt(x * x + y * y); renv.a[i] = Math.atan2(y, x) }
        renv.y = y; renv.t = t; const out = g(n);
        for (let i = 0; i < n; i++) {
          env.x = X[i]; env.y = y; env.t = t; env.r = renv.r[i]; env.a = renv.a[i]; const want = f();
          if (!same(out[i], want)) throw new Error(`${s} at x=${X[i]} y=${y} t=${t}: row ${out[i]} vs ${want}`);
        }
      }
    }
    expect(exprs.length).toBeGreaterThan(300);
  });
  it('rejects the same inputs', () => {
    for (const s of ['sin(x*', 'foo(x)', 'q', 'x)', '', '1..2']) expect(() => compileRow(s, { x: new Float64Array(1), r: new Float64Array(1), a: new Float64Array(1), y: 0, t: 0 })).toThrow();
  });
});
