"""Original Blender models for the giant sequoia groves: two colossal sequoias
and a young one, the white firs and sugar pines between them, a fallen giant,
the Tunnel Log a road drives through, a burnt stump and a manzanita; and far
versions of the trees and the big logs, for the skyline.

Blender --background --factory-startup --python scripts/build-sequoia.py
(add `-- --no-preview` to write the GLBs alone)

Writes one GLB an asset to assets/nature/field-props/nature, and the editable
library and preview to assets/nature/sequoia. Pack the GLBs afterwards with
`node scripts/compress-models.mjs <files>`.

Everything is laid out in game coordinates: X right, Y up, Z forward, metres,
with each asset standing on y = 0 at its origin; p maps them to Blender.
Colours are linear RGB on face corners. Every random choice is seeded, so the
same script always gives the same models.
"""
import bpy
import math
import random
import sys
from pathlib import Path
from mathutils import Vector

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / 'assets' / 'nature' / 'sequoia'
GLB = ROOT / 'assets' / 'nature' / 'field-props' / 'nature'
OUT.mkdir(parents=True, exist_ok=True)
ARGS = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
TAU = math.tau
UP = Vector((0, 1, 0))

bpy.ops.object.select_all(action='SELECT'); bpy.ops.object.delete(use_global=False)
for m in list(bpy.data.materials): bpy.data.materials.remove(m)


# --- Small helpers ----------------------------------------------------------

def p(v): return Vector((v[0], -v[2], v[1]))
def clamp(x, lo=0.0, hi=1.0): return max(lo, min(hi, x))
def step(a, b, x):
    t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t)
def mix(a, b, t): return tuple(x * (1 - t) + y * t for x, y in zip(a, b))
def tint(c, k): return tuple(max(0.0, x * k) for x in c)
def heading(a, rise=0.0): return Vector((math.cos(a) * math.cos(rise), math.sin(rise), math.sin(a) * math.cos(rise)))
def curve(points):
    """Straight lines through (x, value) pairs."""
    def at(x):
        if x <= points[0][0]: return points[0][1]
        for (x0, y0), (x1, y1) in zip(points, points[1:]):
            if x <= x1: return y0 + (y1 - y0) * (x - x0) / (x1 - x0)
        return points[-1][1]
    return at
def ripple(rng, waves):
    """A soft noise in (angle, height): waves of (turns around, per metre, size)."""
    parts = [(k, f, a, rng.uniform(0, TAU)) for k, f, a in waves]
    return lambda angle, y: sum(a * math.sin(k * angle + f * y + ph) for k, f, a, ph in parts)


# --- Assets -----------------------------------------------------------------
# A part collects closed pieces, each with its own corner colours, and becomes
# one mesh child of the asset's root.

surface = {}
def material(name, two_sided=False):
    if name in surface: return surface[name]
    m = bpy.data.materials.new(name); m.use_nodes = True; m.use_backface_culling = not two_sided
    bs = m.node_tree.nodes.get('Principled BSDF')
    bs.inputs['Roughness'].default_value = .94; bs.inputs['Metallic'].default_value = 0
    node = m.node_tree.nodes.new('ShaderNodeVertexColor'); node.layer_name = 'Color'
    m.node_tree.links.new(node.outputs['Color'], bs.inputs['Base Color'])
    surface[name] = m
    return m

class Part:
    def __init__(self): self.verts = []; self.faces = []; self.colors = []; self.triangles = 0

    def add(self, verts, faces, colors, tweak=None, sheet=False, facing=None, hollow=False):
        """One piece. colors: one a vertex. tweak(face number, its vertices,
        its corner colours) may change a face's corners. Faces must agree on a
        winding: the piece is turned the right way out by its volume (inside
        out if it's a hollow), or an open one to look along facing."""
        verts = [Vector(v) for v in verts]
        if facing:
            seen = sum(((verts[a] - verts[f[0]]).cross(verts[b] - verts[f[0]]) for f in faces for a, b in zip(f[1:], f[2:])), Vector())
            if seen.dot(Vector(facing)) < 0: faces = [tuple(reversed(f)) for f in faces]
        elif not sheet:
            middle = sum(verts, Vector()) / len(verts); volume = 0
            for f in faces:
                for a, b in zip(f[1:], f[2:]): volume += (verts[f[0]] - middle).dot((verts[a] - middle).cross(verts[b] - middle))
            if (volume < 0) != hollow: faces = [tuple(reversed(f)) for f in faces]
        base = len(self.verts); self.verts += verts
        for n, f in enumerate(faces):
            corner = [colors[i] for i in f]
            if tweak: corner = tweak(n, f, corner)
            self.faces.append(tuple(base + i for i in f)); self.colors.append(corner); self.triangles += len(f) - 2

    def build(self, name, root, mat):
        data = bpy.data.meshes.new(name); data.from_pydata([p(v) for v in self.verts], [], self.faces); data.update()
        o = bpy.data.objects.new(name, data); bpy.context.collection.objects.link(o); o.parent = root
        data.materials.append(mat)
        attribute = data.color_attributes.new(name='Color', type='FLOAT_COLOR', domain='CORNER')
        for face, corner in zip(data.polygons, self.colors):
            face.use_smooth = False
            for loop, c in zip(face.loop_indices, corner): attribute.data[loop].color = (*c, 1)
        data.color_attributes.active_color = attribute
        return o

ASSETS = []; MADE = {}
def asset(name, limit, parts, two_sided=False):
    """parts: {child suffix: Part}. Keeps to the ceiling on triangles."""
    root = bpy.data.objects.new(name, None); bpy.context.collection.objects.link(root)
    root.empty_display_size = 1.5
    mat = material('Sequoia_Leaves', True) if two_sided else material('Sequoia_Vertex_Color')
    for suffix, part in parts.items(): part.build(f'{name}_{suffix}', root, mat)
    triangles = sum(part.triangles for part in parts.values())
    print(f'ASSET {name}: ' + ', '.join(f'{s} {q.triangles}' for s, q in parts.items()) + f', total {triangles} of {limit}')
    if triangles > limit and '--draft' not in ARGS: raise RuntimeError(f'{name} has {triangles} triangles, over its {limit}')
    MADE[name] = parts
    ASSETS.append({'name': name, 'root': root, 'triangles': triangles})
    return root

def jitter(rng, amount):
    """Each face a slightly different tone of the same colour."""
    def tweak(n, f, corner):
        k = 1 + rng.uniform(-amount, amount)
        return [tint(c, k) for c in corner]
    return tweak


# --- Lofts --------------------------------------------------------------------
# A row is a list of (key, position, colour) around a trunk. Rows need not have
# the same number of points: points with the same key are joined, and whatever
# lies between two joined points is filled with triangles.

def loft(rows, closed=True, skip=None):
    verts = []; colors = []; faces = []; keys = []; at = []
    for row in rows:
        at.append(list(range(len(verts), len(verts) + len(row))))
        for key, pos, col in row: keys.append(key); verts.append(Vector(pos)); colors.append(col)
    for a, b in zip(at, at[1:]):
        # (A plate's one point where its row is plain joins the first of its two in the next.)
        name = {i: keys[i] for i in a + b}
        if not {keys[i] for i in a} & {keys[i] for i in b}: name.update({i: ('l', k[1]) for i, k in name.items() if k[0] == 'm'})
        shared = {name[i] for i in a} & {name[i] for i in b}
        ia = [n for n, i in enumerate(a) if name[i] in shared]; ib = [n for n, i in enumerate(b) if name[i] in shared]
        # Both rows go round the same way, so the shared points come in the same order, from the first.
        shift = next(k for k, n in enumerate(ib) if name[b[n]] == name[a[ia[0]]]); ib = ib[shift:] + ib[:shift]
        spans = len(ia) if closed else len(ia) - 1
        def run(row, start, end):
            if closed and end <= start: end += len(row)
            return [row[n % len(row)] for n in range(start, end + 1)]
        for k in range(spans):
            A = run(a, ia[k], ia[(k + 1) % len(ia)]); B = run(b, ib[k], ib[(k + 1) % len(ib)])
            if len(A) == 2 and len(B) == 2: faces.append((A[0], A[1], B[1], B[0])); continue
            i = j = 0
            while i < len(A) - 1 or j < len(B) - 1:
                da = (verts[A[i + 1]] - verts[B[j]]).length if i < len(A) - 1 else math.inf
                db = (verts[A[i]] - verts[B[j + 1]]).length if j < len(B) - 1 else math.inf
                if da <= db: faces.append((A[i], A[i + 1], B[j])); i += 1
                else: faces.append((A[i], B[j + 1], B[j])); j += 1
    if skip: faces = [f for f in faces if not skip({keys[i] for i in f})]
    return verts, faces, colors, keys, at

def tube(part, points, radii, color, n=5, tweak=None, cap_start=False, cap_end=True, squash=1.0):
    """A limb along points. A last radius of 0 brings it to a point. color:
    one for all, or one a point. Open ends are for the ones buried in a trunk."""
    points = [Vector(q) for q in points]; colors_at = color if isinstance(color, list) else [color] * len(points)
    tangent = (points[1] - points[0]).normalized()
    u = tangent.cross(UP if abs(tangent.y) < .9 else Vector((1, 0, 0))).normalized()
    verts = []; colors = []; rings = []
    for j, (q, r) in enumerate(zip(points, radii)):
        along = (points[min(j + 1, len(points) - 1)] - points[max(0, j - 1)]).normalized()
        u = (u - along * u.dot(along)).normalized(); v = along.cross(u)
        if r <= 0: rings.append([len(verts)]); verts.append(q); colors.append(colors_at[j]); continue
        rings.append(list(range(len(verts), len(verts) + n)))
        for i in range(n):
            a = TAU * (i + .5 * (j % 2)) / n
            verts.append(q + r * (math.cos(a) * u + math.sin(a) * v * squash)); colors.append(colors_at[j])
    faces = []
    for j, (a, b) in enumerate(zip(rings, rings[1:])):
        for i in range(n):
            if len(b) == 1: faces.append((a[i], a[(i + 1) % n], b[0]))
            elif j % 2 == 0: faces += [(a[i], a[(i + 1) % n], b[i]), (a[(i + 1) % n], b[(i + 1) % n], b[i])]
            else: faces += [(a[i], a[(i + 1) % n], b[(i + 1) % n]), (a[i], b[(i + 1) % n], b[i])]
    if cap_start: faces.append(tuple(reversed(rings[0])))
    if cap_end and len(rings[-1]) > 1: faces.append(tuple(rings[-1]))
    part.add(verts, faces, colors, tweak)


# --- Foliage ------------------------------------------------------------------

# (shaded, lit) for each hue of a clump.
OLIVE = ((.048, .075, .024), (.165, .205, .060))
GREEN = ((.034, .078, .030), (.112, .196, .068))
BLUE = ((.027, .073, .050), (.088, .184, .116))
YELLOWER = ((.066, .082, .022), (.225, .235, .063))

def cloud(part, rng, center, radius, height, hue, out=None, m=5, tilt=.1, stretch=1.25):
    """A billow of foliage: a domed top over a rim of uneven points, and a
    rounder underside than a mushroom's, since it is mostly seen from below.
    A little longer around the trunk (across out) than toward it. 6m triangles."""
    center = Vector(center); shaded, lit = hue; tone = rng.uniform(.9, 1.12)
    out = Vector((out[0], 0, out[2])) if out else Vector()
    if out.length > 0: out.normalize()
    across = Vector((-out.z, 0, out.x)); turn = rng.uniform(0, TAU); verts = []; colors = []
    lean = heading(rng.uniform(0, TAU)) * rng.uniform(0, .28) + out * tilt
    def place(a, r, h):
        flat = Vector((math.cos(a), 0, math.sin(a))) * r; flat += across * flat.dot(across) * (stretch - 1)
        return center + flat + UP * (h * height - flat.dot(lean))
    def point(a, r, h, light): verts.append(place(a, radius * r, h)); colors.append(mix(shaded, lit, light))
    for i in range(m):
        point(turn + TAU * (i + rng.uniform(-.18, .18)) / m, rng.uniform(.92, 1.12), rng.uniform(-.34, -.06), rng.uniform(.6, .95))
        point(turn + TAU * (i + .5 + rng.uniform(-.12, .12)) / m, rng.uniform(.74, .92), rng.uniform(-.08, .16), rng.uniform(.18, .42))
    for i in range(m): point(turn + TAU * (i + rng.uniform(-.14, .14)) / m, rng.uniform(.52, .72), rng.uniform(.5, .76), rng.uniform(.5, .8))
    point(rng.uniform(0, TAU), rng.uniform(0, .25), rng.uniform(.86, 1.06), rng.uniform(.85, 1.05))
    point(rng.uniform(0, TAU), rng.uniform(0, .2), -rng.uniform(.5, .66), .12)
    rim, shoulder, top, under = 0, 2 * m, 3 * m, 3 * m + 1; faces = []
    for i in range(m):
        tip, notch, tip2 = rim + 2 * i, rim + 2 * i + 1, rim + (2 * i + 2) % (2 * m); s, s2 = shoulder + i, shoulder + (i + 1) % m
        faces += [(tip, notch, s), (notch, s2, s), (notch, tip2, s2), (s, s2, top), (notch, tip, under), (tip2, notch, under)]
    part.add(verts, faces, [tint(c, tone) for c in colors], jitter(rng, .1))

