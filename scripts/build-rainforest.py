"""Original Blender models for Endless Drive's temperate rainforest, after the
Hoh and Quinault valleys and the Columbia Gorge: five great trees and a mossy
snag, two young trees a car can break, and what lies on the forest floor (a
nurse log, a stump, a boulder and a clump of sword fern).

Blender --background --factory-startup --python scripts/build-rainforest.py
  -- --models   writes the .glb files and the .blend, without the preview picture
  -- Name ...   builds only these

All game dimensions use X right, Y up, Z forward, in metres; p maps them to
Blender. Every model stands on y = 0 at its own origin and carries on into the
ground, so that a slope never shows its underside. Colours are the surfaces'
own (linear RGB): the game bakes its own shade into the crown and the foot
(nature-models.mjs, bakeShade).
"""
import bpy
import bmesh
import math
import random
import sys
import numpy as np
from pathlib import Path
from mathutils import Vector, noise

ROOT = Path(__file__).resolve().parents[1]
MODELS = ROOT / 'assets' / 'nature' / 'field-props' / 'nature'
STUDIO = ROOT / 'assets' / 'nature' / 'rainforest'
TAU = math.tau
UP = Vector((0, 1, 0))
ARGS = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []


# --- Tools ------------------------------------------------------------------

def p(v): return Vector((v[0], -v[2], v[1]))
def clamp(x, lo=0., hi=1.): return max(lo, min(hi, x))
def step(a, b, x):
    t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t)
def mix(a, b, t): return tuple(x * (1 - t) + y * t for x, y in zip(a, b))
def times(c, k): return tuple(x * k for x in c)
def ahead(a, rise=0.): return Vector((math.cos(rise) * math.cos(a), math.sin(rise), math.cos(rise) * math.sin(a)))
def beside(a): return Vector((-math.sin(a), 0, math.cos(a)))
def patchy(v, size): return noise.noise(Vector(v) / size) # -1 to 1, the same every run


class Part:
    """One mesh of a model: closed pieces of flat facets, each corner coloured
    by color(corner, normal, middle of the facet, the facet's own -1 to 1)."""
    def __init__(self, seed=1, floor=-9.):
        self.corners = []; self.colors = []; self.rng = random.Random(seed); self.floor = floor # nothing lies below this

    def add(self, verts, faces, color, up=False, away=None):
        bm = bmesh.new(); made = [bm.verts.new((v[0], max(v[1], self.floor), v[2])) for v in verts]
        for face in faces: bm.faces.new([made[i] for i in face])
        bmesh.ops.triangulate(bm, faces=list(bm.faces), quad_method='BEAUTY', ngon_method='BEAUTY')
        if up: # a single sheet, facing the sky
            bm.normal_update()
            for face in list(bm.faces):
                if face.normal.y < 0: face.normal_flip()
        elif away: # an open skin about a stem, or a line from a to b
            bm.normal_update()
            for face in list(bm.faces):
                c = face.calc_center_median()
                if isinstance(away, Stem): o = away.at(c.y)
                else: a, b = away; o = a.lerp(b, clamp((c - a).dot(b - a) / (b - a).length_squared))
                if face.normal.dot(c - o) < 0: face.normal_flip()
        else:
            bmesh.ops.recalc_face_normals(bm, faces=list(bm.faces))
            if bm.calc_volume(signed=True) < 0: bmesh.ops.reverse_faces(bm, faces=list(bm.faces))
        bm.normal_update()
        for face in bm.faces:
            middle = face.calc_center_median(); own = self.rng.uniform(-1, 1)
            for vert in face.verts:
                self.corners.append(vert.co.copy())
                self.colors.append(tuple(clamp(c) for c in color(vert.co, face.normal, middle, own)))
        bm.free()

    @property
    def triangles(self): return len(self.corners) // 3


def bridge(a, b, first_a, first_b):
    """Faces between two rings of any size that start at the same angle."""
    if a == 1: return [(first_a, first_b + j, first_b + (j + 1) % b) for j in range(b)]
    if b == 1: return [(first_b, first_a + i, first_a + (i + 1) % a) for i in range(a)]
    if a == b: return [(first_a + i, first_a + (i + 1) % a, first_b + (i + 1) % b, first_b + i) for i in range(a)]
    faces = []; i = j = 0
    while i < a or j < b:
        if j >= b or (i < a and (i + 1) / a <= (j + 1) / b + 1e-9):
            faces.append((first_a + i, first_a + (i + 1) % a, first_b + j % b)); i += 1
        else:
            faces.append((first_a + i % a, first_b + (j + 1) % b, first_b + j)); j += 1
    return faces

def loft(part, rings, color):
    """A closed skin over rings of points; a ring of one point is a tip."""
    verts, faces, at = [], [], []
    for ring in rings: at.append(len(verts)); verts.extend(ring)
    for k in range(len(rings) - 1): faces.extend(bridge(len(rings[k]), len(rings[k + 1]), at[k], at[k + 1]))
    for k in (0, len(rings) - 1):
        if len(rings[k]) > 2: faces.append(tuple(range(at[k], at[k] + len(rings[k]))))
    part.add(verts, faces, color)

def tube(part, points, radii, n, color, lumpy=0., rng=None, flat=1.):
    """A round limb through points; a radius of 0 ends it in a tip. lumpy
    varies its thickness, and flat squashes it top to bottom."""
    points = [Vector(q) for q in points]; rings = []; u = None
    for k, (point, r) in enumerate(zip(points, radii)):
        along = (points[min(k + 1, len(points) - 1)] - points[max(k - 1, 0)]).normalized()
        if u is None: u = along.cross(UP if abs(along.y) < .95 else Vector((1, 0, 0))).normalized()
        else: u = (u - along * u.dot(along)).normalized()
        w = along.cross(u)
        if r == 0: rings.append([point]); continue
        ring = []
        for i in range(n):
            a = TAU * i / n; rr = r * (1 + (rng.uniform(-lumpy, lumpy) if rng else 0))
            ring.append(point + u * (math.cos(a) * rr) + w * (math.sin(a) * rr * flat))
        rings.append(ring)
    loft(part, rings, color)


# --- Bark, moss and leaves ---------------------------------------------------

MOSS_DEEP, MOSS, MOSS_BRIGHT = (.052, .075, .018), (.118, .163, .029), (.215, .285, .05)

def mossy(v, n, own, light=0.):
    """Moss: deep in the shade beneath, bright where the sky reaches it."""
    t = clamp(.5 + .42 * n.y + .25 * patchy(v, .9) + .12 * own + light)
    return mix(MOSS_DEEP, MOSS, t * 2) if t < .5 else mix(MOSS, MOSS_BRIGHT, t * 2 - 1)

def frond_light(base, reach, dark, light, tint=(1, 1, 1), under=.8):
    """Needles and leaves: dark by the wood and lighter toward their tips."""
    def color(v, n, c, own):
        t = clamp(math.hypot(v.x - base.x, v.z - base.z) / reach)
        col = mix(dark, light, clamp(.06 + .62 * t + .22 * n.y + .1 * own))
        if n.y < -.15: col = times(col, under)
        return tuple(a * b for a, b in zip(col, tint))
    return color

def tinted(rng, spread=.12):
    """Now and then a spray is yellower or bluer than its neighbours."""
    k = rng.uniform(1 - spread, 1 + spread); q = rng.random()
    if q < .14: return (k * 1.3, k * 1.12, k * .8)
    if q < .27: return (k * .84, k * .96, k * 1.16)
    return (k, k, k)

def spray(part, rng, base, a, L, sides, ridge, spine, color, wide=1., tilt=0.):
    """A solid, serrated, drooping fan of needles or leaves growing from base
    toward the angle a: spine(t) is the height of its midrib, ridge the points
    on top of it, and sides the teeth and notches down each edge, all as
    fractions of its length: (along, across, height)."""
    f, s = ahead(a), beside(a); bend = rng.uniform(-.13, .13)
    def at(t, w, h): return base + f * (t * L) + s * ((w * wide + bend * t * t) * L) + UP * ((spine(t) + h + w * tilt) * L)
    def edge(sign):
        out = []
        for t, w, h in sides:
            j = rng.uniform(.84, 1.17)
            out.append((clamp(t * rng.uniform(.93, 1.07), .05, .97), sign * w * j, h * rng.uniform(.8, 1.25)))
        return out
    left, right = edge(1), edge(-1); k, m = len(left), len(ridge)
    verts = [Vector(base)] + [at(*q) for q in left] + [at(1, 0, 0)] + [at(*q) for q in right] + [at(t, 0, h) for t, h in ridge]
    tip = k + 1; faces = []
    ts = [0] + [0] * (2 * k + 1)
    for i, q in enumerate(left): ts[1 + i] = q[0]
    for i, q in enumerate(right): ts[tip + 1 + i] = q[0]
    for chain in ([0, *range(1, k + 1), tip], [0, *range(tip + 1, tip + 1 + k), tip]):
        i = j = 0
        while i < k + 1 or j < m - 1:
            after = 1 if i >= k else ts[chain[i + 1]]
            if j >= m - 1 or (i < k + 1 and after <= (ridge[j][0] + ridge[j + 1][0]) / 2):
                faces.append((chain[i], chain[i + 1], tip + 1 + k + j)); i += 1
            else: faces.append((chain[i], tip + 1 + k + j + 1, tip + 1 + k + j)); j += 1
    l, r = (lambda i: 1 + i), (lambda i: tip + 1 + i)
    faces.append((0, l(0), r(0)))
    for i in range(k - 1): faces.extend([(l(i), l(i + 1), r(i + 1)), (l(i), r(i + 1), r(i))])
    faces.append((l(k - 1), tip, r(k - 1)))
    part.add(verts, faces, color)

def drape(part, rng, a, b, drop, thick=.09, color=None):
    """Moss hanging from a limb between a and b, in two ragged tails."""
    a, b = Vector(a), Vector(b); s = (b - a).cross(UP); s = s.normalized() * thick if s.length > 1e-6 else Vector((thick, 0, 0))
    if rng.random() < .5: a, b = b, a
    c = a.lerp(b, rng.uniform(.12, .34)) - UP * drop * rng.uniform(.85, 1.15) + s
    d = a.lerp(b, rng.uniform(.62, .86)) - UP * drop * rng.uniform(.4, .75) - s
    top = max(a.y, b.y)
    def hanging(v, n, m, own):
        t = clamp((top - v.y) / max(drop, .01))
        return mix(times(MOSS, .8 + .1 * own), times(MOSS_BRIGHT, .95 + .12 * own), t)
    part.add([a + UP * .05, b + UP * .05, c, d], [(0, 1, 3), (0, 3, 2), (0, 2, 1), (1, 2, 3)], color or hanging)

def fernlet(part, rng, at, size, fronds, start=0., sweep=TAU, dark=(.045, .1, .022), light=(.13, .25, .045)):
    """A small solid fern: each frond an arched kite with a raised midrib."""
    for i in range(fronds):
        a = start + sweep * (i + rng.uniform(-.22, .22)) / fronds; L = size * rng.uniform(.8, 1.15); w = L * .15
        f, s = ahead(a), beside(a); rise = rng.uniform(.35, .6) * L; t = rng.uniform(.45, .58)
        verts = [Vector(at), at + f * L * t + s * w + UP * rise, at + f * L * t - s * w + UP * rise * rng.uniform(.85, 1), at + f * L * t * .95 + UP * (rise + L * .1), at + f * L + UP * rise * rng.uniform(.25, .7)]
        k = rng.uniform(.85, 1.15)
        def color(v, n, c, own, k=k): return times(mix(dark, light, clamp((v - at).length / L * .8 + .15 * n.y + .08 * own)), k)
        part.add(verts, [(0, 1, 3), (0, 3, 2), (1, 4, 3), (3, 4, 2), (0, 2, 1), (1, 2, 4)], color)

