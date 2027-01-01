"""Dresses Endless Drive's trees, bushes, logs, cacti and stones for the game,
in the manner of its cherry: bark on their wood, sprays of needles and leaves
for their crowns, and broken stone on their rocks, all from the one atlas that
build-scenery-atlas.py makes.

Blender --background --factory-startup --python scripts/dress-scenery.py
  -- Name ...   dresses only these

The shapes come from the studies that build-nature.py, build-rainforest.py and
build-sequoia.py make (the .blend files), which are left as they are: a trunk,
a stone or a log keeps its own, so nothing a car meets has moved, and a crown
is grown anew to the reach the old one had, at every height and on every side.
Writes assets/nature/field-props/nature/*.glb: run npm run compress-models
after it. In a file, a model's meshes are named for what they are (_Wood,
_Foliage, _Stone) and a far model's file is its name with -far.

Colours are tints over the atlas's pictures: what the surface should be, over
what the picture is on average (atlas.json). Z is up here, as in Blender.
"""
import bpy
import json
import math
import random
import sys
import numpy as np
from mathutils import Vector, noise
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
NATURE = ROOT / 'assets' / 'nature'
OUT = NATURE / 'field-props' / 'nature'
STUDIES = [NATURE / 'field-props' / 'field-props.blend', NATURE / 'rainforest' / 'rainforest.blend', NATURE / 'sequoia' / 'sequoia.blend']
ATLAS = json.loads((NATURE / 'scenery' / 'atlas.json').read_text())
SIZE, MEAN = ATLAS['size'], ATLAS['mean']
TAU = math.tau
GOLDEN = TAU * .381966
ARGS = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []


# --- The studies' shapes --------------------------------------------------------

class Piece:
    """Some triangles of a study: corners (n, 3, 3) and their colours."""
    def __init__(self, P, C):
        self.P, self.C = P, C; self.n = len(P); flat = P.reshape(-1, 3)
        self.lo, self.hi = flat.min(0), flat.max(0); self.mid = (self.lo + self.hi) / 2; self.color = C.reshape(-1, 3).mean(0)
    @property
    def green(self): return self.color[1] > self.color[0] * 1.02

def weld(P):
    """The corners' places, numbered: the same number for the same place."""
    _, which = np.unique(np.round(P.reshape(-1, 3), 4), axis=0, return_inverse=True); return which.reshape(-1, 3)

def pieces(P, C):
    """Its separate pieces, the largest first."""
    W = weld(P); parent = list(range(W.max() + 1))
    def find(a):
        while parent[a] != a: parent[a] = parent[parent[a]]; a = parent[a]
        return a
    for a, b, c in W: parent[find(b)] = find(a); parent[find(c)] = find(a)
    groups = {}
    for i, row in enumerate(W): groups.setdefault(find(row[0]), []).append(i)
    return sorted((Piece(P[g], C[g]) for g in groups.values()), key=lambda q: -q.n)

def read_studies():
    studies = {}
    for path in STUDIES:
        bpy.ops.wm.open_mainfile(filepath=str(path)); bpy.context.view_layer.update()
        for ob in bpy.data.objects:
            if ob.type != 'MESH': continue
            root = ob.parent or ob; me = ob.data; me.calc_loop_triangles(); n = len(me.loop_triangles)
            loops = np.empty(n * 3, np.int32); me.loop_triangles.foreach_get('loops', loops); verts = np.empty(n * 3, np.int32); me.loop_triangles.foreach_get('vertices', verts)
            co = np.empty(len(me.vertices) * 3, np.float32); me.vertices.foreach_get('co', co); co = co.reshape(-1, 3)
            M = np.array(root.matrix_world.inverted() @ ob.matrix_world); co = co @ M[:3, :3].T + M[:3, 3]
            col = np.empty(len(me.loops) * 4, np.float32); me.color_attributes[0].data.foreach_get('color', col); col = col.reshape(-1, 4)[:, :3]
            far = '_Far' in ob.name; name = root.name.replace('_Far', '') if far else root.name; part = next((k for k in ('Foliage', 'Stone') if ob.name.endswith(k)), 'Wood')
            if not ob.parent and far: name = ob.name.split('_Far')[0]
            studies.setdefault((name, far), []).append((part, co[verts].reshape(-1, 3, 3).astype(float), col[loops].reshape(-1, 3, 3).astype(float)))
    return studies

def study(name, far=False):
    """A model's pieces, each with the part it came from."""
    found = []
    for part, P, C in STUDY[(name, far)]:
        for q in pieces(P, C): q.part = part; found.append(q)
    return found


# --- Skins ------------------------------------------------------------------------

def unit(v): v = np.asarray(v, float); return v / max(1e-9, np.linalg.norm(v))
def units(v): return v / np.maximum(1e-9, np.linalg.norm(v, axis=-1, keepdims=True))
def facing(P): return np.cross(P[:, 1] - P[:, 0], P[:, 2] - P[:, 0])
def clamp(x, lo=0., hi=1.): return max(lo, min(hi, x))
def mix(a, b, t): return a + (b - a) * t
def step(a, b, x): t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t)

class Skin:
    """What a mesh is made of: triangles with normals, texture places and tints."""
    def __init__(self): self.P, self.N, self.T, self.C = [], [], [], []
    def add(self, P, N, T, C): self.P.append(np.asarray(P, float).reshape(-1, 3, 3)); self.N.append(np.asarray(N, float).reshape(-1, 3, 3)); self.T.append(np.asarray(T, float).reshape(-1, 3, 2)); self.C.append(np.asarray(C, float).reshape(-1, 3, 3))
    @property
    def triangles(self): return sum(len(p) for p in self.P)

def smoothed(P, C, crease):
    """Normals and colours that run on over every edge less sharp than crease."""
    W = weld(P); F = facing(P); U = units(F); around = {}
    for i, row in enumerate(W):
        for w in row: around.setdefault(w, []).append(i)
    N = np.empty_like(P); D = np.empty_like(C); limit = math.cos(math.radians(crease)); at = {}
    for i, row in enumerate(W):
        for k, w in enumerate(row): at.setdefault(w, {})[i] = C[i, k]
    for i, row in enumerate(W):
        for k, w in enumerate(row):
            near = [j for j in around[w] if U[j] @ U[i] > limit] or [i]
            N[i, k] = unit(F[near].sum(0)); D[i, k] = np.mean([at[w][j] for j in near], 0)
    return N, D

def refined(P, C, crease, round_=.75, rough=None):
    """Every triangle as four, rounded out where the surface is smooth and left
    where it has an edge; rough(place) then moves each corner along its normal."""
    W = weld(P); F = facing(P); U = units(F); normal = np.zeros((W.max() + 1, 3)); place = np.zeros((W.max() + 1, 3)); beside = {}
    for i, row in enumerate(W):
        for k in range(3): normal[row[k]] += F[i]; place[row[k]] = P[i, k]; beside.setdefault(tuple(sorted((row[k], row[(k + 1) % 3]))), []).append(i)
    normal = units(normal); limit = math.cos(math.radians(crease)); middle = {}
    for (a, b), faces in beside.items():
        p = (place[a] + place[b]) / 2
        if len(faces) == 2 and U[faces[0]] @ U[faces[1]] > limit: p = p - round_ * .5 * (((p - place[a]) @ normal[a]) * normal[a] + ((p - place[b]) @ normal[b]) * normal[b])
        middle[(a, b)] = p
    out, cols = [], []
    for i, row in enumerate(W):
        a, b, c = place[row]; ab, bc, ca = (middle[tuple(sorted((row[k], row[(k + 1) % 3])))] for k in range(3)); x, y, z = C[i]; xy, yz, zx = (x + y) / 2, (y + z) / 2, (z + x) / 2
        out += [(a, ab, ca), (ab, b, bc), (ca, bc, c), (ab, bc, ca)]; cols += [(x, xy, zx), (xy, y, yz), (zx, yz, z), (xy, yz, zx)]
    P, C = np.array(out), np.array(cols)
    return (roughened(P, rough), C) if rough else (P, C)

