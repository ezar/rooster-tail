"""python detail.py agil|equilibrada|rapida|piloto → assets/<nombre>-relieve.webp
Relieve fino en espacio tangente: costuras, pliegues, antideslizante, tornillería y golpes. Parte del .blend ya hecho por bake.py.
Dos paneles en gris (pendiente en u y en v), para que la compresión no mezcle canales."""
import sys, time
import numpy as np
from PIL import Image
from common import *
import jetski, rider

name = sys.argv[1]
PILOT = name == 'piloto'
SIZE = 1536
t0 = time.time()
bpy.ops.wm.open_mainfile(filepath=f'{HERE}/{name}.blend')
s, obj = bpy.context.scene, bpy.data.objects[name]
s.render.engine = 'CYCLES'
s.cycles.samples = 1
mats = [m.name for m in obj.data.materials]


def bake(kind):
    img = bpy.data.images.new(kind, SIZE, SIZE, float_buffer=True)
    img.colorspace_settings.name = 'Non-Color'
    for i, m in enumerate(obj.data.materials):
        nt = m.node_tree
        tex, em, g, v = (nt.nodes.new('ShaderNode' + t) for t in ('TexImage', 'Emission', 'NewGeometry', 'VectorMath'))
        tex.image = img
        nt.nodes.active = tex
        v.operation = 'ADD'
        v.inputs[1].default_value = (4, 4, 4)
        nt.links.new(g.outputs['Position' if kind == 'pos' else 'Normal'], v.inputs[0])
        if kind == 'id':
            em.inputs[0].default_value = (i + 1, 0, 0, 1)
        else:
            nt.links.new(v.outputs[0], em.inputs[0])
        nt.links.new(em.outputs[0], next(k for k in nt.nodes if k.type == 'OUTPUT_MATERIAL').inputs[0])
    s.render.bake.margin = 4
    active(obj)
    bpy.ops.object.bake(type='EMIT')
    a = np.empty(SIZE * SIZE * 4, np.float32)
    img.pixels.foreach_get(a)
    return a.reshape(SIZE, SIZE, 4)[::-1, :, :3]


J = lambda a: np.stack([a[..., 0], a[..., 2], -a[..., 1]], -1)
raw = bake('pos')
hit = raw[..., 0] > 0
P, NR = J(raw - 4), J(bake('nor') - 4)
pid = np.rint(bake('id')[..., 0]).astype(int)
H = np.zeros((SIZE, SIZE), np.float64)
g = lambda v, w: np.exp(-(v / w)**2)
saw = lambda v: np.abs((v % 1) - 0.5) * 2                       # 0..1..0 con periodo 1


def fbm(p, f, seed, octs=3):
    o, a = 0, 1
    for k in range(octs):
        o = o + a * rider.noise(p.T, f * 2**k, seed + k)
        a *= 0.5
    return o


def stitch(d, t, pitch=0.009):
    """Pespunte: surco con puntadas. d = distancia a la costura, t = avance a lo largo."""
    return -0.0011 * g(d, 0.0035) + 0.0011 * g(d, 0.0015) * (saw(t / pitch) > 0.35)


def folds(p, j, ax, r, amp, f, seed):
    """Pliegues que rodean una articulación."""
    q = p - j
    al = q @ ax
    # crestas que nacen, se cruzan y mueren: nunca anillos completos
    wave = np.sin(al * f * 0.62 + fbm(p, 21, seed, 2) * 3.4)
    alive = np.clip(0.42 + 0.75 * fbm(p, 24, seed + 50, 2), 0, 1.3)
    return amp * 1.25 * np.exp(-(np.linalg.norm(q, axis=1) / r)**2) * alive * (np.maximum(wave, -0.35)**2 * np.sign(wave) * 0.5 + wave * 0.5)


