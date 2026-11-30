#!/usr/bin/env python3
"""Five more large scenes, each leaning on the bridge in a different way: python3 tools/more5.py -> large/*.x3d. Deterministic.
Reuses the Scene writer and shape helpers of more6.py (everything above its first scene)."""
import pathlib, cmath
HERE = pathlib.Path(__file__).resolve().parent
exec((HERE / 'more6.py').read_text().split('# 1 ----')[0])

def ring(R, w, m=64): return f'<Extrusion solid="false" crossSection="{J(w, 0, 0, -w, -w, 0, 0, w, w, 0)}" spine="{", ".join(J(R*cos(2*PI*i/m), 0, R*sin(2*PI*i/m)) for i in range(m + 1))}"/>'
def norm(v):
    L = math.sqrt(sum(c*c for c in v)); return tuple(c/L for c in v)
cross = lambda a, b: (a[1]*b[2] - a[2]*b[1], a[2]*b[0] - a[0]*b[2], a[0]*b[1] - a[1]*b[0])
dot = lambda a, b: sum(x*y for x, y in zip(a, b))
sub = lambda a, b: tuple(x - y for x, y in zip(a, b))
def between(a, b):   # the shortest rotation taking unit vector a to unit vector b
    ax = cross(a, b); s = math.sqrt(dot(ax, ax)); c = dot(a, b)
    if s < 1e-9: return (0, 0, 0, 1) if c > 0 else (1, 0, 0, 0)
    return qaa(tuple(x/s for x in ax), math.atan2(s, c))

# 1 ---- Fourier scribe: three chains of 28 nested arms; each chain's tip writes one letter of "X3D"
s = Scene('fourier-scribe', 'three chains of twenty-eight nested rotating arms, a Fourier series each, write X, 3 and D with their tips', 'position="0 0 17" fieldOfView="0.8"', '0.01 0.012 0.03')
LETTERS = [[(-2, 3), (-1, 3), (0, 1.1), (1, 3), (2, 3), (.6, 0), (2, -3), (1, -3), (0, -1.1), (-1, -3), (-2, -3), (-.6, 0)],
    [(-1.8, 3), (1.2, 3), (2, 2.2), (2, .8), (1.2, 0), (2, -.8), (2, -2.2), (1.2, -3), (-1.8, -3), (-1.8, -2), (.8, -2), (1, -1.7), (1, -.8), (.6, -.5), (-.8, -.5), (-.8, .5), (.6, .5), (1, .8), (1, 1.7), (.8, 2), (-1.8, 2)],
    [(-1.8, 3), (.5, 3), (1.6, 2.3), (2, 1), (2, -1), (1.6, -2.3), (.5, -3), (-1.8, -3), (-1.8, -.05), (-.8, -.05), (-.8, -2), (.3, -2), (1, -1.2), (1, 1.2), (.3, 2), (-.8, 2), (-.8, .05), (-1.8, .05)]]
K, SAMPLES, DOTS = 14, 512, 170; s.clock('Pen', 60)
for L, poly in enumerate(LETTERS):
    pts = [complex(*p) for p in poly + [poly[0]]]; seg = [abs(b - a) for a, b in zip(pts, pts[1:])]; total = sum(seg); path = []; i = 0; run = 0
    for k in range(SAMPLES):
        d = total*k/SAMPLES
        while d > run + seg[i]: run += seg[i]; i += 1
        path.append(pts[i] + (pts[i + 1] - pts[i])*(d - run)/seg[i])
    C = {k: sum(z*cmath.exp(-2j*PI*k*n_/SAMPLES) for n_, z in enumerate(path))/SAMPLES for k in range(-K, K + 1)}
    order = list(range(1, K + 1)) + list(range(-1, -K - 1, -1)); cx = (L - 1)*6.2; hue = (.52, .86, .12)[L]
    inner = T(sh(sph(.13), unlit('1 1 1')))
    for j in range(len(order) - 1, -1, -1):
        k = order[j]; pk = order[j - 1] if j else 0; r = abs(C[k]); rel = k - pk; base = cmath.phase(C[k]) - (cmath.phase(C[pk]) if j else 0)
        arm = sh(box(r, .035, .035), mat(hsv(hue, .5, .9), hsv(hue, .6, .35)))
        arm = T(arm, (r/2, 0, 0)) + (T(sh(ring(r, .008, 40), unlit(hsv(hue, .55, .4))), r=(1, 0, 0, PI/2)) if r > .07 else '')
        d = f'A{L}_{j}'; inner = T(arm + T(inner, (r, 0, 0)), r=(0, 0, 1, base), d=d); m = 4*abs(rel)
        s.turn('Pen', [q/m for q in range(m + 1)], [(0, 0, 1, base + 2*PI*rel*q/m) for q in range(m + 1)], d)
    s.add(T(inner, (cx + C[0].real, C[0].imag, 0)))
    for q in range(DOTS):
        t = q/DOTS; z = sum(C[k]*cmath.exp(2j*PI*k*t) for k in range(-K, K + 1))
        knots = [(0, 1.7), (.9, .3), (.99, .3), (1, 1.7)]
        def f(tau):
            for (a, va), (b, vb) in zip(knots, knots[1:]):
                if tau <= b: return va + (vb - va)*(tau - a)/(b - a)
        keys = sorted({0.0, 1.0} | {round((t + tau) % 1, 5) for tau in (0, .9, .99)})
        def val(u):
            tau = (u - t) % 1
            return 1.7 if min(tau, 1 - tau) < 2e-5 else f(tau)
        v = [(val(u),)*3 for u in keys]; d = f'D{L}_{q}'
        s.add(T(T(sh(box(.12, .12, .12), unlit(hsv(hue + .1*t, .75, 1))), d=d), (cx + z.real, z.imag, .1))); s.move('Pen', keys, v, d, 'scale')