def roughened(P, rough):
    W = weld(P); F = facing(P); normal = np.zeros((W.max() + 1, 3)); place = np.zeros_like(normal)
    for i, row in enumerate(W):
        for k in range(3): normal[row[k]] += F[i]; place[row[k]] = P[i, k]
    normal = units(normal); moved = np.array([p + n * rough(p) for p, n in zip(place, normal)]); return moved[W]

def lumps(size, depth, seed=0.):
    return lambda p: depth * (noise.noise(Vector(p) / size + Vector((seed, 0, 0))) + .5 * noise.noise(Vector(p) / size * 2.3 + Vector((0, seed, 7))))


# --- Wood ----------------------------------------------------------------------------
# A strip of the atlas wraps round a trunk or limb a whole number of times, its
# length along it. Triangles that cross from one turn of it to the next are cut
# there.

class Stem:
    """The line up the middle of an upright trunk, or along a log."""
    def __init__(self, P, axis=2, bands=14):
        flat = np.unique(np.round(P.reshape(-1, 3), 4), axis=0); self.axis = axis; self.across = [k for k in range(3) if k != axis]; s = flat[:, axis]; self.s, self.c = [], []
        edges = np.linspace(s.min(), s.max(), bands + 1)
        for a, b in zip(edges, edges[1:]):
            near = flat[(s >= a - 1e-6) & (s <= b + 1e-6)]
            if len(near) > 2: q = near[:, self.across]; self.s.append(near[:, axis].mean()); self.c.append((q.min(0) + q.max(0)) / 2 * .5 + q.mean(0) * .5)
        self.s, self.c = np.array(self.s), np.array(self.c)
    def at(self, s): return np.array([np.interp(s, self.s, self.c[:, k]) for k in (0, 1)]).T
    def chart(self, P):
        """How far along, which way round (in turns) and how far out each corner is."""
        q = P.reshape(-1, 3); s = q[:, self.axis]; d = q[:, self.across] - self.at(s); return s.reshape(-1, 3), (np.arctan2(d[:, 1], d[:, 0]) / TAU).reshape(-1, 3), np.hypot(*d.T).reshape(-1, 3)
    def along(self): v = np.zeros(3); v[self.axis] = 1; return v

class Limb:
    """The line along a limb, however it bends: ring by ring from its tip."""
    def __init__(self, P, trunk):
        W = weld(P); n = W.max() + 1; place = np.zeros((n, 3)); place[W.reshape(-1)] = P.reshape(-1, 3); links = [set() for _ in range(n)]
        for a, b, c in W: links[a] |= {b, c}; links[b] |= {a, c}; links[c] |= {a, b}
        out = np.linalg.norm(place - trunk, axis=1); start = int(out.argmax()); ring = {start: 0}; queue = [start]
        for a in queue:
            for b in links[a]:
                if b not in ring: ring[b] = ring[a] + 1; queue.append(b)
        rings = np.array([ring.get(i, 0) for i in range(n)]); count = rings.max() + 1; centre = np.array([place[rings == k].mean(0) for k in range(count)])[::-1]; rings = count - 1 - rings
        if count < 3: q = place - place.mean(0); d = np.linalg.svd(q)[2][0]; d = d if (place[start] - place.mean(0)) @ d > 0 else -d; t = q @ d; centre = np.array([place.mean(0) + d * t.min(), place.mean(0) + d * t.max()]); rings = (t > 0).astype(int); count = 2
        # The first ring is one corner of the tip, so the rings lean: put each
        # corner at its nearest place on the line, and the line amid its corners.
        if count > 2:
            for _ in range(3):
                length, t, _seg = self.nearest(centre, place); gap = np.gradient(length); fresh = centre.copy()
                for k in range(count):
                    near = np.abs(t - length[k]) < .55 * gap[k]
                    if near.sum() > 2: fresh[k] = place[near].mean(0)
                keep = np.concatenate([[True], np.linalg.norm(np.diff(fresh, axis=0), axis=1) > 1e-3]); centre = fresh[keep]; count = len(centre)
                if count < 3: centre = np.array([fresh[0], fresh.mean(0), fresh[-1]]); count = 3
        length = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(centre, axis=0), axis=1))]); way = units(np.gradient(centre, axis=0)) if count > 2 else np.repeat(units(centre[1:] - centre[:1]), 2, 0)
        u = np.cross(way[0], [0, 0, 1]); u = unit(u) if np.linalg.norm(u) > .05 else np.array([1., 0, 0]); frames = []
        for w in way: u = unit(u - w * (u @ w)); frames.append((u, np.cross(w, u)))
        s, a, r = np.zeros(n), np.zeros(n), np.zeros(n)
        _, t, seg = self.nearest(centre, place)
        for i in range(n):
            k = seg[i]; f = clamp((t[i] - length[k]) / max(1e-6, length[k + 1] - length[k])); w = unit(mix(way[k], way[k + 1], f)); u = mix(frames[k][0], frames[k + 1][0], f); u = unit(u - w * (u @ w)); v = np.cross(w, u); d = place[i] - mix(centre[k], centre[k + 1], f); s[i] = t[i]; a[i] = math.atan2(d @ v, d @ u) / TAU; r[i] = math.hypot(d @ v, d @ u)
        self.got = s[W], a[W], r[W]; self.way = unit(centre[-1] - centre[0])
    @staticmethod
    def nearest(centre, place):
        """The line's lengths, and how far along it each corner is, and on which stretch."""
        step_ = np.diff(centre, axis=0); size = np.maximum(1e-6, np.linalg.norm(step_, axis=1)); length = np.concatenate([[0], np.cumsum(size)]); last = len(step_) - 1; best = np.full(len(place), np.inf); t = np.zeros(len(place)); seg = np.zeros(len(place), int)
        for k, d in enumerate(step_):
            f = (place - centre[k]) @ d / size[k] ** 2; f = np.clip(f, 0 if k else -9, 1 if k < last else 9); off = np.linalg.norm(place - centre[k] - f[:, None] * d, axis=1); closer = off < best - 1e-9; best[closer] = off[closer]; t[closer] = length[k] + f[closer] * size[k]; seg[closer] = k
        return length, t, seg
    def chart(self, P): return self.got
    def along(self): return self.way

