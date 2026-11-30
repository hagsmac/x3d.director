#!/usr/bin/env python3
"""Six colossal scenes (3,000 to 12,000 pieces): python3 tools/colossal6.py -> large/*.x3d

Written in the Director's own shorthand, <Repeat> and <Bake>, which the page expands to plain X3D. Deterministic."""
import pathlib
OUT = pathlib.Path(__file__).resolve().parent.parent / 'large'; OUT.mkdir(exist_ok=True)
def save(name, desc, view, sky, body, light='-0.4 -0.8 -0.5'):
    (OUT / f'{name}.x3d').write_text(f'<?xml version="1.0" encoding="UTF-8"?>\n<X3D profile="Interactive" version="4.0"><head><meta name="title" content="{name}"/><meta name="description" content="{desc}"/></head><Scene>\n'
        f'<Background skyColor="{sky}"/><Viewpoint {view}/><DirectionalLight direction="{light}"/>\n{body.strip()}\n</Scene></X3D>\n')
R = lambda a, b, c, d: f'<ROUTE fromNode="{a}" fromField="{b}" toNode="{c}" toField="{d}"/>'
def drive(ts, kind, i, key, kv, to, field): return f'<{kind} DEF="{i}" key="{key}" keyValue="{kv}"/>' + R(ts, 'fraction_changed', i, 'set_fraction') + R(i, 'value_changed', to, field)
move = lambda ts, i, key, kv, to, f='translation': drive(ts, 'PositionInterpolator', i, key, kv, to, f)
turn = lambda ts, i, key, kv, to: drive(ts, 'OrientationInterpolator', i, key, kv, to, 'rotation')
tint = lambda ts, i, key, kv, to, f='set_emissiveColor': drive(ts, 'ColorInterpolator', i, key, kv, to, f)
def spin(ts, i, to, ax='0 1 0', sg=''): return turn(ts, i, '0 0.25 0.5 0.75 1', ', '.join(f'{ax} {{{sg}{k}*pi/2}}' for k in range(5)), to)
def clock(d, sec): return f'<TimeSensor DEF="{d}" cycleInterval="{sec}" loop="true"/>'
def mat(c, e=None, d=None): return f'<Material{f" DEF={chr(34)}{d}{chr(34)}" if d else ""} diffuseColor="{c}"' + (f' emissiveColor="{e}"' if e else '') + '/>'
def sh(geo, m): return f'<Shape><Appearance>{m}</Appearance>{geo}</Shape>'
box = lambda x, y, z: f'<Box size="{x} {y} {z}"/>'
sph = lambda r: f'<Sphere radius="{r}"/>'
cyl = lambda r, h: f'<Cylinder radius="{r}" height="{h}"/>'
cone = lambda r, h: f'<Cone bottomRadius="{r}" height="{h}"/>'
def T(inner, t=None, r=None, d=None, s=None): return '<Transform' + (f' DEF="{d}"' if d else '') + (f' translation="{t}"' if t else '') + (f' rotation="{r}"' if r else '') + (f' scale="{s}"' if s else '') + f'>{inner}</Transform>'
def rep(v, n, inner): return f'<Repeat var="{v}" count="{n}">{inner}</Repeat>'
E8 = [k / 8 for k in range(9)]; K8 = ' '.join(f'{k:g}' for k in E8)

# 1 ---- megacity: 60 x 60 blocks of stacked towers, lit window bands on 8 pulsing materials, sky traffic, a ringed spire
X, Z = '(1.15*i-33.9+0.9*floor(i/6)-4.1)', '(1.15*j-33.9+0.9*floor(j/6)-4.1)'
D2 = f'({X}^2+{Z}^2)'; H = f'((0.4+(0.35+0.65*rand(i*11+j*57))*13*exp(0-{D2}/420)+1.1*rand(i*7+j*131))*step(14,{D2})+0.02)'
win = '{floor(8*rand(i*17+j*5))}'
tower = T(sh(box('0.82', f'{{{H}}}', '0.82'), mat('{hsv(0.56+0.2*rand(i+j*3),0.45,0.12+0.3*rand(i*j+3))}')), f'{{{X}}} {{{H}/2}} {{{Z}}}') \
    + T(sh(box('0.5', f'{{{H}*0.4}}', '0.5'), mat('{hsv(0.6,0.2,0.4)}')), f'{{{X}}} {{{H}*1.15}} {{{Z}}}') \
    + T(sh(box('0.85', f'{{0.06+{H}*0.12}}', '0.85'), f'<Material USE="Win{win}"/>'), f'{{{X}}} {{{H}*(0.25+0.5*rand(i*3+j))}} {{{Z}}}')
