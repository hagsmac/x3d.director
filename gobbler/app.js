/* ==== swarm/model.js (x3d.demo gobbler-gyroscope-webgpu v6, unchanged) ==== */
/* Gobbler Swarm model: N replicas of the Gobbler.flyte LangGraph cycle, each riding one flywheel hoop.

   One agent = one replica of the compiled graph in x3d.gobbler flyte/gobbler_flyte/gobbler.py:
     open -> scout -(signal)-> weaver -> witness -(refused, attempts left)-> weaver ... -> council -(ask)-> ask/wait -> keeper -> assayer -> close
                   \-(no signal)----------------------------------------------------------------------------------> assayer
   Its angle on the hoop is its stage, so crowds on a hoop are queues and red backflow is a witness refusal.

   Every branch probability below is a count from the recorded sim tapes (x3d.gobbler flyte/runs/sim-2026-11-18*, five runs,
   240 cycles, 3,137 tape rows, mode "sim", zero model calls); source/calibrate.py rebuilds swarm/calibration.json from them.
   HOLD is never recorded (0 of 175 councils); it only appears when the Chaos slider injects it, and the panel says so.

   The state machine is integer-only (u32 state, PCG32 draws, u32 thresholds) so the JavaScript reference below and the
   WGSL compute twin in gpu.js produce bit-identical states; tests/parity.html checks that. */
(() => {
  'use strict';
  const S = { IDLE: 0, SCOUT: 1, WEAVE: 2, WITNESS: 3, REWIND: 4, COUNCIL: 5, ASK: 6, KEEPER: 7, ASSAY: 8, SKIP: 9, HOLD: 10 };
  const STAGE_NAMES = ['open', 'scout', 'weaver', 'witness', 'refused', 'council', 'ask human', 'keeper', 'assayer', 'no signal', 'hold'];
  // sector of the hoop each stage occupies, as a fraction of a turn: [from, to]
  const SECTOR = [[0, .06], [.06, .20], [.20, .40], [.40, .54], [.54, .20], [.54, .62], [.62, .62], [.62, .80], [.80, 1.0], [.20, .80], [.62, .62]];
  const COLOR = [
    [0.62, 0.50, 0.28], [0.30, 0.86, 1.00], [1.00, 0.76, 0.30], [0.70, 0.52, 1.00], [1.00, 0.22, 0.16], [1.00, 0.96, 0.88],
    [1.00, 0.40, 0.70], [0.55, 1.00, 0.45], [1.00, 0.58, 0.22], [0.30, 0.36, 0.50], [0.85, 0.08, 0.32]];
  // recorded counts (calibration.json "counts", "weave_attempts_hist", facets); thresholds are p * 2^32
  const REC = {
    cycles: 240, signal: 175, attempts: [90, 40, 45], ask: 40, proceed: 135, hold: 0,
    asked_answered: 12, asked_timeout: 20, refusal: [45, 45, 40], haikuWeaves: 260, proceduralWeaves: 45,
    spendUSD: 0.141490, // sum of per-cycle spend over the 175 admitted cycles (mean 0.0008085 x 175), simulated Haiku prices
    tapeRows: 3137, runs: 5,
  };
  const T = (p) => Math.min(4294967295, Math.floor(p * 4294967296)) >>> 0;
  const P = {
    signal: REC.signal / REC.cycles,                                   // 0.729
    pass1: REC.attempts[0] / REC.signal,                               // 0.514 first attempt passes
    pass2: REC.attempts[1] / (REC.signal - REC.attempts[0]),           // 0.471 second attempt passes
    ask: REC.ask / REC.signal,                                         // 0.229
    answered: REC.asked_answered / (REC.asked_answered + REC.asked_timeout), // 0.375 (rest time out to the preferred pick)
    ref0: REC.refusal[0] / 130, ref01: (REC.refusal[0] + REC.refusal[1]) / 130,
    usdPerHaikuWeave: REC.spendUSD / REC.haikuWeaves,                  // $0.000544
  };
  const REFUSAL_CODES = ['GATE_CONTAINMENT', 'MCP_SEMANTIC_PROFILE_COMPONENT', 'GATE_NODE_FORBIDDEN'];
  // durations in sim ticks (30 ticks = 1 s at speed 1x): base + draw % span. One cycle is about 10 s on screen for a 30 min cron, x180.
  const DUR = {
    IDLE: [24, 96], SCOUT: [36, 24], WEAVE: [48, 36], WEAVE_PROC: [20, 10], WITNESS: [30, 20], REWIND: [16, 8], COUNCIL: [16, 10],
    ASK_ANSWERED: [60, 60], ASK_TIMEOUT: [200, 40], KEEPER: [36, 24], ASSAY: [40, 20], SKIP: [60, 30], HOLD: [50, 20],
  };
  const TICK_HZ = 30, CRON_MIN = 30;

  /* Counter layout (u32): events are cumulative, occupancy and histogram are rebuilt every frame. */
  const C = {
    CYCLES: 0, SIGNAL: 1, NOSIGNAL: 2, HAIKU: 3, PROC: 4, PASS: 5, REFUSED: 6, REF0: 7, REF1: 8, REF2: 9, PROCEED: 10, ASK: 11,
    ANSWERED: 12, TIMEOUT: 13, COMMIT: 14, HOLD: 15, FIRSTPASS: 16,
    LOOP_COMMIT: 32, LOOP_REFUSED: 48, LOOP_ASK: 64, LOOP_CYCLES: 80,
    OCC: 128, // + loop * 16 + stage
    HIST: 384, // + loop * 64 + bin
    SIZE: 1024,
  };
  const LOOPS = 10, BINS = 64;

  /* PCG32 (RXS-M-XS output), u32 throughout. Returns the new state; the draw is left in OUT[0]. */
  const OUT = new Uint32Array(1);
  function pcg(s) {
    s = (Math.imul(s, 747796405) + 2891336453) >>> 0;
    let w = Math.imul(((s >>> (((s >>> 28) + 4) >>> 0)) ^ s) >>> 0, 277803737) >>> 0;
    OUT[0] = ((w >>> 22) ^ w) >>> 0;
    return s;
  }
  function hash32(x) { x = (x ^ 61 ^ (x >>> 16)) >>> 0; x = Math.imul(x, 9) >>> 0; x = (x ^ (x >>> 4)) >>> 0; x = Math.imul(x, 0x27d4eb2d) >>> 0; return (x ^ (x >>> 15)) >>> 0; }

  /* Params the step reads (u32): thresholds, chaos-scaled each frame. Index names shared with WGSL. */
  const PI = { STEPS: 0, N: 1, T_SIGNAL: 2, T_PASS1: 3, T_PASS2: 4, T_ASK: 5, T_HOLD: 6, T_ANSWERED: 7, T_REF0: 8, T_REF01: 9, SIZE: 16 };
  function params(n, steps, chaos = 0) {
    const p = new Uint32Array(PI.SIZE);
    const k = 1 - 0.6 * chaos;                         // chaos lowers witness pass rates and injects holds at council
    p[PI.STEPS] = steps; p[PI.N] = n;
    p[PI.T_SIGNAL] = T(P.signal); p[PI.T_PASS1] = T(P.pass1 * k); p[PI.T_PASS2] = T(P.pass2 * k);
    p[PI.T_ASK] = T(P.ask); p[PI.T_HOLD] = T(0.25 * chaos); p[PI.T_ANSWERED] = T(P.answered);
    p[PI.T_REF0] = T(P.ref0); p[PI.T_REF01] = T(P.ref01);
    return p;
  }

  /* Agent state, 4 x u32: x = meta (loop 0-3, stage 4-7, attempt 8-9, refusal code 10-11, answered 12, committed 13, fresh 14),
     y = tick in stage, z = stage duration, w = PCG state. */
  const LOOP_WEIGHTS_DEFAULT = [1.4, 2.367, 4.3, 3.978, 3.656, 2.044, 1.722, 3.333, 2.689, 3.011]; // ring radii from graph-v3.json loops[].ring
  function init(n, seed = 0x9e3779b9, weights = LOOP_WEIGHTS_DEFAULT) {
    const a = new Uint32Array(n * 4), cum = []; let tot = 0;
    for (const w of weights) { tot += w; cum.push(tot); }
    for (let i = 0; i < n; i++) {
      let s = hash32((i * 0x9e3779b9 ^ seed) >>> 0) || 1;
      s = pcg(s); const u = OUT[0] / 4294967296 * tot; let l = 0; while (l < LOOPS - 1 && u >= cum[l]) l++;
      s = pcg(s); const d = 1 + (OUT[0] % 420); // spread over one mean cycle (~403 ticks) so the swarm does not start in waves
      a[i * 4] = l | (S.IDLE << 4); a[i * 4 + 1] = 0; a[i * 4 + 2] = d; a[i * 4 + 3] = s;
    }
    return a;
  }

  /* One tick for one agent. cnt may be null (parity runs skip counters). Mirrors swarmStep() in gpu.js line for line. */
  function stepAgent(a, o, p, cnt) {
    let m = a[o], t = a[o + 1] + 1, d = a[o + 2], s = a[o + 3];
    m &= ~(1 << 14);                                   // "fresh" lasts one tick
    if (t < d) { a[o] = m; a[o + 1] = t; return; }
    const l = m & 15, st = (m >>> 4) & 15;
    let att = (m >>> 8) & 3, code = (m >>> 10) & 3, ans = (m >>> 12) & 1, com = (m >>> 13) & 1, ns = st, dur = DUR.IDLE;
    const inc = (k) => { if (cnt) cnt[k]++; };
    s = pcg(s); const r = OUT[0];
    if (st === S.IDLE) { ns = S.SCOUT; dur = DUR.SCOUT; com = 0; att = 0; inc(C.CYCLES); inc(C.LOOP_CYCLES + l); }
    else if (st === S.SCOUT) {
      if (r < p[PI.T_SIGNAL]) { ns = S.WEAVE; att = 1; dur = DUR.WEAVE; inc(C.SIGNAL); inc(C.HAIKU); }
      else { ns = S.SKIP; dur = DUR.SKIP; inc(C.NOSIGNAL); }
    } else if (st === S.WEAVE) { ns = S.WITNESS; dur = DUR.WITNESS; }
    else if (st === S.WITNESS) {
      const pass = att >= 3 || (att === 1 ? r < p[PI.T_PASS1] : r < p[PI.T_PASS2]);
      if (pass) { ns = S.COUNCIL; dur = DUR.COUNCIL; inc(C.PASS); if (att === 1) inc(C.FIRSTPASS); }
      else {
        s = pcg(s); const q = OUT[0];
        code = q < p[PI.T_REF0] ? 0 : (q < p[PI.T_REF01] ? 1 : 2);
        ns = S.REWIND; dur = DUR.REWIND; inc(C.REFUSED); inc(C.REF0 + code); inc(C.LOOP_REFUSED + l);
      }
    } else if (st === S.REWIND) {
      att = Math.min(3, att + 1); ns = S.WEAVE;
      if (att >= 3) { dur = DUR.WEAVE_PROC; inc(C.PROC); } else { dur = DUR.WEAVE; inc(C.HAIKU); }
    } else if (st === S.COUNCIL) {
      if (r < p[PI.T_HOLD]) { ns = S.HOLD; dur = DUR.HOLD; inc(C.HOLD); }
      else {
        s = pcg(s); const q = OUT[0];
        if (q < p[PI.T_ASK]) {
          s = pcg(s); ans = OUT[0] < p[PI.T_ANSWERED] ? 1 : 0;
          ns = S.ASK; dur = ans ? DUR.ASK_ANSWERED : DUR.ASK_TIMEOUT; inc(C.ASK); inc(C.LOOP_ASK + l);
        } else { ns = S.KEEPER; dur = DUR.KEEPER; inc(C.PROCEED); }
      }
    } else if (st === S.ASK) { ns = S.KEEPER; dur = DUR.KEEPER; inc(ans ? C.ANSWERED : C.TIMEOUT); }
    else if (st === S.KEEPER) { ns = S.ASSAY; dur = DUR.ASSAY; com = 1; inc(C.COMMIT); inc(C.LOOP_COMMIT + l); }
    else if (st === S.ASSAY) { ns = S.IDLE; dur = DUR.IDLE; }
    else if (st === S.SKIP) { ns = S.ASSAY; dur = DUR.ASSAY; com = 0; }
    else { ns = S.ASSAY; dur = DUR.ASSAY; com = 0; } // HOLD
    s = pcg(s); const nd = dur[0] + (OUT[0] % dur[1]);
    a[o] = l | (ns << 4) | (att << 8) | (code << 10) | (ans << 12) | (com << 13) | (1 << 14);
    a[o + 1] = 0; a[o + 2] = nd; a[o + 3] = s;
  }

  function frac(stage, f) { const sec = SECTOR[stage]; return sec[0] + (sec[1] - sec[0]) * f; }

  /* CPU step for the WebGL2 path and for tests: steps ticks, then rebuilds occupancy and the angle histogram. */
  function cpuStep(a, n, p, cnt, steps) {
    for (let k = 0; k < steps; k++) for (let i = 0; i < n; i++) stepAgent(a, i * 4, p, cnt);
    if (!cnt) return;
    cnt.fill(0, C.OCC, C.SIZE);
    for (let i = 0; i < n; i++) {
      const m = a[i * 4], l = m & 15, st = (m >>> 4) & 15;
      cnt[C.OCC + l * 16 + st]++;
      const fr = frac(st, Math.min(1, a[i * 4 + 1] / Math.max(1, a[i * 4 + 2])));
      cnt[C.HIST + l * BINS + (Math.floor(((fr % 1) + 1) % 1 * BINS) & 63)]++;
    }
  }

  function fnv(a) { let h = 2166136261 >>> 0; for (let i = 0; i < a.length; i++) { h ^= a[i]; h = Math.imul(h, 16777619) >>> 0; } return h; }

  window.GobblerSwarmModel = { S, STAGE_NAMES, SECTOR, COLOR, REC, P, PI, C, DUR, TICK_HZ, CRON_MIN, LOOPS, BINS, REFUSAL_CODES,
    LOOP_WEIGHTS_DEFAULT, pcg, hash32, params, init, stepAgent, cpuStep, frac, fnv };
})();

/* ==== swarm/gpu.js (x3d.demo gobbler-gyroscope-webgpu v6, unchanged) ==== */
/* Gobbler Swarm, WebGPU backend: a compute pass steps every replica's LangGraph state machine (the WGSL twin of
   model.js stepAgent), a second pass rebuilds per-hoop stage occupancy and a 64-bin angle histogram with atomics, and the
   render passes draw agents, admitted-entry sparks, the ring spectrum and the core into an HDR target with a five-level bloom.
   When the page's Babylon engine is on WebGPU we draw on Babylon's own GPUDevice and bind its kinetics buffer (kinLoops) directly,
   so agents ride the hoops' live matrices with zero readback lag. */
