"""Piloto esculpido con campos de distancia (numpy) en la pose neutra de conducción. El juego mueve sus huesos."""
import bpy, math
import numpy as np
from skimage.measure import marching_cubes
from common import *

V = lambda *a: np.array(a, float)
unit = lambda a: a / np.linalg.norm(a)


def ik(p, q, a, b, pole):
    d = q - p
    l = min(np.linalg.norm(d), (a + b) * 0.999)
    u = unit(d)
    x = (a * a - b * b + l * l) / (2 * l)
    y = math.sqrt(max(0, a * a - x * x))
    n = unit(pole - u * pole.dot(u))
    return p + u * x + n * y


# --- articulaciones de reposo: deben coincidir con las de src/gfx/rider.js (viajan en el fichero)
HIP, CHEST = V(0, 0.80, -0.40), V(0, 1.27, -0.10)
DIR = unit(CHEST - HIP)
BACK = V(0, DIR[2], -DIR[1])
HEAD = CHEST + DIR * 0.12 + V(0, 0.092, 0.052)
REST = {'hip': HIP, 'chest': CHEST, 'head': HEAD}
for n, s in (('L', 1), ('R', -1)):
    sh, hd = CHEST + V(s * 0.195, -0.01, 0), V(s * 0.315, 0.992, 0.287)
    hp, an = HIP + V(s * 0.1, -0.01, 0), V(s * 0.345, 0.225, -0.2)
    REST['sh' + n], REST['hand' + n] = sh, hd
    wr = hd + V(-s * 0.004, 0.035, -0.075)
    REST['wrist' + n] = wr
    REST['el' + n] = ik(sh, wr, 0.29, 0.255, V(s * 0.9, -0.6, -0.3))
    REST['hp' + n], REST['ank' + n] = hp, an
    REST['kn' + n] = ik(hp, an, 0.42, 0.41, V(s * 0.5, 0.35, 1))


class Field:
    def __init__(s, lo, hi, h):
        s.lo, s.h = np.array(lo, float), h
        n = np.ceil((np.array(hi) - s.lo) / h).astype(int) + 1
        s.x, s.y, s.z = np.meshgrid(*[s.lo[i] + h * np.arange(n[i], dtype=np.float32) for i in range(3)], indexing='ij')
        s.d = np.full(s.x.shape, 9.0, np.float32)

    def cone(s, a, b, ra, rb):
        ab = b - a
        L = ab.dot(ab)
        t = np.clip(((s.x - a[0]) * ab[0] + (s.y - a[1]) * ab[1] + (s.z - a[2]) * ab[2]) / L, 0, 1)
        return np.sqrt((s.x - a[0] - t * ab[0])**2 + (s.y - a[1] - t * ab[1])**2 + (s.z - a[2] - t * ab[2])**2) - (ra + (rb - ra) * t)

    def local(s, c, R):
        dx, dy, dz = s.x - c[0], s.y - c[1], s.z - c[2]
        return [dx * r[0] + dy * r[1] + dz * r[2] for r in R]

    def ell(s, c, r, R=np.eye(3)):
        q = s.local(c, R)
        k0 = np.sqrt(sum((q[i] / r[i])**2 for i in range(3)))
        k1 = np.sqrt(sum((q[i] / r[i]**2)**2 for i in range(3))) + 1e-6
        return k0 * (k0 - 1) / k1

    def box(s, c, b, r, R=np.eye(3)):
        q = [np.abs(v) - (b[i] - r) for i, v in enumerate(s.local(c, R))]
        return np.sqrt(sum(np.maximum(v, 0)**2 for v in q)) + np.minimum(np.maximum(np.maximum(q[0], q[1]), q[2]), 0) - r

    def add(s, d, k=0.03):
        s.d = smin(s.d, d, k)

    def cut(s, d, k=0.01):
        s.d = -smin(-s.d, d, k)


def smin(a, b, k):
    h = np.maximum(k - np.abs(a - b), 0) / k
    return np.minimum(a, b) - h * h * k / 4


TR = np.array([[1, 0, 0], DIR, -BACK])  # ejes del tronco: x, a lo largo, hacia delante


