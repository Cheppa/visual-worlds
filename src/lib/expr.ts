/* Tiny expression compiler for Formula worlds. Hand-written recursive descent: no eval, keep it that way.
   expr := term (+|- term)* ; term := factor (*|/ factor)* ; factor := -factor | +factor | power ;
   power := atom (^ factor)? ; atom := (expr) | number | name(args) | pi | variable
   parse() builds a small tree; compile() turns it into a per-call closure, compileRow() into a whole-row evaluator. */

export type Env = Record<string, number>;
type Fn = () => number;

export const FUNCS: Record<string, (...a: number[]) => number> = {
  sin: Math.sin, cos: Math.cos, tan: Math.tan, abs: Math.abs, sqrt: Math.sqrt, exp: Math.exp, log: Math.log, floor: Math.floor, sign: Math.sign,
  atan2: Math.atan2, min: Math.min, max: Math.max, pow: Math.pow, fract: v => v - Math.floor(v), mod: (a, b) => a - b * Math.floor(a / b),
};

type Op = '+' | '-' | '*' | '/' | '^';
type Ast = { k: 'num'; v: number } | { k: 'var'; name: string } | { k: 'bin'; op: Op; a: Ast; b: Ast } | { k: 'neg'; a: Ast } | { k: 'call'; f: string; args: Ast[] };

/** Parse s; variable names must be keys of vars. Throws on any syntax error or unknown name. */
function parse(s: string, vars: object, used?: Set<string>): Ast {
  s = s.replace(/\s+/g, ''); let i = 0;
  const ex = (): Ast => { let l = tm(); while (s[i] === '+' || s[i] === '-') { const op = s[i++] as Op; l = { k: 'bin', op, a: l, b: tm() } } return l };
  const tm = (): Ast => { let l = fc(); while (s[i] === '*' || s[i] === '/') { const op = s[i++] as Op; l = { k: 'bin', op, a: l, b: fc() } } return l };
  const fc = (): Ast => { if (s[i] === '-') { i++; return { k: 'neg', a: fc() } } if (s[i] === '+') { i++; return fc() } return pw() };
  const pw = (): Ast => { const b = at(); if (s[i] === '^') { i++; return { k: 'bin', op: '^', a: b, b: fc() } } return b };
  const at = (): Ast => {
    if (s[i] === '(') { i++; const e = ex(); if (s[i++] !== ')') throw 0; return e }
    let m = /^(\d+\.?\d*|\.\d+)/.exec(s.slice(i)); if (m) { i += m[0].length; return { k: 'num', v: +m[0] } }
    m = /^[a-z][a-z0-9]*/.exec(s.slice(i)); if (!m) throw 0; i += m[0].length; const nm = m[0];
    if (s[i] === '(') {
      i++; const args: Ast[] = []; if (s[i] !== ')') { args.push(ex()); while (s[i] === ',') { i++; args.push(ex()) } } if (s[i++] !== ')') throw 0;
      if (!FUNCS[nm]) throw 0; return { k: 'call', f: nm, args };
    }
    if (nm === 'pi') return { k: 'num', v: Math.PI }; if (!(nm in vars)) throw 0; used?.add(nm); return { k: 'var', name: nm };
  };
  const t = ex(); if (i < s.length) throw 0; return t;
}

const BIN: Record<Op, (a: number, b: number) => number> = { '+': (a, b) => a + b, '-': (a, b) => a - b, '*': (a, b) => a * b, '/': (a, b) => a / b, '^': Math.pow };

/** Compile s into a closure that reads variables from env at call time. Throws on any syntax error or unknown name.
    The variable names the expression reads are added to `used`, so callers can skip computing the others. */
export function compile(s: string, env: Env, used?: Set<string>): Fn {
  const c = (t: Ast): Fn => {
    switch (t.k) {
      case 'num': { const v = t.v; return () => v }
      case 'var': { const nm = t.name; return () => env[nm] }
      case 'neg': { const a = c(t.a); return () => -a() }
      case 'bin': {
        const a = c(t.a), b = c(t.b);
        switch (t.op) { case '+': return () => a() + b(); case '-': return () => a() - b(); case '*': return () => a() * b(); case '/': return () => a() / b(); case '^': return () => Math.pow(a(), b()) }
      }
      // falls through: unreachable, every op returns
      case 'call': {
        const f = FUNCS[t.f], A = t.args.map(c);
        // Fixed-arity closures: spreading a mapped array allocates on every call, at every pixel (2.6x slower).
        switch (A.length) {
          case 0: return () => f();
          case 1: { const [a] = A; return () => f(a()) }
          case 2: { const [a, b] = A; return () => f(a(), b()) }
          default: return () => f(...A.map(g => g()));
        }
      }
    }
  };
  return c(parse(s, env, used));
}