(() => {
  'use strict';
  const M = window.GobblerSwarmModel;
  const SENTINELS = 1024;   // v3: replicas 0..1023 are read back with the counters (16 KB) for the pipeline layer

  const STEP_WGSL = /* wgsl */`
@group(0) @binding(0) var<storage, read> P: array<u32, 16>;
@group(0) @binding(1) var<storage, read_write> A: array<vec4u>;
@group(0) @binding(2) var<storage, read_write> K: array<atomic<u32>>;
var<private> rs: u32;
fn pcg() -> u32 { rs = rs * 747796405u + 2891336453u; let w = ((rs >> ((rs >> 28u) + 4u)) ^ rs) * 277803737u; return (w >> 22u) ^ w; }
fn inc(k: u32) { if (P[10] == 1u) { atomicAdd(&K[k], 1u); } }
fn tick(a0: vec4u) -> vec4u {
  let m = a0.x & ~(1u << 14u);
  let t = a0.y + 1u;
  if (t < a0.z) { return vec4u(m, t, a0.z, a0.w); }
  rs = a0.w;
  let l = m & 15u; let st = (m >> 4u) & 15u;
  var att = (m >> 8u) & 3u; var code = (m >> 10u) & 3u; var ans = (m >> 12u) & 1u; var com = (m >> 13u) & 1u;
  var ns = st; var db = 24u; var ds = 96u;
  let r = pcg();
  if (st == 0u) { ns = 1u; db = 36u; ds = 24u; com = 0u; att = 0u; inc(0u); inc(80u + l); }
  else if (st == 1u) {
    if (r < P[2]) { ns = 2u; att = 1u; db = 48u; ds = 36u; inc(1u); inc(3u); }
    else { ns = 9u; db = 60u; ds = 30u; inc(2u); }
  } else if (st == 2u) { ns = 3u; db = 30u; ds = 20u; }
  else if (st == 3u) {
    var ok = att >= 3u;
    if (!ok) { if (att == 1u) { ok = r < P[3]; } else { ok = r < P[4]; } }
    if (ok) { ns = 5u; db = 16u; ds = 10u; inc(5u); if (att == 1u) { inc(16u); } }
    else { let q = pcg(); code = select(select(2u, 1u, q < P[9]), 0u, q < P[8]); ns = 4u; db = 16u; ds = 8u; inc(6u); inc(7u + code); inc(48u + l); }
  } else if (st == 4u) {
    att = min(3u, att + 1u); ns = 2u;
    if (att >= 3u) { db = 20u; ds = 10u; inc(4u); } else { db = 48u; ds = 36u; inc(3u); }
  } else if (st == 5u) {
    if (r < P[6]) { ns = 10u; db = 50u; ds = 20u; inc(15u); }
    else {
      let q = pcg();
      if (q < P[5]) {
        ans = select(0u, 1u, pcg() < P[7]); ns = 6u;
        if (ans == 1u) { db = 60u; ds = 60u; } else { db = 200u; ds = 40u; }
        inc(11u); inc(64u + l);
      } else { ns = 7u; db = 36u; ds = 24u; inc(10u); }
    }
  } else if (st == 6u) { ns = 7u; db = 36u; ds = 24u; inc(select(13u, 12u, ans == 1u)); }
  else if (st == 7u) { ns = 8u; db = 40u; ds = 20u; com = 1u; inc(14u); inc(32u + l); }
  else if (st == 8u) { ns = 0u; db = 24u; ds = 96u; }
  else { ns = 8u; db = 40u; ds = 20u; com = 0u; }
  let nd = db + pcg() % ds;
  return vec4u(l | (ns << 4u) | (att << 8u) | (code << 10u) | (ans << 12u) | (com << 13u) | (1u << 14u), 0u, nd, rs);
}
var<private> SEC: array<vec2f, 11> = array<vec2f, 11>(vec2f(0.0, .06), vec2f(.06, .20), vec2f(.20, .40), vec2f(.40, .54), vec2f(.54, .20), vec2f(.54, .62),
  vec2f(.62, .62), vec2f(.62, .80), vec2f(.80, 1.0), vec2f(.20, .80), vec2f(.62, .62));
@compute @workgroup_size(256) fn clear(@builtin(global_invocation_id) g: vec3u) {
  let k = 128u + g.x; if (k < 1024u) { atomicStore(&K[k], 0u); }
}
@compute @workgroup_size(256) fn step(@builtin(global_invocation_id) g: vec3u) {
  let i = g.x; if (i >= P[1]) { return; }
  var a = A[i];
  for (var k = 0u; k < P[0]; k++) { a = tick(a); }
  A[i] = a;
  if (P[10] == 1u) {
    let l = a.x & 15u; let st = (a.x >> 4u) & 15u;
    atomicAdd(&K[128u + l * 16u + st], 1u);
    let f = min(1.0, f32(a.y) / max(1.0, f32(a.z)));
    let fr = SEC[st].x + (SEC[st].y - SEC[st].x) * f;
    atomicAdd(&K[384u + l * 64u + (u32(floor(fract(fr) * 64.0)) & 63u)], 1u);
  }
}`;

  // Shared draw code. U: vp, world, eye, a(time, alpha, size, n), b(focusLoop, focusAgent, spectrumGain, coreGlow),
  // c(layers, solo, exposure, dpr), d(viewport w, h, bloom, 0)
  const DRAW_WGSL = /* wgsl */`
struct U { vp: mat4x4f, world: mat4x4f, eye: vec4f, a: vec4f, b: vec4f, c: vec4f, d: vec4f };
struct KinLoop { m: mat4x4f, info: vec4f };
struct Ring { c: vec4f, n: vec4f, u: vec4f, v: vec4f };
@group(0) @binding(0) var<uniform> u: U;
@group(0) @binding(1) var<storage, read> kin: array<KinLoop>;
@group(0) @binding(2) var<storage, read> rings: array<Ring>;
@group(0) @binding(3) var<storage, read> agents: array<vec4u>;
@group(0) @binding(4) var<storage, read> cnt: array<u32>;
@group(0) @binding(5) var<storage, read> lut: array<vec4f>;
const TAU = 6.2831853; const PI = 3.14159265;
struct VO { @builtin(position) pos: vec4f, @location(0) uv: vec2f, @location(1) col: vec3f, @location(2) kind: vec2f };
fn hashf(x: u32) -> f32 { var h = x; h ^= h >> 16u; h *= 0x7feb352du; h ^= h >> 15u; h *= 0x846ca68bu; h ^= h >> 16u; return f32(h) / 4294967296.0; }
fn corner(vi: u32) -> vec2f { var c = array<vec2f, 6>(vec2f(-1., -1.), vec2f(1., -1.), vec2f(1., 1.), vec2f(-1., -1.), vec2f(1., 1.), vec2f(-1., 1.)); return c[vi]; }
fn ringLocal(l: u32, fr: f32, dr: f32, dn: f32) -> vec3f {
  let R = rings[l]; let th = fr * TAU;
  return R.c.xyz + (R.c.w + dr) * (cos(th) * R.u.xyz + sin(th) * R.v.xyz) + dn * R.n.xyz;
}
fn toWorld(l: u32, p: vec3f) -> vec3f { return (u.world * (kin[l].m * vec4f(p, 1.0))).xyz; }
fn coreWorld() -> vec3f { return (u.world * vec4f(rings[0].c.xyz, 1.0)).xyz; }
fn culled() -> VO { var o: VO; o.pos = vec4f(2.0, 2.0, 2.0, 1.0); o.uv = vec2f(0.0); o.col = vec3f(0.0); o.kind = vec2f(0.0); return o; }
// a camera-facing quad stretched along dir (a comet whose head is at p)
fn bill(p: vec3f, dir: vec3f, size: f32, q: vec2f, col: vec3f, kind: f32) -> VO {
  let vd = normalize(p - u.eye.xyz);
  let tl = dir - vd * dot(dir, vd); let L = length(tl);
  var along = normalize(cross(vd, vec3f(0.0, 1.0, 0.0001)));
  if (L > size * 0.05) { along = tl / L; }
  let side = normalize(cross(along, vd));
  let tail = min(L, 0.9);
  let y = (q.y * 0.5 + 0.5) * (tail + 2.0 * size) - tail - size;
  var o: VO;
  o.pos = u.vp * vec4f(p + side * q.x * size + along * y, 1.0);
  o.uv = q; o.col = col; o.kind = vec2f(kind, tail / (tail + 2.0 * size));
  return o;
}
fn stageOf(fr: f32) -> u32 {
  if (fr < .06) { return 0u; } if (fr < .20) { return 1u; } if (fr < .40) { return 2u; } if (fr < .54) { return 3u; }
  if (fr < .62) { return 5u; } if (fr < .80) { return 7u; } return 8u;
}
fn lane(i: u32) -> vec3f { return vec3f(hashf(i * 4u + 1u) + hashf(i * 4u + 2u) - 1.0, hashf(i * 4u + 3u) - 0.5, hashf(i * 4u + 4u) - 0.5); }

@vertex fn vs_agent(@builtin(vertex_index) vi: u32, @builtin(instance_index) ii: u32) -> VO {
  let n = u32(u.a.w);
  let spark = ii >= n;
  let i = select(ii, ii - n, spark);
  let a = agents[i]; let m = a.x; let l = m & 15u; let st = (m >> 4u) & 15u;
  let f = clamp((f32(a.y) + u.a.y) / max(1.0, f32(a.z)), 0.0, 1.0);
  let sec = lut[11u + st].xy;
  let ln = lane(i);
  let R = rings[l].c.w;
  var dr = ln.x * 0.10; var dn = ln.y * 0.08;
  let jit = ln.z * 0.010;
  let focusL = u.b.x; let focusA = u.b.y;
  var dim = 1.0;
  if (focusL >= 0.0 && f32(l) != focusL) { dim = 0.10; }
  let q = corner(vi);
  if (spark) {
    if ((u32(u.c.x) & 2u) == 0u) { return culled(); }
    let committed = ((m >> 13u) & 1u) == 1u;
    if (st != 8u || !committed || f > 0.62) { return culled(); }
    let e = smoothstep(0.0, 1.0, f / 0.62);
    let start = toWorld(l, ringLocal(l, 0.80 + jit, dr, dn));
    let core = coreWorld();
    let nw = normalize((u.world * (kin[l].m * vec4f(rings[l].n.xyz, 0.0))).xyz);
    let lift = nw * (0.9 + ln.z) * sin(PI * e) * 0.6;
    let p = mix(start, core, e * e) + lift;
    let e2 = min(1.0, e + 0.08);
    let p2 = mix(start, core, e2 * e2) + nw * (0.9 + ln.z) * sin(PI * e2) * 0.6;
    let col = vec3f(1.0, 0.86, 0.58) * (0.9 * (1.0 - e * e * e * e)) * dim;
    return bill(p, p - p2, u.a.z * 1.6, q, col, 0.0);
  }
  if ((u32(u.c.x) & 1u) == 0u) { return culled(); }
  var fr = sec.x + (sec.y - sec.x) * f + jit;
  if (st == 6u) { // ask a human: lift off the hoop toward the viewer side of its plane and hover until answered or timed out
    let e = smoothstep(0.0, 0.25, f) * (1.0 - smoothstep(0.85, 1.0, f));
    dn += (0.55 + 0.35 * ln.x) * e + 0.04 * sin(u.a.x * 3.0 + ln.y * 40.0) * e;
  }
  if (st == 10u) { dr -= R * 0.72 * sin(PI * f); } // injected hold: dives toward the core and back
  let p = toWorld(l, ringLocal(l, fr, dr, dn));
  let speed = (sec.y - sec.x) / max(1.0, f32(a.z));
  let p2 = toWorld(l, ringLocal(l, fr - speed * 7.0, dr, dn));
  let s = lut[st];
  var inten = s.w;
  if (st == 8u && ((m >> 13u) & 1u) == 1u && f < 0.12) { inten *= 1.0 + 5.0 * (1.0 - f / 0.12); }
  if (st == 4u) { inten *= 1.3 + 0.7 * sin(u.a.x * 18.0 + ln.x * 9.0); }
  var size = u.a.z;
  var col = s.rgb * inten * dim * u.d.w;
  if (f32(i) == focusA) { size *= 7.0; col = vec3f(4.0, 3.6, 3.0); }
  return bill(p, p - p2, size, q, col, 0.0);
}

@vertex fn vs_spec(@builtin(vertex_index) vi: u32, @builtin(instance_index) ii: u32) -> VO {
  if ((u32(u.c.x) & 4u) == 0u) { return culled(); }
  let l = ii / 64u; let b = ii % 64u;
  var tot = 0u; for (var s = 0u; s < 11u; s++) { tot += cnt[128u + l * 16u + s]; }
  let c = f32(cnt[384u + ii]);
  let R = rings[l].c.w;
  let fr = (f32(b) + 0.5) / 64.0;
  let v = clamp(log2(1.0 + c) / log2(2.0 + f32(tot) * 0.06), 0.0, 1.35);
  let h = (0.02 + 0.20 * v) * u.b.z;
  let r0 = 0.15;
  let p0 = toWorld(l, ringLocal(l, fr, r0, 0.0));
  let p1 = toWorld(l, ringLocal(l, fr, r0 + h, 0.0));
  let w = TAU * R / 64.0 * 0.16;
  let q = corner(vi);
  let vd = normalize(p0 - u.eye.xyz);
  let side = normalize(cross(p1 - p0, vd));
  let p = mix(p0, p1, q.y * 0.5 + 0.5) + side * q.x * w;
  var dim = 1.0;
  if (u.b.x >= 0.0 && f32(l) != u.b.x) { dim = 0.12; }
  var o: VO;
  o.pos = u.vp * vec4f(p, 1.0); o.uv = q; o.col = lut[stageOf(fr)].rgb * (0.05 + 0.30 * v * v) * dim; o.kind = vec2f(1.0, 0.0);
  return o;
}

@vertex fn vs_core(@builtin(vertex_index) vi: u32, @builtin(instance_index) ii: u32) -> VO {
  if ((u32(u.c.x) & 8u) == 0u) { return culled(); }
  let g = u.b.w; let t = u.a.x;
  let p = coreWorld(); let q = corner(vi);
  var size = 0.0; var col = vec3f(0.0); var kind = 0.0;
  if (ii == 0u) { size = 1.6 + 0.8 * g; col = vec3f(1.0, 0.62, 0.25) * (0.05 + 0.10 * g); }
  else if (ii == 1u) { size = 0.55 + 0.25 * g; col = vec3f(1.0, 0.80, 0.45) * (0.25 + 0.5 * g); }
  else if (ii == 2u) { size = 0.20 + 0.10 * g; col = vec3f(1.0, 0.95, 0.85) * (2.0 + 3.0 * g); }
  else { let ph = fract(t * 0.35 + f32(ii) * 0.5); size = 0.5 + 3.0 * ph; col = vec3f(1.0, 0.78, 0.45) * (1.0 - ph) * (1.0 - ph) * (0.06 + 0.16 * g); kind = 2.0; }
  let vd = normalize(p - u.eye.xyz);
  let side = normalize(cross(vec3f(0.0, 1.0, 0.0001), vd)); let up = cross(vd, side);
  var o: VO; o.pos = u.vp * vec4f(p + (side * q.x + up * q.y) * size, 1.0); o.uv = q; o.col = col; o.kind = vec2f(kind, 0.0);
  return o;
}

// solo backdrop: the ten hoops, each loop's diameter spike through the core, and a star field
@vertex fn vs_hoop(@builtin(vertex_index) vi: u32, @builtin(instance_index) ii: u32) -> VO {
  if ((u32(u.c.x) & 16u) == 0u) { return culled(); }
  let l = ii / 257u; let s = ii % 257u; let q = corner(vi);
  var p0: vec3f; var p1: vec3f; var w = 0.012; var col = lut[22u + l].rgb * 0.30;
  if (s == 256u) { let R = rings[l]; p0 = toWorld(l, R.c.xyz - R.c.w * R.u.xyz); p1 = toWorld(l, R.c.xyz + R.c.w * R.u.xyz); w = 0.010; col *= 0.55; }
  else {
    let f0 = f32(s) / 256.0; let f1 = f32(s + 1u) / 256.0;
    p0 = toWorld(l, ringLocal(l, f0, 0.0, 0.0)); p1 = toWorld(l, ringLocal(l, f1, 0.0, 0.0));
    let pulse = 0.5 + 0.5 * sin(f0 * TAU * 3.0 - u.a.x * 1.3 + f32(l));
    col *= 0.55 + 0.6 * pulse * pulse;
  }
  if (u.b.x >= 0.0 && f32(l) != u.b.x) { col *= 0.25; }
  let vd = normalize(p0 - u.eye.xyz);
  let side = normalize(cross(p1 - p0, vd));
  let along = p1 - p0;
  let p = p0 + along * (q.y * 0.5 + 0.5) + side * q.x * w;
  var o: VO; o.pos = u.vp * vec4f(p, 1.0); o.uv = q; o.col = col; o.kind = vec2f(3.0, 0.0);
  return o;
}
@vertex fn vs_star(@builtin(vertex_index) vi: u32, @builtin(instance_index) ii: u32) -> VO {
  if ((u32(u.c.x) & 32u) == 0u) { return culled(); }
  let h1 = hashf(ii * 5u + 11u); let h2 = hashf(ii * 5u + 12u); let h3 = hashf(ii * 5u + 13u); let h4 = hashf(ii * 5u + 14u);
  let z = h1 * 2.0 - 1.0; let ph = h2 * TAU; let r = sqrt(1.0 - z * z);
  let p = coreWorld() + vec3f(r * cos(ph), z, r * sin(ph)) * (45.0 + 40.0 * h3);
  let tw = 0.65 + 0.35 * sin(u.a.x * (0.5 + h4 * 2.0) + h4 * 50.0);
  let col = mix(vec3f(0.55, 0.7, 1.0), vec3f(1.0, 0.8, 0.55), h4) * (0.25 + 1.4 * h3 * h3) * tw;
  let vd = normalize(p - u.eye.xyz);
  let side = normalize(cross(vec3f(0.0, 1.0, 0.0001), vd)); let up = cross(vd, side);
  let q = corner(vi); let size = 0.09 + 0.16 * h3 * h3;
  var o: VO; o.pos = u.vp * vec4f(p + (side * q.x + up * q.y) * size, 1.0); o.uv = q; o.col = col; o.kind = vec2f(0.0, 0.0);
  return o;
}

@fragment fn fs_glow(i: VO) -> @location(0) vec4f {
  let uv = i.uv; var a = 0.0;
  if (i.kind.x < 0.5) {               // comet: a round head at uv.y = tau that fades into its tail
    let tau = i.kind.y;
    if (tau < 0.05) { a = exp(-4.5 * dot(uv, uv)); }
    else {
      let hy = (uv.y - tau) / max(0.05, 1.0 - tau);
      let head = exp(-4.5 * (uv.x * uv.x + hy * hy));
      let tail = exp(-5.0 * uv.x * uv.x) * smoothstep(-1.0, tau, uv.y) * 0.5 * step(uv.y, tau);
      a = max(head, tail);
    }
  } else if (i.kind.x < 1.5) { a = exp(-3.0 * uv.x * uv.x) * (0.35 + 0.65 * (uv.y * 0.5 + 0.5)) * smoothstep(1.0, 0.8, uv.y); }
  else if (i.kind.x < 2.5) { let r = length(uv); a = exp(-90.0 * (r - 0.82) * (r - 0.82)) * step(r, 1.0); }
  else { a = exp(-2.5 * uv.x * uv.x); }
  return vec4f(i.col * a, 0.0);
}`;

  const POST_WGSL = /* wgsl */`
struct PU { texel: vec4f, k: vec4f };
@group(0) @binding(0) var<uniform> pu: PU;
@group(0) @binding(1) var smp: sampler;
@group(0) @binding(2) var t0: texture_2d<f32>;
@group(0) @binding(3) var t1: texture_2d<f32>;
struct FO { @builtin(position) pos: vec4f, @location(0) uv: vec2f };
@vertex fn vs_full(@builtin(vertex_index) vi: u32) -> FO {
  var p = array<vec2f, 3>(vec2f(-1.0, -1.0), vec2f(3.0, -1.0), vec2f(-1.0, 3.0));
  var o: FO; o.pos = vec4f(p[vi], 0.0, 1.0); o.uv = vec2f(p[vi].x * 0.5 + 0.5, 0.5 - p[vi].y * 0.5); return o;
}
@fragment fn fs_down(i: FO) -> @location(0) vec4f {   // 13-tap downsample (the "dual filter" pattern), a soft knee on the first level
  let d = pu.texel.xy; let uv = i.uv;
  var c = textureSample(t0, smp, uv) * 0.125;
  c += (textureSample(t0, smp, uv + d * vec2f(-1.0, -1.0)) + textureSample(t0, smp, uv + d * vec2f(1.0, -1.0)) + textureSample(t0, smp, uv + d * vec2f(-1.0, 1.0)) + textureSample(t0, smp, uv + d * vec2f(1.0, 1.0))) * 0.125;
  c += (textureSample(t0, smp, uv + d * vec2f(-2.0, 0.0)) + textureSample(t0, smp, uv + d * vec2f(2.0, 0.0)) + textureSample(t0, smp, uv + d * vec2f(0.0, -2.0)) + textureSample(t0, smp, uv + d * vec2f(0.0, 2.0))) * 0.0625;
  c += (textureSample(t0, smp, uv + d * vec2f(-2.0, -2.0)) + textureSample(t0, smp, uv + d * vec2f(2.0, -2.0)) + textureSample(t0, smp, uv + d * vec2f(-2.0, 2.0)) + textureSample(t0, smp, uv + d * vec2f(2.0, 2.0))) * 0.03125;
  if (pu.k.x > 0.5) { let l = max(c.r, max(c.g, c.b)); c = c * max(0.0, l - 0.35) / max(l, 1e-4); }
  return vec4f(c.rgb, 1.0);
}
@fragment fn fs_up(i: FO) -> @location(0) vec4f {     // 9-tap tent upsample of the lower level, added to this level
  let d = pu.texel.xy; let uv = i.uv;
  var c = textureSample(t1, smp, uv) * 4.0;
  c += (textureSample(t1, smp, uv + vec2f(d.x, 0.0)) + textureSample(t1, smp, uv - vec2f(d.x, 0.0)) + textureSample(t1, smp, uv + vec2f(0.0, d.y)) + textureSample(t1, smp, uv - vec2f(0.0, d.y))) * 2.0;
  c += textureSample(t1, smp, uv + d) + textureSample(t1, smp, uv - d) + textureSample(t1, smp, uv + vec2f(d.x, -d.y)) + textureSample(t1, smp, uv + vec2f(-d.x, d.y));
  return vec4f(textureSample(t0, smp, uv).rgb + c.rgb / 16.0, 1.0);
}
fn aces(x: vec3f) -> vec3f { return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), vec3f(0.0), vec3f(1.0)); }
@fragment fn fs_comp(i: FO) -> @location(0) vec4f {
  let uv = i.uv;
  let ca = (uv - 0.5) * 0.0025;
  let hdr = vec3f(textureSample(t0, smp, uv + ca).r, textureSample(t0, smp, uv).g, textureSample(t0, smp, uv - ca).b);
  let bloom = textureSample(t1, smp, uv).rgb;
  var c = (hdr + bloom * pu.k.y) * pu.k.z;
  c = aces(c);
  if (pu.k.w > 1.5) { return vec4f(c, 1.0); }   // overlay captured for a test: opaque so the pixels can be read
  if (pu.k.w > 0.5) {               // solo: a quiet vignette and the v1 night-blue floor of the frame
    let q = uv - 0.5; c *= 1.0 - smoothstep(0.25, 0.95, dot(q, q) * 1.6) * 0.55;
    c += vec3f(0.004, 0.006, 0.014);
    return vec4f(c, 1.0);
  }
  return vec4f(c, 0.0);              // overlay: alpha 0 makes the compositor add our light onto the Babylon canvas
}`;

  function f32(n) { return new Float32Array(n); }

  class GpuSwarm {
    static async create(opts) {
      const s = new GpuSwarm(); await s.init(opts); return s;
    }
    async init({ canvas, device, kinBuffer, solo, n, maxN }) {
      this.canvas = canvas; this.solo = !!solo; this.backend = 'webgpu';
      this.shared = !!device;
      if (!device) {
        const ad = await navigator.gpu.requestAdapter();
        if (!ad) throw Error('no adapter');
        this.adapterInfo = ad.info ? { vendor: ad.info.vendor, architecture: ad.info.architecture, description: ad.info.description } : {};
        device = await ad.requestDevice(); // default limits: 128 MiB storage bindings hold 8M agents, and raised limits break the swap chain on SwiftShader
      }
      this.device = device;
      device.lost && device.lost.then((info) => { this.lost = info && info.message; });
      this.errors = [];
      device.pushErrorScope && device.pushErrorScope('validation');
      this.maxN = maxN || 262144;
      // capture: render offscreen and copy pixels into a 2D canvas. Only for rigs that cannot present a WebGPU swap chain
      // (headless Chromium on SwiftShader loses the device on the first present); slow, correctness only.
      this.capture = !!GpuSwarm.capture;
      if (this.capture) { this.ctx2d = canvas.getContext('2d'); this.format = 'rgba8unorm'; }
      else {
        this.ctx = canvas.getContext('webgpu');
        this.format = navigator.gpu.getPreferredCanvasFormat();
        this.ctx.configure({ device, format: this.format, alphaMode: this.solo ? 'opaque' : 'premultiplied' });
      }
      const B = GPUBufferUsage;
      this.U = device.createBuffer({ size: 256, usage: B.UNIFORM | B.COPY_DST });
      this.Uf = f32(64);
      this.rings = device.createBuffer({ size: 10 * 64, usage: B.STORAGE | B.COPY_DST });
      this.kinOwn = device.createBuffer({ size: 10 * 80, usage: B.STORAGE | B.COPY_DST });
      this.kin = kinBuffer || this.kinOwn;
      this.lut = device.createBuffer({ size: 32 * 16, usage: B.STORAGE | B.COPY_DST });
      this.P = device.createBuffer({ size: 64, usage: B.STORAGE | B.COPY_DST });
      this.cnt = device.createBuffer({ size: M.C.SIZE * 4, usage: B.STORAGE | B.COPY_DST | B.COPY_SRC });
      this.agents = device.createBuffer({ size: this.maxN * 16, usage: B.STORAGE | B.COPY_DST | B.COPY_SRC });
      this.readBuf = device.createBuffer({ size: M.C.SIZE * 4 + 16 + SENTINELS * 16, usage: B.MAP_READ | B.COPY_DST });
      const lut = f32(32 * 4);
      M.COLOR.forEach((c, k) => lut.set([c[0], c[1], c[2], [0.30, 1.1, 1.0, 1.0, 1.2, 1.4, 1.5, 1.1, 1.0, 0.22, 1.6][k]], k * 4));
      M.SECTOR.forEach((s, k) => lut.set([s[0], s[1], 0, 0], (11 + k) * 4));
      GpuSwarm.LOOP_COLORS.forEach((c, k) => lut.set([c[0], c[1], c[2], 1], (22 + k) * 4));
      device.queue.writeBuffer(this.lut, 0, lut);
      const step = device.createShaderModule({ code: STEP_WGSL, label: 'swarm-step' });
      const draw = device.createShaderModule({ code: DRAW_WGSL, label: 'swarm-draw' });
      const post = device.createShaderModule({ code: POST_WGSL, label: 'swarm-post' });
      this.modules = { step, draw, post };
      this.pStep = device.createComputePipeline({ layout: 'auto', compute: { module: step, entryPoint: 'step' } });
      this.pClear = device.createComputePipeline({ layout: 'auto', compute: { module: step, entryPoint: 'clear' } });
      const bgl = device.createBindGroupLayout({ entries: [
        { binding: 0, visibility: GPUShaderStage.VERTEX | GPUShaderStage.FRAGMENT, buffer: { type: 'uniform' } },
        ...[1, 2, 3, 4, 5].map((b) => ({ binding: b, visibility: GPUShaderStage.VERTEX, buffer: { type: 'read-only-storage' } }))] });
      this.drawLayout = device.createPipelineLayout({ bindGroupLayouts: [bgl] });
      this.bgl = bgl;
      this.hdrFormat = 'rgba16float';
      const add = { color: { srcFactor: 'one', dstFactor: 'one', operation: 'add' }, alpha: { srcFactor: 'one', dstFactor: 'one', operation: 'add' } };
      const mk = (vs) => device.createRenderPipeline({ layout: this.drawLayout, vertex: { module: draw, entryPoint: vs },
        fragment: { module: draw, entryPoint: 'fs_glow', targets: [{ format: this.hdrFormat, blend: add }] }, primitive: { topology: 'triangle-list' } });
      this.pAgent = mk('vs_agent'); this.pSpec = mk('vs_spec'); this.pCore = mk('vs_core'); this.pHoop = mk('vs_hoop'); this.pStar = mk('vs_star');
      const pfull = (fs, fmt) => device.createRenderPipeline({ layout: 'auto', vertex: { module: post, entryPoint: 'vs_full' },
        fragment: { module: post, entryPoint: fs, targets: [{ format: fmt }] }, primitive: { topology: 'triangle-list' } });
      this.pDown = pfull('fs_down', this.hdrFormat); this.pUp = pfull('fs_up', this.hdrFormat); this.pComp = pfull('fs_comp', this.format);
      this.sampler = device.createSampler({ magFilter: 'linear', minFilter: 'linear', addressModeU: 'clamp-to-edge', addressModeV: 'clamp-to-edge' });
      this.postU = Array.from({ length: 9 }, () => device.createBuffer({ size: 32, usage: B.UNIFORM | B.COPY_DST }));
      this.dummy = device.createTexture({ size: [1, 1], format: this.hdrFormat, usage: GPUTextureUsage.TEXTURE_BINDING });
      this.setCount(n || 30000);
      this.pending = false; this.counters = new Uint32Array(M.C.SIZE); this.focusState = null; this.frames = 0;
      if (device.popErrorScope) { const e = await device.popErrorScope(); if (e) throw Error('WebGPU validation: ' + e.message); }
      const infos = await Promise.all([step, draw, post].map((m) => m.getCompilationInfo ? m.getCompilationInfo() : { messages: [] }));
      const errs = infos.flatMap((i) => i.messages.filter((m) => m.type === 'error').map((m) => m.lineNum + ': ' + m.message));
      if (errs.length) throw Error('WGSL: ' + errs.join('; '));
    }
    setCount(n) {
      n = Math.max(1, Math.min(this.maxN, n | 0));
      this.n = n;
      const a = M.init(n);
      this.device.queue.writeBuffer(this.agents, 0, a);
      this.device.queue.writeBuffer(this.cnt, 0, new Uint32Array(M.C.SIZE));
      this.bindings();
    }
    bindings() {
      const d = this.device;
      this.bgDraw = d.createBindGroup({ layout: this.bgl, entries: [this.U, this.kin, this.rings, this.agents, this.cnt, this.lut].map((b, i) => ({ binding: i, resource: { buffer: b } })) });
      this.bgStep = d.createBindGroup({ layout: this.pStep.getBindGroupLayout(0), entries: [this.P, this.agents, this.cnt].map((b, i) => ({ binding: i, resource: { buffer: b } })) });
      this.bgClear = d.createBindGroup({ layout: this.pClear.getBindGroupLayout(0), entries: [{ binding: 2, resource: { buffer: this.cnt } }] });
    }
    setRings(r) { this.device.queue.writeBuffer(this.rings, 0, r); }
    setKin(k) { if (this.kin === this.kinOwn) this.device.queue.writeBuffer(this.kinOwn, 0, k); }
    targets(w, h) {
      if (this.tw === w && this.th === h) return;
      this.tw = w; this.th = h;
      const T = GPUTextureUsage, mk = (W, H) => this.device.createTexture({ size: [Math.max(1, W), Math.max(1, H)], format: this.hdrFormat, usage: T.RENDER_ATTACHMENT | T.TEXTURE_BINDING });
      (this.tex || []).forEach((t) => t.destroy());
      this.hdr = mk(w, h);
      this.down = [2, 4, 8, 16, 32].map((k) => mk(Math.ceil(w / k), Math.ceil(h / k)));
      this.up = [2, 4, 8, 16].map((k) => mk(Math.ceil(w / k), Math.ceil(h / k)));
      this.tex = [this.hdr, ...this.down, ...this.up];
      if (this.capture) {
        this.capTex = this.device.createTexture({ size: [w, h], format: 'rgba8unorm', usage: T.RENDER_ATTACHMENT | T.COPY_SRC });
        this.capBpr = Math.ceil(w * 4 / 256) * 256; this.capBuf && this.capBuf.destroy();
        this.capBuf = this.device.createBuffer({ size: this.capBpr * h, usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST }); this.tex.push(this.capTex);
      }
      const d = this.device, ug = (p, i, a, b) => d.createBindGroup({ layout: p.getBindGroupLayout(0), entries: [
        { binding: 0, resource: { buffer: this.postU[i] } }, { binding: 1, resource: this.sampler },
        { binding: 2, resource: a.createView() }, ...(b ? [{ binding: 3, resource: b.createView() }] : [])] });
      // down: hdr->d0->d1->d2->d3->d4 ; up: u3 = d3 + up(d4), u2 = d2 + up(u3), u1 = d1 + up(u2), u0 = d0 + up(u1)
      this.passes = [];
      const src = [this.hdr, ...this.down];
      for (let k = 0; k < 5; k++) this.passes.push({ p: this.pDown, bg: ug(this.pDown, k, src[k], null), dst: this.down[k], texel: [1 / src[k].width, 1 / src[k].height], k: [k === 0 ? 1 : 0, 0, 0, 0] });
      let low = this.down[4];
      for (let k = 3; k >= 0; k--) { this.passes.push({ p: this.pUp, bg: ug(this.pUp, 5 + (3 - k), this.down[k], low), dst: this.up[k], texel: [1 / low.width, 1 / low.height], k: [0, 0, 0, 0] }); low = this.up[k]; }
      this.compBG = d.createBindGroup({ layout: this.pComp.getBindGroupLayout(0), entries: [
        { binding: 0, resource: { buffer: this.postU[8] } }, { binding: 1, resource: this.sampler },
        { binding: 2, resource: this.hdr.createView() }, { binding: 3, resource: this.up[0].createView() }] });
    }
    /* f: { steps, chaos, counters(bool), vp, world, eye, time, alpha, size, focusLoop, focusAgent, spectrum, glow, layers, exposure, bloom } */
    frame(f) {
      const d = this.device, w = this.canvas.width, h = this.canvas.height;
      if (!w || !h) return;
      if (this.capture && this.capPending) return false; // capture rigs have no swap chain to pace the queue, so we pace on the readback
      this.targets(w, h);
      const Uf = this.Uf;
      Uf.set(f.vp, 0); Uf.set(f.world, 16); Uf.set([f.eye[0], f.eye[1], f.eye[2], 1], 32);
      Uf.set([f.time, f.alpha, f.size, this.n], 36); Uf.set([f.focusLoop, f.focusAgent, f.spectrum, f.glow], 40);
      Uf.set([f.layers, this.solo ? 1 : 0, f.exposure, 1], 44); Uf.set([w, h, f.bloom, f.gain], 48);
      d.queue.writeBuffer(this.U, 0, Uf);
      const p = M.params(this.n, f.steps, f.chaos); p[10] = 1;
      d.queue.writeBuffer(this.P, 0, p);
      for (const ps of this.passes) d.queue.writeBuffer(this.postU[this.passes.indexOf(ps)], 0, new Float32Array([...ps.texel, 0, 0, ...ps.k]));
      d.queue.writeBuffer(this.postU[8], 0, new Float32Array([1 / w, 1 / h, 0, 0, 0, f.bloom, f.exposure, this.solo ? 1 : (this.capture ? 2 : 0)]));
      const enc = d.createCommandEncoder({ label: 'swarm' });
      const X = GpuSwarm.debug || {};
      if (!X.noCompute) {
      const c = enc.beginComputePass();
      c.setPipeline(this.pClear); c.setBindGroup(0, this.bgClear); c.dispatchWorkgroups(4);
      c.setPipeline(this.pStep); c.setBindGroup(0, this.bgStep); c.dispatchWorkgroups(Math.ceil(this.n / 256));
      c.end();
      }
      const r = enc.beginRenderPass({ colorAttachments: [{ view: this.hdr.createView(), loadOp: 'clear', storeOp: 'store', clearValue: { r: 0, g: 0, b: 0, a: 0 } }] });
      r.setBindGroup(0, this.bgDraw);
      if (this.solo && !X.noBack) { r.setPipeline(this.pStar); r.draw(6, 2600); r.setPipeline(this.pHoop); r.draw(6, 10 * 257); }
      if (!X.noSpec) { r.setPipeline(this.pSpec); r.draw(6, 640); }
      if (!X.noAgent) { r.setPipeline(this.pAgent); r.draw(6, this.n * 2); }
      if (!X.noCore) { r.setPipeline(this.pCore); r.draw(6, 5); }
      r.end();
      for (const ps of (X.noBloom ? [] : this.passes)) {
        const q = enc.beginRenderPass({ colorAttachments: [{ view: ps.dst.createView(), loadOp: 'clear', storeOp: 'store', clearValue: { r: 0, g: 0, b: 0, a: 1 } }] });
        q.setPipeline(ps.p); q.setBindGroup(0, ps.bg); q.draw(3); q.end();
      }
      const capNow = this.capture && !this.capPending;
      if (!this.capture || capNow) {
        const o = enc.beginRenderPass({ colorAttachments: [{ view: (this.capture ? this.capTex : this.ctx.getCurrentTexture()).createView(), loadOp: 'clear', storeOp: 'store', clearValue: { r: 0, g: 0, b: 0, a: this.solo ? 1 : 0 } }] });
        if (!X.noComp) { o.setPipeline(this.pComp); o.setBindGroup(0, this.compBG); o.draw(3); } o.end();
      }
      const read = f.counters && !this.pending && !X.noRead;
      if (read) {
        enc.copyBufferToBuffer(this.cnt, 0, this.readBuf, 0, M.C.SIZE * 4);
        if (f.focusAgent >= 0 && f.focusAgent < this.n) enc.copyBufferToBuffer(this.agents, f.focusAgent * 16, this.readBuf, M.C.SIZE * 4, 16);
        // v3: the first SENTINELS replicas come back too, so the pipeline layer can name real replicas and real transitions
        enc.copyBufferToBuffer(this.agents, 0, this.readBuf, M.C.SIZE * 4 + 16, Math.min(SENTINELS, this.n) * 16);
      }
      if (capNow) enc.copyTextureToBuffer({ texture: this.capTex }, { buffer: this.capBuf, bytesPerRow: this.capBpr }, [w, h]);
      d.queue.submit([enc.finish()]);
      this.frames++;
      if (capNow) {
        this.capPending = true; const buf = this.capBuf, bpr = this.capBpr;
        buf.mapAsync(GPUMapMode.READ).then(() => {
          const src = new Uint8Array(buf.getMappedRange()), img = new ImageData(w, h);
          for (let y = 0; y < h; y++) img.data.set(src.subarray(y * bpr, y * bpr + w * 4), y * w * 4);
          buf.unmap(); this.ctx2d.putImageData(img, 0, 0); this.captures = (this.captures || 0) + 1;
        }).catch((e) => { this.readError = String(e); }).finally(() => { this.capPending = false; });
      }
      if (read) {
        this.pending = true;
        const fa = f.focusAgent;
        this.readBuf.mapAsync(GPUMapMode.READ).then(() => {
          const u = new Uint32Array(this.readBuf.getMappedRange());
          this.counters = u.slice(0, M.C.SIZE); this.sentinels = u.slice(M.C.SIZE + 4, M.C.SIZE + 4 + Math.min(SENTINELS, this.n) * 4); this.focusState = fa >= 0 ? { id: fa, s: u.slice(M.C.SIZE, M.C.SIZE + 4) } : null;
          this.readBuf.unmap(); this.reads = (this.reads || 0) + 1;
        }).catch((e) => { this.readError = String(e); }).finally(() => { this.pending = false; });
      }
    }
    /* Warm start: run `ticks` of the state machine before the first frame (compute only, counters on). */
    async warm(ticks, chaos = 0) {
      const d = this.device, p = M.params(this.n, 8, chaos); p[10] = 1;
      d.queue.writeBuffer(this.P, 0, p);
      for (let k = 0; k < Math.ceil(ticks / 8); k++) {
        const enc = d.createCommandEncoder(); const c = enc.beginComputePass();
        c.setPipeline(this.pStep); c.setBindGroup(0, this.bgStep); c.dispatchWorkgroups(Math.ceil(this.n / 256)); c.end();
        d.queue.submit([enc.finish()]);
        if (k % 16 === 15) await d.queue.onSubmittedWorkDone();
      }
      await d.queue.onSubmittedWorkDone();
    }
    /* Parity: step `ticks` times on the GPU without counters-as-display and return states + event counters. */
    async runTicks(n, ticks, chaos = 0) {
      const d = this.device;
      this.setCount(n);
      const p = M.params(n, 1, chaos); p[10] = 1;
      for (let k = 0; k < ticks; k++) {
        d.queue.writeBuffer(this.P, 0, p);
        const enc = d.createCommandEncoder(); const c = enc.beginComputePass();
        c.setPipeline(this.pStep); c.setBindGroup(0, this.bgStep); c.dispatchWorkgroups(Math.ceil(n / 256)); c.end();
        d.queue.submit([enc.finish()]);
      }
      const rb = d.createBuffer({ size: n * 16 + M.C.SIZE * 4, usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST });
      const enc = d.createCommandEncoder();
      enc.copyBufferToBuffer(this.agents, 0, rb, 0, n * 16); enc.copyBufferToBuffer(this.cnt, 0, rb, n * 16, M.C.SIZE * 4);
      d.queue.submit([enc.finish()]);
      await rb.mapAsync(GPUMapMode.READ);
      const all = new Uint32Array(rb.getMappedRange()).slice(); rb.unmap(); rb.destroy();
      return { agents: all.slice(0, n * 4), counters: all.slice(n * 4) };
    }
  }
  // ten hoop hues for the solo backdrop (Babylon draws v1's own hoops when the full scene is up)
  GpuSwarm.LOOP_COLORS = [[1.0, 0.78, 0.42], [0.42, 0.86, 1.0], [0.96, 0.46, 0.66], [0.62, 1.0, 0.5], [0.72, 0.56, 1.0],
    [1.0, 0.6, 0.28], [0.5, 1.0, 0.86], [1.0, 0.9, 0.62], [0.9, 0.5, 1.0], [0.56, 0.72, 1.0]];
  window.GobblerSwarmGPU = GpuSwarm;
  window.GobblerSwarmWGSL = { STEP_WGSL, DRAW_WGSL, POST_WGSL };
})();

