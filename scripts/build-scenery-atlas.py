"""The pictures Endless Drive's trees, bushes and stones are covered with, made
the way the realistic cherry's are (build-sakura.py): every spray of needles,
fronds and leaves is modelled, leaf by leaf, and rendered once to a cut-out
picture, and the bark and stone are worked out from noise. No photographs or
downloaded textures.

Blender --background --factory-startup --python scripts/build-scenery-atlas.py
  -- sprays|stone|floor   makes only that one

Writes to assets/nature/scenery:
  sprays.webp   the atlas, 2048 x 4096: colour above, and what is cut out below
                (an opaque picture, so that the colour of a clear pixel is kept)
  stone.webp    broken stone, a 1024 square that repeats
  floor.webp    what grows on a forest's floor, 1024 x 2048 in the same two
                halves (undergrowth-models.mjs says what is where)
  atlas.json    where everything is, and each part's average colour (linear)

The atlas is 2048 square, from its top left corner:
  0-1024     eight sprays, 512 square, each growing from the middle of its left
             edge to the right (the last is two, one above the other)
  1024-2048  four strips of bark, 256 high. Along a trunk is along the strip,
             which repeats; round it is across, and repeats within a margin of
             GUTTER pixels at either side.
Sprays are in their own colours, a little pale. Bark and stone are grey, about
MEAN bright: the models' own colours tint them (dress-scenery.py). On the floor's
sheet everything is MEAN bright on average, in each of red, green and blue, for
its plants' own colours to tint.
"""
import bpy
import json
import math
import random
import numpy as np
import sys
from mathutils import Vector
from pathlib import Path

OUT = Path(__file__).resolve().parents[1] / 'assets' / 'nature' / 'scenery'
OUT.mkdir(parents=True, exist_ok=True)
TAU = math.tau
ARGS = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else ['sprays', 'stone', 'floor']
CELL, SIZE, STRIP, GUTTER, MEAN = 512, 2048, 256, 16, .5
MARGIN = .018  # clear space round a spray, so that neighbours never show
SPRAYS = ['needles', 'snow', 'frond', 'tuft', 'maple', 'leaves', 'sage', 'fern', 'beard']


# --- Modelling the sprays -----------------------------------------------------
# Each is drawn in its own unit square, x along the stem and y across (0 in the
# middle), and all are rendered in one picture, side by side.

class Sheet:
    def __init__(self, seed):
        self.verts, self.faces, self.colors, self.rng = [], [], [], random.Random(seed)
    def face(self, points, color):
        k = len(self.verts); self.verts.extend(points); self.faces.append(tuple(range(k, k + len(points)))); self.colors.append(color)
    def twig(self, points, r0, r1, color):
        """A stem through (x, y, z), three-sided."""
        pts = [Vector(q) for q in points]; rings = []
        for i, q in enumerate(pts):
            d = (pts[min(i + 1, len(pts) - 1)] - pts[max(i - 1, 0)]).normalized(); s = Vector((-d.y, d.x, 0)).normalized()
            r = r0 + (r1 - r0) * i / (len(pts) - 1)
            rings.append([q + s * r, q + Vector((0, 0, r)), q - s * r])
        for a, b in zip(rings, rings[1:]):
            for k in range(2): self.face([a[k], b[k], b[k + 1], a[k + 1]], color)
    def blade(self, at, angle, length, width, color, lift=0., z=0., bend=0.):
        """One needle or narrow leaf: pointed, creased down its middle."""
        c, s = math.cos(angle), math.sin(angle); n = (-s, c)
        def put(t, w, h): return (at[0] + c * length * t + n[0] * (w * width + bend * t * t * length), at[1] + s * length * t + n[1] * (w * width + bend * t * t * length), z + lift * length * t + h)
        mid = put(.45, 0, width * .35)
        self.face([put(0, .25, 0), put(0, -.25, 0), put(.4, -.5, 0), mid], color); self.face([put(0, .25, 0), mid, put(.4, .5, 0)], color)
        self.face([put(.4, -.5, 0), put(1, 0, 0), mid], color); self.face([mid, put(1, 0, 0), put(.4, .5, 0)], color)


def shade(c, k): return tuple(min(1, max(0, v * k)) for v in c)
def mix(a, b, t): return tuple(x + (y - x) * t for x, y in zip(a, b))
TWIG = (.24, .15, .09)

def branching(s, outline, step, angle, curve=.0, start=.04, end=.965):
    """A flat branch: its stem, and side twigs by turns to either side, as long
    as outline(t) lets them be. Yields each twig as (points, t along the stem)."""
    rng = s.rng; stem = [(start * 0 + t, curve * math.sin(t * math.pi) * .5, 0) for t in np.linspace(0, end, 9)]
    def on(t): return Vector((t, curve * math.sin(t * math.pi) * .5, 0))
    yield [Vector(q) for q in stem], None
    t, side = start, 1
    while t < end - .02:
        a = side * angle * rng.uniform(.86, 1.12) * (1 - .25 * t); L = outline(t) * rng.uniform(.68, 1.08) / max(.3, abs(math.sin(a)))
        L = min(L, (end + .02 - t) / max(.05, math.cos(a))); b = on(t); hook = -side * rng.uniform(.1, .3)
        yield [b + Vector((math.cos(a + hook * u * .5), math.sin(a + hook * u * .5), 0)) * (L * u) + Vector((0, 0, .012 * math.sin(u * 3))) for u in (0, .33, .66, 1)], t
        t += step * rng.uniform(.75, 1.25); side = -side

def along(points, t):
    k = min(len(points) - 2, int(t * (len(points) - 1))); f = t * (len(points) - 1) - k
    return points[k].lerp(points[k + 1], f), math.atan2(points[k + 1].y - points[k].y, points[k + 1].x - points[k].x)

def needled(s, points, size, gap, dark, light, young=.3):
    """Needles down a twig: two combed rows and one that stands up over it."""
    rng = s.rng; L = sum((b - a).length for a, b in zip(points, points[1:])); n = max(2, int(L / gap)); own = rng.uniform(.82, 1.16)
    for i in range(n):
        t = (i + rng.random()) / n; q, a = along(points, t); new = max(0, (t - .62) / .38) * young
        for row, splay in ((0, .95), (1, -.95), (2, rng.uniform(-.5, .5))):
            col = shade(mix(mix(dark, light, rng.random() * .75 + .12 * row), (.62, .76, .36), new), own * rng.uniform(.85, 1.15))
            s.blade((q.x, q.y), a + splay * rng.uniform(.75, 1.15), size * rng.uniform(.8, 1.15) * (1 - .3 * t ** 3), size * .15, col, .12 if row < 2 else .5, q.z + .004 * row)

