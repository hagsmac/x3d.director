// Build dist/director.html: one self-contained page for a claude.ai artifact (scripts only from jsDelivr, everything else inline).
//   node tools/build.mjs        (after tools/roundtrip55.mjs and tools/judge55.mjs)
// Cached: the output is rebuilt only when an input's hash changes (cache/build.sha).
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync, existsSync, mkdirSync, readdirSync, statSync } from 'node:fs';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { gzipSync } from 'node:zlib';

const HERE = resolve(dirname(fileURLToPath(import.meta.url)), '..'), LOOM = resolve(HERE, '..', 'loomx');
const sha = (b) => createHash('sha256').update(b).digest('hex');
const rd = (p) => readFileSync(p, 'utf8');
const B = join(HERE, 'build'), SRC = join(HERE, 'src');
const bundle = createRequire(import.meta.url)(join(LOOM, 'x3d.threejs', 'bridge', 'tools', 'bundle.js'))('body');
const bg = rd(join(LOOM, 'x3d.export', 'src', 'behaviour-gltf.js'));
const xiteCss = rd(join(LOOM, 'x3d.threejs', 'bridge', 'node_modules', 'x_ite', 'dist', 'x_ite.css')).replace(/url\([^)]*\)/g, 'none');   // its images are for the splash and menus, both off; the artifact blocks external images anyway

const wasm = readFileSync(join(HERE, 'wgpu', 'x3d_web_bg.wasm')), glue = rd(join(HERE, 'wgpu', 'x3d_web.js'));   // x3d.wgpu, built by its web/build.sh recipe
const SEED_FILES = existsSync(join(HERE, 'seeds')) ? readdirSync(join(HERE, 'seeds')).filter((f) => f.endsWith('.json')).sort() : [];
const inputs = [...SEED_FILES.map((f) => rd(join(HERE, 'seeds', f))), wasm, glue, bundle, bg, xiteCss, ...['page.html', 'style.css', 'app.js', 'convert.js', 'wgpu.js', 'repeat.js', 'bake.js', 'director.js', 'gobbler.js'].map((f) => rd(join(SRC, f))),
  rd(join(B, 'behaviour.json')), existsSync(join(B, 'behaviour-judge.json')) ? rd(join(B, 'behaviour-judge.json')) : '',
  ...(existsSync(join(HERE, 'large')) ? readdirSync(join(HERE, 'large')).sort().map((f) => rd(join(HERE, 'large', f))) : []),
  ...readdirSync(join(HERE, 'cases')).sort().map((f) => rd(join(HERE, 'cases', f))), ...readdirSync(join(B, 'gltf')).sort().map((f) => rd(join(B, 'gltf', f)))];
const key = sha(inputs.map(sha).join());
mkdirSync(join(HERE, 'dist'), { recursive: true }); mkdirSync(join(HERE, 'cache'), { recursive: true });
const out = join(HERE, 'dist', 'director.html');
if (existsSync(out) && existsSync(join(HERE, 'cache', 'build.sha')) && rd(join(HERE, 'cache', 'build.sha')) === key) { console.log('dist/director.html is current (cached)'); process.exit(0); }