/* ==== swarm/gl.js (x3d.demo gobbler-gyroscope-webgpu v6, unchanged) ==== */
/* Gobbler Swarm, WebGL2 backend: the fallback for browsers that refuse WebGPU (Chrome blocklists Intel UHD 620 on D3D11).
   The state machine runs on the CPU with model.js (the same integer code the WGSL compute twin mirrors), the counters are
   rebuilt on the CPU, and the vertex shaders below are line-for-line GLSL ES 3.00 ports of gpu.js DRAW_WGSL. Same bloom chain. */
(() => {
  'use strict';
  const M = window.GobblerSwarmModel;
  const HEAD = `#version 300 es
precision highp float; precision highp int;
uniform mat4 uVP, uWorld; uniform vec4 uEye, uA, uB, uC, uD;
uniform mat4 uKin[10]; uniform vec4 uRing[40]; uniform vec4 uLut[32]; uniform float uLoopTot[10];
uniform highp sampler2D uHist; uniform float uSpark;
out vec2 vUV; out vec3 vCol; out vec2 vKind;
const float TAU = 6.2831853; const float PI = 3.14159265;
float hashf(uint x) { uint h = x; h ^= h >> 16u; h *= 0x7feb352du; h ^= h >> 15u; h *= 0x846ca68bu; h ^= h >> 16u; return float(h) / 4294967296.0; }
vec2 corner(int vi) { vec2 c[6] = vec2[6](vec2(-1., -1.), vec2(1., -1.), vec2(1., 1.), vec2(-1., -1.), vec2(1., 1.), vec2(-1., 1.)); return c[vi]; }
vec3 ringLocal(int l, float fr, float dr, float dn) {
  vec4 c = uRing[l * 4], n = uRing[l * 4 + 1], u = uRing[l * 4 + 2], v = uRing[l * 4 + 3]; float th = fr * TAU;
  return c.xyz + (c.w + dr) * (cos(th) * u.xyz + sin(th) * v.xyz) + dn * n.xyz;
}
vec3 toWorld(int l, vec3 p) { return (uWorld * (uKin[l] * vec4(p, 1.0))).xyz; }
vec3 coreWorld() { return (uWorld * vec4(uRing[0].xyz, 1.0)).xyz; }
void culled() { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); vUV = vec2(0.0); vCol = vec3(0.0); vKind = vec2(0.0); }
void bill(vec3 p, vec3 dir, float size, vec2 q, vec3 col, float kind) {
  vec3 vd = normalize(p - uEye.xyz);
  vec3 tl = dir - vd * dot(dir, vd); float L = length(tl);
  vec3 along = normalize(cross(vd, vec3(0.0, 1.0, 0.0001)));
  if (L > size * 0.05) along = tl / L;
  vec3 side = normalize(cross(along, vd));
  float tail = min(L, 0.9);
  float y = (q.y * 0.5 + 0.5) * (tail + 2.0 * size) - tail - size;
  gl_Position = uVP * vec4(p + side * q.x * size + along * y, 1.0);
  vUV = q; vCol = col; vKind = vec2(kind, tail / (tail + 2.0 * size));
}
int stageOf(float fr) { if (fr < .06) return 0; if (fr < .20) return 1; if (fr < .40) return 2; if (fr < .54) return 3; if (fr < .62) return 5; if (fr < .80) return 7; return 8; }
vec3 lane(uint i) { return vec3(hashf(i * 4u + 1u) + hashf(i * 4u + 2u) - 1.0, hashf(i * 4u + 3u) - 0.5, hashf(i * 4u + 4u) - 0.5); }
`;
  const VS = {
    agent: `layout(location = 0) in uvec4 aState;
void main() {
  uint i = uint(gl_InstanceID); uvec4 a = aState; uint m = a.x; int l = int(m & 15u); int st = int((m >> 4u) & 15u);
  float f = clamp((float(a.y) + uA.y) / max(1.0, float(a.z)), 0.0, 1.0);
  vec2 sec = uLut[11 + st].xy; vec3 ln = lane(i); float R = uRing[l * 4].w;
  float dr = ln.x * 0.10, dn = ln.y * 0.08, jit = ln.z * 0.010;
  float dim = (uB.x >= 0.0 && float(l) != uB.x) ? 0.10 : 1.0;
  vec2 q = corner(gl_VertexID % 6);
  if (uSpark > 0.5) {
    if ((int(uC.x) & 2) == 0) { culled(); return; }
    bool committed = ((m >> 13u) & 1u) == 1u;
    if (st != 8 || !committed || f > 0.62) { culled(); return; }
    float e = smoothstep(0.0, 1.0, f / 0.62);
    vec3 start = toWorld(l, ringLocal(l, 0.80 + jit, dr, dn)), core = coreWorld();
    vec3 nw = normalize((uWorld * (uKin[l] * vec4(uRing[l * 4 + 1].xyz, 0.0))).xyz);
    vec3 p = mix(start, core, e * e) + nw * (0.9 + ln.z) * sin(PI * e) * 0.6;
    float e2 = min(1.0, e + 0.08);
    vec3 p2 = mix(start, core, e2 * e2) + nw * (0.9 + ln.z) * sin(PI * e2) * 0.6;
    bill(p, p - p2, uA.z * 1.6, q, vec3(1.0, 0.86, 0.58) * (0.9 * (1.0 - e * e * e * e)) * dim, 0.0); return;
  }
  if ((int(uC.x) & 1) == 0) { culled(); return; }
  float fr = sec.x + (sec.y - sec.x) * f + jit;
  if (st == 6) { float e = smoothstep(0.0, 0.25, f) * (1.0 - smoothstep(0.85, 1.0, f)); dn += (0.55 + 0.35 * ln.x) * e + 0.04 * sin(uA.x * 3.0 + ln.y * 40.0) * e; }
  if (st == 10) dr -= R * 0.72 * sin(PI * f);
  vec3 p = toWorld(l, ringLocal(l, fr, dr, dn));
  float speed = (sec.y - sec.x) / max(1.0, float(a.z));
  vec3 p2 = toWorld(l, ringLocal(l, fr - speed * 7.0, dr, dn));
  vec4 s = uLut[st]; float inten = s.w;
  if (st == 8 && ((m >> 13u) & 1u) == 1u && f < 0.12) inten *= 1.0 + 5.0 * (1.0 - f / 0.12);
  if (st == 4) inten *= 1.3 + 0.7 * sin(uA.x * 18.0 + ln.x * 9.0);
  float size = uA.z; vec3 col = s.rgb * inten * dim * uD.w;
  if (float(i) == uB.y) { size *= 7.0; col = vec3(4.0, 3.6, 3.0); }
  bill(p, p - p2, size, q, col, 0.0);
}`,
    spec: `void main() {
  if ((int(uC.x) & 4) == 0) { culled(); return; }
  int ii = gl_InstanceID, l = ii / 64, b = ii % 64;
  float c = texelFetch(uHist, ivec2(b, l), 0).r, tot = uLoopTot[l], R = uRing[l * 4].w, fr = (float(b) + 0.5) / 64.0;
  float v = clamp(log2(1.0 + c) / log2(2.0 + tot * 0.06), 0.0, 1.35);
  float h = (0.02 + 0.20 * v) * uB.z;
  vec3 p0 = toWorld(l, ringLocal(l, fr, 0.15, 0.0)), p1 = toWorld(l, ringLocal(l, fr, 0.15 + h, 0.0));
  float w = TAU * R / 64.0 * 0.16; vec2 q = corner(gl_VertexID % 6);
  vec3 vd = normalize(p0 - uEye.xyz), side = normalize(cross(p1 - p0, vd));
  float dim = (uB.x >= 0.0 && float(l) != uB.x) ? 0.12 : 1.0;
  gl_Position = uVP * vec4(mix(p0, p1, q.y * 0.5 + 0.5) + side * q.x * w, 1.0);
  vUV = q; vCol = uLut[stageOf(fr)].rgb * (0.05 + 0.30 * v * v) * dim; vKind = vec2(1.0, 0.0);
}`,
    core: `void main() {
  if ((int(uC.x) & 8) == 0) { culled(); return; }
  int ii = gl_InstanceID; float g = uB.w, t = uA.x; vec3 p = coreWorld(); vec2 q = corner(gl_VertexID % 6);
  float size; vec3 col; float kind = 0.0;
  if (ii == 0) { size = 1.6 + 0.8 * g; col = vec3(1.0, 0.62, 0.25) * (0.05 + 0.10 * g); }
  else if (ii == 1) { size = 0.55 + 0.25 * g; col = vec3(1.0, 0.80, 0.45) * (0.25 + 0.5 * g); }
  else if (ii == 2) { size = 0.20 + 0.10 * g; col = vec3(1.0, 0.95, 0.85) * (2.0 + 3.0 * g); }
  else { float ph = fract(t * 0.35 + float(ii) * 0.5); size = 0.5 + 3.0 * ph; col = vec3(1.0, 0.78, 0.45) * (1.0 - ph) * (1.0 - ph) * (0.06 + 0.16 * g); kind = 2.0; }
  vec3 vd = normalize(p - uEye.xyz), side = normalize(cross(vec3(0.0, 1.0, 0.0001), vd)), up = cross(vd, side);
  gl_Position = uVP * vec4(p + (side * q.x + up * q.y) * size, 1.0); vUV = q; vCol = col; vKind = vec2(kind, 0.0);
}`,
    hoop: `void main() {
  if ((int(uC.x) & 16) == 0) { culled(); return; }
  int ii = gl_InstanceID, l = ii / 257, s = ii % 257; vec2 q = corner(gl_VertexID % 6);
  vec3 p0, p1; float w = 0.012; vec3 col = uLut[22 + l].rgb * 0.30;
  if (s == 256) { vec4 c = uRing[l * 4], u = uRing[l * 4 + 2]; p0 = toWorld(l, c.xyz - c.w * u.xyz); p1 = toWorld(l, c.xyz + c.w * u.xyz); w = 0.010; col *= 0.55; }
  else {
    float f0 = float(s) / 256.0, f1 = float(s + 1) / 256.0;
    p0 = toWorld(l, ringLocal(l, f0, 0.0, 0.0)); p1 = toWorld(l, ringLocal(l, f1, 0.0, 0.0));
    float pulse = 0.5 + 0.5 * sin(f0 * TAU * 3.0 - uA.x * 1.3 + float(l)); col *= 0.55 + 0.6 * pulse * pulse;
  }
  if (uB.x >= 0.0 && float(l) != uB.x) col *= 0.25;
  vec3 vd = normalize(p0 - uEye.xyz), side = normalize(cross(p1 - p0, vd));
  gl_Position = uVP * vec4(p0 + (p1 - p0) * (q.y * 0.5 + 0.5) + side * q.x * w, 1.0); vUV = q; vCol = col; vKind = vec2(3.0, 0.0);
}`,
    star: `void main() {
  if ((int(uC.x) & 32) == 0) { culled(); return; }
  uint ii = uint(gl_InstanceID);
  float h1 = hashf(ii * 5u + 11u), h2 = hashf(ii * 5u + 12u), h3 = hashf(ii * 5u + 13u), h4 = hashf(ii * 5u + 14u);
  float z = h1 * 2.0 - 1.0, ph = h2 * TAU, r = sqrt(1.0 - z * z);
  vec3 p = coreWorld() + vec3(r * cos(ph), z, r * sin(ph)) * (45.0 + 40.0 * h3);
  float tw = 0.65 + 0.35 * sin(uA.x * (0.5 + h4 * 2.0) + h4 * 50.0);
  vec3 col = mix(vec3(0.55, 0.7, 1.0), vec3(1.0, 0.8, 0.55), h4) * (0.25 + 1.4 * h3 * h3) * tw;
  vec3 vd = normalize(p - uEye.xyz), side = normalize(cross(vec3(0.0, 1.0, 0.0001), vd)), up = cross(vd, side);
  vec2 q = corner(gl_VertexID % 6); float size = 0.09 + 0.16 * h3 * h3;
  gl_Position = uVP * vec4(p + (side * q.x + up * q.y) * size, 1.0); vUV = q; vCol = col; vKind = vec2(0.0, 0.0);
}`,
  };
  const FS_GLOW = `#version 300 es
precision highp float;
in vec2 vUV; in vec3 vCol; in vec2 vKind; out vec4 o;
void main() {
  vec2 uv = vUV; float a = 0.0;
  if (vKind.x < 0.5) {
    float tau = vKind.y;
    if (tau < 0.05) a = exp(-4.5 * dot(uv, uv));
    else { float hy = (uv.y - tau) / max(0.05, 1.0 - tau); float head = exp(-4.5 * (uv.x * uv.x + hy * hy));
      float tail = exp(-5.0 * uv.x * uv.x) * smoothstep(-1.0, tau, uv.y) * 0.5 * step(uv.y, tau); a = max(head, tail); }
  } else if (vKind.x < 1.5) a = exp(-3.0 * uv.x * uv.x) * (0.35 + 0.65 * (uv.y * 0.5 + 0.5)) * smoothstep(1.0, 0.8, uv.y);
  else if (vKind.x < 2.5) { float r = length(uv); a = exp(-90.0 * (r - 0.82) * (r - 0.82)) * step(r, 1.0); }
  else a = exp(-2.5 * uv.x * uv.x);
  o = vec4(vCol * a, 0.0);
}`;
  const VS_FULL = `#version 300 es
out vec2 vUV; void main() { vec2 p = vec2(gl_VertexID == 1 ? 3.0 : -1.0, gl_VertexID == 2 ? 3.0 : -1.0); vUV = p * 0.5 + 0.5; gl_Position = vec4(p, 0.0, 1.0); }`;
  const POST = {
    down: `#version 300 es
precision highp float; in vec2 vUV; out vec4 o; uniform sampler2D t0; uniform vec4 texel, k;
#define S(x, y) texture(t0, vUV + d * vec2(x, y))
void main() { vec2 d = texel.xy; vec4 c = texture(t0, vUV) * 0.125;
  c += (S(-1.0, -1.0) + S(1.0, -1.0) + S(-1.0, 1.0) + S(1.0, 1.0)) * 0.125;
  c += (S(-2.0, 0.0) + S(2.0, 0.0) + S(0.0, -2.0) + S(0.0, 2.0)) * 0.0625;
  c += (S(-2.0, -2.0) + S(2.0, -2.0) + S(-2.0, 2.0) + S(2.0, 2.0)) * 0.03125;
  if (k.x > 0.5) { float l = max(c.r, max(c.g, c.b)); c = c * max(0.0, l - 0.35) / max(l, 1e-4); }
  o = vec4(c.rgb, 1.0); }`,
    up: `#version 300 es
precision highp float; in vec2 vUV; out vec4 o; uniform sampler2D t0, t1; uniform vec4 texel;
void main() { vec2 d = texel.xy; vec4 c = texture(t1, vUV) * 4.0;
  c += (texture(t1, vUV + vec2(d.x, 0.0)) + texture(t1, vUV - vec2(d.x, 0.0)) + texture(t1, vUV + vec2(0.0, d.y)) + texture(t1, vUV - vec2(0.0, d.y))) * 2.0;
  c += texture(t1, vUV + d) + texture(t1, vUV - d) + texture(t1, vUV + vec2(d.x, -d.y)) + texture(t1, vUV + vec2(-d.x, d.y));
  o = vec4(texture(t0, vUV).rgb + c.rgb / 16.0, 1.0); }`,
    comp: `#version 300 es
precision highp float; in vec2 vUV; out vec4 o; uniform sampler2D t0, t1; uniform vec4 k;
vec3 aces(vec3 x) { return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0); }
void main() { vec2 ca = (vUV - 0.5) * 0.0025;
  vec3 hdr = vec3(texture(t0, vUV + ca).r, texture(t0, vUV).g, texture(t0, vUV - ca).b);
  vec3 c = aces((hdr + texture(t1, vUV).rgb * k.y) * k.z);
  vec2 q = vUV - 0.5; c *= 1.0 - smoothstep(0.25, 0.95, dot(q, q) * 1.6) * 0.55; c += vec3(0.004, 0.006, 0.014);
  o = vec4(c, 1.0); }`,
  };

  class GlSwarm {
    constructor(canvas, { solo = true, n = 30000 } = {}) {
      const gl = this.gl = canvas.getContext('webgl2', { antialias: false, alpha: false, premultipliedAlpha: false, preserveDrawingBuffer: true, powerPreference: 'high-performance' });
      if (!gl) throw Error('WebGL2 is not available');
      this.canvas = canvas; this.solo = solo; this.backend = 'webgl2';
      this.float = !!gl.getExtension('EXT_color_buffer_float'); gl.getExtension('OES_texture_float_linear');
      const dbg = gl.getExtension('WEBGL_debug_renderer_info');
      this.adapterInfo = { renderer: dbg ? gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER), vendor: dbg ? gl.getParameter(dbg.UNMASKED_VENDOR_WEBGL) : gl.getParameter(gl.VENDOR) };
      this.prog = {}; for (const k in VS) this.prog[k] = this.link(HEAD + VS[k], FS_GLOW);
      this.post = {}; for (const k in POST) this.post[k] = this.link(VS_FULL, POST[k]);
      this.vao = gl.createVertexArray(); this.vaoEmpty = gl.createVertexArray();
      this.sbuf = gl.createBuffer();
      this.hist = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, this.hist);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.R32F, 64, 10, 0, gl.RED, gl.FLOAT, null);
      this.lut = new Float32Array(32 * 4);
      M.COLOR.forEach((c, k) => this.lut.set([c[0], c[1], c[2], [0.30, 1.1, 1.0, 1.0, 1.2, 1.4, 1.5, 1.1, 1.0, 0.22, 1.6][k]], k * 4));
      M.SECTOR.forEach((s, k) => this.lut.set([s[0], s[1], 0, 0], (11 + k) * 4));
      window.GobblerSwarmGPU.LOOP_COLORS.forEach((c, k) => this.lut.set([c[0], c[1], c[2], 1], (22 + k) * 4));
      this.kin = new Float32Array(160); this.ring = new Float32Array(160); this.counters = new Uint32Array(M.C.SIZE);
      this.setCount(n);
    }
    link(vs, fs) {
      const gl = this.gl, mk = (t, src) => { const s = gl.createShader(t); gl.shaderSource(s, src); gl.compileShader(s); if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw Error('GLSL: ' + gl.getShaderInfoLog(s)); return s; };
      const p = gl.createProgram(); gl.attachShader(p, mk(gl.VERTEX_SHADER, vs)); gl.attachShader(p, mk(gl.FRAGMENT_SHADER, fs)); gl.linkProgram(p);
      if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw Error('GLSL link: ' + gl.getProgramInfoLog(p));
      const u = {}, n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
      for (let i = 0; i < n; i++) { const a = gl.getActiveUniform(p, i), name = a.name.replace(/\[0\]$/, ''); u[name] = gl.getUniformLocation(p, a.name); }
      return { p, u };
    }
    setCount(n) {
      const gl = this.gl; n = Math.max(1, Math.min(200000, n | 0)); this.n = n;
      this.state = M.init(n); this.counters = new Uint32Array(M.C.SIZE);
      gl.bindVertexArray(this.vao); gl.bindBuffer(gl.ARRAY_BUFFER, this.sbuf); gl.bufferData(gl.ARRAY_BUFFER, this.state, gl.DYNAMIC_DRAW);
      gl.enableVertexAttribArray(0); gl.vertexAttribIPointer(0, 4, gl.UNSIGNED_INT, 0, 0); gl.vertexAttribDivisor(0, 1);
      gl.bindVertexArray(null);
    }
    setRings(r) { for (let k = 0; k < 10; k++) for (let j = 0; j < 16; j++) this.ring[k * 16 + j] = r[k * 16 + j]; }
    setKin(k) { for (let l = 0; l < 10; l++) this.kin.set(k.subarray(l * 20, l * 20 + 16), l * 16); }
    warm(ticks) { const p = M.params(this.n, 1, 0); M.cpuStep(this.state, this.n, p, this.counters, ticks); }
    get sentinels() { return this.state.subarray(0, Math.min(1024, this.n) * 4); }   // v3: same first 1,024 replicas the WebGPU path reads back
    targets(w, h) {
      if (this.tw === w && this.th === h) return; this.tw = w; this.th = h;
      const gl = this.gl, mk = (W, H) => {
        W = Math.max(1, W); H = Math.max(1, H);
        const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t);
        gl.texImage2D(gl.TEXTURE_2D, 0, this.float ? gl.RGBA16F : gl.RGBA8, W, H, 0, gl.RGBA, this.float ? gl.HALF_FLOAT : gl.UNSIGNED_BYTE, null);
        for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
        const fb = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, fb); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0);
        return { t, fb, w: W, h: H };
      };
      (this.rts || []).forEach((r) => { gl.deleteTexture(r.t); gl.deleteFramebuffer(r.fb); });
      this.hdr = mk(w, h); this.down = [2, 4, 8, 16, 32].map((k) => mk(Math.ceil(w / k), Math.ceil(h / k))); this.up = [2, 4, 8, 16].map((k) => mk(Math.ceil(w / k), Math.ceil(h / k)));
      this.rts = [this.hdr, ...this.down, ...this.up];
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    }
    frame(f) {
      const gl = this.gl, w = this.canvas.width, h = this.canvas.height; if (!w || !h) return;
      const t1 = performance.now();
      const p = M.params(this.n, f.steps, f.chaos);
      M.cpuStep(this.state, this.n, p, this.counters, f.steps);
      this.cpuMs = (this.cpuMs || 0) * 0.9 + (performance.now() - t1) * 0.1;
      this.targets(w, h);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.sbuf); gl.bufferSubData(gl.ARRAY_BUFFER, 0, this.state);
      const hist = new Float32Array(640), tot = new Float32Array(10), C = this.counters;
      for (let i = 0; i < 640; i++) hist[i] = C[M.C.HIST + i];
      for (let l = 0; l < 10; l++) for (let s = 0; s < 11; s++) tot[l] += C[M.C.OCC + l * 16 + s];
      gl.bindTexture(gl.TEXTURE_2D, this.hist); gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, 64, 10, gl.RED, gl.FLOAT, hist);
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.hdr.fb); gl.viewport(0, 0, w, h);
      gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
      gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE); gl.disable(gl.DEPTH_TEST);
      const uni = (P) => {
        const u = P.u; gl.useProgram(P.p);
        gl.uniformMatrix4fv(u.uVP, false, f.vp); gl.uniformMatrix4fv(u.uWorld, false, f.world);
        gl.uniform4f(u.uEye, f.eye[0], f.eye[1], f.eye[2], 1); gl.uniform4f(u.uA, f.time, f.alpha, f.size, this.n);
        gl.uniform4f(u.uB, f.focusLoop, f.focusAgent, f.spectrum, f.glow); gl.uniform4f(u.uC, f.layers, 1, f.exposure, 1); gl.uniform4f(u.uD, w, h, f.bloom, f.gain);
        if (u.uKin) gl.uniformMatrix4fv(u.uKin, false, this.kin); if (u.uRing) gl.uniform4fv(u.uRing, this.ring); if (u.uLut) gl.uniform4fv(u.uLut, this.lut);
        if (u.uLoopTot) gl.uniform1fv(u.uLoopTot, tot); if (u.uHist) { gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this.hist); gl.uniform1i(u.uHist, 0); }
        return u;
      };
      gl.bindVertexArray(this.vaoEmpty);
      if (this.solo) { uni(this.prog.star); gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, 2600); uni(this.prog.hoop); gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, 2570); }
      uni(this.prog.spec); gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, 640);
      gl.bindVertexArray(this.vao);
      let u = uni(this.prog.agent); gl.uniform1f(u.uSpark, 0); gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, this.n);
      gl.uniform1f(u.uSpark, 1); gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, this.n);
      gl.bindVertexArray(this.vaoEmpty);
      uni(this.prog.core); gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, 5);
      gl.disable(gl.BLEND);
      const pass = (P, dst, a, b, texel, k) => {
        gl.bindFramebuffer(gl.FRAMEBUFFER, dst ? dst.fb : null); gl.viewport(0, 0, dst ? dst.w : w, dst ? dst.h : h); gl.useProgram(P.p);
        gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, a.t); gl.uniform1i(P.u.t0, 0);
        if (b) { gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, b.t); gl.uniform1i(P.u.t1, 1); }
        if (P.u.texel) gl.uniform4f(P.u.texel, texel[0], texel[1], 0, 0); if (P.u.k) gl.uniform4fv(P.u.k, k);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
      };
      const src = [this.hdr, ...this.down];
      for (let k = 0; k < 5; k++) pass(this.post.down, this.down[k], src[k], null, [1 / src[k].w, 1 / src[k].h], [k === 0 ? 1 : 0, 0, 0, 0]);
      let low = this.down[4];
      for (let k = 3; k >= 0; k--) { pass(this.post.up, this.up[k], this.down[k], low, [1 / low.w, 1 / low.h], [0, 0, 0, 0]); low = this.up[k]; }
      pass(this.post.comp, null, this.hdr, this.up[0], [0, 0], [0, f.bloom, f.exposure, 1]);
      gl.bindVertexArray(null);
      this.frames = (this.frames || 0) + 1;
    }
  }
  window.GobblerSwarmGL = GlSwarm;
})();