def noise(p, f, seed=0):
    r = np.random.RandomState(seed)
    o = 0
    for i in range(7):
        k = unit(r.normal(size=3)) * f * (0.7 + 0.6 * r.rand())
        o = o + np.sin(p[0] * k[0] + p[1] * k[1] + p[2] * k[2] + r.rand() * 6.28)
    return o / 3.5


def torso(F, grow=0.0):
    at = lambda t, b=0.0, x=0.0: HIP + DIR * t + BACK * b + V(x, 0, 0)
    F.add(F.ell(at(0.02), (0.158 + grow, 0.125 + grow, 0.118 + grow), TR), 0.05)
    F.add(F.ell(at(0.2, 0.004), (0.138 + grow, 0.17 + grow, 0.098 + grow), TR), 0.07)
    F.add(F.ell(at(0.4, 0.008), (0.168 + grow, 0.19 + grow, 0.116 + grow), TR), 0.07)
    for s in (1, -1):
        F.add(F.ell(at(0.47, 0.03, s * 0.09), (0.085 + grow, 0.12 + grow, 0.075 + grow), TR), 0.05)   # dorsales
        F.add(F.ell(at(0.46, -0.05, s * 0.075), (0.082 + grow, 0.08 + grow, 0.05 + grow), TR), 0.05)  # pectorales


def body():
    F = Field((-0.52, 0.12, -0.68), (0.52, 1.52, 0.42), 0.0075)
    torso(F)
    for s in (1, -1):
        F.add(F.ell(HIP + V(s * 0.075, -0.03, -0.055), (0.098, 0.1, 0.1)), 0.05)
        F.add(F.cone(CHEST + V(s * 0.03, 0.07, 0.03), CHEST + V(s * 0.17, 0.005, -0.004), 0.05, 0.052), 0.05)
    F.add(F.cone(CHEST - DIR * 0.02, HEAD - V(0, 0.07, 0.02), 0.066, 0.06), 0.05)
    p = (F.x, F.y, F.z)
    for n, s in (('L', 1), ('R', -1)):
        sh, el, wr, hp, kn, an = (REST[k + n] for k in ('sh', 'el', 'wrist', 'hp', 'kn', 'ank'))
        A = Field.__new__(Field)
        A.__dict__.update(F.__dict__)
        A.d = F.ell(sh + unit(el - sh) * 0.035 + V(s * 0.008, 0.008, 0), (0.07, 0.074, 0.072))
        A.add(A.cone(sh, el, 0.056, 0.045), 0.04)
        u = unit(el - sh)
        A.add(A.cone(sh + u * 0.1 + V(0, -0.01, 0.018), sh + u * 0.21 + V(0, -0.006, 0.014), 0.036, 0.03), 0.04)
        A.add(A.cone(sh + u * 0.1 + V(0, 0.008, -0.02), sh + u * 0.24 + V(0, 0.004, -0.012), 0.038, 0.03), 0.04)
        f = unit(wr - el)
        A.add(A.cone(el, el + f * 0.09, 0.044, 0.049), 0.03)
        A.add(A.cone(el + f * 0.09, wr, 0.047, 0.031), 0.03)
        L = Field.__new__(Field)
        L.__dict__.update(F.__dict__)
        t = unit(kn - hp)
        L.d = L.cone(hp, kn, 0.092, 0.058)
        L.add(L.cone(hp + t * 0.12 + V(s * 0.012, 0.02, 0), hp + t * 0.3 + V(s * 0.006, 0.012, 0), 0.07, 0.05), 0.05)
        L.add(L.ell(kn + V(0, 0.004, 0.008), (0.056, 0.058, 0.056)), 0.03)
        c = unit(an - kn)
        L.add(L.cone(kn, an, 0.054, 0.04), 0.03)
        L.add(L.cone(kn + c * 0.09 - V(0, 0, 0.026), kn + c * 0.2 - V(0, 0, 0.018), 0.046, 0.036), 0.05)
        # arrugas del neopreno junto a las articulaciones
        for G_, j, ax, r, amp in ((A, el, f, 0.075, 0.0032), (A, sh + u * 0.06, u, 0.06, 0.002), (L, kn, c, 0.1, 0.0036), (L, hp + t * 0.09, t, 0.08, 0.0036), (L, an, c, 0.07, 0.0024)):
            dst = np.sqrt((F.x - j[0])**2 + (F.y - j[1])**2 + (F.z - j[2])**2)
            al = (F.x - j[0]) * ax[0] + (F.y - j[1]) * ax[1] + (F.z - j[2]) * ax[2]
            G_.d = G_.d - amp * np.exp(-(dst / r)**2) * np.sin(al * 235 + noise(p, 16, 3) * 2.2)
        F.add(A.d, 0.035)
        F.add(L.d, 0.04)
    F.d -= 0.0016 * noise(p, 34, 5)
    return F


