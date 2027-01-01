// The shapes of what grows and lies on a forest's floor, built in code: ferns,
// sorrel, moss, flowers, seedlings, twigs, cones, bark and mushrooms. Each is
// drawn many times over (undergrowth.mjs). The plants there are most of come
// at three levels of detail, and every corner of one level also knows where it
// goes in the next: with distance a plant's fronds flatten and fold until it is
// exactly the cheaper shape, and only then is that one drawn in its place, so
// none is ever seen to change. Pure data, no renderer.
//
// What is leafy is cut out of pictures, as the trees' needles and leaves are
// (scenery-materials.mjs): fronds and blades modelled leaflet by leaflet and
// rendered once (scripts/build-scenery-atlas.py), laid here on a few bent
// cards. Twigs, cones, bark and mushrooms are plain triangles.
import { random } from './noise.mjs?v=crags-1';

const TAU = Math.PI * 2;
const mid = (a, b, t = .5) => a.map((v, i) => v + (b[i] - v) * t);
const add = (a, b, k = 1) => a.map((v, i) => v + b[i] * k);
const unit = v => { const l = Math.hypot(...v) || 1; return v.map(n => n / l); };
// A colour as the shader reads it (linear, by its square root: finer steps in
// the dark greens than eight bits would leave them otherwise).
const paint = hex => [1, 3, 5].map(i => { const v = parseInt(hex.slice(i, i + 2), 16) / 255; return Math.sqrt(v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4); });
const ramp = (...stops) => { const colors = stops.map(paint); return t => { const at = Math.min(.9999, Math.max(0, t)) * (colors.length - 1), i = Math.floor(at); return mid(colors[i], colors[i + 1], at - i); }; };
const shade = (color, by) => color.map(v => Math.min(1, v * Math.sqrt(by)));

// Where the floor's sheet of pictures has what, in its own pixels (the sheet is
// even grey on average, and the plants' own colours tint it). solid is plain
// grey: for what has no picture, beside what has.
export const SHEET = {
  size: 1024,
  parts: { fern: { x: 0, y: 0, w: 1024, h: 256 }, bracken: { x: 0, y: 256, w: 512, h: 512 }, moss: { x: 512, y: 256, w: 512, h: 512 }, sorrel: { x: 0, y: 768, w: 256, h: 256 },
    lupine: { x: 256, y: 768, w: 256, h: 256 }, bloom: { x: 512, y: 768, w: 256, h: 128 }, solid: { x: 512, y: 896, w: 256, h: 128 }, spray: { x: 768, y: 768, w: 256, h: 256 } },
};
// A place on one of them: u along it, and v across (-1 to 1, 0 in the middle).
const spot = (part, u, v) => { const { x, y, w, h } = SHEET.parts[part]; return [(x + u * w) / SHEET.size, (y + (v + 1) / 2 * h) / SHEET.size]; };
const SOLID = spot('solid', .5, 0);

// One corner: where it is, which way it faces, its colour, how freely it sways
// (0 to .6), and how much of the ground's own colour it takes there (earth,
// 0-1: the rim of a mat of moss or of the shade beneath a fern is all ground,
// so neither has an edge). A corner either sways or takes some, not both.
// leaf: where on the sheet its picture is.
const corner = (p, n, color, sway = 0, earth = 0, leaf = SOLID) => ({ p, n: unit(n), color, sway, earth, leaf });
// A point between two corners, exactly as the picture has it between them (the
// colours mix as light does): this is how the levels meet without a seam.
function between(a, b, t = .5) {
  const part = c => c.color.map(v => v * v * (1 - c.earth)), earth = a.earth + (b.earth - a.earth) * t;
  return { p: mid(a.p, b.p, t), n: mid(a.n, b.n, t), color: mid(part(a), part(b), t).map(v => Math.sqrt(v / Math.max(1e-6, 1 - earth))), sway: a.sway + (b.sway - a.sway) * t, earth, leaf: mid(a.leaf, b.leaf, t) };
}

