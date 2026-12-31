// Oceans: open water 5 to 9 km across on a sparse 16 km grid, all at sea level
// (height 0). Unlike the ponds and seas (lakes.mjs), which are dug into the
// finished land, an ocean is part of the lie of the land itself: roads, rivers,
// ponds and seas are all laid out over its coast. Out from the beach the bed
// falls to a bright reef shelf, over a drop-off, and down to an abyss with
// seamounts, trenches and islands. Pure logic, shared by the worker (terrain,
// water) and the physics.
import { fbm, hash, mix, noise, smoothstep } from './noise.mjs?v=regions-1';

export const OCEAN_SPACING = 16000, OCEAN_LEVEL = 0;
// The first ocean lies about 2.5 km from every start, ahead and to the right
// of the first road. Its middle is the middle of its cell of the grid.
const FIRST = { x: -4600, z: 3000 };
// The land is shaped to the coast this far inland (m), and it counts as the
// ocean's shore (sand, cherries, no ponds) this far.
const COAST = 900;
export const OCEAN_SHORE = 330;
const NAMES = ['THE AZURE OCEAN', 'THE FAR OCEAN', 'THE SILENT OCEAN', 'THE SAPPHIRE OCEAN', 'THE LONG BLUE', 'THE SUNKEN OCEAN'];

// Shoreline radius multiplier around a body of water: 1 for ponds, a few low
// harmonics for seas and oceans so their coasts have bays and headlands.
export function shapeAt(lake, angle) {
  let r = 1;
  for (const [k, a, phase] of lake.shape) r += a * Math.sin(k * angle + phase);
  return r;
}
// Normalized distance from a basin's centre: 1 at its nominal shoreline.
export function lakeRadius(lake, x, z) {
  const u = (x - lake.x) / lake.rx, v = (z - lake.z) / lake.rz;
  return Math.hypot(u, v) / (lake.shape.length ? shapeAt(lake, Math.atan2(v, u)) : 1);
}
export function lakeExtent(lake) { return Math.max(lake.rx, lake.rz) * (1 + lake.shape.reduce((sum, [, a]) => sum + a, 0)); }
// Metres outside the nominal shoreline, measured out from the middle
// (negative inside). An ocean's sizes go by this, not by its radius.
export function offshore(lake, x, z) {
  const d = Math.hypot(x - lake.x, z - lake.z), r = lakeRadius(lake, x, z);
  return r < .02 ? -Math.min(lake.rx, lake.rz) : d - d / r;
}

// How deep the water is s metres out from the beach: shallows, the reef shelf
// (to about 25 m, 440 m out), the drop-off, and the abyss.
const shelfDepth = s => 1.6 * smoothstep(0, 26, s) + 6.6 * smoothstep(14, 140, s) + 17 * smoothstep(120, 440, s);
const deepDepth = (s, deepest) => (deepest - 25) * (.5 * smoothstep(440, 760, s) + .5 * smoothstep(720, 1300, s));
// An island's own flanks fall away faster.
const flankDepth = s => 1.6 * smoothstep(0, 20, s) + 7.4 * smoothstep(8, 80, s) + 15 * smoothstep(70, 200, s) + 240 * smoothstep(190, 620, s);

