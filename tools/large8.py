#!/usr/bin/env python3
"""Eight large scenes for the Director edition: python3 tools/large8.py -> large/*.x3d

Hundreds of shapes and up to a few hundred animated channels each, inside the same mapped tier as the 55-scene suite.
Deterministic: the same run writes the same bytes."""
import math, pathlib, random
OUT = pathlib.Path(__file__).resolve().parent.parent / 'large'; OUT.mkdir(exist_ok=True)
PI, sin, cos = math.pi, math.sin, math.cos
n = lambda v: f'{v:.4f}'.rstrip('0').rstrip('.') if abs(v) > 5e-5 else '0'
J = lambda *v: ' '.join(n(x) for x in v)
hsv = lambda h, s=.75, v=1: __import__('colorsys').hsv_to_rgb(h % 1, s, v)

class Scene:
    def __init__(s, name, desc, view, sky='0 0 0'):
        s.name, s.k = name, 0; s.b, s.r = [], []
        s.head = (f'<?xml version="1.0" encoding="UTF-8"?>\n<X3D profile="Interactive" version="4.0"><head><meta name="title" content="{name}"/>'
                  f'<meta name="description" content="{desc}"/></head><Scene>\n<Background skyColor="{sky}"/><Viewpoint {view}/><DirectionalLight direction="-0.4 -0.7 -0.6"/>\n')
    def add(s, x): s.b.append(x)
    def clock(s, d, sec, click=None):
        s.r.append(f'<TimeSensor DEF="{d}" cycleInterval="{n(sec)}"' + ('' if click else ' loop="true"') + '/>')
        if click: s.route(click, 'touchTime', d, 'startTime')
    def route(s, a, b, c, d): s.r.append(f'<ROUTE fromNode="{a}" fromField="{b}" toNode="{c}" toField="{d}"/>')
    def anim(s, ts, kind, key, kv, to, field):
        s.k += 1; d = f'I{s.k}'
        s.r.append(f'<{kind} DEF="{d}" key="{J(*key)}" keyValue="{", ".join(J(*v) for v in kv)}"/>')
        s.route(ts, 'fraction_changed', d, 'set_fraction'); s.route(d, 'value_changed', to, field)
    def move(s, ts, key, kv, to, field='translation'): s.anim(ts, 'PositionInterpolator', key, kv, to, field)
    def turn(s, ts, key, kv, to): s.anim(ts, 'OrientationInterpolator', key, kv, to, 'rotation')
    def tint(s, ts, key, kv, to, field='set_emissiveColor'): s.anim(ts, 'ColorInterpolator', key, kv, to, field)
    def spin(s, ts, to, axis=(0, 1, 0), turns=1, start=0):
        m = 4 * abs(turns); sg = 1 if turns > 0 else -1
        s.turn(ts, [i / m for i in range(m + 1)], [(*axis, start + sg * i * PI / 2) for i in range(m + 1)], to)
    def save(s): (OUT / f'{s.name}.x3d').write_text(s.head + '\n'.join(s.b) + '\n' + '\n'.join(s.r) + '\n</Scene></X3D>\n')

def mat(c, e=None, d=None, t=None): return f'<Material{f" DEF={chr(34)}{d}{chr(34)}" if d else ""} diffuseColor="{J(*c)}"' + (f' emissiveColor="{J(*e)}"' if e else '') + (f' transparency="{n(t)}"' if t else '') + '/>'
def shape(geo, m): return f'<Shape><Appearance>{m}</Appearance>{geo}</Shape>'
box = lambda x, y, z: f'<Box size="{J(x, y, z)}"/>'
sph = lambda r: f'<Sphere radius="{n(r)}"/>'
cyl = lambda r, h: f'<Cylinder radius="{n(r)}" height="{n(h)}"/>'
cone = lambda r, h: f'<Cone bottomRadius="{n(r)}" height="{n(h)}"/>'
def ring(R, w, m=32): return f'<Extrusion solid="false" crossSection="{J(w, w, w, -w, -w, -w, -w, w, w, w)}" spine="{", ".join(J(R * cos(2 * PI * i / m), 0, R * sin(2 * PI * i / m)) for i in range(m + 1))}"/>'
def T(inner, t=None, r=None, d=None, s=None):
    return '<Transform' + (f' DEF="{d}"' if d else '') + (f' translation="{J(*t)}"' if t else '') + (f' rotation="{J(*r)}"' if r else '') + (f' scale="{J(*s)}"' if s else '') + f'>{inner}</Transform>'

