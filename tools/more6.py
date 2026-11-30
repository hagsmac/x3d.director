#!/usr/bin/env python3
"""Six more large scenes, each built on an idea you can check by eye: python3 tools/more6.py -> large/*.x3d. Deterministic."""
import math, pathlib, random, itertools, colorsys
OUT = pathlib.Path(__file__).resolve().parent.parent / 'large'; OUT.mkdir(exist_ok=True)
PI, sin, cos = math.pi, math.sin, math.cos
n = lambda v: (f'{v:.4f}'.rstrip('0').rstrip('.') or '0') if abs(v) > 5e-5 else '0'
J = lambda *v: ' '.join(n(x) for x in v)
hsv = lambda h, s=.75, v=1: J(*colorsys.hsv_to_rgb(h % 1, s, v))
mat = lambda c, e=None: f'<Material diffuseColor="{c}"' + (f' emissiveColor="{e}"' if e else '') + '/>'
unlit = lambda c: f'<UnlitMaterial emissiveColor="{c}"/>'
sh = lambda geo, m: f'<Shape><Appearance>{m}</Appearance>{geo}</Shape>'
box = lambda x, y, z: f'<Box size="{J(x, y, z)}"/>'
sph = lambda r: f'<Sphere radius="{n(r)}"/>'
cyl = lambda r, h: f'<Cylinder radius="{n(r)}" height="{n(h)}"/>'
bake = lambda x: f'<Bake>{x}</Bake>'
def T(inner, t=None, r=None, d=None):
    return '<Transform' + (f' DEF="{d}"' if d else '') + (f' translation="{J(*t)}"' if t else '') + (f' rotation="{J(*r)}"' if r else '') + f'>{inner}</Transform>'
def qmul(a, b):
    x1, y1, z1, w1 = a; x2, y2, z2, w2 = b
    return (w1*x2 + x1*w2 + y1*z2 - z1*y2, w1*y2 - x1*z2 + y1*w2 + z1*x2, w1*z2 + x1*y2 - y1*x2 + z1*w2, w1*w2 - x1*x2 - y1*y2 - z1*z2)
qaa = lambda ax, a: (ax[0]*sin(a/2), ax[1]*sin(a/2), ax[2]*sin(a/2), cos(a/2))
def aa(q):
    x, y, z, w = q; s = math.hypot(x, y, z)
    return (0, 0, 1, 0) if s < 1e-6 else (x/s, y/s, z/s, 2*math.atan2(s, w))
def qrot(q, v):
    return qmul(qmul(q, (*v, 0)), (-q[0], -q[1], -q[2], q[3]))[:3]
def look(pos, at=(0, 0, 0), fov=.8):
    dx, dy, dz = (pos[i] - at[i] for i in range(3))
    q = qmul(qaa((0, 1, 0), math.atan2(dx, dz)), qaa((1, 0, 0), -math.atan2(dy, math.hypot(dx, dz))))
    return f'position="{J(*pos)}" orientation="{J(*aa(q))}" fieldOfView="{n(fov)}"'