s.save()

# 2 ---- Hopf fibration: ninety linked circles, the fibres of the 3-sphere, projected to 3D while their base points breathe
s = Scene('hopf-fibration', 'ninety linked circles, fibres of the Hopf fibration of the 3-sphere, projected into 3D and turning through themselves', look((0, 4.7, 12), (0, 0, 0), .8), '0.008 0.008 0.025')
N = 48; U = [i/N for i in range(N + 1)]; s.clock('Hopf', 28)
def fibre(th, ph, psi):
    a, b = cos(th/2), sin(th/2); x = (a*cos(psi + ph), a*sin(psi + ph), b*cos(psi), b*sin(psi)); f = 1.55/(1 - x[3]); return (x[0]*f, x[2]*f, x[1]*f)
def circle(a, b, c):
    u, v = sub(b, a), sub(c, a); w = cross(u, v); w2 = dot(w, w)
    off = tuple((dot(u, u)*p + dot(v, v)*q)/(2*w2) for p, q in zip(cross(v, w), cross(w, u))); return tuple(x + y for x, y in zip(a, off)), math.sqrt(dot(off, off)), norm(w)
for j, (th0, count) in enumerate(((.55, 24), (1.1, 32), (1.65, 34))):
    for i in range(count):
        pos, rot, sc = [], [], []; q = None; prev = None
        for u in U:
            th = th0 + .3*sin(2*PI*u + 2.1*j); ph = 2*PI*(i/count + u*(1 if j != 1 else -1)/2*(2/count)*round(count/4))
            c, R, nn = circle(*(fibre(th, ph, p) for p in (0, 2*PI/3, 4*PI/3)))
            if prev and dot(prev, nn) < 0: nn = tuple(-x for x in nn)
            q = between((0, 1, 0), nn) if q is None else qmul(between(prev, nn), q); prev = nn
            pos.append(c); rot.append(aa(q)); sc.append((R, R, R))
        d = f'F{j}_{i}'; hue = i/count + .06*j
        s.add(f'<Transform DEF="{d}" translation="{J(*pos[0])}" rotation="{J(*rot[0])}" scale="{J(*sc[0])}">' + sh(ring(1, .016 - .002*j), mat(hsv(hue, .75, .8), hsv(hue, .85, .55))) + '</Transform>')
        s.move('Hopf', U, pos, d); s.turn('Hopf', U, rot, d); s.move('Hopf', U, sc, d, 'scale')
s.save()

# 3 ---- chaos fan: 48 double pendulums, starting 0.0002 rad apart, split into chaos; then time runs backwards and they rejoin
s = Scene('chaos-fan', 'forty-eight double pendulums two ten-thousandths of a radian apart fan out into chaos, then time runs backwards and they become one', 'position="0 -0.4 17" fieldOfView="0.8"', '0.012 0.01 0.025')
def step(y, h, g=9.81):
    def f(y):
        a, b, wa, wb = y; d = a - b; den = 3 - cos(2*d)
        return (wa, wb, (-3*g*sin(a) - g*sin(a - 2*b) - 2*sin(d)*(wb*wb + wa*wa*cos(d)))/den, 2*sin(d)*(2*wa*wa + 2*g*cos(a) + wb*wb*cos(d))/den)
    k1 = f(y); k2 = f([p + h/2*q for p, q in zip(y, k1)]); k3 = f([p + h/2*q for p, q in zip(y, k2)]); k4 = f([p + h*q for p, q in zip(y, k3)])
    return [p + h/6*(a + 2*b + 2*c + d) for p, a, b, c, d in zip(y, k1, k2, k3, k4)]