def billow(part, rng, center, size, hue, out, extra=2, hue2=None):
    """A few clouds heaped together: a big one, and smaller ones against its shoulders and foot."""
    center = Vector(center); out = Vector((out[0], 0, out[2])).normalized(); across = Vector((-out.z, 0, out.x)); turn = rng.choice((-1, 1))
    cloud(part, rng, center, size, size * rng.uniform(.82, .95), hue, out)
    spots = ((across * turn * .95 - out * .25, .1, .74), (across * -turn * .85 + out * .1, -.42, .68), (-out * .7, .62, .66), (out * .55 + across * turn * .3, -.55, .55))
    for k in range(extra):
        flat, h, r = spots[k]; r *= size * rng.uniform(.9, 1.1)
        cloud(part, rng, center + flat * size + UP * h * size, r, r * rng.uniform(.8, .95), (hue2 or hue) if k == 0 else hue, out, m=4 if r < 1.5 else 5)


# --- Sequoia trunks -----------------------------------------------------------

CINNAMON = (.460, .152, .058); RUST = (.375, .102, .036)  # ridges, low on the trunk
ROSY = (.540, .262, .160)                                  # and high up
GROOVE = (.105, .028, .012); GROOVE_HIGH = (.230, .084, .046)
CHAR = (.022, .018, .016); ASH = (.075, .066, .058)
SCORCHED = (.085, .040, .024)
SILVER = (.330, .292, .248); SILVER_DARK = (.165, .140, .116)

