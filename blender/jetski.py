"""Moto de agua: carrocería por capas (paneles con juntas reales sobre un casco oscuro), asiento, mandos y popa."""
import bpy, bmesh, math
from common import *

SHAPES = {
    'agil': dict(W=0.52, L=0.93, hood=0.70, nose=0.45, seat=0.0, tail=0),
    'equilibrada': dict(W=0.585, L=1.0, hood=0.72, nose=0.44, seat=0.0, tail=1),
    'rapida': dict(W=0.60, L=1.08, hood=0.68, nose=0.38, seat=-0.02, tail=1),
}

ROWS = 9  # filas de medio perfil de cubierta


class Shape:
    def __init__(s, id):
        s.__dict__.update(SHAPES[id])
        s.id = id

    def width(s, z):
        return s.W * keys(z / s.L, [(-1.62, 0.86), (-1.2, 0.96), (-0.5, 1.0), (0.3, 1.0), (0.8, 0.9), (1.2, 0.68), (1.5, 0.4), (1.68, 0.14), (1.74, 0.03)])

    def gun(s, z):
        return keys(z / s.L, [(-1.62, 0.13), (-0.4, 0.15), (0.4, 0.2), (1.0, 0.29), (1.5, s.nose - 0.05), (1.74, s.nose)])

    def keel(s, z):
        return keys(z / s.L, [(-1.62, -0.24), (0.2, -0.28), (0.8, -0.23), (1.25, -0.06), (1.55, 0.17), (1.74, s.nose - 0.045)])

    def top(s, z):
        return keys(z / s.L, [(-1.62, 0.185), (-1.22, 0.19), (-1.12, 0.3), (-1.0, 0.4), (0.0, 0.42), (0.2, 0.5), (0.42, s.hood - 0.02), (0.6, s.hood), (0.95, s.hood - 0.065), (1.35, 0.56 * s.hood / 0.72), (1.6, s.nose + 0.06), (1.74, s.nose + 0.012)])

    def deck(s, z):
        """Medio perfil de cubierta, de la borda al centro."""
        q = z / s.L
        w, g, t = s.width(z), s.gun(z), s.top(z)
        front = smooth(0.38, 0.78, q)            # el reposapiés se cierra en el capó
        rear = 1 - smooth(-1.24, -1.06, q)       # popa plana
        fl = lerp(0.085, 0.10, clamp(-q)) if q < 0.3 else lerp(0.085, 0.16, smooth(0.3, 0.7, q))
        c = keys(q, [(-1.62, 0.22), (-1.0, 0.235), (-0.2, 0.2), (0.15, 0.215), (0.45, 0.33), (0.75, 0.39), (1.2, 0.27), (1.55, 0.13), (1.74, 0.02)]) * s.W / 0.585
        sw = keys(q, [(-1.62, 0.2), (-1.0, 0.19), (0.0, 0.16), (0.3, 0.2), (0.6, 0.29), (1.0, 0.235), (1.4, 0.12), (1.74, 0.012)]) * s.W / 0.585
        sh = lerp(g + 0.1, t, keys(q, [(-1.0, 0.75), (0.2, 0.78), (0.6, 0.66), (1.2, 0.6), (1.74, 0.5)]))
        k = min(1, w / 0.3)
        a = [(w, g), (w - 0.004, g + 0.055 * k), (w - 0.085 * k, g + 0.085 * k)]
        r5 = (c, lerp(fl, sh, 0.5))
        r3 = (w - 0.125 * k, fl)
        r4 = (min(c + 0.045, w - 0.14 * k), fl)
        if front > 0:
            r3 = (lerp(r3[0], lerp(a[2][0], r5[0], 0.33), front), lerp(r3[1], lerp(a[2][1], r5[1], 0.28), front))
            r4 = (lerp(r4[0], lerp(a[2][0], r5[0], 0.66), front), lerp(r4[1], lerp(a[2][1], r5[1], 0.62), front))
        rows = a + [r3, r4, r5, (sw, sh), (sw * 0.6, t), (0, t + 0.012 * k)]
        if rear > 0:
            flat = 0.185
            for i in range(3, 9):
                x, y = rows[i]
                rows[i] = (lerp(x, (w - 0.1) * (8 - i) / 5.6, rear), lerp(y, flat, rear))
        return rows

    def hull(s, z):
        w, g, k = s.width(z), s.gun(z), s.keel(z)
        d = g - k
        return [(w, g), (w * 1.0, g - 0.05 * min(1, d / 0.3)), (w * 0.955, k + d * 0.5), (w * 0.86, k + d * 0.3), (w * 0.8, k + d * 0.27), (w * 0.42, k + d * 0.1), (w * 0.38, k + d * 0.115), (0, k)]