body = '<Bake>' + T(sh(box(92, .2, 92), mat('0.05 0.05 0.07')), '0 -0.1 0') \
    + rep('w', 8, T(sh(box(.1, .1, .1), mat('0.1 0.1 0.1', '{hsv(0.08+0.1*w,0.6,0.8)}', 'Win{w}')), '{w} -1 0')) + rep('i', 60, rep('j', 60, tower)) + '</Bake>'
body += rep('w', 8, clock('WC{w}', '{3+0.8*w}') + tint('WC{w}', 'WI{w}', '0 0.2 {0.4+0.04*w} 1', '{hsv(0.08+0.1*w,0.6,0.8)}, {hsv(0.5+0.06*w,0.7,0.25)}, {hsv(0.1+0.05*w,0.4,1)}, {hsv(0.08+0.1*w,0.6,0.8)}', 'Win{w}'))
body += rep('q', 12, clock('LC{q}', '{16+3*q}') + T('<Bake>' + rep('c', 40, T(sh(box(.5, .14, .22), mat('0.1 0.1 0.12', '{hsv(0.55*step(1,mod(q,2))+0.02*q,0.8,0.9)}')), '{(7+2.6*q)*cos(2*pi*c/40+0.08*rand(c+q))} {7+0.9*mod(q*5,7)+0.3*rand(c*q)} {(7+2.6*q)*sin(2*pi*c/40+0.08*rand(c+q))}', '0 1 0 {pi/2-2*pi*c/40}')) + '</Bake>', d='Lane{q}')
            + turn('LC{q}', 'LI{q}', '0 0.25 0.5 0.75 1', ', '.join(f'0 1 0 {{(1-2*mod(q,2))*{k}*pi/2}}' for k in range(5)), 'Lane{q}'))
body += '<Bake>' + rep('k', 14, T(sh(cyl('{1.6-0.1*k}', 1.15), mat('{hsv(0.6,0.2,0.35+0.03*k)}')), '0 {0.6+1.15*k} 0')) + T(sh(cone(.3, 4), mat('0.9 0.9 1', '0.5 0.5 0.7')), '0 18.5 0') + '</Bake>'
body += rep('r', 7, clock('SC{r}', '{4+r}') + T('<Bake>' + rep('k', 28, T(sh(box(.5, .12, .16), mat('0.2 0.2 0.25', '{hsv(0.5+0.05*r,0.8,0.8)}')), '{(2.2+0.28*r)*cos(2*pi*k/28)} 0 {(2.2+0.28*r)*sin(2*pi*k/28)}', '0 1 0 {pi/2-2*pi*k/28}')) + '</Bake>', '0 {3+2*r} 0', d='Halo{r}')
            + turn('SC{r}', 'SI{r}', '0 0.25 0.5 0.75 1', ', '.join(f'{{0.25*sin(r)}} 1 {{0.25*cos(r)}} {{(1-2*mod(r,2))*{k}*pi/2}}' for k in range(5)), 'Halo{r}'))
body += rep('a', 36, clock('AC{a}', '{11+0.7*mod(a*7,13)}') + T('<Bake>' + T(sh(sph(.5), mat('{hsv(a/36,0.5,0.8)}')), s='1.9 0.7 0.7') + T(sh(box(.7, .2, .3), mat('0.3 0.3 0.35', '0.6 0.5 0.2')), '0 -0.4 0') + T(sh(box(.4, .6, .06), mat('0.8 0.3 0.2')), '-0.85 0.1 0') + '</Bake>', d='Ship{a}')
            + move('AC{a}', 'AI{a}', K8, ', '.join(f'{{(10+a*0.75)*cos(2*pi*{k}+a*2.4)}} {{9+4*rand(a)+sin(4*pi*{k}+a)}} {{(10+a*0.75)*sin(2*pi*{k}+a*2.4)}}' for k in E8), 'Ship{a}'))
