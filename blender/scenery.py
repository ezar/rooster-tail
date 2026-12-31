"""Objetos del paisaje. python scenery.py [--vista]  → assets/escena.bin, escena-ao.webp y escena.blend"""
import sys, json, random, time
import numpy as np
from common import *
from mathutils import noise as mn, Matrix
from pack import pack

M = lambda n, c, r=0.9, m=0.0: material(n, c, r, m)
MATS = dict(
    wall=(0.9, 0.84, 0.74), trim=(0.75, 0.68, 0.58), tile=(0.5, 0.17, 0.08), shutter=(0.1, 0.25, 0.27), wood=(0.3, 0.17, 0.09),
    glass=(0.04, 0.05, 0.07), glow=(1, 0.65, 0.3), iron=(0.03, 0.03, 0.035), bark=(0.2, 0.11, 0.07), leaf=(0.12, 0.17, 0.06), leaf_dry=(0.25, 0.23, 0.08),
    stone=(0.4, 0.25, 0.19), red=(0.6, 0.06, 0.03), white=(0.88, 0.84, 0.77), black=(0.02, 0.02, 0.024), tint=(0.8, 0.4, 0.1), tint2=(0.9, 0.9, 0.9),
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
    rows = 3
    for i in range(n):
        xc = x0 + (i + 0.5) * (x1 - x0) / n
        r = (x1 - x0) / n * 0.5
        for k in range(rows + 1):
            t = k / rows
            for a in range(5):
                q = math.pi * a / 4
                up = math.sin(q) * r * 0.95 + (0.03 if k % 2 == 0 else 0)
                v.append((xc - math.cos(q) * r, y0 + dy * t + up * abs(dz) / L, eave + dz * t - up * dy / L * math.copysign(1, dz)))
        b = i * (rows + 1) * 5
        for k in range(rows):
            for a in range(4):
                q = b + k * 5 + a
                f.append((q, q + 1, q + 6, q + 5))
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


def house(kind):
    rnd = random.Random(kind * 7 + 1)
    P = []
    W, D, H = ((7.2, 7, 6.2), (8.4, 6.4, 5.6), (6, 6.4, 8.6))[kind]
    P.append(box('wall', (0, H / 2 - 3, 0), (W, H + 6, D), m('wall'), 0.05, seg=1))
    P.append(box('plinth', (0, -2.6, 0), (W + 0.16, 6.2, D + 0.16), m('trim'), 0.03, seg=1))
    o = 0.45
    if kind != 1:
        rise = 1.35
        tiles(-W / 2 - o, W / 2 + o, -D / 2 - o, 0.02, H - 0.05, H + rise, P)
        tiles(-W / 2 - o, W / 2 + o, D / 2 + o, -0.02, H - 0.05, H + rise, P)
        P.append(tube('ridge', [(-W / 2 - o, H + rise + 0.05, 0), (W / 2 + o, H + rise + 0.05, 0)], 0.15, m('tile'), 1, 8))
        for s in (1, -1):
            P.append(mesh('gable', [(s * W / 2, H - 0.05, -D / 2), (s * W / 2, H - 0.05, D / 2), (s * W / 2, H + rise - 0.15, 0), (s * (W / 2 - 0.2), H - 0.05, -D / 2), (s * (W / 2 - 0.2), H - 0.05, D / 2), (s * (W / 2 - 0.2), H + rise - 0.15, 0)], [(0, 1, 2), (3, 5, 4), (0, 2, 5, 3), (1, 4, 5, 2)], m('wall')))
    else:   # azotea con pretil y cuerpo trasero en teja
        for a, c, s in ((0, -D / 2 + 0.12, (W, 0.9, 0.24)), (W / 2 - 0.14, -D * 0.2 + 0.26, (0.24, 0.86, D * 0.6)), (-W / 2 + 0.14, -D * 0.2 + 0.26, (0.24, 0.86, D * 0.6))):
            P.append(box('parapet', (a, H + 0.4, c), s, m('wall'), 0.04, seg=1))
        P.append(box('wall', (0.8, H + 1.3, D * 0.22), (W - 1.6, 2.6, D * 0.55), m('wall'), 0.04, seg=1))
        tiles(-W / 2 + 1.2, W / 2 + 0.4, -D * 0.1, D / 2 + 0.1, H + 2.55, H + 3.4, P)
        window(P, 0.2, H + 1.45, D * 0.22 - D * 0.275 - 0.02, 0.9, 1.2, True)
        for i in range(4):   # pérgola
            P.append(box('perg', (-W / 2 + 0.7 + i * 0.9, H + 2.35, -D * 0.28), (0.1, 0.12, D * 0.4), m('wood'), 0))
        for s in (-W / 2 + 0.7, -W / 2 + 3.4):
            P.append(box('post', (s, H + 1.2, -D * 0.44), (0.12, 2.3, 0.12), m('wood'), 0))
    P.append(box('chim', (W * 0.28, H + 1.5, D * 0.18), (0.6, 1.7, 0.6), m('wall'), 0.03, seg=1))
    P.append(box('chimtop', (W * 0.28, H + 2.4, D * 0.18), (0.8, 0.12, 0.8), m('tile'), 0))
    floors = 2 if kind != 2 else 3
    zf = -D / 2 - 0.02
    for f in range(floors):
        y = 1.55 + f * 2.75
        for i, x in enumerate((-W * 0.29, W * 0.29) if W < 8 else (-W * 0.33, 0, W * 0.33)):
            if f == 0 and i == 0:
                P.append(box('door', (x, 1.02, zf + 0.0), (1.0, 2.1, 0.12), m('shutter'), 0.02, seg=1))
                P.append(box('lintel', (x, 2.18, zf - 0.03), (1.35, 0.2, 0.2), m('trim'), 0))
                P.append(box('step', (x, -0.08, zf - 0.35), (1.5, 0.2, 0.7), m('trim'), 0.02, seg=1))
                continue
            window(P, x, y, zf, 0.88, 1.3 if f else 1.15, rnd.random() < 0.5)
        for s in (1, -1):
            for q in (-D * 0.22, D * 0.22):
                if rnd.random() < 0.7:
                    window(P, s * (W / 2 + 0.02), y, q, 0.8, 1.15, rnd.random() < 0.25, True, -s * math.pi / 2 if s > 0 else math.pi / 2)
    if kind == 2:     # balcón con barandilla
        y = 3.35
        P.append(box('balc', (0, y, zf - 0.5), (W * 0.86, 0.14, 1.0), m('trim'), 0.02, seg=1))
        P.append(box('rail', (0, y + 0.98, zf - 0.96), (W * 0.86, 0.05, 0.05), m('iron'), 0))
        for i in range(17):
            P.append(box('bal', (-W * 0.42 + i * W * 0.84 / 16, y + 0.5, zf - 0.96), (0.028, 0.95, 0.028), m('iron'), 0))
    if kind == 0:     # toldo
        P.append(mesh('awn', [(0.2, 2.75, zf), (W / 2 - 0.2, 2.75, zf), (W / 2 - 0.2, 2.2, zf - 1.5), (0.2, 2.2, zf - 1.5), (0.2, 2.7, zf), (W / 2 - 0.2, 2.7, zf), (W / 2 - 0.2, 2.15, zf - 1.5), (0.2, 2.15, zf - 1.5)], [(0, 1, 2, 3), (7, 6, 5, 4), (3, 2, 6, 7), (0, 3, 7, 4), (1, 5, 6, 2)], m('tint')))
    return P


def church():
    P = [box('wall', (0, 0.5, 1), (8, 13, 13), m('wall'), 0.05, seg=1), box('plinth', (0, -2.6, 0.8), (8.3, 6.4, 13.4), m('trim'), 0.03, seg=1)]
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
    modify(o, 'DECIMATE', ratio=520 / len(o.data.polygons))
    shade(o, 48)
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


THINGS = dict(pine0=lambda: pine(1), pine1=lambda: pine(2), bush=bush, rock0=lambda: rock(0), rock1=lambda: rock(1), rock2=lambda: rock(2),
              house0=lambda: house(0), house1=lambda: house(1), house2=lambda: house(2), church=church, lighthouse=lighthouse,
              parasol=parasol, jetty=jetty, llaut=llaut, sailboat=sailboat, buoy=buoy)
LEAFY = ('leaf', 'leaf_dry')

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
        x = 0
        for k, o in objs.items():
            w = {'house0': 13, 'house1': 13, 'house2': 12, 'church': 14, 'lighthouse': 16, 'sailboat': 8, 'pine0': 8, 'pine1': 8}.get(k, 4.5)
            o.location = G(x + w / 2, 0, 0)
            x += w
        bpy.ops.mesh.primitive_plane_add(size=600, location=G(60, -0.05, 0))
        bpy.context.object.data.materials.append(M('floor', (0.4, 0.33, 0.25)))
        for nm, cx, d in (('a', 21, 40), ('b', 62, 40), ('c', 93, 36), ('d', 116, 26)):
            shot(f'{WORK}/{nm}.png', (cx - 5, 6, -d), (cx, 5 if nm != 'd' else 3.5, 0), 40, (960, 500), 12, exposure=-0.6)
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
