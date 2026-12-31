// The land from above, as the map you win at a lookout shows it: shaded relief
// lit from the north-west, each region in its own ground's colour, with the
// water, and the roads and landmarks to draw over it. Pure logic (no browser
// or renderer): map-worker.mjs builds the tiles, chart.mjs shows them.
import { SNOW_LINE, TREELINE, presence, regionsOf } from './regions.mjs?v=canyons-1';
import { TOWERS } from './arches.mjs?v=canyons-1';
import { clamp, mix, smoothstep } from './noise.mjs?v=regions-1';

// A lookout puts the land this far around it on the map (m).
export const CHART_RADIUS = 2000;
// The map is kept in square tiles this wide (m), a pixel every MAP_STEP
// metres: the terrain's own grid, so most heights are looked up only once.
export const MAP_TILE = 512, MAP_STEP = 4;

const rgb = hex => [1, 3, 5].map(at => parseInt(hex.slice(at, at + 2), 16));
const blend = (into, colour, share) => { for (let k = 0; k < 3; k++) into[k] += (colour[k] - into[k]) * share; };
const GRASS = [125, 145, 90], ROCK = [146, 140, 126], SNOW = [238, 241, 243], PALE = [255, 238, 214];
const SHALLOWS = [70, 130, 160], DEEP = [54, 110, 146], ABYSS = [27, 66, 104], ICE = [178, 209, 222];
// Synthwave: violet lowlands, teal heights and pink water, as its minimap has.
const NEON = { low: [74, 34, 116], high: [52, 160, 176], water: [190, 48, 126] };
const grounds = new Map(); // each region's ground colour, as numbers

// The colour of dry land at a point, y metres up, before it is lit.
function landColour(world, x, z, y, into) {
  into[0] = GRASS[0]; into[1] = GRASS[1]; into[2] = GRASS[2];
  // Regions earlier in the table come first, so they are laid on last.
  const regions = regionsOf(world);
  for (let i = regions.length - 1; i >= 0; i--) {
    const region = regions[i], { ground } = region;
    if (!ground) continue;
    // Regions the climate places have clear borders on the map, though the
    // land itself changes over a few hundred metres.
    const share = region.share ? region.share(world, x, z) * ground.by : smoothstep(.42, .58, presence(world, region, x, z, y));
    if (share <= 0) continue;
    let colour = grounds.get(ground);
    if (!colour) grounds.set(ground, colour = rgb(ground.color));
    const r = into[0], g = into[1], b = into[2];
    into[0] = colour[0]; into[1] = colour[1]; into[2] = colour[2];
    // Bare ground pales with height, so plateaus and mesas stand out.
    if (ground.style === 'patches') blend(into, PALE, .5 * smoothstep(20, 115, y));
    into[0] = mix(r, into[0], share); into[1] = mix(g, into[1], share); into[2] = mix(b, into[2], share);
  }
  // Above the trees the mountains are rock, then snow.
  if (y > TREELINE - 30) { blend(into, ROCK, .8 * smoothstep(TREELINE - 30, SNOW_LINE - 10, y)); blend(into, SNOW, smoothstep(SNOW_LINE - 15, SNOW_LINE + 15, y)); }
}

// One tile's picture, as RGBA rows from its north edge down. North (+z) is up
// and west (+x) is left, as on the minimap. Each pixel is the land at a point
// of the step's grid. shades: how many of each of red, green and blue.
export function reliefTile(world, tx, tz, { step = MAP_STEP, neon = false, shades = 256 } = {}) {
  const n = MAP_TILE / step, row = n + 2, heights = new Float32Array(row * row), pixels = new Uint8ClampedArray(n * n * 4);
  const west = (tx + 1) * MAP_TILE - step, north = (tz + 1) * MAP_TILE - step, colour = [0, 0, 0], levels = shades - 1;
  for (let j = 0; j < row; j++) for (let i = 0; i < row; i++) heights[j * row + i] = world.height(west - (i - 1) * step, north - (j - 1) * step);
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const at = (j + 1) * row + i + 1, y = heights[at], x = west - i * step, z = north - j * step, water = world.waterAt(x, z), ice = !water && world.iceAt(x, z);
    let light = .88;
    if (water || ice) {
      if (neon) for (let k = 0; k < 3; k++) colour[k] = NEON.water[k];
      else for (let k = 0; k < 3; k++) colour[k] = ice ? ICE[k] : mix(mix(SHALLOWS[k], DEEP[k], smoothstep(1, 14, water.depth)), ABYSS[k], smoothstep(22, 120, water.depth));
    } else {
      // Slopes that face the north-west are lit; the others fall into shade.
      const gx = (heights[at - 1] - heights[at + 1]) / (2 * step), gz = (heights[at - row] - heights[at + row]) / (2 * step);
      light = Math.max(.17, ((.7 - gx * .55 - gz * .45) / Math.hypot(gx, 1, gz) * .95 + .1) * 1.15);
      if (neon) { const t = smoothstep(30, 300, y); for (let k = 0; k < 3; k++) colour[k] = mix(NEON.low[k], NEON.high[k], t); }
      else landColour(world, x, z, y, colour);
    }
    const p = (j * n + i) * 4;
    for (let k = 0; k < 3; k++) { const v = clamp(colour[k] * light, 0, 255); pixels[p + k] = shades < 256 ? Math.round(Math.round(v / 255 * levels) / levels * 255) : v; }
    pixels[p + 3] = 255;
  }
  return pixels;
}

// Which tile a point lies in, and the tiles a circle touches, nearest first.
export const tileAt = v => Math.floor(v / MAP_TILE);
export function tilesRound({ x, z }, radius) {
  const found = [];
  for (let tx = tileAt(x - radius); tx <= tileAt(x + radius); tx++) for (let tz = tileAt(z - radius); tz <= tileAt(z + radius); tz++) {
    const dx = Math.max(tx * MAP_TILE - x, 0, x - (tx + 1) * MAP_TILE), dz = Math.max(tz * MAP_TILE - z, 0, z - (tz + 1) * MAP_TILE), d = Math.hypot(dx, dz);
    if (d < radius) found.push({ tx, tz, d });
  }
  return found.sort((a, b) => a.d - b.d);
}

// The landmarks standing in a tile: ramps, camps, lookouts, and natural arches
// and towers of rock.
export function tileSites(world, tx, tz) {
  const x0 = tx * MAP_TILE, z0 = tz * MAP_TILE, half = MAP_TILE / 2, inside = ({ x, z }) => tileAt(x) === tx && tileAt(z) === tz;
  const sites = world.featuresNear(x0 + half, z0 + half, half * 1.5).filter(inside).map(({ id, type, x, z, heading, twist }) => ({ id, type, x, z, heading, twist }));
  for (const rock of world.rocksIn(x0, z0, x0 + MAP_TILE, z0 + MAP_TILE)) sites.push({ type: TOWERS.includes(rock.form) ? 'spire' : 'arch', x: rock.x, z: rock.z });
  return sites;
}

// The roads that come near a tile, as lines to draw over it; skip has the ids
// of those already sent.
export function tileRoads(world, tx, tz, skip = new Set()) {
  const roads = [];
  for (const { id, kind, points, box } of world.roadsNear((tx + .5) * MAP_TILE, (tz + .5) * MAP_TILE, MAP_TILE / 2)) {
    if (skip.has(id)) continue;
    skip.add(id); roads.push({ id, kind, box: [...box], points: points.slice() });
  }
  return roads;
}