save('megacity', '10,800 tower blocks with pulsing windows, 480 cars on twelve sky lanes, 36 airships, and a spire in seven counter-rotating halos', 'position="0 22 50" orientation="1 0 0 -0.32" fieldOfView="0.8"', '0.02 0.02 0.07', body)

# 2 ---- spiral galaxy: 36 rings in differential rotation, 4 arms, every ring one baked mesh of 150 stars; planets, jets, a pulsing core
star = T(sh(box('{0.05+0.1*rand(s*3+g)}', '{0.05+0.1*rand(s*5+g)}', '{0.05+0.1*rand(s*7+g)}'), '<UnlitMaterial emissiveColor="{hsv(0.6+0.5*rand(s+g*9)-0.012*g,0.25+0.5*rand(s*2),0.35+0.65*rand(s*11+g))}"/>'),
         '{(1.4+0.42*g+0.5*rand(s*13+g))*cos(pi/2*mod(s,4)+0.17*g+1.1*(rand(s*17+g)-0.5)*rand(s*19))} {(rand(s*23+g)-0.5)*(0.2+1.6*exp(0-g/7))} {(1.4+0.42*g+0.5*rand(s*13+g))*sin(pi/2*mod(s,4)+0.17*g+1.1*(rand(s*17+g)-0.5)*rand(s*19))}')
body = rep('g', 36, clock('GC{g}', '{9+1.1*g}') + T('<Bake>' + rep('s', 150, star) + '</Bake>', d='Ring{g}') + spin('GC{g}', 'GI{g}', 'Ring{g}', sg='-'))
body += clock('Core', 2.6) + T('<Bake>' + T(sh(sph(1), '<UnlitMaterial emissiveColor="1 0.85 0.55"/>')) + rep('k', 160, T(sh(box(.1, .1, .1), '<UnlitMaterial emissiveColor="{hsv(0.09,0.5,0.6+0.4*rand(k))}"/>'), '{1.5*rand(k)*cos(k*2.4)} {1.1*(rand(k*3)-0.5)} {1.5*rand(k)*sin(k*2.4)}')) + '</Bake>', d='Heart') + move('Core', 'CoreI', '0 0.15 0.4 1', '1 1 1 1.25 1.25 1.25 0.95 0.95 0.95 1 1 1', 'Heart', 'scale')
body += clock('JC', 3.1) + rep('j', 2, T('<Bake>' + rep('k', 70, T(sh(box('{0.05+0.004*k}', .12, '{0.05+0.004*k}'), '<UnlitMaterial emissiveColor="{hsv(0.6,0.8-0.008*k,1-0.011*k)}"/>'), '{0.004*k*cos(k*1.3)} {(1-2*j)*(1+0.13*k)} {0.004*k*sin(k*1.3)}')) + '</Bake>', d='Jet{j}') + turn('JC', 'JI{j}', '0 0.25 0.5 0.75 1', '0 1 0 0, 0.1 1 0 1.5708, 0 1 0.1 3.14159, 0.1 1 0 4.71239, 0 1 0 6.28319', 'Jet{j}'))
body += rep('p', 90, clock('PC{p}', '{6+0.23*p}') + T('<Bake>' + T(sh(sph('{0.14+0.14*rand(p)}'), mat('{hsv(rand(p*3),0.6,1)}', '{hsv(rand(p*3),0.6,0.35)}'))) + rep('m', 5, T(sh(box(.06, .06, .06), mat('0.9 0.9 0.9', '0.4 0.4 0.4')), '{0.42*cos(m*1.257)} 0 {0.42*sin(m*1.257)}')) + '</Bake>', d='World{p}')
            + move('PC{p}', 'PI{p}', K8, ', '.join(f'{{(3+0.15*p)*cos(0-2*pi*{k}+p*2.4)}} {{(1.5+2*rand(p))*sin(2*pi*{k}+p)}} {{(3+0.15*p)*sin(0-2*pi*{k}+p*2.4)}}' for k in E8), 'World{p}'))
