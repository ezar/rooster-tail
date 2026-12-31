"""Imágenes fijas con Cycles. python renders.py motos | portada escena.json [--prueba]
   motos   → assets/foto-<moto>.webp (tarjetas del menú, fondo transparente)
   portada → assets/portada.webp (pantalla de carga y README)"""
import sys, json
import numpy as np
from PIL import Image, ImageEnhance
from common import *

DRAFT = '--prueba' in sys.argv
LIV = dict(Tú=('#f2482f', '#fff1dc', '#1d2230'), Iria=('#7b2d5e', '#ffb02e', '#2b1a2b'), Ximo=('#8ac926', '#17161c', '#2a3318'), Biel=('#f4efe6', '#2456c4', '#1c2440'))
FINISH = dict(   # el mismo acabado que src/gfx/models.js: color, rugosidad, metal, barniz, tinte
    paint_main=(None, .28, .1, 1, 1), paint_accent=(None, .3, .05, 1, 2), body_dark=('#17181b', .42, 0, .5, 0), gelcoat=('#15161a', .26, 0, 1, 0), rubber=('#111112', .8, 0, 0, 0),
    vinyl=('#1b1b1e', .58, 0, .1, 0), vinyl_accent=(None, .55, 0, .1, 1), metal=('#b9bcc2', .25, 1, 0, 0), black_metal=('#1b1b1e', .38, .7, 0, 0), deckmat=('#242428', .92, 0, 0, 0),
    screen=('#07090d', .06, .3, 1, 0), lamp=('#fff6e2', .15, 0, 1, 0), suit=(None, .55, 0, .1, 3), vest=(None, .62, 0, .05, 2), webbing=('#141416', .75, 0, 0, 0), glove=('#141416', .65, 0, .1, 0),
    boot=('#17171a', .5, 0, .2, 0), sole=('#8d8d8d', .85, 0, 0, 0), helmet=(None, .2, .05, 1, 1), helmet_dark=('#0c0c0e', .6, 0, 0, 0), visor=('#2a2136', .05, 1, 1, 0))


def lin(h):
    c = [int(h[i:i + 2], 16) / 255 for i in (1, 3, 5)]
    return tuple(x / 12.92 if x <= .04045 else ((x + .055) / 1.055) ** 2.4 for x in c) + (1,)


def bring(name, livery):
    """Trae una pieza de su .blend y la pinta con las máscaras del juego."""
    with bpy.data.libraries.load(f'{HERE}/{name}.blend') as (a, b):
        b.objects = [name]
    o = b.objects[0]
    bpy.context.scene.collection.objects.link(o)
    o.data = o.data.copy()
    mask = bpy.data.images.load(f'{OUT}/{name}-mask.webp', check_existing=True)
    mask.colorspace_settings.name = 'Non-Color'
    c1, c2, c3 = map(lin, livery)
    for i, old in enumerate(list(o.data.materials)):
        col, ro, me, co, tint = FINISH[old.name.split('.')[0]]
        m = bpy.data.materials.new(old.name.split('.')[0] + '_r')
        m.use_nodes = True
        nt = m.node_tree
        p = nt.nodes['Principled BSDF']
        t, sep = nt.nodes.new('ShaderNodeTexImage'), nt.nodes.new('ShaderNodeSeparateColor')
        t.image = mask
        nt.links.new(t.outputs[0], sep.inputs[0])
        prev = None
        for ch, c in ((0, c1), (1, c2)):
            mx = nt.nodes.new('ShaderNodeMix')
            mx.data_type = 'RGBA'
            nt.links.new(sep.outputs[ch], mx.inputs[0])
            if prev:
                nt.links.new(prev, mx.inputs[6])
            else:
                mx.inputs[6].default_value = (c1, c2, c3)[tint - 1] if tint else lin(col)
            mx.inputs[7].default_value = c
            prev = mx.outputs[2]
        nt.links.new(prev, p.inputs['Base Color'])
        p.inputs['Roughness'].default_value, p.inputs['Metallic'].default_value = ro, me
        p.inputs['Coat Weight'].default_value, p.inputs['Coat Roughness'].default_value = co, .05
        o.data.materials[i] = m
    return o


def area(loc, at, size, power, color):
    d = bpy.data.lights.new('a', 'AREA')
    d.shape, d.size, d.size_y, d.energy, d.color = 'RECTANGLE', size[0], size[1], power, color
    o = link(d, 'a')
    o.location = G(*loc)
    o.rotation_euler = (G(*loc) - G(*at)).to_track_quat('Z', 'Y').to_euler()


