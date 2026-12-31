"""python bake.py agil|equilibrada|rapida|piloto → assets/<nombre>.bin, -ao.webp y -mask.webp, y el .blend para retocar."""
import sys, json, time
import numpy as np
from PIL import Image, ImageDraw, ImageFont
from common import *
import jetski, rider

name = sys.argv[1]
PILOT = name == 'piloto'
LABEL = {'agil': 'LIBÉLULA', 'equilibrada': 'MARRAJO', 'rapida': 'TRAMONTANA'}
BARS = ('column_top', 'pad', 'bar', 'grip', 'lever', 'switch')
SIZE, AO = 2048, 1024
t0 = time.time()
log = lambda *a: print(f'[{name} {time.time() - t0:.0f}s]', *a, flush=True)

pre = f'{OUT}/{name}'
MESH_ONLY = '--malla' in sys.argv   # reutiliza el .blend y las texturas: solo rehace el .bin
if MESH_ONLY:
    bpy.ops.wm.open_mainfile(filepath=f'{HERE}/{name}.blend')
    s, obj = bpy.context.scene, bpy.data.objects[name]
    mats = [m.name for m in obj.data.materials]
else:
    reset()
    s = bpy.context.scene
    s.render.engine = 'CYCLES'
    parts = rider.build() if PILOT else jetski.build(name)
    for o in parts:   # marca de grupo por cara: 1 = gira con el manillar
        a = o.data.attributes.new('grp', 'INT', 'FACE')
        a.data.foreach_set('value', [int(o.name.split('.')[0] in BARS)] * len(o.data.polygons))
        while o.data.uv_layers:
            o.data.uv_layers.remove(o.data.uv_layers[0])
    obj = join(parts, name)
    modify(obj, 'TRIANGULATE')
    n = len(obj.data.polygons)
    target = 30000 if PILOT else 36000
    modify(obj, 'DECIMATE', ratio=min(1, target / n))
    log('caras', n, '→', len(obj.data.polygons))
    bpy.ops.object.mode_set(mode='EDIT')
    bpy.ops.mesh.select_all(action='SELECT')
    bpy.ops.uv.smart_project(angle_limit=math.radians(62), island_margin=0.0016, area_weight=0.2)
    bpy.ops.object.mode_set(mode='OBJECT')
    log('uv')

    # --- horneado: posición, material y oclusión
    mats = [m.name for m in obj.data.materials]
    def bake(kind, size, samples):
        img = bpy.data.images.new(kind, size, size, float_buffer=True)
        img.colorspace_settings.name = 'Non-Color'
        for i, m in enumerate(obj.data.materials):
            nt = m.node_tree
            for k in [k for k in nt.nodes if k.name.startswith('B_')]:
                nt.nodes.remove(k)
            new = lambda t, nm: (lambda k: (setattr(k, 'name', 'B_' + nm), k)[1])(nt.nodes.new(t))
            tex, em = new('ShaderNodeTexImage', 't'), new('ShaderNodeEmission', 'e')
            tex.image = img
            nt.nodes.active = tex
            if kind == 'pos':
                g, v = new('ShaderNodeNewGeometry', 'g'), new('ShaderNodeVectorMath', 'v')
                v.operation = 'ADD'
                v.inputs[1].default_value = (4, 4, 4)
                nt.links.new(g.outputs['Position'], v.inputs[0])
                nt.links.new(v.outputs[0], em.inputs[0])
            elif kind == 'id':
                em.inputs[0].default_value = (i + 1, 0, 0, 1)
            else:
                a = new('ShaderNodeAmbientOcclusion', 'a')
                a.inputs['Distance'].default_value = 0.45
                a.samples = 12
                nt.links.new(a.outputs['AO'], em.inputs[0])
            out = next(k for k in nt.nodes if k.type == 'OUTPUT_MATERIAL')
            nt.links.new(em.outputs[0], out.inputs[0])
        s.cycles.samples = samples
        s.render.bake.margin = 6 if kind == 'ao' else 3
        active(obj)
        bpy.ops.object.bake(type='EMIT')
        a = np.empty(size * size * 4, np.float32)
        img.pixels.foreach_get(a)
        bpy.data.images.remove(img)
        return a.reshape(size, size, 4)[::-1, :, :3]

    pos = bake('pos', SIZE, 1) - 4
    pid = np.rint(bake('id', SIZE, 1)[:, :, 0]).astype(int)
    log('pos')
    ao = bake('ao', AO, 24)[:, :, 0]
    log('ao')
    P = np.stack([pos[..., 0], pos[..., 2], -pos[..., 1]], -1)
    main, acc = np.zeros((SIZE, SIZE)), np.zeros((SIZE, SIZE))

    FONT = WORK + '/bc.ttf'
    if not os.path.exists(FONT):
        from fontTools.ttLib import TTFont
        f = TTFont(ROOT + '/node_modules/@fontsource/barlow-condensed/files/barlow-condensed-latin-800-italic.woff2')
        f.flavor = None
        f.save(FONT + name)
        os.replace(FONT + name, FONT)

    def text(t, h=220):
        f = ImageFont.truetype(FONT, h)
        b = f.getbbox(t)
        im = Image.new('L', (b[2] - b[0] + 8, b[3] - b[1] + 8))
        ImageDraw.Draw(im).text((4 - b[0], 4 - b[1]), t, 255, font=f)
        return np.asarray(im, np.float32) / 255

    def stamp(img, u, v, u0, v0, h):
        """Muestrea el rótulo img de altura h (m), con esquina inferior izquierda (u0, v0). Devuelve cobertura."""
        k = img.shape[0] / h
        x, y = (u - u0) * k, img.shape[0] - (v - v0) * k
        ok = (x >= 0) & (y >= 0) & (x < img.shape[1] - 1) & (y < img.shape[0] - 1)
        x, y = np.where(ok, x, 0), np.where(ok, y, 0)
        i, j = x.astype(int), y.astype(int)
        fx, fy = x - i, y - j
        return ok * ((img[j, i] * (1 - fx) + img[j, i + 1] * fx) * (1 - fy) + (img[j + 1, i] * (1 - fx) + img[j + 1, i + 1] * fx) * fy)

    for i, m in enumerate(mats):
        w = pid == i + 1
        if not w.any():
            continue
        p = P[w]
        if PILOT:
            a, b = rider.masks(m, p)
            if m == 'vest':   # rótulo en la espalda
                q = (p - rider.HIP) @ rider.TR.T
                for t, h, y in (('ROOSTER', 0.062, 0.395), ('TAIL', 0.062, 0.32)):
                    im = text(t)
                    wd = im.shape[1] * h / im.shape[0]
                    a = np.maximum(a, stamp(im, -q[:, 0], q[:, 1], -wd / 2, y, h) * (q[:, 2] < 0))
        else:
            S = jetski.Shape(name)
            L = S.L
            x, y, z = p.T
            a, b = np.zeros(len(p)), np.zeros(len(p))
            u = np.where(x > 0, -z, z)          # de izquierda a derecha según se mira cada banda
            st = lambda v, c, h: rider.step(h + 0.0015, h, np.abs(v - c))
            if m == 'paint_accent':
                im = text(LABEL[name])
                h = min(0.105, 0.6 * im.shape[0] / im.shape[1] * L)
                wd = im.shape[1] * h / im.shape[0]
                c = np.where(x > 0, 0.4 * L, -0.4 * L)
                a = stamp(im, u - c, y, -wd / 2, 0.262, h) * (np.abs(x) > 0.08)
            if m == 'paint_main':
                k = z / L
                top = y > np.interp(k, [0.2, 0.6, 1.0, 1.4], [0.45, 0.5, 0.45, 0.36])
                # flechas sobre el capó y rayos en el carenado
                ch = k + np.abs(x) * 1.5
                b = np.maximum(b, top * (st(ch, 1.17, 0.045) + st(ch, 1.05, 0.02) + st(ch, 0.985, 0.009)) * (np.abs(x) < 0.3))
                d = k - (y - 0.3) * 1.1
                b = np.maximum(b, ~top * (y > np.interp(k, [-1.6, 0.4, 1, 1.5], [0.24, 0.29, 0.36, 0.4])) * (st(d, 0.62, 0.035) + st(d, 0.7, 0.013) + st(d, 0.745, 0.006)))
                pod = (np.abs(x) > S.W * 0.36) & (y > S.hood - 0.14) & (np.abs(k * L - 0.78 * L) < 0.16)
                b = b * ~pod          # espejos lisos
            if m == 'gelcoat':
                k = z / L
                line = S.gun(0) + 0.0
                g = np.array([S.gun(v) for v in np.linspace(-1.7, 1.8, 200) * L])
                yy = np.interp(k, np.linspace(-1.7, 1.8, 200), g) - y
                d = k + yy * 1.2
                a = st(yy, 0.085, 0.022) * rider.step(-1.45, -1.44, d) * rider.step(1.0, 0.99, d)
                b = st(yy, 0.121, 0.006) * rider.step(-1.45, -1.44, d) * rider.step(0.6, 0.59, d)
                im = text('ROOSTER TAIL')
                h = 0.1
                wd = im.shape[1] * h / im.shape[0]
                c = np.where(x > 0, -0.62 * L, 0.62 * L)
                tx = stamp(im, u - c, y + 0.0, -wd / 2, 0.075, h) * (np.abs(x) > 0.2)
                hole = rider.step(wd / 2 + 0.05, wd / 2 + 0.049, np.abs(u - c + (y - 0.1) * 0.3))
                a, b = a * (1 - hole), np.maximum(b * (1 - hole), tx)
                # popa: es lo que ve la cámara en carrera
                rear, ax = z < -1.6 * L, np.abs(x)
                e = ax + (y - 0.05) * 0.35
                pan = (e > 0.19) * (ax < S.W * 0.86 - 0.035) * (y > -0.1 + (ax - 0.2) * 0.1) * (y < 0.105)
                bar = pan * (np.abs(e - 0.235) < 0.012)
                a, b = np.where(rear, pan * ~bar, a), np.where(rear, bar, b)
            if m == 'deckmat':     # flechas en la plataforma trasera
                k = (z + 1.6 * L) + np.abs(x) * 0.55
                b = (z < -1.2 * L) * (st(k, 0.2, 0.028) + st(k, 0.275, 0.012))
            if m == 'vinyl':
                a = st(np.abs(x), 0.066, 0.0025) * (y > 0.6)     # pespunte
        main[w], acc[w] = np.clip(a, 0, 1), np.clip(b, 0, 1)

    Image.fromarray(np.stack([main, acc, np.zeros_like(main)], -1).__mul__(255).round().astype(np.uint8)).quantize(64, dither=0).convert('RGB').save(pre + '-mask.webp', lossless=True, quality=100, method=5)
    Image.fromarray((np.clip(ao, 0, 1) * 255).astype(np.uint8)).convert('RGB').save(pre + '-ao.webp', quality=82, method=6)
    log('texturas', os.path.getsize(pre + '-mask.webp') // 1024, os.path.getsize(pre + '-ao.webp') // 1024, 'KB')

# --- malla: posiciones y normales cuantizadas, dos niveles de detalle
def pack(o, lo, ext):
    me = o.data
    me.calc_loop_triangles()
    nl = len(me.loops)
    g = lambda col, at, k, tp=np.float32: (lambda a: (col.foreach_get(at, a), a.reshape(-1, k) if k > 1 else a)[1])(np.empty(len(col) * k, tp))
    co, vi = g(me.vertices, 'co', 3), g(me.loops, 'vertex_index', 1, np.int32)
    no, uv = g(me.corner_normals, 'vector', 3), g(me.uv_layers[0].data, 'uv', 2)
    mi, ls, lt = g(me.polygons, 'material_index', 1, np.int32), g(me.polygons, 'loop_start', 1, np.int32), g(me.polygons, 'loop_total', 1, np.int32)
    gr = g(me.attributes['grp'].data, 'value', 1, np.int32)
    lm = np.repeat(mi, lt)
    tl, tp = g(me.loop_triangles, 'loops', 3, np.int32), g(me.loop_triangles, 'polygon_index', 1, np.int32)
    J = lambda a: np.stack([a[:, 0], a[:, 2], -a[:, 1]], 1)
    row = [np.rint(np.clip((J(co)[vi] - lo) / ext, 0, 1) * 65535), np.rint(J(no) * 127), np.rint(np.clip(uv, 0, 1) * 65535), lm[:, None]]
    if PILOT:
        idx, wt = np.zeros((len(co), 4)), np.zeros((len(co), 4))
        order = {vg.index: rider.BONES.index(vg.name) for vg in o.vertex_groups}
        for v in me.vertices:
            e = sorted(((k.weight, order[k.group]) for k in v.groups), reverse=True)[:4]
            tot = sum(a for a, _ in e) or 1
            for k, (a, b) in enumerate(e):
                idx[v.index, k], wt[v.index, k] = b, round(a / tot * 255)
        row += [idx[vi], wt[vi]]
    row = np.concatenate(row, 1).astype(np.int32)
    uq, inv = np.unique(row, axis=0, return_inverse=True)
    tri = inv.reshape(-1)[tl]
    bars = gr[tp] == 1
    tri = np.concatenate([tri[~bars], tri[bars]])
    assert len(uq) < 65536, len(uq)
    pad = lambda a, t, k: np.concatenate([a, np.zeros((len(a), k - a.shape[1]), a.dtype)], 1).astype(t)
    bufs = [pad(uq[:, :3], np.uint16, 4), pad(uq[:, 3:6], np.int8, 4), uq[:, 6:8].astype(np.uint16), pad(uq[:, 8:9], np.uint8, 4)]
    if PILOT:
        bufs += [uq[:, 9:13].astype(np.uint8), uq[:, 13:17].astype(np.uint8)]
    bufs += [pad(tri, np.uint16, 3)]
    data = b''.join(b.tobytes() + b'\0' * (-len(b.tobytes()) % 4) for b in bufs)
    return dict(verts=len(uq), tris=len(tri), bars=int(bars.sum())), data

c = np.empty(len(obj.data.vertices) * 3, np.float32)
obj.data.vertices.foreach_get('co', c)
c = c.reshape(-1, 3)
c = np.stack([c[:, 0], c[:, 2], -c[:, 1]], 1)
lo, ext = c.min(0), np.ptp(c, 0)
lods = [pack(obj, lo, ext)]
low = obj.copy()
low.data = obj.data.copy()
s.collection.objects.link(low)
modify(low, 'DECIMATE', ratio=0.2)
shade(low, 180 if PILOT else 42)
lods.append(pack(low, lo, ext))
bpy.data.objects.remove(low)
head = dict(mats=mats, lo=lo.tolist(), ext=ext.tolist(), lods=[a for a, _ in lods])
if PILOT:
    head.update(bones=rider.BONES, rest={k: [round(float(a), 5) for a in v] for k, v in rider.REST.items()})
h = json.dumps(head).encode()
h += b' ' * (-len(h) % 4)
with open(pre + '.bin', 'wb') as f:
    f.write(len(h).to_bytes(4, 'little') + h + b''.join(b for _, b in lods))
log(head['lods'], os.path.getsize(pre + '.bin') // 1024, 'KB')

if MESH_ONLY:
    sys.exit()
# --- .blend con materiales normales, para retocar
for m in obj.data.materials:
    nt = m.node_tree
    for k in [k for k in nt.nodes if k.name.startswith('B_')]:
        nt.nodes.remove(k)
    nt.links.new(nt.nodes['Principled BSDF'].outputs[0], next(k for k in nt.nodes if k.type == 'OUTPUT_MATERIAL').inputs[0])
bpy.context.preferences.filepaths.save_version = 0
bpy.ops.wm.save_as_mainfile(filepath=f'{HERE}/{name}.blend', compress=True)
log('fin')