save('spiral-galaxy', '36 star rings in differential rotation around a pulsing core, 90 worlds on tilted orbits with their own moons, and two precessing jets', 'position="0 13 22" orientation="1 0 0 -0.53" fieldOfView="0.8"', '0 0 0.015', body)

# 3 ---- dyson: 16 nested tilted shells, each a lattice of panels, round a breathing star; couriers between them
body = clock('Sun', 3.7) + T('<Bake>' + T(sh(sph(1.7), '<UnlitMaterial emissiveColor="1 0.8 0.35"/>')) + rep('k', 120, T(sh(cone(.16, '{0.5+0.6*rand(k)}'), '<UnlitMaterial emissiveColor="{hsv(0.06+0.06*rand(k),0.8,1)}"/>'), '{1.75*sqrt(1-((2*k+1)/120-1)^2)*cos(k*2.4)} {1.75*((2*k+1)/120-1)} {1.75*sqrt(1-((2*k+1)/120-1)^2)*sin(k*2.4)}')) + '</Bake>', d='Star') + move('Sun', 'SunI', '0 0.2 0.55 1', '1 1 1 1.14 1.14 1.14 0.96 0.96 0.96 1 1 1', 'Star', 'scale')
N = 220; U = f'((2*k+1)/{N}-1)'; RD = '(2.8+0.46*h)'; GAP = f'(step(0.35,abs({U}))+step(0.5,rand(k+h*31)))'
panel = T(T(sh(box('{0.2+0.028*h}', .03, '{0.16+0.03*h}'), mat('{hsv(0.08+0.035*h,0.55,0.35+0.5*rand(k*h+3))}', '{hsv(0.08+0.035*h,0.8,0.12*step(0.8,rand(k+h)))}'))), f'{{{RD}*sqrt(1-{U}^2)*cos(k*2.39996)}} {{{RD}*{U}}} {{{RD}*sqrt(1-{U}^2)*sin(k*2.39996)}}', f'{{sin(k*2.39996)}} 0 {{0-cos(k*2.39996)}} {{0-atan2(sqrt(1-{U}^2),{U})}}')
body += rep('h', 16, clock('DC{h}', '{8+1.6*h}') + T(T('<Bake>' + rep('k', N, panel) + '</Bake>', d='Shell{h}'), r='{sin(h)} 0 {cos(h)} {0.35*mod(h*3,5)/5}')
            + turn('DC{h}', 'DI{h}', '0 0.25 0.5 0.75 1', ', '.join(f'0 1 0 {{(1-2*mod(h,2))*{k}*pi/2}}' for k in range(5)), 'Shell{h}'))
body += rep('c', 140, clock('VC{c}', '{4+0.07*c}') + T('<Bake>' + T(sh(box(.22, .06, .1), mat('0.8 0.85 0.9', '0.2 0.25 0.3'))) + T(sh(cone(.06, .16), mat('1 0.4 0.1', '1 0.4 0.1')), '-0.18 0 0', '0 0 1 1.57') + T(sh(box(.04, .03, .34), mat('0.5 0.6 0.9')), '-0.03 0 0') + '</Bake>', d='Ship{c}')
            + move('VC{c}', 'VI{c}', K8, ', '.join(f'{{(6+4.5*rand(c)+1.2*sin(4*pi*{k}))*cos(2*pi*{k}+c*2.4)}} {{6*(rand(c*3)-0.5)+1.5*sin(2*pi*{k}+c)}} {{(6+4.5*rand(c)+1.2*sin(4*pi*{k}))*sin(2*pi*{k}+c*2.4)}}' for k in E8), 'Ship{c}'))
save('dyson-swarm', '3,520 panels on sixteen nested counter-rotating shells round a breathing star, with 140 couriers on their own paths', 'position="0 8 23" orientation="1 0 0 -0.33" fieldOfView="0.8"', '0.005 0.005 0.02', body)

