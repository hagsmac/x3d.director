#!/usr/bin/env python3
"""Gobbler Gyroscope v7 for the WebGPU edition: v6's solo renderer (x3d.demo, unchanged on disk) plus exact, checked edits.
   python3 tools/gobbler7.py            needs the x3d.demo checkout; numbers below were read with gh on 2026-11-30."""
import base64, gzip, hashlib, json, os, shutil
HERE = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..')
V6 = os.path.expanduser('~/Projects/x3d/work/demo-playcanvas/docs/demos/gobbler-gyroscope-webgpu/v6')
OUT = os.path.join(HERE, 'gobbler'); os.makedirs(os.path.join(OUT, 'thumbs'), exist_ok=True)
rd = lambda p: open(os.path.join(V6, p), encoding='utf8').read()
def edit(name, text, *pairs):
    for a, b in pairs:
        assert text.count(a) == 1, (name, text.count(a), a[:80]); text = text.replace(a, b)
    return text
JS = {f: rd(f) for f in ['swarm/model.js', 'swarm/gpu.js', 'swarm/gl.js', 'swarm/swarm.js', 'swarm/hud.js', 'swarm/pipe.js', 'ouro/ouro.js', 'ouro/ouro-hud.js', 'ouro/v5.js']}
# 1. The bird becomes solid: depth-tested, lit jewel glass drawn first, so the serpent's particles pass in front of and behind
#    it. Both birds (the head and the nested one) are one instanced draw.
JS['ouro/ouro.js'] = edit('ouro', JS['ouro/ouro.js'],
    ("antialias: false, depth: false });", "antialias: false, depth: true });"),
    ("gl.viewport(0, 0, w, h); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);", "gl.viewport(0, 0, w, h); gl.clearColor(0, 0, 0, 0); gl.depthMask(true); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);\n    if (O.pre) O.pre(gl, { vp, L, t, w, h, pulse });\n    gl.depthMask(false);"))
