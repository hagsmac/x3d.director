#!/usr/bin/env python3
"""The 55-scene behaviour suite for the Polys Director edition.

  python3 tools/cases55.py [path/to/x3d.export]

Copies x3d.export's 16 behaviour cases unchanged into cases/, and writes 39 more in the same style: small X3D 4.0
scenes in the exact tier (TimeSensor, TouchSensor -> clock, Position/Orientation interpolators on a Transform) and the
pointer tier (material colour, emissive, transparency, Switch, visible). Keys are asymmetric on purpose, so a reversed or
retargeted export changes what is seen (x3d.export's FM 616 lesson). Every file says its family in <meta name="family">:
  motion, rotation, nesting, clocks, material, visibility: what the mapping claims to carry;
  probe: an edge where a bridge may well break (180-degree turns, multi-turn spins, step keys, scale to zero, ...).
Deterministic: the same run writes the same bytes, so the content-hash cache downstream only redoes changed scenes.
"""
import pathlib, shutil, sys

HERE = pathlib.Path(__file__).resolve().parent.parent
SRC = pathlib.Path(sys.argv[1]) if len(sys.argv) > 1 else HERE.parent / 'x3d.export-src' / 'x3d.export'
OUT = HERE / 'cases'
OUT.mkdir(exist_ok=True)

FAMILY_OF_ORIGINAL = {
    'axes-tumble': 'rotation', 'blink-click': 'visibility', 'click-loop-spin': 'rotation', 'click-once-asym': 'motion',
    'colour-wrap': 'material', 'fade-and-tint': 'material', 'glow-click': 'material', 'grow-saw': 'motion',
    'keys-inside': 'motion', 'nested-target': 'nesting', 'one-clock-two-targets': 'clocks', 'physical-fade': 'material',
    'shared-material': 'material', 'switch-cycle': 'visibility', 'two-buttons': 'clocks', 'unlit-tint': 'material',
}
for p in sorted((SRC / 'cases' / 'behaviour').glob('*.x3d')):
    text = p.read_text()
    fam = FAMILY_OF_ORIGINAL.get(p.stem, 'motion')
    # tag the copy with its family and origin; the scene itself is untouched
    text = text.replace('</head>', f'<meta name="family" content="{fam}"/><meta name="origin" content="x3d.export cases/behaviour"/></head>', 1)
    (OUT / p.name).write_text(text)

HEAD = ('<?xml version="1.0" encoding="UTF-8"?>\n<X3D profile="Interactive" version="4.0" '
        'xmlns:xsd="http://www.w3.org/2001/XMLSchema-instance" xsd:noNamespaceSchemaLocation="https://www.web3d.org/specifications/x3d-4.0.xsd">'
        '<head><meta name="title" content="{t}"/><meta name="description" content="{d}"/><meta name="family" content="{f}"/>'
        '<meta name="origin" content="director/tools/cases55.py"/></head><Scene>\n'
        '<Viewpoint position="0 0 {z}"/><DirectionalLight direction="-0.3 -0.6 -1"/>\n')
R = lambda a, b, c, d: f'<ROUTE fromNode="{a}" fromField="{b}" toNode="{c}" toField="{d}"/>'
FR = lambda t, i: R(t, 'fraction_changed', i, 'set_fraction')
def shape(c, geo='<Box size="1 1 1"/>', mat=None):
    m = mat or f'<Material diffuseColor="{c}"/>'
    return f'<Shape><Appearance>{m}</Appearance>{geo}</Shape>'
NEW = []
def case(name, fam, desc, body, z=10):
    NEW.append(name)
    (OUT / f'{name}.x3d').write_text(HEAD.format(t=name, d=desc, f=fam, z=z) + body + '\n</Scene></X3D>\n')
