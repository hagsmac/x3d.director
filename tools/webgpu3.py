#!/usr/bin/env python3
"""Three showpieces for the WebGPU edition: InstancedShapes (project extension), ParticleSystem, both with ROUTEs."""
import math, os, random, colorsys
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'large')
random.seed(40)
f = lambda v: ('%.3f' % v).rstrip('0').rstrip('.') or '0'
v = lambda *a: ' '.join(f(x) for x in a)
def hsv(h, s=0.7, b=1.0): return v(*colorsys.hsv_to_rgb(h % 1, s, b))
def doc(name, desc, body, eye, rot='', fov=0.7854, sky='0.005 0.008 0.03'):
    x = f'<?xml version="1.0" encoding="UTF-8"?>\n<X3D profile="Immersive" version="4.0"><head><component name="ParticleSystems" level="3"/><meta name="title" content="{name}"/><meta name="description" content="{desc}"/></head><Scene>\n<Viewpoint position="{eye}"{rot} fieldOfView="{fov}"/><Background skyColor="{sky}"/><DirectionalLight direction="-0.4 -0.8 -0.5" intensity="0.8"/>\n{body}\n</Scene></X3D>\n'
    open(os.path.join(OUT, name + '.x3d'), 'w').write(x); print(name, len(x))
def spin(name, clock, axis='0 1 0', sign=1):
    return f'<OrientationInterpolator DEF="{name}I" key="0 0.25 0.5 0.75 1" keyValue="{", ".join(axis + " " + f(sign * k * math.pi / 2) for k in range(5))}"/><ROUTE fromNode="{clock}" fromField="fraction_changed" toNode="{name}I" toField="set_fraction"/><ROUTE fromNode="{name}I" fromField="value_changed" toNode="{name}" toField="rotation"/>'
def inst(pts, rots, scl, cols, shape):
    return f'<InstancedShapes translation="{", ".join(pts)}"' + (f' rotation="{", ".join(rots)}"' if rots else '') + (f' scale="{", ".join(scl)}"' if scl else '') + (f' color="{", ".join(cols)}"' if cols else '') + f'>{shape}</InstancedShapes>'
def jet(pos, dirn, n, speed, life, size, ramp, angle=0.35, force='0 -5 0', wind='', floor=''):
    keys = ' '.join(f(i / (len(ramp) - 1)) for i in range(len(ramp)))
    return (f'<ParticleSystem maxParticles="{n}" particleLifetime="{life}" lifetimeVariation="0.3" particleSize="{size} {size}" geometryType="QUAD" colorKey="{keys}"><Appearance><UnlitMaterial emissiveColor="{ramp[0]}"/></Appearance>'
            f'<ConeEmitter containerField="emitter" position="{pos}" direction="{dirn}" angle="{angle}" speed="{speed}" variation="0.3" mass="1" surfaceArea="0"/>'
            f'<ForcePhysicsModel containerField="physics" force="{force}"/>{wind}{floor}<Color color="{", ".join(ramp)}"/></ParticleSystem>')

# 1. a phyllotaxis dome of 2400 instanced pins around a 50 000 particle forge, ringed by clicked braziers
N = 2400; P, R, S, C = [], [], [], []
for i in range(N):
    a = i * 2.39996323; r = 0.19 * math.sqrt(i) + 1.4; h = 0.25 + 0.9 * (0.5 + 0.5 * math.sin(r * 2.1))
    P.append(v(r * math.cos(a), -2 + h / 2, r * math.sin(a))); S.append(v(1, h, 1)); C.append(hsv(0.6 + 0.012 * r + 0.03 * math.sin(a * 3), 0.75, 0.35 + 0.5 * h)); R.append(v(0, 1, 0, -a))