/* ---- Whole-row evaluation ----
   A per-pixel closure tree pays one function call per node per pixel. compileRow evaluates each node for a whole row
   in one loop instead. Nodes are constants (folded at compile time), row scalars (y, t and anything made only of
   them and constants: computed once per row) or vectors (one value per pixel, each node with its own buffer).
   Every pixel gets the same operations in the same order as compile(), so results are bit-identical. */

/** Per-row inputs: x, r and a per pixel; y and t for the whole row. Fill these, then call the evaluator. */
export interface RowEnv { x: Float64Array; r: Float64Array; a: Float64Array; y: number; t: number }
type Vec = (n: number) => Float64Array;
type Node = { k: 0; v: number } | { k: 1; f: () => number } | { k: 2; f: Vec };

/** A buffer that grows to the longest row seen. */
const buffer = () => { let b = new Float64Array(0); return (n: number) => b.length >= n ? b : (b = new Float64Array(Math.max(n, 128))) };

/** Elementwise loops per operator: vector∘vector, vector∘scalar, scalar∘vector. */
type Loop<A, B> = (o: Float64Array, a: A, b: B, n: number) => void;
const LOOPS: Record<Op, [Loop<Float64Array, Float64Array>, Loop<Float64Array, number>, Loop<number, Float64Array>]> = {
  '+': [(o, a, b, n) => { for (let i = 0; i < n; i++) o[i] = a[i] + b[i] }, (o, a, b, n) => { for (let i = 0; i < n; i++) o[i] = a[i] + b }, (o, a, b, n) => { for (let i = 0; i < n; i++) o[i] = a + b[i] }],
  '-': [(o, a, b, n) => { for (let i = 0; i < n; i++) o[i] = a[i] - b[i] }, (o, a, b, n) => { for (let i = 0; i < n; i++) o[i] = a[i] - b }, (o, a, b, n) => { for (let i = 0; i < n; i++) o[i] = a - b[i] }],
  '*': [(o, a, b, n) => { for (let i = 0; i < n; i++) o[i] = a[i] * b[i] }, (o, a, b, n) => { for (let i = 0; i < n; i++) o[i] = a[i] * b }, (o, a, b, n) => { for (let i = 0; i < n; i++) o[i] = a * b[i] }],
  '/': [(o, a, b, n) => { for (let i = 0; i < n; i++) o[i] = a[i] / b[i] }, (o, a, b, n) => { for (let i = 0; i < n; i++) o[i] = a[i] / b }, (o, a, b, n) => { for (let i = 0; i < n; i++) o[i] = a / b[i] }],
  '^': [(o, a, b, n) => { for (let i = 0; i < n; i++) o[i] = Math.pow(a[i], b[i]) }, (o, a, b, n) => { for (let i = 0; i < n; i++) o[i] = Math.pow(a[i], b) }, (o, a, b, n) => { for (let i = 0; i < n; i++) o[i] = Math.pow(a, b[i]) }],
};
/** One-argument functions over a vector, each written out with its own loop so the call inside stays monomorphic
    (one shared loop calling f would see every function and slow them all). Same functions as FUNCS. */
type Un = (o: Float64Array, a: Float64Array, n: number) => void;
const UN: Record<string, Un> = {
  sin: (o, a, n) => { for (let i = 0; i < n; i++) o[i] = Math.sin(a[i]) },
  cos: (o, a, n) => { for (let i = 0; i < n; i++) o[i] = Math.cos(a[i]) },
  tan: (o, a, n) => { for (let i = 0; i < n; i++) o[i] = Math.tan(a[i]) },
  abs: (o, a, n) => { for (let i = 0; i < n; i++) o[i] = Math.abs(a[i]) },
  sqrt: (o, a, n) => { for (let i = 0; i < n; i++) o[i] = Math.sqrt(a[i]) },
  exp: (o, a, n) => { for (let i = 0; i < n; i++) o[i] = Math.exp(a[i]) },
  log: (o, a, n) => { for (let i = 0; i < n; i++) o[i] = Math.log(a[i]) },
  floor: (o, a, n) => { for (let i = 0; i < n; i++) o[i] = Math.floor(a[i]) },
  sign: (o, a, n) => { for (let i = 0; i < n; i++) o[i] = Math.sign(a[i]) },
  fract: (o, a, n) => { for (let i = 0; i < n; i++) { const v = a[i]; o[i] = v - Math.floor(v) } },
};
/** Any other function called with one argument (min, max, pow... with a single value). */
const un = (f: (v: number) => number): Un => (o, a, n) => { for (let i = 0; i < n; i++) o[i] = f(a[i]) };