def vest():
    F = Field((-0.27, 0.74, -0.62), (0.27, 1.45, 0.22), 0.006)
    F.d[:] = 9
    torso(F, 0.026)
    for s in (1, -1):
        F.add(F.cone(CHEST + V(s * 0.105, 0.045, 0.035), CHEST + V(s * 0.105, 0.05, -0.04), 0.044, 0.044), 0.05)
    x, a, f = F.local(HIP, TR)
    F.d = np.maximum(F.d, -(a - 0.085))
    F.d = np.maximum(F.d, a - 0.615)
    for n, s in (('L', 1), ('R', -1)):
        sh, el = REST['sh' + n], REST['el' + n]
        F.cut(F.cone(sh + V(s * 0.02, 0.0, 0), sh + (el - sh) * 0.7, 0.083, 0.09), 0.02)
    F.cut(F.cone(CHEST - DIR * 0.0 + V(0, 0.05, 0.03), HEAD + V(0, 0.02, 0.02), 0.078, 0.12), 0.02)
    # costuras entre bloques de espuma
    g = lambda v, w: np.exp(-(v / w)**2)
    seam = g(a - 0.215, 0.006) + g(a - 0.335, 0.006) + g(a - 0.455, 0.006) * (np.abs(x) < 0.12)
    seam = seam + g(np.abs(x) - 0.118, 0.006) + g(x, 0.005) * (f > 0)
    F.d += 0.0075 * np.minimum(seam, 1)
    F.d -= 0.001 * noise((F.x, F.y, F.z), 45, 9)
    return F


def straps():
    F = Field((-0.27, 0.74, -0.62), (0.27, 1.45, 0.22), 0.006)
    torso(F, 0.0315)
    a = F.local(HIP, TR)[1]
    band = np.minimum(np.abs(a - 0.275), np.abs(a - 0.155)) - 0.017
    F.d = np.maximum(np.maximum(F.d, band), -(F.d + 0.012))
    return F


def fist(s):
    c = REST['hand' + ('L' if s > 0 else 'R')]
    F = Field(c - 0.13, c + 0.13, 0.0042)
    P = lambda x, ang, r: c + V(s * x, math.sin(ang) * r, math.cos(ang) * r)  # ángulo 0 = delante, 90° = arriba
    D = math.radians
    wr = REST['wrist' + ('L' if s > 0 else 'R')]
    F.d = F.cone(P(-0.028, D(118), 0.04), P(0.03, D(118), 0.038), 0.019, 0.018)
    F.add(F.cone(P(0.0, D(125), 0.045), wr, 0.034, 0.031), 0.03)
    F.add(F.cone(P(-0.02, D(110), 0.044), wr, 0.026, 0.028), 0.03)
    for i in range(4):
        x = -0.035 + i * 0.0235
        w = (0.0118, 0.0124, 0.012, 0.0108)[i]
        ang = [D(v) for v in (104, 52, 2, -48, -92)]
        for j in range(4):
            F.add(F.cone(P(x, ang[j], 0.036), P(x, ang[j + 1], 0.034), w + (0.0012 if j == 0 else 0), w), 0.005)
    th = [P(-0.045, D(150), 0.045), P(-0.052, D(205), 0.04), P(-0.045, D(265), 0.036), P(-0.03, D(300), 0.036)]
    for j in range(3):
        F.add(F.cone(th[j], th[j + 1], 0.0155 - j * 0.0012, 0.0145 - j * 0.0012), 0.01)
    f = unit(REST['el' + ('L' if s > 0 else 'R')] - wr)
    F.add(F.cone(wr - f * 0.01, wr + f * 0.045, 0.036, 0.0395), 0.012)   # puño del guante
    F.cut(0.045 - ((F.x - wr[0]) * f[0] + (F.y - wr[1]) * f[1] + (F.z - wr[2]) * f[2]), 0.004)
    return F