# 1 ---- orrery: 8 planets on their own clocks, 16 moons nested in them, three counter-rotating asteroid belts, a ringed giant
s = Scene('grand-orrery', 'eight planets, sixteen moons, ringed giants and three counter-rotating asteroid belts, each on its own clock', 'position="0 17 30" orientation="1 0 0 -0.52" fieldOfView="0.8"')
rnd = random.Random(4)
s.clock('Pulse', 3); s.add(T(shape(sph(1.6), mat((1, .7, .2), (1, .6, .1), 'SunM')), d='Sun'))
s.move('Pulse', [0, .3, 1], [(1, 1, 1), (1.09, 1.09, 1.09), (1, 1, 1)], 'Sun', 'scale'); s.tint('Pulse', [0, .3, 1], [(1, .55, .1), (1, .8, .3), (1, .55, .1)], 'SunM')
R = 2.9
for p in range(8):
    size = [.22, .34, .36, .28, .8, .7, .5, .48][p]; R += size + .75; col = hsv([.08, .12, .58, .02, .09, .13, .5, .63][p], .6, .95)
    s.clock(f'Y{p}', [4, 6, 8, 11, 15, 19, 23, 28][p]); s.clock(f'D{p}', 1.6 + .5 * p)
    body = T(shape(sph(size), mat(col)) + T(shape(box(size * 2.06, size * .12, size * .5), mat(hsv(.1 * p, .5, .7)))), d=f'Globe{p}'); s.spin(f'D{p}', f'Globe{p}')
    if p in (4, 5, 6): body += T(shape(ring(size * 1.7, .05), mat((.85, .75, .55))), r=(1, 0, 0, .35))
    for m in range([0, 0, 1, 2, 4, 4, 3, 2][p]):
        d = f'L{p}_{m}'; s.clock('C' + d, 1.3 + .7 * m + .2 * p); mr = size + .3 + .22 * m
        body += T(T(shape(sph(.07 + .02 * (m % 2)), mat((.8, .8, .85))), (mr, .05 * m, 0)), d=d); s.spin('C' + d, d, (.2 * (m % 3), 1, 0), 1 if m % 3 else -1)
    s.add(T(T(body, (R, 0, 0)), r=(0, 1, 0, p * 2.1))); s.b[-1] = T(s.b[-1], d=f'Orbit{p}'); s.spin(f'Y{p}', f'Orbit{p}')
for b, (br, cnt, sec) in enumerate([(8.1, 40, 18), (14.6, 48, 26), (15.3, 48, 34)]):
    s.clock(f'B{b}', sec); g = ''
    for i in range(cnt):
        a = 2 * PI * i / cnt + rnd.uniform(-.05, .05); rr = br + rnd.uniform(-.25, .25); q = rnd.uniform(.05, .13)
        g += T(shape(box(q, q * rnd.uniform(.6, 1.5), q), mat((.45, .4, .36))), (rr * cos(a), rnd.uniform(-.18, .18), rr * sin(a)), (1, 1, 0, rnd.uniform(0, 3)))
    s.add(T(g, d=f'Belt{b}')); s.spin(f'B{b}', f'Belt{b}', turns=-1 if b % 2 else 1)
s.save()

