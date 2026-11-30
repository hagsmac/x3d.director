'use strict';
// The Director edition's stage: X_ITE plays the X3D, Babylon.js plays the glTF + KHR_interactivity made from it, and a live
// referee grades each moving channel under x3d.export's behaviour-judge rules. Scenes come from memory (the 55-scene suite
// embedded in this page, or what the Director just wrote and the page converted), never from the network.
// Every DOM update goes through el()/put(): no HTML strings.

const DATA = JSON.parse(document.getElementById('suite').textContent);
const AG = 0.02, NE = 0.08, AGD = 2, NED = 8, WINDOW = 3.0, SETTLE = 0.5, BINS = 480;

const $ = (id) => document.getElementById(id);
function el(tag, attrs, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) { if (k === 'class') e.className = v; else if (k === 'style') e.style.cssText = v; else if (k.startsWith('on')) e.addEventListener(k.slice(2), v); else e.setAttribute(k, v); }
  for (const k of kids.flat(Infinity)) if (k !== null && k !== undefined && k !== false) e.append(k instanceof Node ? k : String(k));
  return e;
}
const put = (target, ...kids) => { target.replaceChildren(...kids.flat(Infinity).filter((k) => k !== null && k !== undefined && k !== false)); };
const gradeTag = (g, label) => el('span', { class: 'grade ' + g }, label === undefined || label === null ? g : String(label));
const now = () => performance.now() / 1000;
const sleep = (s) => new Promise((r) => setTimeout(r, s * 1000));

// ---------- storage: claude.ai artifact storage when present, else this browser's localStorage ------------------------------
// keys: letters, digits, - _ . : only (artifact storage refuses spaces and slashes)
const Store = {
  kind: window.storage && window.storage.get ? 'artifact' : 'local',
  key: (k) => String(k).replace(/[^A-Za-z0-9_.:-]/g, '_').slice(0, 190),
  async get(k, shared = false) {
    k = this.key(k);
    if (this.kind === 'artifact') { try { const r = await window.storage.get(k, shared); return r && r.value != null ? JSON.parse(r.value) : null; } catch (e) { return null; } }
    const v = localStorage.getItem((shared ? 'S:' : 'P:') + k); return v ? JSON.parse(v) : null;
  },
  async set(k, v, shared = false) {
    k = this.key(k); const s = JSON.stringify(v);
    if (this.kind === 'artifact') { try { await window.storage.set(k, s, shared); return true; } catch (e) { console.warn('storage', e); return false; } }
    try { localStorage.setItem((shared ? 'S:' : 'P:') + k, s); return true; } catch (e) { return false; }
  },
  async list(prefix, shared = false) {
    prefix = this.key(prefix);
    if (this.kind === 'artifact') { try { const r = await window.storage.list(prefix, shared); return (r && r.keys) || []; } catch (e) { return []; } }
    const out = [], p = (shared ? 'S:' : 'P:') + prefix; for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); if (k.startsWith(p)) out.push(k.slice(2)); } return out;
  },
};
window.Store = Store;

// ---------- engines ---------------------------------------------------------------------------------------------------
// X_ITE styles its shadow DOM by linking x_ite.css from its CDN folder; a claude.ai artifact blocks external stylesheets, which
// leaves its canvas at 1x1. Put the inlined copy into the shadow root ourselves.
function adoptXiteCss() {
  const sr = $('xite').shadowRoot; if (!sr || sr.querySelector('style[data-inline]')) return;
  const s = document.createElement('style'); s.dataset.inline = '1'; s.textContent = $('xite-css').textContent; sr.prepend(s);
  // X_ITE also keeps its browser element at display:none until that link loads, which never happens under the artifact's
  // policy; undo the hide whenever it is set during start-up
  const show = () => { const b = sr.querySelector('.x_ite-private-browser'); if (b && b.style.display === 'none') b.style.display = ''; };
  const mo = new MutationObserver(show); mo.observe(sr, { subtree: true, attributes: true, attributeFilter: ['style'], childList: true });
  show(); setTimeout(() => mo.disconnect(), 15000);
}
// what is drawn now (src/gobbler.js decides); a load or a grade always runs all three engines
const Power = window.Power = { on: { x: true, g: true, w: true }, busy: 0, resumed: 0, changed() {} };
const hold = async (f) => { Power.busy++; Power.changed(); try { return await f(); } finally { Power.busy--; Power.changed(); } };
const XB = window.XB = X3D.getBrowser('#xite');
adoptXiteCss();
try { XB.setBrowserOption('Notifications', false); XB.setBrowserOption('Timings', false); } catch (e) { /* older X_ITE */ }
const engine = window.engine = new BABYLON.Engine($('bab'), true, { preserveDrawingBuffer: true, stencil: true });
BABYLON.SceneLoader.OnPluginActivatedObservable.add((p) => { if (p.name === 'gltf') p.animationStartMode = BABYLON.GLTFLoaderAnimationStartMode.NONE; });
addEventListener('resize', () => engine.resize());
// x3d.wgpu: the third engine (src/wgpu.js)
Wgpu.ready.then((ok) => { $('weng').textContent = ok ? 'x3d.wgpu · ' + Wgpu.backend : 'x3d.wgpu: not available';
  if (!ok) warn('wwarn', 'x3d.wgpu could not start here: ' + Wgpu.error.slice(0, 160)); });