class Scene:
    def __init__(s, name, desc, view, sky): s.name, s.k, s.b, s.r = name, 0, [], []; s.head = (name, desc, view, sky)
    def add(s, x): s.b.append(x)
    def clock(s, d, sec): s.r.append(f'<TimeSensor DEF="{d}" cycleInterval="{n(sec)}" loop="true"/>')
    def anim(s, ts, kind, keys, vals, to, field):
        s.k += 1; d = f'I{s.k}'
        s.r.append(f'<{kind} DEF="{d}" key="{J(*keys)}" keyValue="{", ".join(J(*v) for v in vals)}"/>'
                   f'<ROUTE fromNode="{ts}" fromField="fraction_changed" toNode="{d}" toField="set_fraction"/><ROUTE fromNode="{d}" fromField="value_changed" toNode="{to}" toField="{field}"/>')
    def move(s, ts, k, v, to, f='translation'): s.anim(ts, 'PositionInterpolator', k, v, to, f)
    def turn(s, ts, k, v, to): s.anim(ts, 'OrientationInterpolator', k, v, to, 'rotation')
    def spin(s, ts, to, axis=(0, 1, 0), sg=1): s.turn(ts, [i/4 for i in range(5)], [(*axis, sg*i*PI/2) for i in range(5)], to)
    def save(s):
        name, desc, view, sky = s.head
        (OUT / f'{name}.x3d').write_text(f'<?xml version="1.0" encoding="UTF-8"?>\n<X3D profile="Interactive" version="4.0"><head><meta name="title" content="{name}"/><meta name="description" content="{desc}"/></head><Scene>\n'
            f'<Background skyColor="{sky}"/><Viewpoint {view}/><DirectionalLight direction="-0.4 -0.7 -0.6"/>\n' + '\n'.join(s.b + s.r) + '\n</Scene></X3D>\n')

# 1 ---- Rubik engine: a 5x5x5 and two 3x3x3 cubes scramble with real slice turns, then solve themselves
s = Scene('rubik-engine', 'a 5x5x5 and two 3x3x3 cubes: eighteen real slice turns scramble them, the same turns reversed solve them', look((7, 8, 19), (0, 0, 0), .78), '0.03 0.03 0.06')
FACE = {(0, 1): '0.9 0.1 0.1', (0, -1): '1 0.45 0', (1, 1): '0.95 0.95 0.95', (1, -1): '1 0.85 0', (2, 1): '0 0.65 0.25', (2, -1): '0.05 0.3 0.9'}
for c, (N, pos, size, seed, sec) in enumerate([(5, (0, .3, 0), 1.0, 5, 40), (3, (-7.2, -1, -1), .8, 8, 31), (3, (7.2, -1, -1), .8, 13, 36)]):
    rnd = random.Random(seed); h = (N - 1)/2; moves = []
    while len(moves) < 18:
        m = (rnd.randrange(3), rnd.randrange(N) - h, rnd.choice((1, -1)))
        if not moves or moves[-1][:2] != m[:2]: moves.append(m)
    seq = moves + [(a, l, -d) for a, l, d in reversed(moves)]; M = len(seq)
    homes = [p for p in itertools.product([i - h for i in range(N)], repeat=3) if max(map(abs, p)) == h]
    Q = [(0, 0, 0, 1)]*len(homes); keys = [[0] for _ in homes]; vals = [[(0, 0, 1, 0)] for _ in homes]
    for m, (ax, layer, d) in enumerate(seq):
        axis = tuple(1 if i == ax else 0 for i in range(3))
        for i, p in enumerate(homes):
            if abs(qrot(Q[i], p)[ax] - layer) < .1:
                t0, t1 = .04 + .92*m/M, .04 + .92*(m + .75)/M
                keys[i] += [t0, t1]; vals[i].append(aa(Q[i])); Q[i] = qmul(qaa(axis, d*PI/2), Q[i]); vals[i].append(aa(Q[i]))
    s.clock(f'Solve{c}', sec); g = ''
    for i, p in enumerate(homes):
        cube = sh(box(.94*size, .94*size, .94*size), mat('0.04 0.04 0.05'))
        for ax, sg in FACE:
            if abs(p[ax] - sg*h) < .1:
                dim = [.8*size]*3; dim[ax] = .04; off = [0, 0, 0]; off[ax] = sg*.49*size
                cube += T(sh(box(*dim), mat(FACE[(ax, sg)], J(*(.25*float(v) for v in FACE[(ax, sg)].split())))), off)
        g += T(T(bake(cube), tuple(v*size for v in p)), d=f'Q{c}_{i}'); s.turn(f'Solve{c}', keys[i] + [1], vals[i] + [vals[i][-1]], f'Q{c}_{i}')
    s.add(T(T(g, d=f'Cube{c}'), pos)); s.clock(f'Show{c}', 26 + 5*c); s.spin(f'Show{c}', f'Cube{c}', (0, 1, 0), 1 if c != 1 else -1)