class Trunk:
    """A great sequoia's trunk: rings of bark plates between deep grooves, on
    broad root swells. Each of its flutes is a plate (two points, l and r) and
    the groove (g) after it; higher up each plate narrows to a ridge (m), some
    sooner than others, and at the top the grooves go too. Above dead, the
    bark is gone and the wood silver."""
    def __init__(self, seed, radius, axis, swells, scars, depth, flutes=14, twist=.16, dead=None):
        self.rng = rng = random.Random(seed); self.radius = radius; self.axis = axis; self.scars = scars; self.depth = depth; self.flutes = flutes; self.twist = twist
        # The first plate faces +Z, where the fire scar goes; with one behind too, the middle plate faces -Z.
        half = flutes // 2; weights = [rng.uniform(.72, 1.3) for _ in range(flutes)]; wide = 1.15
        groups = [weights[1:half], weights[half + 1:]] if len(scars) > 1 else [weights[1:]]
        free = (flutes - wide * len(groups)) / len(groups); weights = []
        for group in groups: weights += [wide] + [w * free / sum(group) for w in group]
        self.edge = []; a = -wide / 2
        for w in weights: self.edge.append((a * TAU / flutes, w * TAU / flutes)); a += w
        self.swells = swells
        self.wave = ripple(rng, ((2, .11, .02), (3, -.17, .018), (5, .23, .012)))
        self.wander = ripple(rng, ((3, .21, .035), (4, -.33, .025)))
        self.bulge = [rng.uniform(-.018, .03) for _ in range(flutes)]
        self.tone = [rng.uniform(.84, 1.14) for _ in range(flutes)]
        self.narrow = [rng.choice((9.5, 12.5, 17.5)) for _ in range(flutes)]
        self.dead = [(dead or math.inf) + rng.uniform(-3, 3) for _ in range(flutes)]
        self.deep = [(rng.uniform(.6, 1.25), rng.uniform(0, TAU), rng.uniform(.16, .3)) for _ in range(flutes)]

    def inset(self, y): return .17 + .012 * max(0, y - 3)  # of a plate's edges, as a part of its flute

    def swell(self, angle, y):
        """The root swells: broad lobes, fading out a few metres up."""
        total = 0
        for center, size, width in self.swells:
            d = (angle - center + math.pi) % TAU - math.pi
            total += size * math.exp(-(d / width) ** 2)
        return total * math.exp(-max(0, y) / 2.1)

    def spread(self, d, y):
        """Makes room for the scars: the bark parts to either side, until the
        edges of the scar's own plate lie just outside its lips."""
        for back, scar in enumerate(self.scars):
            e = (d - math.pi * back + math.pi) % TAU - math.pi; reach = math.pi / len(self.scars); half = scar['half'](y)
            edge = self.edge[0][1] * (.5 - self.inset(y)); lips = math.asin(min(.9, (half + .42 * clamp(half / .3)) / self.radius(y)))
            if abs(e) < reach and lips > edge: d += math.copysign((lips - edge) * (1 - abs(e) / reach) / (1 - edge / reach), e)
        return d

    def at(self, d, y, out=0.0):
        """The point on the bark at angle d from +Z (toward -X), moved out."""
        angle = self.spread(d, y) + self.wander(d, y) * .55 * step(1, 9, y) + self.twist * step(6, 40, y)
        r = self.radius(y) * (1 + self.wave(d, y)) * (1 + self.swell(d, y)) + out
        return self.axis(y) + Vector((-math.sin(angle), 0, math.cos(angle))) * r

    def groove(self, k, y):
        size, phase, f = self.deep[k]
        return self.depth(y) * size * (.72 + .42 * math.sin(phase + f * y))

    def paint(self, k, y, groove=False, soot=0.0):
        high = step(7, 40, y)
        if y > self.dead[k]: return tint(SILVER_DARK if groove else SILVER, self.tone[k])
        if groove: c = mix(GROOVE, GROOVE_HIGH, high)
        else:
            c = mix(mix(RUST, CINNAMON, .5 + .5 * math.sin(k * 2.4 + y * .31)), ROSY, high)
            c = tint(c, self.tone[k] * (1 + .07 * math.sin(k * 5.1 + y * 1.3)))
        return mix(tint(c, .8 + .2 * step(-.3, 2.2, y)), CHAR, soot)

    def row(self, y, kind='grooved', scars=None, soot=None):
        """kind: grooved (plates or ridges, and the grooves between), plain
        (a point a flute) or coarse (one every other). scars(self, which, y) gives the points of an
        open scar, which go in the middle of its plate."""
        row = []; grime = (lambda d: soot(d, y)) if soot else (lambda d: 0.0)
        for k, (start, width) in enumerate(self.edge):
            out = self.bulge[k] * self.radius(y)
            plate = kind == 'grooved' and y < self.narrow[k]
            if kind in ('grooved', 'plain') and not plate or kind == 'coarse' and k % 2 == 0:
                d = start + width / 2; row.append((('m', k), self.at(d, y, out), self.paint(k, y, soot=grime(d))))
            elif plate:
                which = next((n for n in range(len(self.scars)) if scars and k == n * self.flutes // 2), None)
                inset = self.inset(y)
                for s, f in (('l', inset), ('r', 1 - inset)):
                    if s == 'r' and which is not None: row += scars(self, which, y)
                    d = start + width * f; row.append(((s, k), self.at(d, y, out), self.paint(k, y, soot=grime(d))))
            if kind == 'grooved':
                d = start + width; row.append((('g', k), self.at(d, y, -self.groove(k, y)), self.paint(k, y, True, grime(d))))
        return row

    def build(self, part, rows, skip=None):
        verts, faces, colors, keys, at = loft(rows, skip=skip)
        faces += [tuple(reversed(at[0])), tuple(at[-1])]; rng = self.rng
        def tweak(n, f, corner):
            kinds = [keys[i][0] for i in f]; k = 1 + rng.uniform(-.09, .09)
            # The walls of a groove are in shade right up to the edge of the plate.
            if 'g' in kinds: corner = [c if kind == 'g' else tint(c, .86 if kind == 'm' else .55) for c, kind in zip(corner, kinds)]
            return [tint(c, k) for c in corner]
        part.add(verts, faces, colors, tweak)

def recess(trunk, which, y):
    """A fire scar at one height: rolled lips of new bark around a charred
    hollow. One that is open goes right through, and only has lips here."""
    scar = trunk.scars[which]
    if y > scar['top'] + 1e-6: return []
    if y >= scar['top'] - 1e-6: return [(('a', which), trunk.at(math.pi * which, y, -.04), CHAR)]
    half = scar['half'](y); base = trunk.axis(y); r = trunk.radius(y) * (1 + trunk.swell(math.pi * which, y)); face = -1 if which else 1; shift = scar['drift'](y)
    def at(x, out): return Vector((base.x + (shift + x) * face, y, base.z + (math.sqrt(max(.1, r * r - x * x)) + out) * face))
    charred = mix(CHAR, SCORCHED, .35); lip = mix(tint(CINNAMON, .95), CHAR, .25)
    if scar.get('open'): return [(('L', which), at(half + .1, .12), lip), (('R', which), at(-half - .1, .14), lip)]
    deep = scar['deep'](y)
    return [(('L', which), at(half + .16, .10), lip), (('i', which), at(half * .82, -deep * .55), charred), (('b', which), at(-half * .05, -deep), CHAR),
            (('j', which), at(-half * .82, -deep * .5), charred), (('R', which), at(-half - .16, .12), lip)]

def limb_path(trunk, y, a, reach, sag, lift, crook, start=.5):
    """A crooked limb out of the trunk: level or sagging at first, then an elbow, then up."""
    d = heading(a); side = Vector((-d.z, 0, d.x)); r = trunk.radius(y); base = trunk.axis(y); span = reach - r
    return [base + d * r * start,
            base + d * r * 1.05 - UP * .12 * abs(sag),
            base + d * (r + span * .42) - UP * sag + side * crook * span,
            base + d * (r + span * .80) + UP * lift * .30 + side * crook * span * .35,
            base + d * (r + span) + UP * lift - side * crook * span * .4]

def limb(part, rng, path, r0, color, tip=.0, n=5, collar=1.55):
    k = len(path) - 1
    radii = [r0 * collar * 1.1, r0 * collar * .92] + [r0 * (1 - .62 * i / (k - 1)) for i in range(1, k)]; radii[-1] = tip
    tube(part, path, radii, [mix(color, tint(ROSY, .8), .2 * i / k) for i in range(k + 1)], n=n, tweak=jitter(rng, .14))


# 1. The giant ---------------------------------------------------------------

def sequoia_giant():
    rng = random.Random(6401); wood = Part(); leaves = Part()
    radius = curve([(-3.5, 4.9), (-1.2, 4.6), (0, 4.05), (.9, 3.32), (2.2, 3.0), (4, 2.92), (5.9, 2.84), (7.4, 2.78), (9.8, 2.7), (13, 2.6), (24, 2.32), (35, 2.02), (43, 1.62), (51, 1.12), (57, .72), (61, .42)])
    axis = lambda y: Vector((.55 * math.sin(max(0, y) / 19), y, -.42 * math.sin(max(0, y) / 26)))
    swells = [(.95, .27, .30), (1.95, .18, .22), (2.75, .28, .28), (3.75, .20, .24), (4.6, .30, .28), (5.45, .17, .22)]
    scar = {'top': 7.4, 'half': curve([(-1.2, 1.28), (0, 1.2), (.9, 1.1), (2.2, .95), (4, .68), (5.9, .3), (7.4, 0)]),
            'deep': curve([(-1.2, 1.9), (0, 1.8), (2.2, 1.35), (4, 1.0), (5.9, .55), (7.4, 0)]), 'drift': curve([(0, 0), (2.2, .06), (4, -.05), (5.9, .05), (7.4, 0)])}
    trunk = Trunk(6402, radius, axis, swells, [scar], depth=curve([(-3.5, 0), (-1.2, .30), (0, .40), (4, .36), (12, .30), (30, .24), (45, .14), (60, 0)]))
    def soot(d, y):
        """Scorched bark around the scar, in a tongue above it."""
        d = abs((d + math.pi) % TAU - math.pi); wide = .42 - .02 * y
        return .82 * (1 - d / wide) ** .7 * step(-.5, 2, y) * (1 - step(7, 12.5, y)) if d < wide else 0.0
    rows = [trunk.row(-3.5, 'plain')]
    for y in (-1.2, 0, .9, 2.2, 4, 5.9, 7.4): rows.append(trunk.row(y, 'grooved', recess, soot))
    rows.append(trunk.row(9.8, 'grooved', None, soot))
    for y in (13, 18, 23.5, 29.5, 36): rows.append(trunk.row(y))
    for y in (43, 51): rows.append(trunk.row(y, 'plain'))
    for y in (57, 61): rows.append(trunk.row(y, 'coarse'))
    trunk.build(wood, rows)

    # The limbs: (height, direction, reach, thickness, sag, lift, crook).
    limbs = [(27.0, 3.55, 5.6, .52, .5, 2.6, .16), (29.6, .55, 6.7, .88, .35, 5.2, -.13), (32.0, 5.05, 5.8, .60, .7, 2.6, .18), (34.2, 2.2, 6.6, .80, .2, 4.6, .15),
             (37.4, 3.95, 6.5, .72, .3, 4.0, -.17), (39.2, 1.25, 6.0, .58, .5, 3.0, .13), (42.0, 5.75, 6.5, .70, .1, 4.4, .14), (44.6, 2.9, 6.2, .55, .3, 3.4, -.14),
             (47.4, 4.5, 5.5, .48, .1, 3.6, .12), (49.4, .85, 5.5, .46, .2, 3.2, -.12), (52.0, 1.95, 4.7, .38, .0, 3.0, .1), (53.6, 5.4, 4.3, .36, .0, 2.8, -.1), (56.0, 3.5, 3.6, .30, .0, 2.6, .1)]
    hues = [GREEN, BLUE, OLIVE, GREEN, BLUE, GREEN, YELLOWER, BLUE, GREEN, OLIVE, BLUE, GREEN, OLIVE]
    for i, (y, a, reach, r0, sag, lift, crook) in enumerate(limbs):
        path = limb_path(trunk, y, a, reach, sag, lift, crook); limb(wood, rng, path, r0, tint(CINNAMON, .92))
        d = heading(a); hue = hues[i]; size = 1 + .12 * step(28, 40, y) - .2 * step(46, 58, y); side = Vector((-d.z, 0, d.x))
        billow(leaves, rng, path[4] + UP * .3, 2.3 * size, hue, d, 3 if i % 3 else 2, hues[(i * 5 + 3) % 13])
        cloud(leaves, rng, path[2].lerp(path[3], .45) + UP * rng.uniform(1.0, 1.6) - side * .9, 1.7 * size, 1.5 * size, hue, d, m=4)
    # The rounded, broken top: clumps around the last of the trunk, and a dead spike through them.
    for (x, y, z, r, hue) in ((1.9, 57.6, 1.5, 2.3, GREEN), (-2.2, 58.4, .5, 2.2, BLUE), (.7, 59.0, -2.3, 2.2, GREEN), (.4, 61.4, .3, 2.2, BLUE), (-.8, 60.0, 2.0, 1.7, YELLOWER), (2.0, 60.4, -.9, 1.6, OLIVE)):
        cloud(leaves, rng, axis(y) + Vector((x, 0, z)), r, r * .92, hue, (x, 0, z))
    top = axis(61)
    tube(wood, [top - UP * 1.2, top + Vector((-.55, 1.5, -.7)), top + Vector((-.95, 3.0, -1.1))], [.34, .22, 0], [SILVER_DARK, SILVER, SILVER], n=4, tweak=jitter(rng, .12))
    return asset('Sequoia_Giant', 3800, {'Wood': wood, 'Foliage': leaves})

sequoia_giant()


# 2. The ancient ---------------------------------------------------------------

def sequoia_ancient():
    rng = random.Random(6501); wood = Part(); leaves = Part()
    radius = curve([(-3.5, 5.3), (-1.4, 5.0), (0, 4.42), (.9, 3.64), (2.2, 3.34), (4.2, 3.16), (6.2, 3.05), (7.8, 2.98), (9.4, 2.9), (13, 2.76), (20, 2.5), (28, 2.26), (36, 1.86), (42, 1.4), (47, .98)])
    axis = lambda y: Vector((-.9 * math.sin(max(0, y) / 24), y, .5 * math.sin(max(0, y) / 17)))
    swells = [(.75, .24, .26), (1.6, .30, .28), (2.35, .22, .24), (3.95, .22, .26), (4.75, .32, .30), (5.55, .22, .24)]
    # Wide enough for a car to drive through (HOLLOW in logs.mjs is its solid part).
    scars = [{'open': True, 'top': 9.4, 'half': curve([(-1.4, 2.1), (0, 2.05), (.9, 2.02), (2.2, 1.98), (4.2, 1.6), (6.2, 1.08), (7.8, .55), (9.4, 0)]), 'drift': curve([(0, 0), (4.2, .12), (7.8, -.06), (9.4, 0)])},
             {'open': True, 'top': 7.8, 'half': curve([(-1.4, 2.05), (0, 2.0), (.9, 1.98), (2.2, 1.94), (4.2, 1.45), (6.2, .78), (7.8, 0)]), 'drift': curve([(0, 0), (4.2, -.1), (7.8, 0)])}]
    trunk = Trunk(6502, radius, axis, swells, scars, depth=curve([(-3.5, 0), (-1.4, .34), (0, .46), (4, .42), (12, .34), (30, .28), (42, .2), (47, .1)]), twist=-.22, dead=41)
    def soot(d, y):
        total = 0
        for back, top in ((0, 15.5), (1, 12)):
            e = abs((d - math.pi * back + math.pi) % TAU - math.pi); wide = .55 - .02 * y
            if e < wide: total = max(total, .85 * (1 - e / wide) ** .7 * step(-.5, 2, y) * (1 - step(top - 6, top, y)))
        return total
    heights = (-1.4, 0, .9, 2.2, 4.2, 6.2, 7.8, 9.4)
    rows = [trunk.row(-3.5, 'plain')] + [trunk.row(y, 'grooved', recess, soot) for y in heights] + [trunk.row(12.2, 'grooved', None, soot)]
    rows += [trunk.row(y) for y in (17, 23, 29.5, 36, 42)] + [trunk.row(47, 'coarse')]
    trunk.build(wood, rows, skip=lambda keys: any(keys <= {('L', w), ('R', w), ('a', w)} and {('L', w), ('R', w)} <= keys for w in (0, 1)))
    # The hollow: a charred passage from one scar to the other, wider and higher
    # inside; it goes straight in at first, clear of the grooves outside.
    rings = []; DEEP = .66
    for z in (1, DEEP, .34, -.34, -DEEP, -1):
        which = 0 if z > 0 else 1; scar = scars[which]; left = []; right = []; apex = None; tall = scars[0]['top'] - .55 * (1 - z) * (scars[0]['top'] - scars[1]['top'])
        for j, y in enumerate(heights):
            if abs(z) == 1:
                points = recess(trunk, which, y)
                if len(points) == 1: apex = (('A',), points[0][1], CHAR)
                if len(points) == 2:
                    # (Seen from behind, left is right.)
                    a, b = (points[0], points[1]) if z > 0 else (points[1], points[0])
                    left.append((('L', j), a[1], ASH if j < 2 else mix(CHAR, ASH, .4))); right.append((('R', j), b[1], ASH if j < 2 else mix(CHAR, ASH, .4)))
            elif abs(z) == DEEP:
                if scar['half'](y) > 0:
                    c = axis(y); x = c.x + scar['drift'](y) * (1 if z > 0 else -1); half = scar['half'](y) + .04; deep = c.z + z * radius(y)
                    left.append((('L', j), (x + half, y, deep), mix(CHAR, ASH, .2))); right.append((('R', j), (x - half, y, deep), mix(CHAR, ASH, .2)))
            elif j < len(heights) - 1:
                t = y / 9.4; half = (2.12 - .56 * step(.35, 1, t)) * rng.uniform(.94, 1.06); c = axis(y); col = mix(mix(CHAR, ASH, rng.random() * .7), SCORCHED, .5 * rng.random())
                rise = 1.1 * t
                left.append((('L', j), (c.x + half, y + rise, c.z + z * radius(y)), col)); right.append((('R', j), (c.x - half, y + rise, c.z + z * radius(y)), col))
        if abs(z) == DEEP: apex = (('A',), axis(scar['top'] + .5) + Vector((0, 0, z * radius(scar['top']))), CHAR)
        if abs(z) == .34: apex = (('A',), axis(10.9) + Vector((0, 0, z * 2.4)), CHAR)
        rings.append(left + [apex] + right[::-1])
    verts, faces, colors, keys, at = loft(rings)
    shade = jitter(rng, .2); wood.add(verts, faces, [tint(c, 1.7) for c in colors], shade, hollow=True)

    # Its second trunk: one gigantic limb, out and then straight up.
    r = radius(28); b = axis(28)
    arm = [b + Vector((r * .4, -.8, .2)), b + Vector((r * 1.12, -.35, .3)), b + Vector((4.3, -.25, .9)), b + Vector((5.9, 1.5, .7)), b + Vector((6.15, 5.4, .2)), b + Vector((5.6, 10.2, -.5)), b + Vector((6.0, 14.6, -.2)), b + Vector((5.7, 18.6, .2))]
    bark = [tint(CINNAMON, .92), tint(CINNAMON, .95), CINNAMON, mix(CINNAMON, ROSY, .4), mix(CINNAMON, ROSY, .7), ROSY, ROSY, ROSY]
    tube(wood, arm, [1.95, 1.55, 1.2, 1.25, 1.02, .78, .48, 0], bark, n=8, tweak=jitter(rng, .16))
    def branch(base, a, span, r0, sag, lift, crook):
        d = heading(a); side = Vector((-d.z, 0, d.x)); base = Vector(base)
        path = [base, base + d * span * .45 - UP * sag + side * crook * span, base + d * span * .82 + UP * lift * .35, base + d * span + UP * lift]
        tube(wood, path, [r0 * 1.25, r0 * .85, r0 * .6, 0], tint(CINNAMON, .95), n=5, tweak=jitter(rng, .14)); return path
    # Foliage: heavy on that side, thin and low on the other.
    for (j, up, a, span, size, hue, extra) in ((4, -1.0, .4, 2.6, 2.1, BLUE, 2), (4, 1.6, 5.1, 2.7, 2.2, GREEN, 3), (5, -.6, 1.5, 2.9, 2.3, OLIVE, 3), (5, 1.8, 5.9, 2.5, 2.2, GREEN, 2), (6, -.4, 3.9, 2.3, 2.1, BLUE, 2), (6, 1.5, 1.0, 1.9, 1.9, GREEN, 2)):
        path = branch(arm[j] + UP * up, a, span, .36, .1, 1.6, rng.choice((-.12, .12))); billow(leaves, rng, path[-1], size, hue, heading(a), extra)
    billow(leaves, rng, arm[7] - UP * .5, 2.1, YELLOWER, (1, 0, 0), 3, GREEN)
    limbs = [(25.6, 2.55, 5.8, .55, .7, 1.7, .16, OLIVE, 2.1, 3), (30.5, 4.05, 6.0, .72, .4, 3.4, -.16, BLUE, 2.4, 3), (31.8, 1.95, 5.7, .62, .3, 3.2, .15, GREEN, 2.3, 3), (35.0, 3.1, 5.6, .58, .4, 3.0, .15, GREEN, 2.3, 3),
             (37.6, 4.8, 4.9, .5, .2, 2.8, -.12, OLIVE, 2.2, 2), (39.0, 1.6, 4.6, .46, .1, 2.8, .12, BLUE, 2.1, 2), (41.2, 3.5, 3.9, .38, .0, 2.4, .1, GREEN, 1.9, 2)]
    for (y, a, reach, r0, sag, lift, crook, hue, size, extra) in limbs:
        path = limb_path(trunk, y, a, reach, sag, lift, crook); limb(wood, rng, path, r0, tint(CINNAMON, .92)); d = heading(a)
        billow(leaves, rng, path[4] + UP * .3, size, hue, d, extra)
        cloud(leaves, rng, path[2] + UP * 1.3, 1.5, 1.3, hue, d, m=4)
    # The dead top forks into silver prongs, and stubs of lost limbs.
    top = axis(47); bone = [SILVER_DARK, SILVER, SILVER, tint(SILVER, 1.12)]
    tube(wood, [top - UP * 1.8 + Vector((-.1, 0, .1)), top + Vector((-.75, 2.0, .3)), top + Vector((-1.0, 5.4, .1)), top + Vector((-1.7, 9.0, .4))], [.86, .6, .38, 0], bone, n=6, tweak=jitter(rng, .14))
    tube(wood, [top - UP * 1.6 + Vector((.2, 0, -.1)), top + Vector((1.25, 1.4, -.5)), top + Vector((1.75, 3.6, -.9)), top + Vector((1.45, 6.1, -1.2))], [.72, .5, .32, 0], bone, n=5, tweak=jitter(rng, .14))
    tube(wood, [top + Vector((-.9, 3.2, .2)), top + Vector((-2.3, 4.3, 1.0)), top + Vector((-2.7, 5.7, 1.2))], [.3, .2, 0], bone[1:], n=4, tweak=jitter(rng, .14))
    for (y, a, length, r0) in ((21.5, .75, 1.5, .5), (24, 5.2, 1.9, .55), (43.4, .1, 2.2, .34), (44.6, 4.4, 1.7, .3)):
        base = axis(y); d = heading(a, .25); r = radius(y)
        tube(wood, [base + d * r * .6, base + d * (r + length * .6), base + d * (r + length)], [r0 * 1.3, r0 * .9, r0 * .35], [SILVER_DARK, SILVER, SILVER], n=5, tweak=jitter(rng, .14))
    return asset('Sequoia_Ancient', 3800, {'Wood': wood, 'Foliage': leaves})

sequoia_ancient()


# --- The other trees ----------------------------------------------------------

def spray(part, rng, base, a, length, width, thick, hue, rise=0.0, lift=0.0, teeth=((.34, 1.0), (.62, .78)), tone=1.0, crest=None):
    """One branch of needles: a flat, serrated, solid fan from base along the
    angle a, its line rising by rise and curling up (or, negative, drooping)
    by lift at the tip, both × length. width × length across at its widest."""
    base = Vector(base); along = heading(a); across = Vector((-along.z, 0, along.x)); shaded, lit = hue; tone *= rng.uniform(.9, 1.1)
    def line(t): return base + along * (length * t) + UP * (length * (rise * t + lift * t * t))
    def side(sign): return [(t + rng.uniform(-.03, .03), sign * w * width * rng.uniform(.88, 1.1), .35 + .5 * t * (w > .5)) for t, w in teeth]
    outline = [(0, 0, .1)] + side(1) + [(rng.uniform(.96, 1.04), 0, 1.0)] + side(-1)[::-1]
    verts = [line(t) + across * w * length * .5 - UP * abs(w) * length * .12 for t, w, _ in outline]; colors = [mix(shaded, lit, light) for _, _, light in outline]; n = len(outline)
    verts += [line(.42) + UP * thick, line(.45) - UP * thick * .6]; colors += [crest or mix(shaded, lit, .75), tint(shaded, .85)]
    faces = []
    for i in range(n): faces += [(i, (i + 1) % n, n), ((i + 1) % n, i, n + 1)]
    part.add(verts, faces, [tint(c, tone) for c in colors], jitter(rng, .07))

def stem(part, rng, rows, axis, n, depth, ridge, groove, flare=(), blotch=None):
    """A slighter trunk: rings of n points, every other one a furrow, coming to
    a point at the last row. rows: (height, radius)."""
    wave = [rng.uniform(.93, 1.08) for _ in range(n)]; tone = [rng.uniform(.88, 1.12) for _ in range(n)]; turn = rng.uniform(0, TAU); made = []
    for j, (y, r) in enumerate(rows[:-1]):
        row = []
        for i in range(n):
            a = turn + TAU * i / n; low = 1 + .28 * clamp(1 - max(0, y) / 1.2) * (i in flare)
            c = tint(groove if i % 2 else ridge, tone[i] * rng.uniform(.93, 1.07)); c = blotch(i, y, c) if blotch else c
            row.append((i, axis(y) + heading(a) * r * wave[i] * low * (1 - depth * (i % 2)), c))
        made.append(row)
    verts, faces, colors, keys, at = loft(made)
    faces.append(tuple(reversed(at[0]))); verts.append(axis(rows[-1][0])); colors.append(ridge)
    faces += [(at[-1][i], at[-1][(i + 1) % n], len(verts) - 1) for i in range(n)]
    part.add(verts, faces, colors, jitter(rng, .07))


# 3. The young sequoia -----------------------------------------------------------

def drape(part, rng, axis, y, a, reach, width, height, hue):
    """A hanging bough on the outside of a dense crown, as a solid shield: from
    the trunk over a rounded shoulder to a toothed hem. 14 triangles."""
    out = heading(a); side = Vector((-out.z, 0, out.x)); shaded, lit = hue; tone = rng.uniform(.88, 1.14); c = axis(y)
    def at(s, r, h): return c + side * (s * width / 2 * rng.uniform(.92, 1.08)) + out * (reach * r * rng.uniform(.96, 1.04)) + UP * (h * height)
    verts = [at(0, .28, .62), at(.92, .62, .10), at(.98, .84, -.36), at(.42, .84, -.22), at(0, 1.05, -.52), at(-.46, .84, -.24), at(-1.0, .85, -.34), at(-.9, .62, .12), at(0, .84, .12), at(0, .3, -.15)]
    light = [.2, .3, .8, .35, 1.0, .35, .8, .3, .68, .05]; faces = []
    for i in range(8): faces.append((i, (i + 1) % 8, 8))
    faces += [(1, 0, 9), (2, 1, 9), (4, 2, 9), (6, 4, 9), (7, 6, 9), (0, 7, 9), (4, 3, 2), (6, 5, 4)]
    part.add(verts, faces, [tint(mix(shaded, lit, l), tone) for l in light], jitter(rng, .08))

def sequoia_young():
    rng = random.Random(6601); wood = Part(); leaves = Part(); height = 27.0
    axis = lambda y: Vector((.12 * math.sin(y / 6), y, .1 * math.sin(y / 5 + 1)))
    stem(wood, rng, [(-1.2, 1.35), (0, 1.16), (.8, .88), (2.4, .77), (5, .66), (25, 0)], axis, 10, .17, tint(CINNAMON, .95), tint(GROOVE, 1.6), flare=(0, 4, 6))
    # Boughs hung close around it in a spiral, shorter and shorter to a sharp tip.
    hues = [BLUE, BLUE, (mix(BLUE[0], GREEN[0], .4), mix(BLUE[1], GREEN[1], .4)), (mix(BLUE[0], GREEN[0], .8), mix(BLUE[1], GREEN[1], .8))]; count = 65
    reach = lambda y: 3.62 * (1 - (y - 3.4) / 23.4) ** .84 + .16
    def climb(pitch):
        ys = [3.7]
        for i in range(count): ys.append(ys[-1] + (.052 + pitch * reach(ys[-1])) * step(-3, 9, i))
        return ys
    ys = climb(next(k / 1000 for k in range(100, 200) if climb(k / 1000)[-1] >= 24.7))  # the last one meets the leader
    for i, y in enumerate(ys[:-1]):
        a = i * 2.39996; r = reach(y); drape(leaves, rng, axis, y, a, r * rng.uniform(.88, 1.08), 1.02 * r + .42, .74 * r + .75, rng.choice(hues))
    # A dark core that keeps daylight out of the crown, and the leader.
    tube(leaves, [axis(3.6), axis(10), axis(18), axis(25)], [1.9, 1.5, .85, .22], [tint(BLUE[0], .7)] * 4, n=5, cap_start=True)
    tube(leaves, [axis(24.6), axis(25.7), axis(27)], [.40, .3, 0], [BLUE[0], BLUE[1], tint(BLUE[1], 1.2)], n=5)
    return asset('Sequoia_Young', 1200, {'Wood': wood, 'Foliage': leaves})

sequoia_young()


# 4. The white fir ---------------------------------------------------------------

FROST = ((.040, .084, .070), (.140, .222, .184))
def fir_white():
    rng = random.Random(6701); wood = Part(); leaves = Part(); height = 26.0
    axis = lambda y: Vector((.05 * math.sin(y / 5), y, 0))
    lichen = lambda i, y, c: mix(c, (.27, .27, .07), .45) if (i, round(y)) in ((2, 6), (7, 3), (4, 10)) else c
    stem(wood, rng, [(-1.2, .8), (0, .68), (.9, .53), (3, .49), (6, .44), (10, .36), (16, .24), (25.4, 0)], axis, 8, .12, (.30, .268, .232), (.15, .128, .105), flare=(0, 2, 4, 6), blotch=lichen)
    tiers = 18
    for tier in range(tiers):
        t = tier / (tiers - 1); y = 5.6 + (25.0 - 5.6) * t ** .95; reach = (2.86 * (1 - t) ** .82 + .30) * (.9 if tier == 0 else 1)
        count = 7 if tier < 8 else 6 if tier < 13 else 5
        for i in range(count):
            a = tier * 2.4 + TAU * i / count + rng.uniform(-.04, .04); length = reach * rng.uniform(.96, 1.04)
            spray(leaves, rng, axis(y), a, length, 1.0 if count > 5 else 1.1, .17 * length + .2, FROST, rise=-.20, lift=.08, teeth=((.62, .92),), crest=mix(FROST[1], (.22, .29, .26), .4))
    tube(leaves, [axis(24.5), axis(25.1), axis(26)], [.24, .17, 0], [FROST[0], FROST[1], tint(FROST[1], 1.25)], n=5)
    return asset('Fir_White', 1200, {'Wood': wood, 'Foliage': leaves})

fir_white()


# 5. The sugar pine ----------------------------------------------------------------

NEEDLE = ((.044, .088, .044), (.148, .232, .102)); NEEDLE_BLUE = ((.038, .086, .056), (.122, .220, .132))
def pine_sugar():
    rng = random.Random(6801); wood = Part(); leaves = Part()
    axis = lambda y: Vector((.35 * math.sin(max(0, y) / 13), y, -.25 * math.sin(max(0, y) / 10)))
    plate, furrow = (.225, .118, .098), (.082, .042, .036)
    stem(wood, rng, [(-1.2, 1.15), (0, .98), (.9, .79), (3, .73), (7, .68), (14, .58), (24, .36), (32.2, 0)], axis, 10, .2, plate, furrow, flare=(0, 3, 6, 8))
    arms = 15
    for i in range(arms):
        t = i / (arms - 1); y = 13.8 + 17.4 * t ** .94; a = .7 + i * 2.39996 + rng.uniform(-.25, .25); d = heading(a); side = Vector((-d.z, 0, d.x))
        # The longest arms are above the middle; the top is short, flat and uneven.
        reach = (2.9 + 2.6 * step(0, .35, t) - 2.9 * step(.74, 1, t)) * rng.choice((.72, .88, 1.0, 1.0)); r = .17 - .07 * t; bend = rng.uniform(-.12, .12) * reach; base = axis(y)
        droop = rng.uniform(.0, .10) * reach * (1 - t); up = rng.uniform(.02, .12) * reach
        path = [base, base + d * reach * .4 - UP * droop * .6 + side * bend, base + d * reach * .78 - UP * droop + side * bend * .4, base + d * reach - UP * droop + UP * up]
        tube(wood, path, [r * 1.35, r, r * .7, 0], tint(plate, .95), n=3, tweak=jitter(rng, .1))
        hue = rng.choice((NEEDLE, NEEDLE_BLUE)); size = .92 + .28 * reach / 5.5
        cloud(leaves, rng, path[3] - d * .55 + UP * .12, size * 1.15, size * .62, hue, d, m=4, stretch=1.2)
        if reach > 3.4: cloud(leaves, rng, path[2] - d * .35 + side * rng.choice((-1, 1)) * .75 + UP * .1, size * .92, size * .52, hue, d, m=4, stretch=1.0)
        # Long pale cones, hanging from the tips.
        for k in range(2 if reach > 3.6 and i % 4 == 0 else 1 if reach > 2.6 else 0):
            q = path[3] - d * (.18 + .7 * k) + side * (.35 if k else -.2) - UP * .22; long = rng.uniform(.75, .95)
            tube(wood, [q, q - UP * long * .45 + d * .03, q - UP * long], [.03, .13, 0], [(.30, .19, .09), (.46, .31, .155), (.52, .36, .19)], n=3)
    for (x, y, z, r) in ((.5, 31.6, .3, 1.25), (-.7, 32.2, -.3, 1.1)): cloud(leaves, rng, axis(y) + Vector((x, 0, z)), r, r * .62, NEEDLE, (x, 0, z), m=5)
    return asset('Pine_Sugar', 1200, {'Wood': wood, 'Foliage': leaves})

pine_sugar()


# --- Fallen giants ------------------------------------------------------------

SAP = (.700, .460, .275); HEART = (.590, .225, .115); HEART_DEEP = (.430, .135, .066)
WEATHERED = (.375, .272, .218); EARTH = (.215, .135, .082); MOSS = (.125, .150, .042); DUST = (.400, .290, .195)

class Skin(tuple):
    """A log's surface colour at a point, which knows its bark and its bare wood."""
    def __new__(cls, bark, wood, bare):
        self = super().__new__(cls, wood if bare else bark); self.bark, self.wood, self.bare = bark, wood, bare
        return self

class Log:
    """A fallen trunk along Z, its bark in ridges (m) and furrows (g) that run
    along it, sunk a little; whatever would lie just under the ground goes a
    metre down instead. bare(k, z) is where the bark has gone."""
    def __init__(self, seed, radius, sunk, flutes, depth, bend=0.0, bare=None):
        self.rng = rng = random.Random(seed); self.radius = radius; self.sunk = sunk; self.depth = depth; self.bend = bend; self.bare = bare or (lambda k, z: False)
        widths = [rng.uniform(.72, 1.3) for _ in range(flutes)]; total = sum(widths); self.columns = []; a = 0
        for k, w in enumerate(widths):
            self.columns += [(('m', k), a + w / 2 / total * TAU), (('g', k), a + w / total * TAU)]; a += w / total * TAU
        self.wave = ripple(rng, ((2, .16, .022), (3, -.23, .022), (5, .31, .014)))
        self.tone = [rng.uniform(.82, 1.14) for _ in range(flutes)]; self.moss = [rng.uniform(0, TAU) for _ in range(flutes)]

    def middle(self, z): return Vector((self.bend * math.sin(z / 13), self.radius(z) - self.sunk, z))
    def down(self, v):
        if v.y < -.02: v.y = -1.05
        return v
    def at(self, a, z, out=0.0, scale=1.0):
        r = self.radius(z) * (1 + self.wave(a, z)) * scale + out; c = self.middle(z)
        return self.down(Vector((c.x + r * math.cos(a), c.y + r * math.sin(a), z)))

    def paint(self, key, a, z):
        kind, k = key; up = math.sin(a)
        bark = GROOVE if kind == 'g' else tint(mix(mix(RUST, CINNAMON, .5 + .5 * math.sin(k * 2.4 + z * .21)), WEATHERED, .12), self.tone[k])
        wood = tint(WEATHERED, self.tone[k] * (1 if kind == 'm' else .8))
        # Needles and dust gather on top, and moss in patches.
        top = step(.35, .95, up); patch = math.sin(self.moss[k] + z * .47)
        def grown(c, dust): return mix(mix(c, DUST, dust * top), MOSS, .8 * top * step(.05, .7, patch) * (1 if kind == 'm' else .7))
        return Skin(grown(bark, .34), grown(wood, .15), kind == 'm' and self.bare(k, z))

    def row(self, z, extra=(), only=None, scale=1.0, jag=None):
        """extra: more (key, angle) points; only(angle): which points this row has."""
        row = []
        for key, a in sorted(list(self.columns) + list(extra), key=lambda c: c[1]):
            if only and not only(a): continue
            if key[0] == 'cut': row.append((key, self.at(a, z), tint(RUST, .8))); continue
            out = (-.14 if self.bare(key[1], z) else 0) - (self.depth(z) * (.8 + .3 * math.sin(key[1] * 2 + z * .4)) if key[0] == 'g' and not self.bare(key[1], z) else 0)
            row.append((key, self.at(a, z + (jag(key) if jag else 0), out, scale), self.paint(key, a, z)))
        return row

    def shade(self, keys, amount=.1):
        rng = self.rng
        def tweak(n, f, corner):
            kinds = [keys[i][0] for i in f]; k = 1 + rng.uniform(-amount, amount); bare = False
            if all(isinstance(c, Skin) for c in corner):
                # A facet is bare wood or bark, never half of each.
                bare = all(c.bare for c, kind in zip(corner, kinds) if kind == 'm'); corner = [c.wood if bare else c.bark for c in corner]
            if 'g' in kinds and not bare: corner = [c if kind == 'g' else tint(c, .72) for c, kind in zip(corner, kinds)]
            return [tint(c, k) for c in corner]
        return tweak

    def peel(self, faces, keys, colors):
        """Splits each strip between a ridge and a furrow from its bare end, so
        that bark gives way to bare wood in tongues."""
        cut = []
        for f in faces:
            m = [n for n, i in enumerate(f) if keys[i][0] == 'm']
            if len(f) == 4 and len(m) == 2: n = max(m, key=lambda q: (getattr(colors[f[q]], 'bare', False), -f[q])); f = f[n:] + f[:n]; cut += [(f[0], f[1], f[2]), (f[0], f[2], f[3])]
            else: cut.append(f)
        return cut

    def loft(self, part, rows, facing=None):
        verts, faces, colors, keys, at = loft(rows, closed=facing is None); part.add(verts, faces, colors, self.shade(keys), facing=facing)

    def broken_end(self, part, z, reach, sign=1):
        """The rows that end a log in splinters around a hollow of red heartwood."""
        rng = self.rng; tall = {key: rng.uniform(0, 1) ** 1.4 * reach for key, _ in self.columns}
        outer = self.row(z, jag=lambda key: sign * tall[key])
        outer = [(key, v, mix(c, WEATHERED, .5)) for key, v, c in outer]
        inner = []; c = self.middle(z)
        for (key, a), (_, v, _) in zip(sorted(self.columns, key=lambda q: q[1]), outer):
            if key[0] == 'm': inner.append((key, self.down(Vector((c.x + (v.x - c.x) * .74, c.y + (max(v.y, -.3) - c.y) * .74, z - sign * rng.uniform(.0, .7) + sign * tall[key] * .35))), mix(HEART, SAP, rng.uniform(0, .35))))
        return outer, inner, c + Vector((0, 0, -sign * rng.uniform(.5, 1.0)))

    def finish(self, part, rows, heart):
        """Closes a loft whose last row surrounds the heartwood."""
        verts, faces, colors, keys, at = loft(rows); verts.append(heart); colors.append(HEART_DEEP); last = at[-1]; n = len(verts) - 1; keys.append(('h', 0))
        faces += [(last[i], last[(i + 1) % len(last)], n) for i in range(len(last))]
        dull = self.shade(keys); red = {i for i in last} | {n}
        def tweak(k, f, corner):
            corner = dull(k, f, corner)
            return [mix(HEART, HEART_DEEP, .3 + .5 * self.rng.random())] * len(f) if all(i in red for i in f) else corner
        part.add(verts, faces, colors, tweak)

def root_plate(part, log, z0, z1, size, roots, seed):
    """The upturned roots, from the flaring foot of the log at z0 to the earth
    of its underside at z1 (z1 < z0): returns the rows that end the log's loft
    there, and adds the roots that reach out of it."""
    rng = random.Random(seed); c = log.middle(z0); rows = []
    def ring(z, r, rough, color, only=None):
        row = []
        for key, a in log.columns:
            if only and key[0] != only: continue
            k = r * (1 + rng.uniform(-rough, rough)) * (1.08 if key[0] == 'm' else .88)
            row.append((key, log.down(Vector((c.x + k * math.cos(a), c.y + k * math.sin(a), z + rng.uniform(-.2, .2)))), tint(color if key[0] == 'm' else tint(color, .72), rng.uniform(.8, 1.2))))
        return row
    rim = size * .395
    rows = [ring(z1 + (z0 - z1) * .10, rim * .62, .10, tint(EARTH, 1.25), 'm'), ring(z1 + (z0 - z1) * .24, rim, .12, EARTH), ring(z1 + (z0 - z1) * .52, rim * .97, .08, mix(EARTH, RUST, .5))]
    for i in range(roots):
        a = TAU * (i + rng.uniform(-.3, .3)) / roots; d = Vector((math.cos(a), math.sin(a), 0)); s = Vector((-d.y, d.x, 0)); crook = rng.choice((-1, 1)) * rng.uniform(.04, .11) * size
        reach = size / 2 * rng.uniform(.96, 1.2); r = size * rng.uniform(.034, .052); zz = z1 + (z0 - z1) * rng.uniform(.14, .34); back = rng.uniform(-.10, .10) * size
        def at(q, k, b): v = c + d * q + s * crook * k; return Vector((v.x, max(v.y, -.9), zz + back * b))
        # (From inside the plate's rim, along its face, bending as it goes, to a whip end.)
        path = [at(rim * .18, -.3, -.1), at(rim * .74, .3, -.1), at((rim + reach) / 2, 1.0, .4), at(reach, .45, 1.3)]
        tube(part, path, [r * 1.5, r * 1.25, r * .8, 0], [mix(EARTH, RUST, .45), mix(EARTH, RUST, .65), mix(RUST, WEATHERED, .4), WEATHERED], n=4, tweak=jitter(rng, .15))
    return rows, Vector((c.x, c.y, z1))

def close_foot(part, log, rows, heart):
    verts, faces, colors, keys, at = loft(rows); verts.append(heart); colors.append(tint(EARTH, .8)); keys.append(('h', 0)); n = len(verts) - 1
    faces += [(at[0][(i + 1) % len(at[0])], at[0][i], n) for i in range(len(at[0]))]
    return verts, faces, colors, keys, at

def snapped_limb(part, rng, base, d, length, r0, color):
    """A limb broken off short, its end pale and slanted."""
    base = Vector(base); d = Vector(d).normalized(); side = d.cross(UP).normalized()
    tube(part, [base, base + d * length * .55 + UP * length * .06, base + d * length + side * length * .1], [r0 * 1.25, r0 * .9, r0 * .62], [color, mix(color, WEATHERED, .4), SAP], n=5, tweak=jitter(rng, .14))


# 6. The fallen giant --------------------------------------------------------------

def log_sequoia():
    wood = Part(); rng = random.Random(7101)
    gone = lambda k, z: math.sin(k * 1.26 + z * .30 + .6) + .6 * math.sin(k * 2.51 - z * .47) > .45
    log = Log(7102, curve([(-13.5, 2.5), (-11.4, 2.36), (-9, 2.24), (0, 1.95), (13.5, 1.5)]), .5, 10, lambda z: .17 - .003 * (z + 13), bend=.35, bare=gone)
    foot, heart = root_plate(wood, log, -11.6, -13.4, 7.0, 14, 7103)
    outer, inner, core = log.broken_end(wood, 12.0, 1.9)
    rows = foot + [log.row(z) for z in (-11.5, -8.8, -5.2, -1.6, 2.2, 5.8, 9.0)] + [outer, inner]
    verts, faces, colors, keys, at = close_foot(wood, log, rows, heart)
    faces = log.peel(faces, keys, colors)
    n = len(verts); verts.append(core); colors.append(HEART_DEEP); keys.append(('h', 1)); last = at[-1]; red = set(last) | {n}
    faces += [(last[i], last[(i + 1) % len(last)], n) for i in range(len(last))]; dull = log.shade(keys)
    wood.add(verts, faces, colors, lambda k, f, c: [tint(mix(HEART, HEART_DEEP, rng.random()), 1)] * len(f) if all(i in red for i in f) else dull(k, f, c))
    for z, a, length, r in ((3.6, 1.15, 1.7, .26), (7.4, 2.25, 1.3, .22), (-3.0, .55, .9, .3)):
        d = Vector((math.cos(a), math.sin(a), .35)); snapped_limb(wood, rng, log.middle(z) + Vector((math.cos(a), math.sin(a), 0)) * log.radius(z) * .8, d, length + log.radius(z) * .2, r, tint(RUST, .95))
    return asset('Log_Sequoia', 850, {'Wood': wood})

log_sequoia()


# 7. The Tunnel Log ------------------------------------------------------------------

def log_tunnel():
    wood = Part(); rng = random.Random(7201); HALF, ROOF = 5.5, 5.4
    log = Log(7202, curve([(-23, 4.8), (-20.5, 4.72), (-17, 4.68), (-5.5, 4.62), (5.5, 4.52), (14, 4.1), (23, 3.55)]), .62, 16, lambda z: .27)
    log.wave = ripple(rng, ((2, .16, .010), (3, -.23, .012), (5, .31, .008)))
    def cuts(z):
        """Where the bark meets the height of the roof, on either side."""
        found = []
        for k, (lo, hi) in enumerate(((0, math.pi / 2), (math.pi / 2, math.pi))):
            for _ in range(50):
                a = (lo + hi) / 2
                if (log.at(a, z).y < ROOF) == (k == 0): lo = a
                else: hi = a
            found.append((('cut', k), (lo + hi) / 2))
        return found
    angle = dict(log.columns)
    def exact(row):
        """The cuts at the roof's height, and no furrow between them under it."""
        (_, a), (_, b) = cuts(row[0][1].z)
        return [(key, Vector((v.x, ROOF if key[0] == 'cut' else max(v.y, ROOF + .03) if a < angle[key] < b else v.y, v.z)), c) for key, v, c in row]
    def above(z):
        (_, a), (_, b) = cuts(z); return exact(log.row(z, cuts(z), only=lambda q: a - 1e-9 <= q <= b + 1e-9))
    foot, heart = root_plate(wood, log, -20.2, -22.9, 11.0, 15, 7203)
    verts, faces, colors, keys, at = close_foot(wood, log, foot + [log.row(z) for z in (-20.0, -15.2, -10.4)] + [exact(log.row(-HALF, cuts(-HALF)))], heart)
    wood.add(verts, faces, colors, log.shade(keys))
    outer, inner, core = log.broken_end(wood, 20.4, 2.6)
    log.finish(wood, [exact(log.row(HALF, cuts(HALF)))] + [log.row(z) for z in (10.5, 15.5)] + [outer, inner], core)
    log.loft(wood, [above(z) for z in (-HALF, -1.8, 1.9, HALF)], facing=(0, 1, 0))

    # The sawn faces: bark, pale sapwood and red heartwood, ring inside ring.
    bands = ((.93, tint(RUST, .55)), (.70, SAP), (.40, mix(HEART, SAP, .22)), (0, HEART))
    def reach(z, s): h = ROOF - log.middle(z).y; return math.sqrt(max(0, (log.radius(z) * s) ** 2 - h * h))
    for z, sign in ((-HALF, 1), (HALF, -1)):
        (_, a), (_, b) = cuts(z); c = log.middle(z); row = exact(log.row(z, cuts(z)))
        angles = sorted([q for q in list(log.columns) + cuts(z)], key=lambda q: q[1]); start = next(i for i, q in enumerate(angles) if q[0] == ('cut', 1))
        edge = [row[(start + i) % len(row)][1] for i in range(len(row))]; edge = edge[:next(i for i in range(len(row)) if angles[(start + i) % len(row)][0] == ('cut', 0)) + 1]
        turn = [angles[(start + i) % len(row)][1] for i in range(len(edge))]; turn = [t if t >= b - 1e-9 else t + TAU for t in turn]
        verts = list(edge); faces = []; tones = []; n = len(edge)
        for s, _ in bands[:-1]:
            low = math.asin(clamp((ROOF - c.y) / (log.radius(z) * s))); first, last = math.pi - low, TAU + low
            for t in turn:
                q = first + (last - first) * (t - turn[0]) / (turn[-1] - turn[0]); v = Vector((c.x + log.radius(z) * s * math.cos(q), c.y + log.radius(z) * s * math.sin(q), z))
                if v.y > ROOF - 1e-4: v.y = ROOF
                if v.y < 0: v.y = min(v.y, -.3) * (1 + 1.4 * (s - .4))
                verts.append(v)
        for j, (_, color) in enumerate(bands[:-1]):
            for i in range(n - 1): faces.append((j * n + i, j * n + i + 1, (j + 1) * n + i + 1, (j + 1) * n + i)); tones.append(color)
        j = len(bands) - 1; verts.append(Vector((c.x, c.y - .3, z))); hub = len(verts) - 1
        for i in range(n - 1): faces.append((j * n + i, j * n + i + 1, hub)); tones.append(bands[-1][1])
        faces.append((j * n + n - 1, j * n, hub)); tones.append(bands[-1][1])
        wood.add(verts, faces, [(0, 0, 0)] * len(verts), lambda k, f, _: [tint(tones[k], rng.uniform(.86, 1.12))] * len(f), facing=(0, 0, sign))
    # And the roof, sawn along the grain.
    verts = []; faces = []; tones = []; lines = [s for s, _ in bands[:-1]]; zs = (-HALF, -1.8, 1.9, HALF); m = 2 * len(lines) + 2
    for z in zs:
        c = log.middle(z); right, left = (v for key, v, _ in above(z) if key[0] == 'cut')
        verts += [right] + [Vector((c.x + reach(z, s), ROOF, z)) for s in lines] + [Vector((c.x - reach(z, s), ROOF, z)) for s in reversed(lines)] + [left]
    strip = [bands[0][1], bands[1][1], bands[2][1], bands[3][1], bands[2][1], bands[1][1], bands[0][1]]
    for j in range(len(zs) - 1):
        for i in range(m - 1): faces.append((j * m + i, j * m + i + 1, (j + 1) * m + i + 1, (j + 1) * m + i)); tones.append(strip[i])
    wood.add(verts, faces, [(0, 0, 0)] * len(verts), lambda k, f, _: [tint(tones[k], rng.uniform(.88, 1.1))] * len(f), facing=(0, -1, 0))
    for z, a, length, r in ((12.2, 1.2, 2.6, .46), (17.2, 2.2, 2.2, .40), (18.6, .7, 1.8, .34), (9.2, 2.7, 1.2, .5)):
        d = Vector((math.cos(a), math.sin(a), .4)); snapped_limb(wood, rng, log.middle(z) + Vector((math.cos(a), math.sin(a), 0)) * log.radius(z) * .85, d, length + log.radius(z) * .15, r, tint(RUST, .95))
    return asset('Log_Tunnel', 1500, {'Wood': wood})

log_tunnel()


# 8. The stump ------------------------------------------------------------------------

def stump_sequoia():
    wood = Part(); rng = random.Random(7301); flutes = 9; columns = []; a = 0; widths = [rng.uniform(.75, 1.25) for _ in range(flutes)]
    for k, w in enumerate(widths): columns += [(('l', k), a + w * .16), (('r', k), a + w * .80), (('g', k), a + w)]; a += w
    columns = [(key, q / a * TAU + math.pi / 2) for key, q in columns]; tone = [rng.uniform(.85, 1.15) for _ in range(flutes)]; tall = {}
    for n, (key, a) in enumerate(columns):
        # Low where it lies open (+Z), highest at the back, splintered all the way round.
        front = .5 + .5 * math.cos(a - math.pi / 2 - .12); back = step(.94, .56, front + .05 * math.sin(3 * a))
        tall[key] = .30 + rng.uniform(0, .3) + 2.15 * back + back * (rng.uniform(.25, 1.35) if key[0] != 'g' else rng.uniform(-.35, .3))
    highest = max(tall, key=tall.get); tall[highest] = 4.2
    radius = curve([(-1, 3.2), (0, 2.96), (.7, 2.58), (4.2, 2.3)])
    def row(f, inner=False):
        made = []
        for key, a in columns:
            k = key[1]; y = f if f <= 0 else f * tall[key]; r = radius(y) * (1 + .06 * math.sin(3 * a + .6) * step(1.5, 0, y)) - (.26 if key[0] == 'g' else 0)
            if inner: r = (radius(y) - .16) * (.82 - .12 * step(1.5, 0, y))
            c = mix(tint(GROOVE, 1.1) if key[0] == 'g' else tint(CINNAMON, tone[k]), CHAR, .55 * step(.45, .8, f))
            if f == 1: c = tint(SILVER, 1.15) if not inner else tint(SILVER_DARK, .8)
            elif inner: c = mix(CHAR, SCORCHED, .6 * rng.random())
            made.append((key, (r * math.cos(a), y, r * math.sin(a)), c))
        return made
    verts, faces, colors, keys, at = loft([row(-1), row(0), row(.36), row(.78), row(1), row(1, True), row(.62, True), row(-.02, True)])
    verts.append(Vector((.2, .24, -.3))); colors.append(ASH); keys.append(('h', 0)); n = len(verts) - 1; last = at[-1]
    faces += [(last[i], last[(i + 1) % len(last)], n) for i in range(len(last))] + [tuple(reversed(at[0]))]
    def tweak(k, f, corner):
        kinds = [keys[i][0] for i in f]; q = rng.uniform(.88, 1.12)
        if max(f) < at[5][0] and 'g' in kinds: corner = [c if kind == 'g' else tint(c, .6) for c, kind in zip(corner, kinds)]
        if min(f) >= at[5][0]: q = rng.uniform(.7, 1.5)
        return [tint(c, q) for c in corner]
    wood.add(verts, faces, colors, tweak)
    return asset('Stump_Sequoia', 460, {'Wood': wood})

stump_sequoia()


# 9. The manzanita ----------------------------------------------------------------------

def bush_manzanita():
    leaves = Part(); rng = random.Random(7401); bark = (.215, .046, .026); pale = (.36, .110, .058); twigs = []; stems = 4
    for i in range(stems):
        a = TAU * i / stems + rng.uniform(-.3, .3); d = heading(a); side = Vector((-d.z, 0, d.x)); s = rng.choice((-1, 1)); reach = rng.uniform(.45, .60); top = rng.uniform(.68, .90)
        path = [Vector((d.x * .06, -.12, d.z * .06)), d * reach * .55 + UP * top * .30 + side * .09 * s, d * reach * .66 + UP * top * .66 - side * .08 * s, d * reach + UP * top]
        tube(leaves, path, [.040, .032, .022, 0], [bark, pale, bark, pale], n=3); twigs += [(path[3], a, 6), (path[2].lerp(path[3], .3), a + s * 1.4, 4)]
        end = path[1] + heading(a - s * 1.0) * rng.uniform(.24, .32) + UP * rng.uniform(.24, .36)
        tube(leaves, [path[1], end], [.020, 0], [bark, pale], n=3); twigs.append((end, a - s * 1.0, 5))
    twigs.append((Vector((0, .86, 0)), 0, 4))
    # Small, stiff leaves held upright in clusters.
    for at, a, count in twigs:
        for j in range(count):
            b = a + TAU * j / count + rng.uniform(-.35, .35); d = heading(b); long = rng.uniform(.21, .28); wide = long * .31; root = at + d * .02 - UP * rng.uniform(.02, .14); s = Vector((-d.z, 0, d.x))
            tip = root + UP * long * .74 + d * long * .67; mid = root.lerp(tip, .55) - UP * long * .05; k = rng.uniform(.86, 1.14); dark, light = (.150, .195, .108), (.325, .385, .240)
            leaves.add([root, mid + s * wide, tip, mid - s * wide], [(0, 1, 2), (0, 2, 3)], [tint(dark, k), tint(mix(dark, light, .6), k), tint(light, k), tint(mix(dark, light, .8), k)], sheet=True)
    return asset('Bush_Manzanita', 200, {'Foliage': leaves}, two_sided=True)

bush_manzanita()


# --- Seen from afar -----------------------------------------------------------
# The trees and the big logs again in a few dozen triangles, for the skyline.
# Each takes over from its full model in plain sight, so its clumps are fitted
# to the full crown (its points sorted into groups by nearness) and its colours
# are the full model's averages, adjusted by how the two render side by side.

def average(part, near=None):
    """The mean colour of a part, by area; near(centre) picks faces."""
    total = [0, 0, 0]; area = 0
    for f, corner in zip(part.faces, part.colors):
        v = [part.verts[i] for i in f]
        if near and not near(sum(v, Vector()) / len(v)): continue
        a = sum(((v[k] - v[0]).cross(v[k + 1] - v[0]).length for k in range(1, len(v) - 1))) / 2; area += a
        for c in range(3): total[c] += a * sum(q[c] for q in corner) / len(corner)
    return tuple(c / max(area, 1e-9) for c in total)

def groups(points, count, seed, squash=1.0):
    """points in count groups by nearness (k-means; squash: how much height counts)."""
    rng = random.Random(seed); flat = lambda v: Vector((v.x, v.y * squash, v.z)); middles = [flat(points[rng.randrange(len(points))])]
    while len(middles) < count: middles.append(flat(max(points, key=lambda v: min((flat(v) - m).length for m in middles))))
    for _ in range(40):
        sets = [[] for _ in middles]
        for v in points: sets[min(range(len(middles)), key=lambda i: (flat(v) - middles[i]).length)].append(v)
        middles = [sum((flat(v) for v in s), Vector()) / len(s) if s else m for s, m in zip(sets, middles)]
    return [s for s in sets if s]

def far_clump(part, rng, points, color, grow, center, tall=1.0, joined=False):
    """A lump around a group of points: a broad three-cornered foot, one corner
    away from the trunk, under a smaller crest turned between them. 8 triangles.
    joined: that corner turns in to the trunk instead, for boughs on long arms."""
    c = sum(points, Vector()) / len(points); spread = lambda values, q: sorted(values)[min(len(values) - 1, int(q * len(values)))]
    top = spread([v.y - c.y for v in points], .95) * tall; low = spread([c.y - v.y for v in points], .95) * tall; out = c - center(c.y); turn = math.atan2(out.z, out.x) + rng.uniform(-.3, .3)
    def corner(a, reach, h):
        d = heading(a); r = max(.5, spread([(v - c).dot(d) for v in points], .95)); return c + d * r * reach * grow * rng.uniform(.92, 1.1) + UP * h
    foot = [corner(turn + TAU * i / 3, 1.22, -low * rng.uniform(.35, .95)) for i in range(3)]
    if joined: foot = [center(c.y - low)] + [corner(turn + TAU * i / 6, 1.0, -low * rng.uniform(.35, .95)) for i in (-1, 1)]
    crest = [corner(turn + TAU * (i + (-1 if joined else .5)) / 3, .78, top * rng.uniform(.8, 1.25)) for i in range(3)]
    faces = [(i, (i + 1) % 3, 3 + i) for i in range(3)] + [((i + 1) % 3, 3 + (i + 1) % 3, 3 + i) for i in range(3)] + [(3, 4, 5), (2, 1, 0)]; dull = jitter(rng, .1)
    part.add(foot + crest, faces, [tint(color, .95)] * 3 + [tint(color, 1.15)] * 3, lambda n, f, corner: dull(n, f, [tint(q, .62) for q in corner] if n == 7 else corner))

def far_trunk(part, rng, rows, axis, n, colors, turn=0.0, grow=1.06):
    """A plain tapering trunk, to a point if the last radius is 0. colors(i, y)."""
    made = []; point = rows[-1][1] == 0
    for y, r in rows[:-1] if point else rows: made.append([(i, axis(y) + Vector((-math.sin(turn + TAU * i / n), 0, math.cos(turn + TAU * i / n))) * r * grow, colors(i, y)) for i in range(n)])
    verts, faces, cols, keys, at = loft(made); faces.append(tuple(reversed(at[0])))
    if point: verts.append(axis(rows[-1][0])); cols.append(colors(0, rows[-1][0])); faces += [(at[-1][i], at[-1][(i + 1) % n], len(verts) - 1) for i in range(n)]
    else: faces.append(tuple(at[-1]))
    part.add(verts, faces, cols, jitter(rng, .05))

def far_bark(full, lower=1.0, upper=1.0, scar=None, silver=math.inf):
    """The full trunk's own colour at each height, darker where the scar is."""
    def at(i, y):
        c = tint(average(full, lambda v: abs(v.y - max(1.5, y)) < 7), lower + (upper - lower) * step(5, 40, y))
        if y > silver: c = SILVER
        return mix(c, CHAR, scar[1]) if scar and i in scar[0] and y < 4 else c
    return at

def far_sequoia_giant():
    full = MADE['Sequoia_Giant']; rng = random.Random(8101); wood = Part(); leaves = Part(); axis = lambda y: Vector((.55 * math.sin(max(0, y) / 19), y, -.42 * math.sin(max(0, y) / 26)))
    far_trunk(wood, rng, [(-3.5, 5.3), (0, 4.8), (2.4, 3.15), (30, 2.2), (50, 1.22), (64, 0)], axis, 5, far_bark(full['Wood'], *TUNE['giant'][:2], scar=((0,), .55)))
    for k, g in enumerate(groups(full['Foliage'].verts, 11, 8102, 1.7)): far_clump(leaves, rng, g, tint(average(full['Foliage'], lambda v: min((v - q).length for q in g) < .9), TUNE['giant'][2]), TUNE['giant'][3], axis)
    return asset('Sequoia_Giant_Far', 140, {'Wood': wood, 'Foliage': leaves})

def far_sequoia_ancient():
    full = MADE['Sequoia_Ancient']; rng = random.Random(8201); wood = Part(); leaves = Part(); axis = lambda y: Vector((-.9 * math.sin(max(0, y) / 24), y, .5 * math.sin(max(0, y) / 17)))
    far_trunk(wood, rng, [(-3.5, 5.6), (0, 5.0), (2.6, 3.45), (30, 2.3), (47, 1.05), (56, 0)], lambda y: axis(y) - Vector((.75, 0, 0)) * step(47, 56, y), 5, far_bark(full['Wood'], *TUNE['ancient'][:2], scar=((0,), .8), silver=45))
    b = axis(28); bark = tint(mix(CINNAMON, ROSY, .5), .8 * TUNE['ancient'][1])
    tube(wood, [b + Vector((1.2, -.6, .2)), b + Vector((5.9, .9, .7)), b + Vector((5.8, 16, -.2))], [1.4, 1.2, 0], bark, n=3)
    tube(wood, [axis(46) + Vector((.2, 0, 0)), axis(53) + Vector((1.45, 0, -1.2))], [.75, 0], SILVER, n=3)
    for g in groups(full['Foliage'].verts, 10, 8202, 1.7): far_clump(leaves, rng, g, tint(average(full['Foliage'], lambda v: min((v - q).length for q in g) < .9), TUNE['ancient'][2]), TUNE['ancient'][3], axis)
    return asset('Sequoia_Ancient_Far', 140, {'Wood': wood, 'Foliage': leaves})

def far_cone(name, limit, full, stem_rows, tiers, sides, seed, tune):
    """A conifer as a few uneven cone tiers fitted to the reach of the full crown."""
    rng = random.Random(seed); wood = Part(); leaves = Part(); axis = lambda y: Vector((0, y, 0)); color = tint(average(full['Foliage']), tune[1])
    far_trunk(wood, rng, stem_rows, axis, 5, far_bark(full['Wood'], tune[0], tune[0]), turn=.4)
    def reach(lo, hi): return max((math.hypot(v.x, v.z) for v in full['Foliage'].verts if lo <= v.y <= hi), default=0)
    for k, (lo, hi) in enumerate(tiers):
        turn = rng.uniform(0, TAU); r = reach(lo - .3, lo + (hi - lo) * .35) * tune[2]; ring = [Vector((math.cos(turn + TAU * i / sides) * r * rng.uniform(.9, 1.08), lo + rng.uniform(-.25, .35) * (r > 1), math.sin(turn + TAU * i / sides) * r * rng.uniform(.9, 1.08))) for i in range(sides)]
        faces = [(i, (i + 1) % sides, sides) for i in range(sides)] + [tuple(range(sides - 1, -1, -1))]
        leaves.add(ring + [Vector((0, hi, 0))], faces, [tint(color, .98)] * sides + [tint(color, 1.05)], jitter(rng, .1))
    return asset(name, limit, {'Wood': wood, 'Foliage': leaves})

def far_pine_sugar():
    full = MADE['Pine_Sugar']; rng = random.Random(8501); wood = Part(); leaves = Part(); axis = lambda y: Vector((.35 * math.sin(max(0, y) / 13), y, -.25 * math.sin(max(0, y) / 10)))
    far_trunk(wood, rng, [(-1.2, .96), (14, .58), (32.9, 0)], axis, 5, far_bark(full['Wood'], *TUNE['sugar'][:2]), turn=.4)
    for g in groups(full['Foliage'].verts, 6, 8503, 1.25): far_clump(leaves, rng, g, tint(average(full['Foliage']), TUNE['sugar'][2]), TUNE['sugar'][3], axis, .46, True)
    return asset('Pine_Sugar_Far', 70, {'Wood': wood, 'Foliage': leaves})

def far_log_sequoia():
    full = MADE['Log_Sequoia']['Wood']; rng = random.Random(8601); wood = Part(); rows = []
    for z, r, cy in ((-12.7, 3.25, 1.95), (-11.4, 2.32, 1.85), (12.9, 1.55, 1.0)):
        c = tint(average(full, lambda v: abs(v.z - z) < 6 and v.y > .3), TUNE['log']) if z > -12 else tint(average(full, lambda v: v.z < -12), TUNE['log'])
        ring = []
        for i in range(6):
            a = TAU * (i + .5) / 6; v = Vector((r * 1.04 * math.cos(a), cy + r * 1.04 * math.sin(a), z))
            if v.y < .1: v.y = -1.05
            ring.append((i, v, tint(mix(c, DUST, .25), 1.1) if i in (1,) else c if v.y > 0 else tint(c, .7)))
        rows.append(ring)
    verts, faces, colors, keys, at = loft(rows); verts.append(Vector((0, 1.95, -13.5))); colors.append(EARTH); faces += [((at[0][(i + 1) % 6]), at[0][i], len(verts) - 1) for i in range(6)] + [tuple(at[-1])]
    red = set(at[-1])
    wood.add(verts, faces, colors, lambda k, f, c: [tint(HEART, .9)] * len(f) if set(f) == red else [tint(q, rng.uniform(.92, 1.08)) for q in c])
    return asset('Log_Sequoia_Far', 36, {'Wood': wood})

def far_log_tunnel():
    full = MADE['Log_Tunnel']['Wood']; rng = random.Random(8701); wood = Part(); bark = tint(average(full, lambda v: abs(v.z) > 7 and v.y > .3 and abs(v.x) > 2), TUNE['tunnel'])
    top = tint(average(full, lambda v: v.y > 7.4), TUNE['tunnel']); low = tint(bark, .62)
    # Six points around: feet, the height of the roof, and the crest, on either side.
    def ring(z, foot, side, crest, high): return [('a', (foot, -1.05, z), low), ('b', (side, 5.4, z), bark), ('c', (crest, high, z), top), ('d', (-crest, high, z), top), ('e', (-side, 5.4, z), bark), ('f', (-foot, -1.05, z), low)]
    ends = (ring(-5.5, 4.1, 4.35, 2.3, 8.25), ring(5.5, 4.0, 4.25, 2.2, 8.1)); earth = mix(EARTH, bark, .4)
    plate = [(k, v, earth) for k, v, _ in ring(-22.9, 5.4, 5.6, 2.9, 9.7)]
    for rows, closing in (([plate, ring(-20.3, 4.3, 4.6, 2.35, 8.45), ends[0]], earth), ([ends[1], ring(22.4, 3.3, 3.2, 1.8, 6.5)], tint(HEART, .8))):
        verts, faces, colors, keys, at = loft(rows); faces.append(tuple(reversed(at[0])) if closing is earth else tuple(at[-1])); shut = set(faces[-1])
        wood.add(verts, faces, colors, lambda k, f, c: [closing] * len(f) if set(f) == shut else [tint(q, rng.uniform(.93, 1.07)) for q in c])
    sawn = tint(mix(SAP, HEART, .55), .95)
    for end, sign in zip(ends, (1, -1)): wood.add([end[i][1] for i in (0, 1, 4, 5)], [(0, 1, 2, 3)], [sawn] * 4, facing=(0, 0, sign))
    verts, faces, colors, keys, at = loft([[q for q in end if q[0] in 'bcde'] for end in ends], closed=False); wood.add(verts, faces, colors, facing=(0, 1, 0))
    wood.add([ends[0][1][1], ends[0][4][1], ends[1][4][1], ends[1][1][1]], [(0, 1, 2, 3)], [tint(sawn, .9)] * 4, facing=(0, -1, 0))
    return asset('Log_Tunnel_Far', 56, {'Wood': wood})

# (lower bark, upper bark, leaves, size of the clumps), and so on: set by eye and by measuring the two renders.
TUNE = {'giant': (1.04, 1.12, .92, 1.12), 'ancient': (1.05, 1.08, .92, 1.1), 'sugar': (1.0, .96, .92, .92), 'young': (1.04, 1.11, 1.02), 'fir': (1.05, 1.14, 1.0), 'log': .79, 'tunnel': .94}
far_sequoia_giant(); far_sequoia_ancient()
far_cone('Sequoia_Young_Far', 70, MADE['Sequoia_Young'], [(-1.2, 1.22), (6, .68)], [(2.7, 13.5), (7.2, 17.5), (12, 21.5), (16.5, 25), (20.8, 27)], 6, 8301, TUNE['young'])
far_cone('Fir_White_Far', 70, MADE['Fir_White'], [(-1.2, .8), (6.4, .46)], [(5.0, 9.8), (8.9, 13.6), (12.7, 17.4), (16.6, 21.2), (20.4, 26)], 6, 8401, TUNE['fir'])
far_pine_sugar(); far_log_sequoia(); far_log_tunnel()


# --- Export -------------------------------------------------------------------

def export(entry):
    root = entry['root']; bpy.ops.object.select_all(action='DESELECT')
    root.select_set(True)
    for o in root.children_recursive: o.select_set(True)
    bpy.context.view_layer.objects.active = root; home = root.location.copy(); root.location = (0, 0, 0); bpy.context.view_layer.update()
    file = GLB / (entry['name'].lower().replace('_', '-') + '.glb')
    bpy.ops.export_scene.gltf(filepath=str(file), export_format='GLB', use_selection=True, export_yup=True, export_apply=True, export_extras=False,
                              export_texcoords=False, export_normals=True, export_cameras=False, export_lights=False, export_animations=False, export_skins=False, export_morph=False)
    root.location = home

for entry in ASSETS: export(entry)


# --- The editable library -------------------------------------------------------
# Side by side in one row, each far version behind its full model.

if '--no-preview' in ARGS: sys.exit(0)
import bmesh
import numpy as np
from mathutils import Matrix

def places():
    """Each full model with its far version, or None."""
    by = {e['name']: e for e in ASSETS}
    return [(e, by.get(e['name'] + '_Far')) for e in ASSETS if not e['name'].endswith('_Far')]

def across(entry):
    xs = [v.co.x for o in entry['root'].children for v in o.data.vertices]; return min(xs), max(xs)

x = 0
for full, far in places():
    lo, hi = across(full); full['root'].location = p((x - lo, 0, 0)); x += hi - lo + 6
    if far: far['root'].location = p((full['root'].location.x, 0, -60))
scene = bpy.context.scene; scene.unit_settings.system = 'METRIC'
bpy.context.preferences.filepaths.save_version = 0
bpy.ops.wm.save_as_mainfile(filepath=str(OUT / 'sequoia.blend'))


# --- The preview ----------------------------------------------------------------
# A sheet in the plane X, Y, a hundred pixels to a unit, seen straight on. Every
# row stands on one floor that only shows its shadows, tipped to the camera so
# that the models are seen a little from above. Lower rows stand nearer the
# camera, out of the shadow of the ones above.

WIDTH, HEIGHT, MARGIN, TIP = 18.8, 14.7, .56, math.radians(9)
PAPER, INK, SOFT, RULE = (.961, .957, .925), (.024, .040, .031), (.095, .125, .110), (.60, .61, .57)

def flat(name, color):
    m = bpy.data.materials.new(name); m.use_nodes = True; nodes = m.node_tree.nodes; nodes.clear()
    glow = nodes.new('ShaderNodeEmission'); glow.inputs['Color'].default_value = (*color, 1); out = nodes.new('ShaderNodeOutputMaterial')
    m.node_tree.links.new(glow.outputs[0], out.inputs['Surface']); return m
ink, soft, rule = flat('Ink', INK), flat('Soft', SOFT), flat('Rule', RULE)

def show(name, data, mat=None):
    o = bpy.data.objects.new(name, data); scene.collection.objects.link(o)
    if mat: data.materials.append(mat); o.visible_shadow = o.visible_diffuse = o.visible_glossy = False
    return o
def sheet(name, corners, mat=None):
    me = bpy.data.meshes.new(name); me.from_pydata([p(c) for c in corners], [], [(0, 1, 2, 3)]); return show(name, me, mat)

def typeface(*files):
    for f in files:
        if Path(f).exists():
            try: return bpy.data.fonts.load(f)
            except RuntimeError: pass
    return None
bold, book = typeface('/System/Library/Fonts/Avenir Next.ttc'), typeface('/System/Library/Fonts/Avenir.ttc')

def text(words, x, y, size, mat, font, align='CENTER'):
    c = bpy.data.curves.new(words, 'FONT'); c.body = words; c.size = size; c.align_x = align
    if font: c.font = font
    o = show(words, c, mat); o.location = p((x, y, 30)); o.rotation_euler = (math.pi / 2, 0, 0)

def above_ground(mesh):
    b = bmesh.new(); b.from_mesh(mesh); bmesh.ops.bisect_plane(b, geom=b.verts[:] + b.edges[:] + b.faces[:], plane_co=(0, 0, 0), plane_no=(0, 0, 1), clear_inner=True)
    me = bpy.data.meshes.new(mesh.name + '_above'); b.to_mesh(me); b.free()
    for m in mesh.materials: me.materials.append(m)
    return me

def stand(entry, x, y, z, scale, yaw):
    at = Matrix.Translation(p((x, y, z))) @ Matrix.Rotation(TIP, 4, 'X') @ Matrix.Rotation(math.radians(yaw), 4, 'Z') @ Matrix.Scale(scale, 4)
    for child in entry['root'].children: show('Show_' + child.name, above_ground(child.data)).matrix_world = at

def floor(y, z, front, back):
    o = sheet('Floor', [(-2, y - front * math.sin(TIP), z + front * math.cos(TIP)), (WIDTH + 2, y - front * math.sin(TIP), z + front * math.cos(TIP)), (WIDTH + 2, y + back * math.sin(TIP), z - back * math.cos(TIP)), (-2, y + back * math.sin(TIP), z - back * math.cos(TIP))])
    o.is_shadow_catcher = True

def line(y): sheet('Rule', [(MARGIN, y, 30), (WIDTH - MARGIN, y, 30), (WIDTH - MARGIN, y + .012, 30), (MARGIN, y + .012, 30)], rule)

for entry in ASSETS:
    for child in entry['root'].children: child.hide_render = True
by = {e['name']: e for e in ASSETS}

text('Giant sequoia grove', MARGIN, HEIGHT - .88, .66, ink, bold, 'LEFT'); text('9 models, 7 far versions', WIDTH - MARGIN, HEIGHT - .74, .27, soft, book, 'RIGHT'); line(HEIGHT - 1.16)

def caption(name, words, x, y, note):
    text(words, x, y, .27, ink, bold); text(f"{by[name]['triangles']:,} triangles, {note}", x, y - .36, .19, soft, book)

base = 7.35; scale = .091; floor(base, 0, 1.2, 4)
for name, words, x, yaw, note in (('Sequoia_Giant', 'Giant sequoia', 2.35, 22, '64 m'), ('Sequoia_Ancient', 'Ancient sequoia', 5.95, 12, '56 m'), ('Sequoia_Young', 'Young sequoia', 9.6, 0, '27 m'), ('Fir_White', 'White fir', 12.95, 0, '26 m'), ('Pine_Sugar', 'Sugar pine', 16.3, 0, '33 m')):
    stand(by[name], x, base, 0, scale, yaw); caption(name, words, x, base - .62, note)
car = bpy.data.meshes.new('Car'); w, h, l = 2.0, 1.45, 4.5
car.from_pydata([p((x, y, z)) for y in (0, h) for x, z in ((-l / 2, -w / 2), (l / 2, -w / 2), (l / 2, w / 2), (-l / 2, w / 2))], [], [(0, 1, 2, 3), (4, 7, 6, 5), (0, 4, 5, 1), (1, 5, 6, 2), (2, 6, 7, 3), (3, 7, 4, 0)])
slate = bpy.data.materials.new('Car'); slate.use_nodes = True; slate.node_tree.nodes['Principled BSDF'].inputs['Base Color'].default_value = (.06, .16, .24, 1); car.materials.append(slate)
show('Car', car).matrix_world = Matrix.Translation(p((3.55, base, .25))) @ Matrix.Rotation(TIP, 4, 'X') @ Matrix.Rotation(math.radians(8), 4, 'Z') @ Matrix.Scale(scale, 4)
line(base - 1.26)

base = 4.2; floor(base, 12, 1.6, 4)
for name, words, x, size, yaw, note in (('Log_Sequoia', 'Fallen sequoia', 2.75, .142, 64, '27 m long'), ('Log_Tunnel', 'Tunnel log', 8.35, .118, 66, '46 m long'), ('Stump_Sequoia', 'Burnt stump', 12.95, .36, -24, '4.2 m'), ('Bush_Manzanita', 'Manzanita', 16.3, 1.45, 15, '1.05 m')):
    stand(by[name], x, base, 12, size, yaw); caption(name, words, x, base - .8, note)
line(base - 1.44)

base = .95; floor(base, 24, .6, 2)
for name, words, x, size, yaw in (('Sequoia_Giant_Far', 'Giant', 1.6, .026, 22), ('Sequoia_Ancient_Far', 'Ancient', 3.55, .026, 12), ('Sequoia_Young_Far', 'Young', 5.35, .045, 0), ('Fir_White_Far', 'Fir', 7.0, .045, 0), ('Pine_Sugar_Far', 'Pine', 8.8, .045, 0), ('Log_Sequoia_Far', 'Fallen', 11.7, .085, 64), ('Log_Tunnel_Far', 'Tunnel', 15.9, .078, 66)):
    stand(by[name], x, base, 24, size, yaw); text(f"{words}, far: {by[name]['triangles']}", x, base - .5, .19, soft, book)

def lamp(name, kind, energy, direction, angle):
    d = bpy.data.lights.new(name, kind); d.energy = energy; d.angle = angle; o = show(name, d); o.rotation_euler = p(direction).to_track_quat('-Z', 'Y').to_euler()
lamp('Sun', 'SUN', 3.5, (.55, -1, -.95), .06); lamp('Fill', 'SUN', .6, (-.9, -.35, -.8), .6)
world = scene.world or bpy.data.worlds.new('World'); scene.world = world; world.use_nodes = True
world.node_tree.nodes['Background'].inputs['Color'].default_value = (.80, .88, 1, 1); world.node_tree.nodes['Background'].inputs['Strength'].default_value = .62
d = bpy.data.cameras.new('Sheet camera'); d.type = 'ORTHO'; d.ortho_scale = WIDTH; d.clip_end = 200; cam = show('Sheet camera', d); cam.location = p((WIDTH / 2, HEIGHT / 2, 60)); cam.rotation_euler = (math.pi / 2, 0, 0); scene.camera = cam

r = scene.render; r.engine = 'CYCLES'; scene.cycles.samples = 64; scene.cycles.use_denoising = True; scene.cycles.seed = 1
r.resolution_x = round(WIDTH * 100); r.resolution_y = round(HEIGHT * 100); r.resolution_percentage = 100; r.film_transparent = True
scene.view_settings.view_transform = 'Standard'; r.image_settings.file_format = 'PNG'; r.image_settings.color_mode = 'RGBA'
layer = OUT / 'sequoia-preview.png'; r.filepath = str(layer); bpy.ops.render.render(write_still=True)

picture = bpy.data.images.load(str(layer)); picture.alpha_mode = 'STRAIGHT'; w, h = picture.size
px = np.empty(w * h * 4, np.float32); picture.pixels.foreach_get(px); px = px.reshape(-1, 4); alpha = px[:, 3:4]; alpha = alpha * np.clip((alpha - .05) / .12, 0, 1)  # only real shadows, not the floor's own faint grey
px[:, :3] = px[:, :3] * alpha + np.array(PAPER, np.float32) * (1 - alpha); px[:, 3] = 1
page = bpy.data.images.new('Page', w, h); page.pixels.foreach_set(px.ravel()); page.file_format = 'JPEG'
page.save(filepath=str(OUT / 'sequoia-preview.jpg'), quality=86); layer.unlink()
print('ASSET preview written')