def click_clock(ts, cycle, press='Press'): return f'<TimeSensor DEF="{ts}" cycleInterval="{cycle}"/>', R(press, 'touchTime', ts, 'startTime')
def loop_clock(ts, cycle): return f'<TimeSensor DEF="{ts}" cycleInterval="{cycle}" loop="true"/>'
SPH, CONE, CYL = '<Sphere radius="0.7"/>', '<Cone bottomRadius="0.7" height="1.6"/>', '<Cylinder radius="0.6" height="1.6"/>'

# ---------------------------------------------------------------- motion (translation, scale) -- 9
t, r = click_clock('T', 2.2)
case('click-hop-sphere', 'motion', 'a click makes the sphere hop right in three uneven bounds, once',
     f'<Transform DEF="Hop" translation="-3 -1 0"><TouchSensor DEF="Press"/>{shape("0.95 0.55 0.1", SPH)}</Transform>\n{t}'
     '<PositionInterpolator DEF="P" key="0 0.15 0.35 0.6 1" keyValue="-3 -1 0 -2 1.5 0 -0.5 -1 0 1 0.6 0 3 -1 0"/>\n'
     + r + FR('T', 'P') + R('P', 'value_changed', 'Hop', 'translation'))
case('loop-orbit-square', 'motion', 'a loop carries the box round a square, lingering on the first side',
     f'<Transform DEF="Sq">{shape("0.3 0.7 1")}</Transform>\n{loop_clock("T", 4)}'
     '<PositionInterpolator DEF="P" key="0 0.4 0.55 0.75 1" keyValue="-2 -2 0 2 -2 0 2 2 0 -2 2 0 -2 -2 0"/>\n'
     + FR('T', 'P') + R('P', 'value_changed', 'Sq', 'translation'))
case('loop-figure-eight', 'motion', 'a loop traces a lopsided figure eight in nine keys',
     f'<Transform DEF="Eight">{shape("1 0.3 0.6", SPH)}</Transform>\n{loop_clock("T", 5)}'
     '<PositionInterpolator DEF="P" key="0 0.1 0.25 0.4 0.5 0.62 0.75 0.88 1" '
     'keyValue="0 0 0 1.5 1.2 0 3 0 0 1.5 -1.2 0 0 0 0 -1.2 1 0 -2.6 0 0 -1.2 -1 0 0 0 0"/>\n'
     + FR('T', 'P') + R('P', 'value_changed', 'Eight', 'translation'))
t, r = click_clock('T', 1.6)
case('scale-squash-click', 'motion', 'a click squashes the box flat and wide, then springs it tall',
     f'<Transform DEF="Sq"><TouchSensor DEF="Press"/>{shape("0.2 0.9 0.5")}</Transform>\n{t}'
     '<PositionInterpolator DEF="S" key="0 0.3 0.7 1" keyValue="1 1 1 2 0.3 2 0.7 2.2 0.7 1 1 1"/>\n'
     + r + FR('T', 'S') + R('S', 'value_changed', 'Sq', 'scale'))
case('scale-pulse-loop', 'motion', 'a heartbeat: two quick swells and a long rest',
     f'<Transform DEF="Heart">{shape("0.9 0.1 0.2", SPH)}</Transform>\n{loop_clock("T", 1.8)}'
     '<PositionInterpolator DEF="S" key="0 0.08 0.16 0.24 0.32 1" keyValue="1 1 1 1.5 1.5 1.5 1.1 1.1 1.1 1.35 1.35 1.35 1 1 1 1 1 1"/>\n'
     + FR('T', 'S') + R('S', 'value_changed', 'Heart', 'scale'))
case('many-keys-ease', 'motion', 'an eased slide written as twelve keys (ease-in-out sampled)',
     f'<Transform DEF="Ease">{shape("0.6 0.4 1")}</Transform>\n{loop_clock("T", 3)}'
     '<PositionInterpolator DEF="P" key="0 0.09 0.18 0.27 0.36 0.45 0.55 0.64 0.73 0.82 0.91 1" '
     'keyValue="-3 0 0 -2.94 0 0 -2.76 0 0 -2.43 0 0 -1.9 0 0 -1.1 0 0 0 0 0 1.1 0.3 0 1.9 0.6 0 2.43 0.8 0 2.76 0.9 0 3 1 0"/>\n'
     + FR('T', 'P') + R('P', 'value_changed', 'Ease', 'translation'))
