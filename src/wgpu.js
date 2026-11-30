// The third engine: x3d.wgpu (Rust, compiled to WebAssembly) on WebGPU, or on WebGL2 where the browser has no WebGPU. The
// WebAssembly is inlined (gzip, base64) and its glue is imported from a blob, because an artifact may not fetch anything.
(() => {
  const $ = (id) => document.getElementById(id), STRIDE = 12;
  const W = window.Wgpu = { v: null, backend: '', t0: 0, values: null, moved: false, error: '', watching: 0 };
  const bytes = (b64) => { const s = atob(b64), u = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) u[i] = s.charCodeAt(i); return u; };
  W.ready = (async () => {
    try {
      const gz = bytes($('wgpu-wasm').textContent.trim()); $('wgpu-wasm').remove();
      const wasm = await new Response(new Blob([gz]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
      const url = URL.createObjectURL(new Blob([$('wgpu-js').textContent], { type: 'text/javascript' })), m = await import(url);
      URL.revokeObjectURL(url); await m.default({ module_or_path: wasm });
      let c = $('wg'), why = 'this browser has no WebGPU';
      const force = new URLSearchParams(location.search).get('wgpu');   // ?wgpu=gl tries the fallback
      try { if (force === 'gl') throw new Error('asked for WebGL2'); W.v = await m.Viewer.create(c, 'webgpu'); W.backend = 'WebGPU'; }
      catch (e) { why = String(e.message || e); const d = c.cloneNode(); c.replaceWith(d); c = d; W.v = await m.Viewer.create(c, 'gl'); W.backend = 'WebGL2'; W.error = why; }
      W.canvas = c; input(c); W.size(); return true;
    } catch (e) { W.error = String(e.message || e); W.v = null; console.warn('x3d.wgpu', e); return false; }
  })();
  W.size = () => { const c = W.canvas; if (!c || !W.v) return; const k = Math.min(2, devicePixelRatio || 1), w = Math.max(1, Math.round(c.clientWidth * k)), h = Math.max(1, Math.round(c.clientHeight * k)); if (c.width !== w || c.height !== h) { c.width = w; c.height = h; W.v.resize(w, h); } };
  W.load = async (xml, lines) => {
    if (!(await W.ready)) return false;
    W.values = null; W.moved = false;
    W.summary = W.v.load_scene(xml); W.watching = W.v.watch(lines.join('\n')); W.losses = W.v.losses().split('\n').filter(Boolean);
    if (W.backend === 'WebGL2' && /<ParticleSystem\b/.test(xml)) W.losses.push('ParticleSystem (needs WebGPU compute)');
    W.t0 = Date.now() / 1000; return true;
  };
  let said = 0, ms = 0;   // ms: the whole frame on the CPU, event graph included, smoothed
  W.frame = () => {
    if (!W.v) return;
    try {
      const t0 = performance.now(); W.size(); W.v.frame(Math.max(0, Date.now() / 1000 - W.t0));
      const t = performance.now(); ms += (t - t0 - ms) * 0.1; W.values = W.v.readings(); if (t - said > 500) { said = t; const s = W.v.stats();
        $('wstats').textContent = s[0] + ' draw calls' + (s[1] ? ' (+' + s[1] + ' shapes instanced)' : '') + (s[4] ? ' · ' + Math.round(s[4]).toLocaleString('en') + ' GPU particles' : '') + ' · ' + ms.toFixed(1) + ' ms CPU'; }
    } catch (e) { W.error = String(e.message || e); W.v = null; $('wstats').textContent = 'stopped: ' + W.error.slice(0, 120); }
  };
  W.click = (def) => (W.v ? W.v.click(def) : 0);
  W.option = (k, x) => { if (W.v) try { W.v.set_option(k, x); } catch (e) { console.warn(e); } };
  // one channel's clock fraction (null = its clock is not running) and value, in the referee's own form
  W.fraction = (i) => { const f = W.values ? W.values[i * STRIDE] : -1; return f >= 0 ? f : null; };
  W.read = (ch, i) => {
    const v = W.values, o = i * STRIDE; if (!v || v[o + 1] !== 1) return null;
    if (ch.kind === 'vis') return [ch.eq !== undefined && ch.eq !== null ? +(v[o + 2] === 1 && !!ch.childVisible) : +(v[o + 2] === 1)];
    if (ch.kind === 'mat') return ch.field === 'emissiveFactor' ? [v[o + 2], v[o + 3], v[o + 4]] : [v[o + 2], v[o + 3], v[o + 4], v[o + 5]];
    const at = ch.field === 'rotation' ? [5, 9] : ch.field === 'scale' ? [9, 12] : [2, 5]; return Array.from(v.subarray(o + at[0], o + at[1]));
  };
  W.line = (ch) => [ch.ts, ...(ch.kind === 'vis' ? (ch.eq !== undefined && ch.eq !== null ? ['switch', ch.def, ch.eq] : ['visible', ch.def])
    : ch.kind === 'mat' ? ['mat', ch.def, ch.field === 'emissiveFactor' ? 'emissive' : 'base', ch.matType === 'UnlitMaterial' ? 'unlit' : 'lit'] : ['trs', ch.def, ch.field])].join('\t');
  function input(c) {
    let d = null;
    c.addEventListener('pointerdown', (e) => { d = { x: e.clientX, y: e.clientY, far: 0 }; c.setPointerCapture(e.pointerId); });
    c.addEventListener('pointermove', (e) => { if (!d) return; const dx = e.clientX - d.x, dy = e.clientY - d.y; d.x = e.clientX; d.y = e.clientY; d.far += Math.abs(dx) + Math.abs(dy); if (d.far < 5) return; W.moved = true; if (e.shiftKey) W.v.pan(dx, dy); else W.v.orbit(dx, dy); });
    c.addEventListener('pointerup', (e) => { const was = d; d = null; if (was && was.far < 5 && W.onclick) { const r = c.getBoundingClientRect(); W.onclick((e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height); } });
    c.addEventListener('wheel', (e) => { e.preventDefault(); W.moved = true; W.v.zoom(-Math.sign(e.deltaY)); }, { passive: false });
  }
})();