P, M, SIM, RATE = 48, 320, 14.0, .45; s.clock('Chaos', 2*SIM/RATE); L1 = 3.0
keys = [.5*i/M for i in range(M + 1)]; keys += [1 - k for k in reversed(keys[:-1])]
for p in range(P):
    y = [1.95, 1.95 + 2e-4*p, 0, 0]; A, B = [], []
    for i in range(M + 1):
        A.append((0, 0, 1, y[0])); B.append((0, 0, 1, y[1] - y[0]))
        for _ in range(22): y = step(y, SIM/M/22)
    A += A[-2::-1]; B += B[-2::-1]; hue = p/P*.85; z = (p - P/2)*.045; m = mat(hsv(hue, .8, .9), hsv(hue, .85, .45))
    low = T(bake(T(sh(cyl(.022, L1), m), (0, -L1/2, 0)) + T(sh(sph(.19), m), (0, -L1, 0))), d=f'L{p}')
    up = T(bake(T(sh(cyl(.022, L1), m), (0, -L1/2, 0)) + T(sh(sph(.11), m), (0, -L1, 0))) + T(low, (0, -L1, 0)), r=A[0], d=f'U{p}')
    s.add(T(up, (0, .6, z))); s.turn('Chaos', keys, A, f'U{p}'); s.turn('Chaos', keys, B, f'L{p}')
frame = T(sh(cyl(.22, 2.6), mat('0.7 0.65 0.5')), (0, .6, 0), (1, 0, 0, PI/2))
for k in range(96): frame += T(sh(box(.08, .08, .08), unlit(hsv(.6, .35, .45))), (6.15*cos(2*PI*k/96), .6 + 6.15*sin(2*PI*k/96), -1.4))
s.add(bake(frame)); s.save()

# 4 ---- two faces: one cloud of voxels that reads X3D4 from the front and GLTF from the side
D = 190.0
s = Scene('two-faced-sculpture', 'one sculpture of flying voxels that reads X3D4 from the front and GLTF after a quarter turn, then bursts and reassembles', f'position="0 0 {D:g}" fieldOfView="0.135"', '0.015 0.01 0.03')
FONT = {'X': '10001 10001 01010 00100 01010 10001 10001', '3': '11110 00001 00001 01110 00001 00001 11110', 'D': '11110 10001 10001 10001 10001 10001 11110', '4': '00010 00110 01010 10010 11111 00010 00010',
    'G': '01110 10001 10000 10111 10001 10001 01110', 'L': '10000 10000 10000 10000 10000 10000 11111', 'T': '11111 00100 00100 00100 00100 00100 00100', 'F': '11111 10000 10000 11110 10000 10000 10000'}
def rows(word):
    out = []
    for r in range(7):
        line = '0'.join(FONT[c].split()[r] for c in word); wide = ''.join(b*2 for b in line); out += [[i for i, b in enumerate(wide) if b == '1']]*2
    return out
rnd = random.Random(9); A, B = rows('X3D4'), rows('GLTF'); W = 46; CELL = .56; s.clock('Face', 26); n_ = 0
for y, (a, b) in enumerate(zip(A, B)):
    m = max(len(a), len(b)); bb = (b*3)[:m]; rnd.shuffle(bb); aa_ = (a*3)[:m]
    for u, v in zip(aa_, bb):
        su, sv = (u - (W - 1)/2)*CELL, (v - (W - 1)/2)*CELL; X, Z = su, -sv
        for _ in range(6): X = su*(D - Z)/D; Z = -sv*(D - X)/D
        Y = (6.5 - y)*CELL*(1 - (X + Z)/(2*D)); home = (X, Y, Z)
        th, ph, R = math.acos(rnd.uniform(-1, 1)), rnd.uniform(0, 2*PI), rnd.uniform(18, 34)
        cloud = (R*sin(th)*cos(ph), R*cos(th)*.7, R*sin(th)*sin(ph)*.6); t = rnd.uniform(0, .06); hue = .53 + .35*y/14; d = f'V{n_}'; n_ += 1
        s.add(T(bake(sh(box(.5, .5, .5), mat(hsv(hue, .7, .9), hsv(hue, .75, .55)))), cloud, d=f'M{d}'))
        s.move('Face', [0, .03 + t, .11 + t, .88 + t, .96 + t/2, 1], [cloud, cloud, home, home, cloud, cloud], f'M{d}')
