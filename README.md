# One behaviour, two standards: the Director edition

A single HTML page, ready to publish as a claude.ai artifact, that:

- plays **55 X3D behaviour scenes** in X_ITE 16.6.0 next to the glTF 2.0 + KHR_interactivity that x3d.export makes from them, in Babylon.js 9.32.0;
- grades every animated channel live with the behaviour judge's rules, next to the grade the headless judge recorded;
- lets an AI **Director** write new X3D on request. The page converts it to glTF itself (x3d.export + the x3d.threejs bridge + three.js GLTFExporter, in the browser), plays both, and grades them. **Break the Bridge** scores the disagreements found.

## Build (every step is cached by content hash: unchanged inputs are never redone)

```
python3 tools/cases55.py        # cases/: x3d.export's 16 behaviour cases + 39 more (7 families)
node tools/roundtrip55.mjs      # build/gltf, build/behaviour.json   (cache/roundtrip)
node tools/judge55.mjs          # build/behaviour-judge.json          (cache/judge, one fresh browser per scene)
python3 tools/large8.py         # large/: eight scenes of 100 to 550 shapes, converted in the page when opened
python3 tools/colossal6.py      # large/: six scenes of 3,700 to 11,700 pieces, in the <Repeat>/<Bake> shorthand
python3 tools/more6.py          # large/: six more (Rubik cubes, wave pendulum, Galton board, 4D hypercube, Lorenz, DNA)
python3 tools/more5.py          # large/: Fourier scribe, Hopf fibration, chaos fan, two-faced sculpture, Life on a torus
node tools/build.mjs            # dist/director.html                  (cache/build.sha)
node tools/serve.mjs            # http://localhost:8891 under a CSP modelled on claude.ai artifacts
```

Needs the scratch checkout in `../loomx` (x3d.export, x3d.threejs bridge with its node_modules) and Playwright's Chromium 1217.

## Where the AI runs (picked by the page)

| Mode | When | Whose usage |
|---|---|---|
| `claude` | inside a claude.ai artifact published with `capabilities: {sample: {}}` (`claude.use('sample')`, Haiku 5.5 or the quick tier) | the viewer's own Claude account |
| `host` | a hosted copy that answers `POST api/director` (a proxy holding the owner's key and an email allowlist) | the owner's API key. **Not built yet.** |
| `scripted` | neither | none: a fixed set of scenes, labelled as not an AI |

## Publish (you do this; nothing here publishes)

1. In a claude.ai chat, attach `dist/director.html` and ask Claude to publish it as an artifact unchanged.
2. Share it from the artifact's Share menu: invite friends by email (up to 50 outside your organization), or use "anyone with the link".
3. Viewers sign in to use the Director with their own Claude usage. Every Director scene is saved as it happens in the viewer's own browser; the same prompt replays it without Claude usage ("new take" asks again). Nothing is shared between viewers: the artifact runtime has no `window.storage`.

## Not verified

- **The real claude.ai artifact:** its sandbox, its Content-Security-Policy, and its `window.claude` and `window.storage` APIs. The local server models the documented policy; the API names come from third-party write-ups.
- **Which model answers:** the page names `claude-haiku-5-5`; where a viewer cannot use it, claude.ai answers with its quick tier.
- **Real GPUs, Safari and Firefox:** not measured.

## WebGPU edition (branch `webgpu`)
A separate page and a separate artifact; the first edition stays as `releases/director-v7.html` on `main` (tag `artifact-1-v7`).
- Third engine: `wgpu/` holds x3d.wgpu built for the browser (branch `director-webgpu` of github.com/hagsmac/x3d.wgpu, commit 624d7ca): with `RUSTFLAGS="--remap-path-prefix=$HOME/.cargo=/cargo"` (keeps local paths out of the page), `cargo build -p x3d-web --target wasm32-unknown-unknown --profile web`, then `wasm-bindgen --target web --no-typescript --out-dir wgpu …/x3d_web.wasm` (0.2.130). `tools/build.mjs` inlines it (gzip, base64).
- `src/wgpu.js`: loads it, forwards clicks, reads its channels; the referee grades it against X_ITE by the same rules. `?wgpu=gl` tries the WebGL2 fallback.
- Colour: "Match X3D colour" shows Babylon's output unencoded under X3D's lights. Why it is needed: the bridge writes X3D's display-value colours into glTF's linear fields, and loses light directions (three keeps them in a target, GLTFExporter writes the node's rotation).
- `tools/webgpu3.py`: three showpieces (InstancedShapes, ParticleSystem).
- `node tools/serve.mjs 8892`.

### Saving, power, Gobbler (artifact 2, v5 to v8)
- Every Director prompt is saved before it is asked, then updated (written, graded, failed with the error and the raw reply): browser + artifact database `runs/<viewer id>/items/<exp id>`. Rules: each viewer (Contributor up) writes only their own; owner and editors read all. Claude reads them with ArtifactData (`list` `runs`, then `runs/<id>/items`).
- `src/gobbler.js`: which engines draw (tab, solo button, off-screen), and the Gobbler tab. A load or grade always wakes all three.
- `tools/gobbler7.py`: builds `gobbler/` (published beside the page) from x3d.demo's gobbler-gyroscope-webgpu v6 with checked edits. Republish `gobbler/*` when it changes.
