// <Bake>: merge the static shapes inside it into a few coloured meshes, so a scene can hold thousands of pieces and still play.
//   <Bake> ...Transform / Group / Shape, nothing animated... </Bake>   ->   one Shape (IndexedFaceSet with per-face Color) per look
// Like <Repeat>, it is expanded to plain X3D before the check, the engines and the converter. A Material with a DEF (or USE)
// keeps its own mesh, so a ROUTE can still animate its colour. Put a Bake inside an animated Transform to move the whole mesh.
(() => {
  const fmt = (v) => String(Math.round(v * 1000) / 1000), nums = (s, d) => (s === undefined ? d : s.trim().split(/[\s,]+/).map(Number));
  const ident = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0];          // 3x4, row major
  const mul = (a, b) => { const o = []; for (let r = 0; r < 3; r++) for (let c = 0; c < 4; c++) o.push(a[r * 4] * b[c] + a[r * 4 + 1] * b[4 + c] + a[r * 4 + 2] * b[8 + c] + (c === 3 ? a[r * 4 + 3] : 0)); return o; };
  function local(a) {
    const t = nums(a.translation, [0, 0, 0]), s = nums(a.scale, [1, 1, 1]); let [x, y, z, w] = nums(a.rotation, [0, 0, 1, 0]);
    const l = Math.hypot(x, y, z) || 1; x /= l; y /= l; z /= l; const c = Math.cos(w), n = Math.sin(w), k = 1 - c;
    return [(c + x * x * k) * s[0], (x * y * k - z * n) * s[1], (x * z * k + y * n) * s[2], t[0], (y * x * k + z * n) * s[0], (c + y * y * k) * s[1], (y * z * k - x * n) * s[2], t[1], (z * x * k - y * n) * s[0], (z * y * k + x * n) * s[1], (c + z * z * k) * s[2], t[2]];
  }
  // geometry: points and faces (counter-clockwise from outside)
  function tube(n, rings, caps) {   // rings: [radius, y] from top to bottom
    const P = [], F = []; rings.forEach(([r, y]) => { for (let i = 0; i < n; i++) { const a = 2 * Math.PI * i / n; P.push([r * Math.cos(a), y, r * Math.sin(a)]); } });
    for (let q = 0; q + 1 < rings.length; q++) for (let i = 0; i < n; i++) { const j = (i + 1) % n, a = q * n + i, b = q * n + j, c = a + n, d = b + n; if (rings[q][0] < 1e-6) F.push([a, d, c]); else if (rings[q + 1][0] < 1e-6) F.push([a, b, c]); else F.push([a, b, d, c]); }
    if (caps) { if (rings[0][0] > 1e-6) F.push([...Array(n).keys()].reverse()); if (rings[rings.length - 1][0] > 1e-6) F.push([...Array(n).keys()].map((i) => (rings.length - 1) * n + i)); }
    return [P, F];
  }
  const GEO = {
    Box: (a) => { const [x, y, z] = nums(a.size, [2, 2, 2]).map((v) => v / 2); return [[[-x, -y, -z], [x, -y, -z], [x, y, -z], [-x, y, -z], [-x, -y, z], [x, -y, z], [x, y, z], [-x, y, z]], [[4, 5, 6, 7], [1, 0, 3, 2], [5, 1, 2, 6], [0, 4, 7, 3], [7, 6, 2, 3], [0, 1, 5, 4]]]; },
    Cylinder: (a) => { const r = +(a.radius ?? 1), h = +(a.height ?? 2) / 2; return tube(10, [[r, h], [r, -h]], true); },
    Cone: (a) => { const r = +(a.bottomRadius ?? 1), h = +(a.height ?? 2) / 2; return tube(10, [[0, h], [r, -h]], true); },
    Sphere: (a) => { const r = +(a.radius ?? 1); return tube(8, [0, 1, 2, 3, 4, 5].map((k) => { const t = Math.PI * k / 5; return [r * Math.sin(t), r * Math.cos(t)]; }), false); },
  };
  const TAG = /<(\/?)([A-Za-z][\w:]*)((?:\s+[\w:.-]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/?)>/g;
  function tree(text) {
    const root = { tag: '', a: {}, kids: [] }, stack = [root]; let m; TAG.lastIndex = 0;
    while ((m = TAG.exec(text))) {
      if (m[1]) { if (stack.length < 2 || stack.pop().tag !== m[2]) throw new Error('<Bake>: </' + m[2] + '> does not match'); continue; }
      const a = {}; for (const x of m[3].matchAll(/([\w:.-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) a[x[1]] = x[2] ?? x[3];
      const n = { tag: m[2], a, kids: [], raw: m[0] }; stack[stack.length - 1].kids.push(n); if (!m[4]) stack.push(n);
    }
    if (stack.length > 1) throw new Error('<Bake>: <' + stack[stack.length - 1].tag + '> is not closed'); return root;
  }
  function bake(inner) {
    const groups = new Map(); let pieces = 0;
    (function walk(n, M) {
      if (n.tag === 'Shape') {
        const ap = n.kids.find((k) => k.tag === 'Appearance'), mt = ap && ap.kids.find((k) => /^(Material|PhysicalMaterial|UnlitMaterial)$/.test(k.tag)), g = n.kids.find((k) => GEO[k.tag]);
        if (!mt || !g) throw new Error('<Bake>: a Shape needs a Material and a Box, Cylinder, Cone or Sphere');
        const own = mt.a.DEF || mt.a.USE, field = mt.tag === 'Material' ? 'diffuseColor' : mt.tag === 'PhysicalMaterial' ? 'baseColor' : 'emissiveColor';
        const key = own ? 'own ' + own : mt.tag + JSON.stringify(Object.assign({}, mt.a, { [field]: '' }));
        let G = groups.get(key); if (!G) groups.set(key, G = { mt, own, field, P: [], F: [], C: new Map(), CI: [] }); if (own && mt.a.DEF) G.mt = mt;
        const col = mt.a[field] || (field === 'emissiveColor' ? '1 1 1' : '0.8 0.8 0.8'); if (!G.C.has(col)) G.C.set(col, G.C.size);
        const [P, F] = GEO[g.tag](g.a), base = G.P.length;
        const flip = M[0] * (M[5] * M[10] - M[6] * M[9]) - M[1] * (M[4] * M[10] - M[6] * M[8]) + M[2] * (M[4] * M[9] - M[5] * M[8]) < 0;
        for (const [x, y, z] of P) G.P.push([0, 4, 8].map((r) => fmt(M[r] * x + M[r + 1] * y + M[r + 2] * z + M[r + 3])).join(' '));
        for (const f of F) { G.F.push((flip ? [...f].reverse() : f).map((i) => i + base).join(' ') + ' -1'); G.CI.push(G.C.get(col)); }
        pieces++; return;
      }
      if (n.tag && n.tag !== 'Transform' && n.tag !== 'Group') throw new Error('<Bake>: ' + n.tag + ' cannot be baked');
      if (n.a.USE || (n.tag === 'Transform' && (n.a.center || n.a.scaleOrientation))) throw new Error('<Bake>: USE, center and scaleOrientation cannot be baked');
      const N = n.tag === 'Transform' ? mul(M, local(n.a)) : M; for (const k of n.kids) walk(k, N);
    })(tree(inner), ident);
    let out = ''; const attrs = (a) => Object.entries(a).map(([k, v]) => ` ${k}="${v}"`).join('');
    for (const G of groups.values()) {
      const a = Object.assign({}, G.mt.a), color = !G.own && G.field !== 'emissiveColor'; if (color) a[G.field] = '1 1 1';
      const many = color || (!G.own && G.C.size > 1);
      if (many) a[G.field] = '1 1 1';   // X3D's Color replaces the material colour; the bridge multiplies the two, so make that factor white
      out += `<Shape><Appearance><${G.mt.tag}${attrs(a)}/></Appearance><IndexedFaceSet solid="true"${many ? ` colorPerVertex="false" colorIndex="${G.CI.join(' ')}"` : ''} coordIndex="${G.F.join(' ')}"><Coordinate point="${G.P.join(' ')}"/>${many ? `<Color color="${[...G.C.keys()].join(' ')}"/>` : ''}</IndexedFaceSet></Shape>`;
    }
    return { x3d: out, pieces };
  }
  function expand(text) {
    let pieces = 0; if (/<Bake\b[^>]*>(?:(?!<\/Bake>)[\s\S])*<Bake\b/.test(text)) throw new Error('a <Bake> cannot hold another <Bake>');
    const x3d = text.replace(/<Bake\b[^>]*>([\s\S]*?)<\/Bake>/g, (_, inner) => { const r = bake(inner); pieces += r.pieces; return r.x3d; });
    if (/<\/?Bake\b/.test(x3d)) throw new Error('a <Bake> is not closed'); return { x3d, pieces };
  }
  window.Bake = { expand };
  // <InstancedShapes translation="..." rotation="..." scale="..." color="..."> Shapes </InstancedShapes>: a project extension (not
  // X3D 4.0) that x3d.wgpu draws with GPU instancing. The other engines get a <Bake> of Transforms, which is plain X3D.
  const NATIVE = new Map();
  function instances(text) {
    return text.replace(/<InstancedShapes\b([^>]*)>([\s\S]*?)<\/InstancedShapes>/g, (_, at, kids) => {
      const list = (n, w) => { const m = at.match(new RegExp('\\b' + n + '\\s*=\\s*["\']([^"\']*)["\']')), v = m ? m[1].trim().split(/[\s,]+/) : []; return (i) => (v.length >= (i + 1) * w && v[0] !== '' ? v.slice(i * w, (i + 1) * w).join(' ') : null); };
      const T = list('translation', 3), R = list('rotation', 4), S = list('scale', 3), C = list('color', 3); let out = '';
      for (let i = 0; T(i); i++) {
        const c = C(i), k = c ? kids.replace(/<(Material|UnlitMaterial|PhysicalMaterial)\b([^>]*?)(\/?)>/g, (_m, tag, a, end) => { const f = tag === 'Material' ? 'diffuseColor' : tag === 'UnlitMaterial' ? 'emissiveColor' : 'baseColor'; return '<' + tag + a.replace(new RegExp('\\s' + f + '\\s*=\\s*["\'][^"\']*["\']'), '') + ' ' + f + '="' + c + '"' + end + '>'; }) : kids;
        out += '<Transform translation="' + T(i) + '"' + (R(i) ? ' rotation="' + R(i) + '"' : '') + (S(i) ? ' scale="' + S(i) + '"' : '') + '>' + k + '</Transform>';
      }
      return '<Bake>' + out + '</Bake>';
    });
  }
  // X_ITE reads a ParticleSystem only when the file declares its component
  const declare = (t) => (!/<ParticleSystem\b/.test(t) || /name=["']ParticleSystems["']/.test(t) ? t : /<head\b[^>]*>/.test(t) ? t.replace(/<head\b[^>]*>/, '$&<component name="ParticleSystems" level="3"/>') : t.replace(/<Scene\b/, '<head><component name="ParticleSystems" level="3"/></head><Scene'));
  function macro(t) {
    const r = declare(window.Repeat.expand(t)); if (!/<InstancedShapes\b/.test(r)) return expand(r);
    const out = expand(instances(r)); NATIVE.set(out.x3d, expand(r).x3d); if (NATIVE.size > 4) NATIVE.delete(NATIVE.keys().next().value); return out;
  }
  // native(x): the X3D x3d.wgpu plays for an expanded scene (the same text, unless it had InstancedShapes)
  window.Macro = { expand: (t) => macro(t).x3d, native: (x) => NATIVE.get(x) || x, pieces: (t) => { const r = macro(t); return r.pieces + (r.x3d.match(/<Shape\b/g) || []).length; } };
})();