s.add(bake(T(sh(box(26, .3, 12), mat('0.1 0.1 0.14')), (0, -4.8, -1)) + ''.join(T(sh(cyl(.5, 1), mat('0.25 0.22 0.3')), (x, -4.3, z)) for x, z in ((0, 0), (-7.2, -1), (7.2, -1)))))
s.save()

# 2 ---- wave pendulum: pendulum i swings 40+i times a minute, so the line braids, splits and snaps back every 60 s
s = Scene('wave-pendulum', 'sixty pendulums, pendulum i swinging 40+i times a minute: travelling waves, braids and a realignment every sixty seconds', look((10.5, 3.5, 19), (0, -2.2, -1), .82), '0.02 0.03 0.06')
N = 60; K = [i/16 for i in range(17)]; frame = ''
for i in range(N):
    swings = 40 + i; L = 3.2 + 6.8*(40/swings)**2; z = 9 - i*.34; c = hsv(i/N*.85, .8, 1)
    s.clock(f'P{i}', 60/swings)
    s.add(T(T(bake(T(sh(cyl(.018, L), mat('0.55 0.55 0.6')), (0, -L/2, 0)) + T(sh(sph(.2), mat(c, hsv(i/N*.85, .8, .35))), (0, -L, 0))), d=f'B{i}'), (0, 4, z)))
    s.turn(f'P{i}', K, [(0, 0, 1, .48*sin(2*PI*k)) for k in K], f'B{i}')
    frame += T(sh(box(.12, .22, .08), mat(c)), (0, 4.15, z)) + T(sh(box(.3, .04, .12), mat(c, hsv(i/N*.85, .8, .25))), (0, -6.8, z))
frame += T(sh(box(.16, .16, 21.5), mat('0.5 0.45 0.35')), (0, 4.3, -1)) + ''.join(T(sh(cyl(.14, 11.4), mat('0.4 0.35 0.28')), (x, -1.4, z)) + T(sh(box(.1, .1, 3), mat('0.5 0.45 0.35')), (x/2, 4.3, z), (0, 1, 0, PI/2)) for x in (-3, 3) for z in (9.7, -11.8))
frame += ''.join(T(sh(box(10, .12, .5), mat(f'{n(.08 + .03*(k % 2))} {n(.09 + .03*(k % 2))} 0.14')), (0, -7.1, 10 - .55*k)) for k in range(42))
s.add(bake(frame)); s.save()