Wgpu.onclick = (fx, fy) => {
  if (!scene || !cur) return;
  if (Wgpu.moved) return flash('wflash', 'Reload to put the camera back, then click');
  const targets = new Set(cur.clocks.filter((c) => c.trigger.startsWith('select')).map((c) => c.trigger.split(':')[1]));
  const h = scene.pick(fx * engine.getRenderWidth(), fy * engine.getRenderHeight()); let n = h && h.hit ? h.pickedMesh : null;
  while (n && !targets.has(n.name)) n = n.parent;
  if (n && clickBabylon(n.name)) flash('wflash', 'click on ' + n.name + ' → all three engines');
};
const extras = () => { const on = $('extras').checked; Wgpu.option('shadows', +on); Wgpu.option('bloom', on ? 0.25 : 0); Wgpu.option('tone_map', on ? 1 : 0); Wgpu.option('exposure', 1); };
// X3D colours are display values and X3D has a headlight; glTF's are linear and it has none. The bridge writes the authored
// numbers, so Babylon's sRGB encode brightens them. "Match" shows Babylon's output unencoded under X3D's own lights.
function x3dColour(sc) {
  if (!$('match').checked) { new BABYLON.HemisphericLight('h', new BABYLON.Vector3(0, 1, 0), scene); return; }
  scene.imageProcessingConfiguration.applyByPostProcess = true;   // and no post process: the shader's values reach the screen as they are
  const attr = (t, n) => (t.match(new RegExp('\\b' + n + '\\s*=\\s*["\']([^"\']*)')) || [])[1], nums = (v) => v.trim().split(/[\s,]+/).map(Number);
  // the bridge's exporter loses a light's direction (three keeps it in a target, glTF in the node's rotation) and glTF has no
  // constant attenuation: take both from the X3D. Lights are in the same order in the two files.
  const tags = [...sc.x3d.matchAll(/<(Directional|Point|Spot)Light\b[^>]*>/g)];
  for (const kind of ['Directional', 'Point', 'Spot']) {
    const L = scene.lights.filter((l) => l.getClassName() === kind + 'Light'), T = tags.filter((t) => t[1] === kind);
    if (L.length === T.length) L.forEach((l, i) => { const d = attr(T[i][0], 'direction'); if (l.direction && kind !== 'Point') l.direction = BABYLON.Vector3.FromArray(d ? nums(d) : [0, 0, -1]).normalize();
      l.intensity = Number(attr(T[i][0], 'intensity') ?? 1) * Math.PI; l.specular = new BABYLON.Color3(0, 0, 0); if (kind !== 'Directional') { l.falloffType = BABYLON.Light.FALLOFF_STANDARD; l.range = 1e6; } });
  }
  if (!/<PhysicalMaterial\b/.test(sc.x3d)) for (const m of scene.materials) if (m.getClassName() === 'PBRMaterial') { m.metallicF0Factor = 0; m.usePhysicalLightFalloff = false; if (m.brdf && 'baseDiffuseModel' in m.brdf) m.brdf.baseDiffuseModel = 2; }   // Lambert, as X3D's Material without specularColor
  if (!/<NavigationInfo\b[^>]*headlight\s*=\s*["']false/.test(sc.x3d)) {
    const l = new BABYLON.DirectionalLight('x3d-headlight', new BABYLON.Vector3(0, 0, 1), scene);
    l.intensity = Math.PI; l.specular = new BABYLON.Color3(0, 0, 0);
    scene.onBeforeRenderObservable.add(() => { if (scene.activeCamera) l.direction.copyFrom(scene.activeCamera.getForwardRay(1).direction); });
  }
  for (const m of scene.materials) m.maxSimultaneousLights = Math.max(4, scene.lights.length);
}
let scene = null;
engine.runRenderLoop(() => { if (Power.on.g && scene && scene.activeCamera && !scene.isDisposed) scene.render(); });
$('xeng').textContent = 'X_ITE ' + XB.version;
$('geng').textContent = 'Babylon.js ' + BABYLON.Engine.Version;

const memo = (get) => { let of = null, m = null; return (k, owner) => { if (of !== owner) { of = owner; m = new Map(); } if (!m.has(k)) { const v = get(k); if (!v) return v; m.set(k, v); } return m.get(k); }; };
const findG = memo((n) => scene.getTransformNodeByName(n) || scene.getMeshByName(n)), byName = (n) => scene && findG(n, scene);
const findX = memo((n) => XB.currentScene.getNamedNode(n)), nodeX = (n) => findX(n, XB.currentScene);
function warn(id, text) { const e = $(id); e.textContent = text || ''; e.classList.toggle('on', !!text); }
const flash = (id, text) => { const e = $(id); e.textContent = text; e.classList.add('on'); clearTimeout(e._t); e._t = setTimeout(() => e.classList.remove('on'), 1800); };

function whereOnBabylon(name) {
  const n = byName(name); if (!n || !scene.activeCamera) return null;
  const { min, max } = n.getHierarchyBoundingVectors(true), rw = engine.getRenderWidth(), rh = engine.getRenderHeight();
  const vp = scene.activeCamera.viewport.toGlobal(rw, rh), M = scene.getTransformMatrix(), pts = [];
  for (const x of [min.x, max.x]) for (const y of [min.y, max.y]) for (const z of [min.z, max.z]) pts.push(BABYLON.Vector3.Project(new BABYLON.Vector3(x, y, z), BABYLON.Matrix.Identity(), M, vp));
  const x0 = Math.min(...pts.map((p) => p.x)), x1 = Math.max(...pts.map((p) => p.x)), y0 = Math.min(...pts.map((p) => p.y)), y1 = Math.max(...pts.map((p) => p.y));
  const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2; let best = null;
  for (let i = 0; i <= 10; i++) for (let j = 0; j <= 10; j++) {
    const x = x0 + (x1 - x0) * (0.1 + 0.08 * i), y = y0 + (y1 - y0) * (0.1 + 0.08 * j), h = scene.pick(x, y);
    if (h && h.hit && (h.pickedMesh === n || h.pickedMesh.isDescendantOf(n))) { const d = Math.hypot(x - cx, y - cy); if (!best || d < best[2]) best = [x, y, d]; }
  }
  if (!best) return null;
  const r = $('bab').getBoundingClientRect();
  return [r.left + best[0] * r.width / rw, r.top + best[1] * r.height / rh];
}
function clickBabylon(name) {
  const p = whereOnBabylon(name); if (!p) return false;
  const c = $('bab'), opt = { bubbles: true, cancelable: true, clientX: p[0], clientY: p[1], pointerId: 1, pointerType: 'mouse', button: 0, buttons: 1, isPrimary: true };
  c.dispatchEvent(new PointerEvent('pointerdown', opt));
  c.dispatchEvent(new PointerEvent('pointerup', Object.assign({}, opt, { buttons: 0 })));
  return true;
}

// ---------- values, read as each engine's own state (the judge's readers) -------------------------------------------
const quatAA = (x, y, z, a) => { const n = Math.hypot(x, y, z) || 1, s = Math.sin(a / 2); return [x / n * s, y / n * s, z / n * s, Math.cos(a / 2)]; };
const BASE = { Material: 'diffuseColor', PhysicalMaterial: 'baseColor', UnlitMaterial: 'emissiveColor' };
function readX(ch) {
  const n = nodeX(ch.def);
  if (ch.kind === 'vis') return [ch.eq !== undefined && ch.eq !== null ? +(n.whichChoice === ch.eq && ch.childVisible) : +n.visible];
  if (ch.kind === 'mat') {
    if (ch.field === 'emissiveFactor') { const c = n.emissiveColor; return [c.r, c.g, c.b]; }
    const c = n[BASE[ch.matType]]; return [c.r, c.g, c.b, 1 - n.transparency];
  }
  if (ch.field === 'rotation') { const r = n.rotation; return quatAA(r.x, r.y, r.z, r.angle); }
  const v = n[ch.field]; return [v.x, v.y, v.z];
}
function readG(ch) {
  if (ch.kind === 'vis') { const x = byName(ch.target); if (!x) return null; const ms = (x.getTotalVertices ? [x] : []).concat(x.getChildMeshes()); return [+ms.some((m) => m.isVisible && m.isEnabled())]; }
  if (ch.kind === 'mat') {
    const s = byName(ch.shape), m = s && (s.material ? s : s.getChildMeshes().find((x) => x.material)), mat = m && m.material; if (!mat) return null;
    if (ch.field === 'emissiveFactor') { const c = mat.emissiveColor; return [c.r, c.g, c.b]; }
    const c = mat.albedoColor || mat.diffuseColor; return [c.r, c.g, c.b, mat.alpha];
  }
  const x = byName(ch.target); if (!x) return null;
  if (ch.field === 'rotation') { const q = x.rotationQuaternion || BABYLON.Quaternion.FromEulerVector(x.rotation); return [q.x, q.y, q.z, q.w]; }
  if (ch.field === 'scale') return [x.scaling.x, x.scaling.y, x.scaling.z];
  return [x.position.x, x.position.y, x.position.z];
}
function err(ch, a, b) {
  if (ch.kind === 'vis') return a[0] === b[0] ? 0 : 1;
  if (ch.kind === 'mat') return Math.max(...a.map((v, i) => Math.abs(v - b[i])));
  if (ch.field === 'rotation') { const d = Math.abs(a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3]); return 2 * Math.acos(Math.min(1, d)) * 180 / Math.PI; }
  return Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) / ch.R;
}
const isAngle = (ch) => ch.field === 'rotation' && ch.kind !== 'mat' && ch.kind !== 'vis';
const unit = (ch) => ch.kind === 'vis' ? 'of samples' : ch.kind === 'mat' ? 'colour units' : isAngle(ch) ? '°' : 'of R';
const limits = (ch) => isAngle(ch) ? [AGD, NED] : [AG, NE];
const gradeOf = (ch, v) => { const [ag, ne] = limits(ch); return v <= ag ? 'AGREE' : v <= ne ? 'NEAR' : 'FAR'; };
const fmtV = (ch, v) => (isAngle(ch) ? v.toFixed(2) : v < 0.01 ? v.toFixed(4) : v.toFixed(3)) + ' ' + unit(ch);