/* ==== swarm/swarm.js (x3d.demo gobbler-gyroscope-webgpu v6, unchanged) ==== */
/* Gobbler Swarm controller: picks a backend, owns the clock, the camera (solo) or Babylon's camera (on the gyroscope),
   and the hoop matrices, and keeps the KPI history the panel reads.
   Modes:
     integrated  the v2 page's Babylon WebGPU engine is up: we draw on its GPUDevice into a transparent canvas laid over it,
                 read its camera and the live kinetics buffer, and the hoops you see are Babylon's own (v1 shaders).
     solo        no Babylon scene (WebGPU refused, e.g. Chrome's blocklist on Intel UHD 620, or ?swarm=solo): we draw our own
                 hoops, spikes, star field and core, on WebGPU if an adapter answers, otherwise WebGL2 with the CPU twin. */
(() => {
  'use strict';
  const M = window.GobblerSwarmModel;
  // graph-v3.json loops[].ring, the ten flywheels of the Gyroscope edition (same centre, different radius and normal)
  const RINGS = [
    ['AI Code Generation & Validation', [0.2079, 0.0, 0.9781], 1.4], ['Blender to Web Pipeline', [0.4748, 0.6193, 0.6254], 2.367],
    ['Standards Interoperability', [-0.5674, 0.2342, 0.7894], 4.3], ['Ontology and Semantic Web', [0.7735, 0.2825, 0.5673], 3.978],
    ['Gaussian Splatting Integration', [-0.2093, -0.403, 0.891], 3.656], ['Automated Benchmarking & Testing', [0.034, -0.387, 0.9215], 2.044],
    ['Archive Mirroring and Distribution', [-0.4782, 0.4381, 0.7612], 1.722], ['Ecosystem Tooling and Linting', [-0.1822, 0.6778, 0.7123], 3.333],
    ['Community Loop', [-0.5466, -0.0967, 0.8318], 2.689], ['DSPy Loop', [0.2347, -0.1493, 0.9605], 3.011]];
  const CENTER = [9.2, -1.2, -0.6];

  /* ---- small column-major mat4 kit */
  const V = {
    sub: (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], cross: (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]],
    norm: (a) => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; }, dot: (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2],
  };
  const mat = {
    ident: () => { const m = new Float32Array(16); m[0] = m[5] = m[10] = m[15] = 1; return m; },
    mul(a, b) { const o = new Float32Array(16); for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) { let s = 0; for (let k = 0; k < 4; k++) s += a[k * 4 + r] * b[c * 4 + k]; o[c * 4 + r] = s; } return o; },
    trans(t) { const m = mat.ident(); m[12] = t[0]; m[13] = t[1]; m[14] = t[2]; return m; },
    rot(ax, ang) {
      const [x, y, z] = V.norm(ax), c = Math.cos(ang), s = Math.sin(ang), t = 1 - c, m = mat.ident();
      m[0] = t * x * x + c; m[1] = t * x * y + s * z; m[2] = t * x * z - s * y;
      m[4] = t * x * y - s * z; m[5] = t * y * y + c; m[6] = t * y * z + s * x;
      m[8] = t * x * z + s * y; m[9] = t * y * z - s * x; m[10] = t * z * z + c; return m;
    },
    look(eye, at, up) {
      const f = V.norm(V.sub(at, eye)), s = V.norm(V.cross(f, up)), u = V.cross(s, f), m = mat.ident();
      m[0] = s[0]; m[4] = s[1]; m[8] = s[2]; m[1] = u[0]; m[5] = u[1]; m[9] = u[2]; m[2] = -f[0]; m[6] = -f[1]; m[10] = -f[2];
      m[12] = -V.dot(s, eye); m[13] = -V.dot(u, eye); m[14] = V.dot(f, eye); return m;
    },
    persp(fov, asp, n, f, zeroOne) {
      const t = 1 / Math.tan(fov / 2), m = new Float32Array(16);
      m[0] = t / asp; m[5] = t; m[11] = -1;
      if (zeroOne) { m[10] = f / (n - f); m[14] = n * f / (n - f); } else { m[10] = (f + n) / (n - f); m[14] = 2 * f * n / (n - f); }
      return m;
    },
    apply(m, p) { return [m[0] * p[0] + m[4] * p[1] + m[8] * p[2] + m[12], m[1] * p[0] + m[5] * p[1] + m[9] * p[2] + m[13], m[2] * p[0] + m[6] * p[1] + m[10] * p[2] + m[14], m[3] * p[0] + m[7] * p[1] + m[11] * p[2] + m[15]]; },
  };

  function ringData() {
    const r = new Float32Array(10 * 16);
    RINGS.forEach(([, n0, R], k) => {
      const n = V.norm(n0), ref = Math.abs(n[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0], u = V.norm(V.cross(n, ref)), v = V.cross(n, u);
      r.set([...CENTER, R, ...n, 0, ...u, 0, ...v, 0], k * 16);
    });
    return r;
  }
  /* solo kinetics: each hoop spins about its own normal, precesses about the vertical through the centre and nods a little,
     a visual stand-in for v1's heavy-top integrator (which only runs inside the Babylon scene) */
  function soloKin(t, out) {
    RINGS.forEach(([, n0, R], k) => {
      const n = V.norm(n0), sgn = k % 2 ? 1 : -1, ws = sgn * 0.34 / Math.sqrt(R), wp = (0.045 + 0.011 * k) * -sgn;
      const tilt = V.norm(V.cross([0, 1, 0], n)), nut = 0.07 * Math.sin(1.1 * t + k * 1.7);
      let m = mat.trans(CENTER);
      m = mat.mul(m, mat.rot([0, 1, 0], wp * t + k));
      m = mat.mul(m, mat.rot(tilt, nut));
      m = mat.mul(m, mat.rot(n, ws * t));
      m = mat.mul(m, mat.trans([-CENTER[0], -CENTER[1], -CENTER[2]]));
      out.set(m, k * 20); out.set([1, ...CENTER], k * 20 + 16);
    });
    return out;
  }

  const qs = new URLSearchParams(location.search);
  const S = window.GobblerSwarm = {
    RINGS, CENTER, mat, ready: false, backend: null, mode: null, error: null,
    opts: { n: +(qs.get('agents') || 30000), speed: 1, chaos: 0, layers: 1 | 2 | 4 | 8 | 16 | 32, focusLoop: -1, focusAgent: -1, spectrum: 1, exposure: 1.0, bloom: 0.55, size: 1, gain: 1 },
    hist: [], kpi: null, fps: 0, frameMs: 0, ticks: 0,
  };
  let R = null, acc = 0, last = 0, t0 = performance.now(), kinBuf = new Float32Array(200), cam = { yaw: -0.35, pitch: 0.42, dist: +(qs.get('dist') || 17), auto: true };   // v6: v4's framing again; the lane ring was pulled in instead
  let lastHist = 0, frameTimes = [], babylon = null, world = mat.ident();

  // open on a swarm already in steady state (about 30 s of graph cycles), not on 30,000 replicas waiting at the start line
  function warmTicks() { const q = qs.get('warm'); return q === null ? 900 : +q; }
  function sizeFor(n) { return 0.026 * Math.min(2.6, Math.sqrt(30000 / n)) * S.opts.size; }
  function stepsFor(now) {
    const dt = last ? Math.min(0.1, (now - last) / 1000) : 0; last = now;
    acc += dt * M.TICK_HZ * S.opts.speed;
    let steps = Math.floor(acc); if (steps > 8) { steps = 8; acc = 0.999; }
    acc -= steps; return { steps, alpha: acc, dt };
  }
  function kpiSample(now, counters) {
    if (now - lastHist < 500 || !counters) return;
    if (R && R.backend === 'webgpu' && !R.reads) return;   // the first GPU readback has not landed yet: zeros would make the window cumulative
    lastHist = now;
    S.hist.push({ t: now / 1000, c: counters.slice(0, 128), occ: counters.slice(M.C.OCC, M.C.OCC + 160) });
    while (S.hist.length > 130) S.hist.shift();
    S.kpi = kpis();
  }
  function kpis() {
    const h = S.hist, a = h[0], b = h[h.length - 1]; if (!b) return null;
    const C = M.C, w = h.length > 1 ? b.t - a.t : 1, d = (k) => (b.c[k] - a.c[k]), rate = (k) => d(k) / Math.max(0.5, w) * 60;
    const occ = (st) => { let s = 0; for (let l = 0; l < 10; l++) s += b.occ[l * 16 + st]; return s; };
    const cyc = b.c[C.CYCLES], sig = b.c[C.SIGNAL], commits = b.c[C.COMMIT];
    const usd = b.c[C.HAIKU] * M.P.usdPerHaikuWeave;
    // ratios over the window once it is long enough (steady state, no warm-up lag), else cumulative
    const win = w >= 8, r = (num, den) => { const n = win ? d(num) : b.c[num], q = win ? d(den) : b.c[den]; return q ? n / q : 0; };
    const ref = [C.REF0, C.REF1, C.REF2].map((k) => (win ? d(k) : b.c[k]));
    const ph = win ? d(C.PROC) : b.c[C.PROC], hh = win ? d(C.HAIKU) : b.c[C.HAIKU];
    return {
      window: w, cyclesPerMin: rate(C.CYCLES), commitsPerMin: rate(C.COMMIT), haikuPerMin: rate(C.HAIKU), refusalsPerMin: rate(C.REFUSED),
      firstPass: r(C.FIRSTPASS, C.SIGNAL), signal: r(C.SIGNAL, C.CYCLES), askRate: r(C.ASK, C.PASS),
      answered: b.c[C.ANSWERED], timeout: b.c[C.TIMEOUT], holds: b.c[C.HOLD], commits, cycles: cyc, procedural: ph, haiku: hh,
      refusals: ref, usd, usdPerCycle: cyc ? usd / cyc : 0,
      den: { signal: win ? d(C.CYCLES) : cyc, firstPass: win ? d(C.SIGNAL) : sig, ask: win ? d(C.PASS) : b.c[C.PASS], proc: ph + hh, ref: ref[0] + ref[1] + ref[2] },
      // a live fleet of this many replicas on the recorded 30-minute cron: cycles/day and Haiku dollars/day at the recorded price
      fleetCyclesPerDay: S.n * (24 * 60 / M.CRON_MIN), fleetUsdPerDay: S.n * (24 * 60 / M.CRON_MIN) * (cyc ? usd / cyc : 0),
      occ: Array.from({ length: 11 }, (_, st) => occ(st)), loopOcc: Array.from({ length: 10 }, (_, l) => { let s = 0; for (let st = 0; st < 11; st++) s += b.occ[l * 16 + st]; return s; }),
      loopCommits: Array.from({ length: 10 }, (_, l) => b.c[C.LOOP_COMMIT + l]), loopRefused: Array.from({ length: 10 }, (_, l) => b.c[C.LOOP_REFUSED + l]),
      loopAsk: Array.from({ length: 10 }, (_, l) => b.c[C.LOOP_ASK + l]), loopCycles: Array.from({ length: 10 }, (_, l) => b.c[C.LOOP_CYCLES + l]),
      loopRate: Array.from({ length: 10 }, (_, l) => d(C.LOOP_COMMIT + l) / Math.max(0.5, w) * 60),
    };
  }

  function soloCamera(w, h, zeroOne) {
    if (cam.auto) cam.yaw += 0.0009;
    const cp = Math.cos(cam.pitch), eye = [CENTER[0] + cam.dist * cp * Math.sin(cam.yaw), CENTER[1] + cam.dist * Math.sin(cam.pitch), CENTER[2] + cam.dist * cp * Math.cos(cam.yaw)];
    const view = mat.look(eye, CENTER, [0, 1, 0]), proj = mat.persp(0.85, w / h, 0.1, 500, zeroOne);
    return { vp: mat.mul(proj, view), eye };
  }
  function bindSoloInput(canvas) {
    let drag = null;
    canvas.style.pointerEvents = 'auto'; canvas.style.cursor = 'grab'; canvas.style.touchAction = 'none';
    canvas.addEventListener('pointerdown', (e) => { drag = [e.clientX, e.clientY]; cam.auto = false; canvas.setPointerCapture(e.pointerId); canvas.style.cursor = 'grabbing'; });
    canvas.addEventListener('pointermove', (e) => { if (!drag) return; cam.yaw -= (e.clientX - drag[0]) * 0.005; cam.pitch = Math.max(-1.3, Math.min(1.3, cam.pitch + (e.clientY - drag[1]) * 0.005)); drag = [e.clientX, e.clientY]; });
    canvas.addEventListener('pointerup', () => { drag = null; canvas.style.cursor = 'grab'; });
    canvas.addEventListener('wheel', (e) => { e.preventDefault(); cam.dist = Math.max(3, Math.min(60, cam.dist * Math.exp(e.deltaY * 0.001))); }, { passive: false });
    canvas.addEventListener('dblclick', () => { cam.auto = true; });
  }
  function fit(canvas, ref) {
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const w = ref ? ref.width : Math.round(canvas.clientWidth * dpr), h = ref ? ref.height : Math.round(canvas.clientHeight * dpr);
    if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
  }
  function frameArgs(now, vp, eye, st) {
    const o = S.opts, k = S.kpi, glow = k ? Math.min(2.2, k.commitsPerMin / Math.max(1, S.n) * 2.2) : 0.3;
    return { steps: st.steps, alpha: st.alpha, chaos: o.chaos, counters: true, vp, world, eye, time: (now - t0) / 1000, size: sizeFor(S.n), gain: 0.10 * Math.min(4, Math.sqrt(30000 / S.n)) * o.gain,
      focusLoop: o.focusLoop, focusAgent: o.focusAgent, spectrum: o.spectrum, glow, layers: o.layers & (S.mode === 'solo' ? 63 : 15), exposure: o.exposure, bloom: o.bloom };
  }
  function tickStats(now) {
    frameTimes.push(now); while (frameTimes.length && now - frameTimes[0] > 1000) frameTimes.shift();
    S.fps = frameTimes.length;
  }

  /* ---- solo loop */
  function soloLoop(now) {
    if (!S.running) return;
    const t1 = performance.now();
    const canvas = S.canvas; fit(canvas);
    const st = stepsFor(now), zeroOne = R.backend === 'webgpu';
    R.setKin(soloKin((now - t0) / 1000, kinBuf));
    const c = soloCamera(canvas.width, canvas.height, zeroOne);
    if (R.frame(frameArgs(now, c.vp, c.eye, st)) === false) acc += st.steps; else S.ticks += st.steps;   // v3: ticks actually stepped drive the pipeline clock
    kpiSample(now, R.counters); tickStats(now);
    S.frameMs = S.frameMs * 0.9 + (performance.now() - t1) * 0.1;
    S.cam = c;
    requestAnimationFrame(soloLoop);
  }

  /* ---- integrated: draw after every Babylon frame */
  function integratedFrame() {
    const now = performance.now(), t1 = now, b = babylon, scene = b.scene, canvas = S.canvas;
    fit(canvas, b.engine.getRenderingCanvas());
    const st = stepsFor(now);
    const wm = scene.getTransformNodeByName && scene.getTransformNodeByName('shape-MeridianRing0Shape');
    if (wm) world = new Float32Array(wm.computeWorldMatrix(false).m);
    const G = window.GobblerKinetics && window.GobblerKinetics.__G;
    if (G && G.mirror) { kinBuf.set(G.mirror.subarray(0, 200)); if (!S.sharedKin) R.setKin(kinBuf); }
    const camB = scene.activeCamera, vp = new Float32Array(scene.getTransformationMatrix().m), e = camB.globalPosition || camB.position;
    R.frame(frameArgs(now, vp, [e.x, e.y, e.z], st)); S.ticks += st.steps;
    kpiSample(now, R.counters); tickStats(now);
    S.frameMs = S.frameMs * 0.9 + (performance.now() - t1) * 0.1;
    S.cam = { vp, eye: [e.x, e.y, e.z] };
  }

  async function makeSolo(canvas, prefer) {
    S.mode = 'solo';
    const rings = ringData();
    let r = null, why = [];
    if (prefer !== 'webgl' && navigator.gpu) {
      try { r = await window.GobblerSwarmGPU.create({ canvas, solo: true, n: S.opts.n }); } catch (e) { why.push('WebGPU: ' + e.message); r = null; }
    }
    if (!r) {
      if (why.length) { const c2 = canvas.cloneNode(); canvas.replaceWith(c2); canvas = S.canvas = c2; }
      r = new window.GobblerSwarmGL(canvas, { solo: true, n: Math.min(S.opts.n, 100000) });
    }
    S.fallbackReasons = why;
    r.setRings(rings); R = r; S.backend = r.backend; S.n = r.n;
    bindSoloInput(canvas);
    const warm = warmTicks(); if (warm && r.warm) await r.warm(warm);
    S.running = true; requestAnimationFrame(soloLoop);
  }

  async function attachIntegrated(body, canvas) {
    const G = window.GobblerKinetics && window.GobblerKinetics.__G;
    const device = body.engine._device;
    let kinBuffer = null;
    try { kinBuffer = G && G.kinLoops && G.kinLoops.getBuffer().underlyingResource; } catch (e) { kinBuffer = null; }
    S.mode = 'integrated'; babylon = { scene: body.scene, engine: body.engine };
    R = await window.GobblerSwarmGPU.create({ canvas, device, kinBuffer, solo: false, n: S.opts.n });
    S.sharedKin = !!kinBuffer && R.kin === kinBuffer;
    if (!S.sharedKin) R.setKin(soloKin(0, kinBuf));
    R.setRings(ringData()); S.backend = 'webgpu'; S.n = R.n; S.sharedDevice = true;
    const warm = warmTicks(); if (warm) await R.warm(warm);
    body.scene.onAfterRenderObservable.add(() => { if (S.running) try { integratedFrame(); } catch (e) { S.error = String(e); console.error('[swarm]', e); S.running = false; } });
    S.running = true;
  }

  S.setCount = (n) => { if (!R) return; R.setCount(n); S.n = R.n; S.hist = []; S.kpi = null; };
  S.stats = () => ({ ready: S.ready, mode: S.mode, backend: S.backend, n: S.n, fps: S.fps, frameMs: +S.frameMs.toFixed(2), sharedDevice: !!S.sharedDevice, sharedKin: !!S.sharedKin,
    reads: R && R.reads, error: S.error || (R && (R.readError || R.lost)) || null, fallback: S.fallbackReasons || [], kpi: S.kpi && { cycles: S.kpi.cycles, commits: S.kpi.commits, firstPass: +S.kpi.firstPass.toFixed(4), signal: +S.kpi.signal.toFixed(4) } });
  S.renderer = () => R;
  S.project = (p) => { if (!S.cam || !S.canvas) return null; const c = mat.apply(S.cam.vp, p); if (c[3] <= 0) return null; return [(c[0] / c[3] * 0.5 + 0.5) * S.canvas.clientWidth, (0.5 - c[1] / c[3] * 0.5) * S.canvas.clientHeight]; };
  S.worldPoint = (p) => mat.apply(world, p);
  S.worldMatrix = () => world;   // v4: the Ouroboros layer draws with the same camera and world
  /* where a stage sits on a hoop right now (CPU copy of the loop matrix; labels only) */
  S.loopPoint = (l, fr, dr = 0, dn = 0) => {
    const [, n0, Rr] = RINGS[l], n = V.norm(n0), ref = Math.abs(n[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0], u = V.norm(V.cross(n, ref)), v = V.cross(n, u), th = fr * Math.PI * 2, r = Rr + dr;
    const p = [0, 1, 2].map((k) => CENTER[k] + r * (Math.cos(th) * u[k] + Math.sin(th) * v[k]) + dn * n[k]);
    const m = kinBuf.subarray(l * 20, l * 20 + 16), q = mat.apply(m, p);
    return mat.apply(world, q).slice(0, 3);
  };
  S.agentState = () => {
    const f = S.opts.focusAgent; if (f < 0 || !R) return null;
    if (R.state) return R.state.slice(f * 4, f * 4 + 4);
    return R.focusState && R.focusState.id === f ? R.focusState.s : null;
  };

  /* start({ canvas, solo, prefer }) : solo = true forces the standalone scene; otherwise wait for the Babylon body */
  S.start = async ({ canvas, solo, prefer, waitMs = 30000 } = {}) => {
    S.canvas = canvas;
    if (qs.get('capture') === '1' && window.GobblerSwarmGPU) window.GobblerSwarmGPU.capture = true;
    const force = solo || qs.get('swarm') === 'solo';
    const pref = prefer || qs.get('swarmgl') === '1' && 'webgl';
    try {
      if (!force) {
        const adapter = navigator.gpu ? await navigator.gpu.requestAdapter().catch(() => null) : null;
        if (adapter) {
          const t = performance.now();
          while (performance.now() - t < waitMs) {
            const b = window.__gobWebGPU && window.__gobWebGPU.body;
            if (b && b.scene && b.engine && b.engine._device && window.GobblerKinetics && window.GobblerKinetics.__G) { await attachIntegrated(b, canvas); break; }
            await new Promise((r) => setTimeout(r, 250));
          }
        } else S.fallbackReasons = ['navigator.gpu.requestAdapter() returned no adapter'];
      }
      if (!S.mode) await makeSolo(canvas, pref);
      S.ready = true;
      window.dispatchEvent(new CustomEvent('gobbler:swarm-ready', { detail: S.stats() }));
    } catch (e) {
      S.error = String(e && e.message || e); console.error('[swarm]', e);
      if (S.mode === 'integrated') { S.mode = null; await makeSolo(canvas, 'webgl'); S.ready = true; }
    }
    return S.stats();
  };
})();