for i, m in enumerate(mats):
    w = (pid == i + 1) & hit
    if not w.any():
        continue
    p, nr = P[w].astype(np.float64), NR[w]
    x, y, z = p.T
    h = np.zeros(len(p))
    if m == 'suit':
        h += 0.0009 * fbm(p, 38, 5) + 0.00016 * fbm(p, 420, 9, 2)
        D, T = rider.DIR, rider.HIP
        for n, sd in (('L', 1), ('R', -1)):
            on = x * sd > -0.03
            sh, el, wr, hp, kn, an = (rider.REST[k + n] for k in ('sh', 'el', 'wrist', 'hp', 'kn', 'ank'))
            U = rider.unit
            for k, (j, ax, r, amp, f) in enumerate(((el, U(wr - el), 0.09, 0.0042, 210), (sh + U(el - sh) * 0.07, U(el - sh), 0.08, 0.0035, 170), (sh + U(el - sh) * 0.18, U(el - sh), 0.06, 0.0018, 150),
                                                   (wr - U(wr - el) * 0.05, U(wr - el), 0.05, 0.0026, 230), (kn, U(an - kn), 0.12, 0.0048, 165), (kn + U(an - kn) * 0.16, U(an - kn), 0.09, 0.0022, 150),
                                                   (hp + U(kn - hp) * 0.1, U(kn - hp), 0.12, 0.0046, 140), (an, U(an - kn), 0.08, 0.0036, 190))):
                h += on * folds(p, j, ax, r, amp, f, 20 + k)
            for a, b, t0_, t1 in ((sh, el, 0.05, 1), (el, wr, 0, 0.95), (hp, kn, 0.08, 1), (kn, an, 0, 0.95)):   # costuras a lo largo del miembro
                ab = b - a
                L = np.linalg.norm(ab)
                t = (p - a) @ ab / L**2
                r = p - a - np.outer(t, ab)
                for side in (rider.V(sd, 0.5, 0), rider.V(-sd, -0.3, -0.4)):
                    u = U(side - ab * side.dot(ab) / L**2)
                    v = np.cross(ab / L, u)
                    near = (np.linalg.norm(r, axis=1) < 0.13) & (r @ u > 0) & (t > t0_) & (t < t1) & on
                    h += near * stitch(r @ v, t * L)
            # rodillera y codera con nervios
            for c, R, pit in ((kn, 0.06, 0.017), (el, 0.042, 0.014)):
                q = p - c - rider.V(0, 0.0, 0.02 if c is kn else -0.02)
                d = np.linalg.norm(q * [1, 0.8, 1], axis=1)
                face = nr @ (rider.V(0, 0.5, 0.85) if c is kn else rider.V(sd * 0.6, -0.2, -0.75)) > 0.25
                h += on * face * (0.0028 * rider.step(R, R - 0.006, d) + 0.0013 * rider.step(R - 0.006, R - 0.012, d) * saw(q[:, 1] / pit))
    elif m == 'vest':
        q = (p - rider.HIP) @ rider.TR.T
        a = q[:, 1]
        h += 0.0011 * fbm(p, 30, 2) + 0.00012 * fbm(p, 500, 3, 2)
        for c in (0.215, 0.335, 0.455):
            d = a - c
            h += stitch(d - 0.009, q[:, 0]) + stitch(d + 0.009, q[:, 0])
            h += 0.0016 * g(d, 0.03) * np.sin(q[:, 0] * 150 + fbm(p, 20, 7, 2) * 2)      # frunces junto a la costura
        for c in (0.118, -0.118):
            h += stitch(q[:, 0] - c - 0.009, a) + stitch(q[:, 0] - c + 0.009, a)
    elif m == 'webbing':
        h += 0.0005 * saw((x + y) / 0.004) + 0.0005 * saw((x - y) / 0.004)
    elif m == 'glove':
        h += 0.0007 * fbm(p, 60, 3) + 0.0011 * (saw(y / 0.008) * saw(x / 0.008))
    elif m in ('boot', 'rubber'):
        h += 0.0005 * fbm(p, 45, 4) + (0.0012 * saw(y / 0.011) if m == 'boot' else 0)
    elif m == 'sole':
        h += 0.002 * (saw(z / 0.018) > 0.5)
    elif m == 'vinyl' or m == 'vinyl_accent':
        L = jetski.Shape(name).L
        ax = np.abs(x)
        top = y > 0.56
        h += 0.00025 * fbm(p, 190, 3, 2)                                           # grano del vinilo
        h += top * (ax < 0.064) * 0.0016 * saw(z / 0.052)                           # canalé del asiento
        h += top * (stitch(ax - 0.066, z) + stitch(ax - 0.1, z))
        h += ~top * 0.0012 * np.sin(z * 90 + fbm(p, 12, 6, 2) * 2) * g(y - 0.47, 0.05)    # tensión del tapizado
    elif m == 'deckmat':
        a, b_ = (x + z) / 0.021, (x - z) / 0.021                                     # espuma EVA con rombos
        h += -0.0022 * np.maximum(g(saw(a) - 0, 0.2), g(saw(b_) - 0, 0.2)) + 0.0003 * fbm(p, 260, 8, 2)
    elif m in ('body_dark',):
        h += 0.00042 * fbm(p, 330, 5, 2)                                           # plástico texturado
        S = jetski.Shape(name)
        k = z / S.L
        h += -0.0016 * (g(k - 0.3, 0.004) + g(k + 0.62, 0.004)) * (y > 0.1)
    elif m in ('paint_main', 'paint_accent', 'gelcoat'):
        S = jetski.Shape(name)
        k = z / S.L
        h += 0.00020 * fbm(p, 26, 5, 2)                                            # la fibra nunca es un espejo perfecto
        ax = np.abs(x)
        if m == 'paint_main':
            # junta central del capó, escotilla y rejillas
            up = nr[:, 1] > 0.35
            h += -0.0024 * up * (ax < S.W * 0.42) * (g(k - 0.6, 0.0035) + g(k - 1.22, 0.0035))
            h += -0.0022 * up * (k > 0.6) * (k < 1.22) * g(ax - S.W * 0.4, 0.0032)
            slot = up * (k > 0.7) * (k < 0.86) * (ax > 0.05) * (ax < 0.13)
            h += -0.0055 * slot * rider.step(0.35, 0.65, saw((k - ax * 0.35) / 0.032))
        if m == 'paint_accent':
            h += 0.0016 * rider.step(0.235, 0.24, y) * rider.step(0.375, 0.37, y)
        if m == 'gelcoat':
            for t_ in (1.35, 0.6, -0.3, -1.1):                                      # roces del casco
                q = p - np.array([0, -0.12, t_ * S.L])
                h += -0.0007 * g(np.sin(y * 420 + fbm(p, 9, int(t_ * 9) + 30, 2) * 6), 0.12) * np.exp(-(q[:, 1]**2 + q[:, 2]**2 * 0.4) / 0.03)
        # tornillos avellanados junto a la borda
        gx = ((z / 0.19) % 1 - 0.5) * 0.19
        gy = np.array([S.gun(v) for v in np.linspace(-1.7, 1.8, 200) * S.L])
        dy = y - np.interp(k, np.linspace(-1.7, 1.8, 200), gy) - (0.028 if m == 'paint_main' else -0.035)
        r = np.hypot(gx, dy)
        h += (np.abs(nr[:, 0]) > 0.5) * (-0.0016 * g(r - 0.0085, 0.0018) - 0.0014 * (r < 0.0028)) * (m != 'paint_accent')
    elif m == 'helmet':
        h += 0.00012 * fbm(p, 30, 5, 2)
    elif m in ('metal', 'black_metal'):
        h += 0.00016 * fbm(p * [1, 1, 0.1], 300, 5, 2)
    H[w] = h

