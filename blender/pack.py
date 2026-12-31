"""Formato binario compacto que lee src/gfx/models.js: posiciones y normales cuantizadas."""
import numpy as np


def pack(o, lo, ext, bones=None):
    me = o.data
    me.calc_loop_triangles()
    nl = len(me.loops)
    g = lambda col, at, k, tp=np.float32: (lambda a: (col.foreach_get(at, a), a.reshape(-1, k) if k > 1 else a)[1])(np.empty(len(col) * k, tp))
    co, vi = g(me.vertices, 'co', 3), g(me.loops, 'vertex_index', 1, np.int32)
    no, uv = g(me.corner_normals, 'vector', 3), g(me.uv_layers[0].data, 'uv', 2)
    mi, ls, lt = g(me.polygons, 'material_index', 1, np.int32), g(me.polygons, 'loop_start', 1, np.int32), g(me.polygons, 'loop_total', 1, np.int32)
    gr = g(me.attributes['grp'].data, 'value', 1, np.int32) if 'grp' in me.attributes else np.zeros(len(me.polygons), np.int32)
    lm = np.repeat(mi, lt)
    tl, tp = g(me.loop_triangles, 'loops', 3, np.int32), g(me.loop_triangles, 'polygon_index', 1, np.int32)
    J = lambda a: np.stack([a[:, 0], a[:, 2], -a[:, 1]], 1)
    row = [np.rint(np.clip((J(co)[vi] - lo) / ext, 0, 1) * 65535), np.rint(J(no) * 127), np.rint(np.clip(uv, 0, 1) * 65535), lm[:, None]]
    if bones:
        idx, wt = np.zeros((len(co), 4)), np.zeros((len(co), 4))
        order = {vg.index: bones.index(vg.name) for vg in o.vertex_groups}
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
    if bones:
        bufs += [uq[:, 9:13].astype(np.uint8), uq[:, 13:17].astype(np.uint8)]
    bufs += [pad(tri, np.uint16, 3)]
    data = b''.join(b.tobytes() + b'\0' * (-len(b.tobytes()) % 4) for b in bufs)
    return dict(verts=len(uq), tris=len(tri), bars=int(bars.sum())), data