# 2 ---- kinetic wall: 24 x 14 columns, each with its own phase of one travelling, radially bent wave
s = Scene('kinetic-ocean', '336 columns, each on its own phase of one travelling wave, with 24 emissive crests', 'position="0 10.5 15.5" orientation="1 0 0 -0.62" fieldOfView="0.85"')
s.clock('Tide', 6); s.clock('Glow', 4)
K = [i / 8 for i in range(9)]
for i in range(24):
    c = hsv(.5 + .012 * i, .75, .9); s.tint('Glow', [0, .2, .5, 1], [tuple(.05 * x for x in c), tuple(x * (.2 + .5 * (i % 4 == 0)) for x in c), (.02, .05, .08), tuple(.05 * x for x in c)], f'Col{i}')
    for j in range(14):
        x, z = (i - 11.5) * .72, (j - 6.5) * .72; ph = .55 * math.hypot(x + 3, z) + .25 * x; d = f'W{i}_{j}'
        mm = mat(c, (.02, .04, .06), f'Col{i}') if j == 0 else f'<Material USE="Col{i}"/>'
        s.add(T(shape(box(.6, 2, .6), mm), (x, 0, z), d=d))
        s.move('Tide', K, [(x, .8 * sin(2 * PI * k - ph) + .3 * sin(4 * PI * k - ph * 1.7), z) for k in K], d)
s.save()

# 3 ---- clockwork city: 196 towers, lit windows, traffic on four rings, a ferris wheel with upright gondolas, searchlights
s = Scene('clockwork-city', '196 towers, pulsing windows, 48 cars on four ring roads, a ferris wheel whose gondolas stay upright, searchlights', 'position="0 15 27" orientation="1 0 0 -0.5" fieldOfView="0.8"', '0.02 0.02 0.06')
rnd = random.Random(11); s.add(T(shape(box(32, .2, 32), mat((.09, .1, .13))), (0, -.1, 0)))
for b in range(6):
    s.clock(f'Bl{b}', 2.4 + .9 * b); a, c = hsv(.1 + .12 * b, .6, .9), hsv(.6 + .05 * b, .7, .25); s.tint(f'Bl{b}', [0, .25, .6, 1], [a, c, a, a], f'Win{b}')
first = set()
for i in range(14):
    for j in range(14):
        x, z = (i - 6.5) * 2, (j - 6.5) * 2; rr = math.hypot(x, z)
        if rr < 5.2: continue
        h = .8 + 3.2 * math.exp(-((rr - 8) / 4) ** 2) + rnd.uniform(0, 1.6); b = rnd.randrange(6); w = rnd.uniform(.7, 1.05)
        mm = f'<Material USE="Win{b}"/>' if b in first else mat((.1, .1, .1), hsv(.1 + .12 * b, .6, .9), f'Win{b}'); first.add(b)
        s.add(T(shape(box(w, h, w), mat((.2, .22, .3))) + T(shape(box(w * 1.03, .12, w * 1.03), mm), (0, h * .25, 0)) + (T(shape(box(w * .5, h * .18, w * 1.04), f'<Material USE="Win{b}"/>'), (0, -h * .1, 0)) if h > 2 else ''), (x, h / 2, z)))
for q in range(4):
    s.clock(f'Rd{q}', 9 + 4 * q); g = ''
    for c in range(12):
        a = 2 * PI * c / 12; rr = 5.6 + 2.2 * q; col = (1, .9, .6) if q % 2 else (1, .15, .1)
        g += T(shape(box(.18, .14, .4), mat((.15, .15, .2), col)), (rr * cos(a), .12, rr * sin(a)), (0, 1, 0, -a))
    s.add(T(g, d=f'Road{q}')); s.spin(f'Rd{q}', f'Road{q}', turns=1 if q % 2 else -1)
s.clock('Wh', 12); s.clock('Wc', 5); g = T(shape(ring(2.6, .07, 36), mat((.8, .8, .9))), r=(1, 0, 0, PI / 2))
for k in range(12):
    a = 2 * PI * k / 12; g += T(shape(cyl(.04, 2.6), mat((.6, .6, .7))), (1.3 * cos(a), 1.3 * sin(a), 0), (0, 0, 1, a - PI / 2))
    g += T(T(shape(box(.42, .36, .42), mat(hsv(k / 12), hsv(k / 12, .8, .35), f'Gm{k}')), (0, -.25, 0), d=f'Go{k}'), (2.6 * cos(a), 2.6 * sin(a), 0))
    s.spin('Wh', f'Go{k}', (0, 0, 1), -1)