# 3 ---- Galton board: 150 balls bounce through 13 rows of pegs and pile into the bell curve
s = Scene('galton-board', 'one hundred and fifty balls fall through thirteen rows of pegs and stack into the binomial bell curve, again and again', 'position="0 1.2 22" fieldOfView="0.8"', '0.04 0.03 0.05')
rnd = random.Random(2); ROWS, BALLS, DX, DY, TOP = 12, 150, .9, .62, 8.2; FLOOR = -7.4; count = [0]*(ROWS + 1)
s.clock('Drop', 30)
for b in range(BALLS):
    t0 = .01 + .66*b/BALLS; per = .0105; x = 0; P = [((rnd.random() - .5)*.5, TOP + 1.6, 0)]; keys = [0]
    start = P[0]; keys += [t0]; P += [start]; t = t0
    t += per; keys.append(t); P.append((0, TOP + .3, 0))
    for r in range(ROWS):
        d = rnd.choice((-.5, .5)); t += per*.45; keys.append(t); P.append(((x + d*.55)*DX, TOP - r*DY + .12, 0)); x += d; t += per*.55; keys.append(t); P.append((x*DX, TOP - (r + 1)*DY + .3, 0))
    bn = int(round(x + ROWS/2)); k = count[bn]; count[bn] += 1; land = ((x*DX) + (.16 if k % 2 else -.16), FLOOR + .16 + .27*(k//2), 0)
    t += per*2; keys.append(t); P.append(land); keys += [.955, .965, 1]; P += [land, start, start]
    s.add(T(bake(sh(sph(.155), mat(hsv(.08 + .045*bn, .75, 1), hsv(.08 + .045*bn, .75, .35)))), start, d=f'Ball{b}')); s.move('Drop', keys, P, f'Ball{b}')
board = T(sh(box(15, 18, .2), mat('0.09 0.08 0.13')), (0, .9, -.5))
for r in range(ROWS + 1):
    for i in range(r + 1): board += T(sh(cyl(.09, .7), mat('0.85 0.75 0.45', '0.2 0.15 0.05')), ((i - r/2)*DX, TOP - r*DY, 0), (1, 0, 0, PI/2))
for i in range(ROWS + 2):
    board += T(sh(box(.07, 6.6, .6), mat('0.45 0.45 0.55')), ((i - (ROWS + 1)/2)*DX, FLOOR + 3.3, 0))
board += T(sh(box(13.4, .2, .8), mat('0.5 0.4 0.3')), (0, FLOOR - .1, 0)) + ''.join(T(sh(box(.12, 1.7, .5), mat('0.6 0.5 0.35')), (sg*.75, TOP + 1.2, 0), (0, 0, 1, -sg*.5)) for sg in (-1, 1))
for k in range(121):   # the curve the pile should approach
    x = (k/120 - .5)*ROWS; y = BALLS*math.sqrt(2/(PI*ROWS))*math.exp(-2*x*x/ROWS)
    board += T(sh(sph(.05), unlit('1 1 1')), (x*DX, FLOOR + .27*y/2, .45))
s.add(bake(board)); s.save()

# 4 ---- four dimensions: a rotating 24-cell around a tesseract, both double-rotating and projected to 3D
s = Scene('hypercube-bloom', 'a 24-cell around a tesseract, both turning in two planes of four-dimensional space at once and projected into three', look((0, 3.5, 15), (0, 0, 0), .8), '0.015 0.01 0.04')
K = [i/32 for i in range(33)]; s.clock('Four', 18); s.clock('Four2', 12)
def poly(tag, V, edge2, scale, D, clock, thick, ball, hue):
    def proj(v, u):
        x, y, z, w = v; a = 2*PI*u; x, w = x*cos(a) - w*sin(a), x*sin(a) + w*cos(a); b = a if tag == 'T' else -a; z, y = z*cos(b) - y*sin(b), z*sin(b) + y*cos(b)
        f = scale*D/(D - w); return (x*f, y*f, z*f)
    P = [[proj(v, u) for u in K] for v in V]
    for i, v in enumerate(V):
        s.add(T(bake(sh(sph(ball), mat(hsv(hue + .05*i/len(V)*4, .5, 1), hsv(hue + .1, .7, .5)))), P[i][0], d=f'{tag}V{i}')); s.move(clock, K, P[i], f'{tag}V{i}')
    E = [(i, j) for i, j in itertools.combinations(range(len(V)), 2) if abs(sum((p - q)**2 for p, q in zip(V[i], V[j])) - edge2) < 1e-6]
    for e, (i, j) in enumerate(E):
        mid, rot, sc = [], [], []
        for k in range(len(K)):
            a, b = P[i][k], P[j][k]; d = [q - p for p, q in zip(a, b)]; L = math.sqrt(sum(c*c for c in d)); u = [c/L for c in d]; mid.append(tuple((p + q)/2 for p, q in zip(a, b)))
            ax = (u[2], 0, -u[0]); al = math.hypot(ax[0], ax[2]); rot.append((1, 0, 0, 0 if u[1] > 0 else PI) if al < 1e-5 else (ax[0]/al, 0, ax[2]/al, math.acos(max(-1, min(1, u[1]))))); sc.append((1, L, 1))
        axis = max(range(4), key=lambda c: abs(V[i][c] - V[j][c])); d = f'{tag}E{e}'
        s.add(f'<Transform DEF="{d}" translation="{J(*mid[0])}" rotation="{J(*rot[0])}" scale="{J(*sc[0])}">' + bake(sh(cyl(thick, 1), mat(hsv(hue + .09*axis, .75, .9), hsv(hue + .09*axis, .8, .35)))) + '</Transform>')
        s.move(clock, K, mid, d); s.turn(clock, K, rot, d); s.move(clock, K, sc, d, 'scale')
V24 = sorted({tuple(p) for c in itertools.combinations(range(4), 2) for sg in itertools.product((1, -1), repeat=2) for p in [[sg[c.index(i)] if i in c else 0 for i in range(4)]]})
poly('C', V24, 2, 2.5, 3.2, 'Four', .035, .13, .52)
poly('T', list(itertools.product((1, -1), repeat=4)), 4, 1.0, 3.4, 'Four2', .055, .17, .02)
rnd = random.Random(4); stars = ''
for k in range(700):
    u = rnd.uniform(-1, 1); a = rnd.uniform(0, 2*PI); R = rnd.uniform(15, 24); q = math.sqrt(1 - u*u)
    stars += T(sh(box(.07, .07, .07), unlit(hsv(rnd.uniform(.5, .8), .4, rnd.uniform(.4, 1)))), (R*q*cos(a), R*u, -abs(R*q*sin(a))))
s.add(T(bake(stars), d='Sky')); s.clock('SkyC', 90); s.spin('SkyC', 'Sky', (0, 0, 1)); s.save()

# 5 ---- chaos: the Lorenz attractor as a glowing trail, 120 comets riding it, and two twins that start 0.001 apart
s = Scene('lorenz-butterfly', 'the Lorenz butterfly drawn in 2,600 points, 120 comets riding it, and two twins starting a thousandth apart that part ways', look((0, 1, 24), (0, 0, 0), .8), '0.01 0.01 0.03')
def lorenz(p, steps, dt=.005):
    out = [p]
    for _ in range(steps):
        def f(q): return (10*(q[1] - q[0]), q[0]*(28 - q[2]) - q[1], q[0]*q[1] - 8/3*q[2])
        k1 = f(p); k2 = f(tuple(a + dt/2*b for a, b in zip(p, k1))); k3 = f(tuple(a + dt/2*b for a, b in zip(p, k2))); k4 = f(tuple(a + dt*b for a, b in zip(p, k3)))
        p = tuple(a + dt/6*(b + 2*c + 2*d + e) for a, b, c, d, e in zip(p, k1, k2, k3, k4)); out.append(p)
    return out
W = lambda p: (p[0]*.4, (p[2] - 25)*.31, p[1]*.14)
path = lorenz((1, 1, 20), 24000)[600:]
trail = ''
for i in range(2600):
    p = path[i*8]; v = math.dist(path[i*8], path[i*8 + 4]); trail += T(sh(box(.1, .1, .1), unlit(hsv(.62 - min(.6, v*.18), .85, .8))), W(p))
g = bake(trail); K = [i/60 for i in range(61)]
for c in range(120):
    a = 200 + c*171 % 19000; s.clock(f'Ride{c}', 14)
    pts = [W(path[a + int(k*58/60*20) if k <= 58/60 else a]) for k in K]
    g += T(bake(sh(sph(.11), mat(hsv(c/120, .5, 1), hsv(c/120, .8, .7)))), pts[0], d=f'Comet{c}'); s.move(f'Ride{c}', K, pts, f'Comet{c}')
s.clock('Twin', 20); K = [i/160 for i in range(161)]
for t, (start, col) in enumerate((((1, 1, 20), '1 1 1'), ((1.001, 1, 20), '1 0.25 0.1'))):
    q = lorenz(start, 5400)[600:]; pts = [W(q[i*30]) for i in range(161)]
    g += T(bake(sh(sph(.34), unlit(col))), pts[0], d=f'Twin{t}'); s.move('Twin', K, pts, f'Twin{t}')
s.add(T(g, d='Wings')); s.clock('Orbit', 32); s.turn('Orbit', [0, .25, .5, .75, 1], [(0, 1, 0, a) for a in (0, .65, 0, -.65, 0)], 'Wings'); s.save()

# 6 ---- DNA: a 56-pair double helix turns while a helicase unzips it; free nucleotides swirl round
s = Scene('dna-unzipping', 'a double helix of fifty-six base pairs turns while a ring of enzyme unzips it in a travelling wave and free nucleotides swirl past', 'position="0 0 21" fieldOfView="0.8"', '0.01 0.03 0.05')
BASES = ['0.95 0.25 0.25', '0.95 0.8 0.15', '0.2 0.8 0.35', '0.25 0.5 0.95']; N = 56; STEP = .32; rnd = random.Random(6); g = ''
s.clock('Zip', 14); s.clock('Helix', 20)
for i in range(N):
    y = (i - (N - 1)/2)*STEP; b = rnd.randrange(4); mate = b ^ 1; c = .15 + .7*i/(N - 1); halves = ''
    for side, col, back in ((1, BASES[b], '0.85 0.85 0.95'), (-1, BASES[mate], '0.5 0.75 0.85')):
        d = f'H{i}_{"a" if side > 0 else "b"}'
        part = T(sh(sph(.26), mat(back, '0.1 0.12 0.18')), (side*1.75, 0, 0)) + T(sh(cyl(.1, 1.5), mat(col, J(*(.3*float(v) for v in col.split())))), (side*.85, 0, 0), (0, 0, 1, PI/2)) + T(sh(sph(.14), mat(col)), (side*.14, 0, 0))
        halves += T(bake(part), d=d); s.move('Zip', [0, c - .12, c - .04, c + .04, c + .12, 1], [(0, 0, 0), (0, 0, 0), (side*1.25, 0, 0), (side*1.25, 0, 0), (0, 0, 0), (0, 0, 0)], d)
    g += T(halves, (0, y, 0), (0, 1, 0, i*.5))
ringp = ''.join(T(sh(sph(.33), mat(hsv(.78 + .004*k, .65, .9), hsv(.8, .7, .3))), (2.6*cos(2*PI*k/22), .25*sin(6*PI*k/22), 2.6*sin(2*PI*k/22))) for k in range(22))
g += T(T(bake(ringp), d='Whirl'), (0, -8.8, 0), d='Helicase')
yz = (N - 1)/2*STEP; s.move('Zip', [0, .15, .85, 1], [(0, -yz, 0), (0, -yz, 0), (0, yz, 0), (0, yz, 0)], 'Helicase'); s.clock('Whirling', 3); s.spin('Whirling', 'Whirl', (0, 1, 0), -1)
s.add(T(T(g, d='Strand'), r=(0, 0, 1, -1.12))); s.spin('Helix', 'Strand')
K = [i/12 for i in range(13)]
for f in range(110):
    s.clock(f'Drift{f}', 8 + f % 13); R = rnd.uniform(4.6, 9.5); a0 = rnd.uniform(0, 2*PI); x0 = rnd.uniform(-10, 10); col = BASES[f % 4]
    pts = [(x0 + .9*sin(2*PI*k + a0), R*.75*cos(2*PI*k + a0), R*.55*sin(2*PI*k + a0) - 1.5) for k in K]
    s.add(T(bake(T(sh(sph(.13), mat(col, J(*(.35*float(v) for v in col.split()))))) + T(sh(cyl(.05, .45), mat('0.75 0.75 0.85')), (.25, 0, 0), (0, 0, 1, PI/2))), pts[0], d=f'Free{f}')); s.move(f'Drift{f}', K, pts, f'Free{f}')
s.save()
