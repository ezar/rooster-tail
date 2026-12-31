"""La cala completa en Blender: relieve fino y objetos en su sitio, a partir de tools/export-scene.mjs."""
import numpy as np
from scipy.ndimage import zoom, gaussian_filter, map_coordinates
from common import *

K = 3
sun_of = lambda D: Vector(G(*D['sun'])).normalized()       # el sol de src/gfx/moods.js


def relief(D):
    """Altura fina (×3) con barrancos y bancales, y lo que añade sobre la malla del juego."""
    w, h, c = D['w'], D['h'], D['c']
    H = np.array(D['g'], np.float32).reshape(h, w)
    Z = zoom(H, K, order=3)[: (h - 1) * K + 1, : (w - 1) * K + 1]
    hh, ww = Z.shape
    def fb(s0, octs, seed):
        o, a = np.zeros_like(Z), 1.0
        q = np.random.RandomState(seed)
        for i in range(octs):
            n = q.rand(int(hh / s0) + 6, int(ww / s0) + 6)
            y, x = np.mgrid[0:hh, 0:ww].astype(np.float32) / s0 + 2
            o += a * (map_coordinates(n, [y, x], order=3, mode='wrap') - 0.5)
            a, s0 = a * 0.5, s0 / 2
        return o
    smoothz = gaussian_filter(Z, 9)
    gy, gx = np.gradient(smoothz)
    sl = np.hypot(gx, gy) / (c / K)
    land = np.clip((Z - 1.6) / 5, 0, 1)
    ridge = 1 - np.abs(fb(22, 5, 1)) * 3.2
    cliffs = np.clip((sl - 0.45) * 2, 0, 1)
    det = land * (ridge * 1.5 * (0.35 + cliffs) + fb(7, 3, 2) * 1.1 * (0.4 + cliffs) + np.sin(smoothz * 1.5 + fb(40, 3, 5) * 5) * 0.32 * cliffs)
    Z2 = Z + det
    return H, Z2, det


def place(D, skip=('sailboat', 'buoy', 'lamp')):
    """Reparte copias de los objetos de escena.blend, que ya tiene que estar abierto."""
    s = bpy.context.scene
    protos = {o.name: o for o in s.objects if o.type == 'MESH'}
    for o in protos.values():
        s.collection.objects.unlink(o)
    for k, L in D['things'].items():
        if k in skip:
            continue
        for i, p in enumerate(L):
            o = bpy.data.objects.new(f'{k}.{i}', protos[k].data)
            s.collection.objects.link(o)
            o.location = G(p['x'], p['y'], p['z'])
            o.rotation_euler = (0, 0, p['yaw'])
            o.scale = (p['s'],) * 3


def raw_mesh(name, co, quads):
    me = bpy.data.meshes.new(name)
    me.vertices.add(len(co))
    me.vertices.foreach_set('co', co.astype(np.float32).ravel())
    me.loops.add(len(quads) * 4)
    me.loops.foreach_set('vertex_index', quads.astype(np.int32).ravel())
    me.polygons.add(len(quads))
    me.polygons.foreach_set('loop_start', np.arange(0, len(quads) * 4, 4, dtype=np.int32))
    me.update(calc_edges=True)
    me.shade_smooth()
    return link(me, name)


def terrain(D, sea=None, q=2):
    """Malla del relieve. Con `sea`, el fondo se aplana a esa cota (para hornear la luz sobre el agua)."""
    Zb = relief(D)[1][::q, ::q]
    if sea is not None:
        Zb = np.maximum(Zb, sea)
    bh, bw = Zb.shape
    X, Y = np.meshgrid(D['x0'] + np.arange(bw) * D['c'] / K * q, D['z0'] + np.arange(bh) * D['c'] / K * q)
    idx = np.arange(bh * bw).reshape(bh, bw)
    quads = np.stack([idx[:-1, :-1], idx[1:, :-1], idx[1:, 1:], idx[:-1, 1:]], -1).reshape(-1, 4)
    T = raw_mesh('terreno', np.stack([X, -Y, Zb], -1).reshape(-1, 3), quads)
    u = np.stack([(X - X.min()) / np.ptp(X), 1 - (Y - Y.min()) / np.ptp(Y)], -1).reshape(-1, 2)
    T.data.uv_layers.new(name='UVMap').data.foreach_set('uv', u[quads.ravel()].astype(np.float32).ravel())
    return T