// Triangles, each corner with the one it settles to: itself, if not given.
function sketch(seed) {
  const corners = [], index = [], known = new Map();
  const put = (from, to) => {
    const key = [from, to].map(c => [...c.p, ...c.n, ...c.color, c.sway, c.earth, ...c.leaf].map(v => v.toFixed(4)).join()).join();
    if (!known.has(key)) { known.set(key, corners.length); corners.push([from, to]); }
    return known.get(key);
  };
  return {
    rand: random(seed),
    tri: (from, to = from) => index.push(...from.map((c, i) => put(c, to[i]))),
    done() {
      const n = corners.length, out = { position: new Float32Array(n * 3), normal: new Int8Array(n * 4), paint: new Uint8Array(n * 4), settled: new Float32Array(n * 3), settledNormal: new Int8Array(n * 4), settledPaint: new Uint8Array(n * 4), leaf: new Uint16Array(n * 4), index: new Uint16Array(index) };
      corners.forEach((pair, i) => pair.forEach((c, k) => {
        (k ? out.settled : out.position).set(c.p, i * 3);
        (k ? out.settledNormal : out.normal).set(c.n.map(v => Math.round(v * 127)), i * 4);
        (k ? out.settledPaint : out.paint).set([...c.color, c.earth > 0 ? .7 + .3 * c.earth : c.sway].map(v => Math.round(Math.min(1, v) * 255)), i * 4);
        out.leaf.set(c.leaf.map(v => Math.round(v * 65535)), i * 4 + k * 2);
      }));
      return out;
    },
  };
}

// A frond: a card bent along its arching stem and creased down the middle, cut
// close round the leaf on it. at(t) is the stem from foot (0) to tip (1), side
// the way across it, half how far the picture (part) reaches to either side.
// rows: how far along it bends, and how much of that the card takes up there.
// bladeOf is the same from further off: one leaf of two triangles, bent across
// its widest place, `broad` of the way along.
const edgeOf = ({ at, side, half, color, facing, sway, part, lift = 0 }, t, wide, way) => corner(add(add(at(t), side, way * wide * half), [0, 1, 0], lift * wide * half), add(facing(t), side, way * .45), color(t, way ? .8 : 0), sway(t), 0, spot(part, t, way * wide));
const bladeOf = (look, broad) => ({ foot: edgeOf(look, 0, 0, 0), tip: edgeOf(look, 1, 0, 0), left: edgeOf(look, broad, 1, -1), right: edgeOf(look, broad, 1, 1) });
const drawBlade = (s, { foot, tip, left, right }) => { s.tri([foot, left, right]); s.tri([left, tip, right]); };
// into(k, way): where the corner of row k, on that side, goes in the next level.
function card(s, look, rows, into) {
  const place = (k, way) => edgeOf(look, rows[k][0], way ? rows[k][1] : 0, way);
  for (const way of [-1, 1]) for (let k = 0; k < rows.length - 1; k++) {
    const put = (...corners) => s.tri(corners.map(([row, side]) => place(row, side)), corners.map(([row, side]) => into(row, side)));
    // (A row of no width is a point: one triangle less.)
    if (rows[k + 1][1]) put([k, 0], [k + 1, 0], [k + 1, way]);
    if (rows[k][1]) put([k, 0], rows[k + 1][1] ? [k + 1, way] : [k + 1, 0], [k, way]);
  }
}
// Into the same card with fewer bends, and into a blade with its one bend at
// the same place as this card's middle row; gone: folded away along its stem.
function fewerRows(look, rows, next) {
  const place = (k, way) => edgeOf(look, next[k][0], way ? next[k][1] : 0, way);
  return (row, way) => { const t = rows[row][0], k = Math.max(0, Math.min(next.length - 2, next.findIndex(([to]) => to >= t) - 1)); return between(place(k, way), place(k + 1, way), (t - next[k][0]) / (next[k + 1][0] - next[k][0])); };
}
const intoBlade = ({ foot, tip, left, right }, gone) => { const middle = between(left, right); return (row, way) => row === 0 ? foot : row === 2 ? tip : gone || !way ? middle : way < 0 ? left : right; };