s.add(T(T(g, d='Wheel'), (0, 3.1, 0))); s.spin('Wh', 'Wheel', (0, 0, 1))
for e in (-.55, .55): s.add(T(shape(box(.14, 3.4, .14), mat((.5, .5, .6))), (e, 1.5, 0), (0, 0, 1, e * .5)))
for k in range(4):
    a = PI / 4 + k * PI / 2; s.clock(f'Sl{k}', 5 + k); s.add(T(T(T(shape(cone(.7, 9), mat((1, 1, .8), (.5, .5, .35), t=.75)), (0, 4.5, 0), (1, 0, 0, PI)), d=f'Beam{k}'), (4 * cos(a), .2, 4 * sin(a))))
    s.turn(f'Sl{k}', [0, .4, .75, 1], [(0, 0, 1, -.4), (1, 0, 0, .4), (0, 0, 1, .4), (0, 0, 1, -.4)], f'Beam{k}')
s.save()

# 4 ---- piano: 48 keys, each with its own touch sensor and clock; a press moves the key and fires its light column
s = Scene('light-organ', '48 clickable keys in two manuals; each press dips the key, lights it and throws a column of light', 'position="0 6.5 14" orientation="1 0 0 -0.38" fieldOfView="0.8"', '0.02 0.01 0.04')
s.add(T(shape(box(16, .5, 6.4), mat((.16, .08, .05))), (0, -.5, 0)))
for q in range(2):
    for k in range(24):
        i = q * 24 + k; x = (k - 11.5) * .63; z = 1.6 - 2.6 * q; y = .6 * q; c = hsv(i / 48, .8, 1); sharp = k % 7 in (1, 3, 5)
        s.clock(f'P{i}', 1.4, f'Press{i}')
        s.add(T(f'<TouchSensor DEF="Press{i}"/>' + shape(box(.56, .3, 2.1), mat((.12, .12, .14) if sharp else (.85, .85, .8), (0, 0, 0), f'KM{i}')), (x, y, z), d=f'Key{i}'))
        s.move(f'P{i}', [0, .08, .3, 1], [(x, y, z), (x, y - .16, z), (x, y - .12, z), (x, y, z)], f'Key{i}')
        s.tint(f'P{i}', [0, .06, .4, 1], [(0, 0, 0), c, tuple(.4 * v for v in c), (0, 0, 0)], f'KM{i}')
        s.add(T(T(shape(cyl(.16, 2), mat((0, 0, 0), c, f'LM{i}', .25)), (0, 1, 0)), (x, .2 + y, z - 1.25 - .1 * q), d=f'Pipe{i}', s=(1, .15, 1)))
        s.move(f'P{i}', [0, .12, .5, 1], [(1, .15, 1), (1, 1.5 + .06 * k, 1), (1, .6, 1), (1, .15, 1)], f'Pipe{i}', 'scale')
for k in range(3):
    s.clock(f'Metro{k}', 2 + k); s.add(T(T(shape(box(.1, 2.6, .1), mat((.9, .7, .3))) + T(shape(sph(.2), mat((.9, .6, .2), (.3, .15, 0))), (0, -1.2, 0)), (0, -1.2, 0)), (-4 + 4 * k, 5.2, -3.4), d=f'Pend{k}'))
    s.turn(f'Metro{k}', [0, .25, .5, .75, 1], [(0, 0, 1, 0), (0, 0, 1, .55), (0, 0, 1, 0), (0, 0, 1, -.55), (0, 0, 1, 0)], f'Pend{k}')
s.save()