def cage(name, zs, profile, creases, shear=None, mats=None):
    """Superficie de subdivisión simétrica. creases = {fila: dureza}. mats(i, j) → índice de material por cara."""
    half = [profile(z) for z in zs]
    m = len(half[0])
    full = 2 * m - 1
    v, f = [], []
    for z, h in zip(zs, half):
        for j in range(full):
            k = j if j < m else full - 1 - j
            x, y = h[k]
            v.append((x if j < m else -x, y, z + (shear(z, k) if shear else 0)))
    for i in range(len(zs) - 1):
        for j in range(full - 1):
            f.append((i * full + j, i * full + j + 1, (i + 1) * full + j + 1, (i + 1) * full + j))
    me = bpy.data.meshes.new(name)
    me.from_pydata([G(*p) for p in v], [], f)
    o = link(me, name)
    cr = me.attributes.new('crease_edge', 'FLOAT', 'EDGE')
    for e in me.edges:
        a, b = e.vertices
        ja, jb = a % full, b % full
        if ja == jb:
            k = ja if ja < m else full - 1 - ja
            cr.data[e.index].value = creases.get(k, 0)
    if mats:
        for i in range(len(zs) - 1):
            for j in range(full - 1):
                k = j if j < m - 1 else full - 2 - j
                me.polygons[i * (full - 1) + j].material_index = mats(i, k)
    return o


def panel(src, slot, mat, lift=0.013, gap=0.005, depth=0.03, name='panel'):
    """Extrae las caras con material `slot` y las convierte en una pieza con canto redondeado y junta."""
    o = src.copy()
    o.data = src.data.copy()
    o.name = name
    bpy.context.scene.collection.objects.link(o)
    bm = bmesh.new()
    bm.from_mesh(o.data)
    bm.normal_update()
    nrm = {v: v.normal.copy() for v in bm.verts}  # por vértice: los índices cambian al borrar
    bmesh.ops.delete(bm, geom=[f for f in bm.faces if f.material_index != slot], context='FACES')
    if not bm.faces:
        bm.free()
        return None
    lay = {v: nrm[v] for v in bm.verts}
    edge = [e for e in bm.edges if e.is_boundary]
    # dirección hacia dentro del panel en cada vértice de borde
    inward = {}
    for e in edge:
        c = e.link_faces[0].calc_center_median()
        t = (e.verts[1].co - e.verts[0].co).normalized()
        for v in e.verts:
            d = c - v.co
            d -= t * d.dot(t)
            inward[v] = inward.get(v, Vector()) + d.normalized()
    for v in bm.verts:
        v.co += lay[v] * lift
    for v, d in inward.items():
        d = d - lay[v] * d.dot(lay[v])
        if d.length > 1e-6:
            v.co += d.normalized() * (gap + 0.004)
    # anillos: canto redondeado y faldón hacia el interior
    prev, ring = {v: v for v in inward}, None
    for out, down in ((0.0028, 0.0012), (0.004, 0.004), (0.004, depth)):
        ring = {}
        for v, d in inward.items():
            d = (d - lay[v] * d.dot(lay[v]))
            d = d.normalized() if d.length > 1e-6 else d
            ring[v] = bm.verts.new(v.co - d * out - lay[v] * down)
        for e in edge:
            a, b = e.verts
            try:
                bm.faces.new((prev[a], prev[b], ring[b], ring[a]))
            except ValueError:
                pass
        prev = ring
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(o.data)
    bm.free()
    o.data.materials.clear()
    o.data.materials.append(mat)
    for p in o.data.polygons:
        p.material_index = 0
    shade(o, 38)
    return o


