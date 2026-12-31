"""python spray.py → assets/chorro.webp: 16 salpicaduras renderizadas. Tres paneles en gris: luz de frente, contraluz y opacidad.
Filas: gotas al vuelo (arriba = hacia donde van), láminas rotas, agua batida y niebla."""
import sys
import numpy as np
from PIL import Image
from skimage.measure import marching_cubes
from common import *

N = 256
reset()
s = bpy.context.scene
s.render.engine = 'CYCLES'
s.render.film_transparent = True
s.cycles.film_transparent_glass = False
s.cycles.samples = 40
s.cycles.max_bounces = 10
s.cycles.use_denoising = False
s.render.resolution_x = s.render.resolution_y = N
s.view_settings.view_transform = 'Raw'
s.render.image_settings.file_format = 'OPEN_EXR'
s.render.image_settings.color_mode = 'RGBA'
w = bpy.data.worlds.new('w')
s.world = w
w.use_nodes = True
w.node_tree.nodes['Background'].inputs[0].default_value = (1, 1, 1, 1)
w.node_tree.nodes['Background'].inputs[1].default_value = 0.2
cam = link(bpy.data.cameras.new('c'), 'c')
cam.data.type = 'ORTHO'
cam.data.ortho_scale = 2
cam.location = (0, -6, 0)
cam.rotation_euler = (math.pi / 2, 0, 0)
s.camera = cam
sun = link(bpy.data.lights.new('s', 'SUN'), 's')
sun.data.energy = 4.2
sun.data.angle = 0.05
m = bpy.data.materials.new('agua')
m.use_nodes = True
b = m.node_tree.nodes['Principled BSDF']
b.inputs['Base Color'].default_value = (1, 1, 1, 1)
b.inputs['Roughness'].default_value = 0.16
b.inputs['IOR'].default_value = 1.33
b.inputs['Transmission Weight'].default_value = 0.5

bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=2, radius=1)
ico = bpy.context.object
IV = np.array([v.co for v in ico.data.vertices])
IF = np.array([p.vertices for p in ico.data.polygons])
bpy.data.objects.remove(ico)


def drops(p, r, stretch, d):
    """Gotas en p (n,3), radio r, alargadas `stretch` a lo largo de d. Ejes: x derecha, z arriba, y fondo."""
    n = len(p)
    d = d / (np.linalg.norm(d, axis=1, keepdims=True) + 1e-9)
    along = IV @ d.T                                                     # (42, n)
    v = IV[:, None] + d[None] * (along * (stretch - 1)[None])[..., None]
    v = p[None] + v * r[None, :, None]
    f = IF[None] + (np.arange(n) * len(IV))[:, None, None]
    return np.transpose(v, (1, 0, 2)).reshape(-1, 3), f.reshape(-1, 3)


def noise(x, y, z, f, seed, octs=4):
    r = np.random.RandomState(seed)
    o, a = 0, 1
    for k in range(octs):
        for _ in range(5):
            q = r.normal(size=3)
            q = q / np.linalg.norm(q) * f * 2**k * (0.7 + 0.6 * r.rand())
            o = o + a * np.sin(x * q[0] + y * q[1] + z * q[2] + r.rand() * 6.28 + 1.3 * np.sin(y * q[2] + x * q[0] * 0.6))
        a *= 0.55
    return o / 4


def sheet(seed):
    """Lámina de agua que se abre en hilos y se rompe por el borde."""
    h = 0.021
    g = np.arange(-1, 1, h)
    x, z = np.meshgrid(g, g, indexing='ij')
    y = np.arange(-0.4, 0.4, h)
    X, Y, Z = np.meshgrid(g, y, g, indexing='ij')
    u = X / (0.55 + 0.4 * (Z + 0.9))  # los hilos se abren en abanico
    n1, n2 = noise(u, Z * 0.13, 0 * X, 17, seed, 3), noise(X, Z * 0.6, 0 * X, 9, seed + 1)
    fan = np.abs(X) - (0.24 + 0.32 * (Z + 0.9) / 1.6)
    t = 0.036 - 0.05 * np.clip(Z + 0.6, 0, 2) + 0.05 * n1 + 0.045 * n2 - np.clip(fan, 0, 9) * 0.5 - np.clip(-0.78 - Z, 0, 1) * 0.6 - np.clip(Z - 0.45, 0, 1) * 0.25
    d = np.abs(Y - 0.13 * noise(X, Z, 0 * X, 3, seed + 2)) - t
    d = np.pad(d, 1, constant_values=1.0)
    v, f, _, _ = marching_cubes(d, 0.0, spacing=(h, h, h))
    return v + np.array([-1, -0.4, -1]) - h, f


