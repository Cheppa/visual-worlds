/* Tiny expression compiler for Formula worlds. Hand-written recursive descent: no eval, keep it that way.
   expr := term (+|- term)* ; term := factor (*|/ factor)* ; factor := -factor | +factor | power ;
   power := atom (^ factor)? ; atom := (expr) | number | name(args) | pi | variable */

export type Env = Record<string, number>;
type Fn = () => number;

export const FUNCS: Record<string, (...a: number[]) => number> = {
  sin: Math.sin, cos: Math.cos, tan: Math.tan, abs: Math.abs, sqrt: Math.sqrt, exp: Math.exp, log: Math.log, floor: Math.floor, sign: Math.sign,
  atan2: Math.atan2, min: Math.min, max: Math.max, pow: Math.pow, fract: v => v - Math.floor(v), mod: (a, b) => a - b * Math.floor(a / b),
};

/** Compile s into a closure that reads variables from env at call time. Throws on any syntax error or unknown name.
    The variable names the expression reads are added to `used`, so callers can skip computing the others. */
export function compile(s: string, env: Env, used?: Set<string>): Fn {
  s = s.replace(/\s+/g, ''); let i = 0;
  const ex = (): Fn => { let l = tm(); while (s[i] === '+' || s[i] === '-') { const o = s[i++], a = l, b = tm(); l = o === '+' ? () => a() + b() : () => a() - b() } return l };
  const tm = (): Fn => { let l = fc(); while (s[i] === '*' || s[i] === '/') { const o = s[i++], a = l, b = fc(); l = o === '*' ? () => a() * b() : () => a() / b() } return l };
  const fc = (): Fn => { if (s[i] === '-') { i++; const a = fc(); return () => -a() } if (s[i] === '+') { i++; return fc() } return pw() };
  const pw = (): Fn => { const b = at(); if (s[i] === '^') { i++; const e = fc(); return () => Math.pow(b(), e()) } return b };
  const at = (): Fn => {
    if (s[i] === '(') { i++; const e = ex(); if (s[i++] !== ')') throw 0; return e }
    let m = /^(\d+\.?\d*|\.\d+)/.exec(s.slice(i)); if (m) { i += m[0].length; const n = +m[0]; return () => n }
    m = /^[a-z][a-z0-9]*/.exec(s.slice(i)); if (!m) throw 0; i += m[0].length; const nm = m[0];
    if (s[i] === '(') {
      i++; const A: Fn[] = []; if (s[i] !== ')') { A.push(ex()); while (s[i] === ',') { i++; A.push(ex()) } } if (s[i++] !== ')') throw 0;
      const f = FUNCS[nm]; if (!f) throw 0;
      // Fixed-arity closures: spreading a mapped array allocates on every call, at every pixel (2.6x slower).
      switch (A.length) {
        case 0: return () => f();
        case 1: { const [a] = A; return () => f(a()) }
        case 2: { const [a, b] = A; return () => f(a(), b()) }
        default: return () => f(...A.map(g => g()));
      }
    }
    if (nm === 'pi') return () => Math.PI; if (!(nm in env)) throw 0; used?.add(nm); return () => env[nm];
  };
  const f = ex(); if (i < s.length) throw 0; return f;
}
