"""Objetos del paisaje. python scenery.py [--vista]  → assets/escena.bin, escena-ao.webp y escena.blend"""
import sys, json, random, time
import numpy as np
from common import *
from mathutils import noise as mn, Matrix
from pack import pack

M = lambda n, c, r=0.9, m=0.0: material(n, c, r, m)
MATS = dict(
    wall=(0.9, 0.84, 0.74), trim=(0.75, 0.68, 0.58), tile=(0.5, 0.17, 0.08), shutter=(0.1, 0.25, 0.27), wood=(0.3, 0.17, 0.09),
    glass=(0.04, 0.05, 0.07), glow=(1, 0.65, 0.3), iron=(0.03, 0.03, 0.035), bark=(0.2, 0.11, 0.07), leaf=(0.12, 0.17, 0.06), leaf_dry=(0.25, 0.23, 0.08), leaf_dark=(0.05, 0.09, 0.035), leaf_grey=(0.2, 0.24, 0.15), petal=(0.6, 0.05, 0.25), straw=(0.42, 0.36, 0.17),
    stone=(0.4, 0.25, 0.19), dry=(0.5, 0.38, 0.27), red=(0.6, 0.06, 0.03), white=(0.88, 0.84, 0.77), black=(0.02, 0.02, 0.024), tint=(0.8, 0.4, 0.1), tint2=(0.9, 0.9, 0.9),
    sail=(0.9, 0.82, 0.7), planks=(0.38, 0.27, 0.18), rubber_b=(0.03, 0.03, 0.035))
m = lambda k: M(k, MATS[k])


def cyl(name, a, b, ra, rb, mat, n=16):
    d = Vector(b) - Vector(a)
    return lathe(name, [(ra, 0), (rb, d.length)], a, d, mat, n)


def quad(p, mat, name='q'):
    return mesh(name, p, [tuple(range(len(p)))], mat, 180)


# ---------- casas
def tiles(x0, x1, eave, ridge, y0, y1, P, flip=1):
    """Faldón de teja árabe: hileras de medias cañas desde el alero (z=eave,y0) a la cumbrera (z=ridge,y1)."""
    n = max(4, round((x1 - x0) / 0.34))
    dz, dy = ridge - eave, y1 - y0
    L = math.hypot(dz, dy)
    v, f = [], []
    rows = 2
    for i in range(n):
        xc = x0 + (i + 0.5) * (x1 - x0) / n
        r = (x1 - x0) / n * 0.5
        for k in range(rows + 1):
            t = k / rows
            for a in range(4):
                q = math.pi * a / 3
                up = math.sin(q) * r * 0.95 + (0.03 if k % 2 == 0 else 0)
                v.append((xc - math.cos(q) * r, y0 + dy * t + up * abs(dz) / L, eave + dz * t - up * dy / L * math.copysign(1, dz)))
        b = i * (rows + 1) * 4
        for k in range(rows):
            for a in range(3):
                q = b + k * 4 + a
                f.append((q, q + 1, q + 5, q + 4))
    P.append(mesh('tiles', v, f, m('tile'), 50))
    P.append(box('slab', ((x0 + x1) / 2, (y0 + y1) / 2 - 0.09, (eave + ridge) / 2), (x1 - x0, 0.14, L), m('trim'), 0, (math.atan2(dy, dz) * -1 if dz > 0 else math.atan2(dy, -dz), 0, 0)))


def window(P, x, y, z, w=0.9, h=1.25, lit=False, shut=True, side=None):
    """Hueco en una fachada que mira a -z. side gira la pieza a los costados."""
    Q = []
    Q.append(box('pane', (0, 0, 0.03), (w, h, 0.02), m('glow' if lit else 'glass'), 0))
    for a, b, c, d in ((0, h / 2 + 0.05, w + 0.24, 0.1), (0, -h / 2 - 0.06, w + 0.34, 0.12), (-w / 2 - 0.06, 0, 0.12, h), (w / 2 + 0.06, 0, 0.12, h)):
        Q.append(box('frame', (a, b, -0.03), (c, d, 0.16), m('trim'), 0))
    Q.append(box('bar', (0, 0, 0.0), (0.05, h, 0.05), m('wood'), 0))
    Q.append(box('bar', (0, h * 0.12, 0.0), (w, 0.045, 0.05), m('wood'), 0))
    if shut:
        for s in (1, -1):
            Q.append(box('shutter', (s * (w * 0.75 + 0.14), 0, -0.05), (w * 0.5, h + 0.06, 0.06), m('shutter'), 0))
            for k in range(3):
                Q.append(box('slat', (s * (w * 0.75 + 0.14), -h * 0.32 + k * h * 0.32, -0.085), (w * 0.4, 0.1, 0.03), m('shutter'), 0, (0.5, 0, 0)))
    o = join(Q, 'window')
    T = Matrix.Translation(G(x, y, z)) @ Matrix.Rotation(side or 0, 4, 'Z')
    o.data.transform(T)
    P.append(o)


def put(parts, name, x=0, y=0, z=0, turn=0):
    """Junta piezas modeladas en el origen y las lleva a su sitio."""
    o = join(parts, name)
    o.data.transform(Matrix.Translation(G(x, y, z)) @ Matrix.Rotation(turn, 4, 'Z'))
    return o


def roof(P, w, d, h, kind, rise=1.35, o=0.4):
    """Tejado sobre un cuerpo de w×d y altura h: 'ancho' (cumbrera a lo ancho), 'fondo' (hastial al frente), 'agua' (una vertiente), 'azotea'."""
    if kind == 'azotea':
        for a, c, s in ((0, -d / 2 + 0.11, (w, 0.8, 0.22)), (0, d / 2 - 0.11, (w, 0.8, 0.22)), (w / 2 - 0.11, 0, (0.22, 0.76, d - 0.4)), (-w / 2 + 0.11, 0, (0.22, 0.76, d - 0.4))):
            P.append(box('parapet', (a, h + 0.38, c), s, m('wall'), 0.04, seg=1))
        P.append(box('cope', (0, h + 0.8, -d / 2 + 0.11), (w + 0.1, 0.07, 0.34), m('trim'), 0))
        return
    Q = []
    if kind == 'agua':
        tiles(-w / 2 - o, w / 2 + o, -d / 2 - o, d / 2, h - 0.05, h + rise, Q)
        for s in (1, -1):
            Q.append(mesh('gable', [(s * w / 2, h - 0.05, -d / 2), (s * w / 2, h - 0.05, d / 2), (s * w / 2, h + rise - 0.12, d / 2), (s * (w / 2 - 0.2), h - 0.05, -d / 2), (s * (w / 2 - 0.2), h - 0.05, d / 2), (s * (w / 2 - 0.2), h + rise - 0.12, d / 2)], [(0, 1, 2), (3, 5, 4), (0, 2, 5, 3), (1, 4, 5, 2)], m('wall')))
        Q.append(box('back', (0, h + rise / 2 - 0.1, d / 2 - 0.1), (w - 0.02, rise, 0.2), m('wall'), 0))
        P += Q
        return
    W, D = (w, d) if kind == 'ancho' else (d, w)
    tiles(-W / 2 - o, W / 2 + o, -D / 2 - o, 0.02, h - 0.05, h + rise, Q)
    tiles(-W / 2 - o, W / 2 + o, D / 2 + o, -0.02, h - 0.05, h + rise, Q)
    Q.append(tube('ridge', [(-W / 2 - o, h + rise + 0.05, 0), (W / 2 + o, h + rise + 0.05, 0)], 0.15, m('tile'), 1, 8))
    for s in (1, -1):
        Q.append(mesh('gable', [(s * W / 2, h - 0.05, -D / 2), (s * W / 2, h - 0.05, D / 2), (s * W / 2, h + rise - 0.15, 0), (s * (W / 2 - 0.2), h - 0.05, -D / 2), (s * (W / 2 - 0.2), h - 0.05, D / 2), (s * (W / 2 - 0.2), h + rise - 0.15, 0)], [(0, 1, 2), (3, 5, 4), (0, 2, 5, 3), (1, 4, 5, 2)], m('wall')))
    P.append(put(Q, 'roof', turn=math.pi / 2 if kind == 'fondo' else 0))