def cell(row, k):
    r = np.random.RandomState(row * 10 + k)
    parts = []
    if row == 0:      # gotas: cordones que se separan
        n = 620
        th = r.randint(0, 9, n)
        ax, az, sp = r.normal(0, 0.24, 9), r.uniform(-0.35, 0.35, 9), r.normal(0, 0.16, 9)
        t = r.uniform(-1, 1, n)
        p = np.stack([ax[th] + sp[th] * t + r.normal(0, 0.035 + 0.05 * r.rand(n), n), r.normal(0, 0.15, n), az[th] + t * 0.42 + r.normal(0, 0.03, n)], 1)
        rad = 0.006 + 0.03 * r.rand(n)**4
        parts.append(drops(p, rad, 1 + 2.2 * r.rand(n)**2, np.stack([sp[th] * 0.9, 0 * t, 0 * t + 1], 1)))
    elif row == 1:    # lámina y gotas que sueltan sus bordes
        parts.append(sheet(seed=k * 7 + 3))
        n = 420
        t = r.rand(n)
        p = np.stack([r.normal(0, 0.16 + 0.2 * t), r.normal(0, 0.1, n), -0.5 + 1.35 * t**0.7], 1)
        parts.append(drops(p, 0.006 + 0.024 * r.rand(n)**4, 1 + 1.6 * r.rand(n), np.stack([p[:, 0] * 0.8, 0 * t, 0 * t + 1], 1)))
    elif row == 2:    # agua batida: grumos densos con flecos
        n = 2600
        c = r.normal(0, 0.2, (12, 3)) * [1.25, 0.6, 1]
        q = r.randint(0, 12, n)
        d = r.normal(size=(n, 3))
        d /= np.linalg.norm(d, axis=1, keepdims=True)
        far = r.rand(n)**0.8 * (0.16 + 0.2 * r.rand(n)**5)
        p = c[q] + d * far[:, None]
        parts.append(drops(p, 0.009 + 0.03 * r.rand(n)**3 * (1 - np.clip(far * 2.5, 0, 0.8)), 1 + 0.8 * r.rand(n), d))
    v0, V, F_ = 0, [], []
    for v, f in parts:
        V.append(v)
        F_.append(f + v0)
        v0 += len(v)
    V, F_ = np.concatenate(V), np.concatenate(F_)
    me = bpy.data.meshes.new('a')
    me.from_pydata(V.tolist(), [], F_.tolist())
    me.shade_smooth()
    me.materials.append(m)
    return link(me, 'a')


def shoot():
    s.render.filepath = f'{WORK}/chorro.exr'
    bpy.ops.render.render(write_still=True)
    im = bpy.data.images.load(s.render.filepath)
    a = np.empty(N * N * 4, np.float32)
    im.pixels.foreach_get(a)
    bpy.data.images.remove(im)
    return a.reshape(N, N, 4)[::-1]


out = np.zeros((3, 4 * N, 4 * N), np.float32)
yy, xx = np.mgrid[0:N, 0:N] / (N - 1) * 2 - 1
edge = np.clip((1 - np.maximum(np.abs(xx), np.abs(yy))) * 14, 0, 1)
for row in range(4):
    for k in range(4):
        at = np.s_[row * N:(row + 1) * N, k * N:(k + 1) * N]
        if row == 3:  # niebla: densidad con jirones, sombreada por su propio espesor
            r2 = np.sqrt(xx**2 + yy**2)
            n = noise(xx, yy, 0 * xx + k, 3.2, 40 + k, 5)
            d = np.clip((1 - r2 * 1.12) * 1.25 + n * 0.42 * (1 - r2) - 0.12, 0, 1)**1.25
            up = np.clip(0.62 - yy * 0.25 + n * 0.12, 0, 1)
            out[0][at], out[1][at], out[2][at] = up, np.clip(1 - 0.55 * d, 0, 1), d * edge * np.clip((1 - r2) * 5, 0, 1)
            continue
        o = cell(row, k)
        lum = []
        for rot in ((math.radians(52), 0, math.radians(25)), (math.radians(118), 0, math.radians(14))):  # delante y arriba · detrás
            sun.rotation_euler = rot
            a = shoot()
            al = np.clip(a[..., 3], 0, 1)
            lum.append(np.where(al > 0.004, a[..., :3].mean(-1) / np.maximum(al, 0.02), 0))
        bpy.data.objects.remove(o)
        # rellena el color fuera de la silueta: sin halo oscuro al reducir
        for i in range(2):
            c, aa = lum[i] * al, al.copy()
            for _ in range(5):
                c = c + sum(np.roll(c, q, a_) for q in (-2, 2) for a_ in (0, 1)) * 0.25
                aa = aa + sum(np.roll(aa, q, a_) for q in (-2, 2) for a_ in (0, 1)) * 0.25
            out[i][at] = np.where(al > 0.3, lum[i], c / np.maximum(aa, 1e-3))
        if row == 1:   # lo delgado deja ver a través: opaco solo en los cordones
            lo = np.asarray(Image.fromarray(al).resize((32, 32), Image.BOX).resize((N, N), Image.BICUBIC))
            film = np.clip(0.5 + 0.5 * noise(xx / (0.7 - 0.35 * yy), yy * 0.12, 0 * xx, 34, k + 60, 3), 0, 1)  # hilos claros sobre película casi invisible
            solid = np.clip(lo * 1.6 - 0.5, 0, 1)
            al = al * (1 - solid + solid * (0.12 + 0.75 * film**2)) * np.clip((0.86 - yy) * 2.6, 0, 1)
        out[2][at] = al * edge
        print(row, k, 'opacidad', round(float(al.mean()), 3), 'luz', [round(float((l * al).sum() / al.sum()), 2) for l in lum], flush=True)
out[:2] = np.clip(out[:2] / 1.6, 0, 1)
im = Image.fromarray((np.concatenate(list(out), 1) * 255).astype(np.uint8))
im.convert('RGB').save(OUT + '/chorro.webp', quality=84, method=6)
im.save(WORK + '/chorro.png')
print(os.path.getsize(OUT + '/chorro.webp') // 1024, 'KB')