case('short-cycle-fast', 'motion', 'a 0.4 s loop: a fast shuttle, the referee samples few frames per cycle',
     f'<Transform DEF="Fast">{shape("1 0.85 0.1", "<Box size=\"0.6 0.6 0.6\"/>")}</Transform>\n{loop_clock("T", 0.4)}'
     '<PositionInterpolator DEF="P" key="0 0.7 1" keyValue="-1 0 0 1 0.4 0 -1 0 0"/>\n'
     + FR('T', 'P') + R('P', 'value_changed', 'Fast', 'translation'))
case('long-cycle-slow', 'motion', 'an 8 s loop: a slow climb and a quick drop',
     f'<Transform DEF="Slow">{shape("0.4 0.8 0.9", CYL)}</Transform>\n{loop_clock("T", 8)}'
     '<PositionInterpolator DEF="P" key="0 0.85 1" keyValue="0 -2.5 0 0.5 2.5 0 0 -2.5 0"/>\n'
     + FR('T', 'P') + R('P', 'value_changed', 'Slow', 'translation'))
case('big-extent', 'motion', 'a 30-unit flight seen from far away: errors are judged against the motion extent',
     f'<Transform DEF="Far">{shape("0.9 0.4 0.2", "<Box size=\"3 3 3\"/>")}</Transform>\n{loop_clock("T", 4)}'
     '<PositionInterpolator DEF="P" key="0 0.6 1" keyValue="-15 -4 0 15 4 0 -15 -4 0"/>\n'
     + FR('T', 'P') + R('P', 'value_changed', 'Far', 'translation'), z=45)

# ---------------------------------------------------------------- rotation -- 5
case('spin-y-loop', 'rotation', 'a loop turns the cone about Y in four uneven quarter-ish steps',
     f'<Transform DEF="Spin">{shape("0.3 0.9 0.4", CONE)}</Transform>\n{loop_clock("T", 3)}'
     '<OrientationInterpolator DEF="O" key="0 0.2 0.5 0.8 1" keyValue="0 1 0 0, 0 1 0 1.4, 0 1 0 3.0, 0 1 0 4.6, 0 1 0 6.28"/>\n'
     + FR('T', 'O') + R('O', 'value_changed', 'Spin', 'rotation'))
case('rot-axis-diagonal', 'rotation', 'a loop turns a long box about the diagonal axis 1 1 0',
     f'<Transform DEF="Diag">{shape("0.9 0.6 0.2", "<Box size=\"2.5 0.5 0.5\"/>")}</Transform>\n{loop_clock("T", 3.5)}'
     '<OrientationInterpolator DEF="O" key="0 0.35 1" keyValue="1 1 0 0, 1 1 0 2.2, 1 1 0 0"/>\n'
     + FR('T', 'O') + R('O', 'value_changed', 'Diag', 'rotation'))
t, r = click_clock('T', 2.5)
case('rot-axis-change-click', 'rotation', 'a click flips the box over X, then twists it about Z, once',
     f'<Transform DEF="Flip"><TouchSensor DEF="Press"/>{shape("0.8 0.3 0.9", "<Box size=\"2 1 0.4\"/>")}</Transform>\n{t}'
     '<OrientationInterpolator DEF="O" key="0 0.4 1" keyValue="1 0 0 0, 1 0 0 1.5, 0 0 1 1.0"/>\n'
     + r + FR('T', 'O') + R('O', 'value_changed', 'Flip', 'rotation'))
case('rot-wobble', 'rotation', 'a small wobble: rotations of a few degrees, where the 2-degree limit is tight',
     f'<Transform DEF="Wob">{shape("0.2 0.5 0.9", "<Box size=\"2 2 0.3\"/>")}</Transform>\n{loop_clock("T", 1.5)}'
     '<OrientationInterpolator DEF="O" key="0 0.3 0.6 1" keyValue="0 0 1 0, 0 0 1 0.12, 0 0 1 -0.08, 0 0 1 0"/>\n'
     + FR('T', 'O') + R('O', 'value_changed', 'Wob', 'rotation'))