FIR = lambda t: .46 * min(1, .42 + 3. * t) * (1 - t) ** .66 + .02

def needles(s, snowy=False):
    """A bough of spruce or fir: the common evergreen's. Its twigs stand apart,
    with the sky between them, as they do in life: packed, they'd make one leaf."""
    rng = s.rng; dark, light = (.15, .27, .115), (.37, .55, .23); twigs = []
    for points, t in branching(s, FIR, .060, .86, .05, .05):
        if t is None: s.twig(points, .010, .003, TWIG); needled(s, points, .036, .0062, dark, light); twigs.append((points, 1.2)); continue
        s.twig(points, .0042, .0016, TWIG); needled(s, points, .036, .0058, dark, light, .6); twigs.append((points, 1))
        L = (points[-1] - points[0]).length
        for u in ((.3, .52, .74) if L > .24 else (.36, .68) if L > .13 else ()):
            for side in (1, -1):
                if rng.random() < .12: continue
                q, a = along(points, u * rng.uniform(.9, 1.1)); a += side * rng.uniform(.62, .86); M = L * .34 * rng.uniform(.65, 1.15) * (1.15 - u * .6)
                sub = [q, q + Vector((math.cos(a), math.sin(a), 0)) * M * .5, q + Vector((math.cos(a - side * .2), math.sin(a - side * .2), 0)) * M]
                sub = [v if max(abs(v.y) - .47, v.x - .97) < 0 else Vector((min(v.x, .97), max(-.47, min(.47, v.y)), v.z)) for v in sub]
                s.twig(sub, .003, .0014, TWIG); needled(s, sub, .032, .0060, dark, light, .8); twigs.append((sub, .7))
    if snowy:
        # Snow lies in lumps along the twigs, leaving the needles' tips out at its edges.
        for points, wide in twigs:
            L = sum((b - a).length for a, b in zip(points, points[1:]))
            for i in range(max(1, int(L / .017))):
                q, a = along(points, min(.97, (i + rng.random()) / max(1, int(L / .017))))
                if rng.random() < .2: continue
                r = .0185 * wide ** .5 * rng.uniform(.6, 1.25); k = rng.uniform(.9, 1.); col = (.90 * k, .94 * k, .99 * k); n = 9; turn = rng.uniform(0, TAU)
                rim = [(q.x + math.cos(turn + TAU * j / n) * r * 1.25 * rng.uniform(.8, 1.15), q.y + math.sin(turn + TAU * j / n) * r * rng.uniform(.8, 1.15), .03) for j in range(n)]
                mid = [(q.x + (x - q.x) * .6, q.y + (y - q.y) * .6, .045) for x, y, _ in rim]; top = (q.x, q.y, .05)
                for j in range(n): m = (j + 1) % n; s.face([rim[j], rim[m], mid[m], mid[j]], col); s.face([mid[j], mid[m], top], col)

def frond(s):
    """Scale leaves in flat, ferny sprays: cedar, sequoia, juniper."""
    rng = s.rng; dark, light = (.20, .32, .10), (.42, .56, .19)
    def scales(points, r, own):
        L = (points[-1] - points[0]).length; n = max(3, int(L / .0105))
        for i in range(n):
            t = (i + .5) / n; q, a = along(points, t); w = r * (1 - .55 * t)
            for side in (1, -1): s.blade((q.x, q.y), a + side * .42, .019 * (1 - .25 * t), w * 1.15, shade(mix(dark, light, .15 + .75 * t * rng.uniform(.6, 1.2)), own * rng.uniform(.88, 1.12)), .2, q.z)
    for points, t in branching(s, lambda t: .46 * min(1, .4 + 2.6 * t) * (1 - t) ** .6 + .02, .062, .82, .06):
        if t is None: s.twig(points, .009, .003, mix(TWIG, dark, .5)); scales(points, .011, 1); continue
        own = rng.uniform(.82, 1.16); scales(points, .0115, own); L = (points[-1] - points[0]).length; count = int(L / .030)
        for i in range(count):
            u = (i + .8) / (count + .6); q, a = along(points, min(.96, u)); side = 1 if i % 2 else -1; a += side * rng.uniform(.62, .85); M = min(.12, L * .36) * (1.15 - u) * rng.uniform(.7, 1.15)
            end = q + Vector((math.cos(a - side * .18), math.sin(a - side * .18), 0)) * M; end.y = max(-.475, min(.475, end.y)); end.x = min(.975, end.x)
            sub = [q, q.lerp(end, .5) + Vector((0, 0, .004)), end]; scales(sub, .0098, own * rng.uniform(.9, 1.1))
            if M > .05:
                for way in (1, -1): b, c = along(sub, .45); c += way * .7; scales([b, b + Vector((math.cos(c), math.sin(c), 0)) * M * .2, b + Vector((math.cos(c), math.sin(c), 0)) * M * .4], .0085, own)

def tuft(s):
    """Long needles in brushes at the ends of bare twigs: the pines."""
    rng = s.rng; dark, light = (.17, .275, .12), (.46, .60, .29)
    for points, t in branching(s, lambda t: .36 * min(1, .3 + 2.2 * t) * (1 - t) ** .45 + .03, .066, .86, .05, .09, .87):
        s.twig(points, .011 if t is None else .0065, .004, TWIG); spots = (.3, .5, .68, .84, .999) if t is None else (.4, .7, .999) if (points[-1] - points[0]).length > .2 else (.5, .999)
        for u in spots:
            q, a = along(points, u); own = rng.uniform(.78, 1.2); ends = u > .9
            for i in range(84 if ends else 54):
                b = a + rng.gauss(0, .82) if ends else a + rng.choice((-1, 1)) * abs(rng.gauss(.6, .25)); L = rng.uniform(.085, .135)
                x, y = q.x + math.cos(b) * L, q.y + math.sin(b) * L
                if abs(y) > .48 or x > .985: L *= .6
                s.blade((q.x - math.cos(a) * rng.uniform(0, .03), q.y - math.sin(a) * rng.uniform(0, .03)), b, L, .0050, shade(mix(dark, light, rng.random()), own * rng.uniform(.8, 1.2)), rng.uniform(.0, .5), rng.uniform(0, .02), rng.uniform(-.12, .12))

