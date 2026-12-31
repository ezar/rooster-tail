"""Luz horneada de un circuito. python light.py escena.json → assets/luz[-circuito].webp (R sol, G cielo, B farolas) y relieve[-circuito].webp (pendientes finas)."""
import sys, json, time
import numpy as np
from PIL import Image
from scipy.ndimage import zoom, gaussian_filter
from common import *
from cove import K, place, relief, sun_of, terrain

t0 = time.time()
log = lambda *a: print(f'[luz {time.time() - t0:.0f}s]', *a, flush=True)
D = json.load(open(sys.argv[1]))
w, h, c = D['w'], D['h'], D['c']
SUN = sun_of(D)
LIGHT, RELIEF = (f'{OUT}/{k}{"" if D["id"] == "cala" else "-" + D["id"]}.webp' for k in ('luz', 'relieve'))

H, Z2, det = relief(D)
hh, ww = Z2.shape
ny, nx = np.gradient(Z2 - zoom(H, K, order=1)[:hh, :ww], c / K)      # lo que falta respecto a la malla del juego
gm = np.clip(np.stack([nx, ny], -1) / 3 + 0.5, 0, 1)
size = (2048, 2048 * (hh - 1) // (ww - 1))
im = np.dstack([gm, np.clip(0.5 + det / 6, 0, 1)])
Image.fromarray((im * 255).astype(np.uint8)).resize(size, Image.LANCZOS).save(RELIEF, quality=84, method=6)
log('relieve', os.path.getsize(RELIEF) // 1024, 'KB', size)

# --- escena: terreno (con el mar a cota 0) y objetos en su sitio
bpy.ops.wm.open_mainfile(filepath=f'{HERE}/escena.blend')
s = bpy.context.scene
place(D)
T = terrain(D, 0)
me = T.data
mt = bpy.data.materials.new('horno')
mt.use_nodes = True
me.materials.append(mt)
nt = mt.node_tree
out = next(n for n in nt.nodes if n.type == 'OUTPUT_MATERIAL')
BS = (1536, 1536 * (hh - 1) // (ww - 1))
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
        s.collection.objects.unlink(lo)
        return np.where(free > 0.004, px / np.maximum(free, 0.004), 0).reshape(BS[1], BS[0], 4)[::-1, :, 0]
    elif kind == 'lamp':
        b = nt.nodes.new('ShaderNodeBsdfDiffuse')
        b.inputs['Color'].default_value = (1, 1, 1, 1)
        nt.links.new(b.outputs[0], out.inputs[0])
        s.cycles.max_bounces = 0
        bpy.ops.object.bake(type='DIFFUSE', pass_filter={'DIRECT'})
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
lamp = ao * 0
if D['things'].get('lamp'):
    # Cada farola es una luz de verdad: las casas y los muros le hacen sombra
    for i, p in enumerate(D['things']['lamp']):
        wall = p['tint'] == 1
        li = bpy.data.lights.new(f'farola{i}', 'POINT')
        li.energy, li.shadow_soft_size = (900 if wall else 2200), 0.25
        lo = bpy.data.objects.new(li.name, li)
        lo.location = G(p['x'], p['y'] + (0 if wall else 5.2), p['z'])
        s.collection.objects.link(lo)
    lamp = bake('lamp', 24)
    log('farolas', len(D['things']['lamp']), round(float(lamp.mean()), 3), round(float(np.percentile(lamp, 99)), 3))
    lamp = np.sqrt(np.clip(gaussian_filter(np.maximum(lamp, 0), 0.8) / 4, 0, 1))   # en raíz: guarda bien las colas tenues
Image.fromarray((np.dstack([sun, ao, lamp]) * 255).astype(np.uint8)).save(LIGHT, quality=86, method=6)
log('fin', os.path.getsize(LIGHT) // 1024, 'KB')