v5 = JS['ouro/v5.js']
v5 = edit('v5', v5,
    ("BIRD_SCALE = 0.042", "BIRD_SCALE = 0.056"),
    ("uniform mat4 uVP, uM; uniform float uT, uPx, uPulse, uSize, uTri; uniform vec3 uEye;", "uniform mat4 uVP, uMs[2]; uniform float uT, uPx, uPulse, uTri; uniform vec3 uEye;\n#define uM uMs[gl_InstanceID]\n#define uSize (gl_InstanceID == 0 ? 1.0 : 0.55)"),
    ("    float rim = pow(1.0 - abs(dot(wn, v)), 2.0);", "    if (dot(wn, v) < 0.0) wn = -wn; float rim = pow(1.0 - abs(dot(wn, v)), 2.0);"),
    ("    vCol = vec4(col * b, 2.0);", """    vec3 l = normalize(vec3(0.35, 0.85, 0.45)); float key = max(dot(wn, l), 0.0), spec = pow(max(dot(reflect(-l, wn), v), 0.0), 26.0);
    vec3 film = 0.5 + 0.5 * cos(6.2831853 * (vec3(0.0, 0.33, 0.67) + rim * 1.1 + p.y * 0.05 + uT * 0.03));   // thin-film colour at grazing angles
    float flow = part == 2 ? 0.35 * pow(0.5 + 0.5 * sin(uT * 1.6 - length(p.xy) * 0.9), 6.0) : 0.0;              // light climbs the fan's feathers
    vCol = vec4(col * (0.22 + 0.72 * key + flow) + film * rim * 0.6 + vec3(1.0, 0.95, 0.85) * spec * 0.7, 0.96);"""),
    ("o = vec4(vCol.rgb, 0.0); }`;\n\n  function program", "o = vec4(vCol.rgb, vCol.a); }`;\n\n  function program"),
    ("const BU = ['uVP', 'uM', 'uT', 'uPx', 'uPulse', 'uSize', 'uTri', 'uEye'];", "const BU = ['uVP', 'uMs', 'uT', 'uPx', 'uPulse', 'uTri', 'uEye'];"),
)
a = v5.index("    if (V5.opts.bird) {\n      gl.bindVertexArray(vaoB);"); b = v5.index("    gl.bindVertexArray(null);\n  };", a)
v5 = v5[:a] + "    if (V5.opts.bird) drawBird(gl, f, 0);\n" + v5[b:]
v5 = edit('v5', v5, ("  let glReady = false;\n  O.extra = (gl, f) => {\n    if (!D || !birdBuf) return;\n", """  let glReady = false;
  const both = new Float32Array(32);
  function drawBird(gl, f, tri) {
    const eye = S.cam.eye || [0, 0, 20], U = tri ? UT : UB; both.set(Mb[0], 0); both.set(Mb[1], 16);
    gl.bindVertexArray(vaoB); gl.useProgram(tri ? progT : progB);
    gl.uniformMatrix4fv(U.uVP, false, f.vp); gl.uniformMatrix4fv(U.uMs, false, both); gl.uniform1f(U.uT, f.t); gl.uniform1f(U.uPx, f.h); gl.uniform1f(U.uPulse, Math.min(1, f.pulse)); gl.uniform1f(U.uTri, tri); gl.uniform3f(U.uEye, eye[0], eye[1], eye[2]);
    if (tri) gl.drawArraysInstanced(gl.TRIANGLES, 0, birdTri, 2); else gl.drawArraysInstanced(gl.POINTS, birdTri, birdN - birdTri, 2);
  }
  O.pre = (gl, f) => {        // v7: the solid bird, before the particles, writing depth
    if (!D || !birdBuf || !V5.opts.bird) { gl.disable(gl.DEPTH_TEST); return; }
    try { if (!glReady) { initGL(gl); glReady = true; V5.ready = true; } } catch (e) { V5.error = String(e.message || e); console.warn('[v5]', V5.error); D = null; return; }
    Mb[0] = birdOn(f.L[0], BIRD_SCALE); Mb[1] = birdOn(f.L[1], BIRD_SCALE); V5.birdMatrix = Mb[0];
    gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LEQUAL); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    drawBird(gl, f, 1); gl.bindVertexArray(null);
  };
  O.extra = (gl, f) => {
    if (!D || !birdBuf) return;
"""))
JS['ouro/v5.js'] = v5
JS['swarm/pipe.js'] = edit('pipe', JS['swarm/pipe.js'], ('Math.log10(1 + totalRate) * 0.22', 'Math.log10(1 + Math.max(0, totalRate || 0)) * 0.22'))   # v6: NaN after a change of replica count
# 2. the page's data paths
for f in JS: JS[f] = JS[f].replace('ouro/thumbs/', 'gobbler/thumbs/')
JS['ouro/v5.js'] = edit('v5', JS['ouro/v5.js'],
    ("await fetch('ouro/gobbler.bin').then((r) => { if (!r.ok) throw Error('gobbler.bin ' + r.status); return r.arrayBuffer(); })", "await gobBird()"),
    ("await fetch('ouro/gobbler.json').then((r) => r.json())", "await fetch('gobbler.json').then((r) => r.json())"),
    ("        <span>" if False else "Keys: G bird, L lanes, O serpent, P pipeline, H hide panels.", "Keys: G bird, L lanes, O serpent, P pipeline, H hide panels. Commits: GitHub, default branches, no merges, UTC days, to 30 Nov."))