/* ==== swarm/hud.js (x3d.demo gobbler-gyroscope-webgpu v6, unchanged) ==== */
/* Gobbler Swarm panel: live KPIs read from the GPU (or CPU twin) counters, recorded-vs-live check, per-flywheel table,
   controls, and stage labels on a focused hoop. Every live number is computed from the swarm's own counters; every
   recorded number is a count from the Gobbler.flyte sim tapes (see swarm/calibration.json). */
(() => {
  'use strict';
  const M = window.GobblerSwarmModel, S = window.GobblerSwarm;
  const css = (c) => `rgb(${c.map((x) => Math.round(Math.min(1, x) * 255)).join(',')})`;
  const fmt = (x, d = 0) => (x == null || !isFinite(x)) ? '–' : x >= 1e6 ? (x / 1e6).toFixed(2) + 'M' : x >= 1e4 ? (x / 1e3).toFixed(1) + 'k' : x.toFixed(d);
  const pct = (x) => (x == null || !isFinite(x)) ? '–' : (x * 100).toFixed(1) + '%';
  const STAGE_ORDER = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
  let el = null, spark = null, labels = null, sparkData = [], lastUI = 0;

  function mount(host, { solo, full } = {}) {
    if (el) return;
    el = document.createElement('aside'); el.id = 'swarm-lab'; el.className = 'swarm-lab' + (solo ? ' solo' : '') + (full ? ' full' : '');
    el.innerHTML = `
<header><div><b>Swarm</b> <span id="sw-n">30,000</span> Gobbler.flyte replicas</div><button id="sw-min" title="Fold the panel">–</button></header>
<div class="sw-body">
<p class="sw-lede">Each spark is one replica of the Gobbler.flyte LangGraph cycle riding the flywheel it works on. Its place on the hoop is its stage: crowds are queues, <span style="color:${css(M.COLOR[4])}">red backflow</span> is a witness refusal, <span style="color:${css(M.COLOR[6])}">pink lift-off</span> is a question waiting for a human, white comets are admitted entries falling into the core.</p>
<div class="sw-badges"><span id="sw-backend">starting</span><span id="sw-fps">– fps</span><span id="sw-gpu"></span></div>
<div class="sw-kpis" id="sw-kpis"></div>
<h4>Recorded vs live <small>tapes: 5 sim days, 240 cycles, 3,137 rows, 0 model calls; ✓ = within 3 standard errors</small></h4>
<table class="sw-rec" id="sw-rec"></table>
<h4>Stage occupancy <small>replicas in each LangGraph node now</small></h4>
<div class="sw-funnel" id="sw-funnel"></div>
<h4>Admitted per minute <small>last 60 s, white; refusals, red</small></h4>
<canvas id="sw-spark" width="600" height="90"></canvas>
<h4>Flywheels <small>click a row to isolate its hoop</small></h4>
<table class="sw-loops" id="sw-loops"></table>
<h4>Controls</h4>
<div class="sw-ctl">
 <label>Replicas <select id="sw-count"></select></label>
 <label>Speed <select id="sw-speed"><option value="0.25">¼×</option><option value="0.5">½×</option><option value="1" selected>1×</option><option value="2">2×</option><option value="4">4×</option><option value="8">8×</option></select></label>
 <label class="wide">Chaos <input id="sw-chaos" type="range" min="0" max="1" step="0.05" value="0"><span id="sw-chaos-v">0 (recorded)</span></label>
 <label class="wide">Glow <input id="sw-gain" type="range" min="0.2" max="3" step="0.05" value="1"></label>
 <label class="wide">Bloom <input id="sw-bloom" type="range" min="0" max="1.6" step="0.05" value="0.55"></label>
 <div class="sw-layers" id="sw-layers"></div>
 <button id="sw-follow">Follow one replica</button><button id="sw-clear">Show all hoops</button>
</div>
<div class="sw-follow" id="sw-follow-out"></div>
<p class="sw-foot" id="sw-foot"></p>
</div>`;
    host.appendChild(el);
    labels = document.createElement('div'); labels.className = 'swarm-labels'; host.appendChild(labels);
    const $ = (s) => el.querySelector(s);
    spark = $('#sw-spark');
    $('#sw-min').onclick = () => { el.classList.toggle('folded'); $('#sw-min').textContent = el.classList.contains('folded') ? '+' : '–'; };
    const counts = [3000, 10000, 30000, 100000, 262144];
    $('#sw-count').innerHTML = counts.map((c) => `<option value="${c}">${c.toLocaleString()}</option>`).join('');
    $('#sw-count').value = String(S.opts.n);
    $('#sw-count').onchange = (e) => { S.opts.n = +e.target.value; S.setCount(S.opts.n); sparkData = []; };
    $('#sw-speed').onchange = (e) => { S.opts.speed = +e.target.value; };
    $('#sw-chaos').oninput = (e) => { S.opts.chaos = +e.target.value; $('#sw-chaos-v').textContent = S.opts.chaos ? S.opts.chaos.toFixed(2) + ' injected' : '0 (recorded)'; };
    $('#sw-gain').oninput = (e) => { S.opts.gain = +e.target.value; };
    $('#sw-bloom').oninput = (e) => { S.opts.bloom = +e.target.value; };
    const LAY = [[1, 'Agents'], [2, 'Sparks'], [4, 'Spectrum'], [8, 'Core'], [16, 'Hoops'], [32, 'Stars']];
    $('#sw-layers').innerHTML = LAY.map(([b, n]) => `<label><input type="checkbox" data-b="${b}" ${S.opts.layers & b ? 'checked' : ''}>${n}</label>`).join('');
    $('#sw-layers').onchange = (e) => { const b = +e.target.dataset.b; S.opts.layers = e.target.checked ? S.opts.layers | b : S.opts.layers & ~b; };
    $('#sw-follow').onclick = () => { S.opts.focusAgent = Math.floor(Math.random() * S.n); };
    $('#sw-clear').onclick = () => { S.opts.focusLoop = -1; S.opts.focusAgent = -1; };
    $('#sw-loops').onclick = (e) => { const tr = e.target.closest('tr[data-l]'); if (!tr) return; const l = +tr.dataset.l; S.opts.focusLoop = S.opts.focusLoop === l ? -1 : l; };
    requestAnimationFrame(loop);
  }

  function loop(now) {
    requestAnimationFrame(loop);
    if (!S.ready) return;
    drawLabels();
    if (now - lastUI < 400) return; lastUI = now;
    update();
  }

  function update() {
    const $ = (s) => el.querySelector(s), k = S.kpi, st = S.stats(), R = S.renderer();
    $('#sw-n').textContent = (S.n || 0).toLocaleString();
    const be = st.backend === 'webgpu' ? (st.mode === 'integrated' ? 'WebGPU compute · on Babylon\'s device' + (st.sharedKin ? ' · live hoop buffer' : '') : 'WebGPU compute · solo scene') : 'WebGL2 · CPU twin (' + (R && R.cpuMs ? R.cpuMs.toFixed(1) + ' ms/frame' : '') + ')';
    $('#sw-backend').textContent = be;
    $('#sw-fps').textContent = st.fps + ' fps';
    const info = R && R.adapterInfo || (window.__gobWebGPU && window.__gobWebGPU.adapter) || {};
    $('#sw-gpu').textContent = [info.vendor, info.architecture, info.description, info.renderer].filter(Boolean).join(' · ').slice(0, 90) || 'GPU name hidden by the browser';
    if (!k) return;
    const tiles = [
      ['Cycles / min', fmt(k.cyclesPerMin), 'graph runs started, all hoops'],
      ['Admitted / min', fmt(k.commitsPerMin), 'keeper commits (white comets)'],
      ['First-attempt pass', pct(k.firstPass), 'witness passes on weave 1'],
      ['Signal found', pct(k.signal), 'scout picked a signal'],
      ['Asked a human', pct(k.askRate), 'of councils; ' + fmt(k.occ[6]) + ' waiting now'],
      ['Refusals / min', fmt(k.refusalsPerMin), 'witness verdicts REFUSED'],
      ['Haiku calls / min', fmt(k.haikuPerMin), 'simulated, no model called'],
      ['Live fleet, $/day', '$' + fmt(k.fleetUsdPerDay, 2), fmt(k.fleetCyclesPerDay) + ' cycles/day at the recorded price'],
    ];
    $('#sw-kpis').innerHTML = tiles.map(([a, b, c]) => `<div><b>${b}</b><span>${a}</span><i>${c}</i></div>`).join('');
    const live = { sig: k.signal, fp: k.firstPass, ask: k.askRate, proc: k.procedural / Math.max(1, k.procedural + k.haiku), r: k.refusals.map((x) => x / Math.max(1, k.refusals[0] + k.refusals[1] + k.refusals[2])) };
    const D = k.den;
    const rec = [['Scout finds a signal', M.P.signal, live.sig, '175 / 240', D.signal], ['Witness passes weave 1', M.P.pass1, live.fp, '90 / 175', D.firstPass],
      ['Council asks a human', M.P.ask, live.ask, '40 / 175', D.ask], ['Weaves done procedurally', 45 / 305, live.proc, '45 / 305', D.proc],
      ...M.REFUSAL_CODES.map((c, i) => ['Refusal: ' + c.toLowerCase().replace(/_/g, ' '), M.REC.refusal[i] / 130, live.r[i], M.REC.refusal[i] + ' / 130', D.ref])];
    const chaos = S.opts.chaos > 0;
    // agreement test: within 3 binomial standard errors of the recorded rate, given how many trials the live window holds
    const warming = !(k.window >= 8);   // cumulative ratios carry the warm-up lag between stages, so wait for an 8 s window
    $('#sw-rec').innerHTML = '<tr><th></th><th>recorded</th><th>live</th><th>Δ pp</th><th>n</th></tr>' + rec.map(([n, a, b, c, m]) => {
      if (warming) return `<tr><td>${n}</td><td title="${c}">${pct(a)}</td><td>…</td><td>…</td><td>warming</td></tr>`;
      const d = (b - a) * 100, se = Math.sqrt(a * (1 - a) / Math.max(1, m)) * 100, ok = Math.abs(d) <= Math.max(0.5, 3 * se);
      return `<tr><td>${n}</td><td title="${c}">${pct(a)}</td><td>${pct(b)}</td><td class="${ok ? 'ok' : chaos ? 'chaos' : 'warn'}" title="3 standard errors = ${(3 * se).toFixed(2)} pp">${d >= 0 ? '+' : ''}${d.toFixed(1)}${ok ? ' ✓' : ''}</td><td>${fmt(m)}</td></tr>`;
    }).join('');
    const tot = k.occ.reduce((a, b) => a + b, 0) || 1, mx = Math.max(...k.occ);
    $('#sw-funnel').innerHTML = STAGE_ORDER.filter((s) => s !== 10 || k.occ[10]).map((s) => `<div><span class="sw" style="background:${css(M.COLOR[s])}"></span><em>${M.STAGE_NAMES[s]}</em><i style="width:${(k.occ[s] / mx * 100).toFixed(1)}%;background:${css(M.COLOR[s])}"></i><b>${fmt(k.occ[s])}</b><small>${(k.occ[s] / tot * 100).toFixed(1)}%</small></div>`).join('');
    sparkData.push([k.commitsPerMin, k.refusalsPerMin]); while (sparkData.length > 150) sparkData.shift();
    drawSpark();
    const rows = S.RINGS.map(([name], l) => {
      const c = window.GobblerSwarmGPU.LOOP_COLORS[l], on = S.opts.focusLoop === l;
      return `<tr data-l="${l}" class="${on ? 'on' : ''}"><td><span class="sw" style="background:${css(c)}"></span>${name}</td><td>${fmt(k.loopOcc[l])}</td><td>${fmt(k.loopRate[l])}</td><td>${fmt(k.loopCommits[l])}</td><td>${pct(k.loopRefused[l] / Math.max(1, k.loopCycles[l]))}</td><td>${fmt(k.loopAsk[l])}</td></tr>`;
    });
    $('#sw-loops').innerHTML = '<tr><th>flywheel</th><th>replicas</th><th>adm/min</th><th>admitted</th><th>refused/cycle</th><th>asks</th></tr>' + rows.join('');
    const a = S.agentState(), fo = $('#sw-follow-out');
    if (S.opts.focusAgent >= 0 && a) {
      const m = a[0], l = m & 15, s = (m >>> 4) & 15, att = (m >>> 8) & 3, code = (m >>> 10) & 3, ans = (m >>> 12) & 1, com = (m >>> 13) & 1;
      fo.innerHTML = `<b>Replica #${S.opts.focusAgent.toLocaleString()}</b> on <em>${S.RINGS[l][0]}</em>: <span style="color:${css(M.COLOR[s])}">${M.STAGE_NAMES[s]}</span>` +
        `${att ? ', weave attempt ' + att : ''}${s === 4 ? ', refused ' + M.REFUSAL_CODES[code] : ''}${s === 6 ? (ans ? ', human answers' : ', will time out to the preferred pick') : ''}${com && s === 8 ? ', just committed' : ''} · tick ${a[1]} of ${a[2]}`;
    } else fo.textContent = '';
    $('#sw-foot').innerHTML = `Live counts come from the swarm's own counters (${st.backend === 'webgpu' ? 'WGSL atomics, read back every frame or two' : 'the CPU twin'}); recorded counts from x3d.gobbler <code>flyte/runs/sim-2026-11-18*</code>, rebuilt by <code>source/calibrate.py</code>. One graph cycle takes ${k.cyclesPerMin ? (S.n / k.cyclesPerMin * 60).toFixed(1) : '–'} s here at this speed against the real 30-minute cron (×${k.cyclesPerMin ? Math.round(1800 / (S.n / k.cyclesPerMin * 60)) : '–'}). HOLD was never recorded; it appears only when Chaos injects it. Fleet $/day is a projection at the simulated Haiku prices in the tapes ($${M.P.usdPerHaikuWeave.toFixed(6)} per weave), not a bill.`;
  }

  function drawSpark() {
    const c = spark.getContext('2d'), w = spark.width, h = spark.height;
    c.clearRect(0, 0, w, h);
    if (sparkData.length < 2) return;
    const mx = Math.max(1, ...sparkData.map((d) => Math.max(d[0], d[1])));
    for (const [i, col] of [[1, 'rgba(255,80,60,.9)'], [0, 'rgba(255,240,210,.95)']]) {
      c.beginPath();
      sparkData.forEach((d, k) => { const x = k / 149 * w, y = h - 4 - d[i] / mx * (h - 12); k ? c.lineTo(x, y) : c.moveTo(x, y); });
      c.strokeStyle = col; c.lineWidth = 2; c.stroke();
    }
    c.fillStyle = 'rgba(233,207,138,.8)'; c.font = '20px ui-monospace,monospace'; c.fillText(fmt(mx) + '/min', 6, 22);
  }

  /* stage names around the isolated hoop */
  const LABEL_STAGES = [[0.03, 0], [0.13, 1], [0.30, 2], [0.47, 3], [0.58, 5], [0.71, 7], [0.90, 8]];
  function drawLabels() {
    const l = S.opts.focusLoop;
    if (l < 0 || !S.loopPoint) { if (labels.childElementCount) labels.innerHTML = ''; return; }
    if (labels.childElementCount !== LABEL_STAGES.length + 1) labels.innerHTML = LABEL_STAGES.map(([, s]) => `<span style="color:${css(M.COLOR[s])}">${M.STAGE_NAMES[s]}</span>`).join('') + `<span class="ask" style="color:${css(M.COLOR[6])}">ask human ↑</span>`;
    const els = labels.children;
    const box = S.canvas.getBoundingClientRect(), host = labels.parentElement.getBoundingClientRect();
    LABEL_STAGES.concat([[0.62, 6]]).forEach(([fr, s], i) => {
      const p = S.project(S.loopPoint(l, fr, s === 6 ? 0.25 : 0.45, s === 6 ? 0.8 : 0));
      const e = els[i]; if (!p) { e.style.display = 'none'; return; }
      e.style.display = ''; e.style.transform = `translate(${(p[0] + box.left - host.left).toFixed(1)}px, ${(p[1] + box.top - host.top).toFixed(1)}px) translate(-50%, -50%)`;
    });
  }

  window.GobblerSwarmHUD = { mount, update };
})();

/* ==== swarm/pipe.js (x3d.demo gobbler-gyroscope-webgpu v6, edited for v7) ==== */
/* Gobbler Swarm v3: the pipeline layer. A light overlay that shows the Gobbler.flyte graph running at fleet speed:
   - a rail of the graph's stages (icons), with packets flowing along each edge at the live rate from the swarm's counters;
   - a fleet clock: graph time runs x134 faster than the 30-minute cron (one on-screen cycle = one cron period);
   - rolling odometers for cycles, admitted entries and simulated Haiku calls;
   - an event stream of REAL transitions: replicas #0 to #1,023 are read back from the GPU (or the CPU twin) each frame, and
     every line is one of them changing stage between two readbacks. Nothing in the stream is invented.
   Nothing here calls a model or spends anything. */