// A leaf of three leaflets, as clover's, on one triangle; near to, folded down
// along the three midribs. tilt: how its plane leans in x and z.
function trefoil(s, level, { p, r, turn, tilt, color, sway }) {
  const { w, h } = SHEET.parts.sorrel, round = (a, out, up = 0) => { const x = Math.sin(a) * r * out, z = Math.cos(a) * r * out; return corner([p[0] + x, p[1] + tilt[0] * x + tilt[1] * z + up * r, p[2] + z], [-tilt[0] + Math.sin(a) * .25, 1, -tilt[1] + Math.cos(a) * .25], shade(color, .86 + .1 * out), sway, 0, spot('sorrel', .36 + Math.cos(a - turn) * .35 * out, Math.sin(a - turn) * .7 * out * w / h)); };
  const ends = [0, 1, 2].map(k => round(turn + k * TAU / 3, 1.6, -.12));
  if (level) { s.tri(ends); return; }
  const middle = mid3(ends), heart = { ...middle, p: add(middle.p, [0, 1, 0], r * .34) };
  for (let k = 0; k < 3; k++) s.tri([heart, ends[k], ends[(k + 1) % 3]], [middle, ends[k], ends[(k + 1) % 3]]);
}
const mid3 = ([a, b, c]) => between(between(a, b), c, 1 / 3);

// The moss's picture lies over it from above, 2.6 m across.
const mossy = (x, z) => spot('moss', .5 + x / 2.6, z / 1.3);

// A low dome, its rim in the ground (or at foot, of its height); at level 1 a plain cone of the same sides.
// into: the corner it sinks away to by the end of level 1, if it goes then.
function cushion(s, level, { x = 0, z = 0, r, h, sides = 6, top, rim, lumpy = .12, earth = 0, bulge = .74, foot: low = -.18, into = null }) {
  const uneven = Array.from({ length: sides }, () => 1 + (s.rand() - .5) * 2 * lumpy);
  const ring = (i, out, up, color, fade = 0) => { const a = i / sides * TAU + r * 7, k = r * out * uneven[i % sides], dx = Math.sin(a), dz = Math.cos(a), steep = Math.min(1, h / r * 1.6); return corner([x + dx * k, up * h, z + dz * k], [dx * out * steep, 1.15 - out * .75 * steep, dz * out * steep], color, 0, fade, mossy(x + dx * k, z + dz * k)); };
  const peak = corner([x, h, z], [0, 1, 0], top, 0, 0, mossy(x, z)), round = i => ring(i, .66, bulge, mid(top, rim, .4), earth * .35), foot = i => ring(i, 1, low, rim, earth);
  for (let i = 0; i < sides; i++) {
    const n = i + 1, a = foot(i), b = foot(n);
    if (level) { s.tri([peak, a, b], into && level === 1 ? [into, into, into] : undefined); continue; }
    const c = round(i), d = round(n), c2 = between(peak, a, .6), d2 = between(peak, b, .6);
    s.tri([peak, c, d], [peak, c2, d2]); s.tri([c, a, b], [c2, a, b]); s.tri([c, b, d], [c2, b, d2]);
  }
}

// A round stem or stick through points [x, y, z, radius]; the last may come to
// a point (radius 0).
function stick(s, path, sides, color, sway = () => 0) {
  let last = null;
  path.forEach(([x, y, z, r], i) => {
    const [ax, ay, az] = path[Math.max(0, i - 1)], [bx, by, bz] = path[Math.min(path.length - 1, i + 1)], along = unit([bx - ax, by - ay, bz - az]);
    const across = unit(Math.abs(along[1]) > .9 ? [1 - along[0] ** 2, -along[0] * along[1], -along[0] * along[2]] : [along[2], 0, -along[0]]), other = [along[1] * across[2] - along[2] * across[1], along[2] * across[0] - along[0] * across[2], along[0] * across[1] - along[1] * across[0]];
    const t = i / (path.length - 1), ring = Array.from({ length: sides }, (_, k) => { const a = k / sides * TAU, n = add(across.map(v => v * Math.cos(a)), other, Math.sin(a)); return corner(add([x, y, z], n, r), n, shade(color(t), .8 + .4 * Math.max(0, n[1])), sway(t)); });
    if (last) for (let k = 0; k < sides; k++) { const n = (k + 1) % sides; s.tri([last[k], last[n], ring[k]]); if (r > 0) s.tri([last[n], ring[n], ring[k]]); }
    last = ring;
  });
}

