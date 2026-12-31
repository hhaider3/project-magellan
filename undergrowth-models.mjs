// The shapes of what grows and lies on a forest's floor, built in code: ferns,
// sorrel, moss, flowers, seedlings, twigs, cones, bark and mushrooms. Each is
// drawn many times over (undergrowth.mjs). The plants there are most of come
// at three levels of detail, and every corner of one level also knows where it
// goes in the next: with distance a plant's leaflets close up until it is
// exactly the cheaper shape, and only then is that one drawn in its place, so
// none is ever seen to change. Pure data, no renderer.
import { random } from './noise.mjs?v=regions-1';

const TAU = Math.PI * 2;
const mid = (a, b, t = .5) => a.map((v, i) => v + (b[i] - v) * t);
const add = (a, b, k = 1) => a.map((v, i) => v + b[i] * k);
const unit = v => { const l = Math.hypot(...v) || 1; return v.map(n => n / l); };
// A colour as the shader reads it (linear, by its square root: finer steps in
// the dark greens than eight bits would leave them otherwise).
const paint = hex => [1, 3, 5].map(i => { const v = parseInt(hex.slice(i, i + 2), 16) / 255; return Math.sqrt(v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4); });
const ramp = (...stops) => { const colors = stops.map(paint); return t => { const at = Math.min(.9999, Math.max(0, t)) * (colors.length - 1), i = Math.floor(at); return mid(colors[i], colors[i + 1], at - i); }; };
const shade = (color, by) => color.map(v => Math.min(1, v * Math.sqrt(by)));

// One corner: where it is, which way it faces, its colour, how freely it sways
// (0 to .6), and how much of the ground's own colour it takes there (earth,
// 0-1: the rim of a mat of moss or of the shade beneath a fern is all ground,
// so neither has an edge). A corner either sways or takes some, not both.
const corner = (p, n, color, sway = 0, earth = 0) => ({ p, n: unit(n), color, sway, earth });
// A point between two corners, exactly as the picture has it between them (the
// colours mix as light does): this is how the levels meet without a seam.
function between(a, b, t = .5) {
  const part = c => c.color.map(v => v * v * (1 - c.earth)), earth = a.earth + (b.earth - a.earth) * t;
  return { p: mid(a.p, b.p, t), n: mid(a.n, b.n, t), color: mid(part(a), part(b), t).map(v => Math.sqrt(v / Math.max(1e-6, 1 - earth))), sway: a.sway + (b.sway - a.sway) * t, earth };
}

// Triangles, each corner with the one it settles to: itself, if not given.
function sketch(seed) {
  const corners = [], index = [], known = new Map();
  const put = (from, to) => {
    const key = [from, to].map(c => [...c.p, ...c.n, ...c.color, c.sway, c.earth].map(v => v.toFixed(3)).join()).join();
    if (!known.has(key)) { known.set(key, corners.length); corners.push([from, to]); }
    return known.get(key);
  };
  return {
    rand: random(seed),
    tri: (from, to = from) => index.push(...from.map((c, i) => put(c, to[i]))),
    done() {
      const n = corners.length, out = { position: new Float32Array(n * 3), normal: new Int8Array(n * 4), paint: new Uint8Array(n * 4), settled: new Float32Array(n * 3), settledNormal: new Int8Array(n * 4), settledPaint: new Uint8Array(n * 4), index: new Uint16Array(index) };
      corners.forEach((pair, i) => pair.forEach((c, k) => {
        (k ? out.settled : out.position).set(c.p, i * 3);
        (k ? out.settledNormal : out.normal).set(c.n.map(v => Math.round(v * 127)), i * 4);
        (k ? out.settledPaint : out.paint).set([...c.color, c.earth > 0 ? .7 + .3 * c.earth : c.sway].map(v => Math.round(Math.min(1, v) * 255)), i * 4);
      }));
      return out;
    },
  };
}