def leaf(s, at, angle, size, outline, color, z, tilt=(0, 0), vein=None, fold=.12):
    """A flat leaf from its outline (along, across), lighter down its veins."""
    c, sn = math.cos(angle), math.sin(angle)
    def put(u, w, h=0.): return (at[0] + (c * u - sn * w) * size, at[1] + (sn * u + c * w) * size, z + (abs(w) * fold + u * tilt[0] + w * tilt[1] + h) * size)
    heart = (.3, 0)
    for k, (a, b) in enumerate(zip(outline, outline[1:] + outline[:1])):
        s.face([put(*heart, .02), put(*a), put(*b)], shade(color, 1 + .09 * (k % 2) - .045))
    for u, w in vein or ():
        n = Vector((-w, u)).normalized() * .012; pale = shade(mix(color, (.8, .85, .5), .35), 1.1)
        s.face([put(0, n.y, .03), put(0, -n.y, .03), put(u, w, .03)], pale)

def palmate(rng, lobes=5):
    """A maple leaf's outline: pointed lobes with a tooth on either side."""
    half = [(.0, .03), (-.13, .17)] ; out = []
    spread = [1.95, 1.05, 0.] if lobes == 5 else [2.1, 1.4, .7, 0.]
    reach = [.52, .86, 1.0] if lobes == 5 else [.45, .7, .88, 1.0]
    pts = []
    for k, (a, r) in enumerate(zip(spread, reach)):
        r *= rng.uniform(.92, 1.08)
        w = .25 if lobes == 5 else .17
        if k: m = (spread[k - 1] + a) / 2; pts.append((.3 + math.cos(m) * .2, math.sin(m) * .2))
        pts += [(.3 + math.cos(a + w) * r * .46, math.sin(a + w) * r * .46), (.3 + math.cos(a + w * .72) * r * .62, math.sin(a + w * .72) * r * .62), (.3 + math.cos(a) * r * .72, math.sin(a) * r * .72)]
        if a: pts += [(.3 + math.cos(a - w * .72) * r * .62, math.sin(a - w * .72) * r * .62), (.3 + math.cos(a - w) * r * .46, math.sin(a - w) * r * .46)]
    return pts + [(x, -y) for x, y in reversed(pts) if y > 1e-6] + [(.02, 0)]

def maple(s):
    """Broad, lobed leaves, one over another, on a forking twig."""
    rng = s.rng; dark, light = (.34, .47, .10), (.60, .72, .20); spots = []
    for points, t in branching(s, lambda t: .30 * (1 - t) ** .35 + .05, .11, .9, .05, .1, .8): s.twig(points, .009 if t is None else .005, .003, (.3, .2, .12)); spots += [(points, u) for u in ((.25, .45, .65, .85, 1.) if t is None else (.45, .75, 1.))]
    rng.shuffle(spots)
    for i, (points, u) in enumerate(spots * 2):
        q, a = along(points, min(.999, u)); size = rng.uniform(.15, .215); b = a + rng.gauss(0, .8); L = rng.uniform(.02, .07); at = [q.x + math.cos(b) * L, q.y + math.sin(b) * L]
        for _ in range(8): # kept inside the picture
            x, y = at[0] + math.cos(b) * size * .5, at[1] + math.sin(b) * size * .5
            if size * .55 < x < .985 - size * .55 and abs(y) < .482 - size * .55: break
            b += (-.4 if y * math.cos(b) > 0 else .4); at = [at[0] * .94 + .03, at[1] * .9]
        col = shade(mix(dark, light, rng.random()), rng.uniform(.82, 1.12)); z = .01 + .0035 * i
        s.twig([(q.x, q.y, 0), (at[0], at[1], z)], .002, .002, (.45, .4, .14))
        leaf(s, at, b, size, palmate(rng), col, z, (rng.uniform(-.25, .25), rng.uniform(-.25, .25)), [(1., 0), (.66, .56), (.66, -.56), (.1, .42), (.1, -.42)])

OVAL = [(0, 0), (.14, .17), (.4, .27), (.68, .22), (.9, .1), (1, 0), (.9, -.1), (.68, -.22), (.4, -.27), (.14, -.17)]
def leaves(s):
    """Small oval leaves all along a shrub's twigs."""
    rng = s.rng; dark, light = (.28, .41, .15), (.54, .68, .27); i = 0
    for points, t in branching(s, lambda t: .40 * min(1, .5 + 2 * t) * (1 - t) ** .5 + .03, .07, .85, .05, .07, .9):
        s.twig(points, .01 if t is None else .0055, .0022, (.33, .19, .11)); L = (points[-1] - points[0]).length; n = max(3, int(L / .021))
        for k in range(n):
            u = (k + .8) / n; q, a = along(points, min(.999, u)); size = rng.uniform(.062, .092); b = a + (1 if k % 2 else -1) * rng.uniform(.5, 1.05) * (1 - .8 * (k == n - 1)); i += 1
            x, y = q.x + math.cos(b) * size, q.y + math.sin(b) * size
            if abs(y) > .48 or x > .985: continue
            leaf(s, (q.x, q.y), b, size, OVAL, shade(mix(dark, light, rng.random()), rng.uniform(.84, 1.12)), .006 + .0007 * (i * 37 % 29), (rng.uniform(-.3, .3), rng.uniform(-.35, .35)), [(.92, 0)], .25)

def sage(s):
    """Narrow, pale leaves in tight bunches on many thin stems."""
    rng = s.rng; dark, light = (.34, .42, .30), (.62, .70, .54)
    for points, t in branching(s, lambda t: .38 * min(1, .4 + 2.5 * t) * (1 - t) ** .45 + .03, .045, .62, .06, .05, .9):
        s.twig(points, .009 if t is None else .0045, .002, (.36, .29, .22)); L = (points[-1] - points[0]).length; n = max(3, int(L / .0105))
        for k in range(n):
            u = (k + rng.random()) / n; q, a = along(points, u)
            for side in (1, -1):
                size = rng.uniform(.036, .058); b = a + side * rng.uniform(.3, .95)
                if abs(q.y + math.sin(b) * size) > .482 or q.x + math.cos(b) * size > .985: continue
                s.blade((q.x, q.y), b, size, .0115, shade(mix(dark, light, rng.random()), rng.uniform(.85, 1.12)), rng.uniform(.05, .6), rng.uniform(0, .015))

