import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld } from '../world.mjs';
import { CHART_RADIUS, MAP_STEP, MAP_TILE, reliefTile, tileAt, tileRoads, tileSites, tilesRound } from '../relief-map.mjs';

const world = createWorld(3);
const pixel = (tile, size, column, row) => [...tile.subarray((row * size + column) * 4, (row * size + column) * 4 + 3)];

test('the tiles round a lookout cover all the land it shows, nearest first', () => {
  const at = { x: -981.6, z: -161 }, tiles = tilesRound(at, CHART_RADIUS), keys = new Set(tiles.map(({ tx, tz }) => `${tx},${tz}`));
  assert.equal(keys.size, tiles.length);
  for (let angle = 0; angle < Math.PI * 2; angle += .05) for (const r of [0, 700, 1500, CHART_RADIUS - 1]) {
    const x = at.x + Math.cos(angle) * r, z = at.z + Math.sin(angle) * r;
    assert.ok(keys.has(`${tileAt(x)},${tileAt(z)}`), `${Math.round(x)}, ${Math.round(z)} has a tile`);
  }
  const away = ({ tx, tz }) => Math.hypot((tx + .5) * MAP_TILE - at.x, (tz + .5) * MAP_TILE - at.z);
  assert.ok(away(tiles[0]) <= away(tiles.at(-1)));
});

test('a tile has north at its top and west at its left, and water where the water is', () => {
  const lake = world.starterLake, tx = tileAt(lake.x), tz = tileAt(lake.z), size = MAP_TILE / MAP_STEP, tile = reliefTile(world, tx, tz);
  assert.equal(tile.length, size * size * 4);
  const column = Math.round(((tx + 1) * MAP_TILE - lake.x) / MAP_STEP) - 1, row = Math.round(((tz + 1) * MAP_TILE - lake.z) / MAP_STEP) - 1;
  const [r, g, b] = pixel(tile, size, column, row);
  assert.ok(b > r * 1.3 && b > g, `the middle of the lake is blue (${r}, ${g}, ${b})`);
  let blue = 0, wrong = 0;
  for (let j = 2; j < size - 2; j++) for (let i = 2; i < size - 2; i++) {
    const x = (tx + 1) * MAP_TILE - (i + 1) * MAP_STEP, z = (tz + 1) * MAP_TILE - (j + 1) * MAP_STEP;
    const around = [[0, 0], [8, 0], [-8, 0], [0, 8], [0, -8]].map(([dx, dz]) => Boolean(world.waterAt(x + dx, z + dz)));
    if (around.some(wet => wet !== around[0])) continue; // (a shore)
    const [red, , bl] = pixel(tile, size, i, j);
    if (around[0]) { blue++; if (bl <= red) wrong++; } else if (bl > red * 1.3) wrong++;
  }
  assert.ok(blue > 100); assert.equal(wrong, 0);
});

test('16-bit mode draws a quarter of the pixels, in 32 shades', () => {
  const step = MAP_STEP * 2, tile = reliefTile(world, 0, 0, { step, shades: 32 }), shades = new Set();
  assert.equal(tile.length, (MAP_TILE / step) ** 2 * 4);
  for (let i = 0; i < tile.length; i += 4) for (let c = 0; c < 3; c++) shades.add(tile[i + c]);
  assert.ok(shades.size <= 32, `${shades.size} shades`);
});

test('every kind of road is sent once, and landmarks belong to one tile each', () => {
  const sent = new Set(), roads = [], sites = [];
  for (const { tx, tz } of tilesRound({ x: -981.6, z: -161 }, CHART_RADIUS)) { roads.push(...tileRoads(world, tx, tz, sent)); sites.push(...tileSites(world, tx, tz)); }
  assert.equal(new Set(roads.map(({ id }) => id)).size, roads.length);
  for (const kind of ['highway', 'road', 'dirt']) assert.ok(roads.some(road => road.kind === kind), kind);
  const named = sites.filter(({ id }) => id).map(({ id }) => id);
  assert.equal(new Set(named).size, named.length);
  assert.ok(sites.some(({ type }) => type === 'lookout'));
});
