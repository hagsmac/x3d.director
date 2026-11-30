// Power: draw only what is being looked at. And the Gobbler tab: v7 of the Gobbler Gyroscope, loaded the first time it is opened.
(() => {
  const { $, el, put } = window.Stage, Power = window.Power;
  // ---------- which engines draw ---------------------------------------------------------------------------------------
  const NAMES = { x: 'X_ITE', g: 'Babylon.js', w: 'x3d.wgpu' }, PANES = { x: '.pane.x', g: '.pane.g', w: '.pane.w' };
  let solo = null, seen = true, gobOn = false, xOn = true;
  function apply() {
    const all = Power.busy > 0, stage = !gobOn && (seen || all), was = Power.on;
    Power.on = { x: stage && (all || !solo || solo === 'x'), g: stage && (all || !solo || solo === 'g'), w: stage && (all || !solo || solo === 'w') };
    if (Power.on.x !== xOn) { xOn = Power.on.x; try { xOn ? XB.beginUpdate() : XB.endUpdate(); } catch (e) { xOn = true; } }
    if (['x', 'g', 'w'].some((k) => Power.on[k] && !was[k])) Power.resumed = performance.now() / 1000;
    const live = Object.keys(NAMES).filter((k) => Power.on[k]).map((k) => NAMES[k]); if (gobOn) live.push('the Gobbler');
    $('powerNote').textContent = 'drawing now: ' + (live.join(', ') || 'nothing') + (all && !gobOn ? ' (a grade is running)' : '');
    $('powerNote2').textContent = $('powerNote').textContent;
  }
  Power.changed = apply;
  new IntersectionObserver((es) => { seen = es[es.length - 1].isIntersecting; apply(); }, { rootMargin: '80px' }).observe(document.querySelector('.stage'));
  document.querySelectorAll('[data-solo]').forEach((b) => b.addEventListener('click', () => {
    solo = b.dataset.solo || null; document.querySelectorAll('[data-solo]').forEach((x) => x.classList.toggle('on', x === b));
    document.querySelector('.stage').classList.toggle('one', !!solo);
    for (const k in PANES) document.querySelector(PANES[k]).hidden = !!solo && solo !== k;
    $('refPaused').hidden = !solo; apply(); requestAnimationFrame(() => { engine.resize(); window.dispatchEvent(new Event('resize')); });
  }));

  // ---------- the Gobbler ----------------------------------------------------------------------------------------------
  // v6's scripts run unchanged in a function whose requestAnimationFrame, fetch and location are ours: leaving the tab stops
  // every one of their loops, and their data is read from this artifact's own files.
  let started = null, waiting = [];
  const raf = (f) => (gobOn ? requestAnimationFrame((t) => (gobOn ? f(t) : waiting.push(f))) : waiting.push(f));
  const gobFetch = (u, o) => fetch('gobbler/' + u, o);
  const text = async (u) => { const r = await gobFetch(u); if (!r.ok) throw new Error(u + ': ' + r.status); return r.text(); };
  const gobBird = async () => { const b = atob(await text('bird.txt')), u = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) u[i] = b.charCodeAt(i); return new Response(new Blob([u]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer(); };
  async function start() {
    const note = $('gobNote'); note.textContent = 'loading the Gobbler…';
    const [css, js, data] = await Promise.all([text('app.css'), text('app.js'), gobFetch('data.json').then((r) => r.json())]);
    const st = document.createElement('style'); st.textContent = css; document.head.append(st);
    // an inline script, not a file: the page's own globals stay out of it
    window.__gob = { raf, fetch: gobFetch, gobBird, location: { search: '' } };
    const s = document.createElement('script'); s.textContent = '(function(requestAnimationFrame, fetch, gobBird, location){\n' + js + '\n})(__gob.raf, __gob.fetch, __gob.gobBird, __gob.location);'; document.body.append(s);
    if (!window.GobblerSwarm) throw new Error('the Gobbler\'s script did not run');
    const host = $('gobHost'), S = window.GobblerSwarm; document.body.classList.add('swarm-solo', 'ouro');
    S.opts.bloom = 0.5; S.opts.exposure = 0.95;
    await S.start({ canvas: $('swarm-canvas'), solo: true });
    GobblerSwarmHUD.mount(host, { solo: true, full: true }); GobblerSwarmPipe.mount(host, { solo: true });
    const lab = $('swarm-lab'); if (lab) lab.classList.add('folded');
    const o = await GobblerOuroboros.start(host); if (o.ready) { GobblerOuroborosHUD.mount(host, { solo: true }); await GobblerV5.start(host, { solo: true }); }
    info(data); setInterval(watch, 1000); note.textContent = '';
    if (!S.ready) throw new Error(S.error || 'no renderer');
  }
  // fewer replicas when this machine cannot keep up (30,000 is the recorded fleet size; the labels follow the real count)
  let shownAt = 0, slow = 0, steps = [30000, 15000, 8000], at = 0;
  function watch() {
    const S = window.GobblerSwarm; if (!gobOn || document.hidden || !S || !S.ready) { slow = 0; return; }
    slow = performance.now() - shownAt > 8000 && S.fps && S.fps < 24 ? slow + 1 : 0;
    if (slow >= 6 && at < steps.length - 1) { at++; slow = 0; S.setCount(steps[at]); const r = S.renderer(); if (r && r.warm) r.warm(900); }
    $('gobStat').textContent = (S.backend === 'webgpu' ? 'WebGPU compute' : 'WebGL2, CPU twin') + ' · ' + S.n.toLocaleString('en') + ' replicas, 60,000 serpent particles, 2 birds instanced · ' + S.fps + ' fps' + (at ? ' · reduced to keep up' : '');
  }
  function info(D) {
    const v = D.v7, S = window.GobblerSwarm, focus = (i) => { S.opts.focusLoop = S.opts.focusLoop === i ? -1 : i; document.querySelectorAll('.gobloop').forEach((x, k) => x.classList.toggle('on', S.opts.focusLoop === k)); };
    put($('gobInfo'),
      el('div', { class: 'box' }, el('h2', null, 'What changed since v6 (25 Nov)'),
        [['Failure modes in the Loom', v.fm_v6 + ' → ' + v.fm_now, 'LOOM-v1.md at 888a1b3, counted as v6 counted it at da11c60'], ['Laws', String(v.laws), 'unchanged'], ['Commits since 18 Nov', String(v.commits), 'seven public repos, no merges, GitHub, 30 Nov'], ['Lanes', v.lanes_v6 + ' → ' + v.lanes, 'x3d.wgpu in the browser, Blender ROUTEs, the Director'],
          ['The bird', 'solid, lit, instanced', 'v6 drew it as see-through light without depth'], ['The stage', 'one renderer', 'the other engines on this page are stopped while it plays']]
          .map(([a, b, c]) => el('div', { class: 'gobfact' }, el('b', null, b), el('span', null, a), el('small', null, c)))),
      el('div', { class: 'box' }, el('h2', null, 'How to read it'), el('p', null, 'The serpent is one loop, tail to head: raw sweep, typed records, the Assayer\'s gate, admitted knowledge, the sci-viz lens, actions. The head closes on the tail: what the Gobbler ships is what it reads next. Each spark on a hoop is one replica of the recorded Gobbler graph; red is a refusal going back.'),
        el('p', null, el('b', null, 'What is real. '), 'The branch rates are counts from five recorded simulated days (240 cycles, no model was called). The replicas are a simulation at those rates. Lane grades are a claim about the repositories, with evidence paths; “envisioned” means nothing exists yet. Stream density shows the grade, not a flow.'),
        el('p', { class: 'rec' }, 'Keys: G bird, L lanes, O serpent, P pipeline, H hide the panels. Drag to orbit, wheel to zoom, double-click to let it turn.')),
      el('div', { class: 'box wide' }, el('h2', null, 'The ten flywheels'), el('div', { class: 'rec' }, 'Click one to light its hoop. Each loop and its gain is the graph\'s own claim: graded Suspected, provenance simulated.'),
        el('div', { class: 'gobloops' }, D.loops.map((l, i) => el('button', { class: 'gobloop', onclick: () => focus(i) }, el('b', null, l.name), el('small', null, l.steps.join(' → ')), el('span', null, l.gain))))));
  }
  window.Gob = { async show(on) {
    gobOn = on; shownAt = performance.now(); document.body.classList.toggle('gob-on', on); apply();
    if (!on) return;
    const w = waiting; waiting = []; w.forEach((f) => raf(f));
    if (!started) { started = start(); try { await started; } catch (e) { started = null; $('gobNote').textContent = 'The Gobbler could not start: ' + String(e.message || e).slice(0, 200); } }
  } };
  // its keys must not fire while another tab is open
  window.addEventListener('keydown', (e) => { if (!gobOn && /^[glophGLOPH]$/.test(e.key) && started && !/input|textarea|select/i.test(e.target.tagName)) e.stopImmediatePropagation(); }, true);
  document.querySelectorAll('.tab').forEach((t) => t.addEventListener('click', () => Gob.show(t.dataset.tab === 'gobbler')));
  $('gobFull').addEventListener('click', () => { const h = $('gobHost'); if (document.fullscreenElement) document.exitFullscreen(); else if (h.requestFullscreen) h.requestFullscreen().catch(() => {}); });
  $('gobClean').addEventListener('click', () => document.body.classList.toggle('clean'));
  apply();
})();