# 4 ---- robot factory: 72 arms of 4 nested joints, 12 conveyor lines of moving crates, a baked hall of columns, trusses and lamps
PX, PZ = '(2.6*a-14.3)', '(3.2*b-8)'
arm = T('<Bake>' + T(sh(cyl(.42, .3), mat('0.25 0.27 0.3')), '0 0.15 0') + T(sh(box(.5, .5, .5), mat('{hsv(0.09+0.08*mod(b,3),0.85,0.9)}')), '0 0.5 0') + rep('v', 6, T(sh(cyl(.05, .1), mat('0.1 0.1 0.1')), '{0.34*cos(v*pi/3)} 0.33 {0.34*sin(v*pi/3)}')) + '</Bake>'
    + T('<Bake>' + T(sh(box(.26, 1.3, .3), mat('{hsv(0.09+0.08*mod(b,3),0.85,0.85)}')), '0 0.65 0') + T(sh(cyl(.22, .5), mat('0.2 0.2 0.22')), r='1 0 0 1.5708') + T(sh(box(.06, 1.1, .36), mat('0.15 0.15 0.15')), '0.1 0.6 0') + '</Bake>'
        + T('<Bake>' + T(sh(box(1.1, .2, .24), mat('{hsv(0.09+0.08*mod(b,3),0.75,0.95)}')), '0.55 0 0') + T(sh(cyl(.18, .44), mat('0.2 0.2 0.22')), r='1 0 0 1.5708') + T(sh(box(.8, .05, .3), mat('0.12 0.12 0.12')), '0.5 0.12 0') + '</Bake>'
            + T('<Bake>' + T(sh(cyl(.1, .3), mat('0.6 0.6 0.65')), '0 -0.15 0') + rep('f', 3, T(sh(box(.05, .28, .09), mat('0.8 0.8 0.85')), '{0.14*cos(f*2.094)} -0.4 {0.14*sin(f*2.094)}')) + T(sh(sph(.07), mat('0.1 0.1 0.1', '1 0.3 0.1')), '0 -0.32 0') + '</Bake>', '1.12 0 0', d='W{a}_{b}'), '0 1.3 0', d='E{a}_{b}'), '0 0.7 0', d='S{a}_{b}'),
    f'{{{PX}}} 0 {{{PZ}}}', d='B{a}_{b}')
P = '(0.6*a+1.1*b)'
body = rep('c', 6, clock('FC{c}', '{3.2+0.5*c}'))
fc = 'FC{mod(a+2*b,6)}'
def joint(n, ax, a0, amp, ph): return turn(fc, f'{n}I{{a}}_{{b}}', '0 0.18 0.4 0.55 0.8 1', ', '.join(f'{ax} {{{a0}+{amp}*sin(2*pi*{k}+{P}+{ph})}}' for k in (0, .18, .4, .55, .8, 1)), f'{n}{{a}}_{{b}}')
body += rep('a', 12, rep('b', 6, arm + joint('B', '0 1 0', 0, 1.0, 0) + joint('S', '0 0 1', -.25, .35, 1) + joint('E', '0 0 1', .1, .55, 2.2) + joint('W', '1 0 0', 0, .7, .5)))
body += rep('l', 5, clock('KC{l}', '{7+l}') + rep('c', 16, T('<Bake>' + T(sh(box(.5, .4, .5), mat('{hsv(0.07+0.5*step(0.5,rand(c+l*5)),0.5,0.75)}'))) + T(sh(box(.52, .06, .12), mat('0.9 0.85 0.6'))) + T(sh(box(.12, .06, .52), mat('0.9 0.85 0.6'))) + '</Bake>', d='Crate{l}_{c}')
    + move('KC{l}', 'KI{l}_{c}', '0 1', '{(1-2*mod(l,2))*(2.1*c-17)} 0.62 {3.2*l-6.4} {(1-2*mod(l,2))*(2.1*c-14.9)} 0.62 {3.2*l-6.4}', 'Crate{l}_{c}')))