let frame = 0; const fracs = { x: new Map(), g: new Map() };
const once = (side, ch, f) => { const c = fracs[side].get(ch.ts); if (c && c[0] === frame) return c[1]; const v = f(ch); fracs[side].set(ch.ts, [frame, v]); return v; };
const fracX = (ch) => once('x', ch, fracXNow), fracG = (ch) => once('g', ch, fracGNow);
function fracXNow(ch) { const t = nodeX(ch.ts); return t.isActive ? t.fraction_changed : null; }
function fracGNow(ch) {
  const g = scene && scene.animationGroups.find((x) => x.name === ch.ts); if (!g || !g.isPlaying) return null;
  const ta = g.targetedAnimations[0], ra = ta && ta.animation.runtimeAnimations && ta.animation.runtimeAnimations[0]; if (!ra) return null;
  const t = ra.currentFrame / ta.animation.framePerSecond;
  return ch.loop ? ((t / ch.cycle) % 1 + 1) % 1 : Math.min(1, t / ch.cycle);
}

// the judge's COMPAT=vis-meshes, ported: move an animated node visibility from a mesh-less node onto its mesh-bearing
// descendants (Babylon 9.32 animates visibility only on a node's own meshes, x3d.export FM 626)
function compatVisMeshes(g) {
  const vis = (n) => n.extensions && n.extensions.KHR_node_visibility;
  const meshesUnder = (i, o = []) => { for (const c of g.nodes[i].children || []) { if (vis(g.nodes[c])) continue; if (g.nodes[c].mesh !== undefined) o.push(c); meshesUnder(c, o); } return o; };
  for (const a of g.animations || []) {
    const add = [];
    for (const c of a.channels) {
      const e = c.target.extensions && c.target.extensions.KHR_animation_pointer, m = e && e.pointer.match(/^\/nodes\/(\d+)\/extensions\/KHR_node_visibility\/visible$/); if (!m) continue;
      const i = +m[1], n = g.nodes[i]; if (n.mesh !== undefined) continue; const st = vis(n).visible; vis(n).visible = true;
      meshesUnder(i).forEach((k, j) => { (g.nodes[k].extensions ||= {}).KHR_node_visibility = { visible: st };
        if (j === 0) e.pointer = '/nodes/' + k + '/extensions/KHR_node_visibility/visible';
        else add.push({ sampler: c.sampler, target: { path: 'pointer', extensions: { KHR_animation_pointer: { pointer: '/nodes/' + k + '/extensions/KHR_node_visibility/visible' } } } }); });
    }
    a.channels.push(...add);
  }
  return g;
}
const hasVis = (sc) => sc.clocks.some((k) => k.chans.some((c) => c.kind === 'vis'));