(() => {
  'use strict';
  const M = window.GobblerSwarmModel, S = window.GobblerSwarm, St = M.S, C = M.C;
  const css = (c, a = 1) => `rgba(${c.map((x) => Math.round(Math.min(1, x) * 255)).join(',')},${a})`;
  const LOOP_TAG = ['CodeGen', 'Blender→Web', 'Standards', 'Ontology', 'Splats', 'Bench', 'Archive', 'Tooling', 'Community', 'DSPy'];
  const REF_SHORT = ['GATE_CONTAINMENT', 'MCP_SEMANTIC_PROFILE', 'GATE_NODE_FORBIDDEN'];
  const nf = (x) => Math.round(x).toLocaleString('en-US');

  /* ---- icons: 24 x 24 stroke paths (drawn here, no icon font, no network) */
  const ICON = {
    open: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM12 7v5l3 2',                                         // clock: the cron tick
    scout: 'M12 12m-8 0a8 8 0 1 0 16 0a8 8 0 1 0 -16 0M12 12m-4 0a4 4 0 1 0 8 0a4 4 0 1 0 -8 0M12 12L18 6', // radar sweep
    weaver: 'M3 8c3-3 6 3 9 0s6-3 9 0M3 16c3-3 6 3 9 0s6-3 9 0M7 4v16M17 4v16',                     // warp and weft
    witness: 'M2 12s4-6 10-6 10 6 10 6-4 6-10 6S2 12 2 12zM12 12m-2.5 0a2.5 2.5 0 1 0 5 0a2.5 2.5 0 1 0 -5 0', // eye
    council: 'M6 9a2 2 0 1 0 0-.01M12 7a2 2 0 1 0 0-.01M18 9a2 2 0 1 0 0-.01M3 18c0-3 6-3 6 0M9 16c0-3 6-3 6 0M15 18c0-3 6-3 6 0', // three heads
    ask: 'M4 5h16v10H9l-5 4zM10 8.5a2 2 0 1 1 2.5 2c-.5.2-.5.6-.5 1M12 13.2v.1',                  // speech bubble with ?
    keeper: 'M5 10h14v10H5zM8 10V7a4 4 0 0 1 8 0v3M12 14v2',                                       // lock: commit to the world
    assayer: 'M12 4v16M5 8h14M5 8l-3 6h6zM19 8l-3 6h6zM8 20h8',                                     // scales
    close: 'M4 12l5 5L20 6',                                                                         // check
    refused: 'M18 6L6 18M6 6l12 12',
    hold: 'M8 5v14M16 5v14',
    skip: 'M4 12h12M12 7l5 5-5 5M20 5v14',
    commit: 'M12 3l2.6 5.6 6 .7-4.5 4.1 1.3 6L12 16.4 6.6 19.4l1.3-6L3.4 9.3l6-.7z',
  };
  const svg = (k, c) => `<svg viewBox="0 0 24 24" fill="none" stroke="${c || 'currentColor'}" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="${ICON[k]}"/></svg>`;

  /* ---- rail layout: main line left to right; ask above; refusal backflow, no-signal bypass and hold below */
  const NODES = [
    { k: 'open', st: St.IDLE, x: 0.04, y: 0.50, label: 'open' },
    { k: 'scout', st: St.SCOUT, x: 0.17, y: 0.50, label: 'scout' },
    { k: 'weaver', st: St.WEAVE, x: 0.31, y: 0.50, label: 'weaver' },
    { k: 'witness', st: St.WITNESS, x: 0.45, y: 0.50, label: 'witness' },
    { k: 'council', st: St.COUNCIL, x: 0.59, y: 0.50, label: 'council' },
    { k: 'ask', st: St.ASK, x: 0.665, y: 0.17, label: 'ask human' },
    { k: 'keeper', st: St.KEEPER, x: 0.74, y: 0.50, label: 'keeper' },
    { k: 'assayer', st: St.ASSAY, x: 0.87, y: 0.50, label: 'assayer' },
    { k: 'close', st: -1, x: 0.97, y: 0.50, label: 'close' },
  ];
  const N = Object.fromEntries(NODES.map((n) => [n.k, n]));
  // edges: from, to, counter keys whose rate drives the flow, colour stage, curve (0 straight, +down / -up), dashed
  const EDGES = [
    { a: 'open', b: 'scout', k: [C.CYCLES], st: St.SCOUT },
    { a: 'scout', b: 'weaver', k: [C.SIGNAL], st: St.WEAVE },
    { a: 'weaver', b: 'witness', k: [C.HAIKU, C.PROC], st: St.WITNESS },
    { a: 'witness', b: 'council', k: [C.PASS], st: St.COUNCIL },
    { a: 'witness', b: 'weaver', k: [C.REFUSED], st: St.REWIND, bend: 0.36, back: true, label: 'refused' },
    { a: 'council', b: 'keeper', k: [C.PROCEED], st: St.KEEPER },
    { a: 'council', b: 'ask', k: [C.ASK], st: St.ASK, quiet: true },
    { a: 'ask', b: 'keeper', k: [C.ANSWERED, C.TIMEOUT], st: St.ASK, quiet: true },
    { a: 'council', b: 'assayer', k: [C.HOLD], st: St.HOLD, bend: 0.30, label: 'hold' },
    { a: 'keeper', b: 'assayer', k: [C.COMMIT], st: St.KEEPER, commit: true },
    { a: 'scout', b: 'assayer', k: [C.NOSIGNAL], st: St.SKIP, bend: 0.62, label: 'no signal' },
    { a: 'assayer', b: 'close', k: [C.CYCLES], st: St.ASSAY },
  ];

  let host = null, root = null, rail = null, cv = null, ctx = null, feed = null, list = null, odo = {}, nodeEl = {}, clockEl = null, subEl = null;
  let packets = [], warp = [], rates = {}, edgeRate = new Float32Array(EDGES.length), lastT = 0, simSec = 0, prevSent = null, prevRef = null;
  let sparkHist = [], tickWin = [], lastStamp = 0, queue = [], shown = 0, seen = 0, seenWin = [], shownWin = [], lastLine = 0, lastRates = 0, totalRate = 0, mounted = false, hidden = false;

  function mount(parent, { solo } = {}) {
    if (mounted) return; mounted = true; host = parent;
    root = document.createElement('div'); root.className = 'pipe-layer' + (solo ? ' solo' : '');
    root.innerHTML = `
<section class="pipe-feed" aria-label="Pipeline, live">
  <header><span class="pipe-wheel">${svg('scout')}</span><b>Pipeline</b><span class="pipe-live"><i></i>live</span><button class="pipe-fold" title="Fold (P)">–</button></header>
  <div class="pipe-body">
    <div class="pipe-clock"><small>fleet graph time</small><output id="pipe-clock">Day 1 · 00:00:00</output><span id="pipe-sub">x134 · 1 s here = 2 min 14 s of cron time</span></div>
    <div class="pipe-odo">
      <div><span class="odo" id="odo-cyc"></span><em>graph cycles run</em></div>
      <div><span class="odo" id="odo-com"></span><em>entries admitted</em></div>
      <div><span class="odo" id="odo-hai"></span><em>Haiku weaves (simulated)</em></div>
    </div>
    <div class="pipe-rates">
      <div><b id="pr-ev">–</b><span>transitions / s</span></div><div><b id="pr-com">–</b><span>admitted / s</span></div>
      <div><b id="pr-ref">–</b><span>refusals / s</span></div><div><b id="pr-ad">–</b><span>agent-days / s</span></div>
    </div>
    <canvas class="pipe-spark" height="34"></canvas>
    <h5>Event stream <small id="pipe-rate">sentinels #0 to #1,023</small></h5>
    <div class="pipe-list" id="pipe-list"></div>
    <p class="pipe-foot">Every line is a real stage change of one of replicas #0 to #1,023, read back from the ${'<span id="pipe-be">GPU</span>'} with the counters each frame. Times are fleet graph time. Rates above come from the swarm's own counters over the last 2 s.</p>
  </div>
</section>
<section class="pipe-rail" aria-label="Gobbler.flyte graph, flowing">
  <canvas></canvas>
  ${NODES.map((n) => `<div class="pn" data-k="${n.k}" style="left:${n.x * 100}%;top:${n.y * 100}%;--c:${css(n.st >= 0 ? M.COLOR[n.st] : [0.95, 0.9, 0.75])}"><i>${svg(n.k)}</i><span>${n.label}</span><b>–</b></div>`).join('')}
  <div class="pr-legend"><span style="--c:${css(M.COLOR[St.REWIND])}">refused, back to weave</span><span style="--c:${css(M.COLOR[St.SKIP])}">no signal, straight to assayer</span><span style="--c:${css(M.COLOR[St.HOLD])}">hold (Chaos only)</span><span class="solid" style="--c:#fff">admitted (white packets)</span></div>
</section>`;
    parent.appendChild(root);
    rail = root.querySelector('.pipe-rail'); cv = rail.querySelector('canvas'); ctx = cv.getContext('2d');
    feed = root.querySelector('.pipe-feed'); list = root.querySelector('#pipe-list'); clockEl = root.querySelector('#pipe-clock'); subEl = root.querySelector('#pipe-sub');
    for (const n of NODES) nodeEl[n.k] = rail.querySelector(`.pn[data-k="${n.k}"]`);
    odo.cyc = makeOdo(root.querySelector('#odo-cyc'), 9); odo.com = makeOdo(root.querySelector('#odo-com'), 9); odo.hai = makeOdo(root.querySelector('#odo-hai'), 9);
    root.querySelector('.pipe-fold').onclick = () => feed.classList.toggle('folded');
    window.addEventListener('keydown', (e) => { if ((e.key === 'p' || e.key === 'P') && !/input|textarea|select/i.test(e.target.tagName)) toggle(); });
    for (let i = 0; i < 70; i++) warp.push({ x: Math.random(), y: Math.random(), l: 0.02 + Math.random() * 0.08, v: 0.5 + Math.random() });
    requestAnimationFrame(loop);
  }
  function toggle(on) { hidden = on === undefined ? !hidden : !on; root.classList.toggle('hidden', hidden); }

  /* ---- odometer: one wheel per digit, CSS transform rolls it */
  function makeOdo(el, digits) {
    el.innerHTML = Array.from({ length: digits }, (_, i) => `${i && (digits - i) % 3 === 0 ? `<s data-i="${i}">,</s>` : ''}<span class="dg"><span>${'0123456789'.split('').map((d) => `<i>${d}</i>`).join('')}</span></span>`).join('');
    const wheels = [...el.querySelectorAll('.dg > span')], commas = [...el.querySelectorAll('s')];
    return { el, wheels, set(v) {
      const s = String(Math.max(0, Math.floor(v))).padStart(digits, '0').slice(-digits), lead = s.search(/[1-9]/);
      const L = lead < 0 ? digits - 1 : lead;
      wheels.forEach((w, i) => { w.style.transform = `translateY(${-s.charCodeAt(i) + 48}em)`; w.parentNode.classList.toggle('lead', i < L); });
      commas.forEach((c) => c.classList.toggle('lead', +c.dataset.i <= L));
    } };
  }

  /* ---- rates from the swarm's counter history (samples every 0.5 s); window about 2 s */
  function updateRates() {
    const h = S.hist; if (!h || h.length < 2) return;
    const b = h[h.length - 1]; let a = h[0];
    // at least 2 s back, and past the last sample that holds the same readback (slow rigs read back a few times a second)
    for (let i = h.length - 2; i >= 0; i--) { a = h[i]; if (b.t - a.t >= 2 && a.c[C.CYCLES] !== b.c[C.CYCLES]) break; }
    if (a.c[C.CYCLES] === b.c[C.CYCLES]) return;
    const w = Math.max(0.25, b.t - a.t), d = (k) => (b.c[k] - a.c[k]) / w;
    EDGES.forEach((e, i) => { edgeRate[i] = e.k.reduce((s, k) => s + d(k), 0); });
    rates = { cyc: d(C.CYCLES), com: d(C.COMMIT), ref: d(C.REFUSED), hai: d(C.HAIKU) };
    // every transition the graph makes, fleet wide: the sum of the edge flows (each counted edge is one stage change)
    totalRate = edgeRate.reduce((s, x) => s + x, 0) + d(C.REFUSED) + d(C.NOSIGNAL) + d(C.HOLD); // + the exits the rail folds away: rewind->weave, skip->assayer, hold->assayer
    const set = (id, v, dd = 0) => { const e = root.querySelector(id); if (e) e.textContent = v >= 1e4 ? (v / 1e3).toFixed(1) + 'k' : v.toFixed(dd); };
    set('#pr-ev', totalRate); set('#pr-com', rates.com, 0); set('#pr-ref', rates.ref, 0);
    set('#pr-ad', S.n * compression() / 86400, 1);
    sparkHist.push([totalRate, rates.com, rates.ref]); if (sparkHist.length > 90) sparkHist.shift(); drawSpark();
    odo.cyc.set(b.c[C.CYCLES]); odo.com.set(b.c[C.COMMIT]); odo.hai.set(b.c[C.HAIKU]);
    const occ = S.kpi && S.kpi.occ;
    if (occ) for (const n of NODES) if (n.st >= 0) {
      let v = occ[n.st]; if (n.st === St.WEAVE) v += occ[St.REWIND];
      nodeEl[n.k].querySelector('b').textContent = v >= 1e4 ? (v / 1e3).toFixed(1) + 'k' : nf(v);
    }
    nodeEl.close.querySelector('b').textContent = (rates.cyc >= 1e3 ? (rates.cyc / 1e3).toFixed(1) + 'k' : rates.cyc.toFixed(0)) + '/s';
  }
  /* throughput sparkline: transitions (gold), admitted (white), refused (red) per second, last ~22 s */
  function drawSpark() {
    const c = root.querySelector('.pipe-spark'); if (!c) return; const W = c.clientWidth, H = 34, dpr = Math.min(2, window.devicePixelRatio || 1);
    if (c.width !== Math.round(W * dpr)) { c.width = Math.round(W * dpr); c.height = H * dpr; }
    const g = c.getContext('2d'); g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, W, H);
    [['rgba(233,207,138,.9)', 0], ['rgba(255,255,255,.85)', 1], ['rgba(255,110,90,.85)', 2]].forEach(([col, k]) => {
      const mx = Math.max(1, ...sparkHist.map((v) => v[k])); g.strokeStyle = col; g.lineWidth = 1.2; g.beginPath();
      sparkHist.forEach((v, i) => { const x = W - (sparkHist.length - 1 - i) * (W / 89), y = H - 3 - (v[k] / mx) * (H - 8); i ? g.lineTo(x, y) : g.moveTo(x, y); });
      g.stroke();
    });
  }
  // one on-screen graph cycle stands for one 30-minute cron period: mean cycle is about 403 ticks at 30 Hz
  const CYCLE_TO_CRON = (M.CRON_MIN * 60) / (403 / M.TICK_HZ);   // x134: graph seconds per on-screen second at 30 ticks / s
  function compression() {   // measured: ticks stepped per wall second over the last 2 s, times x134 / 30
    if (tickWin.length < 2) return CYCLE_TO_CRON * (S.opts.speed || 1);
    const [a, b] = [tickWin[0], tickWin[tickWin.length - 1]]; const w = (b[0] - a[0]) / 1000;
    return w > 0.3 ? (b[1] - a[1]) / w / M.TICK_HZ * CYCLE_TO_CRON : CYCLE_TO_CRON * (S.opts.speed || 1);
  }
  function clockText(sec) {
    const d = Math.floor(sec / 86400) + 1, r = sec % 86400, hh = Math.floor(r / 3600), mm = Math.floor(r / 60) % 60, ss = Math.floor(r % 60);
    return `Day ${d} · ${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}:${String(ss).padStart(2, '0')}`;
  }

  /* ---- sentinel diff: real transitions of replicas 0..1023 */
  function readSentinels() {
    const R = S.renderer && S.renderer(); if (!R) return;
    const s = R.sentinels; if (!s || !s.length) return;
    if (s === prevRef && R.backend === 'webgpu') return;   // no new readback yet
    prevRef = s;
    if (!prevSent || prevSent.length !== s.length) { prevSent = Uint32Array.from(s); return; }
    const stamp = simSec, from = Math.min(lastStamp || stamp, stamp); lastStamp = stamp; const batch = [];
    for (let i = 0, n = s.length / 4; i < n; i++) {
      const F = ~(1 << 14), m0 = prevSent[i * 4] & F, m1 = s[i * 4] & F;   // the fresh bit lasts one tick: not a transition
      if (m0 === m1 && s[i * 4 + 1] >= prevSent[i * 4 + 1]) continue;
      const ev = describe(i, m0, m1); if (!ev) continue;
      seen++; seenWin.push(performance.now());
      ev.t = from + (stamp - from) * Math.random(); batch.push(ev);   // the change happened somewhere between the two readbacks
      pulse(ev.node, ev.pri);
    }
    prevSent.set(s);
    if (batch.length) queue = batch.sort((x, y) => x.t - y.t);   // each readback replaces the backlog: the stream stays live
  }
  function describe(id, m0, m1) {
    const l = m1 & 15, ps = (m0 >>> 4) & 15, cs = (m1 >>> 4) & 15, att = (m1 >>> 8) & 3, code = (m1 >>> 10) & 3, ans = (m1 >>> 12) & 1, com = (m1 >>> 13) & 1;
    const e = { id, l, pri: 0, node: 'open', icon: 'open', st: cs, text: '' };
    switch (cs) {
      case St.SCOUT: Object.assign(e, { node: 'scout', icon: 'scout', text: 'cron tick, scout sweeps sources' }); break;
      case St.WEAVE:
        if (ps === St.SCOUT) Object.assign(e, { node: 'weaver', icon: 'weaver', text: 'signal found, Haiku weave 1' });
        else if (att >= 3) Object.assign(e, { node: 'weaver', icon: 'weaver', pri: 1, text: 'procedural weave, 3rd try (no model)' });
        else Object.assign(e, { node: 'weaver', icon: 'weaver', text: `re-weave ${att} after a refusal` });
        break;
      case St.WITNESS: Object.assign(e, { node: 'witness', icon: 'witness', text: `witness checks weave ${att}` }); break;
      case St.REWIND: Object.assign(e, { node: 'witness', icon: 'refused', pri: 2, cls: 'ref', text: `REFUSED ${REF_SHORT[code]} · w${att}` }); break;
      case St.COUNCIL: Object.assign(e, { node: 'council', icon: 'council', pri: 1, text: `witness PASS on weave ${att}${att === 1 ? ', first try' : ''}` }); break;
      case St.ASK: Object.assign(e, { node: 'ask', icon: 'ask', pri: 2, cls: 'ask', text: 'council asks HagopJay a question' }); break;
      case St.KEEPER:
        if (ps === St.ASK) Object.assign(e, { node: 'keeper', icon: 'keeper', pri: 1, text: ans ? 'question answered, keeper commits' : 'no answer, timed out to the preferred pick' });
        else Object.assign(e, { node: 'keeper', icon: 'keeper', text: 'council: proceed to keeper' });
        break;
      case St.ASSAY:
        if (ps === St.KEEPER || com) Object.assign(e, { node: 'assayer', icon: 'commit', pri: 2, cls: 'com', text: 'ADMITTED · committed to the world' });
        else if (ps === St.SKIP) Object.assign(e, { node: 'assayer', icon: 'assayer', text: 'assayer grades a quiet cycle' });
        else Object.assign(e, { node: 'assayer', icon: 'assayer', text: 'assayer runs thesis checks' });
        break;
      case St.SKIP: Object.assign(e, { node: 'scout', icon: 'skip', cls: 'dim', text: 'no signal this tick, skip to assayer' }); break;
      case St.HOLD: Object.assign(e, { node: 'council', icon: 'hold', pri: 2, cls: 'hold', text: 'HOLD · council stops the line (Chaos)' }); break;
      case St.IDLE: Object.assign(e, { node: 'close', icon: 'close', text: 'cycle closed, waits for the next cron tick' }); break;
      default: return null;
    }
    return e;
  }
  function pulse(k, pri) { const el = nodeEl[k]; if (!el || pri < 1) return; el.classList.remove('hit'); void el.offsetWidth; el.classList.add('hit'); }

  /* ---- the stream shows about 12 lines a second: the important ones first, a sample of the rest */
  function drainQueue(now) {
    const per = 1000 / 12; if (now - lastLine < per || !queue.length) return;
    lastLine = now;
    // a weighted pick among the next few in time order: headline events (refusals, asks, admissions, holds) surface more often
    const win = Math.min(queue.length, 8), wt = (q) => [1, 3, 6][q.pri]; let tot = 0; for (let j = 0; j < win; j++) tot += wt(queue[j]);
    let r = Math.random() * tot, i = 0; for (; i < win - 1; i++) { r -= wt(queue[i]); if (r <= 0) break; }
    const e = queue.splice(i, 1)[0]; queue.splice(0, i);   // skipped earlier ones are passed over, so times only move forward
    shown++; shownWin.push(now);
    const c = css(M.COLOR[e.st] || [1, 1, 1]), lc = window.GobblerSwarmGPU ? css(window.GobblerSwarmGPU.LOOP_COLORS[e.l]) : '#ccc';
    const row = document.createElement('div'); row.className = 'pl ' + (e.cls || '');
    row.style.setProperty('--c', c);
    row.innerHTML = `<i>${svg(e.icon, c)}</i><time>${clockText(e.t).slice(-8)}</time><b>#${nf(e.id)}</b><u style="--l:${lc}">${LOOP_TAG[e.l]}</u><em>${e.text}</em>`;
    list.prepend(row);
    while (list.children.length > 15) list.lastChild.remove();
  }

  /* ---- rail canvas: warp streaks, edges, packets */
  function nodeXY(k, W, H) { const n = N[k]; return [n.x * W, n.y * H]; }
  function edgePath(e, W, H) {
    const [x0, y0] = nodeXY(e.a, W, H), [x1, y1] = nodeXY(e.b, W, H), bend = e.bend || 0;
    const mx = (x0 + x1) / 2, my = (y0 + y1) / 2 + bend * H * 1.2;
    return { x0, y0, x1, y1, cx: mx, cy: bend ? my : (y0 + y1) / 2 };
  }
  function bez(p, t) { const u = 1 - t; return [u * u * p.x0 + 2 * u * t * p.cx + t * t * p.x1, u * u * p.y0 + 2 * u * t * p.cy + t * t * p.y1]; }
  function draw(now, dt) {
    const dpr = Math.min(2, window.devicePixelRatio || 1), W = cv.clientWidth, H = cv.clientHeight;
    if (!W || !H) return;
    if (cv.width !== Math.round(W * dpr) || cv.height !== Math.round(H * dpr)) { cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr); }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, W, H);
    // warp streaks: speed follows the log of the fleet-wide transition rate
    const sp = Math.log10(1 + Math.max(0, totalRate || 0)) * 0.22;
    ctx.globalCompositeOperation = 'lighter';
    for (const s of warp) {
      s.x += sp * s.v * dt; if (s.x > 1.1) { s.x = -0.1; s.y = Math.random(); }
      const x = s.x * W, y = s.y * H, len = s.l * W * (0.6 + sp);
      const g = ctx.createLinearGradient(x - len, y, x, y); g.addColorStop(0, 'rgba(233,207,138,0)'); g.addColorStop(1, 'rgba(233,207,138,0.16)');
      ctx.strokeStyle = g; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(x - len, y); ctx.lineTo(x, y); ctx.stroke();
    }
    // edges
    EDGES.forEach((e, i) => {
      const p = edgePath(e, W, H), r = edgeRate[i], c = M.COLOR[e.st];
      ctx.strokeStyle = css(c, r > 0 ? 0.28 : 0.08); ctx.lineWidth = 0.8 + Math.log10(1 + r) * 1.1;
      ctx.setLineDash(e.bend ? [3, 4] : []); ctx.beginPath(); ctx.moveTo(p.x0, p.y0); ctx.quadraticCurveTo(p.cx, p.cy, p.x1, p.y1); ctx.stroke(); ctx.setLineDash([]);
      if (r > 0 && W > 520 && !e.quiet) {
        const [lx, ly] = bez(p, 0.5); ctx.fillStyle = css(c, 0.85); ctx.font = '600 9.5px ui-monospace, Menlo, Consolas, monospace'; ctx.textAlign = 'center';
        ctx.fillText((r >= 1e3 ? (r / 1e3).toFixed(1) + 'k' : r.toFixed(0)) + '/s' + (e.label ? ' ' + e.label : ''), lx, ly + (e.bend ? 11 : -7));
      }
      // packets: visual spawn = log of the rate, so 30 / s and 3,000 / s both read; the label carries the real number
      e.acc = (e.acc || 0) + dt * Math.min(46, 4 * Math.log2(1 + r));
      while (e.acc >= 1) { e.acc -= 1; packets.push({ e: i, t: 0, v: 1.8 + Math.random() * 1.6 + sp * 2 }); }
    });
    packets = packets.filter((q) => (q.t += q.v * dt) < 1);
    for (const q of packets) {
      const e = EDGES[q.e], p = edgePath(e, W, H), c = M.COLOR[e.st];
      const [x, y] = bez(p, q.t), [xb, yb] = bez(p, Math.max(0, q.t - 0.09));
      const g = ctx.createLinearGradient(xb, yb, x, y); g.addColorStop(0, css(c, 0)); g.addColorStop(1, css(c, 0.95));
      ctx.strokeStyle = g; ctx.lineWidth = e.commit ? 2.6 : 1.8; ctx.beginPath(); ctx.moveTo(xb, yb); ctx.lineTo(x, y); ctx.stroke();
      ctx.fillStyle = e.commit ? 'rgba(255,255,255,0.95)' : css(c, 1); ctx.beginPath(); ctx.arc(x, y, e.commit ? 2.4 : 1.6, 0, 6.283); ctx.fill();
    }
    ctx.globalCompositeOperation = 'source-over';
  }

  function loop(now) {
    requestAnimationFrame(loop);
    const dt = lastT ? Math.min(0.1, (now - lastT) / 1000) : 0; lastT = now;
    if (!S.ready || hidden) return;
    simSec = (S.ticks || 0) / M.TICK_HZ * CYCLE_TO_CRON;   // graph time from the ticks the swarm really stepped
    tickWin.push([now, S.ticks || 0]); while (tickWin.length > 2 && now - tickWin[0][0] > 2000) tickWin.shift();
    clockEl.textContent = clockText(simSec);
    readSentinels(); drainQueue(now);
    if (now - lastRates > 250) {
      lastRates = now; updateRates();
      const cut = now - 2000; seenWin = seenWin.filter((t) => t > cut); shownWin = shownWin.filter((t) => t > cut);
      const k = compression(), sec = k * 1;   // a stalled rig honestly reads x0
      subEl.textContent = `x${k.toFixed(0)} measured (x${CYCLE_TO_CRON.toFixed(0)} at full speed) · 1 s here = ${sec >= 60 ? Math.floor(sec / 60) + ' min ' + String(Math.round(sec % 60)).padStart(2, '0') + ' s' : Math.round(sec) + ' s'} of cron time`;
      const R = S.renderer && S.renderer(), be = root.querySelector('#pipe-be'); if (be && R) be.textContent = R.backend === 'webgpu' ? 'GPU' : 'CPU twin';
      root.querySelector('#pipe-rate').textContent = `${nf(seenWin.length / 2)} seen / s on 1,024 sentinels · showing ${nf(shownWin.length / 2)} / s`;
    }
    draw(now, dt);
  }

  window.GobblerSwarmPipe = { mount, toggle, stats: () => ({ seen, shown, queue: queue.length, simSec, totalRate, rates, edgeRate: Array.from(edgeRate) }) };
})();

/* ==== ouro/ouro.js (x3d.demo gobbler-gyroscope-webgpu v6, edited for v7) ==== */
/* Gobbler Gyroscope v5 (serpent unchanged from v4, plus one hook, `extra`, that ouro/v5.js draws through).
   The Ouroboros.
   A serpent of data circles the gyroscope and bites its own tail. Read it tail to head:
     tail  RAW         what the Scout sweeps, unstructured (feeds, releases, the project's own commits)
     belly STRUCTURED  proposals and woven X3D fragments, typed records in a lattice
     gate  ASSAYER     the Witness refuses, the Assayer checks each cycle against the theses it can test
     spine KNOWLEDGE   admitted entries: beads on the hash chain; the Loom's laws and failure modes
     lens  SCI-VIZ     the Blender sci-viz agent turns knowledge into rendered pictures (staged: runs by hand today)
     neck  ACTION      fold-back drafts, PRs, rules
     head  FOLD-BACK   the head closes on the tail: the outputs are the next turn's raw input
   Two smaller serpents are nested at the bite, each inside the last one's mouth: the same loop at the next scale.

   Drawn by one WebGL2 canvas laid over the swarm (additive, alpha 0), using the swarm's own camera, so it works the
   same over the WebGPU swarm and the WebGL2 fallback. Particle density is a picture, not a count: the counts are on the
   labels and in the panel, each with its source (ouro/data.json, built by source/ouro_data.py from recorded files). */