t, r = click_clock('T', 3)
case('click-spin-and-rise', 'rotation', 'one clicked clock drives both the rotation and the translation of one Transform',
     f'<Transform DEF="Both" translation="0 -2 0"><TouchSensor DEF="Press"/>{shape("1 0.5 0.3", CONE)}</Transform>\n{t}'
     '<OrientationInterpolator DEF="O" key="0 1" keyValue="0 1 0 0, 0 1 0 3.0"/><PositionInterpolator DEF="P" key="0 0.7 1" keyValue="0 -2 0 0 2 0 0 1.5 0"/>\n'
     + r + FR('T', 'O') + FR('T', 'P') + R('O', 'value_changed', 'Both', 'rotation') + R('P', 'value_changed', 'Both', 'translation'))

# ---------------------------------------------------------------- nesting -- 3
case('nested-3-deep', 'nesting', 'the animated Transform sits three levels deep under turned, scaled, moved parents',
     '<Transform translation="1 0 0" rotation="0 0 1 0.4"><Transform scale="1.3 0.8 1"><Transform rotation="0 1 0 0.6">'
     f'<Transform DEF="Deep">{shape("0.5 0.9 0.5", SPH)}</Transform></Transform></Transform></Transform>\n{loop_clock("T", 3)}'
     '<PositionInterpolator DEF="P" key="0 0.75 1" keyValue="-2 0 0 1.5 1 0 -2 0 0"/>\n'
     + FR('T', 'P') + R('P', 'value_changed', 'Deep', 'translation'))
case('parent-and-child', 'nesting', 'a parent spins on one clock while its child slides on another',
     f'<Transform DEF="Par"><Transform DEF="Kid" translation="1.5 0 0">{shape("0.9 0.8 0.2")}</Transform>{shape("0.3 0.3 0.3", "<Sphere radius=\"0.3\"/>")}</Transform>\n'
     f'{loop_clock("TP", 4)}{loop_clock("TK", 1.7)}'
     '<OrientationInterpolator DEF="O" key="0 0.5 1" keyValue="0 0 1 0, 0 0 1 3.1, 0 0 1 6.28"/><PositionInterpolator DEF="P" key="0 0.6 1" keyValue="1.5 0 0 2.8 0 0 1.5 0 0"/>\n'
     + FR('TP', 'O') + FR('TK', 'P') + R('O', 'value_changed', 'Par', 'rotation') + R('P', 'value_changed', 'Kid', 'translation'))
t, r = click_clock('T', 2)
case('click-child-moves-parent', 'nesting', 'the TouchSensor is on a child; the click moves the whole parent',
     f'<Transform DEF="Cart" translation="-2 0 0"><Transform translation="0 1 0"><TouchSensor DEF="Press"/>{shape("1 0.3 0.3", "<Box size=\"0.6 0.6 0.6\"/>")}</Transform>'
     f'{shape("0.6 0.6 0.6", "<Box size=\"1.6 0.4 1\"/>")}</Transform>\n{t}'
     '<PositionInterpolator DEF="P" key="0 0.8 1" keyValue="-2 0 0 2 0 0 1.6 0 0"/>\n'
     + r + FR('T', 'P') + R('P', 'value_changed', 'Cart', 'translation'))