JS['ouro/ouro.js'] = JS['ouro/ouro.js'].replace("dataUrl = 'ouro/data.json'", "dataUrl = 'data.json'")
open(os.path.join(OUT, 'app.js'), 'w').write('\n'.join(f'/* ==== {f} (x3d.demo gobbler-gyroscope-webgpu v6{", edited for v7" if JS[f] != rd(f) else ", unchanged"}) ==== */\n' + JS[f] for f in JS))
css = '\n'.join(rd(f) for f in ['swarm/swarm.css', 'swarm/pipe.css', 'ouro/ouro.css', 'ouro/v5.css'])
import re
css = re.sub(r'(?:-webkit-)?backdrop-filter: [^;]*;', '', css)   # a blur behind panels over a moving canvas halved the frame rate (26 to 50 fps, M3, 1712 x 880)
css = css.replace('body.swarm-solo #ouro-canvas { position: fixed; }', 'body.swarm-solo #ouro-canvas { position: absolute; }')
open(os.path.join(OUT, 'app.css'), 'w').write(css)
for n in ['glass-heart', 'glass-hero', 'glass-low', 'glass-wide']: shutil.copy(os.path.join(V6, 'ouro/thumbs', n + '.webp'), os.path.join(OUT, 'thumbs'))
bird = open(os.path.join(V6, 'ouro/gobbler.bin'), 'rb').read()
meta = json.loads(rd('ouro/gobbler.json')); assert hashlib.sha256(bird).hexdigest() == meta['bin_sha256']
open(os.path.join(OUT, 'bird.txt'), 'w').write(base64.b64encode(gzip.compress(bird, 9, mtime=0)).decode())
json.dump(meta, open(os.path.join(OUT, 'gobbler.json'), 'w'))
# 3. the record, refreshed to 30 Nov 2026 (each number with where it was read)
D = json.loads(rd('ouro/data.json'))
lanes = {l['k']: l for l in D['lanes']}
lanes['glTF'].update(fact='X3D ROUTEs carried into glTF 2.0 + KHR_interactivity and judged; KHR_xmp_json_ld packets before that', evidence=['x3d.loom:x3d.export/BEHAVIOUR.md', 'x3d.loom:formats/gltf/SPEC.md'])
lanes['RENDER'].update(fact='three engines graded live on this page (X_ITE, Babylon, x3d.wgpu); Vulkan validation layers in x3d.wgpu receipts. Profiling: not yet')
lanes['HAIKU'].update(fact='simulated in the Gobbler record; on this page the Director is a live Haiku on the viewer\'s own account')
add = lambda **k: D['lanes'].append(dict(board=None, board_status=None, rank=None, **k))
add(k='WGPU', name='x3d.wgpu in the browser', grade='touched', group='eyes', s=0.764, fact='the Rust renderer as WebAssembly on WebGPU, refereed here; its browser API, instancing and GPU particles are on a public fork branch, not merged', evidence=['x3d.wgpu:web/index.html', 'hagsmac/x3d.wgpu@624d7ca:crates/x3d-render/src/particles.rs'])
add(k='ROUTES', name='Behaviour in Blender (ROUTE editor)', grade='built', group='structure', s=0.418, fact='X3D event graphs edited in Blender and judged across engines', evidence=['x3d.loom:x3d.export/BEHAVIOUR.md'])
add(k='DIRECT', name='The Director (this page)', grade='touched', group='hands', s=0.962, fact='an AI writes X3D, three engines play it, a referee grades every moving channel; its source is public', evidence=['hagsmac/x3d.director@ec47dac:src/director.js'])
days = {}
for row in """x3d.loom 18:44 19:10 20:8 22:14 23:27 24:20 25:6 26:30 27:3 28:46 30:1
x3d.docs 18:33 19:9 20:6 22:11 23:15 24:9 25:6 26:29 27:3 28:18
x3d.demo 18:83 19:35 20:9 22:21 23:18 24:5 25:9 26:17 28:13 30:2
x3d-blender-io 18:26 19:16 20:1 22:8 23:2 26:27 27:2 28:16
x3d.gobbler 18:4 19:3 23:1 24:3
x3d.wgpu 19:7 20:2 24:1 28:1 30:1
x3d_mcp 18:2 20:2 22:1 26:8 27:2 28:7""".splitlines():
    r, *c = row.split(); days[r] = {f'2026-11-{x.split(":")[0]}': int(x.split(':')[1]) for x in c}
D['activity'] = dict(since='2026-11-18', note='GitHub API, default branches of hagopjay/*, no merges, UTC dates, read 2026-11-30', commits_by_day=days, commits={r: sum(d.values()) for r, d in days.items()})
D['loom']['counts'].update(failure_modes=630); D['loom']['counts']['highest']['failure_modes'] = 630
D['loom']['counts']['source'].update(loom_commit='888a1b3', note='LOOM-v1.md at 888a1b3: distinct table numbers; the same count gives 273 at da11c60, as v6 shows'); D['loom']['head'] = '888a1b3'
D['v7'] = dict(fm_v6=273, fm_now=630, laws=44, commits=sum(D['activity']['commits'].values()), lanes_v6=27, lanes=len(D['lanes']))
g = json.loads(rd('graph-v3.json')); name = lambda i: g['nodes'][i]['label']
D['loops'] = [dict(name=l['name'], gain=l['gain'], prov=l['prov'], grade=l['grade'], radius=l['ring']['radius'], steps=[name(i) for i in l['steps']]) for l in g['loops']]
json.dump(D, open(os.path.join(OUT, 'data.json'), 'w'))
for f in sorted(os.listdir(OUT)): print(f, os.path.getsize(os.path.join(OUT, f)))
print(D['v7'], len(D['loops']))