export function createOceans(seed) {
  const cells = new Map();
  function atCell(cx, cz) {
    const key = `${cx},${cz}`;
    if (cells.has(key)) return cells.get(key);
    const first = cx === 0 && cz === 0, roll = k => hash(cx, cz, seed + 3300 + k);
    let ocean = null;
    if (first || roll(0) < .75) {
      const x = FIRST.x + cx * OCEAN_SPACING + (first ? 0 : (roll(1) - .5) * 3000), z = FIRST.z + cz * OCEAN_SPACING + (first ? 0 : (roll(2) - .5) * 3000);
      const shape = [[2, .05, .05], [3, .03, .04], [5, .02, .025], [9, .01, .012], [14, .006, .008]].map(([k, least, more], i) => [k, least + more * roll(10 + i), roll(20 + i) * 6.283]);
      ocean = { id: `ocean:${key}`, sea: true, ocean: true, x, z, shape, level: OCEAN_LEVEL, depth: 140 + roll(5) * 60,
        rx: first ? 3150 : 2700 + roll(3) * 1500, rz: first ? 3000 : 2700 + roll(4) * 1500,
        name: first ? NAMES[0] : NAMES[Math.floor(roll(6) * NAMES.length)], islands: [] };
      // Islands: hills with beaches of their own, clear of the coast and each other.
      for (let i = 0; i < 6; i++) {
        const angle = roll(30 + i) * 6.283, out = .22 + .5 * roll(40 + i), radius = 85 + 190 * roll(50 + i) ** 2;
        const island = { x: x + Math.sin(angle) * ocean.rx * out, z: z + Math.cos(angle) * ocean.rz * out, radius, height: 7 + radius * (.05 + .1 * roll(60 + i)) };
        if (ocean.islands.every(other => Math.hypot(other.x - island.x, other.z - island.z) > other.radius + radius + 500)) ocean.islands.push(island);
      }
    }
    if (cells.size >= 64) cells.delete(cells.keys().next().value);
    cells.set(key, ocean); return ocean;
  }
  // An ocean and its coast never leave its own cell, so a point needs only one.
  const cellOf = (x, z) => atCell(Math.round((x - FIRST.x) / OCEAN_SPACING), Math.round((z - FIRST.z) / OCEAN_SPACING));
  // The ocean whose water or shore (within reach metres inland) a point is on.
  function oceanAt(x, z, reach = OCEAN_SHORE) {
    const ocean = cellOf(x, z);
    if (!ocean || Math.hypot(x - ocean.x, z - ocean.z) > lakeExtent(ocean) + reach) return null;
    return offshore(ocean, x, z) < reach ? ocean : null;
  }
  // The depth of the bed below sea level (negative: land), out metres from
  // the nominal shoreline. The coast wanders inside that line by up to 130 m,
  // into coves; it never strays outside.
  function depthAt(ocean, x, z, out) {
    const shore = out + 130 * smoothstep(.35, .75, noise(x / 310, z / 310, seed + 3310)), s = -shore;
    if (s <= 0) return -(4.2 * smoothstep(0, 90, shore) + .012 * Math.max(0, shore - 90));
    let depth = shelfDepth(s) + deepDepth(s, ocean.depth);
    // Rolling ground everywhere, broader and taller the deeper it lies.
    const rough = smoothstep(5, 90, depth);
    depth += (fbm(x / 210, z / 210, seed + 3311, 3) - .5) * mix(1, 34, rough) * smoothstep(30, 200, s);
    if (depth > 45) {
      // Trenches wind across the abyss, and seamounts stand up out of it,
      // some nearly to the light.
      const deep = smoothstep(60, 115, depth);
      depth += deep * 62 * smoothstep(.87, .97, 1 - Math.abs(2 * fbm(x / 1500, z / 1500, seed + 3312, 2) - 1));
      const mount = deep * smoothstep(.66, .8, fbm(x / 640 + 5.7, z / 640, seed + 3313, 2));
      if (mount > 0) depth = mix(depth, 13 + 22 * noise(x / 900, z / 900, seed + 3314), mount * .94);
    }
    for (const island of ocean.islands) {
      const d = Math.hypot(x - island.x, z - island.z);
      if (d > island.radius + 800) continue;
      const edge = d - island.radius * (.78 + .44 * noise(x / 70 + 2.2, z / 70, seed + 3315));
      const own = edge > 0 ? flankDepth(edge) : -(3.2 * smoothstep(0, 36, -edge) + island.height * smoothstep(18, island.radius * .8, -edge));
      if (own < depth) depth = own;
    }
    // Reef flats stand in low steps and heads of coral, up to 5 m tall.
    const flat = smoothstep(4, 9, depth) * (1 - smoothstep(30, 44, depth));
    if (flat > 0) depth -= flat * (reefAt(x, z) * 2.2 + 3.4 * smoothstep(.6, .74, noise(x / 27, z / 27, seed + 3316)) * smoothstep(.25, .6, reefAt(x, z)));
    return depth;
  }
  // Where coral grows, 0 to 1: patches some 100 m across with open sand
  // between them, in every water (seabed-data.mjs plants them).
  function reefAt(x, z) { return smoothstep(.44, .6, fbm(x / 105 + 3.3, z / 105 - 8.1, seed + 3320, 2)); }

  // Meadows of seagrass on the open sand between the reefs, and kelp forests
  // a couple of hundred metres across (0 to 1 as well).
  const meadowAt = (x, z) => smoothstep(.47, .6, fbm(x / 62 - 11.4, z / 62 + 2.6, seed + 3321, 2)) * (1 - .85 * reefAt(x, z));
  const kelpAt = (x, z) => smoothstep(.54, .66, fbm(x / 185 + 1.9, z / 185 + 7.7, seed + 3322, 2));

  // The lie of the land with its ocean: raw() gives the land without it
  // (landforms.mjs), which open water never needs to ask for.
  function shape(x, z, raw) {
    const ocean = cellOf(x, z);
    if (!ocean || Math.hypot(x - ocean.x, z - ocean.z) > lakeExtent(ocean) + COAST) return raw();
    const out = offshore(ocean, x, z);
    if (out > COAST) return raw();
    const bed = OCEAN_LEVEL - depthAt(ocean, x, z, out);
    if (out < -160) return { height: bed, wall: 0 };
    // Some coasts rise straight from the beach, others ease up over most of a kilometre.
    const land = raw(), reach = mix(260, COAST, smoothstep(.3, .7, noise(x / 1100, z / 1100, seed + 3317))), inland = smoothstep(30, reach, out);
    // (No hollow on the coast lies below the water: it would be a hole beside it.)
    const lowest = mix(Math.min(bed, OCEAN_LEVEL + 5), land.height, smoothstep(COAST * .6, COAST, out));
    return { ...land, height: Math.max(lowest, mix(bed, land.height, inland)), wall: land.wall * inland };
  }
  function near(x, z, radius) {
    const found = [], cell = (v, first) => Math.round((v - first) / OCEAN_SPACING);
    for (let cx = cell(x - radius, FIRST.x); cx <= cell(x + radius, FIRST.x); cx++) for (let cz = cell(z - radius, FIRST.z); cz <= cell(z + radius, FIRST.z); cz++) {
      const ocean = atCell(cx, cz);
      if (ocean && offshore(ocean, x, z) < radius) found.push(ocean);
    }
    return found;
  }
  // The bed of open water alone, without roads or rivers: for water far off.
  const oceanDepth = (ocean, x, z) => depthAt(ocean, x, z, offshore(ocean, x, z));
  return { oceanAt, shape, near, oceanDepth, reefAt, meadowAt, kelpAt, first: atCell(0, 0) };
}