# 5 ---- gear cathedral: 23 gears on three clocks, every tooth a shape, pistons below
s = Scene('gear-cathedral', 'a wall of 23 toothed gears turning at 1:1, 1:2 and 1:3 ratios, and ten pistons', 'position="0 0 19" fieldOfView="0.8"', '0.03 0.02 0.02')
def gear(d, x, y, z, teeth, rad, c):
    g = T(shape(cyl(rad, .5), mat(c)), r=(1, 0, 0, PI / 2)) + T(shape(cyl(rad * .3, .9), mat((.2, .18, .16))), r=(1, 0, 0, PI / 2))
    for k in range(teeth):
        a = 2 * PI * k / teeth; g += T(shape(box(.26, .3, .46), mat(c)), ((rad + .1) * cos(a), (rad + .1) * sin(a), 0), (0, 0, 1, a))
    for k in range(5): g += T(shape(box(rad * .9, .12, .6), mat(tuple(.55 * v for v in c))), (rad * .45 * cos(k * 2 * PI / 5), rad * .45 * sin(k * 2 * PI / 5), 0), (0, 0, 1, k * 2 * PI / 5))
    s.add(T(T(g, d=d), (x, y, z)))
s.clock('G1', 12); s.clock('G2', 6); s.clock('G3', 4); m = 0
for row in range(3):
    for col in range(5):
        c = hsv(.09 + .02 * ((row + col) % 3), .55, .55 + .12 * (col % 3)); gear(f'Gr{m}', (col - 2) * 3.5, (row - 1) * 3.5, 0, 16, 1.6, c); s.spin('G1', f'Gr{m}', (0, 0, 1), 1 if (row + col) % 2 else -1); m += 1
for row in range(2):
    for col in range(4):
        gear(f'Gr{m}', (col - 1.5) * 3.5, (row - .5) * 3.5, .9, 8 + 4 * (col % 2), .8 + .15 * (col % 2), hsv(.02, .6, .8)); s.spin('G2' if col % 2 else 'G3', f'Gr{m}', (0, 0, 1), 1 if row else -1); m += 1
for k in range(10):
    x = (k - 4.5) * 1.75; d = f'Pis{k}'; s.add(T(shape(cyl(.22, 2.2), mat((.6, .62, .66))) + T(shape(cyl(.4, .3), mat((.8, .5, .2))), (0, 1.1, 0)), (x, -6, 1), d=d))
    s.move('G3', [0, .25, .5, .75, 1], [(x, -6 + .8 * sin(k * .7 + q * PI / 2), 1) for q in range(5)], d)
s.save()

# 6 ---- fireworks: one click; seven shells climb and burst into 30 sparks each on their own arcs, fading by burst
s = Scene('seven-shell-firework', 'one click launches seven staggered shells; each bursts into 30 sparks on their own ballistic arcs', 'position="0 5 23" fieldOfView="0.8"', '0.01 0.01 0.05')
rnd = random.Random(7); s.add(T(shape(box(30, .2, 8), mat((.06, .07, .1))), (0, -3, 0)))
s.add(T('<TouchSensor DEF="Fire"/>' + shape(cyl(1, .8), mat((.7, .1, .1), (.4, .02, .02))) + T(shape(cone(.7, .6), mat((1, .8, .2), (.5, .3, 0))), (0, .7, 0)), (0, -2.4, 3), d='Button')); s.clock('Show', 7, 'Fire')
s.move('Show', [0, .02, .06, 1], [(0, -2.4, 3), (0, -2.65, 3), (0, -2.4, 3), (0, -2.4, 3)], 'Button')
for f in range(7):
    x0 = (f - 3) * 3.2; top = 6.5 + 2 * (f % 3); t0 = .04 + .06 * f; t1 = t0 + .13; c = hsv(f / 7, .75, 1)
    s.add(T(shape(cyl(.3, 1.2), mat((.3, .3, .35))), (x0, -2.3, 0))); s.add(T(shape(sph(.16), mat((1, .9, .6), (1, .8, .4))), (x0, -2.6, 0), d=f'Sh{f}'))
    s.move('Show', [0, t0, t1, t1 + .005, 1], [(x0, -2.6, 0), (x0, -2.6, 0), (x0, top, 0), (x0, -2.6, 0), (x0, -2.6, 0)], f'Sh{f}')
    s.tint('Show', [0, t1, t1 + .03, t1 + .25, 1], [(0, 0, 0), (1, 1, 1), c, tuple(.25 * v for v in c), (0, 0, 0)], f'Sp{f}')
    for k in range(30):
        u = 1 - 2 * (k + .5) / 30; a = k * 2.399963; v = rnd.uniform(2.6, 3.4); dx, dy, dz = v * math.sqrt(1 - u * u) * cos(a), v * u, v * math.sqrt(1 - u * u) * sin(a); d = f'K{f}_{k}'
        mm = mat((0, 0, 0), (0, 0, 0), f'Sp{f}') if k == 0 else f'<Material USE="Sp{f}"/>'
        s.add(T(shape(sph(.085) if k % 3 else box(.15, .15, .15), mm), (x0, -2.6, 0), d=d))
        P = lambda q: (x0 + dx * (1 - math.exp(-3 * q)), top + dy * (1 - math.exp(-3 * q)) - 3.6 * q * q, dz * (1 - math.exp(-3 * q)))
        qs = [0, .12, .3, .55, 1]; s.move('Show', [0, t1, t1 + .001] + [t1 + .3 * q for q in qs[1:]] + [t1 + .31, 1], [(x0, -2.6, 0), (x0, -2.6, 0), P(0)] + [P(q) for q in qs[1:]] + [(x0, -2.6, 0)] * 2, d)