# ---------------------------------------------------------------- clocks -- 4
case('three-targets-one-clock', 'clocks', 'one clock moves one box, turns another, scales a third',
     f'<Transform DEF="A" translation="-3 0 0">{shape("1 0.4 0.4")}</Transform><Transform DEF="B">{shape("0.4 1 0.4")}</Transform>'
     f'<Transform DEF="C" translation="3 0 0">{shape("0.4 0.4 1")}</Transform>\n{loop_clock("T", 3)}'
     '<PositionInterpolator DEF="P" key="0 0.6 1" keyValue="-3 0 0 -3 2 0 -3 0 0"/><OrientationInterpolator DEF="O" key="0 1" keyValue="1 0 0 0, 1 0 0 3"/>'
     '<PositionInterpolator DEF="S" key="0 0.3 1" keyValue="1 1 1 1.8 1.8 1.8 1 1 1"/>\n'
     + FR('T', 'P') + FR('T', 'O') + FR('T', 'S') + R('P', 'value_changed', 'A', 'translation') + R('O', 'value_changed', 'B', 'rotation') + R('S', 'value_changed', 'C', 'scale'))
case('two-loops-two-periods', 'clocks', 'two independent loops, 2 s and 3.3 s, drift in and out of phase',
     f'<Transform DEF="L" translation="-2 0 0">{shape("0.9 0.5 0.1", SPH)}</Transform><Transform DEF="Rr" translation="2 0 0">{shape("0.1 0.5 0.9", SPH)}</Transform>\n'
     f'{loop_clock("T1", 2)}{loop_clock("T2", 3.3)}'
     '<PositionInterpolator DEF="P1" key="0 0.7 1" keyValue="-2 -1.5 0 -2 1.5 0 -2 -1.5 0"/><PositionInterpolator DEF="P2" key="0 0.3 1" keyValue="2 -1.5 0 2 1.5 0 2 -1.5 0"/>\n'
     + FR('T1', 'P1') + FR('T2', 'P2') + R('P1', 'value_changed', 'L', 'translation') + R('P2', 'value_changed', 'Rr', 'translation'))
case('click-starts-loop-scale', 'clocks', 'a click starts an endless breathing scale loop',
     f'<Transform DEF="Breath"><TouchSensor DEF="Press"/>{shape("0.5 0.9 0.8", SPH)}</Transform>\n'
     '<TimeSensor DEF="T" cycleInterval="2.4" loop="true" startTime="1e30"/>'
     '<PositionInterpolator DEF="S" key="0 0.65 1" keyValue="1 1 1 1.6 1.6 1.6 1 1 1"/>\n'
     + R('Press', 'touchTime', 'T', 'startTime') + FR('T', 'S') + R('S', 'value_changed', 'Breath', 'scale'))
case('three-buttons', 'clocks', 'three boxes, three clicks, three clocks, three different motions',
     ''.join(f'<Transform DEF="{n}" translation="{x} 0 0"><TouchSensor DEF="P{n}"/>{shape(c)}</Transform>'
             for n, x, c in (('Ba', -3, '1 0.3 0.3'), ('Bb', 0, '0.3 1 0.3'), ('Bc', 3, '0.3 0.3 1'))) + '\n'
     '<TimeSensor DEF="Ta" cycleInterval="1.2"/><TimeSensor DEF="Tb" cycleInterval="1.8"/><TimeSensor DEF="Tc" cycleInterval="2.4"/>'
     '<PositionInterpolator DEF="Ia" key="0 1" keyValue="-3 0 0 -3 2 0"/><OrientationInterpolator DEF="Ib" key="0 1" keyValue="0 1 0 0, 0 1 0 2.5"/>'
     '<PositionInterpolator DEF="Ic" key="0 0.5 1" keyValue="1 1 1 0.4 1.8 0.4 1 1 1"/>\n'
     + R('PBa', 'touchTime', 'Ta', 'startTime') + R('PBb', 'touchTime', 'Tb', 'startTime') + R('PBc', 'touchTime', 'Tc', 'startTime')
     + FR('Ta', 'Ia') + FR('Tb', 'Ib') + FR('Tc', 'Ic')
     + R('Ia', 'value_changed', 'Ba', 'translation') + R('Ib', 'value_changed', 'Bb', 'rotation') + R('Ic', 'value_changed', 'Bc', 'scale'))

