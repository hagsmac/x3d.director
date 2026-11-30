'use strict';
// The Director: an AI that writes X3D behaviour on request. What it writes is checked, converted to glTF + KHR_interactivity in
// this page (window.Converter), played in X_ITE and Babylon, and graded by the referee; the grades go back to the Director on
// the next turn, so its claims are measured, not trusted. "Break the bridge" scores the disagreements it (or you) can find.
//
// Where the AI runs, picked at start:
//   claude   - inside a claude.ai artifact that declares the `sample` capability: claude.use('sample'), on the viewer's own
//              Claude account (the viewer is asked to allow it on the first request)
//   host     - a hosted copy of this page with a same-origin POST api/director (a proxy that holds the owner's key and
//              checks an allowlist); this page never sees a key
//   scripted - neither: a scripted Director (a fixed set of scenes, not an AI), so the page always works offline
(() => {
  const { el, put, gradeTag, $, Store, worst } = window.Stage;
  const AI = { mode: 'scripted', label: 'Scripted Director (offline, not an AI)' };
  const history = [];          // [{role:'user'|'director'|'referee', text}]
  let turn = 0, points = 0, finds = [], lastScene = null, lastResult = null, busy = false, breakStep = 0, lastAsk = null, lastRec = null;

  // ---------- AI backends ------------------------------------------------------------------------------------------
  async function detect() {
    if (window.claude && typeof window.claude.use === 'function') {   // null when this view cannot run it
      try { AI.sample = await window.claude.use('sample'); } catch (e) { AI.sample = null; }
      if (AI.sample) { AI.mode = 'claude'; AI.label = 'Claude · your account'; }
      return;   // an artifact cannot reach a host proxy
    }
    try {
      const r = await fetch('api/director/health', { cache: 'no-store' });
      if (r.ok) { const j = await r.json(); AI.mode = 'host'; AI.label = 'Claude ' + (j.model || '') + ' · host key' + (j.user ? ' · ' + j.user : ''); return; }
    } catch (e) { /* no host proxy: offline */ }
  }
  async function complete(prompt, onPart) {
    if (AI.mode === 'claude') {
      // a big scene can outgrow one reply: hand back what was written and ask for the rest, up to three times
      const turns = [{ role: 'user', content: prompt }]; let text = '';
      for (let part = 0; part < 4; part++) {
        const r = await AI.sample(turns, { cache: false, model: 'claude-haiku-5-5', modelTier: 'quick' });   // a repeat must give a new scene
        text += r.text; if (!r.truncated) return text;
        if (onPart) onPart(part + 1);
        turns.splice(1, 2, { role: 'assistant', content: text }, { role: 'user', content: 'Your reply was cut off. Continue from exactly the next character. No preamble, no repetition, no new code fence.' });
      }
      throw new Error('the scene outgrew four replies; ask for a smaller one, or for more <Repeat>');
    }
    if (AI.mode === 'host') {
      const r = await fetch('api/director', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ prompt }) });
      if (!r.ok) throw new Error('host ' + r.status + ': ' + (await r.text()).slice(0, 200));
      return (await r.json()).text;
    }
    throw new Error('no AI');
  }

  // Claude is not available in this view for good (declined, disabled): go on with the scripted Director
  const GONE = new Set(['not_granted', 'sampling_disabled', 'not_declared', 'capability_disabled', 'capability_removed']);
  const SAY = { rate_limited: 'Claude is rate limited for this account right now. Try again later.', session_expired: 'Sign in to Claude again, then retry.',
    refused: 'Claude declined this request. Try asking for something else.', empty_completion: 'Claude returned nothing. Try a simpler request.', upstream_error: 'Claude could not be reached. Try again.' };
  function showAI() {
    $('aiBadge').textContent = AI.mode === 'scripted' ? 'offline' : 'live';
    $('aiBadge').className = 'badge ' + AI.mode;
    $('aiNote').textContent = 'Director: ' + AI.label + '. Storage: ' + (Store.kind === 'artifact' ? 'claude.ai artifact storage (the gallery and leaderboard are shared with everyone who opens this artifact).' : 'this browser only.');
  }

  // ---------- the brief the Director gets every turn -------------------------------------------------------------
  const KNOWN = () => [
    'Babylon 9.32 animates KHR_node_visibility only on a node\'s own meshes, so a Switch or a Transform.visible over child shapes does not change in Babylon (x3d.export FM 626; the page has a workaround toggle). Already known: worth little.',
    ...finds.slice(-8).map((f) => 'Already found this session: ' + f.sig + ' in "' + f.title + '".'),
  ].join('\n- ');
  // many channels: the worst eight, then counts
  function terse(v) {
    const one = (x) => x.key + ' ' + x.grade + (x.text ? ' ' + x.text : ''); if (v.length <= 12) return v.map(one).join('; ');
    const rank = { FAR: 0, NEAR: 1, WAIT: 2, AGREE: 3 }, w = [...v].sort((a, b) => rank[a.grade] - rank[b.grade]).slice(0, 8), c = (g) => v.filter((x) => x.grade === g).length;
    return v.length + ' channels: ' + c('AGREE') + ' AGREE, ' + c('NEAR') + ' NEAR, ' + c('FAR') + ' FAR, ' + c('WAIT') + ' WAIT; such as ' + w.map(one).join('; ');
  }
  function brief(userText, intent) {
    const last = lastResult ? `\nThe referee's verdict on your last scene "${lastScene.title}": ${terse(lastResult) || 'nothing graded'}${lastScene.unmapped.length ? '; ROUTEs the bridge did not map: ' + lastScene.unmapped.join('; ') : ''}.` : '';
    const convo = history.slice(-8).map((h) => (h.role === 'user' ? 'User: ' : h.role === 'referee' ? 'Referee: ' : 'Director: ') + h.text).join('\n');
    return `You are the Director inside a live demo for an X3D expert. The page takes the X3D 4.0 scene you write, converts it to glTF 2.0 + KHR_interactivity with x3d.export (in the browser), plays the X3D in X_ITE 16.6, the glTF in Babylon.js 9.32 and the X3D again in x3d.wgpu (Rust on WebGPU) side by side, and a referee grades every animated channel: AGREE (within 2 % of the motion, 2 degrees, 0.02 colour), NEAR (within 8 %), FAR. Your claims are measured, so be precise and honest about what you expect.

Reply with exactly two things and nothing else: first one JSON object on one line, then the X3D in one code fence:
{"say": "one or two sentences to the user", "title": "short-kebab-name", "expect": "what should move, and for a break attempt your hypothesis of where the engines will disagree"}
\`\`\`xml
<?xml version="1.0" encoding="UTF-8"?><X3D profile="Interactive" version="4.0"><Scene>...</Scene></X3D>
\`\`\`

Scale: there is no shape limit. Unless the user asks for something small, or you are breaking the bridge, build a rich scene: 60 to 300 shapes, many clocks, several nested mechanisms, 20 to 200 animated channels. If the user asks for large, go to several hundred shapes (3000 at most). Compose it: a setting, a main subject, secondary motion, small details.
Use <Repeat> to write large scenes briefly. The page expands it to plain X3D before checking: <Repeat var="i" count="24">...</Repeat>, nestable with different vars. Inside it, {expr} in any attribute is a number: the vars, pi, + - * / % ^, sin cos tan sqrt abs floor round exp min max atan2 mod(a,b) step(edge,x) rand(seed), and {hsv(h,s,v)} gives "r g b" with h in 0..1. Put {i} in every DEF inside a Repeat so names stay unique, and put the interpolators and ROUTEs of repeated nodes in a Repeat too. Example, a ring of 24 that rises in a travelling wave:
<Repeat var="i" count="24"><Transform DEF="P{i}" translation="{4*cos(2*pi*i/24)} 0 {4*sin(2*pi*i/24)}"><Shape><Appearance><Material diffuseColor="{hsv(i/24,0.7,1)}"/></Appearance><Box size="0.4 1 0.4"/></Shape></Transform><PositionInterpolator DEF="PI{i}" key="0 {0.1+0.6*i/24} {0.3+0.6*i/24} 1" keyValue="{4*cos(2*pi*i/24)} 0 {4*sin(2*pi*i/24)} {4*cos(2*pi*i/24)} 1.4 {4*sin(2*pi*i/24)} {4*cos(2*pi*i/24)} 0 {4*sin(2*pi*i/24)} {4*cos(2*pi*i/24)} 0 {4*sin(2*pi*i/24)}"/><ROUTE fromNode="T" fromField="fraction_changed" toNode="PI{i}" toField="set_fraction"/><ROUTE fromNode="PI{i}" fromField="value_changed" toNode="P{i}" toField="translation"/></Repeat>
Use <Bake>...</Bake> for anything that does not move by itself: the page merges the shapes in it into one coloured mesh, so thousands of pieces cost almost nothing. Inside a Bake: only Transform, Group, Shape, Material, Box, Cylinder, Cone, Sphere and Repeat; no DEF on Transforms, nothing animated, no Bake in a Bake. A Bake inside an animated Transform moves as one body, so bake the static body of every moving part too. A Material with a DEF inside a Bake keeps its own mesh and its colour can be animated. With Bake, a large scene should hold 1000 to 6000 pieces, 50 to 400 animated Transforms, and layers of detail near and far. Plain shapes outside Bake: at most 500.

Rules for x3d (the page rejects anything else):
- One Scene with one Viewpoint that frames the whole scene (position, orientation, fieldOfView), <DirectionalLight direction="-0.3 -0.6 -1"/>, and a Background skyColor if you like. Prefer emissive and diffuse colours: there is no environment map, so metals look black.
- Nodes allowed: Transform, Group, Switch, Shape, Appearance, Material, PhysicalMaterial, UnlitMaterial, Box, Sphere, Cone, Cylinder, Extrusion, IndexedFaceSet, ElevationGrid, Coordinate, Background, PointLight, SpotLight, TouchSensor, TimeSensor, PositionInterpolator, OrientationInterpolator, ColorInterpolator, ScalarInterpolator, IntegerSequencer, BooleanSequencer, ROUTE, Repeat, Bake, InstancedShapes, and ParticleSystem with ConeEmitter, PointEmitter, ExplosionEmitter, ForcePhysicsModel, WindPhysicsModel, BoundedPhysicsModel, Color (with colorKey on the ParticleSystem). InstancedShapes (an extension; x3d.wgpu draws it with GPU instancing) takes translation, rotation, scale, color lists, one entry per copy, and holds primitive Shapes: use it for hundreds of equal static pieces. ParticleSystem stands where a Shape does (never inside a Shape) and holds its own Appearance with an UnlitMaterial, its emitter, physics models and Color: use it when asked for fire, sparks, fountains or smoke (maxParticles up to 60000, particleSize about 0.05); glTF cannot carry it, so it is not graded. Boxes are cheapest; spheres are the heaviest, so keep them under 150.
- What the bridge maps: TimeSensor.fraction_changed -> interpolator set_fraction; PositionInterpolator -> Transform translation or scale; OrientationInterpolator -> Transform rotation; ColorInterpolator -> Material diffuseColor/emissiveColor, PhysicalMaterial baseColor, UnlitMaterial emissiveColor; ScalarInterpolator -> transparency; IntegerSequencer -> Switch whichChoice; BooleanSequencer -> Transform visible; TouchSensor.touchTime -> TimeSensor startTime. A TouchSensor sits inside a DEF'd Transform. A looping clock: loop="true"; a clicked looping clock also needs startTime="1e30".
- Every TimeSensor, interpolator, ROUTE end and animated node has a DEF. Keys run from 0 to 1 and increase. Rotation keys are less than 180 degrees apart: a full turn needs at least 4 steps. To rotate about a pivot, nest Transforms; do not use center. One clock per animated field.
- You may USE a Material or a geometry, but never USE a Transform that is animated. No Text, ImageTexture, Script, Inline, Sound, PROTO, or any url.
- When asked to build, aim for AGREE and make it look good. When asked to break the bridge, stay inside these rules and find a behaviour the engines will play differently; novel finds score, known ones barely do.
Known so far:
- ${KNOWN()}
${last}
Conversation so far:
${convo || '(none)'}
User (${intent}): ${userText}`;
  }
  function parseReply(text) {
    let j = null, x3d = null; const cut = text.search(/```|<\?xml|<X3D[\s>]/), a = text.indexOf('{');
    if (cut > a && a >= 0) { try { j = JSON.parse(text.slice(a, text.lastIndexOf('}', cut) + 1)); const m = text.slice(cut).match(/(<\?xml[^>]*\?>\s*)?<X3D[\s>][\s\S]*<\/X3D>/); x3d = m && m[0]; } catch (e) { j = null; } }
    if (!j || !x3d) { const b = text.lastIndexOf('}'); if (a < 0 || b < a) throw new Error('no JSON object in the reply'); j = JSON.parse(text.slice(a, b + 1)); x3d = j.x3d; }   // the older form, all in one JSON object
    if (typeof x3d !== 'string' || !/<X3D[\s>]/.test(x3d) || !/<Scene[\s>]/.test(x3d)) throw new Error('the reply has no X3D scene');
    return { say: String(j.say || ''), title: String(j.title || 'untitled').replace(/[^a-z0-9-]/gi, '-').slice(0, 48).toLowerCase(), expect: String(j.expect || ''), src: x3d, x3d: window.Macro.expand(x3d) };
  }
  const ALLOWED = new Set(['X3D', 'head', 'meta', 'component', 'Scene', 'Viewpoint', 'DirectionalLight', 'NavigationInfo', 'Background', 'WorldInfo', 'Transform', 'Group', 'Switch', 'Shape', 'Appearance', 'Material', 'PhysicalMaterial', 'UnlitMaterial',
    'Box', 'Sphere', 'Cone', 'Cylinder', 'Extrusion', 'IndexedFaceSet', 'ElevationGrid', 'Coordinate', 'Color', 'PointLight', 'SpotLight', 'TouchSensor', 'TimeSensor', 'PositionInterpolator', 'OrientationInterpolator', 'ColorInterpolator', 'ScalarInterpolator', 'IntegerSequencer', 'BooleanSequencer', 'ROUTE',
    'ParticleSystem', 'ConeEmitter', 'PointEmitter', 'ExplosionEmitter', 'ForcePhysicsModel', 'WindPhysicsModel', 'BoundedPhysicsModel']);
  function check(x3d) {
    if (x3d.length > 24000000) return 'longer than 24,000,000 characters after <Repeat> and <Bake>';
    const shapes = (x3d.match(/<Shape\b/g) || []).length; if (shapes > 3000) return shapes + ' shapes; 3000 is the most this page plays';
    const tags = x3d.length > 400000 ? x3d.replace(/(point|coordIndex|colorIndex|color)="[^"]{200,}"/g, '') : x3d;   // baked numbers hold no names
    const seen = new Set(), dup = [...tags.matchAll(/\bDEF\s*=\s*["']([^"']*)/g)].map((m) => m[1]).find((x) => seen.has(x) || !seen.add(x)); if (dup) return 'DEF "' + dup + '" is used twice';
    if (/\burl\s*=|<script|javascript:|ecmascript:/i.test(x3d)) return 'it contains a url or a script';
    const bad = [...new Set([...tags.matchAll(/<([A-Za-z][\w:]*)/g)].map((m) => m[1]).filter((n) => !ALLOWED.has(n)))];
    if (bad.length) return 'nodes outside the allowed set: ' + bad.join(', ');
    const doc = new DOMParser().parseFromString(x3d, 'application/xml'); if (doc.querySelector('parsererror')) return 'not well-formed XML';
    return null;
  }

  // ---------- the scripted Director: a fixed set, honest about not being an AI -------------------------------------
  const H = (vpz = 10) => `<?xml version="1.0" encoding="UTF-8"?><X3D profile="Interactive" version="4.0"><Scene><Viewpoint position="0 0 ${vpz}"/><DirectionalLight direction="-0.3 -0.6 -1"/>`;
  const R = (a, b, c, d) => `<ROUTE fromNode="${a}" fromField="${b}" toNode="${c}" toField="${d}"/>`;
  const SCRIPTED = {
    pendulum: { say: 'A pendulum: the click starts three swings that die away, and the bob glows on each pass through the bottom.', title: 'glowing-pendulum', expect: 'Pivot.rotation swings about Z with shrinking amplitude; Bob emissive pulses three times. Both should AGREE.',
      x3d: H(9) + '<Transform DEF="Pivot" translation="0 2.5 0"><TouchSensor DEF="Press"/><Transform translation="0 -2.4 0"><Shape><Appearance><Material DEF="Bob" diffuseColor="0.9 0.6 0.1" emissiveColor="0 0 0"/></Appearance><Sphere radius="0.45"/></Shape></Transform><Transform translation="0 -1.2 0"><Shape><Appearance><Material diffuseColor="0.6 0.6 0.6"/></Appearance><Cylinder radius="0.03" height="2.4"/></Shape></Transform></Transform>'
        + '<TimeSensor DEF="T" cycleInterval="4.5"/><OrientationInterpolator DEF="O" key="0 0.17 0.33 0.5 0.67 0.83 1" keyValue="0 0 1 0, 0 0 1 0.9, 0 0 1 -0.7, 0 0 1 0.5, 0 0 1 -0.3, 0 0 1 0.12, 0 0 1 0"/>'
        + '<ColorInterpolator DEF="G" key="0 0.08 0.17 0.25 0.33 0.42 0.5 0.58 0.67 1" keyValue="0 0 0, 1 0.6 0.1, 0 0 0, 0.8 0.5 0.1, 0 0 0, 0.6 0.4 0.1, 0 0 0, 0.4 0.3 0.1, 0 0 0, 0 0 0"/>'
        + R('Press', 'touchTime', 'T', 'startTime') + R('T', 'fraction_changed', 'O', 'set_fraction') + R('T', 'fraction_changed', 'G', 'set_fraction') + R('O', 'value_changed', 'Pivot', 'rotation') + R('G', 'value_changed', 'Bob', 'set_emissiveColor') + '</Scene></X3D>' },
    traffic: { say: 'A traffic light: one loop steps a Switch red, red-amber, green, amber, on real-world-ish timings.', title: 'traffic-light', expect: 'Sw.whichChoice steps 0,1,2,3. Expect FAR without the workaround (the known FM 626), AGREE with it.',
      x3d: H(8) + '<Switch DEF="Sw" whichChoice="0">' + ['1 0.1 0.1', '1 0.5 0.1', '0.1 0.9 0.2', '1 0.7 0.1'].map((c, i) => `<Shape><Appearance><Material diffuseColor="${c}" emissiveColor="${c}"/></Appearance><Sphere radius="${0.8 + 0.1 * i}"/></Shape>`).join('') + '</Switch>'
        + '<TimeSensor DEF="T" cycleInterval="6" loop="true"/><IntegerSequencer DEF="Q" key="0 0.4 0.5 0.9" keyValue="0 1 2 3"/>' + R('T', 'fraction_changed', 'Q', 'set_fraction') + R('Q', 'value_changed', 'Sw', 'set_whichChoice') + '</Scene></X3D>' },
    orbit: { say: 'A small solar system: a planet orbits on one clock while its moon spins on another, nested two deep.', title: 'planet-and-moon', expect: 'Orbit.rotation and Moon.rotation, nested; both should AGREE.',
      x3d: H(12) + '<Shape><Appearance><Material diffuseColor="1 0.8 0.2" emissiveColor="0.8 0.5 0.1"/></Appearance><Sphere radius="0.9"/></Shape><Transform DEF="Orbit"><Transform translation="3.5 0 0"><Shape><Appearance><Material diffuseColor="0.2 0.5 1"/></Appearance><Sphere radius="0.45"/></Shape><Transform DEF="Moon"><Transform translation="0.9 0 0"><Shape><Appearance><Material diffuseColor="0.8 0.8 0.8"/></Appearance><Sphere radius="0.15"/></Shape></Transform></Transform></Transform></Transform>'
        + '<TimeSensor DEF="TO" cycleInterval="8" loop="true"/><TimeSensor DEF="TM" cycleInterval="1.3" loop="true"/><OrientationInterpolator DEF="OO" key="0 0.5 1" keyValue="0 0 1 0, 0 0 1 3.14, 0 0 1 6.28"/><OrientationInterpolator DEF="OM" key="0 0.5 1" keyValue="0 0 1 0, 0 0 1 3.14, 0 0 1 6.28"/>'
        + R('TO', 'fraction_changed', 'OO', 'set_fraction') + R('TM', 'fraction_changed', 'OM', 'set_fraction') + R('OO', 'value_changed', 'Orbit', 'rotation') + R('OM', 'value_changed', 'Moon', 'rotation') + '</Scene></X3D>' },
  };
  const BREAKS = [
    { say: 'Break attempt: a full turn written as two keys, 0 and 2π. Both engines take the shortest path between equal orientations, so nothing should move; if either converter unwraps the angle, it will spin.', title: 'break-full-turn', expect: 'Hypothesis: AGREE at rest (both see no motion). A FAR means one side spun.',
      x3d: H() + '<Transform DEF="Full"><Shape><Appearance><Material diffuseColor="0.9 0.3 0.9"/></Appearance><Box size="2.5 0.6 0.6"/></Shape></Transform><TimeSensor DEF="T" cycleInterval="2" loop="true"/><OrientationInterpolator DEF="O" key="0 1" keyValue="0 0 1 0, 0 0 1 6.2831853"/>' + R('T', 'fraction_changed', 'O', 'set_fraction') + R('O', 'value_changed', 'Full', 'rotation') + '</Scene></X3D>' },
    { say: 'Break attempt: keys outside 0..1. X3D clamps the fraction to the first and last key; glTF samplers clamp time too, but the converter must scale the key times by the cycle. A key at 1.5 means the last value is never reached.', title: 'break-keys-past-one', expect: 'Hypothesis: NEAR or FAR on Slide.translation if the converter handles keys > 1 differently from X_ITE.',
      x3d: H() + '<Transform DEF="Slide"><Shape><Appearance><Material diffuseColor="0.2 0.8 0.9"/></Appearance><Box/></Shape></Transform><TimeSensor DEF="T" cycleInterval="3" loop="true"/><PositionInterpolator DEF="P" key="0 0.5 1.5" keyValue="-3 0 0 0 1 0 3 0 0"/>' + R('T', 'fraction_changed', 'P', 'set_fraction') + R('P', 'value_changed', 'Slide', 'translation') + '</Scene></X3D>' },
    { say: 'Break attempt: one clock drives two interpolators into the same field. In X3D the later event in a timestamp wins; glTF has two channels on one target, and Babylon may apply either.', title: 'break-two-writers', expect: 'Hypothesis: FAR on Fight.translation, because the two engines pick different winners.',
      x3d: H() + '<Transform DEF="Fight"><Shape><Appearance><Material diffuseColor="1 0.4 0.2"/></Appearance><Sphere radius="0.7"/></Shape></Transform><TimeSensor DEF="T" cycleInterval="2.5" loop="true"/><PositionInterpolator DEF="Up" key="0 1" keyValue="0 -2 0 0 2 0"/><PositionInterpolator DEF="Side" key="0 1" keyValue="-3 0 0 3 0 0"/>' + R('T', 'fraction_changed', 'Up', 'set_fraction') + R('T', 'fraction_changed', 'Side', 'set_fraction') + R('Up', 'value_changed', 'Fight', 'translation') + R('Side', 'value_changed', 'Fight', 'translation') + '</Scene></X3D>' },
    { say: 'Break attempt: a ColorInterpolator through grey. X3D interpolates colour in HSV; at zero saturation the hue is undefined, so the path out of grey depends on how each side picks a hue.', title: 'break-through-grey', expect: 'Hypothesis: NEAR on Paint.baseColorFactor around the grey key.',
      x3d: H() + '<Shape><Appearance><Material DEF="Paint" diffuseColor="1 0 0"/></Appearance><Sphere radius="1.2"/></Shape><TimeSensor DEF="T" cycleInterval="3" loop="true"/><ColorInterpolator DEF="C" key="0 0.5 1" keyValue="1 0 0, 0.5 0.5 0.5, 0 0 1"/>' + R('T', 'fraction_changed', 'C', 'set_fraction') + R('C', 'value_changed', 'Paint', 'set_diffuseColor') + '</Scene></X3D>' },
    { say: 'Break attempt: a negative scale. Mirroring flips the winding of every triangle; the motion itself should still agree, but the decomposition into TRS is not unique.', title: 'break-mirror', expect: 'Hypothesis: FAR on Mirror.scale if glTF\'s TRS decomposition picks a different sign.',
      x3d: H() + '<Transform DEF="Mirror"><Shape><Appearance><Material diffuseColor="0.5 0.9 0.3"/></Appearance><Cone bottomRadius="0.8" height="1.8"/></Shape></Transform><TimeSensor DEF="T" cycleInterval="2" loop="true"/><PositionInterpolator DEF="S" key="0 0.5 1" keyValue="1 1 1 -1 1 1 1 1 1"/>' + R('T', 'fraction_changed', 'S', 'set_fraction') + R('S', 'value_changed', 'Mirror', 'scale') + '</Scene></X3D>' },
  ];
  function scripted(text, intent) {
    if (intent === 'break') return BREAKS[breakStep++ % BREAKS.length];
    const t = text.toLowerCase();
    if (/pendul|swing|glow/.test(t)) return SCRIPTED.pendulum;
    if (/traffic|light|switch|step/.test(t)) return SCRIPTED.traffic;
    if (/orbit|planet|moon|sun|solar/.test(t)) return SCRIPTED.orbit;
    const all = Object.values(SCRIPTED); return all[turn % all.length];
  }

  // ---------- one turn: ask, check, convert, play, grade, score ------------------------------------------------------
  function bubble(role, ...kids) { const b = el('div', { class: 'msg ' + role }, ...kids); $('chat').append(b); $('chat').scrollTop = 1e9; return b; }
  async function direct(text, intent, opts = {}) {
    if (busy || largeBusy) return; busy = true; turn++; lastAsk = { text, intent };
    history.push({ role: 'user', text }); bubble('user', text);
    let rec = null, raw = null;
    const wait = bubble('director', el('i', null, AI.mode === 'scripted' ? 'picking a scripted scene…' : 'the Director is writing X3D…'));
    try {
      let reply = null, problem = null;
      // the same request again replays the saved scene and spends no Claude usage; "new take" and the two surprise buttons ask afresh
      const hit = AI.mode !== 'scripted' && !opts.fresh ? await findSaved(text, intent) : null;
      if (hit) { reply = { say: hit.say, title: hit.title, expect: hit.expect, x3d: window.Macro.expand(hit.src) }; rec = hit; }
      else {   // saved before anything can go wrong: the prompt is kept even when the reply is refused, cut off or breaks the bridge
        rec = { id: 'exp:' + Date.now().toString(36) + ':' + (text.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 24).replace(/^-|-$/g, '') || 'prompt'), title: text.slice(0, 48), by: (await Store.get('me')) || 'anon', prompt: text, intent,
          say: '', expect: '', src: null, verdict: [], grade: 'WAIT', status: 'asked', mode: AI.mode, ai: AI.label, at: new Date().toISOString() };
        await keep(rec);
      }
      for (let attempt = 0; !hit && attempt < (AI.mode === 'scripted' ? 1 : 2); attempt++) {
        if (AI.mode === 'scripted') reply = scripted(text, intent);
        else {
          try { raw = await complete(brief(text + (problem ? '\n(Your previous reply was rejected: ' + problem + '. Fix it and reply in the same format.)' : ''), intent), (k) => { wait.textContent = 'the Director is writing X3D… (part ' + (k + 1) + ')'; }); }
          catch (e) {
            if (!e || !GONE.has(e.code)) throw e && SAY[e.code] ? new Error(SAY[e.code]) : e;
            AI.mode = 'scripted'; AI.label = 'Scripted Director (Claude not allowed here, not an AI)'; showAI();
            reply = scripted(text, intent); problem = check(reply.x3d); break;
          }
          try { reply = parseReply(raw); } catch (e) { problem = e.message; reply = null; continue; }
        }
        problem = check(reply.x3d); if (!problem) break; reply = problem ? null : reply;
      }
      if (!reply) throw new Error('the Director\'s scene was rejected: ' + problem);
      const asked = AI.mode;
      if (!hit) Object.assign(rec, { title: reply.title, say: reply.say, expect: reply.expect, src: reply.src || reply.x3d, mode: asked, ai: AI.label, status: 'written' });
      if (!hit) await keep(rec);   // before the conversion, so a scene that breaks the bridge is kept too
      history.push({ role: 'director', text: reply.say + ' Expect: ' + reply.expect });
      put(wait, el('div', null, reply.say), el('div', { class: 'expect' }, 'expects: ' + reply.expect), el('div', { class: 'meta' }, 'converting to glTF in this page…'));
      await window.Converter.ready;
      let conv;
      try { conv = await window.Converter.convert(reply.x3d); }
      catch (e) { if (!hit) score([], null, reply, { crash: String(e).slice(0, 200) }); throw new Error('the bridge could not build this scene: ' + String(e).slice(0, 160)); }
      const sc = { id: reply.title, title: reply.title, desc: reply.expect, family: 'director', x3d: reply.x3d, gltf: conv.gltf, clocks: conv.clocks, ledger: conv.ledger, select: conv.select, convergence: conv.convergence, judge: null, lost: conv.lost };
      const unmapped = conv.ledger.filter((l) => !l.mapped).map((l) => (l.route || '') + ' (' + (l.why || '') + ')');
      lastScene = Object.assign(sc, { unmapped, prompt: text, intent, say: reply.say, expect: reply.expect }); lastResult = null; lastRec = rec;
      const mapped = wait.lastChild; mapped.textContent = ''; wait.lastChild.textContent = 'ROUTEs mapped ' + conv.ledger.filter((l) => l.mapped).length + ' of ' + conv.ledger.length + (conv.convergence.length ? ' · convergence FAILED: ' + conv.convergence.slice(0, 2).join('; ') : ' · convergence exact') + ' · playing all three…';
      await window.Stage.load(sc);
      const v = await window.Stage.exercise(sc);
      lastResult = v;
      mapped.textContent = mapped.textContent.replace(' · playing all three…', '');
      const full = experimentX3D(sc, v, rec.ai), small = full.length < 60000 && sc.gltf.length < 40000;   // a big scene keeps its short source; the page makes the rest again
      Object.assign(rec, small ? { x3d: full, gltf: sc.gltf, clocks: sc.clocks, ledger: sc.ledger, select: sc.select, convergence: sc.convergence } : { x3d: null, gltf: null, clocks: null }, { verdict: v, grade: worst(v.map((x) => x.grade)), status: 'graded', unmapped: unmapped.slice(0, 60), convergence: conv.convergence, lost: (conv.lost || []).slice(0, 20), wgpu: window.Wgpu.v ? window.Stage.wgpuVerdicts().filter((x) => x.grade !== 'AGREE').slice(0, 60) : null });
      const kept = await keep(rec);
      mapped.textContent += (hit ? ' · replayed from this browser, no Claude usage (“new take” asks again)' : '') + (kept ? ' · saved' : ' · NOT SAVED: this browser\'s storage is full or blocked');
      const pts = hit ? 0 : score(v, sc, reply, { unmapped, convergence: conv.convergence });
      const line = v.length ? terse(v) : 'no channel to grade';
      history.push({ role: 'referee', text: line });
      bubble('referee', el('b', null, 'Referee: '), v.length ? graded(v) : 'no mapped channel to grade',
        unmapped.length ? el('div', { class: 'meta' }, 'not mapped by the bridge: ' + unmapped.join('; ')) : null,
        pts ? el('div', { class: 'pts' }, '+' + pts + ' points') : null);
    } catch (e) {
      put(wait, el('span', { class: 'errtxt' }, String(e.message || e)));
      if (rec && rec.status !== 'graded') { Object.assign(rec, { status: 'failed', error: String(e.message || e).slice(0, 600), raw: rec.src ? null : raw && raw.slice(0, 120000) }); await keep(rec); }
      history.push({ role: 'referee', text: 'error: ' + String(e.message || e) });
    } finally { busy = false; renderScore(); }
  }
  // points: a new disagreement is worth more than a known one; a scene that breaks the converter is the biggest find
  function score(v, sc, reply, extra) {
    let pts = 0; const add = (sig, p, detail) => {
      const seen = finds.some((f) => f.sig === sig), known = /vis:(whichChoice|visible):FAR/.test(sig) && !$('compat').checked;
      const got = seen ? Math.round(p * 0.1) : known ? Math.round(p * 0.2) : p;
      finds.push({ sig, title: (sc && sc.title) || reply.title, detail, points: got, at: new Date().toISOString() }); pts += got;
    };
    if (extra.crash) add('converter-crash', 300, extra.crash);
    for (const x of v) {
      const sig = (x.kind || 'tr') + ':' + x.field + ':' + x.grade;
      if (x.grade === 'FAR') add(sig, 100, x.key + ' ' + x.text); else if (x.grade === 'NEAR') add(sig, 30, x.key + ' ' + x.text);
    }
    if (extra.convergence && extra.convergence.length) add('convergence', 150, extra.convergence.slice(0, 2).join('; '));
    for (const u of extra.unmapped || []) add('unmapped:' + u.replace(/\(.*$/, '').replace(/\w+\./g, ''), 15, u);
    if (v.length && v.every((x) => x.grade === 'AGREE')) pts += 20;   // a clean build is worth something too
    points += pts; return pts;
  }
  function graded(v) {
    const c = (g) => v.filter((x) => x.grade === g).length, rank = { FAR: 0, NEAR: 1, WAIT: 2, AGREE: 3 }, show = [...v].sort((a, b) => rank[a.grade] - rank[b.grade]).slice(0, 12);
    return [v.length > 12 ? el('div', null, v.length + ' channels: ', ['AGREE', 'NEAR', 'FAR', 'WAIT'].filter(c).map((g) => [gradeTag(g, g + ' ' + c(g)), ' '])) : null,
      show.map((x) => [gradeTag(x.grade), ' ', el('code', null, x.key), x.text ? ' ' + x.text : '', el('br')]), v.length > 12 ? el('div', { class: 'meta' }, 'the worst 12; every channel is in the referee table below') : null];
  }
  function renderScore() {
    $('points').textContent = points;
    const real = finds.filter((f) => f.points >= 30);
    $('finds').textContent = real.length ? real.length + ' find' + (real.length > 1 ? 's' : '') + ': ' + [...new Set(real.map((f) => f.sig))].slice(-3).join(', ') : 'no finds yet';
  }

  // ---------- experiments: saved as X3D with the prompt and the verdict in its head ---------------------------------
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' }[c]));
  function experimentX3D(sc, v, ai) {
    const meta = [['title', sc.title], ['description', sc.expect || ''], ['kansei:prompt', sc.prompt || ''], ['kansei:director', sc.say || ''], ['kansei:ai', ai],
      ['kansei:verdict', v.map((x) => x.key + ' ' + x.grade + (x.text ? ' ' + x.text : '')).join('; ')], ['kansei:unmapped', (sc.unmapped || []).join('; ')], ['kansei:saved', new Date().toISOString()]]
      .map(([n, c]) => `<meta name="${esc(n)}" content="${esc(c)}"/>`).join('');
    return /<head>/.test(sc.x3d) ? sc.x3d.replace('<head>', '<head>' + meta) : sc.x3d.replace(/(<X3D[^>]*>)/, '$1<head>' + meta + '</head>');
  }
  // the artifact's own database: what is saved here outlives this browser and every new version of the page. Each person writes
  // only under their own id; the artifact's owner and editors can read all of it. Writes go one at a time.
  const Cloud = { db: null, uid: null, kept: new Map(), chain: Promise.resolve(), error: '', done: new Set(),
    async start() {
      try {
        this.db = window.claude && window.claude.use ? await window.claude.use('db') : null; const user = this.db && await window.claude.use('user');
        this.uid = user ? await user.id() : null; if (!this.db || !this.uid) { this.db = null; return this.show(); }
        const q = await this.db.collection('runs/' + this.uid + '/items').limit(1000).get();
                q.docs.forEach((d) => { const r = d.data(); if (r && r.id) { this.kept.set(r.id, r); this.done.add(r.id + ':' + r.status + ':' + (r.verdict || []).length); } });
        // may this viewer save? found out now, not after a prompt
        await this.db.doc('runs/' + this.uid).set({ me: (await Store.get('me')) || '', count: q.docs.length, at: new Date().toISOString() });
      } catch (e) { this.error = e.code === 'invalid_argument' ? 'your access to this artifact does not let you save' : String(e.code || e.message || e); if (e.code === 'invalid_argument') this.db = null; }
      this.show(); renderGallery();
      for (const r of await local()) if (!this.kept.has(r.id)) await this.save(r);   // what this browser kept before the database existed
      this.show();
    },
    body(r) {
      const b = JSON.parse(JSON.stringify(Object.assign({}, r, { gltf: null, clocks: null, ledger: null, select: null, x3d: r.src ? null : r.x3d || null, seed: undefined })));
      const size = () => new Blob([JSON.stringify(b)]).size, cut = [() => { b.verdict = (b.verdict || []).filter((x) => x.grade !== 'AGREE').slice(0, 40); b.verdictCut = true; }, () => { b.raw = null; }, () => { b.x3d = null; }, () => { b.srcCut = (b.src || '').length; b.src = (b.src || '').slice(0, 180000); }];
      while (size() > 240000 && cut.length) cut.shift()(); return b;
    },
    save(r) {
      if (!this.db || r.seed) return Promise.resolve(false);
      const b = this.body(r), key = b.id + ':' + b.status + ':' + (b.verdict || []).length; if (this.done.has(key)) return Promise.resolve(true);
      const go = async () => {
        for (let t = 0; t < 2; t++) try { await this.db.doc('runs/' + this.uid + '/items/' + b.id.replace(/[^\w.:-]/g, '_').slice(0, 180)).set(b); this.kept.set(b.id, b); this.done.add(key); this.error = '';
          await this.db.doc('runs/' + this.uid).set({ me: (await Store.get('me')) || '', count: this.kept.size, at: new Date().toISOString() }).catch(() => {}); this.show(); return true; }
        catch (e) { this.error = String(e.code || e.message || e); if (e.code !== 'unavailable' && e.code !== 'resource_exhausted') break; await new Promise((z) => setTimeout(z, 800 + Math.random() * 900)); }
        this.show(); return false;
      };
      return (this.chain = this.chain.then(go, go));
    },
    show() { $('saveState').textContent = this.db ? 'Every prompt you send, the scene and its grades are saved in this artifact\'s database (' + this.kept.size + ' so far), which its owner and editors can read, and in this browser.' + (this.error ? ' Last database save FAILED (' + this.error + '); it is still in this browser.' : '')
      : 'Every prompt is saved in this browser only: the artifact\'s database is not available here' + (this.error ? ' (' + this.error + ')' : '') + '.'; },
  };
  // one record per Director turn, saved as it happens. When storage is full the glTF is left out: the page makes it again from the X3D
  async function keep(rec) {
    const ok = (await Store.set(rec.id, rec, false)) || (await Store.set(rec.id, Object.assign({}, rec, { gltf: null }), false));
    const cloud = await Cloud.save(rec);
    renderGallery(); return ok || cloud;
  }
  const SEEDS = window.Stage.data.seeds || [];
  const fullX3D = (r) => r.x3d || (r.src ? window.Macro.expand(r.src) : '');
  async function local() { const a = []; for (const k of await Store.list('exp:', false)) { const r = await Store.get(k, false); if (r) a.push(r); } return a; }
  async function saved() {
    const keys = [...new Set([...(await Store.list('exp:', true)), ...(await Store.list('exp:', false))])].sort().reverse();
    const items = []; for (const k of keys) { const r = (await Store.get(k, false)) || (await Store.get(k, true)); if (r) items.push(r); }
    // scenes exported earlier and built into the page: every viewer has them, whatever their browser kept
    { const here = new Set(items.map((r) => r.id)); for (const r of Cloud.kept.values()) if (!here.has(r.id)) items.push(r); }
    const have = new Set(items.map((r) => r.id)); for (const r of SEEDS) if (!have.has(r.id)) items.push(Object.assign({ seed: true }, r));
    return items.sort((a, b) => String(b.at || '').localeCompare(String(a.at || '')));
  }
  async function findSaved(text, intent) { return (await saved()).find((r) => r.mode && r.mode !== 'scripted' && r.src && !r.srcCut && r.prompt === text && r.intent === intent) || null; }
  async function open(r) {
    if (!r.src && !r.x3d) { bubble('referee', el('b', null, r.prompt || r.title), el('div', { class: 'errtxt' }, 'No scene was made: ' + (r.error || r.status || 'stopped before a reply'))); document.querySelector('[data-tab=director]').click(); return; }
    let x = r; const x3d = r.src ? window.Macro.expand(r.src) : r.x3d;
    if (!r.gltf || !r.clocks) { await window.Converter.ready; x = await window.Converter.convert(x3d); }
    return window.Stage.load({ id: r.title, title: r.title, x3d, gltf: x.gltf, clocks: x.clocks, ledger: x.ledger, select: x.select, convergence: x.convergence || [], judge: null });
  }
  // put an export ("copy all", from any browser or version) into this browser; what is already here is never overwritten
  async function importText(text) {
    let list; try { list = JSON.parse(text); } catch (e) { return 'That is not an export: paste everything that “copy all” gave you.'; }
    let added = 0, had = 0, bad = 0;
    for (const r of Array.isArray(list) ? list : [list]) {
      if (!r || typeof r.id !== 'string' || !/^exp:[\w:.-]+$/.test(r.id) || typeof (r.src || r.x3d) !== 'string') { bad++; continue; }
      if (await Store.get(r.id, false)) { had++; continue; }
      let problem; try { problem = check(r.src ? window.Macro.expand(r.src) : r.x3d); } catch (e) { problem = String(e); }
      const str = (v, n) => String(v ?? '').slice(0, n), c = { status: str(r.status, 20), error: str(r.error, 600), id: r.id, title: str(r.title, 60), by: str(r.by, 40), prompt: str(r.prompt, 4000), intent: str(r.intent, 20), say: str(r.say, 2000), expect: str(r.expect, 2000), src: r.src || null, x3d: r.src ? null : r.x3d,
        verdict: Array.isArray(r.verdict) ? r.verdict : [], grade: ['AGREE', 'NEAR', 'FAR'].includes(r.grade) ? r.grade : 'WAIT', mode: str(r.mode, 20), ai: str(r.ai, 60), at: str(r.at, 30) };
      if (problem || !((await Store.set(c.id, c, false)) | (await Cloud.save(c)))) bad++; else added++;
    }
    renderGallery(); return added + ' added, ' + had + ' already here' + (bad ? ', ' + bad + ' could not be added' : '') + '.';
  }
  function importBox(e) {
    const t = el('textarea', { rows: 5, id: 'importText', style: 'width:100%', placeholder: 'Paste an export here, or choose its file' }), out = el('span', { class: 'rec' }), f = el('input', { type: 'file', id: 'importFile', accept: '.json,application/json' });
    f.addEventListener('change', async () => { if (f.files[0]) t.value = await f.files[0].text(); });
    e.target.after(el('div', null, t, f, el('button', { class: 'btn', id: 'importGo', onclick: async () => { out.textContent = 'adding…'; const m = await importText(t.value); bubble('referee', 'Import: ' + m); out.textContent = m; } }, 'Add to the gallery'), ' ', out)); e.target.disabled = true;
  }
  async function copyAll(e) {
    const b = e.target, text = JSON.stringify((await saved()).map((r) => Object.assign({}, r, { x3d: fullX3D(r) })), null, 1);
    try { await navigator.clipboard.writeText(text); b.textContent = 'copied'; }
    catch (err) { const t = el('textarea', { rows: 6, style: 'width:100%' }); t.value = text; b.after(t); t.focus(); t.select(); b.textContent = 'copy the selected text'; }
  }
  // every turn is saved already; this puts the score on the leaderboard (and the scene in the shared gallery where there is one)
  async function saveExperiment() {
    if (!lastRec || !lastResult) { bubble('referee', 'Nothing to save yet: direct a scene first.'); return; }
    const ok = await keep(lastRec), shared = Store.kind === 'artifact' && await Store.set(lastRec.id, lastRec, true), who = (await Store.get('me')) || 'anon';
    await Store.set('board:' + who, { who, points, finds: finds.filter((f) => f.points >= 30).length, at: new Date().toISOString() }, true);
    bubble('referee', shared ? 'Saved to the shared gallery as ' : ok ? 'Saved in this browser as ' : 'Could not save ', el('code', null, lastRec.title), '.');
    renderGallery();
  }
  async function renderGallery() {
    const items = await saved();
    $('galCount').textContent = items.length;
    const boards = []; for (const k of await Store.list('board:', true)) { const b = await Store.get(k, true); if (b) boards.push(b); }
    boards.sort((a, b) => b.points - a.points);
    put($('gallery'),
      el('div', { class: 'board' }, el('h3', null, 'Break the Bridge · leaderboard'), boards.length ? boards.slice(0, 10).map((b, i) => el('div', null, (i + 1) + '. ', el('b', null, b.who), ' ', b.points + ' points, ' + b.finds + ' finds')) : el('div', { class: 'rec' }, 'No scores saved yet.')),
      items.length ? el('div', { class: 'board' }, items.filter((r) => !r.seed).length + ' saved ' + (Store.kind === 'artifact' ? 'scenes' : 'in this browser only') + (items.some((r) => r.seed) ? ', ' + items.filter((r) => r.seed).length + ' built into the page' : '') + ' · ', el('button', { class: 'link', onclick: copyAll }, 'copy all (X3D, glTF, prompts, grades)'), ' · ', el('button', { class: 'link', onclick: importBox }, 'import')) : el('div', { class: 'board' }, el('button', { class: 'link', onclick: importBox }, 'import an export from another browser')),
      items.length ? items.map((r) => el('button', { class: 'tile', title: r.prompt || '', onclick: () => open(r).catch((e) => bubble('referee', 'Could not open ' + r.title + ': ' + String(e.message || e).slice(0, 160))) },
        el('div', { class: 'tt' }, r.title), el('div', { class: 'tf' }, 'by ' + r.by + ' · ' + (r.at || '').slice(0, 10)), el('div', { class: 'tg' }, r.status === 'failed' ? gradeTag('FAR', 'failed') : gradeTag(r.grade), ' ', (r.verdict || []).length + ' channels', Cloud.kept.has(r.id) ? ' · saved' : ''),
        el('button', { class: 'link', onclick: (e) => { e.stopPropagation(); navigator.clipboard && navigator.clipboard.writeText(fullX3D(r)); e.target.textContent = 'copied'; } }, 'copy X3D')))
        : el('div', { class: 'rec' }, 'No experiments saved yet. Direct a scene: every one is saved here.'));
  }

  // ---------- the large scenes: X3D in the page, converted to glTF when opened ----------------------------------------
  const LARGE = [...(window.Stage.data.large || [])].sort((a, b) => (b.webgpu - a.webgpu) || b.shapes - a.shapes); let largeBusy = false, largeOn = null;
  const largeKey = (L) => 'large:' + window.Stage.data.toolchain.slice(0, 12) + ':' + L.sha.slice(0, 16);
  async function renderLarge(note) {
    $('largeCount').textContent = LARGE.length;
    const got = []; for (const L of LARGE) got.push(await Store.get(largeKey(L)));
    put($('largeNote'), note || 'Each opens by converting to glTF in this page (a few seconds), then plays and is graded. ✦ was made for this edition: GPU instancing and GPU particles.');
    put($('largeTiles'), LARGE.map((L, i) => el('button', { class: 'tile' + (largeOn === L.id ? ' on' : ''), title: L.desc, onclick: () => openLarge(L) },
      el('div', { class: 'tt' }, (L.webgpu ? '✦ ' : '') + L.id.replace(/-/g, ' ')), el('div', { class: 'tf' }, L.shapes.toLocaleString('en') + ' pieces · ' + L.clocks + ' clocks · ' + L.routes + ' ROUTEs'),
      el('div', { class: 'tg' }, el('span', { class: 'dot ' + (got[i] ? got[i].grade : 'WAIT') }), got[i] ? got[i].agree + ' of ' + got[i].n + ' AGREE' + (got[i].w != null ? ' · wgpu ' + got[i].w : '') : 'not graded here yet'))));
  }
  async function openLarge(L) {
    if (largeBusy || busy) return; largeBusy = true; largeOn = L.id;
    try {
      renderLarge('Converting ' + L.id + '…'); await window.Converter.ready;
      const x3d = window.Macro.expand(L.x3d), c = await window.Converter.convert(x3d), sc = Object.assign({ id: L.id, title: L.id, desc: L.desc, family: 'large', x3d, judge: null }, c);
      renderLarge('Playing ' + L.id + '; grading…'); await window.Stage.load(sc);
      const v = await window.Stage.exercise(sc), agree = v.filter((x) => x.grade === 'AGREE').length, mapped = c.ledger.filter((l) => l.mapped).length;
      const wv = window.Wgpu.v ? window.Stage.wgpuVerdicts() : [], wn = wv.length, wa = wv.filter((x) => x.grade === 'AGREE').length;
      await Store.set(largeKey(L), { w: wn ? wa : null, grade: worst(v.map((x) => x.grade)), agree, n: v.length });
      renderLarge(L.id + ': ROUTEs mapped ' + mapped + ' of ' + c.ledger.length + ', convergence ' + (c.convergence.length ? 'FAILED' : 'exact') + ', ' + agree + ' of ' + v.length + ' channels AGREE.' + (wn ? ' x3d.wgpu (' + window.Wgpu.backend + '): ' + wa + ' of ' + wn + ' AGREE.' : ''));
    } catch (e) { renderLarge('Could not play ' + L.id + ': ' + String(e.message || e).slice(0, 160)); } finally { largeBusy = false; }
  }

  // ---------- start ----------------------------------------------------------------------------------------------------
  $('send').addEventListener('click', () => { const t = $('prompt').value.trim(); if (t) { $('prompt').value = ''; direct(t, 'build'); } });
  $('prompt').addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); $('send').click(); } });
  $('breakIt').addEventListener('click', () => { const t = $('prompt').value.trim(); direct(t || 'Find a behaviour the two engines play differently.', 'break', { fresh: !t }); });
  $('surprise').addEventListener('click', () => direct('Surprise me with something beautiful that still converts cleanly.', 'build', { fresh: true }));
  $('newTake').addEventListener('click', () => { if (lastAsk) direct(lastAsk.text, lastAsk.intent, { fresh: true }); else bubble('referee', 'Direct a scene first; “new take” then asks for a different version.'); });
  $('saveExp').addEventListener('click', saveExperiment);
  (async () => {
    await detect();
    showAI();
    if (!(await Store.get('me'))) await Store.set('me', 'player-' + Math.random().toString(36).slice(2, 6));
    bubble('director', el('b', null, 'Director · ' + AI.label), el('div', null, AI.mode === 'scripted'
      ? 'No AI is connected here, so a scripted Director answers with a fixed set of scenes (try “pendulum”, “traffic light”, “orbit”, or Break the bridge). Inside claude.ai, Claude takes over.'
      : 'Describe a behaviour and I will write it in X3D; the page converts it to glTF live and the referee grades both engines. Or ask me to break the bridge.'));
    renderScore(); renderGallery(); renderLarge(); Cloud.start();
  })();
})();