body += '<Bake>' + T(sh(box(44, .2, 30), mat('0.16 0.17 0.19')), '0 -0.1 0') + rep('l', 5, T(sh(box(38, .12, .9), mat('0.08 0.08 0.09')), '0 0.35 {3.2*l-6.4}') + rep('r', 90, T(sh(cyl(.07, .95), mat('0.45 0.46 0.5')), '{0.42*r-18.7} 0.38 {3.2*l-6.4}', '1 0 0 1.5708')) + rep('g', 24, T(sh(box(.12, .35, .9), mat('0.3 0.3 0.1')), '{1.6*g-18.4} 0.17 {3.2*l-6.4}'))) \
    + rep('p', 14, T(sh(box(.5, 11, .5), mat('0.3 0.2 0.16')), '{3.2*p-20.8} 5.5 -13') + rep('u', 9, T(sh(box(.54, .08, .54), mat('0.8 0.7 0.1')), '{3.2*p-20.8} {0.5+0.35*u} -13'))) \
    + rep('p', 14, T(sh(box(.14, .5, 26), mat('0.25 0.25 0.28')), '{3.2*p-20.8} 11 0') + rep('u', 30, T(sh(box(.08, 1.1, .08), mat('0.35 0.35 0.38')), '{3.2*p-20.8} 11.5 {0.88*u-12.8}', '1 0 0 {0.7*(1-2*mod(u,2))}'))) \
    + rep('p', 26, rep('q', 14, T(sh(box(1.5, .7, .1), mat('0.2 0.3 0.4', '{hsv(0.56,0.4,0.15+0.3*rand(p*q+p))}')), '{1.6*p-20} {0.6+0.78*q} -13.4'))) + '</Bake>'
body += clock('LampC', 4) + '<Bake>' + T(sh(box(.1, .1, .1), mat('0.1 0.1 0.1', '1 0.95 0.8', 'Lamp')), '0 -2 0') + rep('p', 14, rep('q', 4, T(sh(box(1.2, .1, .5), '<Material USE="Lamp"/>'), '{3.2*p-20.8} 10.4 {5*q-8}'))) + '</Bake>' + tint('LampC', 'LampI', '0 0.1 0.6 1', '1 0.95 0.8, 0.7 0.75 0.9, 1 0.8 0.5, 1 0.95 0.8', 'Lamp')
save('robot-factory', '72 robot arms of four nested joints, 80 crates on five conveyors, and a hall of columns, trusses, rollers and windows', 'position="0 8 18.5" orientation="1 0 0 -0.33" fieldOfView="0.8"', '0.03 0.035 0.05', body)

# 5 ---- murmuration: 420 birds on one evolving flock path, over a terrain of 1,600 blocks, 700 trees and a lake
th = lambda k: f'(2*pi*{k}+0.0045*b+0.5*rand(b))'
fx = lambda k: f'(11*sin{th(k)}+4*sin(2*{th(k)}+1)+3.6*(rand(b*3)-0.5)*(1.2+sin{th(k)}))'
fy = lambda k: f'(9+2.6*sin(2*{th(k)})+3*(rand(b*5)-0.5)*(1.3+cos{th(k)}))'
fz = lambda k: f'(7*cos{th(k)}-2+3.6*(rand(b*7)-0.5)*(1.2+sin(2*{th(k)})))'
K12 = [round(k / 12, 4) for k in range(13)]
body = clock('Flock', 14) + clock('Flap', .9)
body += rep('b', 420, T('<Bake>' + T(sh(sph(.1), mat('0.12 0.11 0.14')), s='2 0.8 0.8') + T(sh(box(.14, .02, .42), mat('{hsv(0.65,0.25,0.22+0.1*rand(b))}')), '0 0.05 0.2', '1 0 0 {0-0.5+0.9*rand(b)}') + T(sh(box(.14, .02, .42), mat('{hsv(0.65,0.25,0.22+0.1*rand(b))}')), '0 0.05 -0.2', '1 0 0 {0.5-0.9*rand(b)}') + T(sh(box(.16, .02, .12), mat('0.1 0.1 0.12')), '-0.24 0 0') + '</Bake>', d='Bird{b}')
    + move('Flock', 'BI{b}', ' '.join(f'{k:g}' for k in K12), ', '.join(f'{{{fx(k)}}} {{{fy(k)}}} {{{fz(k)}}}' for k in K12), 'Bird{b}'))