def door(P, x, z, w=1.0, mat='shutter'):
    P.append(box('door', (x, 1.02, z), (w, 2.1, 0.12), m(mat), 0.02, seg=1))
    P.append(box('lintel', (x, 2.18, z - 0.03), (w + 0.35, 0.2, 0.2), m('trim'), 0))
    P.append(box('step', (x, 0.02, z - 0.35), (w + 0.5, 0.16, 0.7), m('trim'), 0.02, seg=1))


def balcony(P, x, y, z, w, deep=0.95):
    P.append(box('balc', (x, y, z - deep / 2), (w, 0.13, deep), m('trim'), 0.02, seg=1))
    P.append(box('rail', (x, y + 0.98, z - deep + 0.05), (w, 0.05, 0.05), m('iron'), 0))
    n = max(5, round(w / 0.3))
    for i in range(n + 1):
        P.append(box('bal', (x - w / 2 + 0.03 + i * (w - 0.06) / n, y + 0.5, z - deep + 0.05), (0.03, 0.95, 0.03), m('iron'), 0))
    for s in (1, -1):
        P.append(box('rail', (x + s * (w / 2 - 0.03), y + 0.98, z - deep / 2), (0.05, 0.05, deep), m('iron'), 0))
        P.append(box('corb', (x + s * w * 0.36, y - 0.17, z - 0.25), (0.14, 0.22, 0.5), m('trim'), 0))


def arch(P, x, z, w=1.7, h=2.3):
    """Hueco en arco con cerco de piedra."""
    v, n = [], 12
    ring = [(w / 2, 0)] + [(w / 2 * math.cos(math.pi * i / n), h - w / 2 + w / 2 * math.sin(math.pi * i / n)) for i in range(n + 1)] + [(-w / 2, 0)]
    P.append(mesh('hole', [(x + a, b, z - 0.02) for a, b in ring], [tuple(range(len(ring)))], m('black'), 180))
    k = 1 + 0.36 / w
    N = len(ring)
    out = [(a * k, b if b == 0 else h - w / 2 + (b - h + w / 2) * k) for a, b in ring]
    v = [(x + a, b, z - q) for q in (0.09, -0.04) for a, b in ring + out]
    f = [(i, i + 1, N + i + 1, N + i) for i in range(N - 1)] + [(N + i, N + i + 1, 3 * N + i + 1, 3 * N + i) for i in range(N - 1)] + [(i, i + 1, 2 * N + i + 1, 2 * N + i) for i in range(N - 1)]
    P.append(mesh('arch', v, f, m('trim'), 40))


def steps(P, x, z, w, h, run, n, along=1):
    """Escalera exterior pegada a la fachada, que sube hacia ±x."""
    for i in range(n):
        y = h * (i + 1) / n
        P.append(box('stair', (x + along * run * (i + 0.5) / n, y / 2, z), (run / n + 0.01, y, w), m('trim' if i % 2 else 'wall'), 0))


def terrace(P, w, front, back, gap=None, wall=True, deep=9):
    """Bancal de piedra: la casa apoya en el monte y no flota."""
    d = back - front
    v = []
    for y, g in ((-0.02, 0), (-deep, 0.75)):
        v += [(-w / 2 - g, y, front - g), (w / 2 + g, y, front - g), (w / 2 + g, y, back), (-w / 2 - g, y, back)]
    P.append(mesh('bancal', v, [(0, 1, 2, 3), (0, 4, 5, 1), (1, 5, 6, 2), (3, 2, 6, 7), (0, 3, 7, 4)], m('dry'), 30))
    P.append(box('floor', (0, 0.0, front + d / 2), (w - 0.1, 0.06, d - 0.1), m('trim'), 0))
    if wall:
        for a, b in (((-w / 2, w / 2),) if gap is None else ((-w / 2, gap - 0.7), (gap + 0.7, w / 2))):
            if b - a > 0.3:
                P.append(box('murete', ((a + b) / 2, 0.36, front + 0.14), (b - a, 0.76, 0.28), m('wall'), 0.03, seg=1))
                P.append(box('cope', ((a + b) / 2, 0.77, front + 0.14), (b - a + 0.06, 0.06, 0.38), m('trim'), 0))
        for s in (1, -1):
            P.append(box('murete', (s * (w / 2 - 0.14), 0.34, front + 1.5), (0.28, 0.72, 2.6), m('wall'), 0.03, seg=1))


def chimney(P, x, y, z):
    P.append(box('chim', (x, y, z), (0.6, 1.9, 0.6), m('wall'), 0.03, seg=1))
    P.append(box('chimtop', (x, y + 1.0, z), (0.8, 0.1, 0.8), m('tile'), 0))
    P.append(box('chimcap', (x, y + 1.25, z), (0.66, 0.1, 0.66), m('tile'), 0))
    for a in (-0.24, 0.24):
        P.append(box('chimleg', (x + a, y + 1.12, z), (0.09, 0.2, 0.5), m('wall'), 0))


def pots(P, xs, z):
    for x in xs:
        P.append(lathe('pot', [(0.15, 0), (0.24, 0.36), (0.27, 0.42)], (x, 0.03, z), (0, 1, 0), m('tile'), 8))
        P.append(lathe('plant', [(0.2, 0), (0.42, 0.3), (0.36, 0.62), (0.08, 0.86)], (x, 0.42, z), (0, 1, 0), m('shutter'), 7))


def pergola(P, x0, x1, z0, z1, y):
    for x in (x0, x1):
        P.append(box('post', (x, y / 2, z0), (0.14, y, 0.14), m('wood'), 0))
        P.append(box('beam', (x, y, (z0 + z1) / 2), (0.14, 0.16, z1 - z0 + 0.5), m('wood'), 0))
    n = max(3, round((z1 - z0) / 0.55))
    for i in range(n + 1):
        P.append(box('cane', ((x0 + x1) / 2, y + 0.12, lerp(z0 - 0.15, z1, i / n)), (x1 - x0 + 0.6, 0.08, 0.1), m('wood'), 0))


