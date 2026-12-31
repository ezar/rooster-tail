"""Utilidades compartidas. Se modela en ejes del juego (x izquierda, y arriba, z adelante) y G() los pasa a Blender."""
import bpy, bmesh, math, os
from mathutils import Vector

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
OUT = os.path.join(ROOT, 'assets')
WORK = os.environ.get('WORK', '/tmp/rooster-blender')
os.makedirs(OUT, exist_ok=True)
os.makedirs(WORK, exist_ok=True)

G = lambda x, y, z: Vector((x, -z, y))
lerp = lambda a, b, t: a + (b - a) * t
clamp = lambda x, a=0.0, b=1.0: max(a, min(b, x))


def smooth(a, b, x):
    t = clamp((x - a) / (b - a))
    return t * t * (3 - 2 * t)


def keys(z, pts):
    """Interpolación Hermite monótona entre pares (z, valor)."""
    if z <= pts[0][0]:
        return pts[0][1]
    if z >= pts[-1][0]:
        return pts[-1][1]
    n = len(pts)
    d = [(pts[i + 1][1] - pts[i][1]) / (pts[i + 1][0] - pts[i][0]) for i in range(n - 1)]
    m = [d[0]] + [0 if d[i - 1] * d[i] <= 0 else 2 * d[i - 1] * d[i] / (d[i - 1] + d[i]) for i in range(1, n - 1)] + [d[-1]]
    for i in range(n - 1):
        if z <= pts[i + 1][0]:
            h = pts[i + 1][0] - pts[i][0]
            t = (z - pts[i][0]) / h
            return ((2 * t**3 - 3 * t**2 + 1) * pts[i][1] + (t**3 - 2 * t**2 + t) * h * m[i]
                    + (-2 * t**3 + 3 * t**2) * pts[i + 1][1] + (t**3 - t**2) * h * m[i + 1])


def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def link(me, name):
    o = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(o)
    return o


def active(o):
    bpy.ops.object.select_all(action='DESELECT')
    o.select_set(True)
    bpy.context.view_layer.objects.active = o


def material(name, color=(0.8, 0.8, 0.8), rough=0.5, metal=0.0, coat=0.0):
    m = bpy.data.materials.get(name)
    if m:
        return m
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    b = m.node_tree.nodes['Principled BSDF']
    b.inputs['Base Color'].default_value = (*color, 1)
    b.inputs['Roughness'].default_value = rough
    b.inputs['Metallic'].default_value = metal
    b.inputs['Coat Weight'].default_value = coat
    b.inputs['Coat Roughness'].default_value = 0.04
    return m


def mesh(name, verts, faces, mat=None, smooth_angle=35):
    me = bpy.data.meshes.new(name)
    me.from_pydata([G(*v) for v in verts], [], faces)
    o = link(me, name)
    if mat:
        me.materials.append(mat)
    bm = bmesh.new()
    bm.from_mesh(me)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(me)
    bm.free()
    shade(o, smooth_angle)
    return o


def shade(o, angle=35):
    me = o.data
    me.shade_smooth()
    if angle < 180:
        me.set_sharp_from_angle(angle=math.radians(angle))


def modify(o, kind, **kw):
    m = o.modifiers.new(kind, kind)
    for k, v in kw.items():
        setattr(m, k, v)
    active(o)
    bpy.ops.object.modifier_apply(modifier=m.name)
    return o


def bevel(o, width=0.006, segments=3, angle=35):
    modify(o, 'BEVEL', width=width, segments=segments, limit_method='ANGLE', angle_limit=math.radians(angle))
    shade(o, 40)
    return o