ht = lambda x, z: f'(1.4+1.3*sin(0.31*{x})*cos(0.27*{z})+0.7*sin(0.8*{x}+0.5*{z}))'
gx, gz = '(1.1*i-21.5)', '(1.1*j-21.5)'
body += '<Bake>' + rep('i', 40, rep('j', 40, T(sh(box(1.1, f'{{0.6+{ht(gx, gz)}}}', 1.1), mat(f'{{hsv(0.24+0.04*{ht(gx, gz)}-0.05*rand(i*j),0.45,0.22+0.07*{ht(gx, gz)})}}')), f'{{{gx}}} {{(0.6+{ht(gx, gz)})/2-1}} {{{gz}}}'))) \
    + rep('t', 700, T(T(sh(cyl(.06, .5), mat('0.25 0.16 0.1')), '0 0.2 0') + T(sh(cone('{0.25+0.15*rand(t*3)}', '{0.8+0.7*rand(t)}'), mat('{hsv(0.28+0.1*rand(t*9),0.55,0.25+0.2*rand(t*2))}')), '0 0.8 0'), f'{{42*rand(t*5)-21}} {{{ht("(42*rand(t*5)-21)", "(42*rand(t*11)-21)")}-0.5}} {{42*rand(t*11)-21}}')) + '</Bake>'
body += clock('SunC', 9) + T('<Bake>' + T(sh(sph(2.6), '<UnlitMaterial emissiveColor="1 0.55 0.2"/>')) + rep('k', 40, T(sh(box(.12, '{3.4+rand(k)}', .05), '<UnlitMaterial emissiveColor="{hsv(0.06+0.03*rand(k),0.7,0.9)}"/>'), r='0 0 1 {k*pi/40}')) + '</Bake>', '-6 9 -30', d='Sunset') + turn('SunC', 'SunI', '0 0.3 1', '0 0 1 0, 0 0 1 0.5, 0 0 1 0', 'Sunset')
body += rep('m', 18, clock('MC{m}', '{5+0.4*m}') + T('<Bake>' + T(sh(cone(.5, 2.4), mat('0.75 0.7 0.65')), '0 1.2 0') + '</Bake>' + T('<Bake>' + rep('v', 4, T(sh(box(.26, 1.5, .04), mat('0.9 0.88 0.8')), '{0.8*sin(v*pi/2)} {0.8*cos(v*pi/2)} 0', '0 0 1 {0-v*pi/2}')) + T(sh(sph(.14), mat('0.5 0.2 0.15'))) + '</Bake>', '0 2.2 0.35', d='Mill{m}'), '{2.3*m-19.5} {1+0.6*sin(m)} {15-2.4*mod(m*5,4)}') + spin('MC{m}', 'MI{m}', 'Mill{m}', '0 0 1', '-'))
save('murmuration', '420 birds in one folding flock over 1,600 terrain blocks, 700 trees and 18 windmills at sunset', 'position="0 7 24" orientation="1 0 0 -0.06" fieldOfView="0.9"', '0.16 0.09 0.13', body)

