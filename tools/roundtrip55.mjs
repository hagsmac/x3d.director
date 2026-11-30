// Run every scene in cases/ through x3d.export's behaviour round trip (X3D -> three.js bridge -> glTF + KHR_interactivity,
// convergence checked), with a content-hash cache: a scene whose bytes, and whose toolchain, have not changed is not run again.
//   node tools/roundtrip55.mjs            -> build/gltf/*.gltf, build/behaviour.json
// The cache key is sha256(scene bytes + behaviour-gltf.js + behaviour_roundtrip.js + the bridge bundle), so a change to the
// mapping or the bridge invalidates every entry, and a change to one scene invalidates only that scene.
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync, existsSync, mkdirSync, readdirSync, rmSync, copyFileSync } from 'node:fs';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';

const HERE = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const LOOM = resolve(HERE, '..', 'loomx');
const EXPORT = join(LOOM, 'x3d.export'), BRIDGE = join(LOOM, 'x3d.threejs', 'bridge');
const CHROME = process.env.CHROME || join(process.env.HOME, 'Library/Caches/ms-playwright/chromium-1217/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing');
const sha = (b) => createHash('sha256').update(b).digest('hex');

const bundle = createRequire(import.meta.url)(join(BRIDGE, 'tools', 'bundle.js'))('body');
const toolchain = sha([readFileSync(join(EXPORT, 'src', 'behaviour-gltf.js')), readFileSync(join(EXPORT, 'tools', 'behaviour_roundtrip.js')), Buffer.from(bundle)].map(sha).join());
const cases = readdirSync(join(HERE, 'cases')).filter((f) => f.endsWith('.x3d')).sort();
const CACHE = join(HERE, 'cache', 'roundtrip'), OUT = join(HERE, 'build');
mkdirSync(CACHE, { recursive: true }); mkdirSync(join(OUT, 'gltf'), { recursive: true });

const keyOf = (f) => sha(toolchain + sha(readFileSync(join(HERE, 'cases', f))));
const todo = cases.filter((f) => !existsSync(join(CACHE, keyOf(f), 'scene.json')));
console.log(`${cases.length} scenes, ${cases.length - todo.length} cached, ${todo.length} to run (toolchain ${toolchain.slice(0, 12)})`);

if (todo.length) {
  const tmp = join(HERE, 'cache', 'tmp-run'); rmSync(tmp, { recursive: true, force: true });
  execFileSync('node', [join(EXPORT, 'tools', 'behaviour_roundtrip.js'), tmp, ...todo.map((f) => join(HERE, 'cases', f))],
    { stdio: 'inherit', env: { ...process.env, CHROME }, timeout: 30 * 60 * 1000 });
  const run = JSON.parse(readFileSync(join(tmp, 'behaviour.json'), 'utf8'));
  for (const f of todo) {
    const name = f.replace(/\.x3d$/, ''), r = run.scenes[name], dir = join(CACHE, keyOf(f));
    if (!r || r.error) { console.log(`not cached (error): ${name}: ${r ? r.error : 'missing'}`); continue; }   // errors are rerun next time
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, 'scene.json'), JSON.stringify({ ...r, rig: { chromium: run.chromium, three: run.three } }));
    copyFileSync(join(tmp, 'gltf', name + '.gltf'), join(dir, 'scene.gltf'));
  }
  rmSync(tmp, { recursive: true, force: true });
}

// assemble build/ from the cache
const all = { toolchain, scenes: {} };
for (const f of cases) {
  const name = f.replace(/\.x3d$/, ''), dir = join(CACHE, keyOf(f));
  if (!existsSync(join(dir, 'scene.json'))) { all.scenes[name] = { error: 'not converted' }; continue; }
  all.scenes[name] = JSON.parse(readFileSync(join(dir, 'scene.json'), 'utf8'));
  copyFileSync(join(dir, 'scene.gltf'), join(OUT, 'gltf', name + '.gltf'));
}
writeFileSync(join(OUT, 'behaviour.json'), JSON.stringify(all, null, 1));
const S = Object.values(all.scenes), ok = S.filter((s) => !s.error);
const routes = ok.reduce((a, s) => a + s.ledger.length, 0), mapped = ok.reduce((a, s) => a + s.ledger.filter((l) => l.mapped).length, 0);
console.log(`converted ${ok.length} of ${S.length}; ROUTEs mapped ${mapped} of ${routes}; convergence exact in ${ok.filter((s) => !s.convergence.length).length} of ${ok.length}`);
for (const [n, s] of Object.entries(all.scenes)) {
  if (s.error) console.log(`  ${n}: ERROR ${s.error}`);
  else { const um = s.ledger.filter((l) => !l.mapped); if (um.length || s.convergence.length) console.log(`  ${n}: ${um.length} unmapped${um.length ? ' (' + um.map((l) => l.why).slice(0, 2).join('; ') + ')' : ''}${s.convergence.length ? ', convergence: ' + s.convergence.slice(0, 2).join('; ') : ''}`); }
}