def body(P, x, z, w, d, h, kind='ancho', rise=1.35):
    Q = [box('wall', (0, h / 2 - 0.5, 0), (w, h + 1, d), m('wall'), 0.05, seg=1)]
    Q.append(box('zocalo', (0, 0.3, 0), (w + 0.08, 0.72, d + 0.08), m('trim'), 0.02, seg=1))
    if kind != 'azotea':
        Q.append(box('cornisa', (0, h - 0.12, 0), (w + 0.2, 0.16, d + 0.2), m('trim'), 0))
    roof(Q, w, d, h, kind, rise)
    P.append(put(Q, 'body', x, 0, z))


def house(kind):
    """Seis casas de cuerpos escalonados. El origen es el suelo de la terraza; el frente mira a -z."""
    rnd = random.Random(kind * 7 + 1)
    P = []
    lit = lambda: rnd.random() < 0.4
    L, R = math.pi / 2, -math.pi / 2     # ventanas de los costados -x y +x
    if kind == 0:       # dos plantas con ala baja y emparrado
        body(P, -1, 0.6, 6.2, 6.2, 5.9)
        body(P, 3.7, 1.4, 3.4, 4.8, 3.0, 'agua', 1.0)
        f = -2.52
        door(P, -1.2, f)
        for x in (-3, 0.9):
            window(P, x, 1.55, f, 0.88, 1.2, lit())
        for x in (-3, -1, 1):
            window(P, x, 4.35, f, 0.86, 1.3, lit())
        window(P, 3.7, 1.55, -1.02, 0.9, 1.1, True)
        for z in (-0.8, 2):
            window(P, -4.12, 4.3, z, 0.8, 1.15, lit(), True, L)
        window(P, 2.12, 4.6, -1.0, 0.8, 1.0, lit(), False, R)
        chimney(P, 0.8, 7.0, 1.6)
        terrace(P, 11.4, -5.6, 4, -1.2)
        pergola(P, 1.0, 4.9, -5.0, -1.2, 2.5)
        pots(P, (-4.6, -2.2), -4.7)
    elif kind == 1:     # azoteas escalonadas
        body(P, 0.9, 1.0, 5.6, 5.6, 5.5, 'azotea')
        body(P, -3.3, 0.4, 3.6, 5.0, 2.9, 'azotea')
        body(P, 1.8, 2.0, 3.4, 3.2, 7.9, 'agua', 0.8)
        f = -1.82
        door(P, 0.1, f)
        window(P, 2.3, 1.55, f, 1.0, 1.2, True)
        for x in (-0.6, 2.4):
            window(P, x, 4.2, f, 0.86, 1.3, lit())
        window(P, -3.3, 1.5, -2.12, 1.1, 1.1, lit())
        window(P, 1.8, 6.6, 0.38, 0.8, 1.1, True)
        window(P, 3.72, 4.2, 0.4, 0.8, 1.15, lit(), True, R)
        window(P, 3.72, 1.6, 2.2, 0.8, 1.0, lit(), True, R)
        window(P, -1.92, 4.2, -0.2, 0.8, 1.15, lit(), False, L)
        steps(P, -5.1, -2.75, 0.95, 2.85, 3.4, 12, 1)
        terrace(P, 11.6, -5.0, 4.2, 0.6)
        pots(P, (3.4, 4.6, -1.3), -4.2)
    elif kind == 2:     # tres plantas, estrecha, con balcones
        body(P, 0, 0.4, 5.4, 6.0, 8.5)
        f = -2.62
        door(P, -1.4, f)
        window(P, 1.2, 1.55, f, 1.2, 1.2, True)
        for y in (4.25, 7.0):
            for x in (-1.35, 1.35):
                window(P, x, y - 0.12, f, 0.92, 1.75, lit())
        balcony(P, 0, 3.05, f, 4.6)
        balcony(P, 0, 5.85, f, 4.6)
        for y in (1.6, 4.3, 7.0):
            for z in (-0.9, 1.7):
                for s, r in ((1, R), (-1, L)):
                    if rnd.random() < 0.6:
                        window(P, s * 2.72, y, z, 0.78, 1.1, lit(), True, r)
        chimney(P, -1.5, 9.6, 1.5)
        terrace(P, 7.6, -4.7, 3.8, -1.4)
        pots(P, (2.7, 0.6), -4.0)
    elif kind == 3:     # hastial al mar con porche de arcos
        body(P, 0, 1.4, 6.6, 6.4, 5.8, 'fondo', 1.7)
        P.append(box('porche', (0, 1.5, -2.7), (6.6, 3.0, 2.0), m('wall'), 0.04, seg=1))
        for x in (-2.05, 0, 2.05):
            arch(P, x, -3.72, 1.45, 2.35)
        P.append(box('cope', (0, 3.04, -2.7), (6.8, 0.1, 2.2), m('trim'), 0))
        balcony(P, 0, 3.02, -1.75, 6.4, 1.9)
        for x in (-1.9, 0, 1.9):
            window(P, x, 4.35, -1.84, 0.9, 1.7, lit())
        P.append(lathe('ojo', [(0.45, 0), (0.45, 0.08), (0.34, 0.1)], (0, 6.4, -1.75), (0, 0, -1), m('trim'), 16))
        P.append(lathe('ojog', [(0.34, 0), (0.34, 0.03)], (0, 6.4, -1.84), (0, 0, -1), m('glass'), 16))
        for s, r in ((1, R), (-1, L)):
            for z in (-0.4, 2.6):
                window(P, s * 3.32, 4.3, z, 0.8, 1.15, lit(), True, r)
                window(P, s * 3.32, 1.6, z + 0.4, 0.8, 1.1, lit(), True, r)
        chimney(P, 2.1, 6.8, 2.6)
        terrace(P, 9.0, -6.3, 4.4, 0)
        pots(P, (-3.7, 3.7), -5.4)
    elif kind == 4:     # casa de pescador, baja, con portón para la barca
        body(P, -1.3, 0.4, 5.0, 5.6, 3.2)
        body(P, 2.9, 0.2, 3.8, 6.0, 3.5, 'fondo', 1.25)
        f = -2.42
        door(P, -0.3, f)
        window(P, -2.4, 1.55, f, 0.9, 1.15, True)
        arch(P, 2.9, -2.82, 2.5, 2.75)
        for s in (0.62, -0.62):
            P.append(box('porton', (2.9 + s, 1.2, -2.86), (1.18, 2.35, 0.06), m('shutter'), 0))
        window(P, -3.82, 1.6, 0.2, 0.8, 1.0, lit(), True, L)
        window(P, 4.82, 1.7, 0.8, 0.8, 1.0, lit(), True, R)
        chimney(P, -2.6, 4.4, 1.5)
        terrace(P, 10.2, -4.9, 3.6, None, False)
        pots(P, (-3.4,), -3.0)
    else:               # casona: torre de tres plantas y ala con azotea
        body(P, -2.4, 0.8, 4.8, 5.4, 8.6, 'fondo', 1.2)
        body(P, 2.6, 0.9, 5.4, 5.2, 5.6, 'azotea')
        P.append(box('porche', (2.6, 1.45, -2.6), (5.3, 2.9, 2.0), m('wall'), 0.04, seg=1))
        for x in (1.35, 3.85):
            arch(P, x, -3.62, 1.7, 2.35)
        P.append(box('cope', (2.6, 2.94, -2.6), (5.5, 0.1, 2.2), m('trim'), 0))
        f = -1.92
        door(P, -2.4, f, 1.2, 'wood')
        for y in (4.3, 7.0):
            for x in (-3.5, -1.3):
                window(P, x, y, f, 0.84, 1.35, lit())
        balcony(P, 2.6, 2.95, -1.7, 5.2, 1.9)
        for x in (1.1, 2.6, 4.1):
            window(P, x, 4.3, -1.72, 0.84, 1.6, lit())
        for y in (4.3, 7.0):
            window(P, -4.82, y, 0.6, 0.8, 1.15, lit(), True, L)
        window(P, 5.32, 4.3, 1.0, 0.8, 1.15, lit(), True, R)
        window(P, 5.32, 1.6, 0.2, 0.8, 1.1, lit(), True, R)
        chimney(P, 4.0, 6.4, 2.3)
        terrace(P, 12.6, -5.9, 4.2, -2.4)
        pots(P, (-4.9, -0.6), -5.0)
    return P