const green = { fern: ramp('#1d3015', '#2f5226', '#47702f', '#86a24c'), bracken: ramp('#4f6129', '#758a3e', '#9ca854'), sorrel: paint('#5f9a45'), needles: ramp('#2c4a2a', '#5d8447') };
const wood = ramp('#4d4034', '#75665a'), dead = ramp('#2a2218', '#5c4a33');

const shapes = {
  // Sword fern: a wide ring of arching fronds, two upright ones within, last
  // year's lying brown beneath them, and the shade they stand in. From further
  // off one of each pair of neighbours has spread over both.
  fern(level) {
    const s = sketch(5), rows = [[0, .5], [.2, 1], [.46, .95], [.78, .62], [1, .12]], fewer = [[0, .62], [.46, 1], [1, .24]], pairs = 6;
    for (let pair = 0; pair < pairs; pair++) {
      const inner = pair === pairs - 1, turn = inner ? 1.1 : (pair + (s.rand() - .5) * .22) * TAU / (pairs - 1), apart = inner ? 2.2 : TAU / (pairs - 1) / 2, reach = inner ? .62 : 1.04 + s.rand() * .14, high = inner ? .84 : .44 + s.rand() * .14, droop = inner ? 1.7 : 2.6;
      const arch = (a, reach, high, half) => {
        const x = Math.sin(a), z = Math.cos(a), out = t => reach * t * (1.12 - .12 * t), up = t => high * ((1.35 + droop) * t - (droop + .25) * t * t) + .03;
        return { part: 'fern', half, lift: -.12, side: [z, 0, -x], at: t => [x * out(t), up(t), z * out(t)],
          facing: t => { const slope = high * (1.35 + droop - 2 * (droop + .25) * t) / reach; return [-x * slope * .5, 1, -z * slope * .5]; }, sway: t => .5 * t * t + .05 };
      };
      const uneven = [0, 1].map(() => [.92 + s.rand() * .16, .86 + s.rand() * .28]); // (rolled at every level, so all of them agree)
      const blade = bladeOf({ ...arch(turn, reach, high, .25), color: (t, edge) => green.fern(.16 + t * .66 + edge * .12) }, .46);
      if (level > 1) { drawBlade(s, blade); continue; }
      for (const k of [0, 1]) {
        const own = .84 + ((pair * 2 + k) * 3 % 5) * .08, look = { ...arch(turn + (k - .5) * apart, reach * uneven[k][0], high * uneven[k][1], inner ? .145 : .17), color: (t, edge) => shade(green.fern(.12 + t * .68 + edge * .14), own) };
        if (level) card(s, look, fewer, intoBlade(blade, k)); else card(s, look, rows, fewerRows(look, rows, fewer));
      }
    }
    if (level > 1) return s.done();
    // (The shade fades into the ground as it goes, or its rim would darken.)
    const dark = corner([0, .035, 0], [0, 1, 0], paint('#12160b'), 0, .005), faded = corner([0, -.03, 0], [0, 1, 0], paint('#12160b'), 0, 1), gone = corner([0, -.03, 0], [0, 1, 0], paint('#12160b'));
    const edge = k => corner([Math.sin(k / 6 * TAU) * .78, .02, Math.cos(k / 6 * TAU) * .78], [0, 1, 0], paint('#12160b'), 0, 1);
    for (let k = 0; k < 6; k++) s.tri([dark, edge(k), edge(k + 1)], level ? [faded, faded, faded] : undefined);
    if (!level) for (let i = 0; i < 4; i++) {
      const a = i * 1.7 + .6, x = Math.sin(a), z = Math.cos(a);
      card(s, { part: 'fern', half: .15, lift: 0, side: [z, 0, -x], at: t => [x * (.05 + t * .8), .16 - .15 * t + .05 * Math.sin(t * 3), z * (.05 + t * .8)], facing: () => [x * .3, 1, z * .3], color: t => dead(.25 + t * .75), sway: () => 0 }, fewer, () => gone);
    }
    return s.done();
  },
  // Bracken: a few single stems, each holding out three broad blades.
  bracken(level) {
    const s = sketch(11), rows = [[0, .5], [.27, 1], [.64, .62], [1, .06]], fewer = [[0, 0], [.27, 1], [1, 0]];
    for (let i = 0; i < 3; i++) {
      const a = i * 2.2 + .4, foot = .12 + s.rand() * .22, high = [1, .78, .6][i], lean = .16 + s.rand() * .1, x = Math.sin(a), z = Math.cos(a), top = [x * (foot + lean), high * .74, z * (foot + lean)], face = a + (s.rand() - .5);
      if (level < 2) {
        const stalk = (t, way) => corner([x * (foot + lean * t * t) + z * way * .012, high * .74 * t, z * (foot + lean * t * t) - x * way * .012], [x * .4, .8, z * .4], green.bracken(.1 + t * .3), .4 * t * t), gone = corner(top, [0, 1, 0], green.bracken(.4), .4);
        s.tri([stalk(0, -1), stalk(0, 1), stalk(1, 0)], level ? [gone, gone, gone] : undefined);
      }
      for (const [turn, long, up] of [[0, .58, .3], [1.15, .46, .12], [-1.15, .46, .12]]) {
        const b = face + turn, dx = Math.sin(b), dz = Math.cos(b), size = long * (.75 + high * .3);
        const look = { part: 'bracken', half: size * .55, lift: -.14, side: [dz, 0, -dx],
          at: t => [top[0] + dx * size * t, top[1] + size * (up * 1.6 * t - (up + .42) * t * t), top[2] + dz * size * t],
          facing: t => [dx * (.5 * t - .1), 1, dz * (.5 * t - .1)], color: (t, edge) => shade(green.bracken(.3 + t * .4 + edge * .28), .9 + i * .08), sway: t => .42 + .18 * t };
        const blade = bladeOf(look, .27);
        if (level > 1) drawBlade(s, blade); else if (level) card(s, look, fewer, intoBlade(blade)); else card(s, look, rows, fewerRows(look, rows, fewer));
      }
    }
    return s.done();
  },
  // Lupine: spikes of blue-violet flowers over fans of narrow leaves.
  lupine(level) {
    const s = sketch(17), leaf = ramp('#4f6f45', '#7d9a63'), bloom = ramp('#5a4fa6', '#6f62c4', '#9a8fe0', '#c9c2ee');
    for (let i = 0; i < 4; i++) {
      const a = i * 2.4 + .3, out = i ? .13 + s.rand() * .1 : .02, x = Math.sin(a) * out, z = Math.cos(a) * out, low = .22 + s.rand() * .08, tall = .42 + s.rand() * .16, lean = .12;
      if (level < 2) {
        const stalk = [-1, 1].map(way => corner([x * .5 + Math.cos(a) * way * .012, 0, z * .5 - Math.sin(a) * way * .012], [x, 1, z], leaf(.1))), top = corner([x, low + tall * .1, z], [x, 1, z], leaf(.4), .3), gone = [top, top, top];
        s.tri([...stalk, top], level ? gone : undefined);
      }
      // The spike: its picture on two cards that cross, from further off on one.
      for (const k of [0, 1]) {
        const b = a * 1.7 + k * TAU / 4, dx = Math.cos(b), dz = -Math.sin(b), own = [.94, 1.06][k];
        const at = (t, way, wide, color = t) => corner([x + x * lean * t + dx * way * wide * .068, low + tall * t, z + z * lean * t + dz * way * wide * .068], [dz * .3 + x, .9, -dx * .3 + z], shade(bloom(color), own), .3 + .3 * t, 0, spot('bloom', t, way * wide));
        const left = at(0, -1, 1), right = at(0, 1, 1), tip = at(1, 0, 0), foot = at(0, 0, 0);
        if (level) { if (level < 2 || !k) s.tri([left, right, tip], k ? [foot, foot, tip] : undefined); continue; }
        const l = at(.6, -1, .72), r = at(.6, 1, .72), ends = [at(1, -1, .2), at(1, 1, .2)], ml = between(left, tip, .6), mr = between(right, tip, .6);
        s.tri([left, right, r], [left, right, mr]); s.tri([left, r, l], [left, mr, ml]); s.tri([l, r, ends[1]], [ml, mr, tip]); s.tri([l, ends[1], ends[0]], [ml, tip, tip]);
      }
    }
    for (let i = 0; i < 8; i++) {
      const a = i * TAU / 8 + s.rand() * .6, out = .15 + s.rand() * .14, p = [Math.sin(a) * out, .15 + s.rand() * .12, Math.cos(a) * out], r = .15, color = leaf(s.rand()), tilt = [-Math.sin(a) * .3, -Math.cos(a) * .3];
      // A wheel of leaflets on a square, near to with its middle sunk; then on a triangle.
      const round = (b, o, up = 0) => { const dx = Math.sin(b) * r * o, dz = Math.cos(b) * r * o; return corner([p[0] + dx, p[1] + tilt[0] * dx + tilt[1] * dz + up, p[2] + dz], [-tilt[0] + Math.sin(b) * .25, 1, -tilt[1] + Math.cos(b) * .25], shade(color, .9 + .1 * o), .22, 0, spot('lupine', .5 + Math.cos(b - a) * .48 * o, Math.sin(b - a) * .96 * o)); };
      const square = [0, 1, 2, 3].map(k => round(a + (k + .5) * TAU / 4, 1.36)), three = [0, 1, 2].map(k => round(a + k * TAU / 3, 1.36));
      if (level > 1) { if (i % 2) s.tri(three); continue; }
      if (level) { const to = i % 2 ? [three[0], three[1], three[2], between(three[2], three[0])] : Array(4).fill(corner(p, [0, 1, 0], color, .22)); for (const t of [[0, 1, 2], [0, 2, 3]]) s.tri(t.map(k => square[k]), t.map(k => to[k])); continue; }
      const middle = between(square[0], square[2]), heart = { ...middle, p: add(middle.p, [0, 1, 0], -r * .3) };
      for (let k = 0; k < 4; k++) s.tri([heart, square[k], square[(k + 1) % 4]], [middle, square[k], square[(k + 1) % 4]]);
    }
    return s.done();
  },
  // Wood sorrel: a low drift of bright three-part leaves.
  sorrel(level) {
    const s = sketch(23), leaves = 21;
    for (let i = 0; i < leaves; i++) {
      const a = i * 2.4, out = .62 * Math.sqrt((i + .4) / leaves) * (.86 + s.rand() * .28), p = [Math.sin(a) * out, .06 + s.rand() * .09 * (1.3 - out), Math.cos(a) * out];
      trefoil(s, level, { p, r: .115 + s.rand() * .045, turn: s.rand() * TAU, tilt: [(s.rand() - .5) * .5, (s.rand() - .5) * .5], color: shade(green.sorrel, .66 + s.rand() * .5), sway: .12 });
    }
    return s.done();
  },
  // Moss: a mat over the ground, with a soft cushion or two in it, one of them
  // grown half over a stone.
  moss(level) {
    const s = sketch(29), top = paint('#8d9c42'), rim = paint('#43582a'), into = corner([0, 0, 0], [0, 1, 0], rim);
    // (The mat's own ragged edge, in its picture, ends well within these six sides.)
    cushion(s, level, { r: 1.15, h: .08, sides: 6, top: paint('#7c8c3a'), rim, lumpy: .06, earth: 1, bulge: .85, foot: .4 });
    if (level > 1) return s.done();
    cushion(s, level, { x: .16, z: -.1, r: .36, h: .22, sides: 6, top, rim, into });
    cushion(s, level, { x: -.34, z: .24, r: .24, h: .19, sides: 5, top: shade(top, .85), rim: paint('#5d6055'), into });
    return s.done();
  },
  // Fallen sprays of needles, lying in a loose drift, little darker or lighter
  // than the floor they lie on.
  duff(level) {
    const s = sketch(53), sprays = 18;
    for (let i = 0; i < sprays; i++) {
      const a = i * 2.4 + s.rand(), out = .68 * Math.sqrt((i + .3) / sprays), x = Math.sin(a) * out, z = Math.cos(a) * out, turn = s.rand() * TAU, long = .17 + s.rand() * .15, y = .02 + s.rand() * .025, dx = Math.sin(turn), dz = Math.cos(turn), color = mid(paint('#43291b'), paint('#b08a5a'), s.rand());
      const at = (t, way, up) => corner([x + dx * (t - .5) * long + dz * way * long * .5, up, z + dz * (t - .5) * long - dx * way * long * .5], [0, 1, 0], color, 0, .33, spot('spray', t, way)), gone = corner([x, -.02, z], [0, 1, 0], color, 0, .33), spray = [at(0, 0, y), at(1, -1, .012), at(1, 1, .02)];
      if (!level || i % 2) s.tri(spray, i % 2 ? spray : [gone, gone, gone]);
    }
    return s.done();
  },
  // A seedling conifer, knee high at most.
  seedling() {
    const s = sketch(31);
    stick(s, [[0, 0, 0, .012], [.01, .5, 0, 0]], 3, wood);
    for (let tier = 0; tier < 4; tier++) for (let k = 0; k < 4 - (tier > 2); k++) {
      const a = k * TAU / (4 - (tier > 2)) + tier * .9 + s.rand() * .4, r = [.29, .23, .16, .09][tier], y = [.13, .24, .35, .45][tier], x = Math.sin(a), z = Math.cos(a), half = r * .55, up = r * .18;
      // A bough of four triangles, creased along its middle.
      const at = (t, way) => corner([x * r * t + z * way * half, y + .05 - r * .28 * t - Math.abs(way) * up, z * r * t - x * way * half], [x * .5 + z * way * .5, 1, z * .5 - x * way * .5], green.needles(.2 + .75 * t), .1 + .15 * t, 0, spot('spray', t, way));
      for (const way of [-1, 1]) { s.tri([at(0, 0), at(1, 0), at(1, way)]); s.tri([at(0, 0), at(1, way), at(0, way * .7)]); }
    }
    // (Its top shoot.)
    for (const k of [0, 1]) { const dx = k ? .05 : 0, dz = k ? 0 : .05, at = (t, way) => corner([.01 + dx * way, .42 + .17 * t, dz * way], [dz * 6, .8, dx * 6], green.needles(.6 + .4 * t), .25, 0, spot('spray', t, way)); s.tri([at(0, -1), at(0, 1), at(1, 0)]); }
    return s.done();
  },
  // What the trees drop in the wet forest: a mossy branch and some twigs.
  twigs() {
    const s = sketch(37), moss = paint('#6d7f38'), bark = t => mid(wood(t), moss, t < .5 ? .75 : .25);
    stick(s, [[-.62, .045, -.1, .034], [-.05, .085, .03, .028], [.66, .03, .02, 0]], 4, bark);
    stick(s, [[-.1, .08, .02, .017], [.22, .13, .34, 0]], 3, wood); stick(s, [[.18, .07, .02, .015], [.5, .04, -.27, 0]], 3, bark); stick(s, [[-.35, .06, -.05, .014], [-.42, .15, -.3, 0]], 3, wood);
    stick(s, [[-.3, .015, .5, .014], [.24, .03, .62, 0]], 3, wood); stick(s, [[.4, .02, -.6, .012], [.02, .025, -.46, 0]], 3, wood);
    return s.done();
  },
  // A family of small tan mushrooms.
  mushroom() {
    const s = sketch(41), cap = ramp('#d08a45', '#a8622b'), stalk = paint('#d9c7a2');
    for (const [x, z, h, r] of [[0, 0, .13, .07], [.1, .05, .09, .05], [-.05, .1, .075, .045], [.03, -.1, .1, .055], [-.11, -.03, .06, .036]]) {
      stick(s, [[x, 0, z, r * .24], [x * 1.1, h, z * 1.1, r * .2]], 3, () => stalk);
      const peak = corner([x * 1.1, h + r * .55, z * 1.1], [0, 1, 0], cap(0)), rim = k => { const a = k * TAU / 6, dx = Math.sin(a), dz = Math.cos(a); return corner([x * 1.1 + dx * r, h - r * .12, z * 1.1 + dz * r], [dx, .5, dz], cap(1)); };
      for (let k = 0; k < 6; k++) s.tri([peak, rim(k), rim(k + 1)]);
    }
    return s.done();
  },
  // Cones on the dry floor: one long one of the sugar pines, and a few small
  // round ones of the sequoias.
  cones() {
    const s = sketch(43), scale = ramp('#5c3b22', '#a06a3a');
    const cone = (x, z, turn, long, r, sides, rings) => {
      const dx = Math.sin(turn), dz = Math.cos(turn), spot = (j, k) => {
        const t = j / rings, a = (k + (j % 2) / 2) * TAU / sides, fat = Math.sin(Math.min(1, t * 1.1 + .04) * Math.PI) ** .6 * (j % 2 ? 1.12 : .82), c = Math.cos(a) * r * fat, u = Math.sin(a) * r * fat, l = (t - .5) * long;
        return corner([x + dx * l + dz * c, r * .72 + u, z + dz * l - dx * c], [dz * Math.cos(a), Math.sin(a) + .15, -dx * Math.cos(a)], scale(j % 2 ? .95 : .1));
      };
      for (let j = 0; j < rings; j++) for (let k = 0; k < sides; k++) { s.tri([spot(j, k), spot(j, k + 1), spot(j + 1, k)]); if (j < rings - 1) s.tri([spot(j, k + 1), spot(j + 1, k + 1), spot(j + 1, k)]); }
    };
    cone(0, 0, .5, .34, .058, 5, 5); cone(.34, .22, 2, .085, .034, 4, 2); cone(-.26, .3, 1, .08, .032, 4, 2); cone(.12, -.32, .2, .09, .035, 4, 2);
    return s.done();
  },
  // Strips of the great trees' fibrous bark, long, thin and splintered at the
  // ends, and a few twigs.
  bark() {
    const s = sketch(47), hide = ramp('#38211a', '#6b4130', '#8a5a40');
    for (const [x, z, turn, long, wide] of [[0, 0, .4, .38, .05], [.3, .24, 1.1, .24, .036], [-.27, .16, 2.3, .2, .03], [.05, -.3, 1.7, .16, .026]]) {
      const dx = Math.sin(turn), dz = Math.cos(turn), spot = (l, w, y, c) => corner([x + dx * l * long + dz * w * wide, y, z + dz * l * long - dx * w * wide], [dz * w * .7, 1, -dx * w * .7], hide(c), 0, .25);
      const [left, right, ridge, crest] = [spot(-.62, -.9, .01, .2), spot(-.5, 1, .01, 0), spot(-.55, 0, .045, .9), spot(.5, .1, .05, 1)], [low, side] = [spot(.42, -1, .012, .3), spot(.6, .8, .01, .05)];
      // Its long body, then the prongs it is torn into at either end.
      for (const t of [[left, ridge, crest], [left, crest, low], [ridge, right, side], [ridge, side, crest], [left, ridge, spot(-1, -.5, .015, .4)], [ridge, right, spot(-.86, .7, .01, .2)], [low, crest, spot(.88, -.7, .02, .6)], [crest, side, spot(1.05, .4, .012, .3)]]) s.tri(t);
    }
    stick(s, [[-.42, .02, -.3, .011], [0, .04, -.2, .009], [.36, .02, -.34, 0]], 3, wood); stick(s, [[.1, .02, .42, .01], [-.26, .03, .56, 0]], 3, wood);
    return s.done();
  },
};