def flat_world(col, k):
    w = bpy.data.worlds.new('w')
    w.use_nodes = True
    w.node_tree.nodes['Background'].inputs[0].default_value = (*col, 1)
    w.node_tree.nodes['Background'].inputs[1].default_value = k
    bpy.context.scene.world = w


def save(png, name, size, q):
    im = Image.open(png)
    if name == 'portada':
        im = ImageEnhance.Color(im.convert('RGB')).enhance(1.18)
    im.resize(size, Image.LANCZOS).save(f'{OUT}/{name}.webp', quality=q, method=6)
    print(name, os.path.getsize(f'{OUT}/{name}.webp') // 1024, 'KB', flush=True)


if sys.argv[1] == 'motos':
    for k in ('agil', 'equilibrada', 'rapida'):
        reset()
        bring(k, LIV['Tú'])
        flat_world((.5, .45, .6), .35)
        area((-2.5, 3.6, 1.5), (0, .5, 0), (3.5, 1.2), 260, (1, .93, .86))
        area((3.5, 1.6, -3), (0, .5, 0), (.8, 3), 240, (1, .55, .28))
        area((1, 1.2, 5), (0, .4, .4), (3, .7), 90, (.6, .75, 1))
        bpy.context.scene.render.film_transparent = True
        shot(f'{WORK}/{k}.png', (-4.6, 1.75, 4.2), (0, .43, 0), 72, (840, 480), 20 if DRAFT else 90, exposure=-.1)
        im = Image.open(f'{WORK}/{k}.png')
        im = im.crop(im.getbbox())
        im.save(f'{WORK}/{k}c.png')
        save(f'{WORK}/{k}c.png', f'foto-{k}', (420, round(420 * im.height / im.width)), 84)
    sys.exit()

# ================= portada
from cove import place, sun_of, terrain
bpy.ops.wm.open_mainfile(filepath=f'{HERE}/escena.blend')
D = json.load(open(sys.argv[2]))
SUN = sun_of(D)
s = bpy.context.scene
place(D)
T = terrain(D)
R = np.random.RandomState(7)


def nodes(m, spec):
    m.use_nodes = True
    return m.node_tree, m.node_tree.nodes['Principled BSDF']


# suelo: arena, matorral y roca según altura y pendiente
m = bpy.data.materials.new('suelo')
nt, p = nodes(m, 0)
N, Lk = nt.nodes.new, nt.links.new
geo, sx, sn = N('ShaderNodeNewGeometry'), N('ShaderNodeSeparateXYZ'), N('ShaderNodeSeparateXYZ')
Lk(geo.outputs['Position'], sx.inputs[0]); Lk(geo.outputs['Normal'], sn.inputs[0])
nz = N('ShaderNodeTexNoise'); nz.inputs['Scale'].default_value = .35; nz.inputs['Detail'].default_value = 9
Lk(geo.outputs['Position'], nz.inputs['Vector'])
r1 = N('ShaderNodeValToRGB'); Lk(nz.outputs[0], r1.inputs[0])
r1.color_ramp.elements[0].position, r1.color_ramp.elements[0].color = .4, (.025, .045, .014, 1)
r1.color_ramp.elements[1].position, r1.color_ramp.elements[1].color = .62, (.2, .14, .06, 1)
def rng_(src, a, b):
    k = N('ShaderNodeMapRange'); Lk(src, k.inputs[0]); k.inputs[1].default_value, k.inputs[2].default_value = a, b
    return k.outputs[0]
def mixc(f, a, b):
    k = N('ShaderNodeMix'); k.data_type = 'RGBA'; Lk(f, k.inputs[0])
    for i, v in ((6, a), (7, b)):
        if isinstance(v, tuple): k.inputs[i].default_value = v
        else: Lk(v, k.inputs[i])
    return k.outputs[2]
c = mixc(rng_(sn.outputs[2], .84, .7), r1.outputs[0], (.32, .17, .1, 1))
c = mixc(rng_(sx.outputs[2], 3, 1.6), c, (.68, .47, .27, 1))
Lk(c, p.inputs['Base Color'])
p.inputs['Roughness'].default_value = .95
bp = N('ShaderNodeBump'); bp.inputs['Strength'].default_value = .8; bp.inputs['Distance'].default_value = .9
Lk(nz.outputs[0], bp.inputs['Height']); Lk(bp.outputs[0], p.inputs['Normal'])
T.data.materials.clear(); T.data.materials.append(m)
leafimg = bpy.data.images.load(f'{OUT}/hojas.webp')
for k in ('leaf', 'leaf_dry', 'leaf_dark', 'leaf_grey', 'petal'):
    m = bpy.data.materials.get(k)
    nt = m.node_tree
    t = nt.nodes.new('ShaderNodeTexImage'); t.image = leafimg
    nt.links.new(t.outputs[0], nt.nodes['Principled BSDF'].inputs['Base Color'])
    nt.links.new(t.outputs[1], nt.nodes['Principled BSDF'].inputs['Alpha'])

# --- motos: la del jugador, tumbada en la curva y saliendo de una cresta; una rival detrás
HERO, YAW, ROLL, PITCH = Vector((-296, .3, 12)), math.radians(52), .46, .2
def ski(kind, livery, pos, yaw, roll, pitch):
    e = bpy.data.objects.new('e', None); s.collection.objects.link(e)
    for n in (kind, 'piloto'):
        bring(n, LIV[livery]).parent = e
    from mathutils import Matrix
    e.matrix_world = Matrix.Translation(G(*pos)) @ Matrix.Rotation(yaw, 4, 'Z') @ Matrix.Rotation(-pitch, 4, 'X').inverted().inverted() @ Matrix.Rotation(-roll, 4, 'Y')
    return e
hero = ski('equilibrada', 'Tú', HERO, YAW, ROLL, PITCH)
F = Vector((math.sin(YAW), 0, math.cos(YAW))); Rt = Vector((-math.cos(YAW), 0, math.sin(YAW)))   # avance y derecha
P2 = HERO + Vector((2.8, 0, -17))

# --- mar: malla fina cerca, con olas, surco y espuma
def grid(half, n):
    a = np.linspace(-half, half, n)
    return np.meshgrid(a, a)
WV = [(46, .5, -.85, .52, 0), (31, .3, -.6, .8, 1.7), (13, .13, -.9, .3, 2), (7.3, .07, -.5, .85, 4), (4.1, .035, -.95, -.2, 1), (2.3, .018, -.4, .9, 3), (1.2, .008, -.8, -.5, 5)]
def sea(x, z):
    h = np.zeros_like(x)
    for L, A, dx, dz, ph in WV:
        k = 2 * np.pi / L; q = math.hypot(dx, dz)
        w = np.sin(k * (dx * x + dz * z) / q + ph)
        h += A * .62 * (w + .28 * (w * w - .5))
    return h
base = float(sea(np.array(HERO.x), np.array(HERO.z)))
P2.y = float(sea(np.array(P2.x), np.array(P2.z))) - base + .14
ski('rapida', 'Iria', P2, YAW + .12, .28, .1)
X, Z = grid(26, 900)
X, Z = X + HERO.x, Z + HERO.z
def local(pos):
    ox, oz = X - pos.x, Z - pos.z
    return ox * F.x + oz * F.z, ox * Rt.x + oz * Rt.z      # delante, derecha
Y = sea(X, Z) - base
foam = np.zeros_like(X)
from scipy.ndimage import gaussian_filter
noise = lambda sg, sd: (lambda a: a / a.std())(gaussian_filter(np.random.RandomState(sd).normal(size=X.shape), sg))
n1, n2, n3 = noise(2, 1), noise(6, 2), noise(1, 3)
for pos, turn in ((HERO, 1), (P2, .6)):
    f, r = local(pos)
    r = r - turn * .018 * np.minimum(f, 0) ** 2          # la estela sigue la curva
    back = np.clip(-(f + .6), 0, None)
    age = np.exp(-back / 13) * (f < 0)
    wid = .55 + back * .1
    Y += -.2 * np.exp(-(r / .6) ** 2) * np.exp(-((f + .2) / 1.7) ** 2)
    Y += age * (-.2 * np.exp(-(r / wid) ** 2) + .16 * np.exp(-((np.abs(r) - wid * 1.75) / (wid * .55)) ** 2)) * (1 + .25 * n2)
    arm = np.exp(-((np.abs(r) - .5 - back * .34) / (.22 + back * .05)) ** 2) * np.exp(-back / 11) * (f < .8)
    Y += arm * .13
    foam = np.maximum(foam, age * np.exp(-(r / (wid * 1.35)) ** 4) * 1.15)
    foam = np.maximum(foam, arm * .8)
    foam = np.maximum(foam, np.exp(-((np.abs(r) - .62) / .3) ** 2) * np.exp(-((f + .2) / 1.5) ** 2) * .7)
Y += foam * (.012 * n3 + .012 * n1)
v = np.stack([X, -Z, Y], -1).reshape(-1, 3)
n = X.shape[0]; idx = np.arange(n * n).reshape(n, n)
q = np.stack([idx[:-1, :-1], idx[1:, :-1], idx[1:, 1:], idx[:-1, 1:]], -1).reshape(-1, 4)
from cove import raw_mesh
W = raw_mesh('agua', v, q)
a = W.data.attributes.new('espuma', 'FLOAT', 'POINT')
a.data.foreach_set('value', np.clip(foam + .16 * n1 * (foam > .05), 0, 1.2).astype(np.float32).ravel())
# resto del mar
XX, ZZ = grid(900, 700)
XX, ZZ = XX * np.abs(XX / 900) ** .8 + HERO.x, ZZ * np.abs(ZZ / 900) ** .8 + HERO.z
YY = sea(XX, ZZ) - base
near = np.maximum(np.abs(XX - HERO.x), np.abs(ZZ - HERO.z)) < 25
n = 700; idx = np.arange(n * n).reshape(n, n)
q = np.stack([idx[:-1, :-1], idx[1:, :-1], idx[1:, 1:], idx[:-1, 1:]], -1).reshape(-1, 4)
q = q[~near.ravel()[q].all(1)]
W2 = raw_mesh('mar', np.stack([XX, -ZZ, np.where(near, YY - .5, YY - .02)], -1).reshape(-1, 3), q)
m = bpy.data.materials.new('agua')
nt, p = nodes(m, 0); N, Lk = nt.nodes.new, nt.links.new
at = N('ShaderNodeAttribute'); at.attribute_name = 'espuma'
gp = N('ShaderNodeNewGeometry')
vo = N('ShaderNodeTexVoronoi'); vo.feature = 'DISTANCE_TO_EDGE'; vo.inputs['Scale'].default_value = 3.2
ns = N('ShaderNodeTexNoise'); ns.inputs['Scale'].default_value = 7; ns.inputs['Detail'].default_value = 8
Lk(gp.outputs['Position'], vo.inputs['Vector']); Lk(gp.outputs['Position'], ns.inputs['Vector'])
def math_(op, a, b):
    k = N('ShaderNodeMath'); k.operation = op
    for i, x in enumerate((a, b)):
        if isinstance(x, (int, float)): k.inputs[i].default_value = x
        else: Lk(x, k.inputs[i])
    return k.outputs[0]
lace = math_('ADD', math_('MULTIPLY', ns.outputs[0], .9), math_('MULTIPLY', vo.outputs[0], -.9))
amt = math_('SUBTRACT', math_('ADD', at.outputs['Fac'], lace), .92)
mr = N('ShaderNodeMapRange'); Lk(amt, mr.inputs[0]); mr.inputs[1].default_value, mr.inputs[2].default_value = -.08, .16
mx = N('ShaderNodeMix'); mx.data_type = 'RGBA'; Lk(mr.outputs[0], mx.inputs[0])
mx.inputs[6].default_value, mx.inputs[7].default_value = (.004, .075, .085, 1), (.92, .9, .88, 1)
Lk(mx.outputs[2], p.inputs['Base Color'])
rr = N('ShaderNodeMapRange'); Lk(mr.outputs[0], rr.inputs[0]); rr.inputs[3].default_value, rr.inputs[4].default_value = .045, .7
Lk(rr.outputs[0], p.inputs['Roughness'])
p.inputs['IOR'].default_value = 1.33
b1 = N('ShaderNodeTexNoise'); b1.inputs['Scale'].default_value = 3; b1.inputs['Detail'].default_value = 5
Lk(gp.outputs['Position'], b1.inputs['Vector'])
bp = N('ShaderNodeBump'); bp.inputs['Strength'].default_value = .35; bp.inputs['Distance'].default_value = .06
Lk(b1.outputs[0], bp.inputs['Height']); Lk(bp.outputs[0], p.inputs['Normal'])
for o in (W, W2):
    o.data.materials.append(m)

# --- salpicaduras: gotas balísticas congeladas en un instante, en cuatro tamaños
drops = []
def jet(n, origin, spread, vel, vs, tmax, back=0):
    t = R.rand(n) ** 1.25 * tmax
    v = np.array(vel)[None] + R.normal(size=(n, 3)) * np.array(vs)[None]
    # a ráfagas: el agua sale en cordones, no en niebla uniforme
    g = R.normal(size=(60, 3)) * np.array(vs) * .8
    v += g[R.randint(0, 60, n)]
    p = np.array(origin)[None] + R.normal(size=(n, 3)) * np.array(spread)[None] + v * t[:, None]
    p[:, 1] -= 4.9 * t ** 2
    p -= np.outer(t, np.array(F)) * back
    drops.append((p, t / tmax))
K = .25 if DRAFT else 1
for pos, k in ((HERO, 1), (P2, .7)):
    o = np.array(pos); f, r = np.array(F), np.array(Rt)
    up = np.array([0, 1, 0])
    jet(int(120000 * K * k), o - f * 1.55 + up * .1, (.07, .05, .07), up * 5.6 - r * .7, (.55, 1.0, .55), .95, 9)              # cola de gallo
    for l in np.linspace(-.7, 1.0, 7):
        jet(int(13000 * K * k), o + f * l + r * .62 + up * .02, (.1, .03, .1), r * 4.0 + up * 2.2, (.55, .85, .7), .62, 7)      # abanico por dentro de la curva
        jet(int(3500 * K * k), o + f * l - r * .6 + up * .05, (.08, .03, .08), -r * 2.6 + up * 1.4, (.5, .6, .6), .45, 7)
pts, age = np.concatenate([d[0] for d in drops]), np.concatenate([d[1] for d in drops])
keep = pts[:, 1] > -.25
pts, age = pts[keep], age[keep]
wm = bpy.data.materials.new('gota'); nt, p = nodes(wm, 0)
p.inputs['Base Color'].default_value, p.inputs['Roughness'].default_value = (.95, .96, 1, 1), .12
p.inputs['Subsurface Weight'].default_value = 0
p.inputs['Transmission Weight'].default_value, p.inputs['IOR'].default_value = .8, 1.33
sz = R.rand(len(pts))
for lo, hi, rad in ((0, .7, .0045), (.7, .92, .008), (.92, .985, .014), (.985, 1, .022)):
    c = pts[(sz >= lo) & (sz < hi)]
    me = bpy.data.meshes.new('gotas'); me.from_pydata(np.stack([c[:, 0], -c[:, 2], c[:, 1]], 1).tolist(), [], [])
    o = link(me, 'gotas'); o.instance_type = 'VERTS'
    bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=1 if rad < .02 else 2, radius=rad / (K ** .33))
    d = bpy.context.object; d.data.materials.append(wm); d.parent = o; d.data.shade_smooth()

