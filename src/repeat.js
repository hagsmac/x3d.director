// <Repeat>: a shorthand the Director may write so that a short reply can describe hundreds of shapes. The page expands it to
// plain X3D before anything else sees it: the check, both engines, the converter and "copy X3D" only ever get the expanded X3D.
//   <Repeat var="i" count="24"> ... DEF="P{i}" translation="{3*cos(2*pi*i/24)} 0 {3*sin(2*pi*i/24)}" ... </Repeat>
// {expr} works inside a Repeat only: numbers, the loop variables, pi, + - * / % ^, parentheses, commas, and the functions below.
// The expressions are parsed here; nothing is ever evaluated as script.
(() => {
  const MAX_CHARS = 8000000, MAX_COUNT = 5000;
  const F = { sin: Math.sin, cos: Math.cos, tan: Math.tan, sqrt: Math.sqrt, abs: Math.abs, floor: Math.floor, round: Math.round, exp: Math.exp, min: Math.min, max: Math.max, atan2: Math.atan2,
    mod: (a, b) => ((a % b) + b) % b, step: (edge, x) => (x >= edge ? 1 : 0), rand: (k) => { const s = Math.sin(k * 12.9898) * 43758.5453; return s - Math.floor(s); } };
  const num = (v) => { if (!Number.isFinite(v)) throw new Error('a Repeat expression is not a number'); return String(Math.round(v * 1e5) / 1e5); };
  function hsv(h, s, v) { const f = (k) => { const q = (k + (((h % 1) + 1) % 1) * 6) % 6; return v - v * s * Math.max(0, Math.min(q, 4 - q, 1)); }; return [f(5), f(3), f(1)]; }
  function evaluate(src, env) {
    const tok = src.match(/\d+\.?\d*(?:e[+-]?\d+)?|\.\d+|[A-Za-z_]\w*|[-+*/%^(),]|\S/gi) || []; let p = 0;
    const bad = () => { throw new Error('cannot read the Repeat expression {' + src.slice(0, 60) + '}'); };
    const eat = (t) => (tok[p] === t ? (p++, true) : false);
    function args() { const a = []; if (!eat('(')) bad(); if (eat(')')) return a; do a.push(sum()); while (eat(',')); if (!eat(')')) bad(); return a; }
    function atom() {
      const t = tok[p++]; if (t === undefined) bad();
      if (/^[\d.]/.test(t)) return Number(t);
      if (t === '(') { const v = sum(); if (!eat(')')) bad(); return v; }
      if (t === 'pi' || t === 'PI') return Math.PI;
      if (Object.hasOwn(env, t)) return env[t];
      if (Object.hasOwn(F, t)) return F[t](...args());
      return bad();
    }
    function pow() { const a = atom(); return eat('^') ? Math.pow(a, unary()) : a; }
    function unary() { return eat('-') ? -unary() : eat('+') ? unary() : pow(); }
    function prod() { let a = unary(); for (;;) { if (eat('*')) a *= unary(); else if (eat('/')) a /= unary(); else if (eat('%')) a = F.mod(a, unary()); else return a; } }
    function sum() { let a = prod(); for (;;) { if (eat('+')) a += prod(); else if (eat('-')) a -= prod(); else return a; } }
    if (tok[0] === 'hsv') { p = 1; const a = args(); if (p !== tok.length || a.length !== 3) bad(); return hsv(...a).map(num).join(' '); }
    const v = sum(); if (p !== tok.length) bad(); return num(v);
  }
  const OPEN = /<Repeat\b([^>]*)>/g;
  function expand(text, env = {}, budget = { left: MAX_CHARS }) {
    let out = '', at = 0; OPEN.lastIndex = 0;
    const plain = (s) => { const r = Object.keys(env).length ? s.replace(/\{([^{}]*)\}/g, (_, e) => evaluate(e, env)) : s; budget.left -= r.length; if (budget.left < 0) throw new Error('the scene expands past ' + MAX_CHARS + ' characters'); return r; };
    for (;;) {
      OPEN.lastIndex = at; const m = OPEN.exec(text); if (!m) return out + plain(text.slice(at));
      out += plain(text.slice(at, m.index));
      const start = OPEN.lastIndex, tag = /<Repeat\b[^>]*>|<\/Repeat>/g; tag.lastIndex = start; let depth = 1, e;
      while (depth && (e = tag.exec(text))) depth += e[0][1] === '/' ? -1 : 1;
      if (depth) throw new Error('a <Repeat> is not closed');
      const attr = (n) => (m[1].match(new RegExp('\\b' + n + '\\s*=\\s*["\']([^"\']*)["\']')) || [])[1];
      const name = attr('var') || 'i', count = Number(plain(attr('count') || '').trim());
      if (!/^[A-Za-z_]\w*$/.test(name) || name === 'pi' || Object.hasOwn(F, name)) throw new Error('a <Repeat> has a bad var');
      if (!Number.isInteger(count) || count < 1 || count > MAX_COUNT) throw new Error('a <Repeat> count must be 1 to ' + MAX_COUNT);
      for (let k = 0; k < count; k++) out += expand(text.slice(start, e.index), Object.assign({}, env, { [name]: k }), budget);
      at = tag.lastIndex;
    }
  }
  window.Repeat = { expand };
})();