s.save()

# 7 ---- dominoes: 150 in a double spiral, knocked over in sequence by one click, then they rise again
s = Scene('domino-galaxy', '150 dominoes in a two-armed spiral; one click topples them in sequence from the centre, and they stand up again', 'position="0 16 15" orientation="1 0 0 -0.82" fieldOfView="0.8"', '0.02 0.02 0.03')
s.add(T(shape(cyl(10.5, .2), mat((.12, .12, .16))), (0, -.1, 0)))
s.add(T('<TouchSensor DEF="Go"/>' + shape(sph(.6), mat((1, .3, .1), (.5, .1, 0))), (0, .6, 0), d='Push')); s.clock('Fall', 9, 'Go')
s.move('Fall', [0, .02, .1, 1], [(0, .6, 0), (0, .25, 0), (0, .6, 0), (0, .6, 0)], 'Push')
for arm in range(2):
    th = 0.0
    for k in range(75):
        rr = 1.5 + .36 * th; a = th + arm * PI; th += .62 / rr; x, z = rr * cos(a), rr * sin(a); d = f'Do{arm}_{k}'; t0 = .04 + .56 * k / 75; c = hsv(k / 75 * .8 + .5 * arm, .75, .95)
        s.add(T(T(T(shape(box(.62, 1, .12), mat(c)) + T(shape(sph(.07), mat((1, 1, 1))), (0, .22, .07)), (0, .5, 0)), d=d), (x, 0, z), (0, 1, 0, -a)))
        s.turn('Fall', [0, t0, t0 + .035, t0 + .05, .86, .96, 1], [(1, 0, 0, 0), (1, 0, 0, 0), (1, 0, 0, 1.2), (1, 0, 0, 1.12), (1, 0, 0, 1.12), (1, 0, 0, 0), (1, 0, 0, 0)], d)
s.save()

# 8 ---- a walking machine: 12 legs of 3 nested joints in wave gait, segmented body, turning head, eggs of light
s = Scene('strandwalker', 'a twelve-legged walking machine: three nested joints a leg in a wave gait, a rippling spine, a scanning head, sails', 'position="9 6 15" orientation="-0.36 0.92 0.12 0.62" fieldOfView="0.75"', '0.03 0.04 0.07')
s.clock('Gait', 3.2); s.clock('Scan', 5); s.clock('Sail', 4.3); s.clock('Run', 1.6); K = [i / 8 for i in range(9)]
for k in range(60):
    if k < 1: s.add(T(shape(box(40, .2, 14), mat((.2, .17, .13))), (0, -2.75, 0)))
    x = (k - 30) * .62; s.add(T(shape(box(.06, .04, 13), mat((.28, .24, .19))), (x, -2.63, 0)))
