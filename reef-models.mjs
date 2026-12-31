// The shapes of everything that lives underwater, built in code: corals,
// sponges, kelp, seagrass, rocks and the animals. Each is a small indexed mesh
// about a metre across, drawn many times over (reef.mjs). Besides its place,
// every point carries paint: r how bright its tint is there, g how far it
// pales to white (growing tips), b how much it glows in the dark, and a
// how freely it sways with the swell. The shapes with most triangles have a
// simple version too, for small ones and those further off; the kelp, tall
// enough to be seen changing, settles into its own. Pure data, no renderer.
import { random } from './noise.mjs?v=regions-1';

const TAU = Math.PI * 2;
function sketch(seed) {
  const position = [], paint = [], index = [], rand = random(seed);
  const point = (x, y, z, b = 1, pale = 0, glow = 0, sway = 0) => { position.push(x, y, z); paint.push(b, pale, glow, sway); return position.length / 3 - 1; };
  const quad = (a, b, c, d) => index.push(a, c, b, b, c, d);
  // A round stem through points [x, y, z, radius], capped with a point.
  function stem(path, sides, look) {
    let last = null;
    path.forEach(([x, y, z, r], i) => {
      const [ax, ay, az] = path[Math.max(0, i - 1)], [bx, by, bz] = path[Math.min(path.length - 1, i + 1)];
      let dx = bx - ax, dy = by - ay, dz = bz - az; const l = Math.hypot(dx, dy, dz) || 1; dx /= l; dy /= l; dz /= l;
      // Two directions across the stem.
      let ux = Math.abs(dy) > .9 ? 1 : dz, uz = Math.abs(dy) > .9 ? 0 : -dx, uy = 0; const across = ux * dx + uy * dy + uz * dz; ux -= across * dx; uy -= across * dy; uz -= across * dz;
      const m = Math.hypot(ux, uy, uz) || 1; ux /= m; uy /= m; uz /= m;
      const vx = dy * uz - dz * uy, vy = dz * ux - dx * uz, vz = dx * uy - dy * ux, t = i / (path.length - 1), ring = [];
      if (r <= 0) ring.push(point(x, y, z, ...look(t)));
      else for (let k = 0; k < sides; k++) { const a = k / sides * TAU, c = Math.cos(a) * r, s = Math.sin(a) * r; ring.push(point(x + ux * c + vx * s, y + uy * c + vy * s, z + uz * c + vz * s, ...look(t))); }
      if (last) for (let k = 0; k < sides; k++) {
        const n = (k + 1) % sides;
        if (ring.length === 1) index.push(last[k], last[n], ring[0]);
        else index.push(last[k], last[n], ring[k], last[n], ring[n], ring[k]);
      }
      last = ring;
    });
  }
  // A dome of rings and spokes; shape(angle, t) gives [out, up, ...paint] with
  // t 0 at the top and 1 at the rim.
  function dome(spokes, rings, shape) {
    const [, topY, ...topPaint] = shape(0, 0), top = point(0, topY, 0, ...topPaint);
    let last = null;
    for (let j = 1; j <= rings; j++) {
      const ring = Array.from({ length: spokes }, (_, i) => { const a = i / spokes * TAU, [out, up, ...look] = shape(a, j / rings); return point(Math.sin(a) * out, up, Math.cos(a) * out, ...look); });
      for (let i = 0; i < spokes; i++) {
        const n = (i + 1) % spokes;
        if (!last) index.push(top, ring[i], ring[n]);
        else index.push(last[i], ring[i], last[n], last[n], ring[i], ring[n]);
      }
      last = ring;
    }
  }
  return { rand, point, quad, stem, dome, index, done: () => ({ position: new Float32Array(position), paint: new Float32Array(paint), index: new Uint16Array(index) }) };
}