# ---------------------------------------------------------------- material (pointer tier) -- 9
t, r = click_clock('T', 2.5)
case('diffuse-cycle-click', 'material', 'a click walks the colour through four stops, once',
     f'<Transform><TouchSensor DEF="Press"/>{shape("", "<Box size=\"2 2 2\"/>", "<Material DEF=\"M\" diffuseColor=\"0.9 0.9 0.9\"/>")}</Transform>\n{t}'
     '<ColorInterpolator DEF="C" key="0 0.2 0.5 1" keyValue="0.9 0.9 0.9, 1 0.2 0.1, 0.1 0.4 1, 0.1 0.9 0.3"/>\n'
     + r + FR('T', 'C') + R('C', 'value_changed', 'M', 'set_diffuseColor'))
case('emissive-pulse-loop', 'material', 'a looping emissive pulse, warm and quick to rise',
     shape('', '<Sphere radius="1.2"/>', '<Material DEF="E" diffuseColor="0.2 0.2 0.2" emissiveColor="0 0 0"/>') + '\n' + loop_clock('T', 1.6) +
     '<ColorInterpolator DEF="C" key="0 0.15 1" keyValue="0 0 0, 1 0.5 0.1, 0 0 0"/>\n'
     + FR('T', 'C') + R('C', 'value_changed', 'E', 'set_emissiveColor'))
t, r = click_clock('T', 2)
case('physical-basecolor-click', 'material', 'a click recolours a PhysicalMaterial from steel blue to copper, once',
     f'<Transform><TouchSensor DEF="Press"/>{shape("", CYL, "<PhysicalMaterial DEF=\"PM\" baseColor=\"0.3 0.4 0.6\" metallic=\"0.2\" roughness=\"0.4\"/>")}</Transform>\n{t}'
     '<ColorInterpolator DEF="C" key="0 0.6 1" keyValue="0.3 0.4 0.6, 0.9 0.5 0.3, 0.85 0.45 0.25"/>\n'
     + r + FR('T', 'C') + R('C', 'value_changed', 'PM', 'set_baseColor'))
case('transparency-only', 'material', 'a loop fades a Material in and out; the colour never changes',
     shape('', '<Box size="2 2 2"/>', '<Material DEF="Fd" diffuseColor="0.9 0.3 0.6"/>') + '\n' + loop_clock('T', 3) +
     '<ScalarInterpolator DEF="F" key="0 0.2 0.9 1" keyValue="0 0.85 0.1 0"/>\n'
     + FR('T', 'F') + R('F', 'value_changed', 'Fd', 'set_transparency'))
case('shared-material-three', 'material', 'three Shapes USE one Material; one loop recolours all three',
     f'<Transform translation="-3 0 0">{shape("", "<Box size=\"1.2 1.2 1.2\"/>", "<Material DEF=\"Same\" diffuseColor=\"0.9 0.9 0.2\"/>")}</Transform>'
     f'<Transform>{shape("", SPH, "<Material USE=\"Same\"/>")}</Transform><Transform translation="3 0 0">{shape("", CONE, "<Material USE=\"Same\"/>")}</Transform>\n'
     + loop_clock('T', 2.5) + '<ColorInterpolator DEF="C" key="0 0.7 1" keyValue="0.9 0.9 0.2, 0.2 0.3 0.9, 0.9 0.9 0.2"/>\n'
     + FR('T', 'C') + R('C', 'value_changed', 'Same', 'set_diffuseColor'))
case('hue-wrap-blue-red', 'material', 'blue to red the short way round the hue circle (through magenta, not green)',
     shape('', '<Sphere radius="1.2"/>', '<Material DEF="W" diffuseColor="0.1 0.2 1"/>') + '\n' + loop_clock('T', 3) +
     '<ColorInterpolator DEF="C" key="0 0.6 1" keyValue="0.1 0.2 1, 1 0.1 0.1, 0.1 0.2 1"/>\n'
     + FR('T', 'C') + R('C', 'value_changed', 'W', 'set_diffuseColor'))
