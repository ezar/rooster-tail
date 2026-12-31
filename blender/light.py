"""Luz horneada de la cala. python light.py escena.json → assets/luz.webp (R sol, G cielo) y relieve.webp (pendientes finas)."""
import sys, json, time
import numpy as np
from PIL import Image
from scipy.ndimage import zoom, gaussian_filter, map_coordinates
from common import *

t0 = time.time()
log = lambda *a: print(f'[luz {time.time() - t0:.0f}s]', *a, flush=True)
D = json.load(open(sys.argv[1]))
w, h, c = D['w'], D['h'], D['c']
H = np.array(D['g'], np.float32).reshape(h, w)

# --- relieve fino: barrancos ladera abajo y bancales de roca, solo tierra adentro
K = 3
Z = zoom(H, K, order=3)[: (h - 1) * K + 1, : (w - 1) * K + 1]
hh, ww = Z.shape
r = np.random.RandomState(3)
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
ny, nx = np.gradient(Z2 - zoom(H, K, order=1)[:hh, :ww], c / K)      # lo que falta respecto a la malla del juego
gm = np.clip(np.stack([nx, ny], -1) / 3 + 0.5, 0, 1)
size = (2048, 2048 * (hh - 1) // (ww - 1))
im = np.dstack([gm, np.clip(0.5 + det / 6, 0, 1)])
Image.fromarray((im * 255).astype(np.uint8)).resize(size, Image.LANCZOS).save(OUT + '/relieve.webp', quality=84, method=6)
log('relieve', os.path.getsize(OUT + '/relieve.webp') // 1024, 'KB', size)

# --- escena: terreno (con el mar a cota 0) y objetos en su sitio
bpy.ops.wm.open_mainfile(filepath=f'{HERE}/escena.blend')
s = bpy.context.scene
protos = {o.name: o for o in s.objects if o.type == 'MESH'}
for o in protos.values():
    s.collection.objects.unlink(o)
for k, L in D['things'].items():
    if k in ('sailboat', 'buoy'):
        continue
    for i, p in enumerate(L):
        o = bpy.data.objects.new(f'{k}.{i}', protos[k].data)
        s.collection.objects.link(o)
        o.location = G(p['x'], p['y'], p['z'])
        o.rotation_euler = (0, 0, p['yaw'])
        o.scale = (p['s'],) * 3
q = 2
Zb = np.maximum(Z2[::q, ::q], 0)
bh, bw = Zb.shape
X, Y = np.meshgrid(D['x0'] + np.arange(bw) * c / K * q, D['z0'] + np.arange(bh) * c / K * q)
co = np.stack([X, -Y, Zb], -1).reshape(-1, 3)
idx = np.arange(bh * bw).reshape(bh, bw)
quads = np.stack([idx[:-1, :-1], idx[1:, :-1], idx[1:, 1:], idx[:-1, 1:]], -1).reshape(-1, 4)
me = bpy.data.meshes.new('terreno')
me.vertices.add(len(co))
me.vertices.foreach_set('co', co.astype(np.float32).ravel())
me.loops.add(len(quads) * 4)
me.loops.foreach_set('vertex_index', quads.astype(np.int32).ravel())
me.polygons.add(len(quads))
me.polygons.foreach_set('loop_start', np.arange(0, len(quads) * 4, 4, dtype=np.int32))
me.update(calc_edges=True)
uv = me.uv_layers.new(name='UVMap')
u = np.stack([(X - X.min()) / np.ptp(X), 1 - (Y - Y.min()) / np.ptp(Y)], -1).reshape(-1, 2)
uv.data.foreach_set('uv', u[quads.ravel()].astype(np.float32).ravel())
me.shade_smooth()
T = link(me, 'terreno')
mt = bpy.data.materials.new('horno')
mt.use_nodes = True
me.materials.append(mt)
nt = mt.node_tree
out = next(n for n in nt.nodes if n.type == 'OUTPUT_MATERIAL')
SUN = Vector(G(-0.5, 0.155, -1)).normalized()       # el mismo sol que src/gfx/sky.js
BS = (1536, 1536 * (bh - 1) // (bw - 1))
s.render.engine = 'CYCLES'
s.render.bake.margin = 2

def bake(kind, samples):
    img = bpy.data.images.new(kind, *BS, float_buffer=True)
    img.colorspace_settings.name = 'Non-Color'
    tex = nt.nodes.new('ShaderNodeTexImage')
    tex.image = img
    nt.nodes.active = tex
    s.cycles.samples = samples
    active(T)
    if kind == 'sun':
        li = bpy.data.lights.new('sol', 'SUN')
        li.energy, li.angle = math.pi, math.radians(1.6)
        lo = bpy.data.objects.new('sol', li)
        lo.rotation_euler = SUN.to_track_quat('Z', 'Y').to_euler()
        s.collection.objects.link(lo)
        b = nt.nodes.new('ShaderNodeBsdfDiffuse')
        b.inputs['Color'].default_value = (1, 1, 1, 1)
        nv = nt.nodes.new('ShaderNodeCombineXYZ')
        for i in range(3):
            nv.inputs[i].default_value = SUN[i]
        nt.links.new(nv.outputs[0], b.inputs['Normal'])     # de cara al sol: solo queda la visibilidad
        nt.links.new(b.outputs[0], out.inputs[0])
        s.cycles.max_bounces = 0
        bpy.ops.object.bake(type='DIFFUSE', pass_filter={'DIRECT'})
        px = np.empty(BS[0] * BS[1] * 4, np.float32)
        img.pixels.foreach_get(px)
        # Segunda pasada sin sombras: el cociente es la visibilidad, sin el recorte de la luz rasante
        for o in s.objects:
            if o.type == 'MESH':
                o.visible_shadow = False
        bpy.ops.object.bake(type='DIFFUSE', pass_filter={'DIRECT'})
        for o in s.objects:
            o.visible_shadow = True
        free = np.empty_like(px)
        img.pixels.foreach_get(free)
        return np.where(free > 0.004, px / np.maximum(free, 0.004), 0).reshape(BS[1], BS[0], 4)[::-1, :, 0]
    else:
        a, e = nt.nodes.new('ShaderNodeAmbientOcclusion'), nt.nodes.new('ShaderNodeEmission')
        a.inputs['Distance'].default_value = 26
        a.samples = 8
        nt.links.new(a.outputs['AO'], e.inputs[0])
        nt.links.new(e.outputs[0], out.inputs[0])
        bpy.ops.object.bake(type='EMIT')
    px = np.empty(BS[0] * BS[1] * 4, np.float32)
    img.pixels.foreach_get(px)
    return px.reshape(BS[1], BS[0], 4)[::-1, :, 0]

s.world = None
sun = bake('sun', 12)
log('sol', round(float(sun.mean()), 3), round(float(sun.max()), 3))
ao = bake('ao', 5)
log('ao', round(float(ao.mean()), 3))
sun, ao = gaussian_filter(np.clip(sun, 0, 1), 0.6), gaussian_filter(np.clip(ao, 0, 1), 0.9)
Image.fromarray((np.dstack([sun, ao, ao * 0]) * 255).astype(np.uint8)).save(OUT + '/luz.webp', quality=86, method=6)
log('fin', os.path.getsize(OUT + '/luz.webp') // 1024, 'KB')
