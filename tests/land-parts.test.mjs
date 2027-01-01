import test from 'node:test';
import assert from 'node:assert/strict';
import { CHUNK, GRID } from '../world.mjs';
import { createTerrain, FAR_GRID, ULTRA_GRID } from '../terrain.mjs';
import { FAR_SIZE, NEAR_VIEW, ULTRA_SIZE } from '../streaming-layout.mjs';
import { LAND_PARTS, landMixes, landParts } from '../land-parts.mjs';
import { sharedWorld } from './worlds.mjs';

// A tile of two by two points: each made of grass, sand, snow and rock (0-255),
// its beds in the three tiers and its crags; and a map with no road on it.
const tile = (made, beds = [0, 0, 0, 255], more = {}) => ({ makeup: Uint8Array.from([0, 1, 2, 3].flatMap(() => made)), beds: Uint8Array.from([0, 1, 2, 3].flatMap(() => beds)), ...more });
const noRoad = new Uint8Array(64).fill(255), meadow = [255, 0, 0, 0], rock = [0, 0, 0, 255], snow = [0, 0, 255, 0];

test('a tile has only what lies on it', () => {
  assert.deepEqual(landParts(tile(meadow), noRoad), []);
  assert.deepEqual(landParts(tile(snow), noRoad), []);
  assert.deepEqual(landParts(tile(rock), noRoad), ['ROCK']);
  assert.deepEqual(landParts(tile([0, 0, 200, 55]), noRoad), ['ROCK'], 'rock showing through snow');
  assert.deepEqual(landParts(tile(rock, [255, 255, 255, 0]), noRoad), ['BEDS'], 'sandstone country has no crags');
  const road = noRoad.slice(); road[20] = 254;
  assert.deepEqual(landParts(tile(meadow), road), ['ROAD'], 'one point within reach of a road is enough');
});

test('what only a farther tier shows counts too, as the land blends into it', () => {
  for (const tier of ['coarseMakeup', 'ultraMakeup']) assert.ok(landParts(tile(meadow, undefined, { [tier]: Uint8Array.from([...meadow, ...rock, ...meadow, ...meadow]) }), noRoad).includes('ROCK'));
  for (const beds of [[9, 0, 0, 0], [0, 9, 0, 0], [0, 0, 9, 0]]) assert.deepEqual(landParts(tile(meadow, beds), noRoad), ['BEDS']);
});

test('every mix has a shader ready, and real land finds its own among them', () => {
  assert.equal(new Set(landMixes.map(String)).size, 2 ** LAND_PARTS.length);
  const world = sharedWorld(3), terrain = createTerrain(world), seen = new Set();
  const at = (x, z) => { const x0 = Math.floor(x / CHUNK) * CHUNK, z0 = Math.floor(z / CHUNK) * CHUNK, parts = landParts(terrain.build(x0, z0, CHUNK, GRID), world.roadMap(x0, z0, CHUNK).map); seen.add(String(parts)); return parts; };
  assert.ok(at(-3220, -700).includes('ROCK'), 'a granite mountain');
  for (let i = 0; i < 12; i++) at(-2800 + i % 4 * CHUNK, -5220 + Math.floor(i / 4) * CHUNK);
  assert.ok(seen.has('CLOSE'), 'open snow with nothing on it'); assert.ok([...seen].some(parts => parts.includes('ROAD')));
  for (const parts of seen) assert.ok(landMixes.some(mix => String(mix) === parts), parts);
});

test('only tiles near the car carry the detail that shows from nearby', () => {
  const world = sharedWorld(3), terrain = createTerrain(world);
  const close = (size, grid) => landParts(terrain.build(0, 0, size, grid), world.roadMap(0, 0, size, undefined, size === CHUNK).map).includes('CLOSE');
  assert.ok(close(CHUNK, GRID)); assert.ok(!close(FAR_SIZE, FAR_GRID)); assert.ok(!close(ULTRA_SIZE, ULTRA_GRID));
  // The last of that detail is gone by 210 m (compileTerrain, game.mjs).
  assert.ok(NEAR_VIEW * CHUNK > 300, 'farther land never comes that near');
});