case('grey-steps', 'material', 'six grey levels on uneven keys: no hue, so HSV and RGB must agree exactly',
     shape('', '<Box size="2 2 2"/>', '<Material DEF="G" diffuseColor="0 0 0"/>') + '\n' + loop_clock('T', 3) +
     '<ColorInterpolator DEF="C" key="0 0.1 0.3 0.5 0.8 1" keyValue="0 0 0, 0.2 0.2 0.2, 0.5 0.5 0.5, 0.9 0.9 0.9, 0.4 0.4 0.4, 0 0 0"/>\n'
     + FR('T', 'C') + R('C', 'value_changed', 'G', 'set_diffuseColor'))
case('two-materials-one-clock', 'material', 'one clock: one material changes colour, another glows',
     f'<Transform translation="-2 0 0">{shape("", SPH, "<Material DEF=\"Ma\" diffuseColor=\"1 0.2 0.2\"/>")}</Transform>'
     f'<Transform translation="2 0 0">{shape("", SPH, "<Material DEF=\"Mb\" diffuseColor=\"0.2 0.2 0.2\" emissiveColor=\"0 0 0\"/>")}</Transform>\n'
     + loop_clock('T', 2.2) + '<ColorInterpolator DEF="Ca" key="0 0.5 1" keyValue="1 0.2 0.2, 0.2 1 0.2, 1 0.2 0.2"/>'
     '<ColorInterpolator DEF="Cb" key="0 0.25 1" keyValue="0 0 0, 0.2 0.6 1, 0 0 0"/>\n'
     + FR('T', 'Ca') + FR('T', 'Cb') + R('Ca', 'value_changed', 'Ma', 'set_diffuseColor') + R('Cb', 'value_changed', 'Mb', 'set_emissiveColor'))
case('unlit-two-stops', 'material', 'an UnlitMaterial pulses between two colours on uneven keys',
     shape('', '<Box size="2.5 1.2 1.2"/>', '<UnlitMaterial DEF="U" emissiveColor="0.9 0.8 0.1"/>') + '\n' + loop_clock('T', 2) +
     '<ColorInterpolator DEF="C" key="0 0.15 1" keyValue="0.9 0.8 0.1, 0.1 0.8 0.9, 0.9 0.8 0.1"/>\n'
     + FR('T', 'C') + R('C', 'value_changed', 'U', 'set_emissiveColor'))

# ---------------------------------------------------------------- visibility -- 3
t, r = click_clock('T', 2.4)
case('switch-two-click', 'visibility', 'a click swaps a Switch from a box to a sphere and back, once',
     f'<Transform DEF="Btn" translation="-2.5 0 0"><TouchSensor DEF="Press"/>{shape("0.6 0.6 0.6", "<Box size=\"1 1 1\"/>")}</Transform>'
     f'<Switch DEF="Sw" whichChoice="0">{shape("1 0.5 0.1", "<Box size=\"1.6 1.6 1.6\"/>")}{shape("0.1 0.6 1", "<Sphere radius=\"1\"/>")}</Switch>\n{t}'
     '<IntegerSequencer DEF="Q" key="0 0.3 0.8" keyValue="0 1 0"/>\n'
     + r + FR('T', 'Q') + R('Q', 'value_changed', 'Sw', 'set_whichChoice'))
case('switch-four-loop', 'visibility', 'a loop steps a Switch through four children on uneven keys',
     '<Switch DEF="Sw" whichChoice="0">' + ''.join(shape(c, g) for c, g in (('1 0.2 0.2', '<Box size="1.5 1.5 1.5"/>'), ('0.2 1 0.2', SPH), ('0.2 0.2 1', CONE), ('1 1 0.2', CYL))) + '</Switch>\n'
     + loop_clock('T', 4) + '<IntegerSequencer DEF="Q" key="0 0.1 0.45 0.6" keyValue="0 1 2 3"/>\n'
     + FR('T', 'Q') + R('Q', 'value_changed', 'Sw', 'set_whichChoice'))