def fern(s, y0=.25, reach=.225, N=40, seat=.0125):
    """One frond of sword fern: leaflets like blades, each with an ear by the stem.
    As it is, in the upper half of its square."""
    rng = s.rng; dark, light = (.22, .36, .12), (.44, .60, .22); s.twig([(t, y0, .005) for t in np.linspace(0, .975, 7)], .0048, .0015, (.40, .36, .16))
    for i in range(N):
        t = .035 + .95 * i / N; L = reach * min(1, .42 + 3.6 * t) * (1 - t ** 2.6) ** .75 + .006; own = rng.uniform(.84, 1.14)
        for side in (1, -1):
            a = side * (1.38 - .55 * t) * rng.uniform(.96, 1.04); tone = shade(mix(dark, light, .15 + .55 * t + .2 * rng.random()), own); w = seat * (1.05 - .45 * t); c, sn = math.cos(a), math.sin(a); z = rng.uniform(0, .002)
            put = lambda u, v, h=0.: (t + c * L * u - sn * v * w, y0 + sn * L * u + c * v * w, .002 + z + h)
            for way in (1, -1): # (way * side > 0: the edge toward the frond's tip, where the ear is)
                edge = [(0, .55), (.07, 1.5 if way * side > 0 else .9), (.16, .95), (.55, .85), (.84, .52), (1, 0)]
                for (u0, v0), (u1, v1) in zip(edge, edge[1:]): s.face([put(u0, 0, .0022), put(u1, 0, .0022), put(u1, way * v1), put(u0, way * v0)] if v1 else [put(u0, 0, .0022), put(u1, 0), put(u0, way * v0)], shade(tone, (1.1 if way > 0 else .88) * (.86 + .22 * u0)))

def beard(s):
    """Hanging moss, in the lower half: from the limb at the left to its ragged ends."""
    rng = s.rng; dark, light = (.34, .40, .12), (.62, .68, .26)
    for i in range(150):
        y = rng.gauss(0, .078); y = max(-.19, min(.19, y)); L = rng.uniform(.3, .96) * (1 - abs(y) * 2.9); w = rng.uniform(.003, .0075); z = rng.uniform(0, .02)
        col = shade(mix(dark, light, rng.random()), rng.uniform(.8, 1.12)); phase = rng.uniform(0, TAU); n = 12; last = None
        for k in range(n + 1):
            t = k / n; x = L * t; yy = -.25 + y * (1 - .25 * t) + .010 * math.sin(phase + t * 7) * t; r = w * (1 - t ** 1.6) + .0006
            row = ((x, yy + r, z), (x, yy, z + r), (x, yy - r, z))
            if last: s.face([last[0], row[0], row[1], last[1]], col); s.face([last[1], row[1], row[2], last[2]], col)
            last = row
            if k and k < n and rng.random() < .75:
                a = rng.choice((-1, 1)) * rng.uniform(.3, 1.); s.blade((x, yy), a, rng.uniform(.02, .05), .0055, shade(col, rng.uniform(.9, 1.15)), 0, z)

DRAWN = [needles, lambda s: needles(s, True), frond, tuft, maple, leaves, sage, lambda s: (fern(s), beard(s))]

# What grows on a forest's floor. Each is drawn from its place on the sheet (in
# its own units, as above, or about its middle) to the scale it has there.
def bracken(s):
    """One blade of bracken: a triangle of leaflets, themselves cut into leaflets."""
    rng = s.rng; dark, light = (.34, .44, .14), (.56, .66, .24); s.twig([(t, 0, .004) for t in np.linspace(0, .97, 7)], .008, .002, (.44, .40, .16)); t = .05
    while t < .95:
        for side in (1, -1):
            L = (.45 * (1 - t) ** .85 + .02) * rng.uniform(.9, 1.05); a = side * (1.22 - .3 * t) * rng.uniform(.95, 1.05); own = rng.uniform(.84, 1.14); n = max(3, int(L / .024)); c, sn = math.cos(a), math.sin(a)
            s.twig([(t + c * L * u, sn * L * u, .004) for u in (0, .5, 1)], .0035, .001, mix(dark, (.44, .40, .16), .5))
            for i in range(n):
                u = (i + .6) / n
                for way in (1, -1):
                    m = L * .30 * (1 - u) ** .7 * min(1, .55 + 2 * u) + .008; s.blade((t + c * L * u, sn * L * u), a + way * (1.15 - .35 * u), m, min(.022, m * .5), shade(mix(dark, light, .15 + .45 * u + .35 * rng.random()), own * (1.05 if way * side > 0 else .93)), .05, .003)
            s.blade((t + c * L * .9, sn * L * .9), a, L * .12, .012, shade(light, own), 0, .003)
        t += .070 * (1.15 - .5 * t)
    s.blade((.93, 0), 0, .05, .014, light, 0, .003)

def sorrel(s):
    """Three folded hearts that meet at a point, .35 long, one toward the right."""
    for k in range(3):
        a = k * TAU / 3; c, sn = math.cos(a), math.sin(a); r = .35
        half = [(.0, .0), (.22, .17), (.48, .36), (.72, .46), (.90, .42), (.99, .27), (.97, .12), (.84, .0)]
        for side in (1, -1):
            put = lambda u, v, h=0.: (.36 + (c * u - sn * v * side) * r, (sn * u + c * v * side) * r, .05 - .10 * abs(v) * r + h)
            for (u0, v0), (u1, v1) in zip(half[1:], half[2:]): # (from where they meet, in two rings)
                tone = .9 if side > 0 else 1.08; s.face([put(0, 0), put(u0 * .55, v0 * .55), put(u1 * .55, v1 * .55)], shade((.44, .62, .27), tone * .94))
                s.face([put(u0 * .55, v0 * .55), put(u0, v0), put(u1, v1), put(u1 * .55, v1 * .55)], shade((.50, .69, .31), tone * 1.03))
        s.twig([(.36 + c * r * u, sn * r * u, .052) for u in (0, .5, .84)], .006, .002, (.66, .78, .46))
    s.twig([(.35, 0, .055), (.37, 0, .055)], .012, .012, (.66, .78, .46))