# --- cielo del juego y sol
sky = bpy.data.images.new('cielo', 1536, 768, float_buffer=True)
sky.colorspace_settings.name = 'Linear Rec.709'
a = np.fromfile(sys.argv[2].replace('scene.json', 'sky.f32'), np.float32)
sky.pixels.foreach_set(a)
w = bpy.data.worlds.new('cielo'); s.world = w; w.use_nodes = True
nt = w.node_tree; e = nt.nodes.new('ShaderNodeTexEnvironment'); e.image = sky
nt.links.new(e.outputs[0], nt.nodes['Background'].inputs[0]); nt.nodes['Background'].inputs[1].default_value = .95
li = bpy.data.lights.new('sol', 'SUN'); li.energy, li.angle, li.color = 7, math.radians(1.2), (1, .66, .4)
link(li, 'sol').rotation_euler = SUN.to_track_quat('Z', 'Y').to_euler()

cam = HERO + Vector((.26, 0, .966)) * 6.6
look = HERO + Vector((-1.0, .95, 0))
eye = (cam.x, 1.0, cam.z)
d = Vector(eye)
area((d.x + 3.5, 3.4, d.z + 1), tuple(HERO), (3.5, 2.5), 420, (.78, .82, 1))      # relleno desde la cámara
area((d.x - 4, 2.2, d.z - 1), tuple(HERO), (1.2, 2.5), 160, (1, .8, .62))
s.view_settings.view_transform = 'AgX'
s.view_settings.look = 'AgX - Punchy'
cd = bpy.data.cameras.new('shotcam'); link(cd, 'shotcam')
cd.dof.use_dof, cd.dof.focus_distance, cd.dof.aperture_fstop = True, (Vector(eye) - HERO).length - .6, 2.2
cd.clip_end = 5000
size = (800, 450) if DRAFT else (1600, 900)
s.cycles.max_bounces = 6
shot(f'{WORK}/portada.png', eye, tuple(look), 34, size, 16 if DRAFT else 48, exposure=.05)
if not DRAFT:
    save(f'{WORK}/portada.png', 'portada', (1600, 900), 80)
