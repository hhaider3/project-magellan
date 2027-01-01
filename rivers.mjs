// Rivers: each inland sea is fed by one to three rivers, an ocean by four to
// six. A river finds its way inland from a low stretch of the shore as water
// would have found its way down: by the lowest ground, along valleys and canyon
// floors, round hills, mesas and lakes, for a few kilometres or until there is
// no way on. Its water level only ever rises upstream
// (gently, never above the ground beside it), and the land is shaped around
// it: a rounded channel, banks, and a valley floor easing back into the land;
// where it crosses a dip, low banks hold the water in. Pure logic, shared by
// the worker (terrain, water meshes) and the main thread (physics).
import { evenNoise, hash, smoothstep, clamp } from './noise.mjs?v=crags-1';
import { lakeRadius, offshore } from './lakes.mjs?v=crags-1';

// A river ends at most 6 km from its mouth, on its sea's shore: seas further
// than that beyond their shores have no rivers here.
const STEP = 24, BUCKET = 96, SEA_REACH = 4100, LONGEST = 5900;
const CELL = 64;     // the way inland is found on a grid this wide (m)
const EASIEST = .9;  // (see wayInland)
const CLIMB = .03;   // the most a river's water rises, a metre for each metre upstream
export const RIVER_REACH = 60; // riverAt is exact this far beyond a river's banks

// Every step the way inland may take on its grid: to any cell around, or a
// knight's move, with the cells it passes between.
const MOVES = [];
for (let dx = -2; dx <= 2; dx++) for (let dz = -2; dz <= 2; dz++) {
  const far = Math.max(Math.abs(dx), Math.abs(dz)), near = Math.min(Math.abs(dx), Math.abs(dz));
  if (far === 1) MOVES.push({ dx, dz, length: Math.hypot(dx, dz) * CELL, past: [] });
  else if (far === 2 && near === 1) MOVES.push({ dx, dz, length: Math.hypot(dx, dz) * CELL, past: [[Math.trunc(dx / 2), Math.trunc(dz / 2)], [Math.sign(dx), Math.sign(dz)]] });
}