def lupine(s):
    """A lupine's leaf: narrow leaflets like the spokes of a wheel about its middle."""
    rng = s.rng; n = 9
    for k in range(n):
        a = (k + rng.uniform(-.12, .12)) * TAU / n; L = .47 * rng.uniform(.88, 1.); c, sn = math.cos(a), math.sin(a); tone = rng.uniform(.88, 1.1)
        for side in (1, -1):
            put = lambda u, v, h=0.: (.5 + c * u - sn * v * side, sn * u + c * v * side, .02 + h); edge = [(.0, .004), (.14, .020), (.28, .036), (.38, .032), (L, 0)]
            for (u0, v0), (u1, v1) in zip(edge, edge[1:]): s.face([put(u0, 0), put(u1, 0), put(u1, v1, .02), put(u0, v0, .02)] if v1 else [put(u0, 0), put(u1, 0), put(u0, v0, .02)], shade((.46, .60, .36), tone * (1.1 if side > 0 else .88)))
        s.twig([(.5, 0, .03), (.5 + c * L * .9, sn * L * .9, .03)], .004, .001, (.64, .74, .50))

def bloom(s):
    """A spike of small pea flowers in rings, half as wide as it is long."""
    rng = s.rng; s.twig([(0, 0, 0), (.96, 0, 0)], .020, .006, (.42, .44, .40)); n = 17
    for i in range(n):
        t = .02 + .93 * i / n; r = .215 * min(1, .6 + 2.4 * t) * (1 - t) ** .5 + .012; m = 9 if t < .7 else 6
        for k in range(m):
            a = (k + .5 * (i % 2)) * TAU / m + rng.uniform(-.15, .15); y, z = math.sin(a), math.cos(a)
            if z < -.35: continue
            size = .088 * (1 - .5 * t) * rng.uniform(.88, 1.12); pale = rng.uniform(.84, 1.12) * (.72 + .32 * max(0, z)); heart = (t + size * .55, y * r * .72, z * r * .8 + .02)
            # Two rounded petals, one behind and darker, the other before it.
            for along, big, lift, tone in ((.18, 1., 0, .70), (-.16, .78, .03, 1.28)):
                x, yy, zz = heart[0] + along * size, heart[1], heart[2] + lift
                s.face([(x + math.cos(TAU * j / 7) * size * .56 * big, yy + math.sin(TAU * j / 7) * size * .50 * big, zz + .01 * math.cos(TAU * j / 7)) for j in range(7)], shade((.56, .54, .62) if tone < 1 else (.66, .64, .70), pale * tone))

def seedling(s):
    """A small, soft bough of a knee-high conifer."""
    dark, light = (.17, .30, .12), (.46, .64, .28)
    for points, t in branching(s, lambda t: .44 * min(1, .5 + 2.5 * t) * (1 - t) ** .6 + .02, .085, .84, .03, .08): s.twig(points, .010 if t is None else .006, .003, TWIG); needled(s, points, .066, .0100, dark, light, .8)

# Where they are on the sheet, in quarters of its side: left, top, wide, high.
FLOOR = {'fern': (0, 0, 4, 1), 'bracken': (0, 1, 2, 2), 'moss': (2, 1, 2, 2), 'sorrel': (0, 3, 1, 1), 'lupine': (1, 3, 1, 1), 'bloom': (2, 3, 1, .5), 'solid': (2, 3.5, 1, .5), 'spray': (3, 3, 1, 1)}
def render_floor():
    verts, faces, colors = [], [], []
    for i, (name, draw) in enumerate({'fern': lambda s: fern(s, 0, .117, 50, .0094), 'bracken': bracken, 'sorrel': sorrel, 'lupine': lupine, 'bloom': bloom, 'spray': seedling}.items()):
        s = Sheet(950 + i); draw(s); x, y, w, h = FLOOR[name]; k = len(verts); inner = 1 - 2 * MARGIN; middle = name in ('sorrel', 'lupine')
        verts += [(x + (MARGIN + q[0] * inner if middle else q[0] * (1 - MARGIN)) * w, 4 - y - h / 2 + q[1] * inner * w, q[2] * w) for q in s.verts]; faces += [tuple(j + k for j in f) for f in s.faces]; colors += s.colors
    return shoot(verts, faces, colors, 4, 4, 1024)

def render_sprays():
    verts, faces, colors = [], [], []
    for i, draw in enumerate(DRAWN):
        s = Sheet(900 + i); draw(s); cx, cy = i % 4, 1 - i // 4; k = len(verts); inner = 1 - 2 * MARGIN
        # (A stem starts at the very edge; everything else keeps its margin.)
        verts += [(cx + q[0] * (1 - MARGIN), cy + .5 + q[1] * inner, q[2]) for q in s.verts]; faces += [tuple(j + k for j in f) for f in s.faces]; colors += s.colors
        print('SPRAY', i, len(s.faces), flush=True)
    return shoot(verts, faces, colors, 4, 2, SIZE)