// An ocean's surface comes in square tiles (water-data.mjs), like the land:
// one mesh with a fine enough shore would have millions of vertices. These
// are the ones within radius of a point that reach any water, nearest first.
export const OCEAN_TILE = 384;
export function oceanTiles(ocean, x, z, radius) {
  const tiles = [], half = OCEAN_TILE / 2, cell = v => Math.floor(v / OCEAN_TILE);
  for (let tx = cell(x - radius); tx <= cell(x + radius); tx++) for (let tz = cell(z - radius); tz <= cell(z + radius); tz++) {
    const cx = (tx + .5) * OCEAN_TILE, cz = (tz + .5) * OCEAN_TILE;
    const away = Math.hypot(Math.max(0, Math.abs(cx - x) - half), Math.max(0, Math.abs(cz - z) - half));
    if (away > radius || offshore(ocean, cx, cz) > OCEAN_TILE) continue;
    tiles.push({ id: `${ocean.id}@${tx},${tz}`, name: ocean.name, level: ocean.level, sea: true, tile: true, x: cx, z: cz, rx: half, rz: half, shape: [], away, body: ocean });
  }
  return tiles.sort((a, b) => a.away - b.away);
}

// Where to start by an ocean: on its beach nearest a point, facing the water;
// or, for a dive, afloat over the best reef within a kilometre of that beach.
export function beachStart(world, ocean, x = 0, z = 0) {
  const d = Math.hypot(ocean.x - x, ocean.z - z), dx = (ocean.x - x) / d, dz = (ocean.z - z) / d;
  let at = d - 1000;
  // (Up the sand a little from the first water over the wheels.)
  for (let s = 0; s < d; s += 5) { const px = x + dx * s, pz = z + dz * s; if (offshore(ocean, px, pz) < 60 && world.groundSurface(px, pz) < ocean.level - .3) { at = s - 34; break; } }
  return { x: x + dx * at, z: z + dz * at, heading: Math.atan2(dx, dz) };
}
export function reefStart(world, ocean) {
  const beach = beachStart(world, ocean), s = Math.sin(beach.heading), c = Math.cos(beach.heading);
  let best = null, most = -1;
  for (let out = 160; out < 800; out += 20) for (let side = -300; side <= 300; side += 20) {
    const x = beach.x + s * out + c * side, z = beach.z + c * out - s * side, depth = world.oceanDepth(ocean, x, z);
    const score = depth > 11 && depth < 24 ? world.reefAt(x, z) + world.reefAt(x + s * 25, z + c * 25) + world.reefAt(x + s * 50, z + c * 50) : -1;
    if (score > most + .01) { most = score; best = { x, z, heading: beach.heading }; }
  }
  return best ?? beach;
}

// The nearest dry land to a point out on an ocean: an island, or the coast.
export function landfall(ocean, x, z) {
  const d = Math.hypot(x - ocean.x, z - ocean.z), r = lakeRadius(ocean, x, z), away = d < 1 ? [1, 0] : [(x - ocean.x) / d, (z - ocean.z) / d];
  const reach = (d < 1 ? ocean.rx : d / r) + 70;
  const coast = { x: ocean.x + away[0] * reach, z: ocean.z + away[1] * reach };
  return [coast, ...ocean.islands].sort((a, b) => Math.hypot(a.x - x, a.z - z) - Math.hypot(b.x - x, b.z - z))[0];
}
