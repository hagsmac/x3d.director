#!/usr/bin/env python3
"""The Last Orchard of a Dying Star: the user's Director prompt of 2026-11-30, which the Director (Haiku) answered with an empty
reply; written here instead by Claude Code (Opus 5.5). Every count in the prompt is kept."""
import math, os, random, colorsys, json
from html import escape
random.seed(7)
HERE = os.path.dirname(os.path.abspath(__file__))
f = lambda v: ('%.3f' % v).rstrip('0').rstrip('.').replace('-0.000', '0') or '0'
v = lambda *a: ' '.join(f(x) for x in a)
hsv = lambda h, s=0.7, b=1.0: v(*colorsys.hsv_to_rgb(h % 1, s, b))
P2 = 2 * math.pi
out, count = [], dict(channels=0)
def clock(d, cyc, loop=True): out.append(f'<TimeSensor DEF="{d}" cycleInterval="{f(cyc)}"' + (' loop="true"/>' if loop else '/>'))
def route(a, af, b, bf): out.append(f'<ROUTE fromNode="{a}" fromField="{af}" toNode="{b}" toField="{bf}"/>')
def drive(kind, clk, node, field, keys, vals):
    d = f'{node}_{field[0]}i'; out.append(f'<{kind}Interpolator DEF="{d}" key="{" ".join(f(k) for k in keys)}" keyValue="{", ".join(vals)}"/>')
    route(clk, 'fraction_changed', d, 'set_fraction'); route(d, 'value_changed', node, 'set_' + field); count['channels'] += 1
def spin(clk, node, axis='0 1 0', sign=1, phase=0): drive('Orientation', clk, node, 'rotation', [0, .25, .5, .75, 1], [f'{axis} {f(phase + sign * k * math.pi / 2)}' for k in range(5)])
def inst(pts, shape, rots=None, scl=None, cols=None):
    return '<InstancedShapes translation="' + ', '.join(pts) + '"' + (f' rotation="{", ".join(rots)}"' if rots else '') + (f' scale="{", ".join(scl)}"' if scl else '') + (f' color="{", ".join(cols)}"' if cols else '') + f'>{shape}</InstancedShapes>'
def jet(pos, dirn, n, speed, life, size, ramp, angle, force):
    keys = ' '.join(f(i / (len(ramp) - 1)) for i in range(len(ramp)))
    return (f'<ParticleSystem maxParticles="{n}" particleLifetime="{life}" lifetimeVariation="0.3" particleSize="{size} {size}" geometryType="QUAD" colorKey="{keys}"><Appearance><UnlitMaterial emissiveColor="{ramp[0]}"/></Appearance>'
            f'<ConeEmitter containerField="emitter" position="{pos}" direction="{dirn}" angle="{angle}" speed="{speed}" variation="0.3" mass="1" surfaceArea="0"/><ForcePhysicsModel containerField="physics" force="{force}"/><Color color="{", ".join(ramp)}"/></ParticleSystem>')
shape = lambda mat, geo: f'<Shape><Appearance><{mat}/></Appearance>{geo}</Shape>'
unlit = lambda c: f'UnlitMaterial emissiveColor="{c}"'
H = lambda x, z: 0.55 + 0.5 * math.sin(0.62 * x) * math.cos(0.55 * z) + 0.35 * math.sin(0.9 * x + 1.1 * z) + 0.25 * math.cos(1.7 * math.hypot(x, z))

# GROUND: 2400 phyllotaxis terraces, teal valleys to gold peaks
N = 2400; g = ['<Bake>', f'<Transform translation="0 -1.35 0">{shape("Material diffuseColor=%s" % chr(34) + "0.05 0.09 0.11" + chr(34), "<Cylinder radius=%s12.1%s height=%s0.5%s/>" % ((chr(34),) * 4))}</Transform>']
for i in range(N):
    r, a = 11.8 * math.sqrt((i + .5) / N), i * 2.39996323; x, z = r * math.cos(a), r * math.sin(a); h = round(H(x, z) / 0.14) * 0.14; t = min(1, max(0, (h + 0.5) / 2.1))
    g.append(f'<Transform translation="{v(x, (h - 1.2) / 2, z)}" rotation="{v(0, 1, 0, -a)}"><Shape><Appearance><Material diffuseColor="{hsv(0.49 - 0.37 * t, 0.62, 0.22 + 0.6 * t)}"/></Appearance><Box size="{v(0.4, h + 1.2, 0.4)}"/></Shape></Transform>')