def church():
    P = [box('wall', (0, 0.5, 1), (8, 13, 13), m('wall'), 0.05, seg=1), box('plinth', (0, 0.2, 0.8), (8.3, 0.8, 13.4), m('trim'), 0.03, seg=1)]
    terrace(P, 13, -11, 8.4, -1.6)
    tiles(-4.4, 4.4, -5.9, 1, 6.9, 9.2, P)
    tiles(-4.4, 4.4, 7.9, 1, 6.9, 9.2, P)
    for q in (3.98, -3.98):
        P.append(mesh('gable', [(q, 6.9, -5.5), (q, 6.9, 7.5), (q, 9.05, 1), (q * 0.95, 6.9, -5.5), (q * 0.95, 6.9, 7.5), (q * 0.95, 9.05, 1)], [(0, 1, 2), (3, 5, 4), (0, 2, 5, 3), (1, 4, 5, 2)], m('wall')))
    T = (2.4, -6.2)
    P.append(box('wall', (T[0], 5, T[1]), (3.6, 22, 3.6), m('wall'), 0.05, seg=1))
    for y in (7.4, 11.2, 15.9):
        P.append(box('cornice', (T[0], y, T[1]), (4.0, 0.28, 4.0), m('trim'), 0.04, seg=1))
    for a in range(4):   # vanos del campanario
        q = a * math.pi / 2
        s, c = math.sin(q), math.cos(q)
        P.append(box('arch', (T[0] + s * 1.76, 13.1, T[1] + c * 1.76), (1.3 if c else 0.16, 2.5, 0.16 if c else 1.3), m('black'), 0))
        P.append(lathe('archtop', [(0.65, 0), (0.65, 0.16)], (T[0] + s * 1.68, 14.35, T[1] + c * 1.68), (s, 0, c), m('black'), 20))
    P.append(lathe('dome', [(1.75, 0), (1.72, 0.5), (1.5, 1.1), (1.05, 1.65), (0.5, 1.95), (0.12, 2.05), (0.08, 2.9)], (T[0], 16.0, T[1]), (0, 1, 0), m('tile'), 20))
    P += [box('cross', (T[0], 19.3, T[1]), (0.1, 1.2, 0.1), m('iron'), 0), box('cross', (T[0], 19.5, T[1]), (0.6, 0.1, 0.1), m('iron'), 0)]
    P.append(box('door', (-1.6, 1.5, -5.54), (1.9, 3.1, 0.14), m('wood'), 0.02, seg=1))
    P.append(lathe('rose', [(0.95, 0), (0.95, 0.12), (0.72, 0.14)], (-1.4, 5.4, -5.45), (0, 0, -1), m('trim'), 24))
    P.append(lathe('roseg', [(0.72, 0), (0.72, 0.03)], (-1.4, 5.4, -5.58), (0, 0, -1), m('glow'), 24))
    for z in (-2, 2, 6):
        for s in (1, -1):
            window(P, s * 4.02, 4.6, z, 0.7, 2.0, z == 2, False, -math.pi / 2 if s > 0 else math.pi / 2)
    return P


def lighthouse():
    P = [lathe('base', [(4.4, -3), (4.3, 0.6), (4.0, 0.75)], (0, 0, 0), (0, 1, 0), m('trim'), 32)]
    R = lambda t: 2.55 - 0.95 * t ** 0.8
    H = 17
    for i in range(5):
        a, b = i / 5, (i + 1) / 5
        P.append(lathe('band', [(R(a), 0), (R(lerp(a, b, 0.5)), H / 10), (R(b), H / 5)], (0, 0.7 + a * H, 0), (0, 1, 0), m('red' if i % 2 else 'white'), 32))
    y = 0.7 + H
    P.append(lathe('corbel', [(1.6, -0.7), (1.75, -0.4), (2.35, 0), (2.4, 0.22), (1.3, 0.24)], (0, y, 0), (0, 1, 0), m('white'), 32))
    for h in (0.7, 1.2):
        P.append(tube('rail', [(2.25 * math.cos(a * math.pi / 8), y + h, 2.25 * math.sin(a * math.pi / 8)) for a in range(17)], 0.03, m('iron'), 2, 6))
    for a in range(16):
        q = a * math.pi / 8
        P.append(box('bal', (2.25 * math.cos(q), y + 0.7, 2.25 * math.sin(q)), (0.04, 1.05, 0.04), m('iron'), 0))
        if a % 2 == 0:
            P.append(box('mull', (1.2 * math.cos(q), y + 1.3, 1.2 * math.sin(q)), (0.07, 2.1, 0.07), m('iron'), 0))
    P.append(lathe('lamp', [(0.55, 0), (0.75, 0.4), (0.75, 1.3), (0.5, 1.7)], (0, y + 0.45, 0), (0, 1, 0), m('glow'), 16))
    P.append(lathe('roof', [(1.5, 0), (1.45, 0.15), (0.9, 0.8), (0.25, 1.25), (0.22, 1.5), (0.05, 1.55), (0.03, 2.6)], (0, y + 2.3, 0), (0, 1, 0), m('red'), 32))
    P.append(box('door', (0, 1.75, -2.56), (1.0, 2.1, 0.2), m('shutter'), 0.03, seg=1))
    for i in range(3):
        window(P, 0, 6 + i * 4, -R((5.3 + i * 4) / H) - 0.0, 0.6, 1.0, i == 1, False)
    P.append(box('wall', (5.2, 1.0, 1.2), (5.4, 5.6, 4.6), m('wall'), 0.05, seg=1))
    tiles(2.3, 8.1, -1.5, 1.2, 3.75, 4.7, P)
    tiles(2.3, 8.1, 3.9, 1.2, 3.75, 4.7, P)
    window(P, 4.6, 2.1, -1.12, 0.8, 1.1, True)
    window(P, 6.7, 2.1, -1.12, 0.8, 1.1)
    return P


