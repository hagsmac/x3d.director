// The live converter: X3D text -> glTF 2.0 + KHR_interactivity, in this page. It is x3d.export's tools/behaviour_roundtrip.js
// build() step, unchanged in substance: the x3d.threejs bridge builds the X3D in three.js (on a hidden canvas), three's own
// GLTFExporter writes the geometry, and x3d.export's behaviour-gltf.js maps the ROUTE graph into animations and one
// KHR_interactivity graph, then reads it back out of the glTF and checks that it converges.
import * as THREE from 'three';
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js';
window.THREE = THREE; window.GLTFExporter = GLTFExporter;

// the bridge's own drawing loop runs only while it is converting: its hidden canvas is not looked at
let working = 1, tick = null; window.__convDraws = () => working > 0;
const inject = (id) => { const s = document.createElement('script'); s.textContent = document.getElementById(id).textContent.replace('const loop = () => { this.frame(); this._raf', 'const loop = () => { if (window.__convDraws()) this.frame(); this._raf'); document.body.appendChild(s); };
let body = null;
const ready = (async () => {
  // the bridge's SAI assigns window.X3D; X_ITE owns that name on this page, so keep X_ITE's and put it back
  const xite = window.X3D;
  inject('bridge-src'); inject('bg-src');
  window.X3D = xite;
  body = new Body(document.getElementById('conv'), { tone: 'none', fontBase: '' });
  await body.init(); X3DSAI.setBody(body); working = 0;
})();

const EMPTY = '<?xml version="1.0" encoding="UTF-8"?><X3D profile="Interactive" version="4.0"><Scene><Viewpoint/></Scene></X3D>';
// the hidden world is only for converting: empty it afterwards, or three.js goes on drawing the scene beside the two engines
async function convert(xml) {
  working++;
  // the clocks stand still while a scene is converted: a running loop would be exported part-way through its cycle, and its value
  // would move on again before the mapper compares it with the X3D (which then drops the ROUTE, or not, by chance)
  await ready; tick ||= window.__R.tickTimeSensor; window.__R.tickTimeSensor = () => {};
  try { return await build(xml); } finally { try { await X3DSAI.B.replaceWorld(await X3DSAI.B.createX3DFromString(EMPTY)); } catch (e) { console.warn('converter: could not empty its world', e); } if (!--working) window.__R.tickTimeSensor = tick; }
}
async function build(xml) {
  await ready;
  xml = xml.replace(/<ParticleSystem\b[\s\S]*?<\/ParticleSystem>/g, '');   // glTF cannot carry particles
  const sc = await X3DSAI.B.createX3DFromString(xml); await X3DSAI.B.replaceWorld(sc);
  for (let i = 0; i < 3; i++) await X3DSAI.B.nextFrame();
  const b = body, w = b.world, B = X3DBehaviourGltf, names = new Map(), used = new Set();
  for (const n of w.nodes) {
    const r = b.rec.get(n.id); if (!r || !r.tn || !r.tn.isObject3D || names.has(n) || !(r.kids || n.type === 'Shape')) continue;
    let nm = n.def || ('x3d_' + n.id); while (used.has(nm)) nm += '_'; used.add(nm); names.set(n, nm); r.tn.name = nm;
  }
  const nameOf = (n) => names.get(n) || n.def || ('x3d_' + n.id);
  const kept = [];
  b.root.traverse((o) => { kept.push([o, o.userData]); o.userData = o.visible === false ? { x3dHidden: true } : {}; if (!o.matrixAutoUpdate) { o.matrix.decompose(o.position, o.quaternion, o.scale); o.matrixAutoUpdate = true; } });
  const lost = [];
  b.root.traverse((o) => { for (const m of [].concat(o.material || [])) for (const k of ['map', 'emissiveMap', 'normalMap']) { const t = m && m[k]; if (t && (t.isVideoTexture || !t.image || !((t.image.width || t.image.videoWidth) > 0))) { lost.push(k + ' of ' + (o.name || o.type) + ': no image data, not written'); m[k] = null; } } });
  let gltf; try { gltf = await new GLTFExporter().parseAsync(b.root, { binary: false, onlyVisible: false, embedImages: true }); } finally { for (const [o, u] of kept) o.userData = u; }
  for (const n of gltf.nodes || []) if (n.extras && n.extras.x3dHidden) { delete n.extras.x3dHidden; if (!Object.keys(n.extras).length) delete n.extras; (n.extensions ||= {}).KHR_node_visibility = { visible: false }; }
  if ((gltf.nodes || []).some((n) => n.extensions && n.extensions.KHR_node_visibility)) gltf.extensionsUsed = [...new Set([...(gltf.extensionsUsed || []), 'KHR_node_visibility'])];
  const c = b.cam; c.updateMatrixWorld(); const p = new THREE.Vector3(), q = new THREE.Quaternion(), s = new THREE.Vector3(); c.matrixWorld.decompose(p, q, s);
  (gltf.cameras ||= []).push({ type: 'perspective', perspective: { yfov: THREE.MathUtils.degToRad(c.fov), aspectRatio: 1, znear: 0.1, zfar: 1000 } });
  const ci = gltf.nodes.push({ name: 'x3d-camera', camera: gltf.cameras.length - 1, translation: [p.x, p.y, p.z], rotation: [q.x, q.y, q.z, q.w] }) - 1; gltf.scenes[gltf.scene || 0].nodes.push(ci);
  const mapped = B.fromWorld(w), res = B.toGltf(gltf, mapped, nameOf), readAcc = B.accessorReader(gltf);
  for (const d of res.demoted) { const l = mapped.ledger.find((x) => x.route === d.route && x.mapped); if (l) { l.mapped = false; l.why = d.why; } }
  const canA = B.canon(mapped, nameOf), canG = B.canon(B.fromGltf(gltf, readAcc), nameOf);
  const touch = mapped.clocks.filter((k) => k.trigger.kind === 'select').map((k) => nameOf(k.trigger.node));
  return {
    gltf: JSON.stringify(gltf), ledger: mapped.ledger, lost: res.lost.concat(lost), convergence: B.sameCanon(canA, canG), select: [...new Set(touch)],
    clocks: mapped.clocks.map((k) => ({ ts: k.ts.def, trigger: k.trigger.kind === 'load' ? 'load' : 'select:' + nameOf(k.trigger.node), loop: k.loop, cycleInterval: k.cycleInterval,
      chans: k.chans.map((ch) => ({ target: nameOf(ch.target), def: ch.target.def, field: ch.field, kind: ch.kind, key: ch.key, keyValue: ch.keyValue }))
        .concat((k.ptr || []).filter((t) => !t.routes.some((r) => res.demoted.some((d) => d.route === r))).map((t) => t.kind === 'vis'
          ? { kind: 'vis', target: nameOf(t.node), def: t.src.node.def, field: t.src.field, eq: t.src.eq, childVisible: t.src.childVisible, key: t.F, keyValue: t.V }
          : { kind: 'mat', target: nameOf(t.mat), def: t.mat.def, matType: t.mat.type, field: t.prop, fields: t.fields, shape: nameOf(t.shapes[0]), key: t.F, keyValue: t.V })) })),
  };
}
window.Converter = { ready, convert };
window.dispatchEvent(new Event('converter-ready'));
