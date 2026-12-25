/** Compile an arithmetic expression in X (numbers, + - * /, brackets). Throws on anything else; never uses eval. */
export function compile(text: string): (x: number) => number {
  const src = text.replace(/\s+/g, '').replace(/,/g, '.').toUpperCase();
  let i = 0;
  type F = (x: number) => number;
  const fail = (): never => { throw new Error(`Unsupported formula: ${text}`); };
  const atom = (): F => {
    if (src[i] === '(') {
      i++;
      const f = sum();
      if (src[i++] !== ')') fail();
      return f;
    }
    if (src[i] === '-') { i++; const f = atom(); return (x) => -f(x); }
    if (src[i] === '+') { i++; return atom(); }
    if (src[i] === 'X' && !/[A-Z0-9]/.test(src[i + 1] ?? '')) { i++; return (x) => x; }
    const m = /^(\d+\.?\d*|\.\d+)(E[+-]?\d+)?/.exec(src.slice(i));
    if (!m) return fail();
    i += m[0].length;
    const v = Number(m[0]);
    return () => v;
  };
  const product = (): F => {
    let f = atom();
    while (src[i] === '*' || src[i] === '/') {
      const op = src[i++];
      const a = f;
      const b = atom();
      f = op === '*' ? (x) => a(x) * b(x) : (x) => a(x) / b(x);
    }
    return f;
  };
  function sum(): F {
    let f = product();
    while (src[i] === '+' || src[i] === '-') {
      const op = src[i++];
      const a = f;
      const b = product();
      f = op === '+' ? (x) => a(x) + b(x) : (x) => a(x) - b(x);
    }
    return f;
  }
  const f = sum();
  if (i !== src.length || !src) fail();
  return f;
}

/** Inverse of a compiled formula over a raw range. Linear formulas are solved exactly, others by bisection. */
export function invert(f: (x: number) => number, lo: number, hi: number): (y: number) => number {
  const a = f(1) - f(0);
  const b = f(0);
  const isLinear = [2, 7, 100].every((x) => Math.abs(f(x) - (a * x + b)) <= 1e-9 * Math.max(1, Math.abs(f(x))));
  if (isLinear) {
    if (a === 0) throw new Error('The formula is constant');
    return (y) => (y - b) / a;
  }
  const from = Number.isFinite(f(lo)) ? lo : lo + 1; // e.g. 14.7/X
  const up = f(hi) > f(from);
  const steps = Array.from({ length: 65 }, (_, i) => f(from + ((hi - from) * i) / 64));
  if (steps.some((v, i) => i > 0 && (!Number.isFinite(v) || (up ? v < steps[i - 1] : v > steps[i - 1])))) throw new Error('The formula cannot be inverted');
  return (y) => {
    let l = from;
    let h = hi;
    for (let k = 0; k < 60; k++) {
      const m = (l + h) / 2;
      if (up ? f(m) < y : f(m) > y) l = m;
      else h = m;
    }
    return (l + h) / 2;
  };
}