def build(id, sub=2):
    S = Shape(id)
    L = S.L
    paint = material('paint_main', (0.75, 0.05, 0.02), 0.28, 0, 1)
    accent = material('paint_accent', (0.85, 0.8, 0.72), 0.3, 0, 1)
    carbon = material('body_dark', (0.018, 0.019, 0.022), 0.38, 0, 0.6)
    gel = material('gelcoat', (0.03, 0.032, 0.038), 0.22, 0, 1)
    rubber = material('rubber', (0.015, 0.015, 0.016), 0.75)
    vinyl = material('vinyl', (0.028, 0.028, 0.032), 0.55)
    vinyl2 = material('vinyl_accent', (0.7, 0.05, 0.02), 0.5)
    metal = material('metal', (0.55, 0.56, 0.58), 0.28, 1)
    black = material('black_metal', (0.03, 0.03, 0.033), 0.35, 0.8)
    mat_ = material('deckmat', (0.05, 0.05, 0.055), 0.85)
    glass = material('screen', (0.01, 0.012, 0.016), 0.05)
    light = material('lamp', (0.9, 0.93, 1), 0.1)
    P = []

    # ---- casco
    zs = [z * L for z in (-1.62, -1.6, -1.4, -1.1, -0.7, -0.3, 0.1, 0.45, 0.75, 1.0, 1.2, 1.38, 1.52, 1.64, 1.72, 1.74)]
    hull = cage('hull', zs, S.hull, {1: 0.6, 3: 1, 4: 1, 5: 0.9, 6: 0.9, 7: 0.7}, shear=lambda z, k: 0)
    hull.data.flip_normals()  # la jaula está abierta y el recálculo la deja mirando hacia dentro
    modify(hull, 'SUBSURF', levels=sub, render_levels=sub)
    hull.data.materials.append(gel)
    shade(hull, 30)
    P.append(hull)
    # espejo de popa
    h, d = S.hull(-1.62 * L), S.deck(-1.62 * L)
    prof = [(x, y) for x, y in reversed(h)] + [(x, y) for x, y in d[1:]]
    ring = [(x, y, -1.615 * L) for x, y in prof] + [(-x, y, -1.615 * L) for x, y in reversed(prof[1:-1])]
    P.append(mesh('transom', ring, [tuple(range(len(ring)))], gel))

    # ---- cubierta: material por zona = panel
    dz = [-1.62, -1.6, -1.42, -1.26, -1.14, -1.02, -0.8, -0.5, -0.2, 0.05, 0.22, 0.36, 0.5, 0.66, 0.84, 1.02, 1.2, 1.36, 1.5, 1.61, 1.69, 1.74]
    q = [z * L for z in dz]
    # 1 borda · 2 lateral trasero · 3 carenado · 4 capó · 5 morro · 0 fondo oscuro
    def zone(i, k):
        z = dz[i]
        if k in (0, 1) and -1.6 <= z < 1.5:
            return 1
        if k in (4, 5) and -1.02 <= z < 0.22:
            return 2
        if k in (2, 3, 4) and 0.5 <= z < 1.5:
            return 3
        if k == 4 and 0.22 <= z < 0.5:
            return 3
        if k in (5, 6, 7) and 0.36 <= z < 1.36:
            return 4
        if k in (5, 6, 7) and 1.36 <= z < 1.69:
            return 5
        return 0
    # líneas de junta inclinadas hacia atrás: más dinámicas que cortes rectos
    rake = lambda z, k: -0.045 * max(0, k - 2) * smooth(-1.1, -0.8, z / L) * (1 - smooth(1.45, 1.7, z / L)) + 0.12 * smooth(0.1, 0.4, z / L) * (1 - smooth(1.2, 1.6, z / L))
    deck = cage('deck', q, S.deck, {0: 0.4, 1: 0.55, 2: 0.6, 3: 0.55, 4: 0.5, 5: 0.12, 6: 0.55, 7: 0.1}, shear=rake, mats=zone)
    for _ in range(6):
        deck.data.materials.append(carbon)
    modify(deck, 'SUBSURF', levels=sub, render_levels=sub)
    shade(deck, 40)
    for slot, m, lift, nm in ((1, paint, 0.007, 'gunwale'), (2, accent, 0.012, 'side'), (3, paint, 0.014, 'fairing'), (4, paint, 0.022, 'hood'), (5, carbon, 0.014, 'nosecap')):
        P.append(panel(deck, slot, m, lift, name=nm))
    P.append(deck)

    # ---- defensa de goma
    def rail(sg):
        pts = [(sg * (S.width(z * L) + 0.006), S.gun(z * L) - 0.008, z * L) for z in (-1.6, -1.2, -0.7, -0.2, 0.3, 0.7, 1.0, 1.25, 1.45, 1.6, 1.7)]
        return tube('rail', pts, 0.021, rubber, res=6)
    P += [rail(1), rail(-1)]
    P.append(tube('bow', [(0.1, S.gun(1.69 * L) + 0.0, 1.685 * L), (0, S.nose - 0.002, 1.765 * L), (-0.1, S.gun(1.69 * L) + 0.0, 1.685 * L)], 0.026, rubber, res=8))

    # ---- capó: tomas de aire, luces y visor
    for sg in (1, -1):
        zc = 1.02 * L
        d = S.deck(zc)
        P.append(box('intake', (sg * (d[4][0] - 0.01), d[4][1] + 0.045, zc + 0.03), (0.05, 0.035, 0.24), black, 0.012, (0.24, sg * -0.42, sg * -0.55)))
        for i in range(3):
            P.append(box('fin', (sg * (d[4][0] + 0.006), d[4][1] + 0.047, zc - 0.05 + i * 0.075), (0.05, 0.03, 0.008), carbon, 0.002, (0.24, sg * -0.42, sg * -0.55)))
        zc = 1.4 * L
        d = S.deck(zc)
        P.append(box('led', (sg * (d[5][0] + 0.012), d[5][1] + 0.022, zc), (0.02, 0.014, 0.17), light, 0.005, (0.42, sg * -0.55, 0)))
    # deflector
    wn = []
    ff = []
    n = 12
    for j in range(4):
        for i in range(n + 1):
            a = lerp(-1, 1, i / n)
            wn.append((0.235 * a * (1 - 0.12 * j), S.hood + 0.012 + j * 0.032 - 0.05 * a * a, 0.60 * L - j * 0.032 - 0.16 * a * a))
    for j in range(3):
        for i in range(n):
            k = j * (n + 1) + i
            ff.append((k, k + 1, k + n + 2, k + n + 1))
    w = mesh('deflector', wn, ff, glass, 180)
    modify(w, 'SOLIDIFY', thickness=0.008)
    P.append(bevel(w, 0.003, 2, 50))

    # ---- columna, cuadro y manillar
    gy, gz = S.hood + 0.27, 0.33
    P.append(tube('column', [(0, S.hood - 0.06, 0.46), (0, S.hood + 0.08, 0.41), (0, S.hood + 0.235, 0.345)], [0.12, 0.09, 0.06], carbon))
    P.append(box('dash', (0, S.hood + 0.075, 0.5), (0.2, 0.03, 0.13), black, 0.012, (0.62, 0, 0)))
    P.append(box('display', (0, S.hood + 0.092, 0.488), (0.15, 0.012, 0.09), glass, 0.004, (0.62, 0, 0)))
    P.append(box('pad', (0, gy + 0.0, 0.335), (0.19, 0.075, 0.085), vinyl, 0.026, (0.3, 0, 0), 5))
    P.append(tube('bar', [(-0.37, gy, 0.275), (-0.2, gy + 0.006, 0.31), (-0.1, gy - 0.02, 0.345), (0.1, gy - 0.02, 0.345), (0.2, gy + 0.006, 0.31), (0.37, gy, 0.275)], 0.0145, metal, res=8))
    for sg in (1, -1):
        A, B = (sg * 0.245, gy + 0.004, 0.301), (sg * 0.385, gy, 0.272)
        ax = [b - a for a, b in zip(A, B)]
        ln = math.sqrt(sum(a * a for a in ax))
        prof = [(0.022, 0), (0.026, 0.004), (0.026, 0.01), (0.0195, 0.013)]
        for i in range(9):
            t = 0.018 + i * (ln - 0.04) / 9
            prof += [(0.0205, t), (0.0205, t + 0.006), (0.0182, t + 0.008)]
        prof += [(0.0245, ln - 0.012), (0.0245, ln), (0.012, ln + 0.004)]
        P.append(lathe('grip', prof, A, ax, rubber, 20))
        P.append(tube('lever', [(sg * 0.215, gy - 0.004, 0.345), (sg * 0.28, gy - 0.004, 0.365), (sg * 0.365, gy - 0.012, 0.335)], [0.009, 0.008, 0.006], metal, res=6, n=10))
        P.append(box('switch', (sg * 0.215, gy + 0.004, 0.315), (0.05, 0.045, 0.05), black, 0.01))
        # espejos
        mx, my, mz = S.W * 0.56, S.hood - 0.05, 0.78 * L
        P.append(tube('mirrorarm', [(sg * mx * 0.55, S.hood - 0.07, mz + 0.04), (sg * mx * 0.8, my - 0.02, mz + 0.02), (sg * mx, my, mz)], [0.06, 0.045, 0.034], paint, res=5))
        bpy.ops.mesh.primitive_uv_sphere_add(segments=28, ring_count=16)
        pod = bpy.context.object
        for v in pod.data.vertices:
            x, y, z = v.co.x, v.co.z, -v.co.y
            z = z * (0.085 if z > 0 else 0.022)
            v.co = G(sg * mx + x * 0.082 + sg * 0.02, my + 0.012 + y * 0.036 + x * sg * 0.008, mz + z - 0.02)
        pod.data.materials.append(paint)
        shade(pod, 50)
        P.append(pod)
        P.append(box('mirror', (sg * mx + sg * 0.02, my + 0.012, mz - 0.043), (0.12, 0.05, 0.004), glass, 0.0015))

    # ---- asiento en dos piezas
    def seat(z0, z1, base, hi, w0, w1, name, tail=False):
        zz = [lerp(z0, z1, t) for t in (0, 0.03, 0.12, 0.3, 0.5, 0.7, 0.88, 0.97, 1)]
        def prof(z):
            t = (z - z0) / (z1 - z0)
            e = 0.9 + 0.1 * math.sin(math.pi * clamp(t))
            hh, ww = keys(t, hi), lerp(w0, w1, t)
            edge = 0.0 if 0.02 < t < 0.98 else 0.5
            hh = lerp(hh, base + 0.05, edge)
            return [(ww + 0.03, base), (ww + 0.032, base + 0.035), (ww + 0.012, lerp(base, hh, 0.62)), (ww * 0.86, hh - 0.022), (ww * 0.6, hh), (0, hh - 0.008)]
        o = cage(name, zz, prof, {0: 1, 1: 0.35, 3: 0.35}, mats=lambda i, k: 1 if (k == 2 and (tail or i >= 1) and i <= 6) or (tail and i <= 1 and k >= 1) else 0)
        o.data.materials.append(vinyl)
        o.data.materials.append(vinyl2)
        modify(o, 'SUBSURF', levels=sub + 1, render_levels=sub + 1)
        shade(o, 60)
        return o
    b = 0.405
    y = S.seat
    P.append(seat(-0.47 * L, 0.2 * L, b, [(0, 0.70 + y), (0.12, 0.665 + y), (0.55, 0.625 + y), (1, 0.665 + y)], 0.158, 0.118, 'seat_front'))
    P.append(seat(-1.07 * L, -0.485 * L, b - 0.01, [(0, 0.60 + y), (0.25, 0.66 + y), (0.8, 0.685 + y), (1, 0.70 + y)], 0.145, 0.158, 'seat_rear', True))

    # ---- popa: alfombrillas, asidero, tobera
    for sg in (1, -1):
        for i in range(10):  # nervios del reposapiés
            z = (-0.9 + i * 0.115) * L
            d = S.deck(z)
            x0, x1 = d[4][0], d[3][0]
            P.append(box('rib', (sg * (x0 + x1) / 2, d[3][1] + 0.012, z), (max(0.05, x1 - x0 - 0.01), 0.018, 0.075), mat_, 0.005, (0, 0, 0), 2))
        P.append(box('sponson', (sg * S.width(-0.95 * L) * 0.955, -0.02, -0.95 * L), (0.05, 0.07, 0.72), black, 0.02, (0.03, 0, sg * 0.25), 4))
        P.append(lathe('tie', [(0.02, 0), (0.024, 0.006), (0.012, 0.012), (0.012, 0.03), (0.018, 0.034)], (sg * 0.36, 0.06, -1.61 * L), (0, 0, -1), metal, 16))
    for i in range(7):
        P.append(box('rearmat', (0, 0.2, (-1.56 + i * 0.047) * L), (0.86 * S.W / 0.585, 0.014, 0.032), mat_, 0.004, (0, 0, 0), 2))
    P.append(tube('grab', [(-0.15, 0.46, -1.08 * L), (-0.13, 0.5, -1.17 * L), (0, 0.51, -1.2 * L), (0.13, 0.5, -1.17 * L), (0.15, 0.46, -1.08 * L)], 0.017, black, res=8))
    P.append(lathe('pump', [(0.13, 0), (0.13, 0.05), (0.115, 0.055), (0.11, 0.12), (0.1, 0.13)], (0, -0.09, -1.6 * L), (0, 0, -1), black))
    P.append(lathe('nozzle', [(0.098, 0), (0.1, 0.02), (0.086, 0.13), (0.09, 0.14), (0.076, 0.14), (0.07, 0.06), (0.02, 0.05)], (0, -0.09, -1.7 * L), (0, 0, -1), metal))
    P.append(box('bucket', (0, 0.015, -1.79 * L), (0.21, 0.03, 0.16), black, 0.012, (-0.2, 0, 0)))
    P.append(box('plate', (0, -0.235, -1.5 * L), (0.44, 0.018, 0.4), metal, 0.005))
    return [p for p in P if p]


if __name__ == '__main__':
    import sys
    id = sys.argv[1] if len(sys.argv) > 1 else 'equilibrada'
    reset()
    parts = build(id)
    print('tris', sum(len(p.vertices) - 2 for o in parts for p in o.data.polygons))
    bpy.ops.mesh.primitive_plane_add(size=60, location=G(0, -0.32, 0))
    bpy.context.object.data.materials.append(material('floor', (0.35, 0.36, 0.38), 0.6))
    for n, e, a in (('a', (3.0, 1.35, 3.3), (0, 0.3, 0.1)), ('b', (-3.4, 1.7, -2.9), (0, 0.3, -0.1)), ('c', (5.6, 0.5, 0.05), (0, 0.33, 0.05)), ('d', (0.6, 2.0, -1.9), (0, 0.55, 0.3))):
        shot(f'{WORK}/{n}.png', e, a, 45, (800, 450), 14, exposure=-0.9)