# ---------- vegetación: ramas + tarjetas de follaje
def cards(name, clumps, mat, rnd, center, up=0.6):
    """clumps: [(centro, tamaño)]. Dos tarjetas cruzadas por mata; las normales salen del centro de la copa."""
    v, f, uv, no = [], [], [], []
    for c, s in clumps:
        a0 = rnd.random() * 6.28
        for k in range(2):
            a = a0 + k * 1.57 + rnd.uniform(-0.3, 0.3)
            u = Vector((math.cos(a), rnd.uniform(-0.25, 0.25), math.sin(a))) * s
            t = Vector((-math.sin(a) * 0.55, 0.75, math.cos(a) * 0.55)).normalized() * s * 0.8
            if k:
                t = Vector((math.cos(a + 1.57) * 0.9, 0.35, math.sin(a + 1.57) * 0.9)).normalized() * s * 0.9
            b = len(v)
            cell = rnd.randrange(4)
            cx, cy = (cell % 2) * 0.5, (cell // 2) * 0.5
            for p, q in ((-1, -1), (1, -1), (1, 1), (-1, 1)):
                w = Vector(c) + u * p + t * q
                v.append(tuple(w))
                uv.append((cx + 0.25 + p * 0.245, cy + 0.25 + q * 0.245))
                n = (w - Vector(center)).normalized() + Vector((0, up, 0))
                no.append(G(*n.normalized()))
            f.append((b, b + 1, b + 2, b + 3))
    me = bpy.data.meshes.new(name)
    me.from_pydata([G(*p) for p in v], [], f)
    l = me.uv_layers.new(name='UVMap')
    for i, lp in enumerate(me.loops):
        l.data[i].uv = uv[lp.vertex_index]
    me.shade_smooth()
    me.normals_split_custom_set([no[lp.vertex_index] for lp in me.loops])
    o = link(me, name)
    me.materials.append(mat)
    return o


def pine(seed):
    rnd = random.Random(seed)
    P, C = [], []
    lean = rnd.uniform(0.5, 1.3)
    H = 6.4 if seed == 1 else 5.4
    trunk = [(0, -0.6, 0), (lean * 0.15, 1.5, 0.05), (lean * 0.55, 3.2, 0.1), (lean, H - 1.4, 0)]
    P.append(tube('trunk', trunk, [0.34, 0.25, 0.2, 0.15], m('bark'), 3, 8))
    top = Vector(trunk[-1])
    pads = [((top.x, H + 0.4, 0), 1.7)]
    n = 6 if seed == 1 else 5
    for i in range(n):
        a = i * 6.28 / n + rnd.uniform(-0.4, 0.4)
        r = rnd.uniform(1.5, 2.5)
        e = (top.x + math.cos(a) * r, H - 0.35 + rnd.uniform(-0.35, 0.35), math.sin(a) * r)
        st = Vector(trunk[2]).lerp(top, rnd.uniform(0.3, 1))
        P.append(tube('branch', [tuple(st), tuple(st.lerp(Vector(e), 0.55) + Vector((0, -0.12, 0))), e], [0.1, 0.07, 0.035], m('bark'), 2, 5))
        pads.append((e, rnd.uniform(1.1, 1.5)))
    for c, s in pads:
        for k in range(int(16 * s)):
            a, r = rnd.random() * 6.28, math.sqrt(rnd.random()) * s
            C.append(((c[0] + math.cos(a) * r, c[1] + (1 - (r / s) ** 2) * 0.55 * s + rnd.uniform(-0.18, 0.1), c[2] + math.sin(a) * r), rnd.uniform(0.5, 0.78)))
    P.append(cards('leaf', C, m('leaf'), rnd, (top.x, H - 1.6, 0)))
    return P


def cypress():
    rnd = random.Random(5)
    H, C = 9.0, []
    for k in range(120):
        t = (k + rnd.random()) / 120
        r = 0.95 * math.sin(math.pi * min(1, t * 0.93 + 0.12)) ** 0.7 * math.sqrt(rnd.random())
        a = k * 2.4
        C.append(((math.cos(a) * r, 0.5 + t * (H - 1), math.sin(a) * r), rnd.uniform(0.42, 0.62) * (1 - 0.35 * t)))
    return [tube('trunk', [(0, -0.6, 0), (0, 1.2, 0), (0.03, 3, 0)], [0.2, 0.16, 0.1], m('bark'), 2, 7), cards('leaf', C, m('leaf_dark'), rnd, (0, H * 0.45, 0), 0.25)]


def olive():
    rnd = random.Random(9)
    P, C = [tube('trunk', [(0, -0.5, 0), (0.16, 0.6, 0.05), (0.02, 1.4, 0)], [0.34, 0.26, 0.22], m('bark'), 3, 8)], []
    for i in range(5):
        a = i * 1.26 + rnd.uniform(-0.3, 0.3)
        e = Vector((math.cos(a) * 1.25, 2.6 + rnd.uniform(-0.3, 0.5), math.sin(a) * 1.25))
        P.append(tube('branch', [(0.02, 1.3, 0), (e.x * 0.45, 2.05, e.z * 0.45), tuple(e)], [0.15, 0.09, 0.04], m('bark'), 2, 5))
        for k in range(17):
            d = Vector((rnd.gauss(0, 1), rnd.gauss(0, 0.8), rnd.gauss(0, 1))).normalized() * rnd.uniform(0.55, 1.0)
            C.append((tuple(e + d), rnd.uniform(0.42, 0.62)))
    P.append(cards('leaf', C, m('leaf_grey'), rnd, (0, 2.1, 0), 0.4))
    return P


def shrub(seed, wide, high, n, mat):
    """Mata baja y apretada: lo que viste el monte."""
    rnd, C = random.Random(seed), []
    for k in range(n):
        a, r = rnd.random() * 6.28, math.sqrt(rnd.random())
        C.append(((math.cos(a) * r * wide, 0.12 + (1 - r * r) * high + rnd.uniform(-0.1, 0.1), math.sin(a) * r * wide), rnd.uniform(0.34, 0.52)))
    return [cards('bush', C, m(mat), rnd, (0, -0.5, 0))]


def flowers():
    """Buganvilla: trepa por un rincón de la casa."""
    rnd, C = random.Random(12), []
    for k in range(34):
        t = rnd.random()
        C.append(((rnd.gauss(0, 0.5 + 0.6 * t), 0.3 + t * 2.9, rnd.gauss(0, 0.3)), rnd.uniform(0.34, 0.55)))
    return [tube('trunk', [(0, -0.3, 0), (0.1, 1, 0), (0, 2.2, 0)], [0.07, 0.06, 0.04], m('bark'), 2, 5), cards('leaf', C, m('petal'), rnd, (0, 1.4, 0.6), 0.3)]


def tuft():
    """Hierba de playa: hojas largas en abanico."""
    rnd = random.Random(3)
    v, f = [], []
    for k in range(26):
        a, q, h = rnd.random() * 6.28, rnd.uniform(0.12, 0.6), rnd.uniform(0.45, 0.95)
        b = Vector((rnd.gauss(0, 0.12), -0.05, rnd.gauss(0, 0.12)))
        d, s = Vector((math.cos(a), 0, math.sin(a))), Vector((-math.sin(a), 0, math.cos(a))) * 0.032
        mid, tip = b + d * q * 0.4 + Vector((0, h * 0.65, 0)), b + d * q * 1.15 + Vector((0, h, 0))
        i = len(v)
        v += [tuple(b - s), tuple(b + s), tuple(mid + s * 0.8), tuple(mid - s * 0.8), tuple(tip)]
        f += [(i, i + 1, i + 2, i + 3), (i + 3, i + 2, i + 4)]
    return [mesh('tuft', v, f, m('straw'), 180)]


def bush():
    rnd = random.Random(8)
    C = []
    for k in range(22):
        a, r = rnd.random() * 6.28, math.sqrt(rnd.random()) * 0.8
        C.append(((math.cos(a) * r, 0.25 + (1 - r * r) * 0.45 + rnd.uniform(-0.1, 0.1), math.sin(a) * r), rnd.uniform(0.38, 0.55)))
    return [cards('bush', C, m('leaf_dry'), rnd, (0, -0.4, 0))]


def rock(seed):
    rnd = random.Random(seed + 40)
    bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=6)
    o = bpy.context.object
    planes = []
    for i in range(17):
        n = Vector((rnd.gauss(0, 1), rnd.gauss(0, 0.8), rnd.gauss(0, 1))).normalized()
        planes.append((n, rnd.uniform(0.55, 0.86)))
    off = Vector((seed * 7.1, 3, 1))
    for v in o.data.vertices:
        p = v.co.copy()
        p *= 1 + 0.22 * mn.noise(p * 1.3 + off)
        for n, d in planes:
            k = p.dot(n) - d
            if k > 0:
                p -= n * k * 0.93
        strat = math.sin((p.z * 9 + p.x * 2.2 + mn.noise(p * 2 + off) * 2.5))
        p += p.normalized() * (0.018 * strat + 0.05 * mn.fractal(p * 3.2 + off, 0.9, 2.1, 5) - 0.05 * max(0, 0.12 - abs(mn.noise(p * 2.1 - off))) / 0.12)
        v.co = Vector((p.x * (1.15 if seed else 0.95), p.y, p.z * (0.72, 0.6, 0.95)[seed]))
    o.data.materials.append(m('stone'))
    shade(o, 180)
    modify(o, 'DECIMATE', ratio=640 / len(o.data.polygons))
    shade(o, 48)
    return [o]