// ground(x, z): natural land height; wet(x, z): over a lake or sea; lakeAt(x,
// z): the lake or sea whose water or banks a point is on; seasNear(x, z,
// radius); mountainAt(x, z) and wallAt(x, z): 0–1, mountains, and canyon walls
// and the plateaus above them.
export function createRivers({ seed, ground, wet, lakeAt, seasNear, mountainAt, wallAt = () => 0 }) {
  const bySea = new Map(), building = new Map(), buckets = new Map();
  const bounded = (map, limit) => { if (map.size > limit) map.delete(map.keys().next().value); };
  // A sea's rivers. Traced at once when something needs them now; ahead of
  // the car, a slice at a time until the clock passes until, when it returns
  // undefined to be carried on later.
  function riversOf(sea, until = Infinity) {
    if (bySea.has(sea.id)) return bySea.get(sea.id);
    let work = building.get(sea.id);
    if (!work) { bounded(building, 50); building.set(sea.id, work = build(sea)); }
    for (let step = work.next(); ; step = work.next()) {
      if (step.done) { building.delete(sea.id); bounded(bySea, 200); bySea.set(sea.id, step.value); return step.value; }
      if (performance.now() > until) return undefined;
    }
  }
  function* build(sea) {
    const key = [...sea.id].reduce((h, c) => h * 31 + c.charCodeAt(0) | 0, 7);
    const count = (sea.ocean ? 3 : 1) + (hash(key, 1, seed + 2200) < .4) + (hash(key, 2, seed + 2200) < .2), list = [], base = hash(key, 3, seed + 2200) * Math.PI * 2;
    for (let r = 0; r < count; r++) {
      const angle = base + r * Math.PI * 2 / count + (hash(key, 10 + r, seed + 2200) - .5) * 1.2;
      const river = yield* trace(`${sea.id}/${r}`, sea, angle, 2500 + 3500 * hash(key, 20 + r, seed + 2200), list);
      if (river) list.push(river);
    }
    return list;
  }
  // The lowest stretch of shore within about 20° of an angle: the river's
  // mouth, just inside the shore, and the way inland from it.
  function* mouthOf(sea, angle) {
    let best = null;
    for (let k = -3; k <= 3; k++) {
      yield;
      const ox = Math.sin(angle + k * .12), oz = Math.cos(angle + k * .12); let x = sea.x, z = sea.z;
      // Walk out from the middle of the sea to its shore.
      // (An ocean's is kilometres off: start just inside it.)
      if (sea.ocean) { const out = Math.min(sea.rx, sea.rz) / 2, shore = out - offshore(sea, x + ox * out, z + oz * out) - 60; x += ox * shore; z += oz * shore; }
      for (let n = 0; n < 200 && wet(x, z); n++) { x += ox * 20; z += oz * 20; }
      if (wet(x, z)) continue;
      const high = Math.max(ground(x + ox * 120, z + oz * 120), ground(x + ox * 300, z + oz * 300)) + Math.abs(k) * .5;
      if (!best || high < best.high) best = { x: x - ox * 30, z: z - oz * 30, ox, oz, high };
    }
    return best;
  }
  // The way inland from a mouth, as points from there up, or null if there is
  // none. It spreads out over the grid, the easiest ground first (and, of that,
  // the furthest inland: EASIEST is about the least a metre costs), until it is
  // reach metres from the mouth, or has been everywhere it can go: then the
  // river rises at the furthest point it found.
  // A generator, pausing every few cells.
  function* wayInland(sea, { x: mx, z: mz, ox, oz }, reach, siblings) {
    // (Its grid faces inland from the mouth: along the compass, rivers would
    // lean that way.)
    const side = Math.ceil(reach / CELL) + 3, n = side * 2 + 1;
    const xOf = (i, j) => mx + (oz * (i - side) + ox * (j - 2)) * CELL, zOf = (i, j) => mz + (oz * (j - 2) - ox * (i - side)) * CELL;
    const heights = new Float32Array(n * n).fill(NaN), walls = new Float32Array(n * n), ease = new Float32Array(n * n).fill(NaN);
    const heightAt = (i, j) => {
      const at = j * n + i;
      if (Number.isNaN(heights[at])) { const x = xOf(i, j), z = zOf(i, j); heights[at] = ground(x, z); walls[at] = wallAt(x, z); }
      return heights[at];
    };
    // How hard the going is through a cell, from 1 up, whatever the river's
    // level there; Infinity where there is no way.
    const easeAt = (i, j) => {
      const at = j * n + i;
      if (!Number.isNaN(ease[at])) return ease[at];
      const x = xOf(i, j), z = zOf(i, j), ax = x - mx, az = z - mz, away = Math.hypot(ax, az);
      // Inland of the mouth, not back along the shore; clear of other waters
      // and their banks, of the mountains, and of where the car starts.
      if (i < 2 || j < 2 || i > n - 3 || j > n - 3 || away > 150 && ax * ox + az * oz < away * .42) return ease[at] = Infinity;
      const lake = lakeAt(x, z);
      if (lake && (lake.id !== sea.id || away > 150 && wet(x, z)) || mountainAt(x, z) > .35 || Math.hypot(x, z) < 300 || siblings.some(o => near(o, x, z, 110))) return ease[at] = Infinity;
      const h = heightAt(i, j);
      // Valleys are easier than the ground beside them, and ridges harder; and
      // each stretch of country is a little easier or harder than the next, so
      // that on level plains a river winds.
      const proud = h - (heightAt(i - 2, j) + heightAt(i + 2, j) + heightAt(i, j - 2) + heightAt(i, j + 2)) / 4;
      const bank = lake && (sea.ocean ? offshore(sea, x, z) < 200 : lakeRadius(sea, x, z) < 1.4) ? 1.5 : 0;
      return ease[at] = .5 + 1.4 * evenNoise(x / 330, z / 330, seed + 2210) + .55 * clamp(proud + 1.5, 0, 12) + walls[at] * 25 + bank;
    };
    const cost = new Float32Array(n * n).fill(Infinity), level = new Float32Array(n * n), from = new Int32Array(n * n).fill(-1), done = new Uint8Array(n * n), heap = [];
    const push = (p, k) => { heap.push([p, k]); let c = heap.length - 1; while (c) { const q = (c - 1) >> 1; if (heap[q][0] <= heap[c][0]) break; [heap[q], heap[c]] = [heap[c], heap[q]]; c = q; } };
    const pop = () => { const top = heap[0], last = heap.pop(); if (heap.length) { heap[0] = last; let c = 0; for (;;) { const l = c * 2 + 1, r = l + 1; let m = c; if (l < heap.length && heap[l][0] < heap[m][0]) m = l; if (r < heap.length && heap[r][0] < heap[m][0]) m = r; if (m === c) break; [heap[m], heap[c]] = [heap[c], heap[m]]; c = m; } } return top; };
    const start = 3 * n + side;
    cost[start] = 0; level[start] = sea.level; push(0, start);
    let end = -1, furthest = 0;
    for (let visited = 1; heap.length; visited++) {
      if (visited % 6 === 0) yield;
      const [, k] = pop();
      if (done[k]) continue;
      done[k] = 1;
      const i = k % n, j = Math.floor(k / n), away = Math.hypot(i - side, j - 2) * CELL;
      if (away > furthest) { furthest = away; end = k; }
      if (away >= reach) break;
      for (const { dx, dz, length, past } of MOVES) {
        const a = i + dx, b = j + dz;
        if (a < 0 || b < 0 || a >= n || b >= n) continue;
        const m = b * n + a;
        if (done[m]) continue;
        let hard = easeAt(a, b);
        for (const [px, pz] of past) hard = Math.max(hard, easeAt(i + px, j + pz));
        if (hard === Infinity) continue;
        // The water there, rising no sooner than it must, and so how deep a
        // cutting it would need through higher ground, or how high a bank
        // over lower.
        const h = heights[m], water = Math.max(level[k], Math.min(h - 4, level[k] + length * CLIMB)), cut = Math.max(0, h - water - 5), banked = Math.max(0, water + 1 - h);
        const total = cost[k] + length * (hard + (cut / 5) ** 2 + (banked / 1.2) ** 2);
        if (total < cost[m]) { cost[m] = total; level[m] = water; from[m] = k; push(total + Math.max(0, reach - Math.hypot(a - side, b - 2) * CELL) * EASIEST, m); }
      }
    }
    if (end < 0) return null;
    const way = [];
    for (let k = end; k !== -1; k = from[k]) way.push([xOf(k % n, Math.floor(k / n)), zOf(k % n, Math.floor(k / n))]);
    way.push([mx, mz]);
    return way.reverse();
  }
  // The height of the water at each point of a river (the first its source):
  // the steadiest climb from its sea that keeps a little below the land. Where
  // the land dips and rises again it cuts through the rise, rather than be
  // held up by banks across the dip.
  function levelsOf(sea, xs, zs, land) {
    const count = xs.length, level = new Float32Array(count), runs = [];
    // Down from the source, points where the water would have to flow uphill
    // are run together, at a height four fifths of their land is above.
    for (const height of land) {
      let run = { heights: [height], low: height };
      while (runs.length && runs.at(-1).low < run.low) { const heights = runs.pop().heights.concat(run.heights).sort((a, b) => a - b); run = { heights, low: heights[Math.floor(heights.length * .2)] }; }
      runs.push(run);
    }
    const lie = runs.flatMap(({ heights, low }) => heights.map(() => low - .8));
    // Inside the sea's shore band the estuary stays at sea level.
    const estuary = k => k === count - 1 || (sea.ocean ? offshore(sea, xs[k], zs[k]) < 60 : lakeRadius(sea, xs[k], zs[k]) < 1.05);
    for (let k = count - 1; k >= 0; k--) level[k] = estuary(k) ? sea.level - .05 : Math.max(level[k + 1], Math.min(lie[k], level[k + 1] + STEP * CLIMB));
    return level;
  }
  // A generator, pausing often, so a river can be worked out a slice at a time.
  function* trace(id, sea, angle, length, siblings) {
    const mouth = yield* mouthOf(sea, angle);
    if (!mouth) return null;
    const { ox, oz } = mouth;
    yield;
    let way = yield* wayInland(sea, mouth, length * .6, siblings);
    if (!way) return null;
    // The grid's corners rounded off, then a point every STEP metres.
    for (let pass = 0; pass < 3; pass++) {
      const next = [way[0]];
      for (let k = 0; k < way.length - 1; k++) { const [ax, az] = way[k], [bx, bz] = way[k + 1]; next.push([ax * .75 + bx * .25, az * .75 + bz * .25], [ax * .25 + bx * .75, az * .25 + bz * .75]); }
      next.push(way.at(-1)); way = next;
    }
    const xs = [way[0][0]], zs = [way[0][1]];
    for (let k = 1, left = STEP; k < way.length && xs.length * STEP < LONGEST; k++) {
      const [ax, az] = way[k - 1], [bx, bz] = way[k], long = Math.hypot(bx - ax, bz - az);
      let at = left;
      for (; at <= long; at += STEP) { xs.push(ax + (bx - ax) * at / long); zs.push(az + (bz - az) * at / long); }
      left = at - long;
    }
    if (xs.length < 40) return null; // under a kilometre: not worth a river
    yield;
    // It winds from side to side, wherever there is open ground to wind over.
    const bends = hash(Math.round(mouth.x), Math.round(mouth.z), seed + 2211) * 900, straight = xs.map((x, k) => [x, zs[k]]);
    for (let k = 5; k < xs.length - 1; k++) {
      if (k % 24 === 0) yield;
      const [ax, az] = straight[k - 1], [bx, bz] = straight[k + 1], long = Math.hypot(bx - ax, bz - az) || 1, swing = (evenNoise(k * STEP / 210, bends, seed + 2212) - .5) * 150 * smoothstep(4, 16, k);
      const x = xs[k] + (bz - az) / long * swing, z = zs[k] - (bx - ax) / long * swing;
      ground(x, z); // (wallAt asks about the point just sampled)
      if (wallAt(x, z) < .05 && mountainAt(x, z) < .3 && !(lakeAt(x, z) && lakeAt(x, z).id !== sea.id)) { xs[k] = x; zs[k] = z; }
    }
    // It settles into the lowest ground close by: each point is drawn sideways
    // downhill, and keeps in line with its neighbours.
    for (let pass = 0; pass < 3; pass++) {
      for (let k = 4; k < xs.length - 1; k++) {
        if (k % 24 === 0) yield;
        const dx = xs[k + 1] - xs[k - 1], dz = zs[k + 1] - zs[k - 1], long = Math.hypot(dx, dz) || 1, sx = dz / long, sz = -dx / long;
        const shift = clamp((ground(xs[k] - sx * 26, zs[k] - sz * 26) - ground(xs[k] + sx * 26, zs[k] + sz * 26)) * 1.6, -9, 9);
        xs[k] += sx * shift; zs[k] += sz * shift;
      }
      for (let turn = 0; turn < 2; turn++) for (let k = 3; k < xs.length - 1; k++) { xs[k] = (xs[k - 1] + 2 * xs[k] + xs[k + 1]) / 4; zs[k] = (zs[k - 1] + 2 * zs[k] + zs[k + 1]) / 4; }
    }
    // Index 0 is the source; the last point sits inside the sea's open water.
    xs.reverse(); zs.reverse();
    // Extend the mouth straight through the sea's beach rim into deep water
    // (sea basins cross lake.level around r ≈ 0.93) without shifting upstream paths.
    let mx = xs[xs.length - 1], mz = zs[zs.length - 1];
    for (let step = 0; step < 16 && (sea.ocean ? offshore(sea, mx, mz) > -230 : lakeRadius(sea, mx, mz) > .85); step++) {
      mx -= ox * STEP; mz -= oz * STEP;
      xs.push(mx); zs.push(mz);
    }
    const land = [];
    for (let k = 0; k < xs.length; k++) { if (k % 48 === 47) yield; land.push(ground(xs[k], zs[k])); }
    let level = levelsOf(sea, xs, zs, land);
    // It rises below any place it could only reach on high banks or through a
    // gorge (but for the last stretch, where the land is shaped to the sea).
    let source = xs.length - 1;
    while (source > 0 && (lakeAt(xs[source], zs[source])?.id === sea.id || level[source - 1] - land[source - 1] < 3.5 && land[source - 1] - level[source - 1] < 24)) source--;
    if (xs.length - source < 40) return null;
    if (source) { for (const list of [xs, zs, land]) list.splice(0, source); level = levelsOf(sea, xs, zs, land); }
    const count = xs.length, points = new Float32Array(count * 2), width = new Float32Array(count), depth = new Float32Array(count);
    let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
    for (let k = 0; k < count; k++) {
      const grown = smoothstep(0, 3000, k * STEP);
      width[k] = 5 + 21 * grown; depth[k] = 1 + 2.4 * grown;
      points[k * 2] = xs[k]; points[k * 2 + 1] = zs[k];
      x0 = Math.min(x0, xs[k]); x1 = Math.max(x1, xs[k]); z0 = Math.min(z0, zs[k]); z1 = Math.max(z1, zs[k]);
    }
    return { id, points, level, width, depth, count, length: (count - 1) * STEP, sea: sea.id, box: [x0, z0, x1, z1] };
  }
  function near(r, x, z, d) {
    if (x < r.box[0] - d || x > r.box[2] + d || z < r.box[1] - d || z > r.box[3] + d) return false;
    for (let k = 0; k < r.count; k += 2) if (Math.hypot(r.points[k * 2] - x, r.points[k * 2 + 1] - z) < d) return true;
    return false;
  }
  function riversNear(x, z, radius) {
    const found = [];
    for (const sea of seasNear(x, z, radius + SEA_REACH)) for (const r of riversOf(sea))
      if (r.box[0] < x + radius && r.box[2] > x - radius && r.box[1] < z + radius && r.box[3] > z - radius) found.push(r);
    return found;
  }
  function bucket(bx, bz) {
    const key = `${bx},${bz}`;
    if (buckets.has(key)) return buckets.get(key);
    const pad = 25 + RIVER_REACH, x0 = bx * BUCKET - pad, z0 = bz * BUCKET - pad, x1 = (bx + 1) * BUCKET + pad, z1 = (bz + 1) * BUCKET + pad, list = [];
    for (const r of riversNear(bx * BUCKET + BUCKET / 2, bz * BUCKET + BUCKET / 2, BUCKET + pad)) for (let k = 0; k < r.count - 1; k++) {
      const ax = r.points[k * 2], az = r.points[k * 2 + 1], cx = r.points[k * 2 + 2], cz = r.points[k * 2 + 3];
      if (Math.max(ax, cx) < x0 || Math.min(ax, cx) > x1 || Math.max(az, cz) < z0 || Math.min(az, cz) > z1) continue;
      list.push(r, k);
    }
    bounded(buckets, 1500); buckets.set(key, list);
    return list;
  }
  // The nearest river: distance from its centre line, and its width, depth
  // and water level there (null when none is near).
  function riverAt(x, z) {
    const list = bucket(Math.floor(x / BUCKET), Math.floor(z / BUCKET));
    let best = Infinity, br = null, bk = 0, bt = 0;
    for (let n = 0; n < list.length; n += 2) {
      const r = list[n], k = list[n + 1], p = r.points, ax = p[k * 2], az = p[k * 2 + 1], dx = p[k * 2 + 2] - ax, dz = p[k * 2 + 3] - az;
      const t = clamp(((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1), 0, 1), ex = ax + dx * t - x, ez = az + dz * t - z, d2 = ex * ex + ez * ez;
      if (d2 < best) { best = d2; br = r; bk = k; bt = t; }
    }
    if (!br) return null;
    const lerp = a => a[bk] + (a[bk + 1] - a[bk]) * bt;
    return { d: Math.sqrt(best), level: lerp(br.level), width: lerp(br.width), depth: lerp(br.depth), id: br.id };
  }
  // The land shaped around rivers: a rounded channel below the water, banks
  // just above it (raised a little where the land dips), and a valley floor
  // easing back into the land.
  function carve(x, z, h) {
    const r = riverAt(x, z);
    if (!r) return h;
    const half = r.width / 2, valley = half + 10 + Math.min(RIVER_REACH, Math.abs(h - r.level) * 1.4);
    if (r.d > valley) return h;
    const target = r.d < half ? r.level - r.depth * (1 - (r.d / half) ** 2) : r.level + smoothstep(half, half + 1, r.d) * .6 + (r.d - half) * .25;
    return h + (target - h) * (1 - smoothstep(half + 4, valley, r.d));
  }
  function prepare(x, z, radius, budgetMs) {
    const until = performance.now() + budgetMs;
    for (const sea of seasNear(x, z, radius + SEA_REACH)) if (riversOf(sea, until) === undefined) return false; // (at least a step a call)
    return true;
  }
  return { riverAt, riversNear, carve, prepare };
}