// ---------- loading -----------------------------------------------------------------------------------------------------
let cur = null, chans = [], loadedAt = 0, loadToken = 0;
const lastForward = { x: -9, g: -9 };
const chanKey = (ts, ch) => ts + ':' + ch.target + '.' + ch.field + (ch.eq !== undefined && ch.eq !== null ? '#' + ch.eq : '');

const load = (sc, opts) => hold(() => loadNow(sc, opts));
async function loadNow(sc, opts = {}) {
  const token = ++loadToken;
  cur = sc;
  const compat = hasVis(sc) && $('compat').checked;
  $('compatToggle').classList.toggle('on', hasVis(sc));
  $('xfile').textContent = sc.id + '.x3d';
  $('gfile').textContent = sc.id + (compat ? '-compat' : '') + '.gltf';
  fracs.x.clear(); fracs.g.clear();
  chans = [];
  for (const c of sc.clocks) for (const ch of c.chans) {
    const kv = ch.keyValue || [];
    let R = 1e-3;
    if (ch.kind !== 'mat' && ch.kind !== 'vis' && ch.field !== 'rotation' && kv.length) {
      const lo = [0, 1, 2].map((k) => Math.min(...kv.map((v) => v[k]))), hi = [0, 1, 2].map((k) => Math.max(...kv.map((v) => v[k])));
      R = Math.max(1e-3, Math.hypot(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]));
    }
    chans.push(Object.assign({}, ch, { ts: c.ts, loop: c.loop, cycle: c.cycleInterval, trigger: c.trigger, R, key: chanKey(c.ts, ch),
      // samples are matched by clock fraction. The suite keeps the judge's 480 slices; elsewhere a long loop gets more, so one slice
      // is never wider than about 8 ms (480 slices of a 40 s loop are 83 ms: a fast turn moves 10 degrees inside one)
      nb: sc.judge ? BINS : Math.min(6000, Math.max(BINS, Math.round(c.cycleInterval * 120))), bins: [], binsG: [], errs: [], all: [], binsW: [], errsW: [], allW: [] }));
  }
  // X_ITE: the X3D from memory
  const xs = await XB.createX3DFromString(sc.x3d); await XB.replaceWorld(xs);
  if (token !== loadToken) return false;
  warn('xwarn', /<(Viewpoint|OrthoViewpoint)\b/.test(sc.x3d) ? null : 'No Viewpoint in this X3D: X_ITE shows its default view (0 0 10)');
  // x3d.wgpu: the same X3D (with InstancedShapes still in it), its clock starting now
  $('wfile').textContent = sc.id + '.x3d';
  try { if (await Wgpu.load(Macro.native(sc.x3d), chans.map(Wgpu.line))) { extras(); warn('wwarn', Wgpu.losses.length ? 'not drawn by x3d.wgpu: ' + Wgpu.losses.join(', ') : null); } } catch (e) { warn('wwarn', 'x3d.wgpu: ' + String(e.message || e).slice(0, 160)); }
  if (token !== loadToken) return false;
  // Babylon: the glTF from memory
  if (scene) scene.dispose();
  scene = new BABYLON.Scene(engine);
  const sky = sc.x3d.match(/skyColor="([\d.\s]+)"/), v = sky ? sky[1].trim().split(/\s+/).map(Number) : [0, 0, 0];
  scene.clearColor = new BABYLON.Color4(v[0], v[1], v[2], 1);
  const gltf = compat ? JSON.stringify(compatVisMeshes(JSON.parse(sc.gltf))) : sc.gltf;
  await BABYLON.SceneLoader.AppendAsync('', 'data:' + gltf, scene, null, '.gltf');
  if (token !== loadToken) return false;
  x3dColour(sc);
  let cam = scene.cameras.find((c) => c.name === 'x3d-camera') || scene.cameras[0];
  if (cam) { scene.activeCamera = cam; warn('gwarn', /<ParticleSystem\b/.test(sc.x3d) ? 'glTF has no particles: the ParticleSystem plays in X_ITE and x3d.wgpu only' : null); }
  else {
    const { min, max } = scene.getWorldExtends(), mid = min.add(max).scale(0.5), r = Math.max(1, max.subtract(min).length());
    cam = new BABYLON.ArcRotateCamera('fallback-camera', -Math.PI / 2, Math.PI / 2.4, r * 2.2, mid, scene);
    cam.attachControl($('bab'), true); scene.activeCamera = cam;
    warn('gwarn', 'No camera in this glTF: showing a fallback orbit camera (drag to orbit)');
  }
  // the TouchSensors that start a clock, by their ROUTEs (the clicked node itself may have no DEF)
  const wgClicked = new Map(), starts = [...sc.x3d.matchAll(/<ROUTE\b[^>]*>/g)].map((m) => Object.fromEntries([...m[0].matchAll(/(\w+)=["']([^"']*)/g)].map((a) => [a[1], a[2]]))).filter((r) => /touchTime/.test(r.fromField) && /startTime/.test(r.toField));
  const sensorsOf = (ts) => starts.filter((r) => r.toNode === ts).map((r) => r.fromNode);
  // click forwarding both ways (see the published demo): Babylon -> touchTime into X3D, X3D -> a pick on Babylon's node
  for (const g of scene.animationGroups) g.onAnimationGroupPlayObservable.add(() => {
    const c = sc.clocks.find((x) => x.ts === g.name); if (!c || !c.trigger.startsWith('select')) return;
    const ts = XB.currentScene.getNamedNode(c.ts); if (ts.isActive || now() - lastForward.g < 0.5) return;
    lastForward.x = now(); ts.startTime = Date.now() / 1000;
    flash('xflash', 'click from Babylon → touchTime → ' + c.ts + '.startTime');
  });
  for (const c of sc.clocks) if (c.trigger.startsWith('select')) {
    const target = c.trigger.split(':')[1];
    XB.currentScene.getNamedNode(c.ts).addFieldCallback('director', 'isActive', (val) => {
      if (val) for (const s of sensorsOf(c.ts).length ? sensorsOf(c.ts) : [target]) if (now() - (wgClicked.get(s) ?? -9) > 0.4) { wgClicked.set(s, now()); Wgpu.click(s); }   // each sensor once
      if (!val || now() - lastForward.x < 0.5) return;
      const g = scene.animationGroups.find((x) => x.name === c.ts); if (g && g.isPlaying) return;
      lastForward.g = now();
      if (clickBabylon(target)) flash('gflash', 'click from X_ITE → pick on ' + target + ' → event/onSelect');
    });
  }
  // X_ITE's looping clocks run on wall time, Babylon's start when it has loaded, so a long loop can be seconds apart in the two
  // views: too far for the referee to match samples. Restart X_ITE's clocks at Babylon's phase (Babylon's graph cannot be
  // seeked). Loops are compared at the same clock fraction, so the grade rules are untouched; the 55-scene suite is left as it was.
  if (!sc.judge) {
    const loops = sc.clocks.filter((c) => c.loop && c.trigger === 'load'), phase = (c) => fracGNow({ ts: c.ts, loop: true, cycle: c.cycleInterval });
    for (let tries = 0; tries < 20 && loops.some((c) => phase(c) === null); tries++) await sleep(0.15);   // a heavy scene starts late
    if (token !== loadToken) return false;
    for (const c of loops) XB.currentScene.getNamedNode(c.ts).enabled = false;
    await sleep(0.2); if (token !== loadToken) return false;
    for (const c of loops) { const t = XB.currentScene.getNamedNode(c.ts), f = phase(c); if (f !== null) t.startTime = Date.now() / 1000 - f * c.cycleInterval; t.enabled = true; }
    if (loops.length) Wgpu.t0 = XB.currentScene.getNamedNode(loops[0].ts).startTime;   // x3d.wgpu's loops all start at its time 0
  }
  loadedAt = now();
  renderHood(sc, gltf);
  renderRows(compat);
  const clicks = [...new Set(sc.clocks.filter((c) => c.trigger.startsWith('select')).map((c) => c.trigger.split(':')[1]))];
  if (clicks.length) put($('hint'), el('b', null, 'Click '), clicks.slice(0, 4).map((n, i) => [i ? ' or ' : '', el('code', null, n)]), clicks.length > 4 ? ' or any of ' + (clicks.length - 4) + ' more' : '', ' in any view: the click goes to all the engines.');
  else put($('hint'), 'Runs by itself from load.', hasVis(sc) && !compat ? [' ', el('b', null, 'Watch the right view: '), 'Babylon 9.32 animates visibility only on a node\'s own meshes (FM 626); tick the workaround.'] : null);
  if (!opts.quiet) document.querySelectorAll('.tile').forEach((t) => t.classList.toggle('on', t.dataset.id === sc.id));
  return true;
}

// ---------- the referee --------------------------------------------------------------------------------------------------
function recordedFor(ch, compat) {
  const j = cur.judge; if (!j) return null;
  const r = (compat && j.compat && j.compat[ch.key]) || (j.main && j.main[ch.key]); return r || null;
}
function renderRows(compat) {
  const rows = chans.map((ch, i) => {
    const rec = recordedFor(ch, compat), [ag, ne] = limits(ch), full = ne * 1.5;
    const meter = el('div', { class: 'meter' }, el('i', { id: 'm' + i, style: 'width:0' }),
      el('span', { class: 't2', style: 'left:' + (100 * ag / full) + '%' }), el('span', { class: 't8', style: 'left:' + (100 * ne / full) + '%' }));
    return el('tr', null,
      el('td', null, el('code', null, ch.key)),
      el('td', null, el('div', { style: 'display:flex;align-items:center;gap:10px' }, meter, el('span', { id: 'v' + i, class: 'rec' }, '…'))),
      el('td', null, el('span', { class: 'grade WAIT', id: 'g' + i }, 'WAIT')),
      el('td', { class: 'rec' }, el('span', { class: 'grade WAIT', id: 'wg' + i }, 'WAIT'), ' ', el('span', { id: 'wv' + i }, '')),
      el('td', { class: 'rec' }, rec ? [gradeTag(rec.grade), ' p95 ', rec.p95, ' ', rec.unit === 'deg' ? '°' : rec.unit] : cur.judge ? '(not recorded)' : 'live only'));
  });
  put($('rows'), rows.length ? rows : el('tr', null, el('td', { colspan: 5, class: 'rec' }, 'No mapped channel to grade in this scene.')));
}
function tick() {
  requestAnimationFrame(tick);
  if (Power.on.w) Wgpu.frame();
  if (!Power.on.x || !Power.on.g || !Power.on.w || now() - Power.resumed < 0.4) return;   // the referee needs all three
  if (!scene || !chans.length || !XB.currentScene) return;
  frame++;
  const t = now(), settled = t - loadedAt > SETTLE;
  chans.forEach((ch, i) => { try { step(ch, i, t, settled); } catch (e) { if (!ch.reported) { ch.reported = true; console.error('referee', ch.key, e); } } });
}
function step(ch, i, t, settled) {
  let a, b;
  try { a = readX(ch); b = readG(ch); } catch (e) { return; }
  if (!a || !b) return;
  const fx = fracX(ch), fg = fracG(ch);
  if (fx !== null || fg !== null) ch.started = true;
  const click = ch.trigger.startsWith('select');
  stepW(ch, i, t, settled, a, fx, click);
  let e = null;
  const kx = fx !== null ? Math.min(ch.nb - 1, Math.floor(fx * ch.nb)) : -1, kg = fg !== null ? Math.min(ch.nb - 1, Math.floor(fg * ch.nb)) : -1;
  if (kx >= 0) ch.bins[kx] = a;
  if (kg >= 0 && settled) ch.binsG[kg] = b;
  const pairs = [];
  if (kx >= 0 && ch.binsG[kx]) pairs.push(err(ch, a, ch.binsG[kx]));
  if (kg >= 0 && settled && ch.bins[kg]) pairs.push(err(ch, ch.bins[kg], b));
  if (pairs.length) e = Math.max(...pairs);
  else if (fx === null && fg === null && (click || settled)) e = err(ch, a, b);
  else if (fx !== null && fg === null && settled && !click) e = err(ch, a, b);
  if (e === null) return;
  ch.errs.push([t, e]); ch.all.push(e);
  while (ch.errs.length && ch.errs[0][0] < t - WINDOW) ch.errs.shift();
  if (chans.length > 24 && ch.shown && t - ch.shown < 0.4) return;   // many channels: keep every sample, refresh the row less often
  ch.shown = t;
  const s = ch.errs.map((x) => x[1]).sort((p, q) => p - q), p95 = s[Math.min(s.length - 1, Math.floor(0.95 * (s.length - 1)))];
  const value = ch.kind === 'vis' ? ch.errs.reduce((m, x) => m + x[1], 0) / ch.errs.length : p95;
  const g = gradeOf(ch, value), [, ne] = limits(ch), full = ne * 1.5;
  const holding = fx === null && fg === null && click && !ch.started;
  const m = $('m' + i); if (!m) return;
  m.style.width = Math.min(100, 100 * value / full) + '%';
  m.style.background = 'var(--' + (g === 'AGREE' ? 'ok' : g === 'NEAR' ? 'near' : 'far') + ')';
  $('v' + i).textContent = fmtV(ch, value);
  const ge = $('g' + i);
  ge.className = 'grade ' + (holding && g === 'AGREE' ? 'HOLD' : g);
  ge.textContent = holding && g === 'AGREE' ? 'HOLD ✓' : g;
}
// x3d.wgpu against X_ITE, by the same rule: samples at the same clock fraction; before a click, nothing may move
function stepW(ch, i, t, settled, a, fx, click) {
  const b = Wgpu.read(ch, i); if (!b) return;
  const fw = Wgpu.fraction(i); let e = null;
  const kx = fx !== null ? Math.min(ch.nb - 1, Math.floor(fx * ch.nb)) : -1, kw = fw !== null ? Math.min(ch.nb - 1, Math.floor(fw * ch.nb)) : -1;
  if (kw >= 0 && settled) ch.binsW[kw] = b;
  const pairs = [];
  if (kx >= 0 && ch.binsW[kx]) pairs.push(err(ch, a, ch.binsW[kx]));
  if (kw >= 0 && settled && ch.bins[kw]) pairs.push(err(ch, ch.bins[kw], b));
  if (pairs.length) e = Math.max(...pairs);
  else if (fx === null && fw === null && (click || settled)) e = err(ch, a, b);
  if (e === null) return;
  ch.errsW.push([t, e]); ch.allW.push(e);
  while (ch.errsW.length && ch.errsW[0][0] < t - WINDOW) ch.errsW.shift();
  if (t - (ch.shownW || 0) < 0.4) return;
  ch.shownW = t;
  const v = pOf(ch, ch.errsW.map((x) => x[1])), g = gradeOf(ch, v), ge = $('wg' + i); if (!ge) return;
  const holding = fx === null && fw === null && click && !ch.started && g === 'AGREE';
  ge.className = 'grade ' + (holding ? 'HOLD' : g); ge.textContent = holding ? 'HOLD ✓' : g; $('wv' + i).textContent = fmtV(ch, v);
}
const pOf = (ch, xs) => { if (ch.kind === 'vis') return xs.reduce((m, x) => m + x, 0) / xs.length; const s = [...xs].sort((p, q) => p - q); return s[Math.min(s.length - 1, Math.floor(0.95 * (s.length - 1)))]; };
function wgpuVerdicts() {
  return chans.map((ch) => { if (!ch.allW.length || (ch.trigger.startsWith('select') && !ch.started)) return { key: ch.key, grade: 'WAIT' }; const v = pOf(ch, ch.allW); return { key: ch.key, grade: gradeOf(ch, v), text: fmtV(ch, v), kind: ch.kind, field: ch.field }; });
}
// the run's verdict for each channel: p95 over every compared sample since load (vis: the share of mismatched samples)
function verdicts() {
  return chans.map((ch) => {
    // a clicked clock that never started proves nothing: report it, never grade it AGREE
    if (ch.trigger.startsWith('select') && !ch.started) return { key: ch.key, grade: 'WAIT', value: null, text: 'never started (the click did not land)', started: false, kind: ch.kind, field: ch.field };
    if (!ch.all.length) return { key: ch.key, grade: 'WAIT', value: null, started: !!ch.started };
    const s = [...ch.all].sort((p, q) => p - q), v = ch.kind === 'vis' ? ch.all.reduce((m, x) => m + x, 0) / ch.all.length : s[Math.min(s.length - 1, Math.floor(0.95 * (s.length - 1)))];
    return { key: ch.key, grade: gradeOf(ch, v), value: v, text: fmtV(ch, v), started: !!ch.started, kind: ch.kind, field: ch.field };
  });
}
// play a loaded scene the way the judge does: settle, click each target once, record for long enough to see a cycle
const exercise = (sc) => hold(() => exerciseNow(sc));
async function exerciseNow(sc) {
  await sleep(0.8);
  const targets = [...new Set(sc.clocks.filter((c) => c.trigger.startsWith('select')).map((c) => c.trigger.split(':')[1]))];
  for (const t of targets) { clickBabylon(t); await sleep(0.15); }
  // a freshly converted scene can take the first click before it is ready: wait for its clocks, click again once if none started
  const clicked = chans.filter((c) => c.trigger.startsWith('select'));
  for (let i = 0; i < 10 && clicked.length && !clicked.some((c) => c.started); i++) await sleep(0.15);
  if (clicked.length && !clicked.every((c) => c.started)) for (const t of targets) { clickBabylon(t); await sleep(0.15); }
  const span = Math.max(...sc.clocks.map((k) => (k.loop ? Math.min(Math.max(2 * k.cycleInterval, k.cycleInterval + 1.5), 9) : k.cycleInterval + 0.8)), 2.5);
  await sleep(Math.min(9, span));
  return verdicts();
}

// ---------- under the hood ---------------------------------------------------------------------------------------------
function renderHood(sc, gltfText) {
  const keep = /<(TimeSensor|TouchSensor|PositionInterpolator|OrientationInterpolator|ColorInterpolator|ScalarInterpolator|IntegerSequencer|BooleanSequencer|ROUTE)\b/;
  const lines = sc.x3d.split(/\n|(?=<ROUTE)|(?=<TimeSensor)|(?=<\w+Interpolator)|(?=<\w+Sequencer)/).map((l) => l.trim()).filter((l) => keep.test(l)).map((l) => l.length > 150 ? l.slice(0, 147) + '…' : l);
  const more = lines.length - 120; if (more > 0) lines.splice(120, more, '… and ' + more + ' more lines');
  put($('x3dsrc'), lines.length ? lines.map((l, i) => [i ? '\n' : '', l.startsWith('<ROUTE') ? el('span', { class: 'k' }, l) : l]) : el('span', { class: 'm' }, '(no ROUTEs)'));
  const g = JSON.parse(gltfText), ext = g.extensions && g.extensions.KHR_interactivity, out = [el('span', { class: 'm' }, '// extensionsUsed: ' + (g.extensionsUsed || []).join(', '))];
  const nodeName = (i) => (g.nodes[i] && g.nodes[i].name) || '#' + i;
  if (ext) ext.graphs[0].nodes.forEach((n, i) => {
    const op = ext.graphs[0].declarations[n.declaration].op; let d = '';
    if (op === 'event/onSelect') { const k = n.configuration.nodeIndex.value[0]; d = 'nodeIndex ' + k + ' ("' + nodeName(k) + '")'; }
    if (op === 'animation/start') { const a = n.values.animation.value[0], ai = +String(a).split('/').pop(); d = a + ' ("' + ((g.animations || [])[ai] || {}).name + '")'; }
    out.push('\n', el('span', { class: 'g' }, i + '  ' + op), '  ' + d + (n.flows && n.flows.out ? '  → node ' + n.flows.out.node : ''));
  });
  for (const a of g.animations || []) out.push('\n', el('span', { class: 'm' }, 'animation "' + a.name + '": ' + (a.channels.length > 24 ? a.channels.length + ' channels, such as ' : '') + a.channels.slice(0, 24).map((c) => c.target.path === 'pointer'
    ? c.target.extensions.KHR_animation_pointer.pointer : nodeName(c.target.node) + '.' + c.target.path).join(', ')));
  const led = sc.ledger || [];
  out.push('\n', el('span', { class: 'm' }, '// ROUTEs mapped: ' + led.filter((l) => l.mapped).length + ' of ' + led.length));
  for (const l of led.filter((x) => !x.mapped)) out.push('\n', el('span', { class: 'k' }, '// not mapped: ' + (l.route || '') + ' (' + (l.why || '') + ')'));
  put($('gltfsrc'), out);
}

// ---------- the suite board --------------------------------------------------------------------------------------------
const SUITE = DATA.scenes;
const FAMS = ['all', 'motion', 'rotation', 'nesting', 'clocks', 'material', 'visibility', 'probe'];
let famOn = 'all', live = {}, running = false;
const worst = (gs) => gs.includes('FAR') ? 'FAR' : gs.includes('NEAR') ? 'NEAR' : gs.includes('WAIT') ? 'WAIT' : gs.length ? 'AGREE' : 'WAIT';
const recordedGrade = (sc) => { const m = sc.judge && sc.judge.main; return m ? worst(Object.values(m).map((r) => r.grade)) : 'WAIT'; };
const compatGrade = (sc) => { const m = sc.judge && sc.judge.compat; return m && Object.keys(m).length ? worst(Object.values(m).map((r) => r.grade)) : null; };
function renderTiles() {
  put($('fams'), FAMS.map((f) => el('button', { class: 'chip' + (f === famOn ? ' on' : ''), onclick: () => { famOn = f; renderTiles(); } },
    f, el('small', null, f === 'all' ? SUITE.length : SUITE.filter((s) => s.family === f).length))));
  put($('tiles'), SUITE.filter((s) => famOn === 'all' || s.family === famOn).map((sc) => {
    const rg = recordedGrade(sc), cg = compatGrade(sc), lv = live[sc.id];
    return el('button', { class: 'tile' + (cur && cur.id === sc.id ? ' on' : ''), 'data-id': sc.id, title: sc.desc, onclick: () => { if (!running) load(sc); } },
      el('div', { class: 'tt' }, sc.title), el('div', { class: 'tf' }, sc.family, sc.origin === 'x3d.export' ? ' · original' : ''),
      el('div', { class: 'tg' }, el('span', { class: 'dot ' + rg, title: 'recorded by the judge' }), 'judge',
        cg ? [' ', el('span', { class: 'dot ' + cg, title: 'with the visibility workaround' }), 'fix'] : null,
        ' ', el('span', { class: 'dot ' + (lv ? lv.grade : 'WAIT'), title: lv ? 'live in this browser' + (lv.cached ? ' (cached)' : '') : 'not run live yet' }), 'live'));
  }));
  const R = SUITE.map(recordedGrade), L = Object.values(live).map((x) => x.grade), cnt = (a, g) => a.filter((x) => x === g).length;
  put($('suiteScore'), el('span', null, 'judge: ', gradeTag('AGREE', cnt(R, 'AGREE')), ' ', gradeTag('NEAR', cnt(R, 'NEAR')), ' ', gradeTag('FAR', cnt(R, 'FAR'))),
    el('span', null, '  live: ', L.length ? [gradeTag('AGREE', cnt(L, 'AGREE')), ' ', gradeTag('NEAR', cnt(L, 'NEAR')), ' ', gradeTag('FAR', cnt(L, 'FAR')), ' of ' + L.length] : 'not run'));
}
const liveKey = (sc) => 'live:' + DATA.toolchain.slice(0, 12) + ':' + sc.sha.slice(0, 16) + ':' + ($('compat').checked ? 'c' : 'm');
async function runAll() {
  if (running) { running = false; return; }
  running = true; $('runAll').textContent = 'Stop';
  for (const sc of SUITE.filter((s) => famOn === 'all' || s.family === famOn)) {
    if (!running) break;
    const cached = await Store.get(liveKey(sc));
    if (cached && !runAll.force) { live[sc.id] = Object.assign(cached, { cached: true }); renderTiles(); continue; }
    if (!(await load(sc, { quiet: true }))) continue;
    document.querySelectorAll('.tile').forEach((t) => t.classList.toggle('on', t.dataset.id === sc.id));
    const v = await exercise(sc);
    const res = { grade: worst(v.map((x) => x.grade)), chans: v, at: new Date().toISOString() };
    live[sc.id] = res; await Store.set(liveKey(sc), res); renderTiles();
  }
  running = false; runAll.force = false; $('runAll').textContent = 'Run all ' + SUITE.length + ' live';
}

function renderFacts() {
  const S = SUITE, routes = S.reduce((a, s) => a + s.ledger.length, 0), mapped = S.reduce((a, s) => a + s.ledger.filter((l) => l.mapped).length, 0);
  const rec = S.flatMap((s) => Object.values((s.judge && s.judge.main) || {})).map((r) => r.grade), comp = S.flatMap((s) => Object.values((s.judge && s.judge.compat) || {})).map((r) => r.grade);
  const c = (a, g) => a.filter((x) => x === g).length;
  put($('facts'),
    el('div', { class: 'fact' }, el('div', { class: 'n' }, S.length), el('div', { class: 'l' }, 'scenes: x3d.export\'s 16 behaviour cases and 39 more, in 7 families')),
    el('div', { class: 'fact' }, el('div', { class: 'n' }, mapped + ' / ' + routes), el('div', { class: 'l' }, 'ROUTEs mapped to glTF; convergence exact in ' + S.filter((s) => !s.convergence.length).length + ' of ' + S.length)),
    el('div', { class: 'fact' }, el('div', { class: 'n' }, c(rec, 'AGREE') + ' · ' + c(rec, 'NEAR') + ' · ' + c(rec, 'FAR')), el('div', { class: 'l' }, 'AGREE · NEAR · FAR over ' + rec.length + ' channels, Babylon against X_ITE, recorded by the judge (headless Chromium, one browser per scene)')),
    el('div', { class: 'fact' }, el('div', { class: 'n' }, c(comp, 'AGREE') + ' / ' + comp.length), el('div', { class: 'l' }, 'visibility channels AGREE with the judge\'s Babylon workaround (FM 626)')));
}

// ---------- start ------------------------------------------------------------------------------------------------------
document.querySelectorAll('.tab').forEach((t) => t.addEventListener('click', () => {
  document.querySelectorAll('.tab').forEach((x) => x.classList.toggle('on', x === t));
  document.querySelectorAll('.panel').forEach((p) => p.classList.toggle('on', p.id === 'panel-' + t.dataset.tab));
}));
$('compat').addEventListener('change', () => cur && load(cur));
$('match').addEventListener('change', () => cur && load(cur));
$('extras').addEventListener('change', extras);
$('reload').addEventListener('click', () => cur && load(cur));
$('runAll').addEventListener('click', (e) => { runAll.force = e.shiftKey; runAll(); });
$('suiteCount').textContent = SUITE.length;
$('runAll').textContent = 'Run all ' + SUITE.length + ' live';
window.Stage = { load, exercise, verdicts, wgpuVerdicts, current: () => cur, el, put, gradeTag, $, Store, data: DATA, worst };
(async () => {
  for (const sc of SUITE) { const c = await Store.get(liveKey(sc)); if (c) live[sc.id] = Object.assign(c, { cached: true }); }
  renderTiles(); renderFacts();
  await load(SUITE.find((s) => s.id === 'two-buttons') || SUITE[0]);
  requestAnimationFrame(tick);
})();