def crag(seed):
    """Peñasco de acantilado: bloques fracturados y apilados, con repisas."""
    rnd = random.Random(seed + 90)
    P = []
    for i in range(9 if seed == 0 else 11):
        t = i / 9
        if seed == 0:       # farallón
            c, s = (rnd.gauss(0, 0.32), 0.1 + t * 1.75, rnd.gauss(0, 0.28)), (0.95 - t * 0.5, 0.52, 0.85 - t * 0.42)
        else:               # paredón tumbado
            c, s = (-1.7 + 3.4 * i / 10, 0.35 + rnd.uniform(-0.2, 0.45), rnd.gauss(0, 0.2)), (0.62, rnd.uniform(0.6, 1.0), 0.72)
        bpy.ops.mesh.primitive_cube_add(size=2)
        o = bpy.context.object
        o.data.transform(Matrix.Translation(G(*c)) @ Matrix.Rotation(rnd.uniform(-0.5, 0.5), 4, 'Z') @ Matrix.Rotation(rnd.uniform(-0.22, 0.22), 4, 'X') @ Matrix.Rotation(rnd.uniform(-0.22, 0.22), 4, 'Y') @ Matrix.Diagonal((s[0], s[2], s[1], 1)))
        P.append(o)
    o = join(P, 'crag')
    modify(o, 'REMESH', mode='VOXEL', voxel_size=0.035)
    off = Vector((seed * 5.3, 2, 7))
    for v in o.data.vertices:
        p, n = v.co.copy(), v.normal
        crack = abs(mn.noise(Vector((p.x * 2.3, p.y * 2.3, p.z * 1.1)) + off))
        ledge = (p.z * 3.4 + 0.5 * mn.noise(p * 1.1 + off)) % 1
        v.co = p + n * (0.11 * mn.fractal(p * 1.9 + off, 0.8, 2.1, 6) - 0.1 * max(0, 1 - crack / 0.09) - 0.06 * (1 - ledge) ** 3)
    o.data.materials.clear()
    o.data.materials.append(m('stone'))
    shade(o, 180)
    modify(o, 'DECIMATE', ratio=800 / len(o.data.polygons))
    shade(o, 42)
    return [o]


