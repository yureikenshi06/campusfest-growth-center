/** Small safe arithmetic evaluator (no eval). Supports + - * / ^ %, parentheses, unary minus, and min/max/round/sqrt/abs/floor/ceil. */
const FN: Record<string, (...a: number[]) => number> = {
  min: Math.min, max: Math.max, sqrt: Math.sqrt, abs: Math.abs, floor: Math.floor, ceil: Math.ceil,
  round: (x: number, d = 0) => Math.round(x * 10 ** d) / 10 ** d,
};
export function evaluate(src: string): number {
  const s = src.replace(/,(?=\d{3}\b)/g, "").replace(/₹|rs\.?/gi, "");
  let i = 0;
  const ws = () => { while (s[i] === " ") i++; };
  const peek = () => (ws(), s[i]);
  function primary(): number {
    const c = peek();
    if (c === "(") { i++; const v = expr(); if (peek() !== ")") throw new Error("missing )"); i++; return v; }
    if (c === "-") { i++; return -factor(); }
    if (c === "+") { i++; return factor(); }
    const m = /^(\d+(\.\d+)?|\.\d+)([eE][-+]?\d+)?/.exec(s.slice(i));
    if (m) { i += m[0].length; let v = parseFloat(m[0]); if (peek() === "%") { i++; v /= 100; } return v; }
    const f = /^[a-z]+/i.exec(s.slice(i));
    if (f && FN[f[0].toLowerCase()]) {
      i += f[0].length;
      if (peek() !== "(") throw new Error("expected ( after " + f[0]);
      i++;
      const args = [expr()];
      while (peek() === ",") { i++; args.push(expr()); }
      if (peek() !== ")") throw new Error("missing )");
      i++;
      return FN[f[0].toLowerCase()](...args);
    }
    throw new Error(`unexpected '${s.slice(i, i + 8)}'`);
  }
  function factor(): number {
    const b = primary();
    if (peek() === "^") { i++; return Math.pow(b, factor()); }
    return b;
  }
  function term(): number {
    let v = factor();
    for (;;) {
      const c = peek();
      if (c === "*") { i++; v *= factor(); } else if (c === "/") { i++; const d = factor(); if (d === 0) throw new Error("division by zero"); v /= d; } else return v;
    }
  }
  function expr(): number {
    let v = term();
    for (;;) {
      const c = peek();
      if (c === "+") { i++; v += term(); } else if (c === "-") { i++; v -= term(); } else return v;
    }
  }
  const v = expr();
  if (peek() !== undefined) throw new Error(`unexpected '${s.slice(i)}'`);
  if (!Number.isFinite(v)) throw new Error("result is not finite");
  return Math.round(v * 1e6) / 1e6;
}