/** Compile s into a row evaluator: fill env (x, and r/a if used, for n pixels; y and t), call it with n, and read the
    returned buffer's first n values. Throws like compile(). */
export function compileRow(s: string, env: RowEnv, used?: Set<string>): Vec {
  const vec = (nd: Node): Vec => { if (nd.k === 2) return nd.f; const g = sc(nd), buf = buffer(); return n => { const o = buf(n), v = g(); o.fill(v, 0, n); return o } };
  const sc = (nd: Node): () => number => nd.k === 0 ? (v => () => v)(nd.v) : nd.k === 1 ? nd.f : () => { throw 0 };
  const c = (t: Ast): Node => {
    switch (t.k) {
      case 'num': return { k: 0, v: t.v };
      case 'var': return t.name === 'y' ? { k: 1, f: () => env.y } : t.name === 't' ? { k: 1, f: () => env.t } : { k: 2, f: () => env[t.name as 'x' | 'r' | 'a'] };
      case 'neg': {
        const a = c(t.a);
        if (a.k === 0) return { k: 0, v: -a.v }; if (a.k === 1) { const f = a.f; return { k: 1, f: () => -f() } }
        const f = a.f, buf = buffer(); return { k: 2, f: n => { const o = buf(n), x = f(n); for (let i = 0; i < n; i++) o[i] = -x[i]; return o } };
      }
      case 'bin': {
        const a = c(t.a), b = c(t.b), op = BIN[t.op];
        if (a.k === 0 && b.k === 0) return { k: 0, v: op(a.v, b.v) };
        if (a.k !== 2 && b.k !== 2) { const fa = sc(a), fb = sc(b); return { k: 1, f: () => op(fa(), fb()) } }
        const [vv, vs, sv] = LOOPS[t.op], buf = buffer();
        if (a.k === 2 && b.k === 2) { const fa = a.f, fb = b.f; return { k: 2, f: n => { const o = buf(n); vv(o, fa(n), fb(n), n); return o } } }
        if (a.k === 2) { const fa = a.f, fb = sc(b); return { k: 2, f: n => { const o = buf(n); vs(o, fa(n), fb(), n); return o } } }
        const fa = sc(a), fb = (b as { f: Vec }).f; return { k: 2, f: n => { const o = buf(n); sv(o, fa(), fb(n), n); return o } };
      }
      case 'call': {
        const f = FUNCS[t.f], A = t.args.map(c);
        if (A.every(x => x.k !== 2)) {
          // Not folded even when constant: compile() calls the function at every pixel too (same value either way).
          const G = A.map(sc);
          switch (G.length) { case 0: return { k: 1, f: () => f() }; case 1: { const [g] = G; return { k: 1, f: () => f(g()) } } case 2: { const [g, h] = G; return { k: 1, f: () => f(g(), h()) } } default: return { k: 1, f: () => f(...G.map(g => g())) } }
        }
        const buf = buffer();
        if (A.length === 1) { const g = (A[0] as { f: Vec }).f, u = UN[t.f] ?? un(f); return { k: 2, f: n => { const o = buf(n); u(o, g(n), n); return o } } }
        const V = A.map(vec);
        if (A.length === 2) { const [g, h] = V; return { k: 2, f: n => { const o = buf(n), p = g(n), q = h(n); for (let i = 0; i < n; i++) o[i] = f(p[i], q[i]); return o } } }
        return { k: 2, f: n => { const o = buf(n), P = V.map(g => g(n)); for (let i = 0; i < n; i++) o[i] = f(...P.map(p => p[i])); return o } };
      }
    }
  };
  return vec(c(parse(s, env, used)));
}
