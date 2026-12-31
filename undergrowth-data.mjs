import { CHUNK, GRID, hash, noise, smoothstep, cellWeights } from './world.mjs?v=forest-1';
import { TREELINE, presence, regionsOf } from './regions.mjs?v=forest-1';
import { gapTo } from './logs.mjs?v=forest-1';
import { KIND, KINDS } from './undergrowth-models.mjs?v=forest-1';

// What covers a forest's floor between its trees: which plants, twigs and
// cones lie where, worked out in the worker from the built terrain triangles
// as the grass is (grass-data.mjs). Drawn by undergrowth.mjs. No renderer.

// Each plant takes eight numbers: x and z from the chunk's corner and y, its
// size, which way it is turned, its rank (0–1: the lower, the longer it is
// kept as they thin out with distance or a lower quality), and its ground's
// slope and colour, packed into a number each.
export const STRIDE = 8;
// They are kept in squares of 12 m, kind by kind, for the renderer to pass
// over those out of sight without looking at a single plant.
export const PATCHES = 8, PATCH = CHUNK / PATCHES;
// 1.2 m cells: each may grow one tall plant and hold one low thing.
const CELLS = 80;
const STEEPEST = .6, VERGE = 6.5, SIDE = CHUNK / GRID + 1;

const packSlope = (gx, gz) => { const q = v => Math.round((Math.min(1, Math.max(-1, v)) * .5 + .5) * 4095); return q(gx) * 4096 + q(gz); };
const packColor = (r, g, b) => { const q = v => Math.round(Math.sqrt(Math.min(1, Math.max(0, v))) * 255); return q(r) * 65536 + q(g) * 256 + q(b); };

// The floors, by the name a region asks for (undergrowth, regions.mjs). Each
// is two layers, of tall plants and of low things: grow(at, damp) gives how
// likely each of its kinds is in a cell, which together come to less than MOST,
// and sizes how small and how large they are. at(size, k) is noise in blotches
// of that many metres, a different one for each k, and damp is 1 in a hollow
// and 0 on a rise. near(gap) changes what grows by how far off the nearest
// trunk is (m).
const MOST = .85, drift = smoothstep;
const FLOORS = {
  // Ferns nearly everywhere, in thick banks with thinner places between;
  // sorrel in drifts under and around them, moss on whatever stays damp.
  rainforest: [
    { kinds: ['fern', 'seedling'], sizes: [[.62, 1.12], [.6, 1.25]],
      grow(at, damp) { return [.13 + drift(.3, .62, at(13, 0) * .7 + at(4.5, 1) * .3 + damp * .1) * (.39 + .16 * damp), .035]; } },
    { kinds: ['sorrel', 'moss', 'twigs', 'mushroom'], sizes: [[.75, 1.3], [.6, 1.4], [.6, 1.35], [.75, 1.4]],
      grow(at, damp) { return [drift(.44, .6, at(10, 2) * .75 + at(3.5, 3) * .25 + damp * .06) * .52, .1 + .26 * drift(.35, .7, at(7, 4)) * (.7 + .6 * damp), .045, .01 + .025 * drift(.6, .8, at(6, 5))]; } },
  ],
  // Needles and little else: bracken in loose colonies, lupines where the sun
  // gets in between the trees, and what the great trees shed about their feet.
  sequoia: [
    { kinds: ['lupine', 'bracken', 'seedling'], sizes: [[.75, 1.2], [.62, 1.05], [.5, 1.1]], near: gap => [smoothstep(3, 6, gap), 1, 1],
      grow(at, damp) { return [drift(.58, .7, at(14, 2) * .8 + at(4, 3) * .2) * .42, .008 + drift(.56, .7, at(17, 0) * .8 + at(5, 1) * .2 + damp * .07) * .3, .014]; } },
    { kinds: ['cones', 'bark', 'duff'], sizes: [[.8, 1.3], [.6, 1.15], [.7, 1.3]], near: gap => { const shed = 1 - .7 * smoothstep(3, 12, gap); return [shed, shed, 1]; },
      grow(at) { return [.055, .055, .16 + .42 * drift(.35, .7, at(9, 4))]; } },
  ],
};