g = ''
for q in range(6):
    x = (q - 2.5) * 1.7; seg = shape(sph(.62), mat((.75, .55, .3))) + T(shape(box(1.3, .3, .9), mat((.4, .3, .2)))) + T(shape(ring(.66, .05, 24), mat((.9, .75, .4))), r=(0, 0, 1, PI / 2)) + T(shape(cone(.12, .5), mat((.9, .9, .8))), (0, .75, 0))
    seg += T(shape(sph(.16), mat((.1, .2, .2), (0, .6, .7), f'Egg{q}')), (0, -.1, .68)); s.tint('Run', [0, q / 6 + .02, q / 6 + .12, 1], [(0, .1, .15), (.2, 1, 1), (0, .1, .15), (0, .1, .15)], f'Egg{q}')
    seg += T(T(shape(box(.05, 1.8, .9), mat((.9, .88, .8), t=.15)), (0, .9, 0)), (0, .6, 0), d=f'Sail{q}'); s.turn('Sail', K, [(0, 0, 1, .35 * sin(2 * PI * v + q * .8)) for v in K], f'Sail{q}')
    for side in (1, -1):
        ph = 2 * PI * (q / 6 + (.5 if side < 0 else 0)); d = f'Lg{q}{"L" if side > 0 else "R"}'; sg = 1 if side > 0 else -1; met = mat((.55, .5, .45))
        foot = T(T(shape(box(.1, .1, 1.5), met) + T(shape(sph(.15), mat((.3, .25, .2))), (0, 0, sg * .75)), (0, 0, sg * .75)), (0, 0, sg * 1.5), d=d + 'c')
        knee = T(shape(sph(.16), mat((.8, .6, .3))) + T(shape(box(.14, .14, 1.5), met), (0, 0, sg * .75)) + foot, (0, 0, sg * 1.1), d=d + 'b')
        seg += T(T(shape(sph(.2), mat((.8, .6, .3))) + T(shape(box(.18, .18, 1.1), met), (0, 0, sg * .55)) + knee, d=d + 'a'), (0, -.1, sg * .5))
        s.turn('Gait', K, [(0, 1, 0, .32 * sin(2 * PI * v + ph)) for v in K], d + 'a')
        s.turn('Gait', K, [(1, 0, 0, sg * (-.25 - .3 * max(0, cos(2 * PI * v + ph)))) for v in K], d + 'b')
        s.turn('Gait', K, [(1, 0, 0, sg * (1.35 + .3 * max(0, cos(2 * PI * v + ph)))) for v in K], d + 'c')
    g += T(seg, (x, 0, 0), d=f'Seg{q}'); s.move('Gait', K, [(x, .16 * sin(2 * PI * v + q * .9), .1 * cos(2 * PI * v + q * .9)) for v in K], f'Seg{q}')
h = shape(box(.9, .5, .7), mat((.7, .5, .28))) + ''.join(T(shape(sph(.13), mat((.1, .1, .1), (1, .5, .1))), (.45, .1, z)) for z in (-.2, .2)) + ''.join(T(shape(cone(.06, 1.1), mat((.9, .9, .8))), (.4, .6, z), (0, 0, 1, -.6)) for z in (-.25, .25))
g += T(T(h, (.6, 0, 0)), (5.1, .2, 0), d='Head'); s.turn('Scan', [0, .3, .5, .8, 1], [(0, 1, 0, 0), (0, 1, 0, .6), (0, 0, 1, .25), (0, 1, 0, -.6), (0, 1, 0, 0)], 'Head')
s.add(g); s.save()

for f in sorted(OUT.glob('*.x3d')):
    t = f.read_text(); print(f'{f.stem:22} {len(t) // 1024:4} KB  shapes {t.count("<Shape>"):4}  clocks {t.count("<TimeSensor"):3}  interpolators {t.count("Interpolator DEF"):4}  ROUTEs {t.count("<ROUTE"):4}')