(() => {
  'use strict';
  const S = window.GobblerSwarm, M = window.GobblerSwarmModel, mat = S.mat;
  const N0 = 60000, HOOPS = 1400, LEVELS = [0.72, 0.20, 0.08], RADIUS = 5.0, CHILD = 0.34;
  // phase bounds along the body, s in [0, 1): tail tip, raw, structured, gate, knowledge, lens, action, head
  const PH = { tip: 0.035, raw: 0.26, struct: 0.455, gate: 0.50, know: 0.715, lens: 0.785, act: 0.935 };
  const STATIONS = [
    { k: 'raw', s: 0.15, name: 'RAW', sub: 'unstructured' }, { k: 'struct', s: 0.36, name: 'STRUCTURED', sub: 'typed records' },
    { k: 'assay', s: 0.478, name: 'ASSAYER', sub: 'weighed' }, { k: 'know', s: 0.61, name: 'KNOWLEDGE', sub: 'admitted' },
    { k: 'sciviz', s: 0.75, name: 'BLENDER SCI-VIZ', sub: 'rendered' }, { k: 'act', s: 0.86, name: 'ACTION', sub: 'fold-back drafts' },
    { k: 'bite', s: 0.985, name: 'FOLD-BACK', sub: 'head eats tail' },
  ];

  const VS = `#version 300 es
precision highp float;
layout(location=0) in vec4 aSeed;   // x phase, y speed jitter, z disk angle, w disk radius / survival draw
layout(location=1) in vec2 aKind;   // x level (0..2) or 3 = station hoop, y aux
uniform mat4 uVP; uniform mat4 uL[3]; uniform float uT, uPx, uRefuse, uKeep, uPulse, uHold; uniform vec4 uMix; // class proportions (cumulative)
out vec4 vCol;
const float TAU = 6.2831853;
float sst(float a, float b, float x) { return smoothstep(a, b, x); }
float band(float a, float b, float w, float x) { return sst(a - w, a + w, x) * (1.0 - sst(b - w, b + w, x)); }
vec3 hue(float h) { return clamp(abs(fract(h + vec3(0.0, 0.667, 0.333)) * 6.0 - 3.0) - 1.0, 0.0, 1.0); }
void main() {
  int lv = int(aKind.x + 0.5);
  if (lv == 3) {                                   // station hoops: the Assayer's gate and the sci-viz lens
    float th = TAU * aKind.y, a = aSeed.z * TAU, r = aSeed.w;
    vec3 c = vec3(cos(th), sin(th), 0.0), rad = c, up = vec3(0.0, 0.0, 1.0);
    vec3 p = c + (rad * cos(a) + up * sin(a)) * r;
    gl_Position = uVP * uL[0] * vec4(p, 1.0);
    float tw = 0.6 + 0.4 * sin(uT * 3.0 + a * 9.0);
    vCol = vec4(mix(vec3(1.0, 0.86, 0.5), vec3(0.6, 0.85, 1.0), step(0.6, aKind.y)) * tw * (0.35 + uPulse * step(aKind.y, 0.6)), 1.0);
    gl_PointSize = max(1.5, uPx * 0.05 / gl_Position.w);
    return;
  }
  float speed = 0.021 * (0.75 + 0.5 * aSeed.y);
  float s = fract(aSeed.x + uT * speed);
  // the neck runs fast: remap so particles hurry through ACTION and linger in RAW
  float wRaw = band(${PH.tip}, ${PH.raw}, 0.02, s), wStr = band(${PH.raw}, ${PH.struct}, 0.02, s), wGate = band(${PH.struct}, ${PH.gate}, 0.012, s);
  float wKnow = band(${PH.gate}, ${PH.know}, 0.02, s), wLens = band(${PH.know}, ${PH.lens}, 0.015, s), wAct = band(${PH.lens}, ${PH.act}, 0.02, s);
  float wHead = sst(${PH.act} - 0.015, ${PH.act} + 0.02, s), wTip = 1.0 - sst(0.0, ${PH.tip} + 0.02, s);
  float ang = aSeed.z * TAU, rr = sqrt(aSeed.w);
  vec2 disk = vec2(cos(ang), sin(ang)) * rr;
  // RAW: a wide, restless cloud
  float n1 = sin(uT * 1.7 + aSeed.x * 91.0) + sin(uT * 2.9 + aSeed.y * 57.0), n2 = cos(uT * 2.1 + aSeed.z * 73.0) + sin(uT * 1.3 + aSeed.w * 39.0);
  vec2 oRaw = disk * 0.16 + vec2(n1, n2) * 0.028;
  // STRUCTURED: the same particles snapped to a lattice, marching in rows
  vec2 oStr = (floor(disk * 3.0 + 0.5) / 3.0) * 0.105;
  float sq = floor(s * 220.0 + 0.5) / 220.0;
  // KNOWLEDGE: beads (entries on the chain), each a small cluster; a thread between them
  float bead = 0.0215, bc = (floor(s / bead) + 0.5) * bead, bf = (s - bc) / bead;
  float pearl = sqrt(max(0.0, 1.0 - 4.0 * bf * bf));
  vec2 oKnow = disk * 0.085 * pearl * step(0.25, aSeed.y) ;
  float sKnow = mix(bc + bf * bead * 0.55, s, step(aSeed.y, 0.25));
  // LENS: the bead stream fans into a spectrum and gathers again
  float lf = clamp((s - ${PH.know}) / (${PH.lens} - ${PH.know}), 0.0, 1.0), fan = sin(lf * 3.14159);
  vec2 oLens = vec2(cos(ang), sin(ang)) * (0.03 + 0.15 * fan * (0.3 + 0.7 * fract(aSeed.w * 7.0)));
  // ACTION: a tight double helix, fast
  float strand = step(0.5, aSeed.w) * 3.14159, hk = s * 260.0 - uT * 5.0;
  vec2 oAct = vec2(cos(hk + strand), sin(hk + strand)) * 0.035 + disk * 0.008;
  // HEAD: a hollow shell opening around the tail tip (two jaws)
  float hf = clamp((s - ${PH.act}) / (1.0 - ${PH.act}), 0.0, 1.0);
  float jaw = 0.035 + 0.135 * sin(hf * 2.4) + 0.02 * sin(uT * 2.0) * hf;
  vec2 jd = vec2(cos(ang), sin(ang)); jd.y = sign(jd.y) * max(abs(jd.y), 0.28);
  vec2 oHead = normalize(jd) * jaw * (0.85 + 0.15 * rr);
  vec2 oTip = disk * 0.018;
  vec2 oGate = disk * 0.02;
  float wsum = wRaw + wStr + wGate + wKnow + wLens + wAct + wHead + wTip + 1e-4;
  vec2 off = (oRaw * wRaw + oStr * wStr + oGate * wGate + oKnow * wKnow + oLens * wLens + oAct * wAct + oHead * wHead + oTip * wTip) / wsum;
  float sPos = mix(s, sq, wStr * 0.85); sPos = mix(sPos, sKnow, wKnow);
  // survival: most raw items are set aside before they become a signal; refused weaves are thrown off at the gate
  float alive = 1.0, drawA = fract(aSeed.w * 13.37 + aSeed.x * 7.1);
  float drop = step(uKeep, drawA) * sst(${PH.raw} - 0.03, ${PH.raw} + 0.03, s);                    // set aside by the Scout
  float refused = step(drawA, uKeep * uRefuse) * sst(${PH.struct} + 0.01, ${PH.gate}, s);        // refused at the gate
  float held = step(uKeep * uRefuse, drawA) * step(drawA, uKeep * (uRefuse + uHold)) * sst(${PH.gate}, ${PH.gate} + 0.02, s);
  float eject = 0.0;
  if (drop > 0.0) { eject = sst(${PH.raw} - 0.03, ${PH.raw} + 0.09, s); off = oRaw * (1.0 + 2.2 * eject); alive = 1.0 - eject; sPos = s; }
  if (refused > 0.0) { eject = sst(${PH.struct} + 0.01, ${PH.gate} + 0.05, s); off = vec2(cos(ang), sin(ang)) * (0.02 + 0.42 * eject); alive = 1.0 - sst(0.55, 1.0, eject); sPos = ${PH.gate} - 0.012 - 0.07 * eject; }
  if (held > 0.0) { eject = sst(${PH.gate}, ${PH.gate} + 0.08, s); off = vec2(cos(ang), -abs(sin(ang))) * (0.02 + 0.3 * eject); alive = 1.0 - eject; sPos = ${PH.gate}; }
  if (drop > 0.0 && s > ${PH.raw} + 0.09) alive = 0.0;
  if (refused > 0.0 && s > ${PH.gate} + 0.05) alive = 0.0;
  if (held > 0.0 && s > ${PH.gate} + 0.08) alive = 0.0;
  float th = TAU * sPos;
  vec3 c = vec3(cos(th), sin(th), 0.0), up = vec3(0.0, 0.0, 1.0);
  vec3 p = c * (1.0 + off.x) + up * off.y;
  gl_Position = uVP * uL[lv] * vec4(p, 1.0);
  // colour
  float cls = fract(aSeed.y * 31.7);
  vec3 cRaw = cls < uMix.x ? vec3(0.55, 0.95, 0.95) : cls < uMix.y ? vec3(0.95, 0.6, 0.95) : cls < uMix.z ? vec3(0.95, 0.75, 0.4) : cls < uMix.w ? vec3(1.0, 0.45, 0.35) : vec3(0.45, 0.48, 0.58);
  cRaw *= 0.75 + 0.6 * fract(aSeed.z * 17.0);
  vec3 cStr = vec3(0.30, 0.86, 1.0), cGate = vec3(1.0, 0.97, 0.9), cKnow = vec3(1.0, 0.78, 0.32), cAct = vec3(1.0, 0.96, 0.82), cHead = vec3(0.62, 1.0, 0.5);
  vec3 cLens = mix(cKnow, hue(fract(aSeed.w * 7.0) * 0.8), fan);
  vec3 col = (cRaw * (wRaw + wTip) + cStr * wStr + cGate * wGate * 1.6 + cKnow * wKnow + cLens * wLens * 1.2 + cAct * wAct * 1.3 + mix(cAct, cHead, hf) * wHead) / wsum;
  if (refused > 0.0) col = mix(col, vec3(1.0, 0.2, 0.14), sst(0.0, 0.3, eject)) * 1.5;
  if (held > 0.0) col = vec3(0.9, 0.1, 0.35) * 1.5;
  if (drop > 0.0) col *= 0.6;
  float thread = step(aSeed.y, 0.25) * wKnow;                       // the chain between beads is thin and dim
  float bright = (0.62 + 0.55 * wAct + 0.35 * wHead + 0.3 * wGate + 0.22 * wKnow + 0.1 * wStr - 0.2 * thread) * alive;
  float lvDim = lv == 0 ? 1.0 : (lv == 1 ? 1.25 : 1.4);
  vCol = vec4(col * bright * lvDim, 1.0);
  float size = (0.058 + 0.02 * wRaw + 0.03 * wKnow * pearl + 0.012 * wHead - 0.012 * wAct) * (lv == 0 ? 1.0 : (lv == 1 ? ${CHILD} * 1.9 : ${CHILD * CHILD} * 3.4));
  gl_PointSize = clamp(uPx * size / gl_Position.w, 1.2, 26.0) * step(0.001, alive);
}`;
  const FS = `#version 300 es
precision highp float; in vec4 vCol; out vec4 o;
void main() { vec2 d = gl_PointCoord * 2.0 - 1.0; float r = dot(d, d); if (r > 1.0) discard; float a = exp(-r * 4.5) + 0.35 * exp(-r * 22.0); o = vec4(vCol.rgb * a, 0.0); }`;

  let cv = null, gl = null, prog = null, U = {}, count = 0, t0 = performance.now(), L = [mat.ident(), mat.ident(), mat.ident()], data = null, on = true;
  const O = window.GobblerOuroboros = { ready: false, PH, STATIONS, RADIUS, error: null, frames: 0,
    opts: { intensity: 1, speed: 1, levels: 3 } };

  function scale(s) { const m = mat.ident(); m[0] = m[5] = m[10] = s; return m; }
  function levelMatrices(t) {
    // level 0: a ring about the gyroscope's centre, tilted like a planet's ring, precessing slowly
    const tilt = 0.12 + 0.04 * Math.sin(t * 0.11), prec = 0.0;
    let m = mat.trans(S.CENTER);
    m = mat.mul(m, mat.rot([0, 1, 0], prec));
    m = mat.mul(m, mat.rot([1, 0, 0], -Math.PI / 2 + tilt));
    m = mat.mul(m, mat.rot([0, 0, 1], t * 0.012 + (O.opts.turn || 0)));
    L[0] = mat.mul(m, scale(RADIUS));
    // each child sits at its parent's bite (local 1, 0, 0), turned out of the parent's plane and spinning the other way
    for (let k = 1; k < 3; k++) {
      let c = mat.mul(L[k - 1], mat.trans([1, 0, 0]));
      c = mat.mul(c, mat.rot([0, 1, 0], 1.15));
      c = mat.mul(c, mat.rot([0, 0, 1], -t * (0.08 + 0.05 * k) + k));
      L[k] = mat.mul(c, scale(CHILD));
    }
    return L;
  }
  O.stationPoint = (s, level = 0, lift = 0) => {
    const th = Math.PI * 2 * s, p = [Math.cos(th) * (1 + lift), Math.sin(th) * (1 + lift), 0];
    const w = mat.apply(L[level], p); return S.worldPoint ? S.worldPoint(w.slice(0, 3)).slice(0, 3) : w.slice(0, 3);
  };

  function build() {
    const n = N0, total = n + HOOPS, seed = new Float32Array(total * 4), kind = new Float32Array(total * 2);
    let r = 0x2545f491; const rnd = () => { r ^= r << 13; r >>>= 0; r ^= r >>> 17; r ^= r << 5; r >>>= 0; return r / 4294967296; };
    for (let i = 0; i < n; i++) {
      seed.set([rnd(), rnd(), rnd(), rnd()], i * 4);
      const u = i / n; kind[i * 2] = u < LEVELS[0] ? 0 : (u < LEVELS[0] + LEVELS[1] ? 1 : 2);
    }
    for (let j = 0; j < HOOPS; j++) {
      const i = n + j, lens = j >= HOOPS / 2;
      seed.set([rnd(), rnd(), (j % (HOOPS / 2)) / (HOOPS / 2), lens ? 0.2 : 0.085], i * 4);
      kind[i * 2] = 3; kind[i * 2 + 1] = lens ? 0.75 : 0.478;
    }
    count = total;
    const vao = gl.createVertexArray(); gl.bindVertexArray(vao);
    for (const [loc, arr, sz] of [[0, seed, 4], [1, kind, 2]]) { const b = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferData(gl.ARRAY_BUFFER, arr, gl.STATIC_DRAW); gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, sz, gl.FLOAT, false, 0, 0); }
    return vao;
  }
  function compile(type, src) { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw Error('ouro shader: ' + gl.getShaderInfoLog(s)); return s; }

  O.start = async (host, { before, dataUrl = 'data.json' } = {}) => {
    try {
      data = O.data = await fetch(dataUrl).then((r) => r.json());
      cv = document.createElement('canvas'); cv.id = 'ouro-canvas';
      if (before) host.insertBefore(cv, before); else host.appendChild(cv);
      gl = cv.getContext('webgl2', { alpha: true, premultipliedAlpha: true, antialias: false, depth: true });
      if (!gl) throw Error('no WebGL2 for the Ouroboros layer');
      prog = gl.createProgram(); gl.attachShader(prog, compile(gl.VERTEX_SHADER, VS)); gl.attachShader(prog, compile(gl.FRAGMENT_SHADER, FS));
      gl.linkProgram(prog); if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw Error('ouro link: ' + gl.getProgramInfoLog(prog));
      for (const k of ['uVP', 'uL', 'uT', 'uPx', 'uRefuse', 'uKeep', 'uPulse', 'uHold', 'uMix']) U[k] = gl.getUniformLocation(prog, k);
      O.vao = build(); O.ready = true; requestAnimationFrame(frame);
      window.dispatchEvent(new CustomEvent('gobbler:ouro-ready'));
    } catch (e) { O.error = String(e && e.message || e); console.warn('[ouroboros]', O.error); }
    return O;
  };
  O.toggle = (v) => { on = v === undefined ? !on : !!v; if (cv) cv.style.display = on ? '' : 'none'; document.body.classList.toggle('ouro-off', !on); };
  O.isOn = () => on;

  let pulse = 0, lastCommit = 0;
  function frame(now) {
    requestAnimationFrame(frame);
    if (!on || !S.cam || !S.canvas) return;
    const ref = S.canvas, dpr = Math.min(2, window.devicePixelRatio || 1), w = Math.round(ref.clientWidth * dpr), h = Math.round(ref.clientHeight * dpr);
    if (!w || !h) return;
    if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h; }
    const t = (now - t0) / 1000 * O.opts.speed;
    levelMatrices(t);
    const world = S.worldMatrix ? S.worldMatrix() : mat.ident(), vp = mat.mul(S.cam.vp, world);
    // live fractions from the swarm's own counters: refused share of verdicts, held share (Chaos only)
    const k = S.kpi, C = M.C, hl = S.hist && S.hist[S.hist.length - 1];
    let refuse = data.cycle.refused / data.cycle.verdicts, hold = 0;
    if (hl) { const c = hl.c, v = c[C.PASS] + c[C.REFUSED]; if (v > 200) refuse = c[C.REFUSED] / v; if (c[C.PASS] > 200) hold = c[C.HOLD] / c[C.PASS]; }
    if (k && k.commits !== lastCommit) { pulse = 1; lastCommit = k.commits; } pulse *= 0.93;
    const rc = data.cycle.raw_by_class, tot = data.cycle.raw_items, cum = []; let a = 0;
    for (const key of ['x3d', 'adjacent', 'x3d-video-net', 'amd-x3d']) { a += (rc[key] || 0) / tot; cum.push(a); }
    gl.viewport(0, 0, w, h); gl.clearColor(0, 0, 0, 0); gl.depthMask(true); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    if (O.pre) O.pre(gl, { vp, L, t, w, h, pulse });
    gl.depthMask(false);
    gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE);
    gl.useProgram(prog); gl.bindVertexArray(O.vao);
    gl.uniformMatrix4fv(U.uVP, false, vp);
    const flat = new Float32Array(48); L.forEach((m, i) => flat.set(m, i * 16)); gl.uniformMatrix4fv(U.uL, false, flat);
    gl.uniform1f(U.uT, t); gl.uniform1f(U.uPx, h * O.opts.intensity);
    gl.uniform1f(U.uRefuse, Math.min(0.9, refuse)); gl.uniform1f(U.uHold, Math.min(0.5, hold)); gl.uniform1f(U.uKeep, 0.5); gl.uniform1f(U.uPulse, 0.4 + pulse);
    gl.uniform4f(U.uMix, cum[0], cum[1], cum[2], cum[3]);
    gl.drawArrays(gl.POINTS, 0, count);
    if (O.extra) O.extra(gl, { vp, L, t, w, h, pulse });      // v5: the Gobbler and the lanes draw on the same canvas
    O.frames++; O.live = { refuse, hold };
  }
})();

/* ==== ouro/ouro-hud.js (x3d.demo gobbler-gyroscope-webgpu v6, edited for v7) ==== */
/* Gobbler Gyroscope v4: the Ouroboros panel and the labels on the serpent.
   Live numbers are the swarm's own counters. Numbers marked ≈ are a live counter times a ratio from the recorded day
   (ouro/data.json: x3d.gobbler flyte/runs/sim-2026-11-18-r5). Loom counts, the frontier list, the render facts and the
   "eating now" lines are records read at build time, each with its source in data.json. */
(() => {
  'use strict';
  const S = window.GobblerSwarm, M = window.GobblerSwarmModel, O = window.GobblerOuroboros, C = M.C;
  const nf = (x) => x >= 1e7 ? (x / 1e6).toFixed(1) + 'M' : Math.round(x).toLocaleString('en-US');
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const I = {   // 24 x 24 stroke icons, drawn here
    raw: 'M4 7c2-2 3 2 5 0s3-2 5 0 3 2 6 0M3 13c3 2 4-3 7-1s4 3 6 0 3-1 5 1M5 18c2-1 4 2 6 0s4-2 8 1',
    struct: 'M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z',
    assay: 'M12 4v16M5 8h14M5 8l-3 6h6zM19 8l-3 6h6zM8 20h8',
    know: 'M6 6a2 2 0 1 0 0-.01M18 7a2 2 0 1 0 0-.01M12 17a2.4 2.4 0 1 0 0-.01M7.5 7.5l3.3 7.6M16.5 8.6l-3.4 6.6M8 6.3l8 .5',
    sciviz: 'M12 3l8 4.5v9L12 21l-8-4.5v-9zM12 3v18M4 7.5l8 4.5 8-4.5',
    act: 'M5 12h11M12 7l5 5-5 5M20 5v14',
    bite: 'M12 4a8 8 0 1 0 8 8M20 12l-3.5-1.5M20 12l-1.5 3.5M12 4l1 3.5M12 4l-3 2.2',
  };
  const svg = (k) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="${I[k]}"/></svg>`;
  const COL = { raw: '#9aa3b8', struct: '#57dbf5', assay: '#fff4dc', know: '#ffc752', sciviz: '#c9a6ff', act: '#fff0c8', bite: '#9ef275' };
  const CHECK_NAME = { 'T1 score_tuple': 'score is a tuple', 'T2 canary': 'canary', 'T3 state_of_record': 'state of record', 'T6 pin_age': 'pin age', 'T7 egress': 'egress',
    'T8 grader_opacity': 'grader opacity', 'T10 provenance': 'provenance', 'T11 context_budget': 'context budget', 'T13 retry_cap': 'retry cap' };

  let el = null, labels = null, lab = {}, D = null, lastUI = 0, pulseI = 0, lastPulse = 0, thumbI = 0;

  let isSolo = false;
  function mount(host, { solo } = {}) {
    isSolo = !!solo;
    if (el || !O.data) return; D = O.data;
    const cy = D.cycle, lc = D.loom.counts, sv = D.sciviz, r2r = D.loom.r2r;
    el = document.createElement('aside'); el.id = 'ouro-lab'; el.className = 'ouro-lab' + (solo ? ' solo' : '');
    el.innerHTML = `
<header><span class="ouro-glyph">${svg('bite')}</span><div><b>Ouroboros</b> <span>the Gobbler eats its own tail</span></div><button id="ou-min" title="Fold (O hides the serpent)">–</button></header>
<div class="ou-body">
<p class="ou-lede">Read the serpent tail to head: raw sweep, typed records, the Assayer's gate, admitted knowledge, the Blender sci-viz lens, actions. The head closes on the tail: what the Gobbler ships is what it reads next.</p>
<div class="ou-turn"><b id="ou-turn">–</b><span>turns of the loop per replica so far · fleet graph time <i id="ou-clock">–</i></span></div>
<div class="ou-ladder" id="ou-ladder"></div>
<p class="ou-proof">Already true in the record: the Scout's largest source is the Loom's own commit log, <b>${nf(cy.raw_by_source['loom-commits'])} of ${nf(cy.raw_items)}</b> raw items in the recorded day, and <b>${cy.foldbacks} of ${cy.commits}</b> admitted entries drafted a fold-back (${Object.entries(cy.foldback_targets).map(([k, v]) => `${v} to ${esc(k)}`).join(', ')}).</p>

<h4><span class="ic" style="color:${COL.assay}">${svg('assay')}</span>Assayer <small>${D.assayer.checks_live} checks live from ${D.assayer.theses_total} theses · ${esc(D.assayer.atlas.split(' (')[0])}</small></h4>
<div class="ou-checks" id="ou-checks"></div>
<p class="ou-note">Not tested yet: ${D.assayer.not_tested.map(esc).join('; ')}. Stop-the-line in the record: ${D.assayer.stops}.</p>

<h4><span class="ic" style="color:${COL.sciviz}">${svg('sciviz')}</span>Blender sci-viz agent <small class="ou-staged">staged, not yet an organ</small></h4>
<div class="ou-sciviz"><div class="ou-thumbs">${['glass-hero', 'glass-heart', 'glass-low', 'glass-wide'].map((n) => `<img src="gobbler/thumbs/${n}.webp" alt="Cycles still ${n}" width="64" height="64" loading="lazy">`).join('')}</div>
<p>What the lens has rendered so far, by hand: <b>${sv.stills}</b> Cycles stills (${sv.still_samples} samples) and a <b>${sv.spin_frames}</b>-frame turntable of the glass Gobbler in Blender ${esc(sv.blender)} through ${esc(sv.addon)}; light baked onto <b>${nf(sv.baked_faces)}</b> faces of the X3D. As an organ it would sit after the Keeper: admitted knowledge in, validated pictures out, each with a receipt.</p></div>

<h4><span class="ic" style="color:${COL.know}">${svg('know')}</span>The Loom, its memory <small>counted at x3d.loom ${esc(D.loom.head)}</small></h4>
<div class="ou-loom"><div><b>${lc.laws}</b><span>laws</span></div><div><b>${lc.failure_modes}</b><span>failure modes</span></div><div><b>${lc.theses}</b><span>theses</span></div><div><b>${r2r.candidate_rules}</b><span>rules from receipts</span></div></div>
<p class="ou-note">Receipt-to-rule engine: ${r2r.candidate_rules} candidate rules from failure receipts, ${r2r.confirmed} Confirmed, ${r2r.audit_predictions_right} audit predictions right and ${r2r.audit_wrong} wrong; put back to the Blender add-on, ${r2r.closed_on_addon_2_7_4} closed and ${r2r.still_live} still live on 2.7.4. That is one full turn of the loop, already run.</p>

<h4><span class="ic" style="color:${COL.raw}">${svg('raw')}</span>Eating now <small>newest work on ${Object.keys(D.sources.heads).length} public repos since ${esc(D.pulse_since)}</small></h4>
<div class="ou-pulse" id="ou-pulse"></div>

<h4><span class="ic" style="color:${COL.act}">${svg('act')}</span>Next on the frontier board <small>judged ranks, Suspected: read as a tier</small></h4>
<ol class="ou-front">${D.frontiers.slice(0, 5).map((f) => `<li>${esc(f.title)}</li>`).join('')}</ol>
<p class="ou-foot">Sources: ${esc(D.sources.tape)} (${nf(D.sources.tape_rows)} rows, ${esc(D.sources.note)}). ≈ marks a live counter times a recorded ratio. Particle density on the serpent is a picture; the counts are these numbers.</p>
</div>`;
    host.appendChild(el);
    el.querySelector('#ou-min').onclick = () => el.classList.toggle('folded');
    labels = document.createElement('div'); labels.className = 'ouro-labels'; host.appendChild(labels);
    for (const st of O.STATIONS) {
      const d = document.createElement('div'); d.className = 'ol ol-' + st.k; d.style.setProperty('--c', COL[st.k]);
      d.innerHTML = `<i>${svg(st.k)}</i><div><b>${st.name}</b><span data-v>${st.sub}</span></div>` + (st.k === 'sciviz' ? '<img alt="" width="34" height="34">' : '');
      labels.appendChild(d); lab[st.k] = d;
    }
    window.addEventListener('keydown', (e) => { if ((e.key === 'o' || e.key === 'O') && !/input|textarea|select/i.test(e.target.tagName)) { O.toggle(); labels.style.display = O.isOn() ? '' : 'none'; } });
    requestAnimationFrame(loop);
  }

  function ladderRow(k, name, val, note, approx) {
    return `<div class="lr" style="--c:${COL[k]}"><i>${svg(k)}</i><em>${name}</em><b>${approx ? '≈' : ''}${val}</b><small>${note}</small></div>`;
  }
  function update(now) {
    const h = S.hist && S.hist[S.hist.length - 1]; if (!h) return;
    const c = h.c, cy = D.cycle, cycles = c[C.CYCLES], commits = c[C.COMMIT], rawPer = cy.raw_items / cy.cycles, nsPer = cy.namesakes_set_aside / cy.cycles;
    const raw = cycles * rawPer, weaves = c[C.HAIKU] + c[C.PROC];
    const tg = cy.foldback_targets, tsum = Object.values(tg).reduce((a, b) => a + b, 0);
    el.querySelector('#ou-ladder').innerHTML =
      ladderRow('raw', 'Raw items swept', nf(raw), `${rawPer.toFixed(1)} per cycle in the record`, true) +
      ladderRow('struct', 'Signals kept', nf(c[C.SIGNAL]), `1 per cycle at most; ${(100 * c[C.SIGNAL] / Math.max(1, raw)).toFixed(1)}% of raw`) +
      ladderRow('struct', 'Weaves written', nf(weaves), `typed X3D fragments (${nf(c[C.PROC])} procedural)`) +
      ladderRow('assay', 'Refused at the gate', nf(c[C.REFUSED]), `${(100 * c[C.REFUSED] / Math.max(1, c[C.PASS] + c[C.REFUSED])).toFixed(1)}% of verdicts, back to weave`) +
      ladderRow('know', 'Admitted to the world', nf(commits), 'entries on the hash chain') +
      ladderRow('act', 'Fold-back drafts', nf(commits), `${Object.entries(tg).map(([k, v]) => `${nf(commits * v / tsum)} ${k.replace('x3d.', '')}`).join(' · ')}`, true) +
      ladderRow('bite', 'Fed back as raw', nf(commits), 'each draft is a commit the Scout sweeps next', true);
    el.querySelector('#ou-turn').textContent = (cycles / Math.max(1, S.n)).toFixed(2);
    const sim = (S.ticks || 0) / M.TICK_HZ * ((M.CRON_MIN * 60) / (403 / M.TICK_HZ)), dd = Math.floor(sim / 86400) + 1, hh = Math.floor(sim % 86400 / 3600), mm = Math.floor(sim / 60) % 60;
    el.querySelector('#ou-clock').textContent = `Day ${dd} · ${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
    // Assayer: each check runs by the recorded rule (every cycle, every admitted turn, or once a day)
    const rule = (name) => { const n = D.assayer.checks[name].pass; return n === cy.cycles ? cycles : n === cy.commits ? commits : Math.max(1, dd); };
    el.querySelector('#ou-checks').innerHTML = Object.keys(D.assayer.checks).sort((a, b) => parseInt(a.slice(1)) - parseInt(b.slice(1))).map((name) =>
      `<div class="ck"><u></u><b>${name.split(' ')[0]}</b><em>${CHECK_NAME[name] || name}</em><span>≈${nf(rule(name))} pass</span></div>`).join('');
    // labels on the serpent
    const set = (k, v) => { const e = lab[k] && lab[k].querySelector('[data-v]'); if (e) e.textContent = v; };
    set('raw', `≈${nf(raw)} items swept`); set('struct', `${nf(weaves)} weaves`); set('assay', `${nf(c[C.REFUSED])} refused · ${D.assayer.checks_live} checks`);
    set('know', `${nf(commits)} admitted`); set('sciviz', 'staged · knowledge to pictures'); set('act', `≈${nf(commits)} drafts`); set('bite', `turn ${(cycles / Math.max(1, S.n)).toFixed(2)}`);
    if (now - lastPulse > 1500) {
      lastPulse = now; const p = D.pulse[pulseI++ % D.pulse.length], box = el.querySelector('#ou-pulse');
      const row = document.createElement('div'); row.innerHTML = `<u>${esc(p.repo.replace('x3d.', '').replace('x3d-', ''))}</u><time>${esc(p.date.slice(5))}</time><em>${esc(p.subject)}</em>`;
      box.prepend(row); while (box.children.length > 5) box.lastChild.remove();
      const img = lab.sciviz && lab.sciviz.querySelector('img'); if (img) img.src = `gobbler/thumbs/${['glass-hero', 'glass-heart', 'glass-low', 'glass-wide'][thumbI++ % 4]}.webp`;
    }
  }
  function place() {
    if (!S.cam || !O.ready) return;
    const W = S.canvas.clientWidth, H = S.canvas.clientHeight;
    for (const st of O.STATIONS) {
      const d = lab[st.k], p = S.project(O.stationPoint(st.s, 0, 0)), q = S.project(O.stationPoint(st.s, 0, 0.16));
      if (!p || !q || q[0] < -60 || q[0] > W + 60 || q[1] < -30 || q[1] > H + 30) { d.style.opacity = 0; continue; }
      // push the label outward from the ring on screen
      const dx = q[0] - p[0], dy = q[1] - p[1], l = Math.hypot(dx, dy) || 1, x = p[0] + dx / l * 46; let y = p[1] + dy / l * 30;
      // keep labels clear of the side panels when those are showing
      const lw = d.offsetWidth || 150, lo = (W > 1180 && el.offsetParent ? el.offsetWidth + 34 : 8), hi = W - (W > 900 ? 392 : 8), leftSide = dx < 0;
      let lx = leftSide ? x - lw : x; lx = Math.max(lo, Math.min(hi - lw, lx));
      const yMax = H - (isSolo ? 176 : 292); if (W > 760 && y > yMax) y = yMax;   // stay above the pipeline rail
      d.style.opacity = 1; d.style.transform = `translate(${lx.toFixed(1)}px, ${y.toFixed(1)}px) translate(0, -50%)`;
      d.classList.toggle('left', leftSide);
    }
  }
  function loop(now) {
    requestAnimationFrame(loop);
    if (!el) return;
    place();
    if (now - lastUI > 400) { lastUI = now; update(now); }
  }
  window.GobblerOuroborosHUD = { mount };
})();