// Every kind, in the order they are placed and drawn in. levels: how many
// shapes it has; reach: how far off it is drawn, of the whole range; nearer:
// how much sooner than the rest it goes over to its cheaper shapes.
export const KINDS = [
  { name: 'fern', levels: 3, reach: 1, nearer: 1 }, { name: 'bracken', levels: 3, reach: 1, nearer: 1 }, { name: 'lupine', levels: 3, reach: .85, nearer: 1 },
  { name: 'sorrel', levels: 2, reach: .5, nearer: 1 }, { name: 'moss', levels: 3, reach: .8, nearer: .9 }, { name: 'duff', levels: 2, reach: .36, nearer: 1 }, { name: 'seedling', levels: 1, reach: .5, nearer: 1 },
  { name: 'twigs', levels: 1, reach: .4, nearer: 1 }, { name: 'mushroom', levels: 1, reach: .22, nearer: 1 }, { name: 'cones', levels: 1, reach: .3, nearer: 1 }, { name: 'bark', levels: 1, reach: .36, nearer: 1 },
];
// Which of them are cut out of the sheet of pictures, or have one of it on them.
export const PICTURED = new Set(['fern', 'bracken', 'lupine', 'sorrel', 'moss', 'duff', 'seedling']);
export const KIND = Object.fromEntries(KINDS.map(({ name }, i) => [name, i]));
export const buildShape = (name, level = 0) => shapes[name](level);