def boot(s):
    a = REST['ank' + ('L' if s > 0 else 'R')]
    F = Field(a + V(-0.12, -0.16, -0.14), a + V(0.12, 0.12, 0.24), 0.0055)
    out = V(s * 0.16, 0, 0.987)
    F.d = F.cone(a + V(0, 0.07, -0.004), a + V(0, -0.03, -0.012), 0.047, 0.043)
    F.add(F.cone(a + V(0, -0.052, -0.02), a + V(0, -0.066, 0) + out * 0.13, 0.04, 0.036), 0.05)
    F.add(F.cone(a + V(0, -0.03, 0.01), a + V(0, -0.066, 0) + out * 0.12, 0.04, 0.03), 0.04)
    F.d = np.maximum(F.d, -(F.y - (a[1] - 0.098)))
    sole = F.cone(a + V(0, -0.088, -0.025), a + V(0, -0.088, 0) + out * 0.137, 0.046, 0.045)
    sole = np.maximum(sole, np.abs(F.y - (a[1] - 0.095)) - 0.0115)
    return F, sole


def helmet():
    c = HEAD
    F = Field(c - V(0.18, 0.2, 0.2), c + V(0.18, 0.2, 0.26), 0.0048)
    x, y, z = F.x - c[0], F.y - c[1], F.z - c[2]
    shell = F.ell(c + V(0, 0.012, -0.012), (0.131, 0.148, 0.163))
    shell = smin(shell, F.ell(c + V(0, -0.075, 0.075), (0.092, 0.052, 0.098)), 0.05)      # mentonera
    shell = smin(shell, F.ell(c + V(0, -0.07, -0.05), (0.112, 0.075, 0.105)), 0.05)       # nuca
    ridge = F.cone(c + V(0, 0.147, 0.03), c + V(0, 0.115, -0.135), 0.022, 0.012)
    shell = smin(shell, ridge, 0.035)
    for s in (1, -1):
        shell = smin(shell, F.cone(c + V(s * 0.088, 0.105, 0.06), c + V(s * 0.085, 0.06, -0.14), 0.024, 0.012), 0.035)
    # apertura del visor
    op = np.maximum(np.abs(y - 0.004 - 0.12 * np.maximum(0, 0.08 - z)) - 0.046 + 0.10 * np.maximum(0, 0.09 - z), -(z - 0.012))
    neck = -(y + 0.118)
    base = np.maximum(shell, neck)
    sh = -smin(-base, op, 0.008)
    # rejillas
    for s in (1, -1):
        sh = -smin(-sh, F.box(c + V(0, -0.078 - 0.009 * s, 0.172), (0.036 + 0.006 * s, 0.0042, 0.02), 0.002), 0.003)
        sh = -smin(-sh, F.box(c + V(s * 0.05, 0.118, 0.085), (0.017, 0.012, 0.012), 0.004), 0.004)
        sh = -smin(-sh, F.box(c + V(s * 0.045, 0.03, -0.178), (0.018, 0.007, 0.02), 0.004), 0.004)
    dark = np.maximum(shell + 0.012, neck)                          # interior, asoma por aberturas
    vis = np.maximum(np.maximum(shell + 0.0045, op - 0.004), -(z + 0.02))
    # visera
    pk = F.ell(c + V(0, 0.055, 0.045), (0.128, 0.128, 0.22))
    pk = np.maximum(np.abs(pk + 0.0035) - 0.0045, -(z - 0.075 - 0.25 * x * x / 0.1))
    pk = np.maximum(pk, -(y - 0.098 + 0.16 * (z - 0.1)))
    pk = np.maximum(pk, np.abs(x) - 0.092)
    trim = np.maximum(np.maximum(np.abs(shell) - 0.005, neck), y + 0.106)
    return F, dict(shell=sh, helmet_dark=dark, visor=vis, peak=pk - 0.001, trim=trim)