/* ==== ouro/v5.js (x3d.demo gobbler-gyroscope-webgpu v6, edited for v7) ==== */
/* Gobbler Gyroscope v5: the Gobbler returns, and the picture carries more.
   Three additions on top of the v4 serpent, all drawn on the serpent's own WebGL2 canvas (GobblerOuroboros.extra):
     1. THE GOBBLER. The serpent's head is the bird itself: the glass mascot's own X3D faces drawn as additive glass
        (brighter at grazing angles), with point shells for its gems, heart and eyes (ouro/gobbler.bin, built by
        source/gobbler_points.py). Its head sits on the ring where the head bites the tail;
        its fan is the frontier board, one feather and one gem per frontier.
     2. THE LANES. Every organ, eye and bridge the owner named on 25 Nov 2026, plus the ones already in the repos, is a
        small moon outside the serpent at the place where it feeds in, with a stream of particles running inward.
        Colour and stream density are the lane's GRADE: live, built, touched, planned, envisioned. A grade is a claim
        about the repos, and each one names its evidence in ouro/data.json (the build fails if a path is missing).
     3. THE BOARD. A panel that lists every lane with its grade, its frontier-board rank and one fact, a fact strip
        with the Loom's counts, and per-repo commit sparklines.
   Stream density is a picture of the grade, not a measured flow: no lane has a live counter except the three marked
   live, whose numbers are on the Ouroboros panel. */
(() => {
  'use strict';
  const S = window.GobblerSwarm, O = window.GobblerOuroboros, mat = S.mat;
  const GRADES = ['live', 'built', 'touched', 'planned', 'envisioned'];
  const GCOL = { live: '#9ef275', built: '#57dbf5', touched: '#ffc24d', planned: '#c9a6ff', envisioned: '#8a93a8' };
  const GRGB = { live: [0.62, 0.95, 0.46], built: [0.34, 0.86, 0.96], touched: [1.0, 0.76, 0.3], planned: [0.79, 0.65, 1.0], envisioned: [0.5, 0.55, 0.68] };
  const GTEXT = { live: 'runs inside the recorded Gobbler graph', built: 'code and receipts in a public repo', touched: 'first evidence only',
    planned: 'on the frontier board, first step written, not started', envisioned: 'the owner\'s vision of 25 Nov 2026, not started' };
  const STREAM_N = { live: 520, built: 340, touched: 190, planned: 100, envisioned: 54 }, MOON_N = 90;
  const GROUPS = [['bridge', 'Bridges and data', 'feed the raw tail'], ['structure', 'Structure', 'make it typed'], ['gate', 'The gate', 'weigh it'],
    ['memory', 'Memory', 'keep it'], ['eyes', 'Eyes', 'see it'], ['hands', 'Hands', 'act on it']];
  const RM = 1.23, BIRD_SCALE = 0.056, HEAD = [0, 7.15, 3.0], BIRD_S = 0.992;
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const nf = (x) => Math.round(x).toLocaleString('en-US');

  O.opts.turn = 0;         // v6: v4's own arrangement (thin knowledge beads in front of the wheels, the raw cloud behind); the bird stands at the bite on the far right, seen from behind its fan
  const V5 = window.GobblerV5 = { ready: false, error: null, GRADES, GCOL, opts: { bird: true, lanes: true }, birdMatrix: null };
  let D = null, birdBuf = null, birdN = 0, birdTri = 0, progT = null, UT = {}, progB = null, progL = null, vaoB = null, vaoL = null, laneCount = 0, UB = {}, UL = {}, Mb = [mat.ident(), mat.ident()];

  const VSB = `#version 300 es
precision highp float;
layout(location=0) in vec4 aPos;    // bird units * 2000, w = part
layout(location=1) in vec4 aCol;    // rgb, a = seed
layout(location=2) in vec4 aNrm;    // face normal (triangles), 0 for points
uniform mat4 uVP, uMs[2]; uniform float uT, uPx, uPulse, uTri; uniform vec3 uEye;
#define uM uMs[gl_InstanceID]
#define uSize (gl_InstanceID == 0 ? 1.0 : 0.55)
out vec4 vCol;
void main() {
  vec3 p = aPos.xyz / 2000.0; int part = int(aPos.w + 0.5); float sd = aCol.a;
  // the fan breathes: feathers lean a little about the fan's root
  if (part >= 2 && part <= 4) { vec3 c = vec3(0.0, 3.5, -1.5); vec3 d = p - c; float a = 0.035 * sin(uT * 0.7 + d.x * 0.25); p = c + vec3(d.x, d.y * cos(a) - d.z * sin(a), d.y * sin(a) + d.z * cos(a)); }
  if (part == 5) p = vec3(0.0, 3.3, 0.1) + (p - vec3(0.0, 3.3, 0.1)) * (1.0 + 0.25 * uPulse);     // the heart beats on each admission
  gl_Position = uVP * uM * vec4(p, 1.0);
  float tw = 0.75 + 0.25 * sin(uT * (1.5 + 3.0 * sd) + sd * 40.0);
  vec3 col = aCol.rgb; col = mix(col, vec3(dot(col, vec3(0.33))), -0.3);        // a touch more saturation for additive light
  float b;
  if (uTri > 0.5) {           // glass: dim face-on, bright at grazing angles, so the form reads through the additive light
    vec3 wp = (uM * vec4(p, 1.0)).xyz, wn = normalize(mat3(uM) * aNrm.xyz), v = normalize(uEye - wp);
    if (dot(wn, v) < 0.0) wn = -wn; float rim = pow(1.0 - abs(dot(wn, v)), 2.0);
    b = (part == 0 ? 0.12 : part == 1 ? 0.6 : part == 2 ? 0.3 : part == 3 ? 0.3 : 0.12) * (0.45 + 1.6 * rim);
    vec3 l = normalize(vec3(0.35, 0.85, 0.45)); float key = max(dot(wn, l), 0.0), spec = pow(max(dot(reflect(-l, wn), v), 0.0), 26.0);
    vec3 film = 0.5 + 0.5 * cos(6.2831853 * (vec3(0.0, 0.33, 0.67) + rim * 1.1 + p.y * 0.05 + uT * 0.03));   // thin-film colour at grazing angles
    float flow = part == 2 ? 0.35 * pow(0.5 + 0.5 * sin(uT * 1.6 - length(p.xy) * 0.9), 6.0) : 0.0;              // light climbs the fan's feathers
    vCol = vec4(col * (0.22 + 0.72 * key + flow) + film * rim * 0.6 + vec3(1.0, 0.95, 0.85) * spec * 0.7, 0.96);
  } else {
    b = part == 4 ? 1.1 * tw : part == 5 ? 0.8 + uPulse : part == 1 ? 1.2 : 0.5 * tw;
    vCol = vec4(col * b, 0.0);
  }
  float size = (part == 4 ? 0.095 : part == 3 ? 0.06 : part == 1 ? 0.07 : part == 5 ? 0.08 : 0.048) * uSize;
  gl_PointSize = clamp(uPx * size / gl_Position.w, 1.0, 22.0);
}`;
  const VSL = `#version 300 es
precision highp float;
layout(location=0) in vec4 aLane;   // s, grade index, lift sign, kind (0 moon, 1 stream, 2 halo)
layout(location=1) in vec4 aSeed;
uniform mat4 uVP, uL0; uniform float uT, uPx; uniform vec3 uG[5];
out vec4 vCol;
void main() {
  float th = 6.2831853 * aLane.x; int g = int(aLane.y + 0.5); int kind = int(aLane.w + 0.5);
  vec3 rad = vec3(cos(th), sin(th), 0.0), tan = vec3(-sin(th), cos(th), 0.0), up = vec3(0.0, 0.0, 1.0);
  vec3 moon = rad * ${RM.toFixed(2)} + up * 0.085 * aLane.z;
  vec3 p; float bright = 1.0, size = 0.05;
  float gs = g == 0 ? 1.0 : g == 1 ? 0.62 : g == 2 ? 0.4 : g == 3 ? 0.26 : 0.16;       // stream speed and strength by grade
  if (kind == 0) {            // the moon: a small shell
    float z = aSeed.x * 2.0 - 1.0, a = aSeed.y * 6.2831853 + uT * 0.4, r = sqrt(max(0.0, 1.0 - z * z));
    p = moon + (rad * (r * cos(a)) + tan * (r * sin(a)) + up * z) * 0.034;
    bright = g == 4 ? 0.45 : 1.0; size = 0.04;
  } else if (kind == 2) {     // its halo
    p = moon; bright = g == 4 ? 0.3 : 0.7 + 0.2 * sin(uT * 2.0 + aLane.x * 60.0); size = 0.3;
  } else {                    // the stream: moon to the serpent's body
    float u = fract(aSeed.x + uT * (0.05 + 0.22 * gs) * (0.7 + 0.6 * aSeed.y));
    float e = u * u * (3.0 - 2.0 * u);
    vec3 end = rad * 1.05;
    p = mix(moon, end, e);
    float w = sin(u * 3.14159) * 0.03; float a = aSeed.z * 6.2831853 + u * 9.0;
    p += (tan * cos(a) + up * sin(a)) * w;
    bright = (0.45 + 0.9 * gs) * smoothstep(0.0, 0.08, u) * smoothstep(1.0, 0.85, u);
    if (g >= 3) bright *= step(0.5, fract(u * (g == 4 ? 7.0 : 11.0)));                  // not started: a dashed line
    size = 0.038 + 0.022 * gs;
  }
  gl_Position = uVP * uL0 * vec4(p, 1.0);
  vCol = vec4(uG[g] * bright, kind == 2 ? 1.0 : 0.0);
  gl_PointSize = clamp(uPx * size / gl_Position.w, 1.0, 64.0);
}`;
  const FS = `#version 300 es
precision highp float; in vec4 vCol; out vec4 o;
void main() { vec2 d = gl_PointCoord * 2.0 - 1.0; float r = dot(d, d); if (r > 1.0) discard;
  float a = vCol.a > 0.5 ? 0.22 * exp(-r * 3.0) + 0.5 * exp(-r * 60.0) : exp(-r * 4.5) + 0.35 * exp(-r * 22.0); o = vec4(vCol.rgb * a, 0.0); }`;
  const FST = `#version 300 es
precision highp float; in vec4 vCol; out vec4 o; void main() { o = vec4(vCol.rgb, vCol.a); }`;

  function program(gl, vs, fs, names) {
    const mk = (t, s) => { const sh = gl.createShader(t); gl.shaderSource(sh, s); gl.compileShader(sh); if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) throw Error('v5 shader: ' + gl.getShaderInfoLog(sh)); return sh; };
    const p = gl.createProgram(); gl.attachShader(p, mk(gl.VERTEX_SHADER, vs)); gl.attachShader(p, mk(gl.FRAGMENT_SHADER, fs)); gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw Error('v5 link: ' + gl.getProgramInfoLog(p));
    const U = {}; for (const n of names) U[n] = gl.getUniformLocation(p, n); return [p, U];
  }
  function initGL(gl) {
    const BU = ['uVP', 'uMs', 'uT', 'uPx', 'uPulse', 'uTri', 'uEye'];
    [progB, UB] = program(gl, VSB, FS, BU); [progT, UT] = program(gl, VSB, FST, BU);
    [progL, UL] = program(gl, VSL, FS, ['uVP', 'uL0', 'uT', 'uPx', 'uG']);
    vaoB = gl.createVertexArray(); gl.bindVertexArray(vaoB);
    const b = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferData(gl.ARRAY_BUFFER, birdBuf, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 4, gl.SHORT, false, 16, 0);
    gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 4, gl.UNSIGNED_BYTE, true, 16, 8);
    gl.enableVertexAttribArray(2); gl.vertexAttribPointer(2, 4, gl.BYTE, true, 16, 12);
    // lanes: per lane one halo, a moon shell and a stream
    const lane = [], seed = []; let r = 0x9e3779b9; const rnd = () => { r ^= r << 13; r >>>= 0; r ^= r >>> 17; r ^= r << 5; r >>>= 0; return r / 4294967296; };
    D.lanes.forEach((l, i) => {
      const g = GRADES.indexOf(l.grade), sign = i % 2 ? 1 : -1;
      const push = (kind) => { lane.push(l.s, g, sign, kind); seed.push(rnd(), rnd(), rnd(), rnd()); };
      push(2); for (let k = 0; k < MOON_N; k++) push(0); for (let k = 0; k < STREAM_N[l.grade]; k++) push(1);
    });
    laneCount = lane.length / 4;
    vaoL = gl.createVertexArray(); gl.bindVertexArray(vaoL);
    for (const [loc, arr] of [[0, lane], [1, seed]]) { const bb = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, bb); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(arr), gl.STATIC_DRAW); gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, 4, gl.FLOAT, false, 0, 0); }
    gl.bindVertexArray(null);
  }
  // the bird's matrix on a serpent level: head on the ring at BIRD_S, beak along the direction of travel, up out of the ring's plane
  function birdOn(Lk, scale) {
    const th = Math.PI * 2 * BIRD_S, c = Math.cos(th), s = Math.sin(th);
    const F = new Float32Array([-c, -s, 0, 0, 0, 0, 1, 0, -s, c, 0, 0, c, s, 0, 1]);      // columns: x = inward, y = up, z = tangent, origin on the ring
    let m = mat.mul(Lk, F); const sc = mat.ident(); sc[0] = sc[5] = sc[10] = scale; m = mat.mul(m, sc);
    return mat.mul(m, mat.trans([-HEAD[0], -HEAD[1], -HEAD[2]]));
  }
  let glReady = false;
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
    try { if (!glReady) { initGL(gl); glReady = true; V5.ready = true; } } catch (e) { V5.error = String(e.message || e); console.warn('[v5]', V5.error); D = null; return; }
    Mb[0] = birdOn(f.L[0], BIRD_SCALE); Mb[1] = birdOn(f.L[1], BIRD_SCALE); V5.birdMatrix = Mb[0];
    if (V5.opts.lanes) {
      gl.useProgram(progL); gl.bindVertexArray(vaoL);
      gl.uniformMatrix4fv(UL.uVP, false, f.vp); gl.uniformMatrix4fv(UL.uL0, false, f.L[0]); gl.uniform1f(UL.uT, f.t); gl.uniform1f(UL.uPx, f.h);
      gl.uniform3fv(UL.uG, new Float32Array(GRADES.flatMap((g) => GRGB[g])));
      gl.drawArrays(gl.POINTS, 0, laneCount);
    }
    if (V5.opts.bird) drawBird(gl, f, 0);
    gl.bindVertexArray(null);
  };

  // ---------- the board, the strip and the labels ----------
  let spotEl = null, board = null, strip = null, labels = null, lab = {}, birdLab = null, isSolo = false;
  function spark(days, all) {
    const max = Math.max(1, ...all.map((d) => days[d] || 0)), w = 3, h = 14;
    return `<svg viewBox="0 0 ${all.length * (w + 1)} ${h}" width="${all.length * (w + 1)}" height="${h}">${all.map((d, i) => { const v = (days[d] || 0) / max * (h - 1); return `<rect x="${i * (w + 1)}" y="${(h - v - 1).toFixed(1)}" width="${w}" height="${(v + 1).toFixed(1)}" fill="currentColor" opacity="${days[d] ? 0.9 : 0.18}"/>`; }).join('')}</svg>`;
  }
  function mount(host, { solo } = {}) {
    isSolo = !!solo; document.body.classList.add('v5');
    const L = D.lanes, by = {}; for (const g of GRADES) by[g] = L.filter((l) => l.grade === g).length;
    const lc = D.loom.counts, bc = D.board_counts, act = D.activity;
    const dayset = new Set(); for (const r in act.commits_by_day) for (const d in act.commits_by_day[r]) dayset.add(d);
    const days = [...dayset].sort(), commits = Object.values(act.commits).reduce((a, b) => a + b, 0);
    board = document.createElement('aside'); board.id = 'lanes-lab'; board.className = 'lanes-lab' + (solo ? ' solo' : '');
    board.innerHTML = `<header><div><b>Flywheel board</b> <span>what feeds the Gobbler, and how real each part is</span></div><button id="ln-min" title="Fold">–</button></header>
<div class="ln-body">
<div class="ln-legend">${GRADES.map((g) => `<div style="--c:${GCOL[g]}" title="${esc(GTEXT[g])}"><b>${by[g]}</b><u></u><span>${g}</span></div>`).join('')}</div>
${GROUPS.map(([k, title, verb]) => `<h4>${title} <small>${verb}</small></h4>` + L.filter((l) => l.group === k).map((l) =>
    `<div class="lrow" data-k="${esc(l.k)}" style="--c:${GCOL[l.grade]}" title="${esc(l.name + ': ' + l.fact + (l.evidence.length ? ' [' + l.evidence.join(', ') + ']' : ''))}"><u></u><b>${esc(l.k)}</b><em>${esc(l.name)}</em><i>${l.grade}</i><s>${l.rank ? '#' + l.rank : ''}</s></div>`).join('')).join('')}
<h4>Work since ${esc(act.since.slice(5))} <small>${nf(commits)} commits on ${Object.keys(act.commits).length} public repos, by day</small></h4>
<div class="ln-act">${Object.keys(act.commits).sort((a, b) => act.commits[b] - act.commits[a]).map((r) => `<div><em>${esc(r.replace('x3d.', '').replace('x3d-', '').replace('x3d_', ''))}</em>${spark(act.commits_by_day[r], days)}<b>${act.commits[r]}</b></div>`).join('')}</div>
<p class="ln-note">A grade is a claim about the public repos, checked at build time. # is the lane's rank among the ${bc.frontiers} frontiers on the 23 Nov board (a judged score: read it as a tier). Stream density on the scene shows the grade, not a measured flow; dashed streams have not started. Keys: G bird, L lanes, O serpent, P pipeline, H hide panels. Commits: GitHub, default branches, no merges, UTC days, to 30 Nov.</p>
</div>`;
    host.appendChild(board);
    board.querySelector('#ln-min').onclick = () => board.classList.toggle('folded');
    board.querySelectorAll('.lrow').forEach((r) => { r.onmouseenter = () => { hold = performance.now() + 6000; spot(D.lanes.findIndex((l) => l.k === r.dataset.k)); }; });
    strip = document.createElement('div'); strip.className = 'v5-strip' + (solo ? ' solo' : '');
    const fam = D.families, bf = bc.by_family, bs = bc.by_status;
    strip.innerHTML = `<span><b>THE LOOM</b> ${esc(D.loom.head)}</span><span><b>${lc.laws}</b> laws</span><span><b>${lc.failure_modes}</b> failure modes</span><span><b>${lc.theses}</b> theses</span><span><b>${D.loom.r2r.candidate_rules}</b> rules from receipts</span>
<span class="sep"></span><span><b>${bc.frontiers}</b> frontiers on the fan</span><span><b>${bs.deep}</b> deep</span><span><b>${bs.explored}</b> explored</span><span><b>${bs.touched}</b> touched</span><span><b>${bs.unexplored}</b> unexplored</span>
<span class="sep"></span>${Object.keys(fam).map((k) => `<span class="fam f${k}"><b>${bf[k]}</b> ${esc(fam[k].split(' ')[0].toLowerCase())}</span>`).join('')}`;
    host.appendChild(strip);
    spotEl = document.createElement('div'); spotEl.className = 'ln-spot' + (solo ? ' solo' : ''); spotEl.id = 'ln-spot'; host.appendChild(spotEl); 
    labels = document.createElement('div'); labels.className = 'lane-labels'; host.appendChild(labels);
    for (const l of L) { const d = document.createElement('div'); d.className = 'ln g-' + l.grade; d.style.setProperty('--c', GCOL[l.grade]); d.innerHTML = `<u></u>${esc(l.k)}`; d.title = l.name + ': ' + l.fact; labels.appendChild(d); lab[l.k] = d; }
    birdLab = document.createElement('div'); birdLab.className = 'ln-bird'; birdLab.innerHTML = `<b>THE GOBBLER</b><span>meta-agent · ${bc.frontiers} feathers, one per frontier</span>`; labels.appendChild(birdLab);
    window.addEventListener('keydown', (e) => {
      if (/input|textarea|select/i.test(e.target.tagName)) return;
      if (e.key === 'l' || e.key === 'L') { V5.opts.lanes = !V5.opts.lanes; document.body.classList.toggle('lanes-off', !V5.opts.lanes); }
      if (e.key === 'h' || e.key === 'H') document.body.classList.toggle('clean');      // v6: hide every panel, keep the scene and its labels
      if (e.key === 'g' || e.key === 'G') { V5.opts.bird = !V5.opts.bird; birdLab.style.display = V5.opts.bird ? '' : 'none'; }
    });
    spot(0);
    requestAnimationFrame(loop);
  }
  // the spotlight walks the lanes one by one (hover a row to hold one): the fact and the evidence behind its grade
  let spotI = 0, lastSpot = 0, hold = 0;
  function spot(i) {
    spotI = i; const l = D.lanes[i], box = spotEl; box.style.setProperty('--c', GCOL[l.grade]);
    box.innerHTML = `<div><b>${esc(l.k)}</b><em>${esc(l.name)}</em><i>${l.grade}</i></div><p>${esc(l.fact)}.</p><small>${esc(GTEXT[l.grade])}${l.rank ? ' · board rank ' + l.rank + ' of ' + D.board_counts.frontiers + ' (' + esc(l.board_status) + ')' : ''}</small><code>${l.evidence.length ? l.evidence.map(esc).join('<br>') : 'no evidence path: nothing to point at yet'}</code>`;
    board.querySelectorAll('.lrow').forEach((r) => r.classList.toggle('on', r.dataset.k === l.k));
    for (const k in lab) lab[k].classList.toggle('on', k === l.k);
  }
  function loop(now) {
    requestAnimationFrame(loop);
    if (board && now - lastSpot > 2600 && now > hold) { lastSpot = now; spot((spotI + 1) % D.lanes.length); }
    if (!S.cam || !O.ready || !labels) return;
    const W = S.canvas.clientWidth, H = S.canvas.clientHeight, wide = W > 1180, lo = wide ? 392 : 4, hi = W - (W > 900 ? 392 : 4), top = isSolo ? 44 : 120, bot = H - (W > 760 ? (isSolo ? 170 : 286) : 8);
    const show = O.isOn() && V5.opts.lanes;
    const host = labels.getBoundingClientRect(), boxes = [...document.querySelectorAll('.ouro-labels .ol')].filter((e) => +e.style.opacity).map((e) => { const r = e.getBoundingClientRect(); return [r.left - host.left, r.top - host.top, r.right - host.left, r.bottom - host.top]; });
    for (const l of D.lanes) {
      const d = lab[l.k]; if (!show) { d.style.opacity = 0; continue; }
      const p = S.project(O.stationPoint(l.s, 0, RM - 1 + 0.07));
      if (!p || p[0] < lo || p[0] > hi || p[1] < top || p[1] > bot) { d.style.opacity = 0; continue; }
      const left = p[0] < W / 2; d.style.opacity = 1;
      // step clear of the serpent's own station labels
      const lw = l.k.length * 6.2 + 16, x0 = left ? p[0] - lw : p[0], x1 = x0 + lw; let y = p[1];
      for (const b of boxes) if (x1 > b[0] - 2 && x0 < b[2] + 2 && y + 7 > b[1] && y - 7 < b[3]) y = (y < (b[1] + b[3]) / 2) ? b[1] - 8 : b[3] + 8;
      d.style.transform = `translate(${p[0].toFixed(1)}px, ${y.toFixed(1)}px) translate(${left ? '-100%' : '0'}, -50%)`; d.classList.toggle('left', left);
    }
    if (V5.birdMatrix && O.isOn() && V5.opts.bird) {
      const w = mat.apply(V5.birdMatrix, [0, -1.6, 1.0]), p = S.project(S.worldPoint ? S.worldPoint(Array.from(w).slice(0, 3)).slice(0, 3) : Array.from(w).slice(0, 3));
      if (p && p[0] > lo && p[0] < hi && p[1] > top - 30 && p[1] < bot) { birdLab.style.opacity = 1; birdLab.style.transform = `translate(${p[0].toFixed(1)}px, ${Math.max(top, p[1]).toFixed(1)}px) translate(-50%, 0)`; } else birdLab.style.opacity = 0;
    } else birdLab.style.opacity = 0;
  }

  V5.start = async (host, { solo } = {}) => {
    try {
      const buf = await gobBird();
      const wait = () => new Promise((res) => { const t = () => (O.data || O.error) ? res() : setTimeout(t, 50); t(); });
      await wait(); if (!O.data) throw Error('no Ouroboros data');
      const meta = await fetch('gobbler.json').then((r) => r.json());
      birdN = buf.byteLength / 16; birdTri = meta.triangle_vertices; birdBuf = buf; V5.bird = meta; D = V5.data = O.data;
      mount(host, { solo });
    } catch (e) { V5.error = String(e && e.message || e); console.warn('[v5]', V5.error); }
    return V5;
  };
})();