# pendiente en metros por metro, medida en la propia textura; fuera de cada isla no hay salto
ok = hit & np.roll(hit, -1, 1) & np.roll(hit, 1, 1) & np.roll(hit, -1, 0) & np.roll(hit, 1, 0)
same = (pid == np.roll(pid, -1, 1)) & (pid == np.roll(pid, 1, 1)) & (pid == np.roll(pid, -1, 0)) & (pid == np.roll(pid, 1, 0))
out = []
for ax in (1, 0):
    dp = np.linalg.norm(np.roll(P, -1, ax) - np.roll(P, 1, ax), axis=-1)
    dh = np.roll(H, -1, ax) - np.roll(H, 1, ax)
    k = np.where(ok & same & (dp > 1e-5) & (dp < 0.03), -dh / np.maximum(dp, 1e-5), 0)
    out.append(np.clip(k / 1.2, -1, 1))                                       # ±1,2 de pendiente
mm = np.median(np.linalg.norm(np.roll(P, -1, 1) - P, axis=-1)[ok])
im = Image.fromarray((np.concatenate(out, 1) * 127 + 128).round().astype(np.uint8))
im.convert('RGB').save(f'{OUT}/{name}-relieve.webp', quality=74, method=6)
im.save(f'{WORK}/{name}-relieve.png')
print(name, f'{time.time() - t0:.0f}s', f'{mm * 1000:.1f} mm/téxel', os.path.getsize(f'{OUT}/{name}-relieve.webp') // 1024, 'KB', 'pendiente media', round(float(np.abs(out[0][hit]).mean()), 3))