def extract(F, d, name, mat, keep=1.0):
    d = np.pad(d, 1, constant_values=1.0)
    v, f, _, _ = marching_cubes(d, 0.0, spacing=(F.h,) * 3)
    v = v + F.lo - F.h
    o = mesh(name, v.tolist(), [tuple(int(i) for i in t) for t in f], mat, 180)
    me = o.data
    # suavizado ligero para borrar la rejilla
    modify(o, 'SMOOTH', factor=0.5, iterations=2)
    if keep < 1:
        modify(o, 'DECIMATE', ratio=keep)
    shade(o, 180)
    return o


def verts(o):
    n = len(o.data.vertices)
    a = np.empty(n * 3, np.float32)
    o.data.vertices.foreach_get('co', a)
    a = a.reshape(-1, 3)
    return np.stack([a[:, 0], a[:, 2], -a[:, 1]], 1)  # a ejes del juego


BONES = ['pelvis', 'chest', 'head'] + [b + s for s in 'LR' for b in ('ua', 'fa', 'hand', 'th', 'sh', 'foot')]
SEG = {'pelvis': (HIP - DIR * 0.04, HIP + DIR * 0.14), 'chest': (HIP + DIR * 0.3, CHEST + DIR * 0.06)}
for n in 'LR':
    SEG.update({'ua' + n: (REST['sh' + n], REST['el' + n]), 'fa' + n: (REST['el' + n], REST['wrist' + n]), 'th' + n: (REST['hp' + n], REST['kn' + n]), 'sh' + n: (REST['kn' + n], REST['ank' + n])})


def segdist(p, a, b):
    ab = b - a
    t = np.clip((p - a) @ ab / ab.dot(ab), 0, 1)
    return np.linalg.norm(p - a - t[:, None] * ab, axis=1)


def skin(o, only=None):
    p = verts(o)
    W = np.zeros((len(p), len(BONES)), np.float32)
    if isinstance(only, str):
        W[:, BONES.index(only)] = 1
    else:
        rad = dict(pelvis=0.1, chest=0.11, ua=0.05, fa=0.04, th=0.075, sh=0.048)
        for b in only or SEG:
            k = b if b in rad else b[:-1]
            sd = segdist(p, *SEG[b]) - rad[k]
            W[:, BONES.index(b)] = np.exp(-np.clip(sd, -0.02, 1) / (0.03 if k in ('pelvis', 'chest') else 0.016))
            if b[-1] in 'LR' and b not in rad:     # cada lado mueve solo su lado
                W[p[:, 0] * (1 if b[-1] == 'L' else -1) < -0.02, BONES.index(b)] = 0
    W /= W.sum(1, keepdims=True) + 1e-9
    for i, b in enumerate(BONES):
        g = o.vertex_groups.new(name=b)
        for j in np.nonzero(W[:, i] > 0.01)[0]:
            g.add([int(j)], float(W[j, i]), 'REPLACE')


def step(e0, e1, x):
    t = np.clip((x - e0) / (e1 - e0), 0, 1)
    return t * t * (3 - 2 * t)


def build():
    suit = material('suit', (0.02, 0.026, 0.045), 0.62)
    ves = material('vest', (0.85, 0.8, 0.72), 0.6)
    webbing = material('webbing', (0.02, 0.02, 0.022), 0.7)
    glove = material('glove', (0.018, 0.018, 0.02), 0.65)
    bootm = material('boot', (0.022, 0.022, 0.026), 0.55)
    sole = material('sole', (0.5, 0.5, 0.5), 0.8)
    shell = material('helmet', (0.75, 0.05, 0.02), 0.22, 0, 1)
    dark = material('helmet_dark', (0.012, 0.012, 0.014), 0.6)
    vis = material('visor', (0.02, 0.016, 0.03), 0.04, 0.9)
    P = []

    F = body()
    o = extract(F, F.d, 'body', suit, 0.34)
    skin(o)
    P.append(o)

    F = vest()
    o = extract(F, F.d, 'vest', ves, 0.4)
    skin(o, ('pelvis', 'chest'))
    P.append(o)
    F = straps()
    o = extract(F, F.d, 'straps', webbing, 0.3)
    skin(o, ('pelvis', 'chest'))
    P.append(o)
    for t in (0.155, 0.275):
        c = HIP + DIR * t - BACK * (0.142 if t > 0.2 else 0.137)
        o = box('buckle', c, (0.06, 0.036, 0.016), webbing, 0.005, (-math.asin(DIR[2]), 0, 0))
        skin(o, ('pelvis', 'chest'))
        P.append(o)

    for n, s in (('L', 1), ('R', -1)):
        F = fist(s)
        o = extract(F, F.d, 'glove', glove, 0.42)
        skin(o, 'hand' + n)
        P.append(o)
        F, so = boot(s)
        o = extract(F, F.d, 'boot', bootm, 0.4)
        skin(o, 'foot' + n)
        P.append(o)
        o = extract(F, so, 'sole', sole, 0.3)
        skin(o, 'foot' + n)
        P.append(o)

    F, parts = helmet()
    for k, m, r in (('shell', shell, 0.45), ('helmet_dark', dark, 0.1), ('visor', vis, 0.35), ('peak', shell, 0.45), ('trim', dark, 0.3)):
        o = extract(F, parts[k], k, m, r)
        skin(o, 'head')
        P.append(o)
    return P