// A blade: a frond as seen from further off, one leaf bent across its widest
// place, `broad` of the way along. at(t) is its stem from foot (0) to tip (1),
// side the way across it, wide(t) how far it reaches to either side.
function bladeOf({ at, side, wide, color, facing, sway, broad = .46 }) {
  const stem = t => corner(at(t), facing(t), color(t, 0), sway(t)), edge = way => corner(add(at(broad), side, way * wide(broad)), add(facing(broad), side, way * .4), color(broad, .8), sway(broad));
  return { foot: stem(0), tip: stem(1), left: edge(-1), right: edge(1) };
}
const drawBlade = (s, { foot, tip, left, right }) => { s.tri([foot, left, right]); s.tri([left, tip, right]); };
// The halves of a blade, for two fronds that lie side by side to become.
const halves = ({ foot, tip, left, right }) => { const middle = between(left, right); return [{ foot, tip, left, right: middle }, { foot, tip, left: middle, right }]; };

// A frond: leaflets like the teeth of a saw down both sides of an arching stem
// (as a blade's; edge, 0-1, is how far out along a leaflet its colour is for).
// Level 1 has `teeth` a side and level 0 `fine` times as many, that many of
// them covering exactly a coarse one. With distance those close up into the
// blade `into`.
function frond(s, level, { at, side, wide, color, facing, sway, into, teeth, fine, sweep = .07, lift = 0 }) {
  const stem = t => corner(at(t), facing(t), color(t, 0), sway(t)), count = level ? teeth : teeth * fine, middle = between(into.left, into.right);
  const leaflet = (t0, t1, way) => { const t = Math.min(1, (t0 + t1) / 2 + sweep), w = wide((t0 + t1) / 2); return corner(add(add(at(t), side, way * w), [0, 1, 0], lift * w), add(facing(t), side, way * .55), color(t, 1), sway(t)); };
  for (const way of [-1, 1]) for (let i = 0; i < count; i++) {
    const t0 = i / count, t1 = (i + 1) / count, own = [stem(t0), stem(t1), leaflet(t0, t1, way)];
    if (!level) {
      const first = i - i % fine, a = first / count, b = (first + fine) / count, ends = [stem(a), stem(b)];
      s.tri(own, [between(...ends, (i - first) / fine), between(...ends, (i - first + 1) / fine), leaflet(a, b, way)]);
    } else {
      // Those of the lower half fill the blade below its widest place, the rest what is above it.
      const spine = t => t <= .5 ? between(into.foot, middle, t * 2) : between(middle, into.tip, t * 2 - 1);
      s.tri(own, [spine(t0), spine(t1), way < 0 ? into.left : into.right]);
    }
  }
}

// A leaf of three leaflets, as clover's: notched at level 0, plain at level 1,
// one triangle at level 2. tilt: how its plane leans in x and z.
const LOBE = .54; // half the angle a leaflet fills
function trefoil(s, level, { p, r, turn, tilt, color, sway }) {
  const spot = (a, out, up = 0) => { const x = Math.sin(a) * r * out, z = Math.cos(a) * r * out; return corner([p[0] + x, p[1] + tilt[0] * x + tilt[1] * z + up * r, p[2] + z], [-tilt[0] + Math.sin(a) * .25, 1, -tilt[1] + Math.cos(a) * .25], shade(color, .82 + .3 * out), sway); };
  const heart = corner(p, [-tilt[0], 1, -tilt[1]], shade(color, 1.12), sway), corners = [0, 1, 2].map(k => spot(turn + (k - .5) * TAU / 3, 1.12, -.1));
  if (level === 2) { s.tri(corners); return; }
  for (let k = 0; k < 3; k++) {
    const a = turn + k * TAU / 3, l = spot(a - LOBE, 1), r2 = spot(a + LOBE, 1), outer = between(l, r2);
    if (level) s.tri([heart, l, r2], [mid3(corners), corners[k], corners[(k + 1) % 3]]);
    else { const notch = spot(a, .78, -.16); s.tri([heart, l, notch], [heart, l, outer]); s.tri([heart, notch, r2], [heart, outer, r2]); }
  }
}
const mid3 = ([a, b, c]) => between(between(a, b), c, 1 / 3);