def box(name, c, s, mat, bev=0.01, rot=(0, 0, 0), seg=3):
    """Caja en ejes del juego. rot = giros (x, y, z) del juego en radianes."""
    from mathutils import Euler
    R = Euler(rot, 'XYZ').to_matrix()
    v = []
    for x in (-1, 1):
        for y in (-1, 1):
            for z in (-1, 1):
                p = R @ Vector((x * s[0] / 2, y * s[1] / 2, z * s[2] / 2))
                v.append((p.x + c[0], p.y + c[1], p.z + c[2]))
    f = [(0, 1, 3, 2), (4, 6, 7, 5), (0, 4, 5, 1), (2, 3, 7, 6), (0, 2, 6, 4), (1, 5, 7, 3)]
    o = mesh(name, v, f, mat)
    return bevel(o, bev, seg) if bev else o


def tube(name, pts, radius, mat, res=10, n=14, caps=True):
    """Tubo a lo largo de una curva suave. radius puede ser número o lista por punto."""
    cu = bpy.data.curves.new(name, 'CURVE')
    cu.dimensions = '3D'
    cu.bevel_depth = 1
    cu.bevel_resolution = max(2, n // 4)
    cu.use_fill_caps = caps
    s = cu.splines.new('BEZIER')
    s.resolution_u = res
    s.bezier_points.add(len(pts) - 1)
    for i, p in enumerate(pts):
        b = s.bezier_points[i]
        b.co = G(*p)
        b.handle_left_type = b.handle_right_type = 'AUTO'
        b.radius = radius[i] if isinstance(radius, (list, tuple)) else radius
    o = bpy.data.objects.new(name, cu)
    bpy.context.scene.collection.objects.link(o)
    active(o)
    bpy.ops.object.convert(target='MESH')
    o = bpy.context.object
    o.data.materials.clear()
    o.data.materials.append(mat)
    shade(o, 50)
    return o


def lathe(name, profile, origin, axis, mat, n=32):
    """Revolución: profile = [(radio, avance)…] sobre el eje `axis` del juego desde `origin`."""
    a = Vector(axis).normalized()
    u = a.orthogonal().normalized()
    w = a.cross(u)
    v, f = [], []
    for r, t in profile:
        for i in range(n):
            q = 2 * math.pi * i / n
            v.append(tuple(Vector(origin) + a * t + (u * math.cos(q) + w * math.sin(q)) * r))
    for j in range(len(profile) - 1):
        for i in range(n):
            f.append((j * n + i, j * n + (i + 1) % n, (j + 1) * n + (i + 1) % n, (j + 1) * n + i))
    f += [tuple(range(n)), tuple(range((len(profile) - 1) * n, len(profile) * n))]
    return mesh(name, v, f, mat, 40)


def join(objs, name):
    objs = [o for o in objs if o]
    active(objs[0])
    for o in objs:
        o.select_set(True)
    bpy.ops.object.join()
    objs[0].name = name
    return objs[0]


def world(strength=1.0, sun=True):
    w = bpy.data.worlds.new('w')
    bpy.context.scene.world = w
    w.use_nodes = True
    n = w.node_tree
    bg = n.nodes['Background']
    sky = n.nodes.new('ShaderNodeTexSky')
    for a, v in (('sun_elevation', math.radians(16)), ('sun_rotation', math.radians(130)), ('sun_intensity', 0.35)):
        if hasattr(sky, a):
            setattr(sky, a, v)
    n.links.new(sky.outputs[0], bg.inputs[0])
    bg.inputs[1].default_value = strength


def shot(path, eye, at, lens=50, size=(960, 540), samples=40, strength=0.18, exposure=0):
    s = bpy.context.scene
    if not s.world:
        world(strength)
    cam = bpy.data.objects.get('shotcam') or link(bpy.data.cameras.new('shotcam'), 'shotcam')
    cam.data.lens = lens
    cam.location = G(*eye)
    cam.rotation_euler = (G(*at) - G(*eye)).to_track_quat('-Z', 'Y').to_euler()
    s.camera = cam
    s.render.engine = 'CYCLES'
    s.cycles.samples = samples
    s.cycles.use_denoising = True
    s.view_settings.exposure = exposure
    s.render.resolution_x, s.render.resolution_y = size
    s.render.filepath = path
    bpy.ops.render.render(write_still=True)