def cushion(part, rng, at, out, wide, tall, thick, color, n=5):
    """A pad of moss on bark or stone, its rim sunk in and its middle proud."""
    out = out.normalized(); s = out.cross(UP); s = s.normalized() if s.length > .1 else Vector((1, 0, 0)); up = s.cross(out)
    phase = rng.uniform(0, TAU)
    rim = [at + s * math.cos(phase + TAU * i / n) * wide * rng.uniform(.75, 1.2) + up * math.sin(phase + TAU * i / n) * tall * rng.uniform(.75, 1.2) - out * thick * .7 for i in range(n)]
    part.add(rim + [at + out * thick], [tuple(range(n))] + [(i, (i + 1) % n, n) for i in range(n)], color)


class Stem:
    """A great trunk: where its middle is and how thick it is at any height."""
    def __init__(self, height, sway, radii, seed):
        self.height, self.sway, self.radii = height, sway, radii; self.phase = random.Random(seed).uniform(0, TAU)
    def at(self, y):
        t = clamp(y / self.height)
        return Vector((self.sway * math.sin(t * 2.6 + self.phase) * t, y, self.sway * math.cos(t * 3.4 + self.phase * 1.7) * t))
    def radius(self, y):
        r = self.radii
        for (y0, r0), (y1, r1) in zip(r, r[1:]):
            if y <= y1: return r0 + (r1 - r0) * clamp((y - y0) / (y1 - y0))
        return r[-1][1]

def whorl(part, rng, at, boughs, spine, hem, dark, light, rise=.5, under=.25, wide=.24, notch=.34, ridge=0., teeth=1):
    """A storey of boughs all round the trunk, as one closed piece: each
    (angle, length, lift) is a drooping bough with a tooth or two down either
    side, and the notches between them run in close to the wood. spine(t) is
    the height of a bough t of the way along it, hem how far its teeth hang
    below that and ridge how far its back stands above it, as fractions of its
    length."""
    boughs = sorted(boughs); n = len(boughs); rim = []; backs = []; tints = [tinted(rng) for _ in boughs]; first = []
    def put(a, L, y, t, w, h): return at + ahead(a) * (t * L) + beside(a) * (w * L) + UP * (y + (spine(t) + h) * L)
    def edge(a, L, y, sign):
        j = lambda: rng.uniform(.8, 1.18)
        if teeth == 1: return [put(a, L, y, rng.uniform(.5, .68), sign * wide * j(), -hem * j())]
        return [put(a, L, y, .44 * rng.uniform(.9, 1.1), sign * wide * j(), -hem * j()), put(a, L, y, .57 * rng.uniform(.95, 1.05), sign * wide * .5 * j(), -hem * .25), put(a, L, y, .76 * rng.uniform(.95, 1.05), sign * wide * .72 * j(), -hem * .9 * j())]
    for i, (a, L, y) in enumerate(boughs):
        b, M, z = boughs[(i + 1) % n]; b += TAU * (i == n - 1); first.append(len(rim))
        rim += edge(a, L, y, -1) + [put(a + rng.uniform(-.07, .07), L, y, 1, 0, 0)] + edge(a, L, y, 1)[::-1]
        rim.append(put((a + b) / 2 + rng.uniform(-.1, .1), min(L, M), (y + z) / 2, notch * rng.uniform(.8, 1.25), 0, -hem * .35))
        backs.append(put(a, L, y, .55, 0, ridge))
    m = len(rim); top, low = m, m + 1; verts = rim + [at + UP * rise, at - UP * under]; faces = [(k, (k + 1) % m, low) for k in range(m)]
    if ridge:
        verts += backs; each = m // n
        for i in range(n):
            q, k = m + 2 + i, first[i]
            faces += [(top, k, q), (k + each - 2, top, q)] + [(k + j, k + j + 1, q) for j in range(each - 2)]
            faces += [(top, k + each - 2, k + each - 1), (top, k + each - 1, (k + each) % m)]
    else: faces += [(k, (k + 1) % m, top) for k in range(m)]
    def color(v, normal, c, own):
        a = math.atan2(c.z - at.z, c.x - at.x)
        i = min(range(n), key=lambda i: abs((boughs[i][0] - a + math.pi) % TAU - math.pi))
        return frond_light(at, boughs[i][1], dark, light, tints[i])(v, normal, c, own)
    part.add(verts, faces, color)

def storey(rng, n, reach, turn, spread=(.68, 1.15), lift=.3):
    """n boughs round a trunk, no two alike."""
    return [((turn + TAU * i / n + rng.uniform(-.24, .24) * 5 / n) % TAU, reach * rng.uniform(*spread), rng.uniform(-lift, lift)) for i in range(n)]


# --- The great trees ----------------------------------------------------------