def masks(part, p):
    """(principal, contraste) en 0..1 para puntos p de una pieza."""
    z = np.zeros(len(p))
    if part == 'suit':
        main, acc = z.copy(), z.copy()
        for n, s in (('L', 1), ('R', -1)):
            sh, el, wr, hp, kn, an = (REST[k + n] for k in ('sh', 'el', 'wrist', 'hp', 'kn', 'ank'))

            def band(a, b, side, w, t0, t1):  # franja lateral a lo largo del hueso, entre t0 y t1
                ab = b - a
                t = (p - a) @ ab / ab.dot(ab)
                r = p - a - np.outer(t, ab)
                u = unit(side - ab * side.dot(ab) / ab.dot(ab))
                rad = np.linalg.norm(r, axis=1)
                ang = (r @ u) / (rad + 1e-6)
                return step(w - 0.012, w + 0.012, ang) * step(t0, t0 + 0.006, t) * step(t1 + 0.006, t1, t) * (rad < 0.12) * (p[:, 0] * s > 0)
            up, leg = V(s, 0.5, 0), V(s, 0.35, 0)
            for q in (band(sh, el, up, 0.4, 0.16, 0.9), band(el, wr, up, 0.4, 0.12, 0.66), band(hp, kn, leg, 0.62, 0.22, 0.86), band(kn, an, V(s, 0, 0.2), 0.6, 0.16, 0.84)):
                main = np.maximum(main, q)
            for q in (band(sh, el, up, 0.28, 0.16, 0.9) - band(sh, el, up, 0.4, 0.1, 1), band(hp, kn, leg, 0.5, 0.22, 0.86) - band(hp, kn, leg, 0.62, 0.1, 1), band(el, wr, up, -2, 0.7, 0.76)):
                acc = np.maximum(acc, q)
        acc = np.clip(acc, 0, 1)
        return main * (1 - acc), acc
    q = (p - HIP) @ TR.T
    if part == 'vest':
        return np.maximum(step(0.1165, 0.1185, np.abs(q[:, 0])), step(0.216, 0.214, q[:, 1])), z
    side = 'L' if p[:, 0].mean() > 0 else 'R'
    s = np.where(p[:, 0] > 0, 1, -1)
    if part == 'glove':
        c = REST['handL']
        r = np.hypot(p[:, 1] - c[1], p[:, 2] - c[2])
        return step(0.043, 0.0445, r) * (p[:, 1] > c[1] + 0.012) * (p[:, 2] > c[2] - 0.05), z
    if part == 'boot':
        a = REST['ankL']
        return step(0.045, 0.047, p[:, 2] - a[2]) * step(0.085, 0.083, p[:, 2] - a[2]), z
    if part == 'helmet':
        q = p - HEAD
        ax = np.abs(q[:, 0])
        l = q[:, 1] + 0.012 + 0.5 * q[:, 2]
        top = step(0.034, 0.0325, ax) * (q[:, 1] > 0.02)
        ray = step(0.024, 0.0225, np.abs(l)) * step(0.07, 0.072, ax) * (q[:, 2] < 0.1)
        ray2 = step(0.0065, 0.005, np.abs(l + 0.042)) * step(0.07, 0.072, ax) * (q[:, 2] < 0.1)
        return z, np.maximum(np.maximum(top, ray), ray2)
    return z, z