// the suite: each scene's X3D, glTF, mapped clocks and ledger, and the judge's recorded grades (main and visibility workaround)
const run = JSON.parse(rd(join(B, 'behaviour.json')));
const judge = existsSync(join(B, 'behaviour-judge.json')) ? JSON.parse(rd(join(B, 'behaviour-judge.json'))) : { runs: {} };
const runOf = (re) => Object.entries(judge.runs).find(([k]) => re.test(k));
const mainRun = runOf(/recordings\.json$/), compatRun = runOf(/recordings-compat-vis-meshes\.json$/);
const meta = (x, n) => (x.match(new RegExp(`<meta name="${n}" content="([^"]*)"`)) || [])[1] || '';
const scenes = Object.keys(run.scenes).sort().map((id) => {
  const s = run.scenes[id], x3d = rd(join(HERE, 'cases', id + '.x3d'));
  return { id, title: id.replace(/-/g, ' '), desc: meta(x3d, 'description'), family: meta(x3d, 'family'), origin: /x3d\.export/.test(meta(x3d, 'origin')) ? 'x3d.export' : 'director',
    sha: sha(x3d), x3d, gltf: rd(join(B, 'gltf', id + '.gltf')), clocks: s.clocks, ledger: s.ledger, select: s.select, convergence: s.convergence,
    judge: { main: mainRun ? mainRun[1].scenes[id] || null : null, compat: compatRun ? compatRun[1].scenes[id] || null : null } };
});
// count what a scene holds after <Repeat> and <Bake>, with the page's own expanders
const win = {}; for (const f of ['repeat.js', 'bake.js']) new Function('window', rd(join(SRC, f)))(win);
// the large scenes carry X3D only: the page converts them when they are opened
const count = (x, re) => (x.match(re) || []).length;
const large = (existsSync(join(HERE, 'large')) ? readdirSync(join(HERE, 'large')) : []).filter((f) => f.endsWith('.x3d')).sort().map((f) => { const x3d = rd(join(HERE, 'large', f));
  return { id: f.replace(/\.x3d$/, ''), desc: meta(x3d, 'description'), sha: sha(x3d), x3d, webgpu: /<(InstancedShapes|ParticleSystem)\b/.test(x3d), shapes: (/<InstancedShapes\b/.test(x3d) ? win.Macro.pieces(x3d) : win.Bake.expand(win.Repeat.expand(x3d)).pieces) || count(x3d, /<Shape>/g), clocks: count(win.Macro.expand(x3d), /<TimeSensor/g), routes: count(win.Macro.expand(x3d), /<ROUTE/g) }; });
// saved Director scenes (the gallery's "copy all"), built in for every viewer: prompt, short X3D, verdict; the page makes the glTF again
const seedIds = new Set(), seeds = SEED_FILES.flatMap((f) => JSON.parse(rd(join(HERE, 'seeds', f)))).filter((r) => /^exp:/.test(r.id) && !seedIds.has(r.id) && seedIds.add(r.id))
  .map(({ id, title, by, prompt, intent, say, expect, src, x3d, verdict, grade, mode, ai, at }) => ({ id, title, by, prompt, intent, say, expect, src, x3d: src ? null : x3d, verdict, grade, mode, ai, at }));
const suite = { seeds, toolchain: run.toolchain, rig: mainRun ? mainRun[1].rig : null, scenes, large };

// inline text must not close its own <script>; JSON escapes '<' so nothing in it can
const noClose = (s) => s.replace(/<\/script/gi, '<\\/script');
let html = rd(join(SRC, 'page.html'));
const fill = (tag, text) => { if (!html.includes(tag)) throw new Error('template slot missing: ' + tag); html = html.split(tag).join(text); };
fill('/*@@XITE_CSS@@*/', xiteCss);
fill('/*@@STYLE@@*/', rd(join(SRC, 'style.css')));
fill('@@SUITE@@', JSON.stringify(suite).replace(/</g, '\\u003c'));
fill('@@BRIDGE@@', noClose(bundle));
fill('@@BG@@', noClose(bg));
fill('/*@@CONVERT@@*/', noClose(rd(join(SRC, 'convert.js'))));
fill('@@WASM@@', gzipSync(wasm, { level: 9 }).toString('base64'));
fill('@@WGPUJS@@', noClose(glue));
fill('/*@@WGPU@@*/', noClose(rd(join(SRC, 'wgpu.js'))));
fill('/*@@APP@@*/', noClose(rd(join(SRC, 'app.js'))));
fill('/*@@REPEAT@@*/', noClose(rd(join(SRC, 'repeat.js'))));
fill('/*@@BAKE@@*/', noClose(rd(join(SRC, 'bake.js'))));
fill('/*@@DIRECTOR@@*/', noClose(rd(join(SRC, 'director.js'))));
fill('/*@@GOBBLER@@*/', noClose(rd(join(SRC, 'gobbler.js'))));
writeFileSync(out, html); writeFileSync(join(HERE, 'cache', 'build.sha'), key);
const mb = (statSync(out).size / 1048576).toFixed(2);
console.log(`dist/director.html: ${mb} MiB (artifact limit 16 MiB), ${scenes.length} scenes, judge runs: ${mainRun ? 'main' : 'none'}${compatRun ? ' + compat' : ''}`);