# ORCHARD: 36 trees on a double spiral; trunks are baked with the ground
trees = []
for k in range(36):
    t = (k // 2) / 17; r, a = 2.9 + 7.3 * t, (k % 2) * math.pi + t * 2.4 * math.pi; x, z = r * math.cos(a), r * math.sin(a); y = H(x, z); tall = 1.5 + 0.7 * random.random()
    g.append(f'<Transform translation="{v(x, y + tall / 2 - 0.2, z)}"><Shape><Appearance><Material diffuseColor="0.30 0.17 0.12"/></Appearance><Cylinder radius="0.11" height="{f(tall + 0.4)}"/></Shape></Transform><Transform translation="{v(x, y + 0.15, z)}"><Shape><Appearance><Material diffuseColor="0.24 0.13 0.10"/></Appearance><Cone bottomRadius="0.3" height="0.9"/></Shape></Transform>')
    trees.append((x, y + tall, z, t))
out += g + ['</Bake>']
for i, c in enumerate((5, 6.1, 7.3, 8.7)): clock(f'Sway{i}', c)
for i, c in enumerate((4, 5.3, 6.7, 8.2, 9.9)): clock(f'Orb{i}', c)
for k, (x, y, z, t) in enumerate(trees):
    hue = 0.93 + 0.14 * t + 0.03 * (k % 3); blobs = [(0, 0.55, 0, 0.5)] + [(0.46 * math.cos(q * P2 / 7), 0.38 + 0.12 * (q % 2), 0.46 * math.sin(q * P2 / 7), 0.33) for q in range(7)] + [(0.2, 0.95, 0.05, 0.3), (-0.22, 0.88, -0.1, 0.27)]
    crown = '<Bake>' + ''.join(f'<Transform translation="{v(bx, by, bz)}"><Shape><Appearance><Material diffuseColor="{hsv(hue + 0.02 * q, 0.45 + 0.03 * (q % 4), 0.75 + 0.06 * (q % 4))}"/></Appearance><Sphere radius="{f(br)}"/></Shape></Transform>' for q, (bx, by, bz, br) in enumerate(blobs)) + '</Bake>'
    fruit = ''.join(f'<Transform translation="0 0.55 0" rotation="{v(math.cos(q * 1.3 + k), 0, math.sin(q * 1.3 + k), 0.25 + 0.17 * q)}"><Transform DEF="Fr{k}_{q}"><Transform translation="{f(0.95 + 0.06 * q)} 0 0"><Bake><Shape><Appearance><UnlitMaterial emissiveColor="{hsv(0.02 + 0.03 * q, 0.75, 1)}"/></Appearance><Sphere radius="0.085"/></Shape></Bake></Transform></Transform></Transform>' for q in range(5))
    out.append(f'<Transform translation="{v(x, y, z)}"><Transform DEF="Cr{k}"><Transform DEF="Cs{k}">{crown}{fruit}</Transform></Transform></Transform>')
    ph, am = k * 0.61, 0.14
    ks = [i / 8 for i in range(9)]
    drive('Orientation', f'Sway{k % 4}', f'Cr{k}', 'rotation', ks, [f'1 0 0 {f(am * math.sin(P2 * q + ph))}' for q in ks])
    drive('Orientation', f'Sway{(k + 2) % 4}', f'Cs{k}', 'rotation', ks, [f'0 0 1 {f(am * math.sin(P2 * q + ph * 1.7))}' for q in ks])
    for q in range(5): spin(f'Orb{q}', f'Fr{k}_{q}', '0 1 0', 1 if (k + q) % 2 else -1, k * 0.7)

# SKY: the star, five orrery rings, two jets
out.append('<Transform translation="0 9 0"><Transform DEF="Star"><TouchSensor DEF="Touch"/><Shape><Appearance><Material DEF="StarM" diffuseColor="0 0 0" emissiveColor="1 0.82 0.42"/></Appearance><Sphere radius="1.6"/></Shape></Transform></Transform>')
for k, cyc in enumerate((7, 11, 13, 17, 19)):
    rad = 2.9 + 0.85 * k; pts = [v(rad * math.cos(P2 * i / 160), 0.05 * math.sin(i * 0.9), rad * math.sin(P2 * i / 160)) for i in range(160)]
    clock(f'RC{k}', cyc)
    ring = inst(pts, shape(unlit('1 1 1'), f'<Box size="0.07 {f(0.1 + 0.05 * (k % 2))} 0.07"/>'), rots=[v(0, 1, 0, -P2 * i / 160) for i in range(160)], cols=[hsv(0.08 + 0.17 * k + 0.05 * math.sin(i * P2 / 40), 0.7, 0.65 + 0.35 * ((i * 5 // 160) % 2)) for i in range(160)])
    ax = math.cos(k * 1.9), math.sin(k * 1.9)
    out.append(f'<Transform translation="0 9 0"><Transform DEF="Tilt{k}" rotation="{v(ax[0], 0, ax[1], 0.3 + 0.16 * k)}"><Transform DEF="Ring{k}">{ring}</Transform></Transform></Transform>')
    spin(f'RC{k}', f'Ring{k}', '0 1 0', 1 if k % 2 else -1)
for d in (1, -1): out.append('<Transform translation="0 9 0">' + jet(f'0 {1.4 * d} 0', f'0 {d} 0', 12000, 4.6, 1.5, 0.04, ['1 1 1', '0.45 0.65 1', '0.45 0.1 0.8'], 0.1, f'0 {-0.2 * d} 0') + '</Transform>')

# CREATURES: a 64-segment serpent on a (2,3) torus knot; 40 birds in three counter-rotating rings
clock('Serp', 26); S = 64
def knot(u): q = 6.6 + 2.2 * math.cos(3 * u); return q * math.cos(2 * u), 4.6 + 1.25 * math.sin(3 * u), q * math.sin(2 * u)
for i in range(S):
    w = 1.35 * (1 - i / S) ** 0.6 * (1.0 if i else 1.25) + 0.15; keys = [k / 64 for k in range(65)]; pts = [v(*knot(P2 * k - i * 0.021)) for k in keys]
    out.append(f'<Transform DEF="Sg{i}" translation="{pts[0]}"><Bake><Shape><Appearance><Material diffuseColor="{hsv(0.45 + 0.3 * i / S, 0.8, 0.95)}" emissiveColor="{hsv(0.45 + 0.3 * i / S, 0.9, 0.22)}"/></Appearance><Sphere radius="{f(0.2 * w)}"/></Shape></Bake></Transform>')
    drive('Position', 'Serp', f'Sg{i}', 'translation', keys, pts)
for i, c in enumerate((0.9, 1.05, 1.2)): clock(f'Flap{i}', c)
b = 0
for ringi, (n, rad, y, cyc) in enumerate(((14, 8.6, 6.6, 18), (13, 10.6, 7.9, 23), (13, 12.6, 9.4, 29))):
    clock(f'Fly{ringi}', cyc); sg = 1 if ringi % 2 else -1; kids = ''; mine = []
    for j in range(n):
        a = P2 * j / n; mine.append(b); col = hsv(0.55 + 0.1 * ringi + 0.02 * (j % 3), 0.35, 1)
        wing = lambda side: f'<Transform DEF="Wg{b}{side}"><Transform translation="{0.3 if side == "R" else -0.3} 0 0"><Shape><Appearance><Material diffuseColor="{col}"/></Appearance><Box size="0.56 0.03 0.24"/></Shape></Transform></Transform>'
        kids += f'<Transform translation="{v(rad * math.cos(a), 0.35 * math.sin(3 * a), rad * math.sin(a))}" rotation="{v(0, 1, 0, -a + (math.pi if sg > 0 else 0))}"><Shape><Appearance><Material diffuseColor="{col}" emissiveColor="0.12 0.14 0.2"/></Appearance><Box size="0.13 0.13 0.52"/></Shape>{wing("L")}{wing("R")}</Transform>'
        b += 1
    out.append(f'<Transform translation="0 {f(y)} 0"><Transform DEF="Flock{ringi}">{kids}</Transform></Transform>'); spin(f'Fly{ringi}', f'Flock{ringi}', '0 1 0', sg)
    for m in mine:
        for side, s in (('L', -1), ('R', 1)): ks = [i / 8 for i in range(9)]; drive('Orientation', f'Flap{m % 3}', f'Wg{m}{side}', 'rotation', ks, [f'0 0 1 {f(s * (0.15 + 0.6 * math.sin(P2 * q + m)))}' for q in ks])

# WATER: 400 pillars, two interfering travelling waves, each pillar its own interpolator
clock('Tide', 9); keys = [k / 16 for k in range(17)]
for i in range(400):
    r, a = math.sqrt(12.5 ** 2 + (18.6 ** 2 - 12.5 ** 2) * (i + .5) / 400), i * 2.39996323; x, z = r * math.cos(a), r * math.sin(a); d1, d2 = math.hypot(x - 15, z), math.hypot(x + 9, z - 13)
    y = lambda q: -1.45 + 0.38 * math.sin(0.95 * d1 - P2 * q) + 0.32 * math.sin(0.8 * d2 - 2 * P2 * q); pts = [v(x, y(q), z) for q in keys]
    out.append(f'<Transform DEF="Wa{i}" translation="{pts[0]}"><Shape><Appearance><Material diffuseColor="{hsv(0.54 + 0.09 * (r - 12.5) / 6, 0.72, 0.45 + 0.35 * ((i * 7) % 11) / 11)}"/></Appearance><Box size="0.72 1.5 0.72"/></Shape></Transform>')
    drive('Position', 'Tide', f'Wa{i}', 'translation', keys, pts)

# EMBERS: six emitters on moving Transforms
for k in range(6):
    clock(f'Em{k}', 10 + 1.7 * k); keys = [i / 24 for i in range(25)]; rad = 4 + 1.1 * k
    pts = [v(rad * math.cos(P2 * q + k), 2.6 + 1.1 * math.sin(2 * P2 * q + k), rad * math.sin(P2 * q + k)) for q in keys]
    out.append(f'<Transform DEF="Emb{k}" translation="{pts[0]}">' + jet('0 0 0', '0 1 0', 2500, 0.9, 1.8, 0.045, ['1 0.95 0.6', '1 0.6 0.1', '0.8 0.08 0.1'], 3.1, '0 0.5 0') + '</Transform>'); drive('Position', f'Em{k}', f'Emb{k}', 'translation', keys, pts)

# FINALE, on a click on the star, 6 s
clock('Fin', 6, False); route('Touch', 'touchTime', 'Fin', 'startTime')
drive('Position', 'Fin', 'Star', 'scale', [0, .5, 1], ['1 1 1', '2 2 2', '1 1 1'])
drive('Color', 'Fin', 'StarM', 'emissiveColor', [0, .5, 1], ['1 0.82 0.42', '1 0.5 0.3', '1 0.82 0.42'])
for k in range(5):
    ax = math.cos(k * 1.9), math.sin(k * 1.9); a0 = 0.3 + 0.16 * k; drive('Orientation', 'Fin', f'Tilt{k}', 'rotation', [0, .5, 1], [v(ax[0], 0, ax[1], a0), v(ax[0], 0, ax[1], a0 + 1.2), v(ax[0], 0, ax[1], a0)])
for k in range(24):
    out.append(f'<Transform translation="0 5.5 0" rotation="{v(0, 1, 0, P2 * k / 24)}"><Transform DEF="Pet{k}" rotation="0 0 1 -1.45"><Transform translation="1.75 0 0"><Shape><Appearance><Material diffuseColor="{hsv(0.95 + 0.06 * (k % 2), 0.6, 1)}" emissiveColor="{hsv(0.95 + 0.06 * (k % 2), 0.7, 0.3)}"/></Appearance><Box size="3.1 0.04 0.4"/></Shape></Transform></Transform></Transform>')
    drive('Orientation', 'Fin', f'Pet{k}', 'rotation', [0, .45, .6, 1], ['0 0 1 -1.45', '0 0 1 0.35', '0 0 1 0.35', '0 0 1 -1.45'])

PROMPT = open(os.path.join(HERE, 'orchard1.prompt.txt'), encoding='utf8').read().strip()
doc = ('<?xml version="1.0" encoding="UTF-8"?>\n<X3D profile="Immersive" version="4.0"><head><component name="ParticleSystems" level="3"/><meta name="title" content="last-orchard"/>'
       '<meta name="description" content="The Last Orchard of a Dying Star, from the Director prompt that was too big for one reply; written by Claude Code. Click the star for the finale. Heavy with three engines: choose x3d.wgpu only to watch it"/>'
       f'<meta name="kansei:prompt" content="{escape(PROMPT)}"/><meta name="kansei:ai" content="Claude Code (Opus 5.5), not the Director"/></head><Scene>\n'
       '<Viewpoint position="0 12.5 29" orientation="1 0 0 -0.3" fieldOfView="0.85"/><Background skyColor="0.008 0.006 0.028"/><DirectionalLight direction="-0.35 -0.85 -0.4" intensity="0.85"/>\n' + '\n'.join(out) + '\n</Scene></X3D>\n')
open(os.path.join(HERE, '..', 'large', 'last-orchard.x3d'), 'w').write(doc); print(len(doc), count, b, 'birds')