# 6 ---- reef: 150 kelp stalks of 3 nested swaying joints, 30 jellyfish, 14 schools of fish, 2,600 pieces of coral and rock
leaf = rep('v', 6, T(sh(box(.34, .05, .12), mat('{hsv(0.27+0.08*rand(k+v),0.7,0.3+0.25*rand(k*v+1))}')), '{0.16*(1-2*mod(v,2))} {0.12+0.16*v} 0', '0 0 1 {0.5*(1-2*mod(v,2))}')) + T(sh(cyl(.05, 1.1), mat('{hsv(0.25,0.6,0.28+0.1*rand(k))}')), '0 0.55 0')
kx, kz = '(30*rand(k*3)-15)', '(16*rand(k*7)-11)'
body = rep('c', 5, clock('QC{c}', '{4.2+0.7*c}'))
sway = lambda n, amp, ph: turn('QC{mod(k,5)}', f'{n}I{{k}}', K8, ', '.join(f'{{0.3*sin(k)}} 0 1 {{{amp}*sin(2*pi*{q}+k*0.7+{ph})}}' for q in E8), n + '{k}')
body += rep('k', 150, T(T(f'<Bake>{leaf}</Bake>' + T(f'<Bake>{leaf}</Bake>' + T(f'<Bake>{leaf}</Bake>', '0 1.1 0', d='KC{k}'), '0 1.1 0', d='KB{k}'), d='KA{k}'), f'{{{kx}}} -0.2 {{{kz}}}', s='{0.8+0.5*rand(k)} {0.9+0.9*rand(k*5)} {0.8+0.5*rand(k)}') + sway('KA', .14, 0) + sway('KB', .22, -.6) + sway('KC', .3, -1.2))
body += '<Bake>' + T(sh(box(50, .3, 34), mat('0.35 0.3 0.2')), '0 -0.4 -4') + rep('r', 1500, T(sh(box('{0.3+0.7*rand(r)}', '{0.2+0.6*rand(r*3)}', '{0.3+0.7*rand(r*5)}'), mat('{hsv(0.08+0.06*rand(r*2),0.35,0.2+0.2*rand(r*7))}')), '{36*rand(r*11)-18} {0.2*rand(r*13)-0.2} {24*rand(r*17)-15}', '{rand(r)} 1 {rand(r*3)} {3*rand(r*19)}')) \
    + rep('c', 220, T(rep('u', 5, T(sh(cone('{0.09+0.05*rand(c)}', '{0.7+0.7*rand(c*u+2)}'), mat('{hsv(0.9+0.25*rand(c*3),0.65,0.55+0.4*rand(c+u))}')), '{0.22*cos(u*1.257)} {0.35} {0.22*sin(u*1.257)}', '{0-sin(u*1.257)} 0 {cos(u*1.257)} -0.45')), '{30*rand(c*23)-15} 0 {18*rand(c*29)-11}', s='{0.8+rand(c)} {0.8+rand(c*2)} {0.8+rand(c)}')) + '</Bake>'
fish = T(T(sh(sph(.14), mat('{hsv(0.08*s+0.03*rand(f),0.8,0.95)}')), s='0.55 0.8 1.7') + T(sh(cone(.12, .22), mat('{hsv(0.08*s+0.05,0.8,0.7)}')), '0 0 -0.3', '1 0 0 1.5708') + T(sh(box(.02, .14, .16), mat('{hsv(0.08*s+0.5,0.5,0.8)}')), '0 0.13 0'), '{(2.2+0.5*s)*cos(0.09*f+0.1*rand(f))} {1.1*(rand(f*3+s)-0.5)} {(2.2+0.5*s)*sin(0.09*f+0.1*rand(f))}', '0 1 0 {0-0.09*f+pi}')
body += rep('s', 14, clock('SC{s}', '{7+1.3*s}') + T(T('<Bake>' + rep('f', 26, fish) + '</Bake>', d='School{s}'), '{2*mod(s*5,9)-8} {1.5+0.42*s} {0-mod(s*3,7)}') + spin('SC{s}', 'SI{s}', 'School{s}'))
body += rep('j', 30, clock('JC{j}', '{2.4+0.11*j}') + clock('JR{j}', '{13+0.5*j}') + T(T('<Bake>' + T(sh(sph(.5), mat('0.5 0.4 0.8', '{hsv(0.7+0.2*rand(j),0.6,0.45)}')), s='1 0.55 1') + rep('u', 10, T(sh(box(.04, '{0.8+0.6*rand(u+j)}', .04), mat('0.6 0.5 0.8', '{hsv(0.75+0.2*rand(j),0.5,0.35)}')), '{0.3*cos(u*0.628)} -0.6 {0.3*sin(u*0.628)}')) + '</Bake>', d='Bell{j}'), d='Drift{j}')
    + move('JC{j}', 'JI{j}', '0 0.18 0.5 1', '1 1 1 0.78 1.18 0.78 1.06 0.94 1.06 1 1 1', 'Bell{j}', 'scale')
    + move('JR{j}', 'JD{j}', '0 0.3 0.7 1', ', '.join(f'{{26*rand(j*3)-13+{dx}}} {{3+4.5*rand(j*5)+{dy}}} {{9*rand(j*7)-8}}' for dx, dy in ((0, 0), (1.2, 1.6), (-.8, .9), (0, 0))), 'Drift{j}'))
save('living-reef', '150 kelp stalks of three nested swaying joints, 30 jellyfish, 364 fish in fourteen schools, 2,600 pieces of rock and coral', 'position="0 5 17" orientation="1 0 0 -0.12" fieldOfView="0.85"', '0.02 0.13 0.2', body)