const shapes = {
  rock() {
    const s = sketch(3), bumps = Array.from({ length: 5 }, () => [1 + Math.floor(s.rand() * 4), s.rand() * TAU, .05 + s.rand() * .07]);
    s.dome(11, 5, (a, t) => {
      const lump = 1 + bumps.reduce((sum, [k, phase, size]) => sum + size * Math.sin(k * a + phase + t * 3), 0), lat = t * 1.75;
      return [Math.sin(Math.min(lat, 1.7)) * lump, Math.cos(lat) * (.92 + .1 * Math.sin(a * 2 + 1)) * (t ? lump : 1), .62 + .45 * (1 - t), 0, 0, 0];
    });
    return s.done();
  },
  staghorn(simple) {
    const s = sketch(11);
    const grow = (x, y, z, a, lean, length, r, left) => {
      const dx = Math.sin(a) * Math.sin(lean), dz = Math.cos(a) * Math.sin(lean), dy = Math.cos(lean), mx = x + dx * length * .5, my = y + dy * length * .5 + .02, mz = z + dz * length * .5;
      const ex = x + dx * length * .95, ey = y + dy * length + .06, ez = z + dz * length * .95, dark = .42 + .5 * Math.min(1, y / .5);
      s.stem([[x, y, z, r], ...(simple ? [] : [[mx, my, mz, r * .82]]), [ex, ey, ez, r * (left ? .66 : .5)], [ex + dx * r, ey + r * 1.3, ez + dz * r, 0]], simple ? 3 : 4, t => [dark + .4 * t, left ? .1 * t : t ** 3 * .75, 0, 0]);
      if (left) for (let k = 0; k < 2; k++) grow(ex, ey - .02, ez, a + (k ? 1 : -1) * (.5 + s.rand() * .7), Math.max(.12, lean * .55 + (s.rand() - .35) * .55), length * (.58 + s.rand() * .22), r * .68, left - 1);
    };
    for (let i = 0; i < 6; i++) grow(0, 0, 0, i / 6 * TAU + s.rand() * .5, i ? .55 + s.rand() * .5 : .1, simple ? .54 : .42 + s.rand() * .14, .085, simple ? 1 : 2);
    return s.done();
  },
  brain() {
    const s = sketch(17);
    s.dome(15, 6, (a, t) => { const lump = 1 + .05 * Math.sin(a * 3 + 1) + .035 * Math.sin(a * 5 + t * 4); return [Math.sin(t * 1.72) * lump, Math.cos(t * 1.72) * .86 + .03 * Math.sin(a * 4 + t * 5), .5 + .6 * (1 - t), .06, 0, 0]; });
    return s.done();
  },
  table(simple) {
    const s = sketch(23);
    s.stem([[0, 0, 0, .24], [.02, .22, 0, .12], [.03, .5, .02, .3]], simple ? 4 : 6, t => [.4 + .2 * t, 0, 0, 0]);
    // Two tiers of plate, thin at the rim, ragged and pale where they grow.
    for (const [y, r, turn] of [[.52, 1, 0], [.72, .56, 2]]) {
      const edge = Array.from({ length: 18 }, () => .84 + s.rand() * .22);
      for (const under of simple ? [0] : [0, 1]) {
        const start = s.index.length;
        s.dome(simple ? 9 : 18, simple ? 2 : 3, (a, t) => { const e = edge[Math.round(a / TAU * 18) % 18], out = r * t * (t === 1 ? e : 1); return [out, y + .12 * t * t * r + Math.sin(a * 5 + turn) * .015 * t - (under ? .05 * (1 - t) + .012 : 0), under ? .38 : .72 + .3 * t, under ? 0 : .5 * t ** 5, 0, 0]; });
        if (under) for (let i = start; i < s.index.length; i += 3) [s.index[i + 1], s.index[i + 2]] = [s.index[i + 2], s.index[i + 1]];
      }
    }
    return s.done();
  },
  fan(simple) {
    // A sea fan: one flat, much-forked lattice, facing z.
    const s = sketch(31);
    const fork = (x, y, a, length, r, left) => {
      const ex = x + Math.sin(a) * length, ey = y + Math.cos(a) * length, z = (s.rand() - .5) * .05;
      const p = [[x, y], [ex, ey]].map(([px, py], i) => { const w = r * (i ? .72 : 1), nx = Math.cos(a) * w, ny = -Math.sin(a) * w, b = .6 + .5 * Math.min(1, py), flex = Math.min(1, py) * .55; return [s.point(px - nx, py - ny, z * i, b, left ? 0 : i * .35, 0, flex), s.point(px + nx, py + ny, z * i, b, left ? 0 : i * .35, 0, flex)]; });
      s.quad(p[0][0], p[0][1], p[1][0], p[1][1]);
      if (left) for (const side of left > 3 ? [-1, 0, 1] : [-1, 1]) fork(ex, ey, a * .92 + side * (.3 + s.rand() * .16), length * (.74 + s.rand() * .16), r * .72, left - 1);
    };
    fork(0, 0, 0, simple ? .3 : .24, simple ? .06 : .045, simple ? 4 : 5);
    return s.done();
  },
  sponge(simple) {
    // Open tubes in a cluster, dark down their throats.
    const s = sketch(37);
    for (let i = 0; i < (simple ? 4 : 6); i++) {
      const a = i / 5 * TAU + s.rand(), out = i ? .2 + s.rand() * .14 : 0, x = Math.sin(a) * out, z = Math.cos(a) * out, h = .6 + s.rand() * .55, r = .1 + s.rand() * .05, lx = x * 1.7, lz = z * 1.7;
      s.stem([[x, 0, z, r * .7], [(x + lx) / 2, h * .5, (z + lz) / 2, r], [lx, h, lz, r * 1.12], [lx, h + .02, lz, r * .74], [lx * .98, h * .72, lz * .98, r * .55], [lx * .95, h * .6, lz * .95, 0]], simple ? 4 : 7, t => t < .55 ? [.5 + t, .1 * t, 0, .06 * t] : t < .7 ? [1.05, .3, 0, .06] : [.16, 0, 0, .05]);
    }
    return s.done();
  },
  finger(simple) {
    const s = sketch(41);
    const stems = simple ? 9 : 17;
    for (let i = 0; i < stems; i++) {
      const a = i * 2.4, out = .62 * Math.sqrt(i / stems), x = Math.sin(a) * out, z = Math.cos(a) * out, h = .75 - out * .55 + s.rand() * .16, r = (simple ? .105 : .075) + s.rand() * .03;
      s.stem([[x * .7, 0, z * .7, r], [x * .95, h * .55, z * .95, r * 1.05], [x * 1.08, h, z * 1.08, r * .8], [x * 1.1, h + r * .7, z * 1.1, 0]], simple ? 3 : 5, t => [.42 + .62 * t, .35 * t ** 4, 0, 0]);
    }
    return s.done();
  },
  anemone(simple) {
    const s = sketch(43);
    s.stem([[0, 0, 0, .34], [0, .22, 0, .3], [0, .27, 0, 0]], 8, t => [.5 + .2 * t, 0, 0, 0]);
    const arms = simple ? 11 : 26;
    for (let i = 0; i < arms; i++) {
      const a = i * 2.4, out = .3 * Math.sqrt((i + .5) / arms), x = Math.sin(a), z = Math.cos(a), l = .42 + s.rand() * .22, lean = .25 + out * 2.2, r = simple ? .055 : .034;
      s.stem([[x * out, .2, z * out, r], [x * (out + l * .3 * lean), .2 + l * .6, z * (out + l * .3 * lean), r * .9], [x * (out + l * .75 * lean), .2 + l * .92, z * (out + l * .75 * lean), r * 1.2], [x * (out + l * .8 * lean), .2 + l * .98, z * (out + l * .8 * lean), 0]], 3, t => [.62 + .45 * t, .55 * t ** 3, .1 * t, .35 + .9 * t]);
    }
    return s.done();
  },
  kelp(simple) {
    // One metre tall here, stretched to its own height: a stipe with a blade
    // and its float every little way up, and a canopy streaming from the top.
    // The simple one is the same plant with every other blade, drawn wider.
    // The change is in plain sight, so the full one first settles into it
    // (reef.mjs). into: for each point, the two of the simple plant's that it
    // goes between, and how far.
    const s = sketch(47), wind = y => [Math.sin(y * 9) * .1, Math.cos(y * 7) * .1], rings = simple ? 5 : 10, into = [];
    s.stem(Array.from({ length: rings + 1 }, (_, i) => { const y = i / rings, [x, z] = wind(y); return [x, y, z, .028 * (1 - y * .5)]; }), 3, t => [.45 + .3 * t, 0, 0, .15 + .85 * t]);
    for (let i = 0; i <= rings; i++) for (let k = 0; k < 3; k++) into.push(Math.floor(i / 2) * 3 + k, Math.ceil(i / 2) * 3 + k, i % 2 / 2);
    const blades = 46, across = simple ? 2 : 4;
    for (let i = 0; i < blades; i++) {
      const y = .06 + .93 * (i / (blades - 1)) ** .8, [x, z] = wind(y), a = i * 2.4 + s.rand(), l = (.55 + s.rand() * .5) * (y > .9 ? 1.5 : 1), w = (.075 + s.rand() * .04) * (simple ? 1.95 : 1), c = Math.cos(a), n = Math.sin(a), hang = (y > .9 ? .004 : -.02) - s.rand() * .015, flex = .15 + .85 * y;
      if (simple && i % 2) continue;
      const root = Math.min(4, Math.floor(y * 5)), first = 18 + i / 2 * 6;
      let last = null;
      for (let j = 0; j <= across; j++) {
        const t = j / across, wide = w * (simple ? [.25, 1, .06] : [.22, .85, 1, .72, .05])[j], out = l * t, up = y + .012 * Math.sin(t * 3) + hang * t * t, curl = Math.sin(t * 5 + i) * .05, look = [.72 + .45 * t, .06 * t, 0, flex + .16 * t];
        const at = [s.point(x + n * out - c * (wide - curl), up + wide * .05, z + c * out + n * (wide - curl), ...look), s.point(x + n * out + c * (wide + curl), up - wide * .05, z + c * out - n * (wide + curl), ...look)];
        if (last) s.quad(last[0], last[1], at[0], at[1]);
        last = at;
        // (A blade the simple plant is without draws back into the stipe.)
        for (const side of [0, 1]) if (i % 2) into.push(root * 3, root * 3 + 3, y * 5 - root); else into.push(first + Math.floor(j / 2) * 2 + side, first + Math.ceil(j / 2) * 2 + side, j % 2 / 2);
      }
    }
    return simple ? s.done() : { ...s.done(), into };
  },
  grass() {
    const s = sketch(53);
    for (let i = 0; i < 13; i++) {
      const a = i * 2.4, out = .34 * Math.sqrt(s.rand()), x = Math.sin(a) * out, z = Math.cos(a) * out, h = .55 + s.rand() * .5, lean = .1 + s.rand() * .3, w = .018 + s.rand() * .012, c = Math.cos(a + 1), n = Math.sin(a + 1), shade = .8 + s.rand() * .3;
      let last = null;
      for (let j = 0; j <= 3; j++) {
        const t = j / 3, wide = w * (1 - t ** 3 * .85), px = x + Math.sin(a) * lean * t * t, pz = z + Math.cos(a) * lean * t * t, look = [(.28 + .8 * t) * shade, .12 * t ** 3, 0, t];
        const at = [s.point(px - c * wide, h * t, pz + n * wide, ...look), s.point(px + c * wide, h * t, pz - n * wide, ...look)];
        if (last) s.quad(last[0], last[1], at[0], at[1]);
        last = at;
      }
    }
    return s.done();
  },
  lettuce() {
    // Whorls of thin upright plates, like a cabbage.
    const s = sketch(59);
    for (let k = 0; k < 9; k++) {
      const a0 = k * 2.4, r = .16 + .72 * (k / 9), tall = .62 - .3 * (k / 9) + s.rand() * .1, span = 1 + s.rand() * .5;
      let last = null;
      for (let i = 0; i <= 6; i++) {
        const a = a0 + (i / 6 - .5) * span, wave = Math.sin(i * 2.1 + k) * .05, h = tall * (.7 + .3 * Math.sin(i / 6 * Math.PI));
        const at = [s.point(Math.sin(a) * r * .5, 0, Math.cos(a) * r * .5, .36), s.point(Math.sin(a) * (r * .8 + wave), h * .6, Math.cos(a) * (r * .8 + wave), .78), s.point(Math.sin(a) * (r * 1.12 + wave * 2), h, Math.cos(a) * (r * 1.12 + wave * 2), 1.08, .55)];
        if (last) { s.quad(last[0], at[0], last[1], at[1]); s.quad(last[1], at[1], last[2], at[2]); }
        last = at;
      }
    }
    return s.done();
  },
  starfish() {
    const s = sketch(61);
    s.dome(10, 2, (a, t) => { const arm = Math.round(a / TAU * 10) % 2 === 0; return [t * (arm ? 1 : .36) * (t < 1 ? .55 : 1), .2 * (1 - t) + (arm ? .03 : 0), 1.05 - .35 * t, .12 * (1 - t), 0, 0]; });
    return s.done();
  },
  urchin() {
    const s = sketch(67);
    s.dome(7, 3, (a, t) => [Math.sin(t * 1.8) * .42, .3 + Math.cos(t * 1.8) * .36, .8, 0, 0, 0]);
    for (let i = 0; i < 34; i++) {
      const y = 1 - i / 34 * 1.15, r = Math.sqrt(Math.max(0, 1 - y * y)), a = i * 2.4, x = Math.sin(a) * r, z = Math.cos(a) * r, w = .035;
      const p = [0, 1, 2].map(k => s.point(x * .4 + Math.cos(a) * w * (k - 1), .3 + y * .34 + (k === 1 ? w : 0), z * .4 - Math.sin(a) * w * (k - 1), .7)), tip = s.point(x * 1.05, .3 + y * .95, z * 1.05, 1.5, .25);
      s.index.push(p[0], p[1], tip, p[1], p[2], tip);
    }
    return s.done();
  },
  glow(simple) {
    // Deep-sea whips, a string of lights up each and a lantern at the end.
    const s = sketch(71);
    for (let i = 0; i < 5; i++) {
      const a = i / 5 * TAU + s.rand(), h = .7 + s.rand() * .7, bend = .16 + s.rand() * .3, x = Math.sin(a), z = Math.cos(a);
      const at = t => [x * (.04 + bend * t * t), h * t, z * (.04 + bend * t * t)];
      s.stem([0, .35, .7, 1].map(t => [...at(t), .022 * (1.2 - t * .6)]), 3, t => [.5, 0, .1 + .25 * t, .2 + .7 * t]);
      const [tx, ty, tz] = at(1), r = .05 + s.rand() * .03;
      s.stem([[tx, ty - r * .6, tz, r * .3], [tx, ty + r * .2, tz, r], [tx, ty + r, tz, r * .7], [tx, ty + r * 1.5, tz, 0]], 5, () => [1, .12, 1, .9]);
      for (let k = 1; k < 5 && !simple; k++) { const [bx, by, bz] = at(k / 5), q = .02 + s.rand() * .012; s.stem([[bx, by - q, bz, q * .4], [bx + q, by, bz, q * 1.3], [bx, by + q * 1.6, bz, 0]], 3, () => [1, .1, .8, .2 + .7 * k / 5]); }
    }
    return s.done();
  },
  weed() {
    // Pondweed: three metres of leafy stems.
    const s = sketch(73);
    for (let i = 0; i < 4; i++) {
      const a0 = i / 4 * TAU + s.rand(), bx = Math.sin(a0) * .16, bz = Math.cos(a0) * .16, h = 2.1 + s.rand() * .9;
      const at = y => [bx * (1 + y * .55) + Math.sin(y * 2 + i) * .06, bz * (1 + y * .55) + Math.cos(y * 1.7 + i) * .06];
      s.stem([0, .3, .6, .85, 1].map(t => { const [x, z] = at(h * t); return [x, h * t, z, .016]; }), 3, t => [.4 + .3 * t, 0, 0, .2 + .8 * t]);
      for (let k = 0; k < 13; k++) {
        const t = .1 + .9 * k / 12, y = h * t, [x, z] = at(y), a = k * 2.2 + i, l = .46 * (1.15 - t * .5) + s.rand() * .1, w = .085, c = Math.cos(a), n = Math.sin(a), look = f => [.62 + .5 * f + .15 * t, .05, 0, .2 + .8 * t + .1 * f];
        const p = [s.point(x, y, z, ...look(0)), s.point(x + n * l * .5 - c * w, y + .1, z + c * l * .5 + n * w, ...look(.5)), s.point(x + n * l * .5 + c * w, y + .1, z + c * l * .5 - n * w, ...look(.5)), s.point(x + n * l, y + .04, z + c * l, ...look(1))];
        s.index.push(p[0], p[1], p[2], p[2], p[1], p[3]);
      }
    }
    return s.done();
  },
};
export const buildFlora = (kind, simple = false) => shapes[kind](simple);
export const hasSimple = kind => shapes[kind].length > 0;