// A low dome, its rim in the ground; at level 1 a plain cone of the same sides.
// into: the corner it sinks away to by the end of level 1, if it goes then.
function cushion(s, level, { x = 0, z = 0, r, h, sides = 6, top, rim, lumpy = .12, earth = 0, bulge = .74, into = null }) {
  const uneven = Array.from({ length: sides }, () => 1 + (s.rand() - .5) * 2 * lumpy);
  const spot = (i, out, up, color, fade = 0) => { const a = i / sides * TAU + r * 7, k = r * out * uneven[i % sides], dx = Math.sin(a), dz = Math.cos(a), steep = Math.min(1, h / r * 1.6); return corner([x + dx * k, up * h, z + dz * k], [dx * out * steep, 1.15 - out * .75 * steep, dz * out * steep], color, 0, fade); };
  const peak = corner([x, h, z], [0, 1, 0], top), round = i => spot(i, .66, bulge, mid(top, rim, .4), earth * .35), foot = i => spot(i, 1, -.18, rim, earth);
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
  // off each pair of neighbours is one broad blade.
  fern(level) {
    const s = sketch(5);
    for (let pair = 0; pair < 5; pair++) {
      const inner = pair === 4, turn = inner ? 1.1 : (pair + (s.rand() - .5) * .22) * TAU / 4, apart = inner ? 2.2 : TAU / 8, reach = inner ? .6 : 1.02 + s.rand() * .14, high = inner ? .8 : .42 + s.rand() * .14, droop = inner ? 1.7 : 2.6;
      const look = (a, reach, high, wide) => {
        const x = Math.sin(a), z = Math.cos(a), out = t => reach * t * (1.12 - .12 * t), up = t => high * ((1.35 + droop) * t - (droop + .25) * t * t) + .03;
        return { side: [z, 0, -x], at: t => [x * out(t), up(t), z * out(t)], wide: t => wide * Math.min(1, .4 + t * 2.4) * Math.min(1, (1.06 - t) * 1.8),
          facing: t => { const slope = high * (1.35 + droop - 2 * (droop + .25) * t) / reach; return [-x * slope * .5, 1, -z * slope * .5]; }, sway: t => .5 * t * t + .05 };
      };
      const uneven = [0, 1].map(() => [.92 + s.rand() * .16, .86 + s.rand() * .28]); // (rolled at every level, so all of them agree)
      const blade = bladeOf({ ...look(turn, reach, high, .23), color: (t, edge) => green.fern(.12 + t * .7 + edge * .12) });
      if (level > 1) { drawBlade(s, blade); continue; }
      halves(blade).forEach((into, k) => {
        const own = .84 + ((pair * 2 + k) * 3 % 5) * .08;
        frond(s, level, { ...look(turn + (k - .5) * apart, reach * uneven[k][0], high * uneven[k][1], inner ? .125 : .155), into, teeth: 6, fine: 2, sweep: .055, lift: .1, color: (t, edge) => shade(green.fern(.08 + t * .7 + edge * .16), own) });
      });
    }
    if (level > 1) return s.done();
    // (The shade fades into the ground as it goes, or its rim would darken.)
    const dark = corner([0, .035, 0], [0, 1, 0], paint('#12160b'), 0, .005), faded = corner([0, -.03, 0], [0, 1, 0], paint('#12160b'), 0, 1), gone = corner([0, -.03, 0], [0, 1, 0], paint('#12160b'));
    const edge = k => corner([Math.sin(k / 6 * TAU) * .78, .02, Math.cos(k / 6 * TAU) * .78], [0, 1, 0], paint('#12160b'), 0, 1);
    for (let k = 0; k < 6; k++) s.tri([dark, edge(k), edge(k + 1)], level ? [faded, faded, faded] : undefined);
    if (!level) for (let i = 0; i < 4; i++) {
      const a = i * 1.7 + .6, x = Math.sin(a), z = Math.cos(a), at = (t, side, y) => corner([x * t + z * side, y, z * t - x * side], [x * .3, 1, z * .3], dead(t), 0);
      const [foot, left, right, tip] = [at(.05, 0, .16), at(.36, -.07, .15), at(.36, .07, .15), at(.74, 0, .02)];
      s.tri([foot, left, right], [gone, gone, gone]); s.tri([left, tip, right], [gone, gone, gone]);
    }
    return s.done();
  },
  // Bracken: a few single stems, each holding out three broad blades.
  bracken(level) {
    const s = sketch(11);
    for (let i = 0; i < 3; i++) {
      const a = i * 2.2 + .4, foot = .12 + s.rand() * .22, high = [1, .78, .6][i], lean = .16 + s.rand() * .1, x = Math.sin(a), z = Math.cos(a), top = [x * (foot + lean), high * .74, z * (foot + lean)], face = a + (s.rand() - .5);
      if (level < 2) {
        const stalk = (t, way) => corner([x * (foot + lean * t * t) + z * way * .012, high * .74 * t, z * (foot + lean * t * t) - x * way * .012], [x * .4, .8, z * .4], green.bracken(.1 + t * .3), .4 * t * t), gone = corner(top, [0, 1, 0], green.bracken(.4), .4);
        s.tri([stalk(0, -1), stalk(0, 1), stalk(1, 0)], level ? [gone, gone, gone] : undefined);
      }
      for (const [turn, long, up] of [[0, .52, .3], [1.15, .42, .12], [-1.15, .42, .12]]) {
        const b = face + turn, dx = Math.sin(b), dz = Math.cos(b), size = long * (.75 + high * .3);
        const look = { side: [dz, 0, -dx], broad: .26,
          at: t => [top[0] + dx * size * t, top[1] + size * (up * 1.6 * t - (up + .42) * t * t), top[2] + dz * size * t],
          wide: t => size * .62 * (1 - t) ** .85, facing: t => [dx * (.5 * t - .1), 1, dz * (.5 * t - .1)],
          color: (t, edge) => shade(green.bracken(.3 + t * .4 + edge * .28), .9 + i * .08), sway: t => .42 + .18 * t }, into = bladeOf({ ...look, wide: t => look.wide(t) * .74 });
        if (level > 1) drawBlade(s, into); else frond(s, level, { ...look, into, teeth: 4, fine: 2, sweep: .08, lift: -.12 });
      }
    }
    return s.done();
  },
  // Lupine: spikes of blue-violet flowers over fans of narrow leaves.
  lupine(level) {
    const s = sketch(17), leaf = ramp('#4f6f45', '#7d9a63'), bloom = ramp('#5a4fa6', '#6f62c4', '#9a8fe0', '#c9c2ee');
    for (let i = 0; i < 4; i++) {
      const a = i * 2.4 + .3, out = i ? .13 + s.rand() * .1 : .02, x = Math.sin(a) * out, z = Math.cos(a) * out, low = .24 + s.rand() * .08, tall = .38 + s.rand() * .16, r = .042, lean = .12;
      // The spike: three sides, narrow at both ends. Close to, its flowers
      // stand out in rings, light and dark by turns.
      const ring = (t, r2, k, twist, color) => { const b = k * TAU / 3 + a + twist, dx = Math.sin(b), dz = Math.cos(b); return corner([x + x * lean * t + dx * r2, low + tall * t, z + z * lean * t + dz * r2], [dx, .75, dz], color, .3 + .3 * t); };
      const plain = t => t < .3 ? t / .3 : (1 - t) / .7, coat = t => shade(bloom(t), .95), foot = ring(0, 0, 0, 0, coat(0)), tip = ring(1, 0, 0, 0, coat(1)), belt = k => ring(.3, r, k, 0, coat(.3)), hub = corner([x, low + tall * .3, z], [0, 1, 0], coat(.3), .39);
      if (level < 2) {
        const stalk = [-1, 1].map(way => corner([x * .5 + Math.cos(a) * way * .012, 0, z * .5 - Math.sin(a) * way * .012], [x, 1, z], leaf(.1))), top = corner(foot.p, [x, 1, z], leaf(.4), .3), gone = [top, top, top];
        s.tri([...stalk, top], level ? gone : undefined);
      }
      if (level) for (let k = 0; k < 3; k++) { if (level < 2) s.tri([foot, belt(k), belt(k + 1)], [hub, belt(k), belt(k + 1)]); s.tri([belt(k), tip, belt(k + 1)]); }
      else {
        const stops = [0, .15, .3, .44, .58, .72, .86, 1], at = (j, k) => ring(stops[j], j % 7 ? r * plain(stops[j]) * (j % 2 ? 1.55 : .85) + .006 : 0, k, 0, shade(bloom(stops[j]), j % 2 ? 1.3 : .7));
        const flat = (j, k) => stops[j] <= .3 ? between(foot, belt(k), stops[j] / .3) : between(belt(k), tip, (stops[j] - .3) / .7);
        for (let j = 0; j < 7; j++) for (let k = 0; k < 3; k++) {
          const quad = [[j, k], [j, k + 1], [j + 1, k], [j + 1, k + 1]];
          if (j) s.tri([0, 1, 2].map(q => at(...quad[q])), [0, 1, 2].map(q => flat(...quad[q])));
          if (j < 6) s.tri([1, 3, 2].map(q => at(...quad[q])), [1, 3, 2].map(q => flat(...quad[q])));
        }
      }
    }
    for (let i = 0; i < 6; i++) {
      const a = i * TAU / 6 + s.rand() * .6, out = .16 + s.rand() * .12, p = [Math.sin(a) * out, .17 + s.rand() * .1, Math.cos(a) * out], r = .125, color = leaf(s.rand()), look = { p, r, turn: a, tilt: [-Math.sin(a) * .3, -Math.cos(a) * .3], color, sway: .22 };
      if (level) { trefoil(s, level, look); continue; }
      // Six narrow leaflets, which close up in pairs into the three of the plain leaf.
      const spot = (b, o) => { const x = Math.sin(b) * r * o, z = Math.cos(b) * r * o; return corner([p[0] + x, p[1] + look.tilt[0] * x + look.tilt[1] * z, p[2] + z], [-look.tilt[0] + Math.sin(b) * .25, 1, -look.tilt[1] + Math.cos(b) * .25], shade(color, .82 + .3 * o), look.sway); };
      const heart = corner(p, [-look.tilt[0], 1, -look.tilt[1]], shade(color, 1.12), look.sway);
      for (let k = 0; k < 6; k++) {
        const pair = Math.floor(k / 2), b = a + pair * TAU / 3 + (k % 2 ? 1 : -1) * TAU / 12, l = spot(a + pair * TAU / 3 - LOBE, 1), r2 = spot(a + pair * TAU / 3 + LOBE, 1), m = between(l, r2), [from, to] = k % 2 ? [m, r2] : [l, m];
        s.tri([heart, spot(b - .2, .72), spot(b, 1.2)], [heart, from, between(from, to)]); s.tri([heart, spot(b, 1.2), spot(b + .2, .72)], [heart, between(from, to), to]);
      }
    }
    return s.done();
  },
  // Wood sorrel: a low drift of bright three-part leaves.
  sorrel(level) {
    const s = sketch(23), leaves = 17;
    for (let i = 0; i < leaves; i++) {
      const a = i * 2.4, out = .6 * Math.sqrt((i + .4) / leaves) * (.86 + s.rand() * .28), p = [Math.sin(a) * out, .06 + s.rand() * .09 * (1.3 - out), Math.cos(a) * out];
      trefoil(s, level, { p, r: .115 + s.rand() * .04, turn: s.rand() * TAU, tilt: [(s.rand() - .5) * .5, (s.rand() - .5) * .5], color: shade(green.sorrel, .66 + s.rand() * .5), sway: .12 });
    }
    return s.done();
  },
  // Moss: a mat over the ground, with a soft cushion or two in it, one of them
  // grown half over a stone.
  moss(level) {
    const s = sketch(29), top = paint('#8d9c42'), rim = paint('#43582a'), into = corner([0, 0, 0], [0, 1, 0], rim);
    cushion(s, level, { r: .95, h: .075, sides: 6, top: paint('#7c8c3a'), rim, lumpy: .25, earth: 1, bulge: .8 });
    if (level > 1) return s.done();
    cushion(s, level, { x: .16, z: -.1, r: .36, h: .22, sides: 6, top, rim, into });
    cushion(s, level, { x: -.34, z: .24, r: .24, h: .19, sides: 5, top: shade(top, .85), rim: paint('#5d6055'), into });
    return s.done();
  },
  // Fallen sprays of needles, lying in a loose drift: slivers little darker
  // or lighter than the floor they lie on.
  duff(level) {
    const s = sketch(53), sprays = 18;
    for (let i = 0; i < sprays; i++) {
      const a = i * 2.4 + s.rand(), out = .68 * Math.sqrt((i + .3) / sprays), x = Math.sin(a) * out, z = Math.cos(a) * out, turn = .7 + s.rand() * 1.5, long = .11 + s.rand() * .13, wide = .014 + s.rand() * .018, y = .02 + s.rand() * .025, dx = Math.sin(turn), dz = Math.cos(turn), color = mid(paint('#43291b'), paint('#b08a5a'), s.rand());
      const spot = (l, w, up) => corner([x + dx * l * long + dz * w * wide, up, z + dz * l * long - dx * w * wide], [0, 1, 0], color, 0, .33), gone = corner([x, -.02, z], [0, 1, 0], color, 0, .33), spray = [spot(-1, 1, .012), spot(-.7, -1, .012), spot(1, .4, y)];
      if (!level || i % 2) s.tri(spray, i % 2 ? spray : [gone, gone, gone]);
    }
    return s.done();
  },
  // A seedling conifer, knee high at most.
  seedling() {
    const s = sketch(31);
    stick(s, [[0, 0, 0, .012], [.01, .5, 0, 0]], 3, wood);
    for (let tier = 0; tier < 4; tier++) for (let k = 0; k < 4 - (tier > 2); k++) {
      const a = k * TAU / (4 - (tier > 2)) + tier * .9 + s.rand() * .4, r = [.24, .19, .13, .07][tier], y = [.13, .24, .35, .45][tier], x = Math.sin(a), z = Math.cos(a), n = [x * .5, 1, z * .5];
      s.tri([corner([0, y + .06, 0], [0, 1, 0], green.needles(.1), .1), corner([x * r + z * r * .34, y - r * .12, z * r - x * r * .34], n, green.needles(.85), .25), corner([x * r - z * r * .34, y - r * .12, z * r + x * r * .34], n, green.needles(1), .25)]);
    }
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
  { name: 'sorrel', levels: 3, reach: .5, nearer: .8 }, { name: 'moss', levels: 3, reach: .8, nearer: .9 }, { name: 'duff', levels: 2, reach: .36, nearer: 1 }, { name: 'seedling', levels: 1, reach: .5, nearer: 1 },
  { name: 'twigs', levels: 1, reach: .4, nearer: 1 }, { name: 'mushroom', levels: 1, reach: .22, nearer: 1 }, { name: 'cones', levels: 1, reach: .3, nearer: 1 }, { name: 'bark', levels: 1, reach: .36, nearer: 1 },
];
export const KIND = Object.fromEntries(KINDS.map(({ name }, i) => [name, i]));
export const buildShape = (name, level = 0) => shapes[name](level);