case('visible-blink-loop', 'visibility', 'a loop blinks a Transform out twice per cycle (X3D 4.0 visible)',
     f'<Transform DEF="Lamp">{shape("0.95 0.9 0.3", SPH)}</Transform>\n' + loop_clock('T', 2) +
     '<BooleanSequencer DEF="B" key="0 0.2 0.3 0.55 0.65" keyValue="true false true false true"/>\n'
     + FR('T', 'B') + R('B', 'value_changed', 'Lamp', 'set_visible'))

# ---------------------------------------------------------------- probes: edges where a bridge may break -- 6
case('probe-rot-180', 'probe', 'a half turn exactly: two keys pi apart, so the direction of the turn is a coin toss',
     f'<Transform DEF="Half">{shape("0.9 0.4 0.9", "<Box size=\"2.5 0.6 0.6\"/>")}</Transform>\n{loop_clock("T", 2)}'
     '<OrientationInterpolator DEF="O" key="0 1" keyValue="0 0 1 0, 0 0 1 3.14159265"/>\n'
     + FR('T', 'O') + R('O', 'value_changed', 'Half', 'rotation'))
case('probe-multi-turn', 'probe', 'keys more than half a turn apart: X3D and glTF both take the short way, which is backwards',
     f'<Transform DEF="Multi">{shape("0.4 0.9 0.9", "<Box size=\"2.5 0.6 0.6\"/>")}</Transform>\n{loop_clock("T", 3)}'
     '<OrientationInterpolator DEF="O" key="0 0.5 1" keyValue="0 0 1 0, 0 0 1 4.0, 0 0 1 8.0"/>\n'
     + FR('T', 'O') + R('O', 'value_changed', 'Multi', 'rotation'))
case('probe-step-keys', 'probe', 'a repeated key (0.5, 0.5) makes a jump: a teleport mid-cycle',
     f'<Transform DEF="Jump">{shape("1 0.6 0.2")}</Transform>\n{loop_clock("T", 2)}'
     '<PositionInterpolator DEF="P" key="0 0.5 0.5 1" keyValue="-2 0 0 0 0 0 0 2 0 2 2 0"/>\n'
     + FR('T', 'P') + R('P', 'value_changed', 'Jump', 'translation'))
case('probe-scale-zero', 'probe', 'the scale reaches zero mid-cycle: the box vanishes without being hidden',
     f'<Transform DEF="Gone">{shape("0.2 0.9 0.9")}</Transform>\n{loop_clock("T", 2)}'
     '<PositionInterpolator DEF="S" key="0 0.5 1" keyValue="1 1 1 0 0 0 1 1 1"/>\n'
     + FR('T', 'S') + R('S', 'value_changed', 'Gone', 'scale'))
case('probe-switch-none', 'probe', 'a Switch stepped to -1: every child hidden for part of the cycle',
     '<Switch DEF="Sw" whichChoice="0">' + shape('1 0.3 0.3', '<Box size="1.6 1.6 1.6"/>') + shape('0.3 0.3 1', SPH) + '</Switch>\n'
     + loop_clock('T', 3) + '<IntegerSequencer DEF="Q" key="0 0.4 0.7" keyValue="0 -1 1"/>\n'
     + FR('T', 'Q') + R('Q', 'value_changed', 'Sw', 'set_whichChoice'))
case('probe-unlit-fade', 'probe', 'an UnlitMaterial fading out: transparency on the unlit path',
     shape('', '<Box size="2 2 2"/>', '<UnlitMaterial DEF="UF" emissiveColor="0.9 0.5 0.1"/>') + '\n' + loop_clock('T', 2.5) +
     '<ScalarInterpolator DEF="F" key="0 0.6 1" keyValue="0 0.8 0"/>\n'
     + FR('T', 'F') + R('F', 'value_changed', 'UF', 'set_transparency'))

total = sorted(p.stem for p in OUT.glob('*.x3d'))
assert len(NEW) == 39, len(NEW)
assert len(total) == 55, (len(total), total)
print(f'cases/: {len(total)} scenes ({len(total) - len(NEW)} from x3d.export, {len(NEW)} new)')