def shoot(verts, faces, colors, wide, high, size):
    """All of it from above, size pixels across: rows from the top, premultiplied, linear."""
    bpy.ops.wm.read_factory_settings(use_empty=True); sc = bpy.context.scene
    me = bpy.data.meshes.new('Sprays'); me.from_pydata(verts, [], faces); me.update()
    layer = me.color_attributes.new('Color', 'FLOAT_COLOR', 'CORNER'); data = np.ones((len(me.loops), 4), np.float32); at = 0
    for poly, c in zip(me.polygons, colors): data[poly.loop_start:poly.loop_start + poly.loop_total, :3] = c
    layer.data.foreach_set('color', data.ravel())
    ob = bpy.data.objects.new('Sprays', me); sc.collection.objects.link(ob)
    mat = bpy.data.materials.new('Leaf'); mat.use_nodes = True; nodes, links = mat.node_tree.nodes, mat.node_tree.links; bs = nodes.get('Principled BSDF')
    bs.inputs['Roughness'].default_value = .7; bs.inputs['Specular IOR Level'].default_value = .15
    attr = nodes.new('ShaderNodeVertexColor'); attr.layer_name = 'Color'; links.new(attr.outputs['Color'], bs.inputs['Base Color']); me.materials.append(mat)
    world = bpy.data.worlds.new('Sky'); sc.world = world; world.use_nodes = True; world.node_tree.nodes['Background'].inputs[0].default_value = (.95, .98, 1, 1); world.node_tree.nodes['Background'].inputs[1].default_value = .62
    sun = bpy.data.lights.new('Sun', 'SUN'); sun.energy = 1.75; sun.angle = .5; so = bpy.data.objects.new('Sun', sun); sc.collection.objects.link(so); so.rotation_euler = (.5, -.45, 0)
    cam = bpy.data.cameras.new('Above'); cam.type = 'ORTHO'; cam.ortho_scale = wide; co = bpy.data.objects.new('Above', cam); sc.collection.objects.link(co); co.location = (wide / 2, high / 2, 5); sc.camera = co
    sc.render.engine = 'CYCLES'; sc.cycles.samples = 24; sc.cycles.use_denoising = False; sc.cycles.max_bounces = 3; sc.render.film_transparent = True; sc.cycles.pixel_filter_type = 'BOX'; sc.cycles.filter_width = 1.
    sc.render.resolution_x, sc.render.resolution_y, sc.render.resolution_percentage = size, size * high // wide, 100; sc.view_settings.view_transform = 'Raw'
    path = Path(bpy.app.tempdir) / 'sprays.exr'; sc.render.image_settings.file_format = 'OPEN_EXR'; sc.render.image_settings.color_mode = 'RGBA'; sc.render.image_settings.color_depth = '32'; sc.render.filepath = str(path)
    bpy.ops.render.render(write_still=True)
    im = bpy.data.images.load(str(path)); im.colorspace_settings.name = 'Non-Color'; w, h = im.size
    px = np.empty(w * h * 4, np.float32); im.pixels.foreach_get(px)
    return px.reshape(h, w, 4)[::-1].copy() # from the top, premultiplied, linear


# --- Bark and stone, from noise that repeats -------------------------------------

def fractal(rng, h, w, slope, sx=1., sy=1., low=0.):
    """Noise that repeats, its detail falling off by slope: sx and sy stretch it."""
    fy = np.fft.fftfreq(h)[:, None] * h * sy; fx = np.fft.rfftfreq(w)[None, :] * w * sx; f = np.sqrt(fx * fx + fy * fy); f[0, 0] = 1
    spec = np.fft.rfft2(rng.normal(size=(h, w))) * f ** -slope; spec[f < low] = 0; spec[0, 0] = 0
    out = np.fft.irfft2(spec, (h, w)); return (out / out.std()).astype(np.float32)

def cells(rng, h, w, nx, ny, warp=None, squash=1.):
    """Broken plates that repeat: how near each spot is to the crack round its
    plate (0 on it), and the plate's own number, 0-1."""
    gx, gy = w / nx, h / ny; px = (np.arange(nx)[None, :] + .5 + rng.uniform(-.42, .42, (ny, nx)) + .5 * (np.arange(ny)[:, None] % 2)) * gx; py = (np.arange(ny)[:, None] + .5 + rng.uniform(-.42, .42, (ny, nx))) * gy
    own = rng.random((ny, nx)); yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
    if warp is not None: xx = xx + warp[0]; yy = yy + warp[1]
    d1 = np.full((h, w), 1e9, np.float32); d2 = d1.copy(); who = np.zeros((h, w), np.float32)
    for x, y, k in zip(px.ravel(), py.ravel(), own.ravel()):
        dx = (xx - x + w / 2) % w - w / 2; dy = (yy - y + h / 2) % h - h / 2; d = np.hypot(dx / gx * squash, dy / gy)
        near = d < d1; d2 = np.where(near, d1, np.minimum(d2, d)); who = np.where(near, k, who); d1 = np.where(near, d, d1)
    return d2 - d1, who

def chips(rng, h, w, nx, ny, warp, tilt=1.):
    """Like cells, but each plate is also a flat face, tilted its own way."""
    gx, gy = w / nx, h / ny; px = ((np.arange(nx)[None, :] + .5 + rng.uniform(-.48, .48, (ny, nx)) + .5 * (np.arange(ny)[:, None] % 2)) * gx).ravel(); py = ((np.arange(ny)[:, None] + .5 + rng.uniform(-.48, .48, (ny, nx))) * gy).ravel()
    own = rng.random(nx * ny); lean = rng.normal(size=(nx * ny, 2)) * tilt; yy, xx = np.mgrid[0:h, 0:w].astype(np.float32); xx = xx + warp[0]; yy = yy + warp[1]
    d1 = np.full((h, w), 1e9, np.float32); d2 = d1.copy(); who = np.zeros((h, w), np.float32); face = np.zeros((h, w), np.float32)
    for x, y, k, (a, b) in zip(px, py, own, lean):
        dx = ((xx - x + w / 2) % w - w / 2) / gx; dy = ((yy - y + h / 2) % h - h / 2) / gy; d = np.hypot(dx, dy); near = d < d1
        d2 = np.where(near, d1, np.minimum(d2, d)); who = np.where(near, k, who); face = np.where(near, a * dx + b * dy, face); d1 = np.where(near, d, d1)
    return d2 - d1, who, face

def soft(a, r):
    """Blurred, still repeating."""
    h, w = a.shape; fy = np.fft.fftfreq(h)[:, None]; fx = np.fft.rfftfreq(w)[None, :]
    return np.fft.irfft2(np.fft.rfft2(a) * np.exp(-2 * (math.pi * r) ** 2 * (fx * fx + fy * fy)), (h, w))