def spruce_sitka():
    """Sitka spruce: a grey, buttressed column with moss up one side, heavy
    limbs that sweep down and up again, and moss hanging under the lowest."""
    rng = random.Random(4117); wood, leaf = Part(1), Part(2); H = 31.
    stem = Stem(H, .5, [(0, 1.05), (1.5, .95), (6, .82), (10, .7), (17, .48), (24, .25), (30, .05)], 3)
    lobes = [(k * TAU / 6 + rng.uniform(-.16, .16), rng.uniform(.62, 1.12)) for k in range(6)]
    side = 2.2 # the way the moss grows thickest
    rings = []
    for y, ridge, valley in ((-1.2, 2.35, 1.5), (0, 2.02, 1.14), (.7, 1.42, .98), (1.6, 1.08, .88), (3.6, .93, .84), (6.6, .82, .78)):
        ring = []
        for i in range(12):
            a, reach = lobes[i // 2]
            if i % 2: b, _ = lobes[(i // 2 + 1) % 6]; a = (a + (b if b > a else b + TAU)) / 2; r = valley * rng.uniform(.95, 1.06)
            else: r = valley + (ridge - valley) * reach
            ring.append(stem.at(max(0, y)) + ahead(a) * r + UP * (min(y, 0) + rng.uniform(-.09, .09) * (y > 0)))
        rings.append(ring)
    for y in (11, 17.5, 24): rings.append([stem.at(y) + ahead(TAU * i / 6 + lobes[0][0]) * stem.radius(y) for i in range(6)])
    rings.append([stem.at(H - 1.2)])
    lo, hi = (.105, .084, .068), (.25, .205, .168)
    def bark(v, n, c, own):
        a = math.atan2(c.z, c.x)
        col = mix(lo, hi, clamp(.5 + .3 * own + .35 * patchy(Vector((v.x * 2, v.y * .6, v.z * 2)), 1)))
        wet = .5 + .5 * math.cos(a - side)
        amount = clamp(1.25 * wet + .45 * patchy(v, 1.3) + .3 * own - .1 + .8 * step(1.1, 0, v.y) - step(1.5, 7.5, v.y) * 1.15)
        return mix(col, mossy(v, n, own, .12), step(.3, .62, amount))
    loft(wood, rings, bark)
    dead = lambda v, n, c, own: mix((.13, .108, .088), mossy(v, n, own, .1), step(-.1, .5, n.y + .4 * own))
    for y, a, L in ((4.6, .7, 1.5), (5.9, 3.1, 1.9), (7.3, 5.2, 1.4), (8.1, 1.9, 2.1)):
        b = stem.at(y); f = ahead(a)
        tube(wood, [b + f * .5, b + f * (stem.radius(y) + L * .55) - UP * .12, b + f * (stem.radius(y) + L) - UP * rng.uniform(.1, .5)], [.15, .09, 0], 3, dead)
        for t, w in ((.12, .3), (.5, .24)): q = b + f * (stem.radius(y) + L * t) - UP * .04; drape(wood, rng, q, q + f * w, rng.uniform(.6, 1.25), .06)
    dark, light = (.022, .062, .052), (.078, .19, .148)
    heavy = lambda t: -.52 * t + .4 * t ** 2.6
    comb = [(.34, .2, -.12), (.47, .1, -.03), (.72, .24, -.13)]
    small = [(.46, .27, -.15), (.66, .11, -.04)]
    # The lowest limbs are long and bare near the trunk, each with a great
    # spray at its end, two hanging from its sides and moss beneath.
    limbs = [(9.2, .3, 3.8), (9.9, 2.35, 4.2), (10.8, 4.2, 3.5), (11.7, 5.6, 4.1), (12.5, 1.35, 3.9), (13.4, 3.3, 4.2), (14.3, 4.85, 3.6), (15., .1, 3.9)]
    for y, a, L in limbs:
        b = stem.at(y); f = ahead(a); s = beside(a); wave = rng.uniform(-.25, .25)
        q = lambda t: b + f * (L * t) + s * (wave * L * t * t) + UP * (heavy(t) * L)
        tube(wood, [q(.02), q(.34), q(.72)], [.2, .13, .03], 3, dead)
        for t0, d in ((.22, 1.2), (.36, 1.5), (.52, 1.)): drape(wood, rng, q(t0), q(t0 + rng.uniform(.08, .12)), d * rng.uniform(.6, 1.3), .08)
        tint = tinted(rng)
        spray(leaf, rng, q(.26), a + wave, L * .76, comb, [(.45, .08)], lambda t: -.36 * t + .4 * t ** 2.2, frond_light(q(.2), L * .8, dark, light, tint), 1.15)
        for sign in (1, -1):
            spray(leaf, rng, q(.3 + .12 * rng.random()), a + sign * rng.uniform(.72, .95), L * rng.uniform(.42, .56), small, [(.5, .07)], lambda t: -.42 * t + .2 * t * t, frond_light(q(.2), L * .7, dark, light, tinted(rng)))
    for y, n, r in ((10.6, 3, 2.1), (12.9, 4, 2.7)): whorl(leaf, rng, stem.at(y), storey(rng, n, r, y), lambda q: -.4 * q + .16 * q * q, .12, dark, light, .7, .1)
    y = 15.2; turn = 0.
    while y < 28.6:
        t = (y - 15.2) / 13.4; reach = 4.0 * (1 - t) ** .8 + .6; sag = .42 - .3 * t
        whorl(leaf, rng, stem.at(y), storey(rng, 5 if t < .5 else 4, reach, turn), lambda q, sag=sag: -sag * q + .3 * q ** 2.6, .15, dark, light, .75 - .25 * t, .2, .23, .36, .1 if t < .5 else 0)
        y += 1.36 - .42 * t; turn += 1.9
    top = stem.at(27.6); tube(leaf, [top, stem.at(29.4), stem.at(29) + UP * 2], [.5, .24, 0], 5, frond_light(top, .5, dark, light), .25, rng)
    wood.stem = stem; return {'Wood': wood, 'Foliage': leaf}


def fir_douglas():
    """Douglas fir: dead straight, its bark in deep furrows, bare for fourteen
    metres, then a ragged crown with gaps in it and a flattened top."""
    rng = random.Random(5210); wood, leaf = Part(3), Part(4); H = 35.
    stem = Stem(H, .22, [(0, .98), (1.5, .85), (8, .72), (14, .6), (22, .42), (29, .22), (34, .08)], 5)
    n = 14; rings = []; flare = [rng.uniform(.85, 1.25) for _ in range(7)]
    for y, r, groove in ((-1.2, 1.3, .84), (0, 1.16, .8), (.9, .95, .83), (3, .85, .84), (8, .735, .86), (14.5, .6, .88)):
        ring = []
        for i in range(n):
            k = r * (1 if i % 2 == 0 else groove) * (1 + (flare[i // 2] - 1) * step(1.6, 0, y) * (i % 2 == 0))
            ring.append(stem.at(max(0, y)) + ahead(TAU * i / n + .03 * math.sin(i * 5)) * k * rng.uniform(.98, 1.02) + UP * (min(y, 0) + rng.uniform(-.35, .35) * step(.5, 3, y)))
        rings.append(ring)
    for y in (22, 29): rings.append([stem.at(y) + ahead(TAU * i / 7) * stem.radius(y) for i in range(7)])
    rings.append([stem.at(H - .5)])
    furrow, ridge, moss_side = (.038, .026, .02), (.29, .215, .162), 4.
    def bark(v, n_, c, own):
        m = stem.at(clamp(v.y, 0, H)); a = math.atan2(v.z - m.z, v.x - m.x) % TAU
        proud = (1 if round(a / TAU * n) % 2 == 0 else 0) if v.y < 15 else .62
        col = times(mix(furrow, ridge, proud), 1 + .16 * own + .2 * patchy(v, 1.6))
        amount = .5 + .5 * math.cos(a - moss_side) + .4 * patchy(v, .8) + .25 * own + .5 * step(.7, 0, v.y) - .35 - step(.5, 4.5, v.y)
        return mix(col, mossy(v, n_, own, .05), step(.15, .5, amount) * .85)
    loft(wood, rings, bark)
    dead = lambda v, n, c, own: times((.17, .13, .1), 1 + .2 * own)
    for y, a, L in ((9.4, 2.7, 1.1), (11.2, .4, 1.6), (12.6, 4.4, 1.3), (13.6, 1.6, 1.9)):
        b = stem.at(y); f = ahead(a)
        tube(wood, [b + f * .3, b + f * (stem.radius(y) + L) + UP * rng.uniform(-.35, .15)], [.1, 0], 3, dead)
    dark, light = (.02, .062, .03), (.07, .172, .07)
    comb = [(.32, .2, -.05), (.45, .11, .0), (.7, .27, -.06)]
    small = [(.48, .3, -.08), (.66, .13, -.01)]
    def reach(t): return 3.95 * min(1, .55 + t * 1.8) * (1 - step(.5, 1.25, t) * .68)
    y = 14.8; turn = .6; gap = 4.4
    while y < 33.4:
        t = (y - 14.8) / 18.6; lift = -.2 + .55 * t; boughs = storey(rng, 5, reach(t), turn, (.55, 1.14), .5)
        # A gap winds up the crown where limbs have come down.
        boughs = [(a, L * (.4 if math.cos(a - gap) > .62 and .1 < t < .8 else 1), h) for a, L, h in boughs]
        shape = lambda q, lift=lift: lift * q - .2 * q * q
        whorl(leaf, rng, stem.at(y), boughs, shape, .07, dark, light, .6, .2, .24, .32, .11 if t < .6 else 0)
        for a, L, h in boughs[::2]:
            if L > 2.6 and t < .6: tube(wood, [stem.at(y), stem.at(y) + ahead(a) * L * .5 + UP * (h + shape(.5) * L - .12)], [.12, .02], 3, dead)
        y += 1.36 - .42 * t; turn += 2.1; gap += .5
    for y, a, L in ((13.9, 3.4, 2.5), (15.6, 5.9, 3.7), (18.3, 1.2, 3.9), (20.9, 3., 3.8), (24.2, .2, 3.6), (27.1, 2.2, 3.0)):
        b = stem.at(y); spray(leaf, rng, b, a, L, comb, [(.45, .13)], lambda q: -.06 * q - .14 * q * q, frond_light(b, L, dark, light, tinted(rng, .15)), 1.15)
    for k in range(3):
        b = stem.at(33.5 + k * .3); spray(leaf, rng, b, 1 + k * 2.2, 1.35, small, [(.45, .2)], lambda q: .75 * q - .1 * q * q, frond_light(b, 1.4, dark, light), 1.3)
    wood.stem = stem; return {'Wood': wood, 'Foliage': leaf}


def cedar_red():
    """Western redcedar: a stringy red-grey trunk fluted down to wide
    buttresses, flat sprays hung from J-shaped limbs, and a dead forked top."""
    rng = random.Random(6120); wood, leaf = Part(5), Part(6); H = 27.
    stem = Stem(H, .45, [(0, 1.5), (1.5, 1.15), (4, .95), (8, .78), (14, .54), (20, .3), (24.5, .15)], 8)
    lobes = [(k * TAU / 8 + rng.uniform(-.13, .13), rng.uniform(.6, 1.12)) for k in range(8)]
    rings = []
    for y, ridge, valley in ((-1.2, 2.75, 1.7), (0, 2.42, 1.36), (.7, 1.85, 1.1), (1.7, 1.36, .94), (3.8, 1.07, .82), (7.5, .86, .72)):
        ring = []
        for i in range(16):
            a, big = lobes[i // 2]
            if i % 2: b, _ = lobes[(i // 2 + 1) % 8]; a = (a + (b if b > a else b + TAU)) / 2; r = valley * rng.uniform(.93, 1.05)
            else: r = valley + (ridge - valley) * big
            ring.append(stem.at(max(0, y)) + ahead(a) * r + UP * (min(y, 0) + rng.uniform(-.1, .1) * (y > 0)))
        rings.append(ring)
    for y in (13, 19): rings.append([stem.at(y) + ahead(TAU * i / 8 + lobes[0][0]) * stem.radius(y) for i in range(8)])
    rings.append([stem.at(24.3) + ahead(TAU * i / 4 + lobes[0][0]) * .17 for i in range(4)])
    deep, high, side = (.085, .042, .028), (.29, .182, .135), .9
    silver = (.36, .32, .275)
    def bark(v, n, c, own):
        m = stem.at(clamp(v.y, 0, H)); r = math.hypot(v.x - m.x, v.z - m.z); a = math.atan2(c.z, c.x)
        proud = clamp((r / max(.05, stem.radius(max(0, v.y))) - .78) / .42)
        col = times(mix(deep, high, .18 + .82 * proud), 1 + .14 * own + .22 * patchy(Vector((v.x * 3, v.y * .3, v.z * 3)), 1))
        amount = .5 + .5 * math.cos(a - side) + .45 * patchy(v, 1.1) + .25 * own + .75 * (1 - proud) * step(3.5, .5, v.y) - .42 - .9 * step(1.2, 5.5, v.y)
        col = mix(col, mossy(v, n, own, .1), step(.2, .55, amount))
        return mix(col, times(silver, 1 + .1 * own), step(19, 24, v.y))
    loft(wood, rings, bark)
    grey = lambda v, n, c, own: times(silver, .92 + .18 * own + .1 * n.y)
    top = stem.at(23.8)
    # The candelabra: the leader died back and side shoots took its place, and died in turn.
    tube(wood, [top, top + Vector((.12, 1.5, .05)), top + Vector((-.05, 3.2, .1))], [.17, .12, 0], 4, grey)
    tube(wood, [top + UP * .3, top + Vector((.75, .95, .2)), top + Vector((.98, 2.35, .3))], [.11, .1, 0], 4, grey)
    tube(wood, [top - UP * .5, top + Vector((-.6, .05, -.35)), top + Vector((-.78, 1.35, -.5))], [.1, .09, 0], 4, grey)
    dark, light = (.045, .092, .024), (.165, .262, .062)
    hang = [(.3, .15, -.16), (.42, .09, -.05), (.62, .2, -.24)]
    twig = lambda v, n, c, own: times((.15, .092, .066), 1 + .15 * own)
    y = 8.; turn = 0.
    while y < 24.:
        t = (y - 8.) / 16; reach = 3.85 * (1 - t) ** .72 + .55; droop = .74 - .26 * t; n = 5 if t < .8 else 4
        jay = lambda q, d=droop: -d * q + d * .78 * q ** 2.4
        boughs = storey(rng, n, reach, turn, (.7, 1.13), .4)
        whorl(leaf, rng, stem.at(y), boughs, jay, .2, dark, light, .8, .1, .25, .36, .12 if t < .6 else 0, 2 if t < .42 else 1)
        for a, L, h in boughs[::2]:
            if t < .4: q = lambda s: stem.at(y) + ahead(a) * (L * s) + UP * (h + jay(s) * L - .1); tube(wood, [q(.05), q(.4), q(.7)], [.14, .1, .03], 3, twig)
        y += 1.52 - .5 * t; turn += 1.95
    # The odd limb hangs out past the rest.
    for y, a, L in ((7.1, .7, 3.4), (9.4, 3.5, 4.0), (12.7, 5.6, 3.8)):
        b = stem.at(y); spray(leaf, rng, b, a, L, hang, [(.45, .1)], lambda q: -.72 * q + .56 * q ** 2.4, frond_light(b, L, dark, light, tinted(rng)), 1.35)
    wood.stem = stem; return {'Wood': wood, 'Foliage': leaf}


def hemlock_western():
    """Western hemlock: slim and feathery, every bough drooping at its tip,
    and the leader nodding over at the very top."""
    rng = random.Random(7130); wood, leaf = Part(7), Part(8); H = 25.
    stem = Stem(H, .4, [(0, .68), (1.5, .55), (6, .46), (12, .33), (18, .19), (23, .06)], 11)
    rings = []; lob = [rng.uniform(.9, 1.35) for _ in range(8)]
    for y, r in ((-1.2, .98), (0, .84), (.6, .64), (2, .53), (6, .46)):
        rings.append([stem.at(max(0, y)) + ahead(TAU * i / 8 + .05 * math.sin(3 * i)) * r * (1 + (lob[i] - 1) * step(1.2, 0, y) * (1 if i % 2 else .3)) * rng.uniform(.96, 1.05) + UP * min(0, y) for i in range(8)])
    for y in (12, 18): rings.append([stem.at(y) + ahead(TAU * i / 5) * stem.radius(y) for i in range(5)])
    rings.append([stem.at(23)])
    def bark(v, n, c, own):
        col = mix((.1, .068, .05), (.235, .168, .125), clamp(.5 + .4 * own + .3 * patchy(Vector((v.x * 3, v.y * .5, v.z * 3)), 1)))
        a = math.atan2(c.z, c.x)
        amount = .5 + .5 * math.cos(a - 5) + .5 * patchy(v, .9) + .25 * own + .6 * step(.8, 0, v.y) - .3 - 1.1 * step(.8, 5, v.y)
        return mix(col, mossy(v, n, own, .1), step(.2, .55, amount))
    loft(wood, rings, bark)
    twig = lambda v, n, c, own: times((.15, .11, .085), 1 + .15 * own)
    for y, a, L in ((3.9, 1.1, .9), (4.9, 3.6, 1.2), (5.6, 5.5, .9)):
        b = stem.at(y); tube(wood, [b + ahead(a) * .2, b + ahead(a) * (.5 + L) - UP * .15], [.07, 0], 3, twig)
        if L > 1: drape(wood, rng, b + ahead(a) * .7, b + ahead(a) * 1.0 - UP * .05, .9, .05)
    dark, light = (.034, .098, .032), (.125, .29, .085)
    feather = [(.36, .17, -.07), (.5, .08, -.02), (.72, .17, -.08)]
    y = 6.9; turn = 0.
    while y < 23.6:
        t = (y - 6.9) / 16; reach = 3.45 * max(0, 1 - t * .96) ** .8 * (.8 + .2 * step(0, .12, t)) + .42; droop = .55 - .12 * t
        arch = lambda q, d=droop: .1 * q - d * q ** 1.8
        boughs = storey(rng, 5 if t < .85 else 4, reach, turn, (.68, 1.16), .3)
        whorl(leaf, rng, stem.at(y), boughs, arch, .1, dark, light, .55, .2, .2, .34, .07 if t < .35 else 0)
        for a, L, h in boughs[::2]:
            if t < .3: tube(wood, [stem.at(y), stem.at(y) + ahead(a) * L * .5 + UP * (h + arch(.5) * L - .1)], [.07, .015], 3, twig)
        y += 1.04 - .34 * t; turn += 2.05
    for y, a, L in ((6.4, 2.6, 2.7), (8.7, 5.2, 3.5), (11.4, 1.1, 3.3), (14.2, 3.7, 2.7)):
        b = stem.at(y); spray(leaf, rng, b, a, L, feather, [(.45, .1)], lambda q: .1 * q - .5 * q ** 1.9, frond_light(b, L, dark, light, tinted(rng)), 1.3)
    nod = stem.at(22.35); col = frond_light(nod, .9, dark, light)
    tube(leaf, [nod, nod + Vector((.05, 1.5, .02)), nod + Vector((.28, 2.45, .1)), nod + Vector((.8, 2.6, .25)), nod + Vector((1.15, 2.05, .35))], [.26, .15, .1, .06, 0], 4, col, .2, rng)
    wood.stem = stem; return {'Wood': wood, 'Foliage': leaf}


def leafpad(part, rng, at, r, teeth, color, tilt=(0, 0), dome=.3, droop=.2):
    """A layer of broad leaves: a ragged star, domed on top and drooping at its
    points. tilt leans it, as (rise per metre along x, along z)."""
    phase = rng.uniform(0, TAU); tips, notches = [], []
    def put(a, d, h): return at + Vector((math.cos(a) * d, h + math.cos(a) * d * tilt[0] + math.sin(a) * d * tilt[1], math.sin(a) * d))
    for i in range(teeth):
        a = phase + TAU * i / teeth
        tips.append(put(a + rng.uniform(-.2, .2), r * rng.uniform(.82, 1.2), -r * droop * rng.uniform(.5, 1.4)))
        notches.append(put(a + TAU / teeth / 2 + rng.uniform(-.12, .12), r * rng.uniform(.52, .72), -r * droop * rng.uniform(-.1, .5)))
    verts = [v for pair in zip(tips, notches) for v in pair] + [put(rng.uniform(0, TAU), r * .15, r * dome)]
    n = 2 * teeth; faces = [(i, (i + 1) % n, n) for i in range(n)]
    faces += [((i - 1) % n, i, i + 1) for i in range(0, n, 2)] + [tuple(range(1, n, 2))]
    part.add(verts, faces, color)

def leaf_light(at, r, dark, light, tint, under=1.08):
    def color(v, n, c, own):
        t = clamp((v - at).length / r)
        col = mix(dark, light, clamp(.18 + .5 * t + .24 * n.y + .16 * own))
        if n.y < -.15: col = times(mix(col, light, .5), under) # lit through from above
        return tuple(a * b for a, b in zip(col, tint))
    return color


def maple_bigleaf():
    """Bigleaf maple, the tree of the Hall of Mosses: a short trunk parting
    into great arching limbs, all sleeved in moss and hung with clubmoss,
    under a wide, bright, open canopy in layers."""
    rng = random.Random(8145); wood, leaf = Part(9), Part(10)
    rings = []; lobes = [rng.uniform(.8, 1.3) for _ in range(10)]
    for y, r, lob in ((-1.2, 1.3, .3), (0, 1.02, .26), (.55, .78, .15), (1.35, .66, .06), (2.2, .56, .06)):
        rings.append([Vector((.06 * y, y, -.03 * y)) + ahead(TAU * i / 10) * r * (1 + lob * (lobes[i] - .75) * (1 if i % 2 == 0 else -.8)) * rng.uniform(.97, 1.04) for i in range(10)])
    rings.append([Vector((.05, 3.0, -.05))])
    bark_dark, bark_light = (.085, .062, .045), (.2, .155, .115)
    def sleeve(v, n, c, own):
        bare = step(.28, .5, patchy(v * 1.1, 1.) - .25 * n.y + .2 * own + .12)
        return mix(mossy(v, n, own, .16), mix(bark_dark, bark_light, clamp(.5 + .4 * own)), bare)
    loft(wood, rings, sleeve)
    dark, light = (.125, .21, .026), (.37, .5, .07)
    def pad(at, r, teeth=5, tilt=(0, 0), droop=.24):
        q = rng.random(); k = rng.uniform(.88, 1.1)
        tint = (k * 1.2, k * 1.04, k * .8) if q < .2 else (k * .82, k * .95, k * 1.05) if q < .36 else (k, k, k)
        leafpad(leaf, rng, at, r, teeth, leaf_light(at, r, dark, light, tint), tilt, .4, droop); placed.append(Vector(at)); leaf.pads.append((Vector(at), r))
    placed, nodes, leaf.pads = [], [], []
    # Each limb: its points from the fork outward, and its thickness.
    limbs = [
        [(.3, 1.1, .1), (1.0, 3.9, .35), (2.0, 5.8, .4), (3.2, 7.1, .9), (4.2, 7.8, 1.1), (5.0, 8.8, 1.0)],
        [(-.12, 1.2, .3), (-.7, 4.1, .9), (-1.2, 6.2, 1.95), (-1.3, 7.8, 3.1), (-1.9, 8.8, 4.1), (-2.0, 10.0, 4.8)],
        [(-.3, 1.1, -.08), (-1.25, 3.7, -.35), (-2.45, 5.3, -.5), (-3.55, 6.4, -1.1), (-4.45, 7.6, -1.2), (-5.0, 9.0, -.9)],
        [(.1, 1.25, -.3), (.5, 4.2, -1.1), (1.05, 6.3, -2.1), (1.8, 7.7, -3.1), (2.0, 9.0, -4.0), (2.6, 10.2, -4.6)],
        [(0, 2.5, 0), (-.15, 5.0, -.1), (.3, 7.9, -.25), (-.05, 10.5, .25), (.45, 12.7, .35), (.3, 14.2, .1)],
    ]
    wood.limbs = limbs
    for k, limb in enumerate(limbs):
        pts = [Vector(q) for q in limb]; r0 = .43 if k < 4 else .4
        tube(wood, pts, [r0 * .98, r0 * .92, r0 * .74, r0 * .54, r0 * .33, 0], 5, sleeve, .16, rng)
        a0 = math.atan2(pts[4].z - pts[1].z, pts[4].x - pts[1].x); nodes += [*pts[2:5], pts[4].lerp(pts[5], .7)]
        # Clubmoss hangs in beards all along beneath.
        for t in (1.25, 1.75, 2.25, 2.7, 3.2, 3.75) if k < 4 else (1.8, 2.6):
            i = int(t); q = pts[i].lerp(pts[i + 1], t - i); f = (pts[i + 1] - pts[i]).normalized(); r = r0 * (.9 - .14 * t)
            w = rng.uniform(.22, .48); q = q - UP * r * .55 + f.cross(UP).normalized() * rng.uniform(-.5, .5) * r
            drape(wood, rng, q - f * w, q + f * w, rng.uniform(.75, 1.75), .08)
        # Branches off the limb, by turns to each side, each ending in leaves.
        for i, sign, length, rise in ((2, 1, 2.1, .55), (3, -1, 2.0, .7), (4, 1, 1.4, .5)):
            if k == 4: sign = sign * 2.2 + i
            a = a0 + sign * rng.uniform(.8, 1.15) + (rng.uniform(-.3, .3)); L = length * rng.uniform(.85, 1.15); b = pts[i]
            mid = b + ahead(a) * L * .5 + UP * L * rise * .35; tip = b + ahead(a) * L * .95 + UP * L * rise
            tube(wood, [b, mid, tip], [r0 * (.46 - .06 * i) + .05, .09, 0], 4, sleeve); nodes += [mid, mid.lerp(tip, .75)]
            if i < 4: drape(wood, rng, b.lerp(mid, .4), mid.lerp(tip, .15), rng.uniform(.6, 1.2), .07)
            out = Vector((tip.x, 0, tip.z)); out = out.normalized() if out.length > .1 else out
            pad(tip - UP * .15, rng.uniform(1.45, 1.8), 5, (-out.x * .16, -out.z * .16))
            if i > 2:
                q = mid.lerp(tip, .4) + Vector((rng.uniform(-.5, .5), .75, rng.uniform(-.5, .5)))
                tube(wood, [mid.lerp(tip, .1), q + UP * .25], [.07, 0], 3, sleeve); pad(q, rng.uniform(1.15, 1.45), 4)
        out = Vector((pts[5].x, 0, pts[5].z)).normalized()
        pad(pts[5] - UP * .3, rng.uniform(1.5, 1.8), 5, (-out.x * .2, -out.z * .2))
        pad(pts[4].lerp(pts[5], .2) + UP * .95, rng.uniform(1.4, 1.7), 5)
    # More on twigs of their own, wherever the dome of the crown is still thin.
    for k in range(11):
        best = None
        for _ in range(80):
            a = rng.uniform(0, TAU); d = 5.1 * math.sqrt(rng.random()); q = ahead(a) * d + UP * (14.6 - 6.8 * (d / 5.1) ** 2 - rng.uniform(0, 1.6))
            room = min((q - o).length for o in placed)
            if best is None or room > best[0]: best = (room, q)
        q = best[1]; b = min(nodes, key=lambda o: math.hypot(o.x - q.x, o.z - q.z) + 1.7 * abs(q.y - .7 - o.y)); d = math.hypot(q.x, q.z) / 5.1
        tube(wood, [b, q + UP * .3], [.09, 0], 3, sleeve); nodes.append(b.lerp(q + UP * .3, .6))
        pad(q, rng.uniform(1.4, 1.75), 5, (-ahead(math.atan2(q.z, q.x)).x * .4 * d, -ahead(math.atan2(q.z, q.x)).z * .4 * d))
    fernlet(wood, rng, Vector((.52, 2.72, .36)), .95, 4, 1., 2.6)
    return {'Wood': wood, 'Foliage': leaf}


def snag_mossy():
    """A dead tree broken off at twelve metres: bark falling from silver wood,
    stubs, and moss and ferns wherever there is a ledge."""
    rng = random.Random(9151); wood = Part(11); stem = Stem(12, .35, [(0, .85), (1.5, .7), (6, .58), (12, .44)], 2)
    lob = [rng.uniform(.85, 1.35) for _ in range(9)]; rings = []
    for y, r in ((-1.2, 1.25), (0, 1.08), (.7, .82), (2.2, .68), (5.2, .6), (8.6, .52)):
        rings.append([stem.at(max(0, y)) + ahead(TAU * i / 9) * r * (1 + (lob[i] - 1) * step(1.4, 0, y)) * rng.uniform(.93, 1.07) + UP * min(0, y) for i in range(9)])
    heights = [10.5, 9.5, 12.05, 10.1, 11.2, 9.3, 10.4, 9.1, 11.5]
    rings.append([stem.at(h) + ahead(TAU * i / 9) * .45 * rng.uniform(.88, 1.05) for i, h in enumerate(heights)])
    rings.append([stem.at(9.1)])
    silver, brown, rot = (.36, .325, .275), (.12, .082, .058), (.17, .095, .05)
    def dead(v, n, c, own):
        a = math.atan2(c.z, c.x); clad = patchy(Vector((c.x * 1.4, c.y * .42, c.z * 1.4)), 1.) + .55 * step(6, 0, c.y) - .22
        col = times(silver, .86 + .16 * own + .12 * patchy(Vector((v.x * 4, v.y * .4, v.z * 4)), 1)) if clad < .05 else times(brown, 1 + .25 * own)
        if c.y > 9 and n.y > .15: col = times(rot, 1 + .2 * own)
        amount = .5 + .5 * math.cos(a - 3.6) + .55 * patchy(v, 1.2) + .3 * own + .5 * step(.9, 0, v.y) - .25 - .85 * step(1.5, 7, v.y)
        return mix(col, mossy(v, n, own, .1), step(.2, .5, amount))
    loft(wood, rings, dead)
    stub = lambda v, n, c, own: mix(times(silver, .85 + .15 * own), mossy(v, n, own, .15), step(.15, .6, n.y + .3 * own))
    for y, a, L, r in ((4.4, .9, 1.1, .13), (6.3, 3.9, 1.5, .15), (7.7, 5.7, .8, .12), (8.7, 2.3, 1.2, .11)):
        b = stem.at(y); f = ahead(a); R = stem.radius(y)
        tube(wood, [b + f * R * .5, b + f * (R + L * .5) + UP * .12, b + f * (R + L) + UP * rng.uniform(-.1, .45)], [r, r * .7, 0], 4, stub)
        if L > 1: drape(wood, rng, b + f * (R + .15), b + f * (R + .42) + UP * .06, rng.uniform(.6, .95), .05)
    plate = lambda v, n, c, own: times(brown, 1.15 + .25 * own + .3 * n.y)
    for y, a, w, h in ((3.4, 1.5, .34, 1.1), (6.9, .4, .3, .95), (5.3, 4.9, .3, .8)): cushion(wood, rng, stem.at(y) + ahead(a) * stem.radius(y) * 1.02, ahead(a), w, h, .09, plate, 5)
    moss = lambda v, n, c, own: mossy(v, n, own, .2)
    shelf = lambda v, n, c, own: times((.4, .27, .15), .8 + .35 * n.y + .1 * own)
    for y, a in ((2.4, 5.6), (2.95, 5.85)):
        b = stem.at(y) + ahead(a) * stem.radius(y) * .9; f, s = ahead(a), beside(a)
        wood.add([b - s * .2, b + s * .2, b + f * .34 + UP * .02, b - UP * .16], [(0, 1, 2), (0, 2, 3), (1, 3, 2), (0, 3, 1)], shelf)
    for y, a, k in ((1.5, 3.6, 4), (6.45, 3.9, 4), (9.35, 4.7, 4)):
        b = stem.at(y) + ahead(a) * stem.radius(y) * (.95 if y < 9 else .4)
        cushion(wood, rng, b, ahead(a, .5), .4, .34, .16, moss, 5); fernlet(wood, rng, b + ahead(a) * .08, .8, k, a - 1.5, 3.4)
    wood.stem = stem; return {'Wood': wood}


# --- Young trees, which break ---------------------------------------------------

YOUNG_MOSS_DARK, YOUNG_MOSS = (.105, .088, .022), (.215, .2, .036)
def young_bark(low, high):
    # Its red is never less than its green: that is how the game tells the
    # wood of a one-mesh tree from its leaves (nature-models.mjs, treeSections).
    return lambda v, n, c, own: mix(mix(low, high, .5 + .4 * own), mix(YOUNG_MOSS_DARK, YOUNG_MOSS, clamp(.45 + .4 * n.y + .2 * own)), step(-.25, .25, n.y * .5 + .5 * patchy(v, .5) + .25 * own))

def maple_vine():
    """Vine maple: thin mossy stems that arch out from one foot under flat,
    open layers of small leaves, a few of them already turned."""
    rng = random.Random(9310); tree = Part(12, 0.)
    bark = young_bark((.1, .07, .045), (.2, .15, .1))
    dark, light = (.13, .215, .024), (.34, .47, .062)
    def leaves(at, r, tilt, teeth=3, turned=False):
        k = rng.uniform(.86, 1.12)
        if turned: col = lambda v, n, c, own: times((.62, .19 + .1 * own, .025), (.8 + .3 * clamp((v - at).length / r)) * k)
        else: col = leaf_light(at, r, dark, light, (k * 1.15, k * 1.03, k * .8) if rng.random() < .3 else (k, k, k))
        leafpad(tree, rng, at, r, teeth, col, tilt, .13, .16)
    stems = [
        [(.05, 0, .05), (.5, 1.35, .2), (1.1, 2.65, .35), (1.7, 3.4, .3)],
        [(-.05, 0, .06), (-.3, 1.5, .5), (-.75, 2.75, 1.05), (-1.1, 3.55, 1.7)],
        [(-.04, 0, -.05), (-.55, 1.25, -.35), (-1.25, 2.25, -.65), (-1.85, 2.75, -.75)],
        [(.06, 0, -.05), (.25, 1.8, -.36), (.5, 3.35, -.75), (.55, 4.55, -1.05)],
    ]
    turned = {4, 11, 18}; count = 0
    for k, stem in enumerate(stems):
        pts = [Vector(q) for q in stem]; r = .085 if k else .1
        low = pts[1].lerp(pts[2], .3)
        # In two lengths, so that a broken stem comes apart.
        tube(tree, [pts[0], pts[1], low], [r * 1.35, r, r * .82], 4, bark)
        tube(tree, [low - (pts[2] - pts[1]) * .05, pts[2], pts[3]], [r * .78, r * .55, 0], 4, bark)
        a0 = math.atan2(pts[3].z, pts[3].x)
        spots = [(pts[3] - UP * .07, .72, 0)]
        for i, t, sign, L in ((1, .75, 1, .95), (2, .15, -1, 1.0), (2, .55, 1, .75)):
            b = pts[i].lerp(pts[i + 1], t); a = a0 + sign * rng.uniform(.8, 1.3); tip = b + ahead(a) * L * rng.uniform(.85, 1.1) + UP * L * rng.uniform(.18, .42)
            tube(tree, [b, tip], [.035, 0], 3, bark)
            spots.append((tip - UP * .06, rng.uniform(.56, .72), a))
            if L > .8 and (k, t) != (2, .15): spots.append((b.lerp(tip, .5) + Vector((0, .03, 0)) + beside(a) * rng.uniform(-.12, .12), rng.uniform(.42, .52), a))
        for at, size, a in spots:
            out = Vector((at.x, 0, at.z)).normalized()
            leaves(at, size, (-out.x * rng.uniform(.05, .3), -out.z * rng.uniform(.05, .3)), 4 if size > .6 else 3, count in turned); count += 1
    return {'Wood': tree}

def hemlock_young():
    """A young hemlock, soft and full nearly to the ground."""
    rng = random.Random(9420); tree = Part(13, 0.); H = 5.5
    bark = young_bark((.1, .068, .046), (.19, .135, .095))
    stem = Stem(H, .14, [(0, .13), (2, .085), (4, .045), (5.2, .012)], 4)
    # Three separate lengths of trunk: the game breaks the tree where they part.
    for y0, y1 in ((0, 1.75), (1.72, 3.4), (3.37, 4.9)):
        k = 1.35 if y0 == 0 else .97
        tube(tree, [stem.at(y0), stem.at(y1)], [stem.radius(y0) * k, stem.radius(y1)], 4, bark)
    dark, light = (.05, .135, .034), (.17, .36, .085)
    for k in range(9):
        t = k / 8; y = .88 + 3.92 * (t * (1.18 - .18 * t)); reach = 1.5 * (1 - t) ** .8 + .26
        whorl(tree, rng, stem.at(y), storey(rng, 5, reach, 2.2 * k, (.7, 1.13), .13), lambda q: .1 * q - .5 * q ** 1.7, .1, dark, light, .36 - .1 * t, .04, .23, .36)
    nod = stem.at(4.55)
    tube(tree, [nod, nod + Vector((.02, .6, 0)), nod + Vector((.1, .92, .04)), nod + Vector((.3, .88, .1))], [.07, .04, .026, 0], 3, frond_light(nod, .4, dark, light))
    return {'Wood': tree}


# --- The forest floor -------------------------------------------------------------

def seedling(part, rng, at, h):
    """A hemlock seedling: two soft tiers of green."""
    k = rng.uniform(.88, 1.15); a0 = rng.uniform(0, TAU); lean = Vector((rng.uniform(-.16, .16), 0, rng.uniform(-.16, .16))) * h
    for y0, y1, r in ((.1, .74, .34), (.42, 1., .23)):
        ring = [at + UP * h * (y0 + rng.uniform(-.09, .09)) + ahead(a0 + TAU * i / 4 + rng.uniform(-.3, .3)) * r * h * rng.uniform(.6, 1.3) for i in range(4)]
        part.add(ring + [at + lean * y1 + UP * h * y1], [(0, 1, 2, 3), (0, 1, 4), (1, 2, 4), (2, 3, 4), (3, 0, 4)], lambda v, n, c, own: times(mix((.05, .125, .035), (.15, .31, .08), clamp(.75 - .6 * (v.y - at.y) / h + .3 * n.y + .15 * own)), k))
        a0 += .8

def log_nurse():
    """A nurse log: a fallen trunk sunk in the ground under thick moss, with a
    row of hemlock seedlings and ferns growing out of it."""
    rng = random.Random(9530); log = Part(14); n = 9; C = .25
    def line(z): return Vector((.16 * math.sin(z * .5 + .6), C + .05 * math.sin(z * .8), z))
    rows = [(-4.75, .7), (-2.6, .75), (-.4, .76), (1.9, .75), (3.7, .8), (5.05, .92)]
    shape = [[r * rng.uniform(.93, 1.06) for _ in range(n)] for _, r in rows]
    def skin(k, i, extra=0.):
        z, _ = rows[k]; a = math.pi / 2 + TAU * i / n; r = shape[k][i % n] + extra
        return line(z) + Vector((math.cos(a) * r, math.sin(a) * r, 0))
    # The broken end: long splinters round a rotted hollow.
    jag = [.1, .62, .0, .5, .15, .3, .12, .66, .3]
    rings = [[line(-4.35) - UP * .1]]
    ring = [skin(0, i) for i in range(n)]
    for i, q in enumerate(ring): q.z = -4.86 - jag[i]; q.x *= .96
    rings.append(ring)
    rings += [[skin(k, i) for i in range(n)] for k in range(1, len(rows))]
    low, high, heart = (.09, .058, .04), (.235, .165, .115), (.33, .17, .085)
    def bark(v, nn, c, own):
        if nn.z < -.45: return times(heart, 1 + .22 * own - .55 * step(-4.9, -4.4, v.z))
        col = mix(low, high, clamp(.45 + .35 * own + .3 * patchy(Vector((v.x * 3, v.y * 3, v.z * .4)), 1)))
        return mix(col, mossy(v, nn, own, .05), step(.1, .55, nn.y * .75 + .45 * patchy(v, .8) + .2 * own))
    loft(log, rings, bark)
    # Moss: a thick quilt over the top, its hem hanging down each side.
    verts, faces = [], []; m = 7
    for k in range(m):
        z = -4.75 + k * 9.55 / (m - 1); r = .75 + .12 * step(3, 5, z)
        hem = [rng.uniform(.8, 1.75), rng.uniform(.8, 1.75)]
        for a, out in ((-hem[0], -.05), (-.5, .1), (.45, .12), (hem[1], -.05)):
            a += math.pi / 2 - .02; q = r + out + rng.uniform(-.02, .04)
            verts.append(line(z) + Vector((-math.cos(a) * q, math.sin(a) * q, rng.uniform(-.22, .22))))
    for k in range(m - 1):
        for i in range(3): faces.append((k * 4 + i, k * 4 + i + 1, k * 4 + 5 + i, k * 4 + 4 + i))
        faces.append((k * 4 + 3, k * 4, k * 4 + 4, k * 4 + 7))
    faces += [(0, 1, 2, 3), tuple(4 * (m - 1) + i for i in (0, 1, 2, 3))]
    log.add(verts, faces, lambda v, nn, c, own: mossy(v, nn, own, .14))
    # The root plate, torn up on edge: a clod of earth and the roots about it.
    clod = [Vector((.1 + math.cos(TAU * i / 8) * r, C + .1 + math.sin(TAU * i / 8) * r, 5.05 + rng.uniform(-.08, .12))) for i, r in enumerate((1.0, .86, 1.08, .9, .98, .8, .76, .9))]
    def earth(v, nn, c, own):
        if nn.y > .35: return mix(times((.18, .12, .08), 1 + .15 * own), mossy(v, nn, own, .1), .8)
        return times((.17, .108, .07), .78 + .22 * own + .5 * clamp((v - Vector((.1, C, 5.1))).length / 1.4))
    log.add(clod + [line(4.55), Vector((.12, C + .1, 5.42))], [(i, (i + 1) % 8, 8) for i in range(8)] + [(i, (i + 1) % 8, 9) for i in range(8)], earth)
    for a, L in ((.25, 1.45), (1.05, 1.62), (1.75, 1.35), (2.45, 1.7), (3.2, 1.4), (4.1, .95), (5.4, 1.0)):
        f = Vector((math.cos(a), math.sin(a), 0)); s = Vector((-math.sin(a), math.cos(a), 0)); b = Vector((.1, C + .1, 5.08)); q = rng.uniform(-.3, .3)
        tube(log, [b + f * .35, b + f * L * .68 + s * q * .4 + Vector((0, 0, rng.uniform(.0, .2))), b + f * L + s * q + Vector((0, 0, rng.uniform(-.25, .36)))], [.24, .13, 0], 3, earth)
    for z, h in ((-3.7, .72), (-2.95, .5), (-1.7, .95), (-.95, .6), (.35, .82), (1.9, .55), (2.6, 1.05)):
        seedling(log, rng, line(z) + UP * .66 + Vector((rng.uniform(-.14, .14), 0, 0)), h)
    for z, x, size, k in ((-4.2, .2, .62, 4), (-.2, -.42, .72, 4), (1.2, .45, .75, 4), (3.7, -.25, .8, 5)):
        fernlet(log, rng, line(z) + Vector((x, .52 + .16 * (abs(x) < .3), 0)), size, k, rng.uniform(0, 1))
    return {'Wood': log}


def stump_mossy():
    """The stump of an old cedar, rotted to a jagged rim, with a huckleberry
    and ferns growing from the top of it."""
    rng = random.Random(9640); stump = Part(15); n = 12; lob = [rng.uniform(.85, 1.3) for _ in range(n)]; rings = []
    for y, r, flare in ((-1.2, 1.8, .16), (0, 1.62, .15), (.55, 1.44, .1), (1.35, 1.32, .06)):
        rings.append([ahead(TAU * i / n) * r * (1 + flare * (1 if i % 2 == 0 else -1) * lob[i]) + UP * (y + rng.uniform(-.06, .06) * (y > 0)) for i in range(n)])
    rim = [1.78, 1.6, 1.74, 1.56, 1.76, 1.62, 1.9, 2.3, 2.06, 2.24, 1.72, 1.92] # one side still stands
    rings.append([ahead(TAU * i / n) * 1.2 * rng.uniform(.95, 1.06) + UP * rim[i] for i in range(n)])
    rings.append([ahead(TAU * i / 6) * .85 + UP * rng.uniform(1.32, 1.5) for i in range(6)])
    rings.append([Vector((.05, 1.5, 0))])
    low, high, rot = (.085, .048, .034), (.27, .175, .13), (.2, .095, .045)
    def bark(v, nn, c, own):
        r = math.hypot(c.x, c.z); a = math.atan2(c.z, c.x)
        if c.y > 1.3 and (nn.y > .7 or nn.x * c.x + nn.z * c.z < 0): return mix(times(rot, 1 + .25 * own), mossy(v, nn, own, .05), step(.55, .9, nn.y + .2 * own))
        proud = round(math.atan2(v.z, v.x) % TAU / TAU * n) % 2 == 0
        col = times(mix(low, high, .85 if proud else .12), 1 + .2 * own + .25 * patchy(v, .7))
        amount = .5 + .5 * math.cos(a - 1.2) + .6 * patchy(v, .8) + .3 * own + .5 * step(.6, 0, v.y) + .35 * step(1.5, 2.1, v.y) - .3
        return mix(col, mossy(v, nn, own, .1), step(.25, .55, amount))
    loft(stump, rings, bark)
    moss = lambda v, nn, c, own: mossy(v, nn, own, .2)
    for a, y, w, h in ((1.1, 1.58, .5, .32), (2.7, 1.56, .42, .3), (5.4, 1.64, .46, .3), (.2, .75, .4, .42)): cushion(stump, rng, ahead(a) * (1.16 if y > 1 else 1.4) + UP * y, ahead(a, .7), w, h, .16, moss, 5)
    # The huckleberry: thin red-brown stems and small bright leaves.
    foot = Vector((-.15, 1.45, .1)); twig = lambda v, nn, c, own: times((.16, .085, .05), 1 + .2 * own)
    for a, h, out in ((.4, 1.3, .62), (2.5, 1.5, .5), (4.5, 1.05, .72)):
        tip = foot + ahead(a) * out + UP * h; tube(stump, [foot + ahead(a) * .05, tip], [.05, 0], 3, twig)
        for t, turn, size in ((.62, 1.4, .36), (.97, -.6, .44)):
            q = foot.lerp(tip, t) + ahead(a + turn) * .16
            leafpad(stump, rng, q, size * rng.uniform(.9, 1.12), 3, leaf_light(q, size, (.075, .15, .026), (.21, .34, .062), tinted(rng)), (rng.uniform(-.5, .5), rng.uniform(-.5, .5)), .35, .25)
    q = foot + UP * .75; leafpad(stump, rng, q, .5, 4, leaf_light(q, .5, (.075, .15, .026), (.21, .34, .062), (1, 1, 1)), (.2, -.15), .4, .3)
    for a, d, size, k in ((5.5, .72, .8, 5), (1.5, .85, .7, 4)): fernlet(stump, rng, ahead(a) * d + UP * 1.34, size, k, rng.uniform(0, 1))
    fernlet(stump, rng, ahead(3.7) * 1.34 + UP * .06, .75, 4, 3.7 - 1.4, 3.4)
    return {'Wood': stump}


def boulder_mossy():
    """A dark basalt boulder in a cap of moss that runs down its cracks."""
    rng = random.Random(9750); rock = Part(16); n = 10
    angles = [TAU * i / n + rng.uniform(-.12, .12) for i in range(n)]; wob = [rng.uniform(.9, 1.1) for _ in range(n)]
    levels = [(-.5, .78), (.0, .97), (.58, 1.0), (1.08, .86), (1.34, .46)]
    def at(k, i, extra=0.):
        y, r = levels[k]; j = wob[i % n] * (1 + .05 * math.sin(k * 2.1 + i * 1.7)); a = angles[i % n]
        return Vector((math.cos(a) * (1.08 * r * j + extra) + .06 * k - .1, y + .09 * math.sin(i * 2.3 + k), math.sin(a) * (.92 * r * j + extra)))
    rings = [[at(k, i) for i in range(n)] for k in range(len(levels))] + [[Vector((.1, 1.36, .03))]]
    low, high = (.05, .056, .058), (.165, .172, .168)
    cracks = {1: .1, 3: -.35, 7: .15, 9: .35} # which sides moss runs down, and to what height
    def basalt(v, nn, c, own):
        i = min(range(n), key=lambda i: abs((math.atan2(v.z / .92, (v.x + .05) / 1.08) - angles[i] + math.pi) % TAU - math.pi))
        stone = mix(low, high, clamp(.42 + .4 * own + .28 * nn.y + .3 * patchy(v, .6)))
        return mix(stone, mossy(v, nn, own, .05), step(cracks[i] - .1, cracks[i] + .35, v.y)) if i in cracks else stone
    loft(rock, rings, basalt)
    # The cap follows the stone a little proud of it; its hem is long over the cracks.
    hem = [.5, 1.3, .62, 1.62, .4, 1.05, .55, 1.5, .45, .95]; skirt, brow = [], []
    for i in range(n):
        t = hem[i]; a, b = at(3, i), at(2, i); q = a.lerp(b, t) if t < 1 else b.lerp(at(1, i), t - 1)
        skirt.append(q - Vector((q.x, 0, q.z)).normalized() * .025)
        brow.append(at(3, i, .02 + .03 * (i % 3)) + UP * .06)
    crown = [at(4, 2 * i, .14) + UP * (.2 + .06 * math.sin(i * 2.6)) for i in range(5)]
    verts = [Vector((.05, .8, 0))] + skirt + brow + crown + [Vector((.16, 1.7, .04))]
    faces = [(0, 1 + i, 1 + (i + 1) % n) for i in range(n)] + bridge(n, n, 1, 1 + n) + bridge(n, 5, 1 + n, 1 + 2 * n) + bridge(5, 1, 1 + 2 * n, 6 + 2 * n)
    rock.add(verts, faces, lambda v, nn, c, own: mossy(v, nn, own, .1))
    for i, k in ((4, 1), (8, 1)): cushion(rock, rng, at(k, i) + UP * .1, ahead(angles[i], .4), .3, .24, .1, lambda v, nn, c, own: mossy(v, nn, own, .1), 5)
    for i, w, h in ((3, .27, .44), (7, .24, .36)): cushion(rock, rng, at(2, i).lerp(at(1, i), .3) - ahead(angles[i]) * .03, ahead(angles[i], .02), w, h, .06, lambda v, nn, c, own: mossy(v, nn, own, .1), 5)
    fernlet(rock, rng, Vector((.52, -.08, .66)), .78, 5, .2, 2.4)
    return {'Stone': rock}


def fern_clump():
    """A sword fern: thirteen long fronds arching out of one crown, a few old
    brown ones lying beneath. Its fronds are single sheets."""
    rng = random.Random(9860); fern = Part(17)
    dark, light = (.03, .082, .02), (.135, .275, .048); old, older = (.14, .075, .03), (.3, .18, .075)
    for i in range(13):
        brown = i in (3, 9); a = i * TAU * .381966 + rng.uniform(-.18, .18); upright = (i % 3) / 2
        out = (.98 - .3 * upright) * rng.uniform(.92, 1.06); high = (.42 + .47 * upright) * rng.uniform(.93, 1.05)
        if brown: out, high = 1., .17
        f, s = ahead(a), beside(a); twist = rng.uniform(-.25, .25); foot = f * .07
        def rib(t): return foot + f * (out * (t * (.5 + .5 * t))) + s * (twist * t * t * .5) + UP * (high * math.sin(t * 2.62) + .02)
        ts = [.2, .36, .51, .65, .78, .9, 1.]; widths = [.1, .135, .14, .12, .092, .055]; verts = [rib(t) for t in ts]; faces = []
        for k in range(6):
            w = widths[k] * (.85 if brown else 1.05); mid = rib(min(1, ts[k] * .3 + ts[k + 1] * .7))
            for sign in (1, -1):
                verts.append(mid + s * sign * w * rng.uniform(.88, 1.12) + f * .045 - UP * w * .4); faces.append((k, k + 1, len(verts) - 1))
        q = len(verts); verts += [foot * .5 + s * .025 - UP * .12, foot * .5 - s * .025 - UP * .12]; faces.append((q, q + 1, 0)) # the bare stalk
        k = rng.uniform(.88, 1.14); lo, hi = (old, older) if brown else (dark, light)
        fern.add(verts, faces, lambda v, n, c, own: times(mix(lo, hi, clamp(math.hypot(v.x, v.z) * .8 + .1 * own + .1 * (v.y > .5))), k), up=True)
    return {'Foliage': fern}


# --- The great trees from afar ----------------------------------------------------

# From about 170 m out each great tree gives way to one of these in plain
# sight, so they are shaped from the full model itself: storeys of its crown
# drawn in as a dozen, each of three drooping boughs that reach as far as the
# longest there. FAR holds what was measured by comparing the two from
# the side (row by row of the outline, and the colour of a render): how much
# of the boughs' reach each storey takes.

def far_trunk(part, stem, feet, top, colors, n=4, turn=.4):
    """An open trunk: feet is its radius at the ground, colors go up it."""
    rows = [(-1.2, feet * 1.05), (1.4, stem.radius(1.4) * 1.1), (top, stem.radius(top) * 1.1)]; verts = []
    for y, r in rows: verts += [stem.at(max(0, y)) + ahead(turn + TAU * i / n) * r + UP * min(0, y) for i in range(n)]
    faces = [(k * n + i, k * n + (i + 1) % n, (k + 1) * n + (i + 1) % n, (k + 1) * n + i) for k in range(2) for i in range(n)]
    part.add(verts, faces, lambda v, nn, c, own: times(colors[0 if v.y < .5 else 1 if v.y < 3 else 2], 1 + .1 * own), away=stem)

def far_crown(part, leaf, stem, y0, y1, shares, rise, dark, light, seed, tip):
    """Storeys of the crown from y0 up to y1, one for each of shares: three
    drooping boughs and the underside between them, reaching out where the
    longest boughs of leaf do, to that share of their length."""
    rng = random.Random(seed); n = len(shares); gap = (y1 - y0) / (n - 1)
    out = [(math.hypot(v.x - m.x, v.z - m.z), math.atan2(v.z - m.z, v.x - m.x), v.y) for v in leaf.corners for m in (stem.at(v.y),)]
    for k, share in enumerate(shares):
        y = y0 + gap * k; band = [q for q in out if abs(q[2] - y) < gap * .8]; rim = []; turn = 2.399 * k
        for j in range(3):
            a = turn + TAU * j / 3
            near = sorted(((r, off, h) for r, b, h in band for off in ((b - a + math.pi) % TAU - math.pi,) if abs(off) < TAU / 7), reverse=True) or [(.5, 0, y)]
            near = near[len(near) // 25:][:max(1, len(near) // 9)]; r, off, h = (sum(q[i] for q in near) / len(near) for i in range(3))
            r *= share; rim.append(stem.at(h) + ahead(a + off) * r + UP * rng.uniform(-.1, .1) * gap)
        top = tip if k == n - 1 else stem.at(min(y + gap * rise, tip.y)); tone = rng.uniform(.9, 1.1)
        def color(v, nn, c, own):
            t = clamp(math.hypot(v.x - stem.at(v.y).x, v.z - stem.at(v.y).z) / 2.8)
            return times(mix(dark, light, clamp(.05 + .75 * t + .4 * own)), .7 if nn.y < 0 else tone)
        part.add(rim + [top], [(0, 1, 3), (1, 2, 3), (2, 0, 3), (0, 1, 2)], color)

def spike(part, a, b, r, color, n=3):
    """A limb as an open cone from a to its tip, b."""
    a, b = Vector(a), Vector(b); f = (b - a).normalized(); u = f.cross(UP if abs(f.y) < .9 else Vector((1, 0, 0))).normalized(); w = f.cross(u)
    part.add([a + u * math.cos(TAU * i / n) * r + w * math.sin(TAU * i / n) * r for i in range(n)] + [b], [(i, (i + 1) % n, n) for i in range(n)], color, away=(a, b))

# The lowest and highest storey, how many storeys up each runs, and their shares.
FAR = {
    'Spruce_Sitka': (8.8, 28.4, 2.2, [0.96, 0.99, 0.88, 1.26, 0.9, 1.09, 1.04, 0.9, 0.86, 0.88, 0.78, 0.63, 0.63]),
    'Fir_Douglas': (14.8, 33.6, 2.2, [1.1, 0.79, 1.07, 1.11, 0.85, 0.85, 0.99, 0.71, 0.65, 0.61, 0.78, 0.3, 1.0]),
    'Cedar_Red': (5.7, 23.4, 2.2, [1.1, 1.28, 1.28, 1.28, 1.28, 1.25, 0.95, 0.9, 0.97, 1.02, 0.3, 1.07]),
    'Maple_Bigleaf': (14, .83, .46), # how many layers of leaves, their size and how domed
    'Hemlock_Western': (6.4, 23.2, 2.2, [1.1, 1.06, 1.25, 0.77, 0.96, 0.95, 0.78, 0.81, 0.88, 0.86, 0.88, 0.67, 0.65]),
}
FULL = {} # each great tree's parts, once made: its far version is shaped from them
def full(name):
    if name not in FULL: FULL[name] = ASSETS[name][0]()
    return FULL[name]

def spruce_sitka_far():
    parts = full('Spruce_Sitka'); wood, leaf = Part(21), Part(22); stem = parts['Wood'].stem; y0, y1, rise, shares = FAR['Spruce_Sitka']
    far_trunk(wood, stem, 1.7, 14, ((.155, .2, .052), (.19, .205, .075), (.2, .18, .135)))
    far_crown(leaf, parts['Foliage'], stem, y0, y1, shares, rise, (.027, .061, .049), (.055, .117, .092), 41, tip=stem.at(31.))
    return {'Wood': wood, 'Foliage': leaf}

def fir_douglas_far():
    parts = full('Fir_Douglas'); wood, leaf = Part(23), Part(24); stem = parts['Wood'].stem; y0, y1, rise, shares = FAR['Fir_Douglas']
    far_trunk(wood, stem, 1.05, 21, ((.15, .148, .067), (.193, .154, .103), (.21, .162, .112)))
    far_crown(leaf, parts['Foliage'], stem, y0, y1, shares, rise, (.0245, .0585, .027), (.051, .11, .048), 42, tip=stem.at(34.9))
    return {'Wood': wood, 'Foliage': leaf}

def cedar_red_far():
    parts = full('Cedar_Red'); wood, leaf = Part(25), Part(26); stem = parts['Wood'].stem; y0, y1, rise, shares = FAR['Cedar_Red']
    far_trunk(wood, stem, 2.4, 11, ((.21, .178, .074), (.237, .178, .098), (.237, .155, .11)))
    top = stem.at(23.6); grey = lambda v, n, c, own: times((.36, .32, .275), 1 + .1 * own)
    spike(wood, top, top + Vector((-.05, 3.4, .1)), .2, grey); spike(wood, top + Vector((.2, .3, 0)), top + Vector((.98, 2.55, .3)), .18, grey)
    far_crown(leaf, parts['Foliage'], stem, y0, y1, shares, rise, (.058, .102, .0265), (.112, .179, .044), 43, tip=stem.at(24.9))
    return {'Wood': wood, 'Foliage': leaf}

def hemlock_western_far():
    parts = full('Hemlock_Western'); wood, leaf = Part(27), Part(28); stem = parts['Wood'].stem; y0, y1, rise, shares = FAR['Hemlock_Western']
    far_trunk(wood, stem, .85, 12, ((.118, .135, .038), (.147, .14, .066), (.162, .133, .083)))
    far_crown(leaf, parts['Foliage'], stem, y0, y1, shares, rise, (.045, .118, .037), (.092, .22, .066), 44, tip=stem.at(24.8) + Vector((.4, 0, .1)))
    return {'Wood': wood, 'Foliage': leaf}

def maple_bigleaf_far():
    parts = full('Maple_Bigleaf'); wood, leaf = Part(29), Part(30); rng = random.Random(45); count, size, tall = FAR['Maple_Bigleaf']
    moss = lambda v, n, c, own: times(mix((.13, .155, .043), (.2, .25, .053), clamp(.5 + .5 * n.y + .3 * own)), 1.)
    a, b = Vector((0, -1.2, 0)), Vector((.05, 2.2, 0))
    wood.add([a + ahead(.4 + TAU * i / 4) * 1.35 for i in range(4)] + [b + ahead(.4 + TAU * i / 4) * .74 for i in range(4)], [(i, (i + 1) % 4, 4 + (i + 1) % 4, 4 + i) for i in range(4)], moss, away=(a, b))
    for limb in parts['Wood'].limbs: q = [Vector(v) for v in limb]; spike(wood, q[0].lerp(q[1], .15), q[3].lerp(q[4], .6), .62, moss)
    # Its layers of leaves, gathered into a few wide ones.
    pads = parts['Foliage'].pads; seeds = [max(pads, key=lambda q: q[0].y)[0]]
    while len(seeds) < count: seeds.append(max(pads, key=lambda q: min((q[0] - o).length for o in seeds))[0])
    for _ in range(6):
        groups = [[] for _ in seeds]
        for at, r in pads: groups[min(range(count), key=lambda i: (seeds[i] - at).length)].append((at, r))
        seeds = [sum((at for at, _ in group), Vector()) / len(group) if group else o for group, o in zip(groups, seeds)]
    for at, group in zip(seeds, groups):
        if not group: continue
        r = size * 2.1 * len(group) ** .3; turn = rng.uniform(0, TAU); out = Vector((at.x, 0, at.z)) / 6
        rim = [at + ahead(turn + TAU * i / 3 + rng.uniform(-.3, .3)) * r * rng.uniform(.85, 1.2) for i in range(3)]
        for v in rim:
            v.y -= r * rng.uniform(.12, .3) + .3 * (v - at).dot(out); wide = math.hypot(v.x, v.z) / 6.7
            if wide > 1: v.x /= wide; v.z /= wide # no wider than the full crown
        tone = rng.uniform(.86, 1.12)
        leaf.add(rim + [at + UP * r * tall], [(0, 1, 3), (1, 2, 3), (2, 0, 3), (0, 1, 2)], lambda v, n, c, own: times((.225, .33, .042) if n.y < 0 else mix((.17, .26, .031), (.32, .445, .056), clamp(.55 + .7 * own)), tone))
    return {'Wood': wood, 'Foliage': leaf}

def snag_mossy_far():
    parts = full('Snag_Mossy'); wood = Part(31); stem = parts['Wood'].stem; verts = []
    rows = [(-1.2, 1.3), (1.1, .9), (10, .58)]; rim = (2.05, .1, 1.3, -.4)
    for y, r in rows: verts += [stem.at(max(0, y)) + ahead(.4 + TAU * i / 4) * r + UP * (min(0, y) + (y > 9) * rim[i]) for i in range(4)]
    def color(v, n, c, own): return times(mix((.16, .195, .056), (.35, .315, .265), step(.5, 5, v.y)), 1 + .3 * own)
    wood.add(verts, [(k * 4 + i, k * 4 + (i + 1) % 4, k * 4 + 4 + (i + 1) % 4, k * 4 + 4 + i) for k in range(2) for i in range(4)], color, away=stem)
    wood.add(verts[8:] + [stem.at(9.4)], [(i, (i + 1) % 4, 4) for i in range(4)], lambda v, n, c, own: (.13, .085, .055), up=True)
    for y, a, L in ((4.4, .9, 1.9), (6.3, 3.9, 2.2)): b = stem.at(y); spike(wood, b + ahead(a) * .3, b + ahead(a) * L + UP * .1, .2, color)
    return {'Wood': wood}


# --- The library ------------------------------------------------------------------

ASSETS = {
    'Spruce_Sitka': (spruce_sitka, 'Sitka spruce', 1300), 'Fir_Douglas': (fir_douglas, 'Douglas fir', 1300),
    'Cedar_Red': (cedar_red, 'Western redcedar', 1300), 'Hemlock_Western': (hemlock_western, 'Western hemlock', 1300),
    'Maple_Bigleaf': (maple_bigleaf, 'Bigleaf maple', 1600), 'Snag_Mossy': (snag_mossy, 'Mossy snag', 320),
    'Maple_Vine': (maple_vine, 'Vine maple', 480), 'Hemlock_Young': (hemlock_young, 'Young hemlock', 420),
    'Log_Nurse': (log_nurse, 'Nurse log', 480), 'Stump_Mossy': (stump_mossy, 'Mossy stump', 340),
    'Boulder_Mossy': (boulder_mossy, 'Mossy boulder', 220), 'Fern_Clump': (fern_clump, 'Sword fern', 170),
    'Spruce_Sitka_Far': (spruce_sitka_far, 'Sitka spruce', 70), 'Fir_Douglas_Far': (fir_douglas_far, 'Douglas fir', 70),
    'Cedar_Red_Far': (cedar_red_far, 'Western redcedar', 70), 'Hemlock_Western_Far': (hemlock_western_far, 'Western hemlock', 70),
    'Maple_Bigleaf_Far': (maple_bigleaf_far, 'Bigleaf maple', 80), 'Snag_Mossy_Far': (snag_mossy_far, 'Mossy snag', 26),
}

def surface(name, two_sided):
    m = bpy.data.materials.new(name); m.use_nodes = True; m.use_backface_culling = not two_sided
    bs = m.node_tree.nodes.get('Principled BSDF'); bs.inputs['Roughness'].default_value = .86; bs.inputs['Specular IOR Level'].default_value = .5
    node = m.node_tree.nodes.new('ShaderNodeVertexColor'); node.layer_name = 'Color'
    m.node_tree.links.new(node.outputs['Color'], bs.inputs['Base Color'])
    return m

def build(name):
    """The asset as a root empty with a mesh for each of its parts."""
    _, _, most = ASSETS[name]; parts = full(name)
    root = bpy.data.objects.new(name, None); bpy.context.scene.collection.objects.link(root)
    for label, part in parts.items():
        data = bpy.data.meshes.new(f'{name}_{label}'); count = part.triangles
        data.from_pydata([p(v) for v in part.corners], [], [(3 * i, 3 * i + 1, 3 * i + 2) for i in range(count)]); data.update()
        colors = data.color_attributes.new(name='Color', type='FLOAT_COLOR', domain='CORNER')
        for face in data.polygons:
            face.use_smooth = False
            for loop in face.loop_indices: colors.data[loop].color = (*part.colors[data.loops[loop].vertex_index], 1)
        two = name == 'Fern_Clump'; material = 'Field colours • two sided' if two else 'Field colours • solid'
        data.materials.append(bpy.data.materials.get(material) or surface(material, two))
        o = bpy.data.objects.new(f'{name}_{label}', data); bpy.context.scene.collection.objects.link(o); o.parent = root
    total = sum(part.triangles for part in parts.values())
    print(f'RAINFOREST {name} {total}/{most} ' + ' '.join(f'{label} {part.triangles}' for label, part in parts.items()) + (' OVER' if total > most else ''))
    return root

def export(root):
    bpy.ops.object.select_all(action='DESELECT')
    for o in (root, *root.children): o.select_set(True)
    bpy.context.view_layer.objects.active = root
    bpy.ops.export_scene.gltf(filepath=str(MODELS / (root.name.lower().replace('_', '-') + '.glb')), export_format='GLB', use_selection=True, export_yup=True, export_apply=True,
        export_texcoords=False, export_vertex_color='MATERIAL', export_all_vertex_colors=False, export_extras=False, export_cameras=False, export_lights=False, export_animations=False)


# --- The preview sheet --------------------------------------------------------------

PAPER, INK, FAINT = (.957, .953, .918), (.018, .045, .032), (.12, .17, .14)

def sheet(roots, path):
    """All the models at one scale beside an alpine pine and a car-sized box,
    then each by itself with its name and size, and the far ones."""
    scene = bpy.context.scene; scene.render.engine = 'CYCLES'; scene.cycles.device = 'CPU'; scene.cycles.samples = 40; scene.cycles.use_denoising = True
    scene.render.film_transparent = True; scene.render.image_settings.file_format = 'PNG'; scene.render.image_settings.color_mode = 'RGBA'
    scene.view_settings.view_transform = 'AgX'; scene.view_settings.look = 'AgX - Medium High Contrast'; scene.view_settings.exposure = .55
    scene.world = scene.world or bpy.data.worlds.new('Studio'); scene.world.use_nodes = True
    sky = scene.world.node_tree.nodes['Background']; sky.inputs[0].default_value = (.72, .8, .9, 1); sky.inputs[1].default_value = .75
    data = bpy.data.lights.new('Studio sun', 'SUN'); data.energy = 3.4; data.color = (1, .93, .8); data.angle = .06
    sun = bpy.data.objects.new('Studio sun', data); scene.collection.objects.link(sun); sun.rotation_euler = (math.radians(46), 0, math.radians(-38))
    bpy.ops.mesh.primitive_plane_add(size=600); floor = bpy.context.object; floor.is_shadow_catcher = True
    lens = bpy.data.cameras.new('Studio'); eye = bpy.data.objects.new('Studio', lens); scene.collection.objects.link(eye); scene.camera = eye; lens.clip_end = 2000; lens.sensor_fit = 'VERTICAL'
    # Copies cut off at the ground, since a shadow catcher hides nothing beneath it.
    stand = {}
    for root in roots:
        stand[root.name] = []
        for o in root.children:
            bm = bmesh.new(); bm.from_mesh(o.data); bmesh.ops.bisect_plane(bm, geom=[*bm.verts, *bm.edges, *bm.faces], plane_co=(0, 0, .002), plane_no=(0, 0, 1), clear_inner=True)
            mesh = bpy.data.meshes.new('Cut'); bm.to_mesh(mesh); bm.free(); mesh.materials.append(o.data.materials[0])
            c = bpy.data.objects.new('Cut', mesh); scene.collection.objects.link(c); stand[root.name].append(c)
        for o in root.children: o.hide_render = True
    def show(names, spots=None, turn=0.):
        for name, copies in stand.items():
            for c in copies:
                c.hide_render = name not in names
                if name in names: c.location = p(spots[name][:3]) if spots else (0, 0, 0); c.rotation_euler.z = spots[name][3] if spots else turn
    def shot(w, h, at, target, fov):
        scene.render.resolution_x, scene.render.resolution_y = w, h; scene.render.resolution_percentage = 100
        eye.location = p(at); eye.rotation_euler = (p(target) - p(at)).to_track_quat('-Z', 'Y').to_euler(); lens.angle = fov
        file = path.with_name('.shot.png'); scene.render.filepath = str(file); bpy.ops.render.render(write_still=True)
        image = bpy.data.images.load(str(file)); a = np.empty(w * h * 4, np.float32); image.pixels.foreach_get(a); bpy.data.images.remove(image); file.unlink()
        return a.reshape(h, w, 4)
    W, H = 1680, 2160; page = np.ones((H, W, 3), np.float32) * np.array(PAPER, np.float32); words = []
    def paste(a, x, y): # x, y: its top left corner on the page
        h, w = a.shape[:2]; part = page[H - y - h:H - y, x:x + w]; part[:] = a[..., :3] * a[..., 3:] + part * (1 - a[..., 3:]) if scene.render.image_settings.color_mode == 'RGBA' else a[..., :3]
    # Side by side.
    lined = ['Fir_Douglas', 'Spruce_Sitka', 'Cedar_Red', 'Hemlock_Western', 'Maple_Bigleaf', 'Snag_Mossy', 'Hemlock_Young', 'Maple_Vine', 'Log_Nurse', 'Stump_Mossy', 'Boulder_Mossy', 'Fern_Clump']
    xs = [-34, -24.5, -14.5, -5.2, 6, 16, 20.6, 26.2, 24.2, 30.2, 33.6, 36.4]; zs = [0, 0, 0, 0, 0, 0, 0, 0, 14, 0, 4, 4]
    spots = {name: (x, 0, z, 1.35 if name == 'Log_Nurse' else 0) for name, x, z in zip(lined, xs, zs)}; extra = []
    with bpy.data.libraries.load(str(ROOT / 'assets' / 'nature' / 'field-props' / 'field-props.blend')) as (_, wanted): wanted.objects = ['Pine_Alpine']
    pine = wanted.objects[0]; scene.collection.objects.link(pine); pine.location = p((-29.2, 0, 5)); extra.append(pine)
    bpy.ops.mesh.primitive_cube_add(size=1); car = bpy.context.object; car.scale = (4.5, 2, 1.4); car.location = p((-19.4, .7, 7)); extra.append(car)
    red = bpy.data.materials.new('Car'); red.use_nodes = True; red.node_tree.nodes['Principled BSDF'].inputs['Base Color'].default_value = (.45, .05, .03, 1); car.data.materials.append(red)
    show(lined, spots); paste(shot(1568, 860, (.2, 9, 150), (.2, 16.6, 0), 2 * math.atan(21.7 / 150)), 56, 116)
    for o in extra: bpy.data.objects.remove(o)
    words += [('Temperate rainforest', 56, 78, 50, INK, 'LEFT'), ('to one scale, with an alpine pine and a car', 1624, 76, 23, FAINT, 'RIGHT')]
    # One by one.
    def cell(name, x, y, w, h, turn, low):
        own = [c.data for c in stand[name]]; vs = [v.co for d in own for v in d.vertices]; tall = max(v.z for v in vs); wide = max(math.hypot(v.x, v.y) for v in vs)
        half = max(tall * .56, wide * 1.12 * h / w); away = half * 5; show([name], turn=turn)
        paste(shot(w, h, (0, tall * .5 + away * low, away), (0, tall * .49, 0), 2 * math.atan(half / away)), x, y)
        count = sum(len(o.data.polygons) for r in roots if r.name == name for o in r.children)
        words.extend([(ASSETS[name][1], x + w / 2, y + h + 26, 25, INK, 'CENTER'), (f'{count:,} triangles', x + w / 2, y + h + 52, 18, FAINT, 'CENTER')])
    order = ['Spruce_Sitka', 'Fir_Douglas', 'Cedar_Red', 'Hemlock_Western', 'Maple_Bigleaf', 'Snag_Mossy', 'Maple_Vine', 'Hemlock_Young', 'Log_Nurse', 'Stump_Mossy', 'Boulder_Mossy', 'Fern_Clump']
    turns = {'Log_Nurse': 1.0, 'Maple_Bigleaf': 2.0, 'Stump_Mossy': 1.0, 'Snag_Mossy': 1.6, 'Boulder_Mossy': .3}
    for i, name in enumerate(order): cell(name, 56 + i % 6 * 264, 1016 + i // 6 * 400, 248, 330, turns.get(name, .5), .04 if i < 8 else .22)
    # From afar.
    words.append(('From 170 m out', 56, 1850, 30, INK, 'LEFT'))
    for i, name in enumerate(order[:6]): cell(name + '_Far', 56 + i * 264, 1866, 248, 220, .5, .02)
    # The words, on a sheet of their own.
    layer = bpy.data.scenes.new('Words'); view = bpy.data.objects.new('Words', bpy.data.cameras.new('Words')); layer.collection.objects.link(view); layer.camera = view
    view.data.type = 'ORTHO'; view.data.ortho_scale = max(W, H) / 100; view.location = (W / 200, -H / 200, 10); layer.render.engine = 'CYCLES'; layer.cycles.device = 'CPU'; layer.cycles.samples = 24
    layer.render.film_transparent = True; layer.render.resolution_x, layer.render.resolution_y = W, H; layer.view_settings.view_transform = 'Standard'; layer.render.image_settings.color_mode = 'RGBA'
    face = Path('/System/Library/Fonts/Avenir Next.ttc'); font = bpy.data.fonts.load(str(face)) if face.exists() else None
    for text, x, y, size, ink, align in words:
        curve = bpy.data.curves.new('Word', 'FONT'); curve.body = text; curve.size = size / 72; curve.align_x = align
        if font: curve.font = font
        m = bpy.data.materials.new('Ink'); m.use_nodes = True; m.node_tree.nodes.clear(); glow = m.node_tree.nodes.new('ShaderNodeEmission'); glow.inputs[0].default_value = (*ink, 1)
        m.node_tree.links.new(glow.outputs[0], m.node_tree.nodes.new('ShaderNodeOutputMaterial').inputs[0]); curve.materials.append(m)
        o = bpy.data.objects.new('Word', curve); o.location = (x / 100, -y / 100, 0); layer.collection.objects.link(o)
    file = path.with_name('.shot.png'); layer.render.filepath = str(file); bpy.ops.render.render(write_still=True, scene=layer.name)
    image = bpy.data.images.load(str(file)); a = np.empty(W * H * 4, np.float32); image.pixels.foreach_get(a); file.unlink(); paste(a.reshape(H, W, 4), 0, 0)
    out = bpy.data.images.new('Sheet', W, H); out.pixels.foreach_set(np.dstack([page, np.ones((H, W), np.float32)]).ravel())
    scene.render.image_settings.color_mode = 'RGB'; out.filepath_raw = str(path); out.file_format = 'JPEG'; out.save(quality=84)


if __name__ == '__main__':
    bpy.ops.object.select_all(action='SELECT'); bpy.ops.object.delete(use_global=False)
    for m in list(bpy.data.materials): bpy.data.materials.remove(m)
    bpy.context.preferences.filepaths.save_version = 0
    names = [a for a in ARGS if a in ASSETS] or list(ASSETS); roots = [build(name) for name in names]
    MODELS.mkdir(parents=True, exist_ok=True); STUDIO.mkdir(parents=True, exist_ok=True)
    for root in roots: export(root)
    if names == list(ASSETS):
        # The editable library: the models in rows, the far ones behind.
        x = 0
        for i, root in enumerate(roots): far = root.name.endswith('_Far'); x = 0 if i == 12 else x; root.location = p((x, 0, -30 if far else 0)); x += 16 if i < 5 or far else 8
        bpy.context.scene.unit_settings.system = 'METRIC'; bpy.ops.wm.save_as_mainfile(filepath=str(STUDIO / 'rainforest.blend'), compress=True)
        for root in roots: root.location = (0, 0, 0)
        if '--models' not in ARGS: sheet(roots, STUDIO / 'rainforest-preview.jpg')
