// Record and grade all 55 scenes with x3d.export's behaviour judge (X_ITE 16.6.0 plays the X3D, Babylon 9.32.0 plays the glTF,
// real mouse clicks, headless Chromium on SwiftShader), then grade with its pre-registered rules (tools/behaviour_judge.py).
//   node tools/judge55.mjs   -> build/recordings.json, build/recordings-compat-vis-meshes.json, build/behaviour-judge.json
// Cached per scene: key = sha256(scene + its glTF + judge.js + judge.py + Babylon + loaders + X_ITE). Only changed scenes are
// recorded again; grading (fast, pure Python) always reruns over the assembled recordings.
// The COMPAT=vis-meshes pass (the judge's workaround for Babylon's node-visibility bug, FM 626) runs on scenes with a vis channel.
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync, existsSync, mkdirSync, rmSync, copyFileSync } from 'node:fs';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';

const HERE = resolve(dirname(fileURLToPath(import.meta.url)), '..'), LOOM = resolve(HERE, '..', 'loomx'), EXPORT = join(LOOM, 'x3d.export');
const VENDOR = resolve(HERE, '..', 'site', 'vendor');
const BABYLON_JS = join(VENDOR, 'babylon', 'babylon.js'), LOADERS_JS = join(VENDOR, 'babylon', 'babylonjs.loaders.min.js');
const XITE = join(LOOM, 'x3d.threejs', 'bridge', 'node_modules', 'x_ite', 'dist', 'x_ite.min.js');
const CHROME = process.env.CHROME || join(process.env.HOME, 'Library/Caches/ms-playwright/chromium-1217/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing');
const sha = (b) => createHash('sha256').update(b).digest('hex');
const B = join(HERE, 'build'), CACHE = join(HERE, 'cache', 'judge');
const run = JSON.parse(readFileSync(join(B, 'behaviour.json'), 'utf8'));
const rig = sha([join(EXPORT, 'tools', 'behaviour_judge.js'), join(EXPORT, 'tools', 'behaviour_judge.py'), BABYLON_JS, LOADERS_JS, XITE].map((f) => sha(readFileSync(f))).join());
mkdirSync(join(B, 'A'), { recursive: true }); mkdirSync(CACHE, { recursive: true });

const names = Object.keys(run.scenes).filter((n) => !run.scenes[n].error && run.scenes[n].clocks.length);
for (const n of names) copyFileSync(join(HERE, 'cases', n + '.x3d'), join(B, 'A', n + '.x3d'));
const hasVis = (n) => run.scenes[n].clocks.some((k) => k.chans.some((c) => c.kind === 'vis'));
const keyOf = (n, pass) => sha(rig + 'fresh-browser-per-scene' + pass + sha(readFileSync(join(B, 'A', n + '.x3d'))) + sha(readFileSync(join(B, 'gltf', n + '.gltf'))));

function pass(label, env, list) {
  const file = 'recordings' + (env.COMPAT ? '-compat-' + env.COMPAT : '') + '.json';
  const todo = list.filter((n) => !existsSync(join(CACHE, keyOf(n, label) + '.json')));
  console.log(`${label}: ${list.length} scenes, ${list.length - todo.length} cached, ${todo.length} to record`);
  // one fresh browser per scene: recording 55 scenes back to back in the same two pages made click scenes FAR that
  // AGREE alone (two-buttons, scale-squash-click; 30 Nov 2026), so each scene gets its own judge run
  for (const n of todo) {
    rmSync(join(B, file), { force: true });
    try {
      execFileSync('node', [join(EXPORT, 'tools', 'behaviour_judge.js'), B, n], { stdio: ['ignore', 'ignore', 'inherit'],
        env: { ...process.env, ...env, CHROME, BABYLON_JS, LOADERS_JS }, timeout: 5 * 60 * 1000 });
    } catch (e) { console.log(`  judge failed (${n}): ${String(e).slice(0, 120)}`); continue; }
    const rec = JSON.parse(readFileSync(join(B, file), 'utf8')), r = rec.scenes[n];
    if (!r || r.error) { console.log(`  not cached (${n}): ${r ? r.error : 'missing'}`); continue; }
    writeFileSync(join(CACHE, keyOf(n, label) + '.json'), JSON.stringify({ head: { chromium: rec.chromium, xite: rec.xite, babylon: rec.babylon, compat: rec.compat }, scene: r }));
    process.stdout.write('.');
  }
  if (todo.length) process.stdout.write('\n');
  // assemble the full recordings file for this pass from the cache
  let head = null; const scenes = {};
  for (const n of list) { const f = join(CACHE, keyOf(n, label) + '.json'); if (!existsSync(f)) continue; const c = JSON.parse(readFileSync(f, 'utf8')); head = head || c.head; scenes[n] = c.scene; }
  writeFileSync(join(B, file), JSON.stringify({ ...(head || {}), control: null, scenes, errors: { xite: [], babylon: [] } }));
  return file;
}

const main = pass('main', {}, names);
const compat = pass('compat', { COMPAT: 'vis-meshes' }, names.filter(hasVis));
execFileSync('python3', [join(EXPORT, 'tools', 'behaviour_judge.py'), B, join(B, main), join(B, compat)], { stdio: 'inherit' });