B = '<TimeSensor DEF="T" cycleInterval="24" loop="true"/><TimeSensor DEF="U" cycleInterval="9" loop="true"/>'
B += '<Transform DEF="Field">' + inst(P, R, S, C, '<Shape><Appearance><Material diffuseColor="1 1 1"/></Appearance><Box size="0.17 1 0.17"/></Shape>') + '</Transform>' + spin('Field', 'T')
B += jet('0 -1.8 0', '0 1 0', 50000, 7.5, 2.6, 0.06, ['1 1 0.75', '1 0.55 0.1', '0.8 0.12 0.05', '0.25 0.03 0.3'], 0.3, '0 -5 0', '', '<BoundedPhysicsModel containerField="physics"><Box size="60 4.4 60"/></BoundedPhysicsModel>')
for k in range(3):
    rr = 3.2 + k * 1.1; n = 120
    pts = [v(rr * math.cos(2 * math.pi * i / n), 0, rr * math.sin(2 * math.pi * i / n)) for i in range(n)]; cols = [hsv(0.08 + 0.5 * i / n + k * 0.2, 0.6) for i in range(n)]
    B += f'<Transform translation="0 {f(1.2 + k * 0.5)} 0" rotation="{["1 0 0 0.35", "0 0 1 0.5", "1 0 1 -0.6"][k]}"><Transform DEF="Ring{k}">' + inst(pts, [], [], cols, '<Shape><Appearance><UnlitMaterial emissiveColor="1 1 1"/></Appearance><Sphere radius="0.06"/></Shape>') + '</Transform></Transform>' + spin(f'Ring{k}', 'U' if k % 2 else 'T', '0 1 0', 1 if k % 2 else -1)
doc('particle-forge', '2400 instanced pins turn under a 50 000 particle GPU fountain, inside three instanced rings', B, '0 5.5 15', ' orientation="1 0 0 -0.36"')

# 2. a spiral galaxy: 6000 instanced stars in 3 differentially rotating shells, a jet from each pole
B = ''
for k, (n, cyc) in enumerate([(1200, 10), (2000, 18), (2800, 30)]):
    P, S, C = [], [], []
    for i in range(n):
        r = 0.8 + k * 2.1 + 2.1 * random.random(); arm = random.randrange(4) * math.pi / 2; a = arm + 0.55 * r + random.gauss(0, 0.16); z = random.gauss(0, 0.28 / (0.5 + 0.3 * r))
        P.append(v(r * math.cos(a), z, r * math.sin(a))); s = 0.4 + 1.6 * random.random() ** 3; S.append(v(s, s, s)); C.append(hsv(0.62 - 0.07 * r + 0.05 * random.random() if r > 2 else 0.1, 0.3 + 0.06 * r, 1))
    B += f'<TimeSensor DEF="G{k}" cycleInterval="{cyc}" loop="true"/><Transform DEF="Shell{k}">' + inst(P, [], S, C, '<Shape><Appearance><UnlitMaterial emissiveColor="1 1 1"/></Appearance><Box size="0.045 0.045 0.045"/></Shape>') + '</Transform>' + spin(f'Shell{k}', f'G{k}')
B += '<Shape><Appearance><UnlitMaterial emissiveColor="1 0.93 0.75"/></Appearance><Sphere radius="0.42"/></Shape>'
for d, c in ((1, '0.5 0.8 1'), (-1, '0.8 0.5 1')):
    B += jet('0 0 0', f'0 {d} 0', 30000, 5, 1.6, 0.035, ['1 1 1', c, '0.1 0.1 0.6'], 0.09, f'0 {-0.2 * d} 0')
doc('instanced-galaxy', '6000 instanced stars in three shells that rotate at their own rates, with 60 000 particle polar jets', B, '0 6 12', ' orientation="1 0 0 -0.46"', sky='0 0 0.01')