# ---------- playa y mar
def parasol():
    P = [cyl('pole', (0, -0.4, 0), (0, 2.35, 0), 0.03, 0.025, m('white'), 8)]
    n = 16
    for k in range(n):
        a, b = k * 2 * math.pi / n, (k + 1) * 2 * math.pi / n
        E = lambda q, r, y: (math.cos(q) * r, y, math.sin(q) * r)
        mt = m('tint' if k // 2 % 2 else 'tint2')
        v = [(0, 2.42, 0), E(a, 0.75, 2.26), E(b, 0.75, 2.26), E(a, 1.4, 1.9), E(b, 1.4, 1.9), E(a, 1.4, 1.72), E(b, 1.4, 1.72)]
        P.append(mesh('cloth', v + [(x, y - 0.012, z) for x, y, z in v], [(0, 1, 2), (1, 3, 4, 2), (3, 5, 6, 4), (7, 9, 8), (8, 9, 11, 10), (10, 11, 13, 12)], mt, 180))
    P.append(box('towel', (0.9, 0.42, 0.5), (0.75, 0.03, 1.7), m('tint'), 0.0))
    P.append(box('bed', (0.9, 0.36, 0.5), (0.7, 0.07, 1.8), m('white'), 0.02, seg=1))
    for x in (0.62, 1.18):
        for z in (-0.25, 1.25):
            P.append(box('leg', (x, 0.1, z), (0.05, 0.5, 0.05), m('white'), 0))
    return P


def jetty():
    P = []
    for i in range(24):
        P.append(box('plank', (random.Random(i).uniform(-0.03, 0.03), 0.78, -2 + i * 0.29), (2.1, 0.07, 0.25), m('planks'), 0.012, seg=1))
    for s in (1, -1):
        P.append(box('beam', (s * 0.85, 0.65, 1.4), (0.16, 0.2, 6.9), m('wood'), 0))
        for z in (-1.5, 1.4, 4.5):
            P.append(cyl('pile', (s * 1.0, -2.4, z), (s * 1.0, 1.35, z), 0.13, 0.12, m('wood'), 10))
            P.append(lathe('rope', [(0.15, 0), (0.165, 0.05), (0.165, 0.12), (0.15, 0.17)], (s * 1.0, 0.95, z), (0, 1, 0), m('tint2'), 10))
    return P


def hullboat(L, W, D, stripe, planks=False):
    zs = [-1, -0.8, -0.4, 0, 0.4, 0.7, 0.9, 1]
    w = lambda z: W * keys(z, [(-1, 0.72), (-0.3, 1), (0.3, 0.92), (0.8, 0.42), (1, 0.03)])
    sh = lambda z: D * (0.42 + 0.16 * z * z + 0.12 * max(0, z))
    kl = lambda z: -D * 0.55 * (1 - max(0, z) ** 3 * 0.9)
    v, f, mats = [], [], []
    prof = lambda z: [(w(z), sh(z)), (w(z) * 0.985, sh(z) - D * 0.14), (w(z) * 0.93, sh(z) - D * 0.3), (w(z) * 0.62, lerp(sh(z), kl(z), 0.82)), (0, kl(z))]
    n = 9
    for z in zs:
        h = prof(z)
        for x, y in h + [(-x, y) for x, y in reversed(h[:-1])]:
            v.append((x, y, z * L / 2))
    for i in range(len(zs) - 1):
        for j in range(n - 1):
            f.append((i * n + j, i * n + j + 1, (i + 1) * n + j + 1, (i + 1) * n + j))
            mats.append(0 if j in (1, 6) else 1)
    f.append(tuple(range(n)))
    mats.append(1)
    o = mesh('hull', v, f, m('tint'), 40)
    o.data.materials.clear()
    for k in (stripe, 'tint'):
        o.data.materials.append(m(k))
    for p, q in zip(o.data.polygons, mats):
        p.material_index = q
    for s in (1, -1):
        rail = tube('rail', [(s * w(z), sh(z), z * L / 2) for z in zs], 0.035 * W, m('wood'), 2, 6)
        o = join([o, rail], 'hull')
    dk = [(w(z) * 0.95 * s, sh(z) - (D * 0.2 if planks else 0.05), z * L / 2) for s in (1, -1) for z in (zs if s > 0 else zs[::-1])]
    return [o, quad(dk, m('planks'), 'deck')]


def llaut():
    P = hullboat(4.6, 0.85, 0.95, 'white', True)
    for z in (-1.1, 0.1, 1.1):
        P.append(box('thwart', (0, 0.34, z), (1.5, 0.05, 0.26), m('wood'), 0))
    P.append(cyl('oar', (0.35, 0.44, -1.7), (0.2, 0.5, 1.6), 0.025, 0.022, m('wood'), 6))
    P.append(box('blade', (0.36, 0.44, -1.85), (0.14, 0.02, 0.5), m('wood'), 0))
    return P


def sailboat():
    P = hullboat(9.6, 1.55, 2.0, 'white')
    P.append(box('cabin', (0, 1.25, 0.5), (1.7, 0.7, 3.2), m('white'), 0.12, seg=2))
    for s in (1, -1):
        P.append(box('port', (s * 0.86, 1.3, 0.5), (0.03, 0.26, 2.2), m('glass'), 0))
    P.append(cyl('mast', (0, 0.9, 0.9), (0, 12.4, 0.8), 0.08, 0.05, m('iron'), 8))
    P.append(cyl('boom', (0, 2.1, 0.8), (0.35, 2.2, -3.6), 0.05, 0.04, m('iron'), 8))

    def sail(a, b, c, belly, name):
        A, B, C_ = map(Vector, (a, b, c))
        n = 8
        v, f = [], []
        for i in range(n + 1):
            for j in range(n + 1):
                t, u = i / n, j / n
                p = A.lerp(C_, t).lerp(B.lerp(C_, t), u)
                p.x += belly * math.sin(math.pi * u) * math.sin(math.pi * min(1, t * 0.9 + 0.1)) * (1 - t * 0.5)
                v.append(tuple(p))
        for i in range(n):
            for j in range(n):
                q = i * (n + 1) + j
                f.append((q, q + 1, q + n + 2, q + n + 1))
        o = mesh(name, v, f, m('sail'), 180)
        modify(o, 'SOLIDIFY', thickness=0.02)
        return o
    P.append(sail((0, 2.3, 0.72), (0.35, 2.35, -3.5), (0, 12.1, 0.76), 0.55, 'main'))
    P.append(sail((0, 1.5, 4.7), (0.3, 1.8, 0.7), (0, 11.2, 0.95), 0.6, 'jib'))
    return P


def buoy():
    P = [lathe('skirt', [(1.0, -0.5), (1.22, -0.3), (1.28, 0.0), (1.22, 0.3), (1.0, 0.45)], (0, 0, 0), (0, 1, 0), m('rubber_b'), 28)]
    prof = lambda y: 1.0 * (1 - y / 3.7) ** 0.85
    for i in range(4):
        a, b = 0.42 + i * 0.68, 0.42 + (i + 1) * 0.68
        ring = [(prof(a) * 0.97, a), (prof(lerp(a, b, 0.2)) + 0.05, lerp(a, b, 0.2)), (prof(lerp(a, b, 0.55)) + 0.07, lerp(a, b, 0.55)), (prof(lerp(a, b, 0.85)) + 0.045, lerp(a, b, 0.85)), (prof(b) * 0.97, b)]
        P.append(lathe('ring', ring, (0, 0, 0), (0, 1, 0), m('tint2' if i % 2 else 'tint'), 28))
    P.append(lathe('cap', [(0.2, 3.12), (0.2, 3.25), (0.08, 3.34), (0.05, 3.7)], (0, 0, 0), (0, 1, 0), m('rubber_b'), 14))
    P.append(lathe('lamp', [(0.09, 3.7), (0.11, 3.78), (0.09, 3.92), (0.03, 3.98)], (0, 0, 0), (0, 1, 0), m('glow'), 12))
    for k in range(4):
        a = k * math.pi / 2 + 0.4
        P.append(tube('strap', [(math.cos(a) * r, y, math.sin(a) * r) for r, y in ((1.24, 0.2), (1.03, 0.6), (0.98, 1.0), (0.7, 1.9), (0.3, 3.05))], 0.03, m('rubber_b'), 3, 6))
        P.append(lathe('ringm', [(0.08, 0), (0.11, 0.02), (0.08, 0.05)], (math.cos(a) * 1.24, 0.05, math.sin(a) * 1.24), (math.cos(a), 0, math.sin(a)), m('iron'), 10))
    return P


THINGS = dict(pine0=lambda: pine(1), pine1=lambda: pine(2), bush=bush, shrub0=lambda: shrub(21, 0.95, 0.5, 14, 'leaf_dry'), shrub1=lambda: shrub(22, 0.7, 0.62, 12, 'leaf_grey'), cypress=cypress, olive=olive, flowers=flowers, tuft=tuft,
              crag0=lambda: crag(0), crag1=lambda: crag(1), rock0=lambda: rock(0), rock1=lambda: rock(1), rock2=lambda: rock(2),
              house0=lambda: house(0), house1=lambda: house(1), house2=lambda: house(2), house3=lambda: house(3), house4=lambda: house(4), house5=lambda: house(5), church=church, lighthouse=lighthouse,
              parasol=parasol, jetty=jetty, llaut=llaut, sailboat=sailboat, buoy=buoy)
LEAFY = ('leaf', 'leaf_dry', 'leaf_dark', 'leaf_grey', 'petal')

if __name__ == '__main__':
    t0 = time.time()
    log = lambda *a: print(f'[escena {time.time() - t0:.0f}s]', *a, flush=True)
    reset()
    objs = {}
    for k, fn in THINGS.items():
        o = join(fn(), k)
        if not o.data.uv_layers:
            o.data.uv_layers.new(name='UVMap')
        modify(o, 'TRIANGULATE', keep_custom_normals=True)
        objs[k] = o
        o['mats'] = [q.name for q in o.data.materials]
    log({k: len(o.data.polygons) for k, o in objs.items()})

    if '--vista' in sys.argv:
        W = dict(church=16, lighthouse=16, sailboat=8, pine0=8, pine1=8, crag0=5, crag1=7, cypress=4, olive=5)
        for row, pick in enumerate((lambda k: k[:5] == 'house', lambda k: k[:5] != 'house')):
            x = 0
            for k in filter(pick, objs):
                w = W.get(k, 15 if not row else 3.2)
                objs[k].location = G(x + w / 2, 0 if row else 4, row * 90)
                x += w
        bpy.ops.mesh.primitive_plane_add(size=600, location=G(60, -0.05, 90))
        bpy.context.object.data.materials.append(M('floor', (0.4, 0.33, 0.25)))
        for nm, cx, cz, d, h in (('a', 22, 0, 40, 12), ('b', 67, 0, 40, 12), ('c', 20, 90, 34, 5), ('d', 62, 90, 40, 5)):
            shot(f'{WORK}/{nm}.png', (cx - 8, h, cz - d), (cx, 6 if nm in 'ab' else 3.5, cz), 40, (960, 500), 10, exposure=-0.6)
        sys.exit()

    # --- UV y oclusión en un atlas común (las tarjetas de follaje conservan sus UV)
    s = bpy.context.scene
    s.render.engine = 'CYCLES'
    solid = [o for k, o in objs.items()]
    bpy.ops.object.select_all(action='DESELECT')
    for i, o in enumerate(solid):
        o.location = (i * 60, 0, 0)
        o.select_set(True)
    bpy.context.view_layer.objects.active = solid[0]
    bpy.ops.object.mode_set(mode='EDIT')
    bpy.ops.mesh.select_all(action='DESELECT')
    bpy.ops.object.mode_set(mode='OBJECT')
    for o in solid:
        for p in o.data.polygons:
            p.select = o.data.materials[p.material_index].name not in LEAFY
        for e in o.data.edges:
            e.select = False
    bpy.ops.object.mode_set(mode='EDIT')
    bpy.ops.mesh.select_mode(type='FACE')
    bpy.ops.uv.smart_project(angle_limit=math.radians(62), island_margin=0.0012, area_weight=0.1)
    bpy.ops.object.mode_set(mode='OBJECT')
    log('uv')
    SIZE = 2048
    img = bpy.data.images.new('ao', SIZE, SIZE, float_buffer=True)
    img.colorspace_settings.name = 'Non-Color'
    dummy = bpy.data.images.new('nada', 8, 8)
    for mt in bpy.data.materials:
        nt = mt.node_tree
        new = lambda t: (lambda k: (setattr(k, 'name', 'B_' + t), k)[1])(nt.nodes.new(t))
        tex, em, a = new('ShaderNodeTexImage'), new('ShaderNodeEmission'), new('ShaderNodeAmbientOcclusion')
        tex.image = dummy if mt.name in LEAFY else img
        nt.nodes.active = tex
        a.inputs['Distance'].default_value = 1.6
        a.samples = 10
        nt.links.new(a.outputs['AO'], em.inputs[0])
        nt.links.new(em.outputs[0], next(k for k in nt.nodes if k.type == 'OUTPUT_MATERIAL').inputs[0])
    s.cycles.samples = 10
    s.render.bake.margin = 4
    bpy.ops.object.bake(type='EMIT')
    a = np.empty(SIZE * SIZE * 4, np.float32)
    img.pixels.foreach_get(a)
    from PIL import Image
    Image.fromarray((np.clip(a.reshape(SIZE, SIZE, 4)[::-1, :, 0], 0, 1) * 255).astype(np.uint8)).convert('RGB').save(OUT + '/escena-ao.webp', quality=78, method=6)
    log('ao', os.path.getsize(OUT + '/escena-ao.webp') // 1024, 'KB')

    head, data = dict(mats=list(MATS), things={}), b''
    for k, o in objs.items():
        remap = [list(MATS).index(q.name) for q in o.data.materials]
        for p in o.data.polygons:
            pass
        c = np.empty(len(o.data.vertices) * 3, np.float32)
        o.data.vertices.foreach_get('co', c)
        c = c.reshape(-1, 3)
        c = np.stack([c[:, 0], c[:, 2], -c[:, 1]], 1)
        lo, ext = c.min(0), np.maximum(np.ptp(c, 0), 1e-3)
        d, b = pack(o, lo, ext)
        head['things'][k] = dict(lo=lo.tolist(), ext=ext.tolist(), remap=remap, **d)
        data += b
    h = json.dumps(head).encode()
    h += b' ' * (-len(h) % 4)
    with open(OUT + '/escena.bin', 'wb') as f:
        f.write(len(h).to_bytes(4, 'little') + h + data)
    log('bin', os.path.getsize(OUT + '/escena.bin') // 1024, 'KB')
    for mt in bpy.data.materials:
        nt = mt.node_tree
        for k in [k for k in nt.nodes if k.name.startswith('B_')]:
            nt.nodes.remove(k)
        nt.links.new(nt.nodes['Principled BSDF'].outputs[0], next(k for k in nt.nodes if k.type == 'OUTPUT_MATERIAL').inputs[0])
    bpy.context.preferences.filepaths.save_version = 0
    bpy.ops.wm.save_as_mainfile(filepath=f'{HERE}/escena.blend', compress=True)
    log('fin')