inner = ''.join(s.b); s.b = []; s.add(T(inner, d='Both'))
s.turn('Face', [0, .34, .40, .46, .66, .72, .78, 1], [(0, 1, 0, a) for a in (0, 0, -PI/4, -PI/2, -PI/2, -PI/4, 0, 0)], 'Both')
s.save()

# 5 ---- Life on a torus: Conway's rules on a 32 x 16 doughnut; five gliders circle it and the loop closes exactly
W, H, G = 32, 16, 128
def life(c):
    count = {}
    for x, y in c:
        for dx, dy in itertools.product((-1, 0, 1), repeat=2):
            if dx or dy: p = ((x + dx) % W, (y + dy) % H); count[p] = count.get(p, 0) + 1
    return frozenset(p for p, k in count.items() if k == 3 or (k == 2 and p in c))
GLIDER = [(1, 0), (2, 1), (0, 2), (1, 2), (2, 2)]
def search():
    rnd = random.Random(12)
    # gliders all head the same way, so they never meet (a spaceship added to them collided in every placement tried)
    for want in ([GLIDER]*5,):
        for _ in range(20000):
            cells = set(); ok = True; gx, gy = rnd.choice((1, -1)), rnd.choice((1, -1))
            for pat in want:
                fx, fy = gx, gy; ox, oy = rnd.randrange(W), rnd.randrange(H)
                new = {((ox + fx*x) % W, (oy + fy*y) % H) for x, y in pat}
                if any(abs((a - c + W//2) % W - W//2) < 3 and abs((b - d + H//2) % H - H//2) < 3 for a, b in new for c, d in cells): ok = False; break
                cells |= new
            if not ok: continue
            hist = [frozenset(cells)]
            for g in range(G):
                hist.append(life(hist[-1]))
                if len(hist[-1]) > len(cells) + 3*len(want) or len(hist[-1]) < len(cells) - 2: break
            if len(hist) == G + 1 and hist[-1] == hist[0]: return hist, len(want)
    raise SystemExit('no closing Life pattern found')
hist, objects = search(); assert all(life(hist[g]) == hist[g + 1] for g in range(G)) and hist[G] == hist[0]
s = Scene('life-on-a-torus', "Conway's Game of Life on a 32 by 16 torus: five gliders circle the doughnut, and after 128 generations the loop closes exactly", look((0, 17, 15.5), (0, -.8, 0), .8), '0.008 0.012 0.025')
R1, R2 = 6.2, 2.7
def place(i, j, h):
    # local y = the surface normal, x and z = the two grid directions; z is the cell's width along the ring, which shrinks inward
    u, v = 2*PI*i/W, 2*PI*j/H; q = qmul(qaa((0, 1, 0), -u), qaa((0, 0, 1), v - PI/2))
    return ((R1 + (R2 + h)*cos(v))*cos(u), (R2 + h)*sin(v), (R1 + (R2 + h)*cos(v))*sin(u)), aa(q), 2*PI*(R1 + R2*cos(v))/W*.86
s.clock('Gen', G/4); tiles = ''; torus = ''; ever = set().union(*hist)
for i in range(W):
    for j in range(H):
        p, r, wide = place(i, j, 0); tiles += T(sh(box(.92, .1, wide), mat(hsv(.62, .55, .22 + .08*((i + j) % 2)))), p, r)
        if (i, j) not in ever: continue
        p, r, wide = place(i, j, .34); hue = i/W; keys, vals = [0], [(i, j) in hist[0]]
        for g in range(G):
            a, b = (i, j) in hist[g], (i, j) in hist[g + 1]
            if a != b: keys += [(g + .9)/G, (g + 1)/G]; vals += [a, b]
        if keys[-1] < 1: keys.append(1); vals.append((i, j) in hist[G])
        sc = [(1, 1, 1) if v else (.001, .001, .001) for v in vals]; d = f'C{i}_{j}'
        torus += T(f'<Transform DEF="{d}" scale="{J(*sc[0])}">' + bake(sh(box(.78, .56, wide*.85), mat(hsv(hue, .75, 1), hsv(hue, .8, .75)))) + '</Transform>', p, r); s.move('Gen', keys, sc, d, 'scale')
s.add(T(T(bake(tiles) + torus, d='Donut'), r=(1, 0, 0, .12))); s.clock('Roll', 40); s.spin('Roll', 'Donut'); s.save()
print('life:', objects, 'gliders,', len(ever), 'cells ever alive, populations', min(map(len, hist)), 'to', max(map(len, hist)))