# 3. comet garden: 9 emitters on moving Transforms over a 1600-pin instanced sea, click the sun to send the shockwave ring
P, S, C = [], [], []
for i in range(40):
    for j in range(40):
        x, z = (i - 19.5) * 0.42, (j - 19.5) * 0.42; h = 0.15 + 0.35 * (1 + math.sin(x * 1.1) * math.cos(z * 0.9)); P.append(v(x, -2.4 + h / 2, z)); S.append(v(1, h, 1)); C.append(hsv(0.5 + 0.1 * h + 0.02 * i / 40, 0.6, 0.25 + 0.5 * h))
B = inst(P, [], S, C, '<Shape><Appearance><Material diffuseColor="1 1 1"/></Appearance><Box size="0.36 1 0.36"/></Shape>')
for k in range(9):
    cyc = 6 + k * 0.9; r = 2.4 + 0.55 * k; y = 0.3 + 0.25 * (k % 4); q = 24; ph = 2 * math.pi * k / 9
    keys = ' '.join(f(i / q) for i in range(q + 1)); vals = ', '.join(v(r * math.cos(ph + 2 * math.pi * i / q), y + 0.7 * math.sin(2 * (ph + 2 * math.pi * i / q)), 0.75 * r * math.sin(ph + 2 * math.pi * i / q)) for i in range(q + 1))
    B += f'<TimeSensor DEF="C{k}" cycleInterval="{f(cyc)}" loop="true"/><Transform DEF="Comet{k}"><Shape><Appearance><UnlitMaterial emissiveColor="{hsv(k / 9, 0.4)}"/></Appearance><Sphere radius="0.13"/></Shape>' + jet('0 0 0', '0 1 0', 3000, 1.4, 1.4, 0.05, ['1 1 1', hsv(k / 9, 0.75), hsv(k / 9 + 0.1, 0.9, 0.35)], 3.1, '0 -1.2 0') + f'</Transform><PositionInterpolator DEF="CI{k}" key="{keys}" keyValue="{vals}"/><ROUTE fromNode="C{k}" fromField="fraction_changed" toNode="CI{k}" toField="set_fraction"/><ROUTE fromNode="CI{k}" fromField="value_changed" toNode="Comet{k}" toField="translation"/>'
n = 72; pts = [v(math.cos(2 * math.pi * i / n), 0, math.sin(2 * math.pi * i / n)) for i in range(n)]
B += '<Transform DEF="Sun"><TouchSensor DEF="Touch"/><Shape><Appearance><Material DEF="SunM" diffuseColor="0 0 0" emissiveColor="1 0.8 0.3"/></Appearance><Sphere radius="0.6"/></Shape></Transform>'
B += '<Transform DEF="Wave" scale="0.5 0.5 0.5">' + inst(pts, [], [], [hsv(0.1 + 0.05 * math.sin(i)) for i in range(n)], '<Shape><Appearance><UnlitMaterial emissiveColor="1 1 1"/></Appearance><Box size="0.06 0.06 0.06"/></Shape>') + '</Transform>'
B += '<TimeSensor DEF="W" cycleInterval="2.5"/><PositionInterpolator DEF="WI" key="0 0.5 1" keyValue="0.5 0.5 0.5, 5 5 5, 0.5 0.5 0.5"/><ColorInterpolator DEF="WC" key="0 0.2 1" keyValue="1 0.8 0.3, 1 0.2 0.5, 1 0.8 0.3"/>'
for a, b, c, d in (('Touch', 'touchTime', 'W', 'startTime'), ('W', 'fraction_changed', 'WI', 'set_fraction'), ('W', 'fraction_changed', 'WC', 'set_fraction'), ('WI', 'value_changed', 'Wave', 'scale'), ('WC', 'value_changed', 'SunM', 'emissiveColor')): B += f'<ROUTE fromNode="{a}" fromField="{b}" toNode="{c}" toField="{d}"/>'
doc('comet-garden', 'nine comets trail 27 000 GPU particles over a 1600-pin instanced sea; click the sun to send a wave', B, '0 5 13', ' orientation="1 0 0 -0.36"')