def cut(poly, at, side):
    """What is left of a polygon of (v, ...) rows on one side of v = at."""
    out = []
    for i, a in enumerate(poly):
        b = poly[(i + 1) % len(poly)]; da, db = (a[0] - at) * side, (b[0] - at) * side
        if da >= 0: out.append(a)
        if (da > 1e-9 and db < -1e-9) or (da < -1e-9 and db > 1e-9): out.append(a + (b - a) * (da / (da - db)))
    return out

def wood(skin, P, C, strip, line, turn, turns=None, crease=58, tone=1., ends='bare', shift=0., snap=.13, walls=False):
    """Bark (a strip of the atlas) about a line. turn: how many metres round one
    strip should cover. A face square to the line is a cut end, ringed; walls:
    one that runs in toward the line is torn wood, its grain upright. snap: how
    near a corner may be to a strip's edge and be moved there."""
    N, D = smoothed(P, C, crease); s, a, r = (np.array(k, float) for k in line.chart(P)); U = units(facing(P)); square = np.abs(U @ line.along()) > .82; spots = ATLAS['strips'][strip]
    if turns is None: turns = max(1, round(TAU * float(np.median(r[~square] if (~square).any() else r)) / turn))
    long = turn * SIZE / (spots['h'] if strip not in ('moss', 'cactus') else spots['h'] * 1.0); wide = float(r.max()) + 1e-6
    for i in range(len(P)):
        ang = a[i].copy(); hub = r[i] < wide * .02
        solid = [k for k in range(3) if not hub[k]] or [0, 1, 2]; base = ang[solid[0]]
        for k in range(3): ang[k] = base + (ang[k] - base + .5) % 1 - .5
        for k in range(3):
            if hub[k]: ang[k] = np.mean([ang[j] for j in solid])
        tint = np.clip(D[i] * tone / MEAN, 0, 1)
        if square[i] and ends:
            e = ATLAS['strips'][ends]; T = np.stack([ang * 2 + shift, (e['y'] + np.clip(r[i] / wide, 0, 1) * e['h']) / SIZE], 1); skin.add(P[i], N[i], T, tint); continue
        if walls:
            t = np.array([-math.sin(ang.mean() * TAU), math.cos(ang.mean() * TAU), 0.])
            if abs(U[i] @ t) > .6: e = ATLAS['strips'][walls]; skin.add(P[i], N[i], np.stack([s[i] / long, (e['y'] + np.clip(r[i] / wide, 0, 1) * e['h']) / SIZE], 1), tint); continue
        v = ang * turns; near = np.round(v); v = np.where(np.abs(v - near) < min(snap, .4 * (v.max() - v.min())), near, v) # (never both sides of a narrow face)
        poly = [np.concatenate([[v[k], s[i][k] / long + shift], P[i][k], N[i][k], tint[k]]) for k in range(3)]; lo, hi = math.floor(v.min() + 1e-6), math.ceil(v.max() - 1e-6)
        for turn_ in range(lo, max(hi, lo + 1)):
            part = cut(cut(poly, turn_, 1), turn_ + 1, -1)
            for k in range(1, len(part) - 1):
                tri = np.array([part[0], part[k], part[k + 1]])
                if np.linalg.norm(np.cross(tri[1, 2:5] - tri[0, 2:5], tri[2, 2:5] - tri[0, 2:5])) < 1e-7: continue
                skin.add(tri[:, 2:5], units(tri[:, 5:8]), np.stack([tri[:, 1], (spots['y'] + (tri[:, 0] - turn_) * spots['h']) / SIZE], 1), tri[:, 8:11])

def limb(skin, q, strip, trunk, turn=.8, **how): wood(skin, q.P, q.C, strip, Limb(q.P, trunk), turn, **how)


# --- Leaves ----------------------------------------------------------------------------
# A spray of the atlas on a strip of card that bends along its stem and folds
# across it, no wider than what is drawn there.