// ground: the near chunk's terrain (terrain.mjs); props: what else stands in
// the chunk, whose trunks are kept clear. Null where nothing grows.
export function buildUndergrowth(world, cx, cz, ground, props = []) {
  const wx = cx * CHUNK, wz = cz * CHUNK, corners = SIDE * SIDE, { position, color } = ground;
  // What varies slowly is worked out at the corners of the terrain's 4 m grid
  // (how much of the ground is forest, how damp it is, how far the road is),
  // and how thickly each kind grows at every second cell; plants blend between.
  const forests = [], damp = new Float32Array(corners), roads = new Float32Array(corners);
  for (const region of regionsOf(world)) {
    if (!region.undergrowth) continue;
    const share = new Float32Array(corners);
    let most = 0;
    for (let i = 0; i < corners; i++) most = Math.max(most, share[i] = presence(world, region, wx + position[i * 3], wz + position[i * 3 + 2], position[i * 3 + 1]));
    if (most > .2) forests.push({ share, layers: FLOORS[region.undergrowth], seed: world.seed + 1100 + 40 * Object.keys(FLOORS).indexOf(region.undergrowth) });
  }
  if (!forests.length) return null;
  // Whether there is any lake or river to keep out of (a river is at least 5 m wide).
  let wet = !world.lakeAt || !world.riverAt;
  for (let i = 0; i < corners; i++) {
    const x = wx + position[i * 3], z = wz + position[i * 3 + 2];
    roads[i] = world.roadAt(x, z).d; damp[i] = smoothstep(-1.2, 3, world.hollow?.(x, z) ?? 0);
    if (!wet && !(i & 1)) { const river = world.riverAt(x, z); wet = Boolean(world.lakeAt(x, z) || river && river.d < river.width / 2 + 8); }
  }
  const sites = world.featuresNear(wx + CHUNK / 2, wz + CHUNK / 2, 275 + CHUNK);
  // The props within reach of each patch. (Stones and bushes have no trunk to
  // hit, but are no place to grow either.)
  const standing = Array.from({ length: PATCHES * PATCHES }, () => []);
  for (const p of props) {
    const clear = { ...p, wide: Math.max(p.r ?? 0, .5 * (p.size ?? 0)) };
    for (let j = 0; j < PATCHES; j++) for (let i = 0; i < PATCHES; i++) if (gapTo(p, wx + (i + .5) * PATCH, wz + (j + .5) * PATCH) < PATCH * .71 + clear.wide + 12) standing[j * PATCHES + i].push(clear);
  }

  // Every plant as it is found, and which are of each kind in each patch.
  const found = [], piles = Array.from({ length: KINDS.length * PATCHES * PATCHES }, () => []), step = CHUNK / CELLS, HALF = CELLS / 2, across = HALF + 1;
  const mixOf = (values, i, side, u, v) => (values[i] * (1 - u) + values[i + 1] * u) * (1 - v) + (values[i + side] * (1 - u) + values[i + side + 1] * u) * v;
  for (const { share, layers, seed } of forests) layers.forEach(({ kinds, sizes, near, grow }, layer) => {
    const own = seed + layer * 20, tall = layer === 0, odds = kinds.map(() => new Float32Array(across * across));
    for (let j = 0, n = 0; j <= HALF; j++) for (let i = 0; i <= HALF; i++, n++) {
      const x = i * step * 2, z = j * step * 2, tx = Math.min(SIDE - 2, Math.floor(x / GRID)), tz = Math.min(SIDE - 2, Math.floor(z / GRID));
      const chances = grow((size, k) => noise((wx + x) / size + k * 7.7, (wz + z) / size - k * 3.1, seed + 5 + k), mixOf(damp, tz * SIDE + tx, SIDE, x / GRID - tx, z / GRID - tz));
      for (let k = 0; k < kinds.length; k++) odds[k][n] = chances[k];
    }
    for (let iz = 0; iz < CELLS; iz++) for (let ix = 0; ix < CELLS; ix++) {
      const gx = cx * CELLS + ix, gz = cz * CELLS + iz, roll = hash(gx, gz, own);
      if (roll > MOST) continue;
      const x = (ix + .08 + hash(gx, gz, own + 1) * .84) * step, z = (iz + .08 + hash(gx, gz, own + 2) * .84) * step;
      const tx = Math.floor(x / GRID), tz = Math.floor(z / GRID), u = x / GRID - tx, v = z / GRID - tz, i = tz * SIDE + tx, j = i + SIDE;
      const here = smoothstep(.18, .62, mixOf(share, i, SIDE, u, v));
      // Which kind, if any: the roll falls among their chances.
      const hx = x / step / 2, hz = z / step / 2, hi = Math.floor(hz) * across + Math.floor(hx), hu = hx % 1, hv = hz % 1;
      let sum = 0;
      for (let k = 0; k < kinds.length; k++) sum += mixOf(odds[k], hi, across, hu, hv);
      if (roll > here * sum) continue;
      // On the triangle it stands on, and that one's slope.
      const a = position[i * 3 + 1], b = position[i * 3 + 4], c = position[j * 3 + 1], d = position[j * 3 + 4], w = cellWeights(u, v, a, b, c, d), y = a * w[0] + b * w[1] + c * w[2] + d * w[3];
      const su = u > .5 ? -.05 : .05, sv = v > .5 ? -.05 : .05, wu = cellWeights(u + su, v, a, b, c, d), wv = cellWeights(u, v + sv, a, b, c, d);
      const gradX = (a * wu[0] + b * wu[1] + c * wu[2] + d * wu[3] - y) / (su * GRID), gradZ = (a * wv[0] + b * wv[1] + c * wv[2] + d * wv[3] - y) / (sv * GRID);
      const room = here * (1 - smoothstep(.3, STEEPEST, Math.hypot(gradX, gradZ))) * (1 - smoothstep(TREELINE - 35, TREELINE, y));
      if (roll > room * sum) continue;
      const px = wx + x, pz = wz + z, patch = Math.floor(z / PATCH) * PATCHES + Math.floor(x / PATCH);
      let gap = 30;
      for (const p of standing[patch]) gap = Math.min(gap, gapTo(p, px, pz) - p.wide);
      if (gap < .3) continue;
      const shares = near?.(gap);
      let chance = roll / room, k = 0;
      for (; k < kinds.length; k++) { const odd = mixOf(odds[k], hi, across, hu, hv) * (shares ? shares[k] : 1); if (chance < odd) break; chance -= odd; }
      if (k === kinds.length) continue;
      const size = sizes[k][0] + (sizes[k][1] - sizes[k][0]) * hash(gx, gz, own + 3), wide = tall ? size : 0;
      if (gap < .3 + wide * .35) continue;
      // A ragged verge: here and there a plant reaches nearly to the shoulder.
      if (mixOf(roads, i, SIDE, u, v) < VERGE + 7) {
        const verge = VERGE + 3.4 * Math.min(1, .15 + 1.1 * noise(px / 5, pz / 5, seed + 15)) * hash(gx, gz, own + 4) ** .6 + wide * .5;
        if (world.roadAt(px, pz).d < verge) continue;
      }
      if (wet && (world.waterAt?.(px, pz) || world.iceAt?.(px, pz)) || world.reserved(px, pz, sites)) continue;
      const tint = k => color ? w[0] * color[i * 3 + k] + w[1] * color[i * 3 + 3 + k] + w[2] * color[j * 3 + k] + w[3] * color[j * 3 + 3 + k] : [.05, .07, .03][k];
      piles[KIND[kinds[k]] * PATCHES * PATCHES + patch].push(found.length);
      found.push(x, y - .02, z, size, hash(gx, gz, own + 5) * Math.PI * 2, hash(gx, gz, own + 6), packSlope(gradX, gradZ), packColor(tint(0), tint(1), tint(2)));
    }
  });
  if (!found.length) return null;

  // In order: kind by kind, patch by patch, those that thin out last coming
  // first. starts: where each pile begins (and the last ends); heights: the
  // lowest and highest ground of each patch.
  const plants = new Float32Array(found.length), starts = new Uint16Array(piles.length + 1), heights = new Float32Array(PATCHES * PATCHES * 2);
  for (let i = 0; i < heights.length; i += 2) { heights[i] = Infinity; heights[i + 1] = -Infinity; }
  let n = 0;
  piles.forEach((pile, p) => {
    const at = p % (PATCHES * PATCHES) * 2;
    starts[p] = n / STRIDE;
    for (const i of pile.sort((i, j) => found[i + 5] - found[j + 5])) {
      for (let k = 0; k < STRIDE; k++) plants[n++] = found[i + k];
      heights[at] = Math.min(heights[at], found[i + 1]); heights[at + 1] = Math.max(heights[at + 1], found[i + 1]);
    }
  });
  starts[piles.length] = n / STRIDE;
  return { plants, starts, heights };
}