// The swimmers face +z. Paint here: r brightness, g pale, b glow, a how much
// the swimming stroke moves the point (a fish's tail, a ray's wingtips, the
// jellyfish's skirt and tentacles).
const swimmers = {
  fish() {
    const s = sketch(83), ring = [[.5, .015, .01], [.36, .13, .07], [.12, .2, .1], [-.16, .15, .07], [-.38, .05, .025]];
    let last = null;
    for (const [z, h, w] of ring) {
      const swing = Math.max(0, .5 - z) ** 1.5, at = [s.point(0, h, z, .62, 0, 0, swing), s.point(w, 0, z, 1, .12, 0, swing), s.point(0, -h * .9, z, 1, .6, 0, swing), s.point(-w, 0, z, 1, .12, 0, swing)];
      if (last) for (let k = 0; k < 4; k++) { const n = (k + 1) % 4; s.index.push(last[k], last[n], at[k], last[n], at[n], at[k]); }
      last = at;
    }
    const fin = (...points) => { const p = points.map(([y, z, b]) => s.point(0, y, z, b, .1, 0, Math.max(0, .5 - z) ** 1.5)); for (let k = 2; k < p.length; k++) s.index.push(p[0], p[k - 1], p[k]); };
    fin([0, -.34, .9], [.17, -.62, 1.1], [.02, -.52, .8], [-.17, -.62, 1.1]);
    fin([.19, .18, .7], [.31, -.02, .9], [.14, -.2, .7]);
    fin([-.12, -.05, .7], [-.22, -.2, .9], [-.09, -.26, .7]);
    return s.done();
  },
  ray() {
    const s = sketch(89), nx = 9, nz = 6;
    const rows = Array.from({ length: nz + 1 }, (_, j) => Array.from({ length: nx }, (_, i) => {
      const u = i / (nx - 1) * 2 - 1, v = j / nz, wide = Math.sin(Math.min(1, v * 1.25 + .16) * Math.PI) ** .8, out = u * wide, z = .55 - v * 1.05 - Math.abs(out) * .22;
      return s.point(out * 1.15, .13 * (1 - u * u) * Math.sin(Math.PI * Math.min(1, v + .1)), z, .8 + .2 * (1 - Math.abs(u)), Math.abs(u) > .8 ? .15 : 0, 0, Math.abs(out));
    }));
    for (let j = 0; j < nz; j++) for (let i = 0; i < nx - 1; i++) s.index.push(rows[j][i], rows[j + 1][i], rows[j][i + 1], rows[j][i + 1], rows[j + 1][i], rows[j + 1][i + 1]);
    s.stem([[0, .02, -.45, .03], [0, 0, -.95, .016], [0, 0, -1.5, 0]], 3, () => [.7, 0, 0, 0]);
    for (const side of [-1, 1]) s.stem([[side * .12, .02, .5, .035], [side * .15, 0, .66, .03], [side * .12, -.05, .78, 0]], 4, () => [.75, 0, 0, 0]);
    return s.done();
  },
  jelly() {
    const s = sketch(97);
    s.dome(14, 5, (a, t) => [Math.sin(t * 1.75) * .5 * (1 + (t === 1 ? .04 * Math.sin(a * 7) : 0)), Math.cos(t * 1.75) * .42, .8 + .3 * t, .25 + .3 * t ** 4, .35 + .5 * t ** 3, .12 + t * .5]);
    for (let i = 0; i < 13; i++) {
      const inner = i < 5, a = i * 2.4, r = inner ? .1 : .44, l = inner ? .75 + s.rand() * .3 : 1.1 + s.rand() * .9, w = inner ? .045 : .012;
      let last = null;
      for (let j = 0; j <= 5; j++) {
        const t = j / 5, x = Math.sin(a) * r * (1 - .3 * t), z = Math.cos(a) * r * (1 - .3 * t), y = .02 - l * t, wide = w * (1 - .7 * t), at = [s.point(x - Math.cos(a) * wide, y, z + Math.sin(a) * wide, .9, .3, .5 * (1 - t), .5 + t), s.point(x + Math.cos(a) * wide, y, z - Math.sin(a) * wide, .9, .3, .5 * (1 - t), .5 + t)];
        if (last) s.quad(last[0], last[1], at[0], at[1]);
        last = at;
      }
    }
    return s.done();
  },
};
export const buildSwimmer = kind => swimmers[kind]();