def outlines():
    """How far each spray reaches from its stem, at 64 steps along it (0-0.5)."""
    im = bpy.data.images.load(str(NATURE / 'scenery' / 'sprays.webp')); im.colorspace_settings.name = 'Non-Color'; w, h = im.size; px = np.empty(w * h * 4, np.float32); im.pixels.foreach_get(px)
    alpha = px.reshape(h, w, 4)[::-1][h // 2:, :, 0]; out = {}
    for name, c in ATLAS['sprays'].items():
        a = alpha[c['y']:c['y'] + c['h'], c['x']:c['x'] + c['w']] > .3; off = np.abs((np.arange(c['h']) + .5) / c['h'] - .5)[:, None]; col = (a * off).max(0); out[name] = col.reshape(64, -1).max(1)
    return out

WIDTHS = {}
def widths(cell, stations):
    """Half-widths at the stations that leave nothing drawn out."""
    key = (cell, tuple(stations))
    if key not in WIDTHS:
        line = OUTLINE[cell]; t = (np.arange(64) + .5) / 64; w = np.array([max(.03, line[np.abs(t - s) < .09].max() if (np.abs(t - s) < .09).any() else .03) for s in stations])
        for _ in range(60):
            short = line - np.interp(t, stations, w)
            if short.max() < .004: break
            k = int(short.argmax()); j = np.searchsorted(stations, t[k]); f = (t[k] - stations[j - 1]) / (stations[j] - stations[j - 1]); w[j - 1] += short[k] * (1 - f); w[j] += short[k] * f
        WIDTHS[key] = np.minimum(w + .006, .5)
    return WIDTHS[key]

STATIONS = {1: [0, 1], 2: [0, .36, 1], 3: [0, .22, .62, 1], 4: [0, .16, .42, .72, 1]}
def card(skin, cell, base, heading, pitch, L, want, wide=1., fold=.35, roll=0., n=2, flat=False, shade=(.82, 1.1), flip=False, neck=1.):
    """One spray, L long, from base toward heading (an angle about the vertical).
    pitch: its slope where it starts and where it ends; roll: turned about its
    own stem; want: the colour it should be; neck: how much of its width is left
    where it starts."""
    c = ATLAS['sprays'][cell]; stations = STATIONS[n]; w = widths(cell, stations).copy(); w[0] *= neck; ahead = np.array([math.cos(heading), math.sin(heading), 0.]); beside = np.array([-math.sin(heading), math.cos(heading), 0.]); up = np.array([0, 0, 1.])
    tall = c['h'] / c['w']; tint = np.clip(np.asarray(want) / np.array(c['color']), 0, 1.6); rows = []; p = np.asarray(base, float); last = 0.
    for t, half in zip(stations, w):
        for k in range(6): a = mix(pitch[0], pitch[1], last + (t - last) * (k + .5) / 6); p = p + (ahead * math.cos(a) + up * math.sin(a)) * L * (t - last) / 6
        a = mix(pitch[0], pitch[1], t); rise = up * math.cos(a) - ahead * math.sin(a); side = beside * math.cos(roll) + rise * math.sin(roll); top = rise * math.cos(roll) - beside * math.sin(roll); h = half * tall * L * wide; f = 0 if flat else fold
        col = np.clip(tint * mix(shade[0], shade[1], t), 0, 1); x = (c['x'] + min(.998, max(.002, t)) * c['w']) / SIZE; y = lambda k: (c['y'] + (.5 + k * half * (-1 if flip else 1)) * c['h']) / SIZE
        rows.append([(p + side * h * k * math.cos(f) - top * h * abs(k) * math.sin(f), unit(top + side * k * math.sin(f) * 1.1), (x, y(k)), col) for k in ((-1, 1) if flat else (-1, 0, 1))]); last = t
    for a, b in zip(rows, rows[1:]):
        for k in range(len(a) - 1):
            for tri in ((a[k], b[k], b[k + 1]), (a[k], b[k + 1], a[k + 1])): skin.add([v[0] for v in tri], [v[1] for v in tri], [v[2] for v in tri], [v[3] for v in tri])

class Reach:
    """How far out a crown comes, by height and by side."""
    def __init__(self, found, stem, bands=26, sides=8):
        q = np.concatenate([f.P.reshape(-1, 3) for f in found] + [f.P.mean(1) for f in found]); self.lo, self.hi = q[:, 2].min(), q[:, 2].max(); d = q[:, :2] - stem.at(q[:, 2]); r = np.hypot(*d.T); a = (np.arctan2(d[:, 1], d[:, 0]) / TAU) % 1
        z = (q[:, 2] - self.lo) / (self.hi - self.lo) * (bands - 1); R = np.zeros((bands, sides))
        for zz, aa, rr in zip(z, a, r):
            for k in (-2, -1, 0, 1, 2):
                b = int(round(zz)) + k
                for j in (-1, 0, 1):
                    if 0 <= b < bands: i = (int(aa * sides) + j) % sides; R[b, i] = max(R[b, i], rr * (1 - .06 * abs(k)) * (1 if j == 0 else .8))
        self.R = R; self.mean = R.mean(1); self.bands, self.sides = bands, sides
    def at(self, z, a):
        k = clamp((z - self.lo) / (self.hi - self.lo)) * (self.bands - 1); i = min(self.bands - 2, int(k)); f = k - i; j = (a / TAU % 1) * self.sides - .5; g = math.floor(j); h = j - g; row = self.R[i] * (1 - f) + self.R[i + 1] * f; return row[g % self.sides] * (1 - h) + row[(g + 1) % self.sides] * h
    def heights(self, count, even=.52):
        """Heights for so many boughs: more where the crown is wide."""
        zs = np.linspace(self.lo, self.hi, 200); w = np.interp(zs, np.linspace(self.lo, self.hi, self.bands), self.mean) + even * self.mean.max(); total = np.cumsum(w); return np.interp((np.arange(count) + .5) / count * total[-1], total, zs)

def crown(skin, found, stem, count, seed, cell='needles', want=None, pitch=((-.1, -.35), (.7, .35)), wide=1., inner=.06, fold=.55, roll=.45, hang=.34, size=(.85, 1.06), longest=99., n=2, flat=False, leader=.16, other=None, spread=.13, shade=(.82, 1.1), grow=1., least=.28, drape=.3, top=.4):
    """A conifer's crown, grown to the reach of an old one. pitch: a bough's
    slope at its foot and its tip, for the lowest boughs and for the highest;
    least: no bough is shorter than this much of the longest; drape: how many
    hang close by the trunk, in front of it from wherever it is seen;
    longest: of a longer bough only the outer part is leafy; hang: how many are
    turned on edge; top: how wide the leader is; other: (share, cell, colour) of boughs of another kind."""
    rng = random.Random(seed); reach = Reach(found, stem); want = np.mean([f.color for f in found], 0) if want is None else np.asarray(want); H = reach.hi
    for i, z in enumerate(reach.heights(count)):
        t = (z - reach.lo) / (reach.hi - reach.lo); a = i * GOLDEN + rng.uniform(-.25, .25); R = max(reach.at(z, a), least * reach.mean.max() * (1 - .25 * t)) * rng.uniform(*size) * grow; p = [mix(pitch[0][k], pitch[1][k], t ** 1.3) + rng.uniform(-.1, .1) for k in (0, 1)]
        hung = i % 10 < drape * 10
        if hung: p = [rng.uniform(-.5, -.1), rng.uniform(-1.35, -1.)]; R *= rng.uniform(.55, .85)
        L = R / max(.5, math.cos((p[0] + p[1]) / 2)) * (1 - inner); skip = inner * R
        if L > longest: skip += (L - longest) * math.cos(p[0]) * (1 if i % 5 < 3 else rng.uniform(0, .25)); L = longest # (some fill the crown by the trunk, most its outside)
        fall = sum(math.sin(mix(p[0], p[1], (k + .5) / 8)) for k in range(8)) / 8 * L; foot = min(H - .1 * L, z - fall + .1 * L); x, y = stem.at(foot) if np.ndim(foot) else stem.at(np.array([foot]))[0]
        r = rng.gauss(0, roll) * (.5 if hung else 1) + (rng.choice((-1, 1)) * 1.15 if not hung and rng.random() < hang else 0); k = rng.uniform(1 - spread, 1 + spread); tone = np.array([k * rng.uniform(.94, 1.08), k, k * rng.uniform(.9, 1.08)]); kind, col = cell, want
        if other and rng.random() < other[0](t): kind, col = other[1], np.asarray(other[2])
        card(skin, kind, (x + math.cos(a) * skip, y + math.sin(a) * skip, foot + skip * math.tan(p[0]) * .5), a, p, L, col * tone, wide * (1 + .45 * t * t) * rng.uniform(.88, 1.12), fold, r, n, flat, shade, rng.random() < .5)
    # The leader: sprays standing round the top of the trunk.
    if leader:
        tall = (H - reach.lo) * leader; x, y = stem.at(np.array([H - tall]))[0]; turn = rng.uniform(0, TAU)
        for k in range(3 if not flat else 2):
            a = turn + k * (TAU / 3 if not flat else TAU / 4); card(skin, cell, (x, y, H - tall), a, (1.5, 1.57), tall, want * 1.05, top, fold, 0. if k % 2 else .2, n, flat, shade)

def beard(skin, q, rng, n=2):
    """Moss hanging where the study had a drape of it."""
    L = (q.hi[2] - q.lo[2]) * 1.2; top = np.array([q.mid[0], q.mid[1], q.hi[2] - .03 * L]); a = rng.uniform(0, TAU); want = np.array([.155, .19, .045]) * rng.uniform(.8, 1.2)
    card(skin, 'beard', top, a, (-1.45, -1.56), L, want, 1.25, 0, rng.uniform(-.3, .3), n, True, (.8, 1.05), rng.random() < .5, .22)

def ferns(skin, q, rng, count=6, want=(.10, .185, .035)):
    """A little fern where the study had one."""
    R = max(q.hi[0] - q.lo[0], q.hi[1] - q.lo[1]) * .62; turn = rng.uniform(0, TAU)
    for k in range(count): a = turn + k * TAU / count + rng.uniform(-.3, .3); card(skin, 'fern', (q.mid[0], q.mid[1], q.lo[2]), a, (rng.uniform(.75, 1.2), rng.uniform(-.75, -.2)), R * rng.uniform(.85, 1.15), np.array(want) * rng.uniform(.85, 1.2), .85, .25, rng.uniform(-.2, .2), 2)

def pads(skin, found, rng, cell, count, middle, wide=1., size=1., pitch=(.35, -.4), n=2, want=None, roll=.3, flat=False):
    """Leaves in the place of a study's solid pads of them: sprays fanning out
    over each, away from the middle of the tree."""
    for q in found:
        r = max(q.hi[0] - q.lo[0], q.hi[1] - q.lo[1]) / 2 * size; away = math.atan2(q.mid[1] - middle[1], q.mid[0] - middle[0]); col = q.color if want is None else np.asarray(want)
        for k in range(count):
            a = away + (k - (count - 1) / 2) * (1.9 if count < 3 else 4.2 / count) + rng.uniform(-.35, .35); L = 1.75 * r * rng.uniform(.85, 1.12); z = mix(q.lo[2], q.hi[2], rng.uniform(.3, .85))
            card(skin, cell, (q.mid[0] - math.cos(a) * L * .48, q.mid[1] - math.sin(a) * L * .48, z - .08 * L), a, (pitch[0] + rng.uniform(-.2, .2), pitch[1] + rng.uniform(-.25, .2)), L, col * rng.uniform(.86, 1.14), wide, .32, rng.gauss(0, roll), n, flat, (.78, 1.1), rng.random() < .5)

def shrub(skin, count, R, H, cell, want, seed, rise=(.35, 1.35), wide=1., n=2, foot=.1, droop=.55, spread=.14, size=(.85, 1.08)):
    """Sprays out of one foot, filling a dome R across and H high."""
    rng = random.Random(seed)
    for i in range(count):
        e = mix(rise[0], rise[1], ((i + .5) / count) ** .8) + rng.uniform(-.1, .1); a = i * GOLDEN + rng.uniform(-.3, .3); far = 1 / math.hypot(math.cos(e) / R, math.sin(e) / H) * rng.uniform(*size); b = rng.uniform(0, foot) * R
        k = rng.uniform(1 - spread, 1 + spread); card(skin, cell, (math.cos(a) * b, math.sin(a) * b, .0), a, (min(1.5, e + droop * .6), e - droop), far * 1.06, np.asarray(want) * k, wide * rng.uniform(.88, 1.1), .35, rng.gauss(0, .5), n, False, (.68, 1.12), rng.random() < .5)


# --- Stone -------------------------------------------------------------------------------

def rocky(skin, found, size, crease=34, levels=0, depth=.05, lump=.6, tone=1., seed=0., moss=None):
    """Broken stone (its own picture, size metres across), laid on each face from
    the side it faces most."""
    for q in found:
        P, C = q.P, q.C
        for k in range(levels): P, C = refined(P, C, crease, .55, lumps(lump / (k + 1), depth / (k + 1) ** 1.2, seed + k * 3))
        N, D = smoothed(P, C, crease)
        if moss: # thick where the sky sees it, and thinning out in patches down the sides
            for i in range(len(P)):
                for k in range(3): t = step(-.15, .5, N[i, k][2] * .75 + .55 * noise.noise(Vector(P[i, k]) / .42) + .25 * noise.noise(Vector(P[i, k]) / .15)); D[i, k] = mix(np.array(moss[0]), np.array(moss[1]) * (.8 + .5 * noise.noise(Vector(P[i, k]) / .2 + Vector((5, 0, 0)))), t)
        U = units(facing(P)); axis = np.abs(U * [1, 1, .9]).argmax(1); T = np.empty((len(P), 3, 2))
        for i, k in enumerate(axis): a, b = ((1, 2), (0, 2), (0, 1))[k]; T[i] = np.stack([P[i][:, a] * (1 if U[i][k] > 0 else -1) + .37 * k * size, -P[i][:, b]], 1) / size
        skin.add(P, N, T, np.clip(D * tone / MEAN, 0, 1))


# --- The models -----------------------------------------------------------------------------

def trunk_of(found, axis=2, bands=14): return Stem(found[0].P, axis, bands)
def split(found, *tests):
    """found, sorted by the first test each piece passes; the rest come last."""
    out = [[] for _ in range(len(tests) + 1)]
    for q in found: out[next((k for k, test in enumerate(tests) if test(q)), len(tests))].append(q)
    return out
def join(found): return Piece(np.concatenate([q.P for q in found]), np.concatenate([q.C for q in found]))
def drape(q): return q.n == 4 and q.hi[2] - q.lo[2] > 1.3 * max(q.hi[0] - q.lo[0], q.hi[1] - q.lo[1]) and q.color[1] > q.color[0] * 1.02

class Model:
    def __init__(self): self.Wood, self.Foliage, self.Stone = Skin(), Skin(), Skin()

def pole(m, stem, shaft, strip, color, turn, sides=4, heights=(0, .5, 1), tone=1., turns=1):
    """A far tree's trunk, as thick at each height as the near one's."""
    q = shaft.reshape(-1, 3); far = np.hypot(*(q[:, :2] - stem.at(q[:, 2])).T); lo, hi = q[:, 2].min(), q[:, 2].max(); zs = [mix(lo, hi, h) for h in heights]; P = []
    def thick(z): near = np.abs(q[:, 2] - z) < (hi - lo) * .09; return float(np.percentile(far[near], 60)) if near.any() else .05
    radius = {z: thick(z) for z in zs}
    def ring(z, k): x, y = stem.at(np.array([z]))[0]; r = radius[z]; a = TAU * k / sides; return (x + math.cos(a) * r, y + math.sin(a) * r, z)
    for a, b in zip(zs, zs[1:]):
        for k in range(sides): P += [(ring(a, k), ring(a, k + 1), ring(b, k + 1)), (ring(a, k), ring(b, k + 1), ring(b, k))]
    P = np.array(P); wood(m.Wood, P, np.broadcast_to(np.asarray(color, float), P.shape).copy(), strip, stem, turn, turns=turns, crease=95, tone=tone, ends=None)

# From far off a crown is seen side on: more of its boughs stand on edge, and
# each is a wider, flat card of two triangles. There are tens of thousands of
# far trees in a forest's view, and their triangles are most of what it costs.
FAR = {'n': 1, 'flat': True, 'longest': 99, 'inner': .05, 'roll': .35, 'hang': .55, 'drape': .3, 'least': .34}
def pine(name, seed, count, far_count, **how):
    """The everyday pines: a single mesh of trunk, roots and fans."""
    def make(m, far):
        leafy, woody = split(study(name), lambda q: q.green); stem = Stem(np.concatenate([q.P for q in woody if q.n == 52])); color = np.array([.105, .07, .048])
        if far: pole(m, stem, np.concatenate([q.P for q in woody if q.n == 52]), 'plates', color * .9, .9, 3, (0, 1)); crown(m.Foliage, leafy, stem, far_count, seed, **{**how, **FAR, 'wide': how.get('wide', 1) * 1.3}); return
        shaft, rest = split(woody, lambda q: q.n == 52); q = join(shaft); wood(m.Wood, q.P, q.C, 'plates', stem, .95, turns=1, tone=1.25, ends=None)
        for q in rest: limb(m.Wood, q, 'plates', np.array([0, 0, q.mid[2]]), .9, tone=1.35, turns=1, ends=None)
        crown(m.Foliage, leafy, stem, count, seed, **how)
        for P in m.Foliage.P: np.maximum(P[..., 2], .03, out=P[..., 2]) # (the lowest sprays lie on the ground, not in it)
    return make

def great(name, seed, count, far_count, strip, turn, tone=1., own_far=False, limbs=.8, **how):
    """The forests' great trees: trunk, limbs, moss and crown."""
    def make(m, far):
        rng = random.Random(seed); found = study(name); leafy = [q for q in found if q.part == 'Foliage']; woody = [q for q in found if q.part == 'Wood']; stem = trunk_of(woody, bands=22)
        if far:
            shaft = woody[0]
            if own_far: # (its hollow foot and its limbs can be told from afar)
                for q in study(name, True):
                    if q.part == 'Wood': wood(m.Wood, q.P, q.C, strip, Stem(q.P, bands=5) if q.hi[2] - q.lo[2] > 5 else Limb(q.P, np.array([0, 0, q.mid[2]])), turn, tone=tone, crease=80, ends=None)
            else: pole(m, stem, shaft.P, strip, shaft.color, turn, 4, (0, .12, 1), tone, 1)
            for q in woody[1:]: # (a dead spire over its crown)
                if not own_far and q.hi[2] > max(p.hi[2] for p in leafy + [shaft]) + .3: pole(m, Stem(q.P, bands=3), q.P, 'bare', q.color, 1.5, 3, (0, 1), tone, 1)
            crown(m.Foliage, leafy, stem, far_count, seed, **{**how, **FAR, 'wide': how.get('wide', 1) * 1.25, 'leader': max(how.get('leader', .16), .16) if how.get('leader', 1) else 0}); return
        main, *rest = woody; wood(m.Wood, main.P, main.C, strip, stem, turn, tone=tone); low = min(q.lo[2] for q in leafy); want = np.asarray(how['want'])
        for q in rest:
            flat = q.P.reshape(-1, 3); out = np.hypot(*(flat[:, :2] - stem.at(flat[:, 2])).T); tip = flat[out.argmax()]
            if not drape(q) and out.max() > 1.4 and out.max() - out.min() > 1.1 and tip[2] > low: # (a live limb)
                away = math.atan2(*(tip[:2] - stem.at(tip[2:3])[0])[::-1]); L = how['longest'] * .8
                for k in range(3): a = away + (k - 1) * .75 + rng.uniform(-.15, .15); card(m.Foliage, how.get('cell', 'needles'), tip - np.array([math.cos(a), math.sin(a), .12]) * L * .42, a, (rng.uniform(.1, .5), rng.uniform(-.5, .1)), L, want * rng.uniform(.88, 1.12), how.get('wide', 1) * 1.15, .5, rng.gauss(0, .5), 2, flip=rng.random() < .5)
            if drape(q): beard(m.Foliage, q, rng)
            elif q.n == 24 and q.green: ferns(m.Foliage, q, rng)
            elif q.n == 12 and q.lo[2] > 40: limb(m.Wood, q, 'bare', np.array([*stem.at(np.array([q.lo[2]]))[0], q.lo[2] - 9]), 1.5)
            else: limb(m.Wood, q, 'bare' if q.color.max() - q.color.min() < .09 and q.color[0] > .24 else strip, np.array([*stem.at(np.array([q.mid[2]]))[0], q.mid[2]]), limbs, tone=tone, turns=1 if q.n < 30 else None, ends=None)
        crown(m.Foliage, leafy, stem, count, seed, **how)
    return make

def sapling(m, far):
    leafy, woody = split(study('Hemlock_Young'), lambda q: q.green); stem = Stem(np.concatenate([q.P for q in woody]), bands=5); q = join(woody); wood(m.Wood, q.P, q.C, 'plates', stem, .7, turns=1, ends=None)
    crown(m.Foliage, leafy, stem, 66, 61, 'frond', (.085, .175, .045), ((-.05, -.55), (.75, -.1)), 1., .05, .42, .35, .2, leader=.2)

def bigleaf(m, far):
    rng = random.Random(5); found = study('Maple_Bigleaf'); leafy = [q for q in found if q.part == 'Foliage']; woody = [q for q in found if q.part == 'Wood']; stem = trunk_of(woody)
    if far:
        for q in study('Maple_Bigleaf', True):
            if q.part == 'Wood': wood(m.Wood, q.P, q.C, 'furrows', Stem(q.P, bands=4) if q.hi[2] - q.lo[2] > 1.2 * max(q.hi[0] - q.lo[0], q.hi[1] - q.lo[1]) else Limb(q.P, np.array([0, 0, q.lo[2]])), 2.4, crease=80, ends=None, tone=1.1)
        pads(m.Foliage, leafy, rng, 'maple', 1, (0, 0), 1.1, 1.2, n=1, flat=True); return
    main, *rest = woody; wood(m.Wood, main.P, main.C, 'furrows', stem, 2.4, tone=1.1)
    for q in rest:
        if drape(q): beard(m.Foliage, q, rng)
        elif q.n == 24: ferns(m.Foliage, q, rng)
        else: limb(m.Wood, q, 'moss' if q.n == 14 else 'furrows', np.array([0, 0, q.lo[2]]), 1.3 if q.n == 48 else .7, tone=1.1, ends=None)
    pads(m.Foliage, leafy, rng, 'maple', 2, (0, 0), 1.05, 1.08); pads(m.Foliage, leafy[::3], rng, 'maple', 1, (0, 0), 1., .9, (.1, -.9))

def vine(m, far):
    rng = random.Random(8); stems, leafy = split(study('Maple_Vine'), lambda q: q.color[1] < q.color[0] * 1.05 and q.color[0] < .3)
    for q in stems: limb(m.Wood, q, 'bare', np.array([0, 0, 0.]), .5, turns=1, ends=None, tone=.9)
    pads(m.Foliage, leafy, rng, 'maple', 3, (0, 0), 1.05, 1.15)

def snag(m, far):
    rng = random.Random(12)
    if far:
        for q in study('Snag_Mossy', True): wood(m.Wood, q.P, q.C, 'bare', Stem(q.P, bands=4) if q.hi[2] - q.lo[2] > 3 else Limb(q.P, np.array([0, 0, q.mid[2]])), 2.2, crease=75, ends=None)
        return
    main, *rest = study('Snag_Mossy'); wood(m.Wood, main.P, main.C, 'bare', Stem(main.P), 2.2)
    for q in rest:
        if drape(q): beard(m.Foliage, q, rng)
        elif q.n == 24: ferns(m.Foliage, q, rng)
        else: limb(m.Wood, q, 'moss' if q.n == 8 and q.green else 'furrows' if q.n == 8 else 'bare', np.array([0, 0, q.mid[2]]), .9, turns=1, ends=None)

def dead(m, far):
    found = study('Tree_Dead'); shaft, rest = split(found, lambda q: q.n >= 60); stem = Stem(np.concatenate([q.P for q in shaft]), bands=12); q = join(shaft); P, C = refined(q.P, q.C, 50, .7, lumps(.35, .012)); wood(m.Wood, P, C * .92, 'bare', stem, 1.15, snap=.03)
    for q in rest: limb(m.Wood, q, 'bare', np.array([*stem.at(np.array([q.lo[2]]))[0], q.lo[2]]), .6, turns=1, tone=.92)

def nurse(m, far):
    rng = random.Random(21); young = {}; main, *rest = study('Log_Nurse'); P, C = refined(main.P, main.C, 50, .7, lumps(.5, .02)); line = Stem(main.P, 1, 10); wood(m.Wood, P, C, 'furrows', line, 1.9, tone=1.15, snap=.03)
    for q in rest:
        if q.n == 52: wood(m.Wood, q.P, q.C, 'moss', line, .7, ends=None)
        elif q.n in (24, 30): ferns(m.Foliage, q, rng, 7)
        elif q.n == 6: young.setdefault((round(q.mid[0] * 1.5), round(q.mid[1] * 1.5)), []).append(q)
        else: limb(m.Wood, q, 'bare', np.array([0, q.mid[1] + 1.5, .3]), .6, turns=1)
    for group in young.values(): # hemlock seedlings, rooted in the log
        lo = min(q.lo[2] for q in group) - .18; hi = max(q.hi[2] for q in group); x, y = np.mean([q.mid[:2] for q in group], 0); turn = rng.uniform(0, TAU)
        for k in range(6): up = k % 2; card(m.Foliage, 'frond', (x, y, lo), turn + k * TAU / 6, (1.5, 1.35) if up else (.9, .1), (hi - lo) * (1.05 if up else .75), np.array([.10, .2, .05]) * rng.uniform(.85, 1.2), 1.1, .3, 0, 2, True)

def stump(m, far):
    rng = random.Random(22); main, *rest = study('Stump_Mossy'); P, C = refined(main.P, main.C, 50, .7, lumps(.5, .03)); np.maximum(P[..., 2], main.lo[2], out=P[..., 2]); wood(m.Wood, P, C, 'furrows', Stem(main.P, bands=6), 2.1, tone=1.15, snap=.03)
    for q in rest:
        if q.n in (30, 24): ferns(m.Foliage, q, rng, 7)
        elif q.n in (14, 10): pads(m.Foliage, [q], rng, 'leaves', 3, (0, 0), 1., 1.2)
        elif q.n == 8: limb(m.Wood, q, 'moss', np.array([0, 0, 1.]), .7, turns=1)
        else: limb(m.Wood, q, 'bare', np.array([0, 0, 0.]), .4, turns=1)

def redwood_log(name, turn, far_turn):
    def make(m, far):
        found = study(name, far); main, *rest = found
        wood(m.Wood, main.P, main.C, 'furrows', Stem(main.P, 1, 10), turn, tone=1.05, crease=80 if far else 50)
        for q in rest: limb(m.Wood, q, 'bare' if q.n == 20 else 'furrows', np.array([0, q.mid[1] * .6, 1.]), 1.6, turns=1)
    return make

def redwood_stump(m, far):
    main, *rest = study('Stump_Sequoia'); line = Stem(main.P, bands=8); P, C = refined(main.P, main.C, 40, .5, lumps(.9, .05)); c = C.mean(1); red = c[:, 0] / np.maximum(1e-4, c[:, 2]); torn = (red < 2.4) & (c.mean(1) > .1)
    for which, strip, turn in ((torn, 'bare', 1.6), (~torn, 'furrows', 2.6)):
        if which.any(): wood(m.Wood, P[which], C[which], strip, line, turn, tone=1.1, crease=50, snap=.02, walls='bare')

def cactus(name):
    def make(m, far):
        for q in study(name):
            if q.n == 1: continue # (the spines are in the picture)
            if q.n in (10, 12): limb(m.Wood, q, 'moss', np.array([q.mid[0], q.mid[1], 0]), .5, turns=1, ends=None, tone=.8); continue
            upright = q.hi[2] - q.lo[2] > 3.6; line = Stem(q.P, bands=9) if upright else Limb(q.P, np.array([0, 0, q.lo[2]]))
            wood(m.Wood, q.P, q.C, 'cactus', line, .55, turns=RIBS, crease=70, ends=None, tone=1.05)
    return make
RIBS = 6

def fern(m, far):
    rng = random.Random(31)
    for q in study('Fern_Clump'):
        flat = q.P.reshape(-1, 3); tip = flat[np.hypot(flat[:, 0], flat[:, 1]).argmax()]; out = math.hypot(tip[0], tip[1]); a = math.atan2(tip[1], tip[0]); top = max(.12, q.hi[2]); end = -.95 if top > .35 else -.5
        # An arch as high and as far out as the old frond's.
        rise = min(np.linspace(.25, 1.45, 60), key=lambda r: abs((1 - math.cos(r)) / (math.sin(r) - math.sin(end)) - top / out)); L = top * 1.05 * (rise - end) / (1 - math.cos(rise))
        card(m.Foliage, 'fern', (math.cos(a) * .05, math.sin(a) * .05, -.04), a, (rise, end), L, q.color * 1.25, .72, .22, rng.uniform(-.15, .15), 4, shade=(.7, 1.12))

def manzanita(m, far):
    rng = random.Random(33); stems, leafy = split(study('Bush_Manzanita'), lambda q: not q.green)
    for q in stems: limb(m.Wood, q, 'bare', np.array([0, 0, -.1]), .3, turns=1, ends=None)
    for k, q in enumerate(leafy):
        if k % 2: continue
        a = math.atan2(q.mid[1], q.mid[0]) + rng.uniform(-.7, .7); L = rng.uniform(.3, .42); card(m.Foliage, 'leaves', q.mid - np.array([math.cos(a) * L * .55, math.sin(a) * L * .55, .1]), a, (rng.uniform(.3, 1.), rng.uniform(-.2, .4)), L, np.array([.135, .195, .085]) * rng.uniform(.8, 1.2), 1.25, .35, rng.gauss(0, .5), 2)

def bush(count, R, H, cell, want, seed, **how):
    return lambda m, far: shrub(m.Foliage, count, R, H, cell, want, seed, **how)
def stone(name, size, drop=lambda q: False, **how):
    return lambda m, far: rocky(m.Stone, [q for q in study(name) if not drop(q)], size, **how)

SNOW = (.72, .775, .82)
# Each model, and whether it has a far one.
MODELS = {
    'Pine_Alpine': (pine('Pine_Alpine', 11, 122, 27, want=(.066, .128, .058)), True),
    'Pine_Windswept': (pine('Pine_Windswept', 12, 122, 27, want=(.07, .135, .07)), True),
    'Pine_Snow': (pine('Pine_Snow', 13, 122, 27, cell='snow', want=SNOW, other=(lambda t: .34 - .2 * t, 'needles', (.07, .125, .075)), shade=(.86, 1.05)), True),
    'Pine_Stunted': (pine('Pine_Stunted', 14, 84, 24, cell='tuft', want=(.105, .155, .068), pitch=((.1, .2), (.8, .9)), leader=.2, wide=1.25, size=(.95, 1.2)), True),
    'Tree_Dead': (dead, False), 'Maple_Vine': (vine, False), 'Hemlock_Young': (sapling, False),
    'Spruce_Sitka': (great('Spruce_Sitka', 41, 120, 46, 'plates', 1.15, want=(.05, .112, .07), pitch=((-.05, -.3), (.6, .3)), longest=3.3, wide=.95, leader=.14), True),
    'Fir_Douglas': (great('Fir_Douglas', 42, 120, 46, 'furrows', 2.2, want=(.046, .108, .045), pitch=((-.3, -.5), (.6, .4)), longest=3.2, wide=.95, leader=.14), True),
    'Cedar_Red': (great('Cedar_Red', 43, 108, 46, 'furrows', 2.3, cell='frond', want=(.095, .16, .042), pitch=((-.1, -1.), (.5, -.5)), longest=3.3, wide=1., leader=.14), True),
    'Hemlock_Western': (great('Hemlock_Western', 44, 114, 44, 'plates', 1.0, cell='frond', want=(.065, .15, .048), pitch=((.1, -.8), (.55, -.45)), longest=2.9, wide=1.08, leader=.12, top=.34), True),
    'Maple_Bigleaf': (bigleaf, True), 'Snag_Mossy': (snag, True),
    'Sequoia_Young': (great('Sequoia_Young', 45, 158, 48, 'furrows', 1.9, cell='frond', want=(.07, .145, .075), pitch=((-.25, .1), (.7, .8)), longest=2.8, wide=1.12, leader=.12, top=.34), True),
    'Fir_White': (great('Fir_White', 46, 142, 44, 'furrows', 1.7, want=(.098, .168, .135), pitch=((-.2, -.05), (.45, .35)), longest=2.6, wide=1.08, leader=.11, top=.34), True),
    'Pine_Sugar': (great('Pine_Sugar', 47, 114, 40, 'plates', 1.3, cell='tuft', want=(.1, .17, .082), pitch=((-.1, .1), (.5, .5)), longest=3.2, wide=1.25, leader=.16), True),
    'Sequoia_Giant': (great('Sequoia_Giant', 48, 240, 80, 'furrows', 2.7, cell='frond', want=(.072, .135, .055), pitch=((-.25, .1), (.5, .6)), longest=4.6, wide=1.05, hang=.36, leader=.12, limbs=1.9, own_far=True), True),
    'Sequoia_Ancient': (great('Sequoia_Ancient', 49, 196, 64, 'furrows', 2.7, cell='frond', want=(.07, .135, .065), pitch=((-.25, .1), (.5, .6)), longest=4.6, wide=1.05, hang=.36, leader=0, limbs=1.9, own_far=True), True),
    'Log_Nurse': (nurse, False), 'Log_Sequoia': (redwood_log('Log_Sequoia', 2.6, 2.6), True), 'Log_Tunnel': (redwood_log('Log_Tunnel', 2.8, 2.8), True), 'Stump_Mossy': (stump, False), 'Stump_Sequoia': (redwood_stump, False),
    'Cactus_Saguaro': (cactus('Cactus_Saguaro'), False), 'Cactus_Forked': (cactus('Cactus_Forked'), False),
    'Bush_Meadow': (bush(17, .66, .93, 'leaves', (.085, .15, .045), 51), False), 'Bush_Desert': (bush(19, .68, .95, 'sage', (.30, .35, .245), 52, droop=.3), False),
    'Bush_Juniper': (bush(18, .78, .42, 'frond', (.062, .115, .085), 53, rise=(.15, 1.1), droop=.5), False),
    'Fern_Clump': (fern, False), 'Bush_Manzanita': (manzanita, False),
    'Rock_Granite': (stone('Rock_Granite', 1.5), False), 'Rock_Shale': (stone('Rock_Shale', 1.3), False), 'Scree_Field': (stone('Scree_Field', 1.2), False),
    'Boulder_Granite': (stone('Boulder_Granite', 1.9, levels=1, depth=.05), False), 'Boulder_Sandstone': (stone('Boulder_Sandstone', 1.9, levels=1, depth=.05), False), 'Boulder_Mossy': (stone('Boulder_Mossy', 1.9, lambda q: q.n == 30, levels=1, depth=.04, moss=((.115, .122, .095), (.125, .165, .038))), False),
    'Outcrop_Granite': (stone('Outcrop_Granite', 3.4, levels=1, depth=.12, lump=1.3), False), 'Outcrop_Sandstone': (stone('Outcrop_Sandstone', 3.4, levels=1, depth=.08, lump=1.3), False), 'Outcrop_Slab': (stone('Outcrop_Slab', 3., levels=1, depth=.07, lump=1.1), False),
}


# --- Files ----------------------------------------------------------------------------------

def material(name):
    mat = bpy.data.materials.get(name)
    if not mat: mat = bpy.data.materials.new(name); mat.use_backface_culling = name == 'Stone'
    return mat

def mesh(name, skin, mat):
    P, N, T, C = (np.concatenate(k).reshape(-1, size) for k, size in ((skin.P, 3), (skin.N, 3), (skin.T, 2), (skin.C, 3)))
    places, which = np.unique(np.round(P, 5), axis=0, return_inverse=True); which = which.reshape(-1, 3); whole = (which[:, 0] != which[:, 1]) & (which[:, 1] != which[:, 2]) & (which[:, 0] != which[:, 2]); keep = np.repeat(whole, 3)
    me = bpy.data.meshes.new(name); me.from_pydata(places.tolist(), [], which[whole].tolist()); N, T, C = N[keep], T[keep], C[keep]; me.polygons.foreach_set('use_smooth', np.ones(len(me.polygons), bool))
    T = T.copy(); T[:, 1] = 1 - T[:, 1]; me.uv_layers.new(name='UVMap').data.foreach_set('uv', T.astype(np.float32).ravel())
    layer = me.color_attributes.new('Color', 'FLOAT_COLOR', 'CORNER'); layer.data.foreach_set('color', np.concatenate([C, np.ones((len(C), 1))], 1).astype(np.float32).ravel()); me.color_attributes.render_color_index = me.color_attributes.active_color_index = 0
    me.materials.append(material(mat)); me.normals_split_custom_set(units(N).tolist()); me.update(); ob = bpy.data.objects.new(name, me); bpy.context.scene.collection.objects.link(ob); return ob

def write(name, far, m):
    title = name + ('_Far' if far else ''); root = bpy.data.objects.new(title, None); bpy.context.scene.collection.objects.link(root); counts = {}
    for part in ('Wood', 'Foliage', 'Stone'):
        skin = getattr(m, part)
        if not skin.P: continue
        ob = mesh(f'{title}_{part}', skin, 'Stone' if part == 'Stone' else 'Scenery'); ob.parent = root; counts[part] = len(ob.data.polygons)
    bpy.ops.object.select_all(action='DESELECT'); root.select_set(True)
    for ob in root.children: ob.select_set(True)
    bpy.context.view_layer.objects.active = root; path = OUT / f"{title.lower().replace('_', '-')}.glb"
    bpy.ops.export_scene.gltf(filepath=str(path), export_format='GLB', use_selection=True, export_yup=True, export_apply=False, export_extras=False, export_texcoords=True, export_normals=True, export_tangents=False, export_materials='EXPORT', export_image_format='NONE', export_vertex_color='ACTIVE', export_all_vertex_colors=False, export_cameras=False, export_lights=False, export_animations=False, export_skins=False, export_morph=False)
    print('DRESSED', title, sum(counts.values()), counts, path.stat().st_size // 1024, 'KB', flush=True)

STUDY = read_studies(); bpy.ops.wm.read_factory_settings(use_empty=True); OUTLINE = outlines()
for name, (make, has_far) in MODELS.items():
    if ARGS and name not in ARGS: continue
    for far in (False, True) if has_far else (False,): m = Model(); make(m, far); write(name, far, m)