def ramp(a, b, x): t = np.clip((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t)

def relief(height, tone, light=(.35, .8), depth=1., hollow=6):
    """Lit from above and to one side, and dark in its hollows: one picture of a
    rough surface, MEAN bright."""
    gx = (np.roll(height, -1, 1) - np.roll(height, 1, 1)) / 2; gy = (np.roll(height, -1, 0) - np.roll(height, 1, 0)) / 2
    lit = 1 - depth * (gx * light[0] + gy * light[1]); sunk = np.clip(height - soft(height, hollow), -2, 1)
    value = np.clip(tone, .05, None) * np.clip(lit, .35, 1.7) * np.exp(.55 * np.minimum(sunk, .5))
    return np.clip(value * MEAN / value.mean(), .035, 1)

def strips():
    H, W, rng = STRIP - 2 * GUTTER, SIZE, np.random.default_rng(41); out = []
    # Scaly plates, flaking at their edges, longer than they are wide: spruce, pine, hemlock.
    even = H / W; warp = [k * fractal(rng, H, W, 1.35, even * 1.5, 1) for k in (15, 8)]; edge, own, face = chips(rng, H, W, 62, 10, warp, 1.2); warp2 = [a * .8 + 2 * fractal(rng, H, W, 1.2, even, 1, 5) for a in warp]; edge2, own2, face2 = chips(rng, H, W, 150, 25, warp2)
    fine = fractal(rng, H, W, .8, even * 2, 1); some = ramp(-.9, .7, fractal(rng, H, W, 1.6, even)); gap = ramp(-.02, .20, edge + .05 * fine + .05 * fractal(rng, H, W, 1.2, even * 1.5, 1, 3))
    h = 1.7 * gap + 3.6 * face + 1.2 * own + some * (.9 * ramp(0, .3, edge2) + 2. * face2 + .7 * own2) + .4 * fine
    out.append(relief(h, (.66 + .32 * own + .24 * own2 * some + .10 * fine + .13 * fractal(rng, H, W, 1.6, even)) * (.70 + .30 * gap), depth=.33))
    # Long, stringy ridges and deep furrows: fir, cedar, sequoia.
    yy = np.mgrid[0:H, 0:W][0] / H; bend = fractal(rng, H, W, 1.75, 2.6, 1); bend2 = fractal(rng, H, W, 1.6, 2.2, 1); string = fractal(rng, H, W, .75, 7, .8)
    ridge = np.abs(np.sin((yy * 5 + .34 * bend) * TAU / 2 * 2)) ; split = np.abs(np.sin((yy * 9 + .55 * bend2) * TAU / 2)); cleft = ramp(.06, .62, ridge + .07 * string) * (.45 + .55 * ramp(.02, .4, split + .1 * string))
    h = 3.1 * cleft + .42 * string; out.append(relief(h, (.80 + .17 * string + .16 * fractal(rng, H, W, 1.5, 2, 1)) * (.42 + .58 * cleft), depth=.32, hollow=8))
    # Bare, weathered wood: fine grain, long splits, a few knots.
    bend = fractal(rng, H, W, 2.1, 1.6, 1); yy, xx = np.mgrid[0:H, 0:W].astype(np.float32); knots = np.zeros((H, W)); turn = np.zeros((H, W))
    for _ in range(9):
        x, y, r = rng.uniform(0, W), rng.uniform(0, H), rng.uniform(9, 17); dx = (xx - x + W / 2) % W - W / 2; dy = (yy - y + H / 2) % H - H / 2; d = np.hypot(dx / 2.1, dy); knots += np.exp(-(d / r) ** 2); turn += np.sign(dy) * r * .9 * np.exp(-(d / r / 2) ** 2)
    grain = np.sin((yy + turn) / H * TAU * 24 + 2.2 * bend) * .5 + .5 * np.sin((yy + turn) / H * TAU * 41 + 3.1 * np.roll(bend, 511, 1)); string = fractal(rng, H, W, .7, 11, .8)
    split = ramp(1.5, 2.5, fractal(rng, H, W, 1.05, 11, 1.)); h = .34 * grain + .25 * string - 2.1 * split - 1.2 * ramp(.35, .9, knots)
    out.append(relief(h, 1 + .07 * grain + .11 * string - .5 * split - .45 * ramp(.3, .9, knots) + .1 * bend, depth=.4, hollow=5))
    # Two half strips: a carpet of moss, and a cactus's ribs (two of them) with their spines.
    half = STRIP // 2 - 2 * GUTTER; clump = fractal(rng, half, W, 1.15, half / W * 1.3, 1, 4); fuzz = fractal(rng, half, W, .45, half / W)
    moss = relief(1.7 * clump + .5 * fuzz, .86 + .2 * clump + .16 * fuzz, depth=.3, hollow=4)
    yy, xx = np.mgrid[0:half, 0:W].astype(np.float32); rib = np.cos(yy / half * TAU * 2); fuzz = fractal(rng, half, W, 1.)
    skin = (.80 + .27 * rib + .05 * fuzz + .03 * fractal(rng, half, W, 1.8, 1, 2)) * np.where(rib < -.72, .8, 1)
    spines = np.zeros((half, W)); woolly = np.zeros((half, W))
    for r in range(2):
        for k in range(W // 32):
            x, y = k * 32 + 16 * r + rng.uniform(-3, 3), (r / 2) * half + rng.uniform(-1, 1); dx = (xx - x + W / 2) % W - W / 2; dy = (yy - y + half / 2) % half - half / 2; woolly = np.maximum(woolly, np.exp(-(dx ** 2 / 9 + dy ** 2 / 7)))
            for j in range(9): a = j * TAU / 9 + rng.uniform(-.25, .25); L = rng.uniform(8, 14); t = np.clip((dx * math.cos(a) + dy * math.sin(a)) / L, 0, 1); off = np.hypot(dx - t * L * math.cos(a), dy - t * L * math.sin(a)); spines = np.maximum(spines, np.clip(1.25 - off * (.8 + .7 * t), 0, 1))
    cactus = np.clip(skin / skin.mean() * MEAN, 0, 1); cactus = np.clip(cactus * (1 - .35 * woolly) + (1 - cactus) * (.82 * spines + .25 * woolly), 0, 1)
    wrap = lambda a: np.concatenate([a[-GUTTER:], a, a[:GUTTER]])
    return [wrap(a) for a in out] + [np.concatenate([wrap(moss), wrap(cactus)])]

def stone():
    """Broken rock: flat, tilted faces within larger ones, chipped and speckled, a
    crack here and there, and pale crusts of lichen."""
    n = 1024; rng = np.random.default_rng(77); warp = [38 * fractal(rng, n, n, 1.7) for _ in range(2)]; edge, own, face = chips(rng, n, n, 6, 7, warp); warp2 = [a * .7 + 7 * fractal(rng, n, n, 1.3, 1, 1, 4) for a in warp]; edge2, own2, face2 = chips(rng, n, n, 17, 21, warp2)
    warp3 = [a * .8 + 3 * fractal(rng, n, n, 1.1, 1, 1, 9) for a in warp2]; edge3, own3, face3 = chips(rng, n, n, 44, 50, warp3); rough = ramp(-.5, 1., fractal(rng, n, n, 1.9)); crack = ramp(.55, 1.3, fractal(rng, n, n, 1.8)) * (1 - ramp(0, .07, edge))
    big = fractal(rng, n, n, 1.9); mid = fractal(rng, n, n, 1.25, 1, 1, 5); fine = fractal(rng, n, n, .6); pits = ramp(1.4, 2.5, fractal(rng, n, n, .95, 1, 1, 24))
    h = 15 * face + 3 * own + (.4 + .6 * rough) * (9 * face2 + 1.2 * own2) + (.3 + .7 * rough) * (4.2 * face3 + .9 * own3) + 8 * big + 2.6 * mid + .5 * fine - 2.2 * pits - 3 * crack; h = soft(h, 1.5)
    lichen = ramp(1., 1.4, fractal(rng, n, n, 1.35, 1, 1, 4) + .35 * mid) * (.7 + .3 * ramp(-1, 1, fine))
    value = relief(h / 3.4, .9 + .10 * big + .07 * mid + .075 * fine + .10 * own + .07 * own2 + .26 * lichen - .2 * pits - .16 * crack, (.5, .8), .58, 10); value = (value / MEAN) ** .66; return np.clip(value * MEAN / value.mean(), .035, 1)


# --- Together ---------------------------------------------------------------------

def encode(c): c = np.clip(c, 0, 1); return np.where(c <= .0031308, c * 12.92, 1.055 * c ** (1 / 2.4) - .055)
def save(picture, name, quality):
    """picture: rows from the top, 0-1, as the file holds it (sRGB or plain numbers)."""
    h, w = picture.shape[:2]; rgba = np.ones((h, w, 4), np.float32); rgba[..., :3] = picture if picture.ndim == 3 else picture[..., None]
    im = bpy.data.images.new(name, w, h); im.colorspace_settings.name = 'sRGB'; im.pixels.foreach_set(rgba[::-1].ravel()); sc = bpy.context.scene
    im.filepath_raw = str(OUT / name); im.file_format = 'WEBP'; im.save(quality=quality); print('SAVED', name, (OUT / name).stat().st_size // 1024, 'KB', flush=True)

def spread(color, alpha, passes=40):
    """The leaves' colour carried out into the clear pixels round them, so that
    nothing dark shows at their edges."""
    known = alpha > .02; color = np.where(known[..., None], color, 0); weight = known.astype(np.float32)
    for _ in range(passes):
        total = sum(np.roll(color * weight[..., None], (dy, dx), (0, 1)) for dy, dx in ((0, 1), (0, -1), (1, 0), (-1, 0))); count = sum(np.roll(weight, (dy, dx), (0, 1)) for dy, dx in ((0, 1), (0, -1), (1, 0), (-1, 0)))
        new = (weight == 0) & (count > 0); color[new] = total[new] / count[new][:, None]; weight[new] = 1
    return color

if 'stone' in ARGS: save(encode(stone()), 'stone.webp', 84)
if 'floor' in ARGS:
    Q = 256; px = render_floor(); alpha = np.clip(px[..., 3], 0, 1); color = px[..., :3] / np.maximum(alpha, 1e-4)[..., None]
    for name, (x, y, w, h) in FLOOR.items():
        part = slice(int(y * Q), int((y + h) * Q)), slice(int(x * Q), int((x + w) * Q)); c, a = color[part], alpha[part]
        if name == 'solid': c[:] = MEAN; a[:] = 1; continue
        if name == 'moss':
            n = w * Q; rng = np.random.default_rng(61); clump, fuzz, big = fractal(rng, n, n, 1.5, 1, 1, 12), soft(fractal(rng, n, n, .8, 1, 1, 30), .8), fractal(rng, n, n, 2.); fuzz /= fuzz.std()
            rough = relief(2.4 * clump + .8 * fuzz, .88 + .10 * clump + .07 * fuzz + .09 * big, depth=.26, hollow=7) ** .45; c[:] = (rough * MEAN / rough.mean())[..., None]
            # Its edge is ragged, and breaks up into loose tufts.
            y, x = np.mgrid[0:n, 0:n] / n * 2 - 1; a[:] = np.clip((.55 - np.hypot(x, y) + .075 * big + .05 * clump + .02 * fuzz) * n / 9 + .5, 0, 1); continue
        c = spread(c, a); mean = (c * a[..., None]).sum((0, 1)) / a.sum(); color[part] = c * MEAN / mean; print('FLOOR', name, 'full', round(float((a > .5).mean()), 3), flush=True)
    save(np.concatenate([encode(color), np.repeat(alpha[..., None], 3, 2)]), 'floor.webp', 88)
if 'sprays' not in ARGS: sys.exit()
sprays = render_sprays(); alpha = np.clip(sprays[..., 3], 0, 1); color = sprays[..., :3] / np.maximum(alpha, 1e-4)[..., None]
info = {'cell': CELL, 'size': SIZE, 'gutter': GUTTER, 'mean': MEAN, 'sprays': {}, 'strips': {}}
def about(x0, y0, x1, y1):
    a = alpha[y0:y1, x0:x1]; c = color[y0:y1, x0:x1]; return [round(float((c[..., k] * a).sum() / a.sum()), 4) for k in range(3)], round(float((a > .5).mean()), 3)
for i, name in enumerate(SPRAYS):
    n = min(i, 7); x, y, h = n % 4 * CELL, n // 4 * CELL, CELL
    if n == 7: h = CELL // 2; y += h * (i - 7)
    mean, full = about(x, y, x + CELL, y + h); info['sprays'][name] = {'x': x, 'y': y, 'w': CELL, 'h': h, 'color': mean, 'full': full}
for i in range(8):
    x, y = i % 4 * CELL, i // 4 * CELL; color[y:y + CELL, x:x + CELL] = spread(color[y:y + CELL, x:x + CELL], alpha[y:y + CELL, x:x + CELL])
barks = strips(); y = SIZE // 2
for name, h in (('plates', STRIP), ('furrows', STRIP), ('bare', STRIP), ('moss', STRIP // 2), ('cactus', STRIP // 2)): info['strips'][name] = {'y': y + GUTTER, 'h': h - 2 * GUTTER}; y += h
whole = np.concatenate([encode(color), np.repeat(encode(np.concatenate(barks))[..., None], 3, 2)]); cut = np.concatenate([alpha, np.ones((SIZE // 2, SIZE), np.float32)])
save(np.concatenate([whole, np.repeat(cut[..., None], 3, 2)]), 'sprays.webp', 88)
(OUT / 'atlas.json').write_text(json.dumps(info, indent=1) + '\n'); print(json.dumps(info['sprays']), flush=True)
