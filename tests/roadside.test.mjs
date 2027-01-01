import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, createVehicle, stepVehicle, CHUNK } from '../world.mjs';
import { createTerrain } from '../terrain.mjs';
import { buildRoadside as buildRoadsideWith } from '../roadside-data.mjs';
import { loadRoadsideModels } from '../roadside-models.mjs';
import { readFile } from 'node:fs/promises';
import { ROAD_HALF } from '../roads.mjs';
import { sharedWorld } from './worlds.mjs';

// The roadside is built from its models, as the world worker builds it.
const roadsideModels = await loadRoadsideModels(path => readFile(new URL(`../${path}`, import.meta.url)));
const buildRoadside = (world, terrain, cx, cz) => buildRoadsideWith(world, terrain, cx, cz, roadsideModels);

// Two seeds' roads around the start, as far out as the furniture is looked at.
const RADIUS = 1300;
const readied = (seed, radius) => { const world = sharedWorld(seed); world.prepareRoads(0, 0, radius, Infinity); return world; };
const worlds = [3, 11].map(seed => readied(seed, RADIUS));
const networkOf = world => world.roadsNear(0, 0, RADIUS, true);
// A road with no bridge, its middle well clear of every other road.
const openRoad = world => networkOf(world).find(road => { const p = world.alongRoad(road, road.length / 2), here = world.roadAt(p.x, p.z); return !road.bridges.length && here.id === road.id && here.od > 25; });
// Where a near chunk's road map (128² texels, edge to edge) holds the texel nearest a place in it.
const roadTexel = (x, z) => (Math.round(z / CHUNK * 127) * 128 + Math.round(x / CHUNK * 127)) * 4;
// A channel of the map there as the ground shader reads it, blended between texels.
const roadSample = (map, x, z, channel) => {
  const u = x / CHUNK * 127, v = z / CHUNK * 127, i = Math.min(126, Math.floor(u)), j = Math.min(126, Math.floor(v)), f = u - i, g = v - j, at = (a, b) => map[(b * 128 + a) * 4 + channel];
  return (at(i, j) * (1 - f) + at(i + 1, j) * f) * (1 - g) + (at(i, j + 1) * (1 - f) + at(i + 1, j + 1) * f) * g;
};

test('road maps paint each road where the physics puts it', () => {
  const world = worlds[0], road = openRoad(world), size = 96, res = 128;
  const p = world.alongRoad(road, road.length / 2), x0 = Math.floor(p.x / size) * size, z0 = Math.floor(p.z / size) * size;
  const { map } = world.roadMap(x0, z0, size, res), texel = size / (res - 1);
  for (let j = 0; j < res; j += 7) for (let i = 0; i < res; i += 7) {
    const x = x0 + i * texel, z = z0 + j * texel, d = world.roadAt(x, z).d;
    // Distance to the road in 5 cm steps, out to 12.75 m.
    assert.ok(Math.abs(map[(j * res + i) * 4] * .05 - Math.min(d, 12.75)) < texel, `texel ${i}, ${j}: ${map[(j * res + i) * 4] * .05} m vs ${d} m`);
  }
});

test('road maps agree where tiles meet, so road lines run on across every seam', () => {
  const world = worlds[0], res = 128;
  // Near chunks, far tiles and horizon tiles, each beside its neighbours to the east and south.
  for (const [size, reach] of [[96, 5], [384, 2], [1536, 1]]) {
    const cache = new Map(), at = (x, z) => { const key = `${x},${z}`; if (!cache.has(key)) cache.set(key, world.roadMap(x * size, z * size, size, res, size === 96)); return cache.get(key); };
    let crossings = 0;
    for (let x = -reach; x < reach; x++) for (let z = -reach; z < reach; z++) for (let k = 0; k < res; k++) {
      for (const [other, from, to] of [[at(x + 1, z), k * res + res - 1, k * res], [at(x, z + 1), (res - 1) * res + k, k]]) {
        const here = at(x, z);
        if (here.map[from * 4] < 100) crossings++;
        // The same place, so the same road there, to the last step of rounding.
        for (const channel of [0, 1, 2, 3]) for (const kind of ['map', 'info']) {
          const a = here[kind][from * 4 + channel], b = other[kind][to * 4 + channel];
          assert.ok(Math.abs(a - b) <= 1, `${size} m tiles at ${x}, ${z}, texel ${k}: ${kind} channel ${channel} is ${a} on one side and ${b} on the other`);
        }
      }
    }
    assert.ok(crossings > 10, `${size} m tiles: ${crossings} texels of road on the seams`);
  }
});

test('the centre line is solid on about a fifth of the road, and road maps know which side of it a point lies', () => {
  for (const world of worlds) {
    let solid = 0, total = 0;
    for (const road of networkOf(world)) for (let k = 0; k < road.count; k++) { solid += road.solid[k]; total++; }
    assert.ok(solid / total > .1 && solid / total < .4, `seed ${world.seed}: ${(solid / total * 100).toFixed(0)}% solid`);
    const road = openRoad(world);
    for (const side of [-1, 1]) {
      const p = world.alongRoad(road, road.length / 2, side), x0 = Math.floor(p.x / CHUNK) * CHUNK, z0 = Math.floor(p.z / CHUNK) * CHUNK;
      const { map, info } = world.roadMap(x0, z0, CHUNK, 128, true), q = roadTexel(p.x - x0, p.z - z0);
      assert.ok(Math.abs((roadSample(map, p.x - x0, p.z - z0, 3) / 255 * 2 - 1) * 4 - side) < .05, `a point 1 m ${side > 0 ? 'left' : 'right'} of the centre line`);
      // Mid-road: no junction near, and not a side road's approach.
      assert.equal(info[q + 2], 255); assert.equal(info[q + 3], 128);
    }
    assert.ok(world.roadMap(0, 0, 384, 128, false).info, 'far tiles have a detail map too (road classes)');
  }
});

test('roadside furniture stands beside the roads, belongs to its own chunk, and is the same every time', () => {
  let total = 0;
  // (Seed 3 starts in gentle meadow, with no guardrails this near the start.)
  for (const world of [readied(9, RADIUS), worlds[1]]) {
    const terrain = createTerrain(world); let rails = 0;
    for (let cx = -12; cx <= 12; cx++) for (let cz = -12; cz <= 12; cz++) {
      const { mesh, signs, obstacles } = buildRoadside(world, terrain, cx, cz);
      // Each sign is its own piece, kept relative to its foot.
      for (const sign of signs?.list || []) {
        assert.ok(obstacles.some(o => o.type === 'sign' && o.id === sign.id));
        for (let v = sign.start; v < sign.start + sign.count; v++) assert.ok(Math.hypot(signs.position[v * 3], signs.position[v * 3 + 2]) < 2.5 && signs.position[v * 3 + 1] > -.5, `${sign.id} drawn around its foot`);
      }
      if (mesh) {
        const vertices = mesh.position.length / 3;
        for (const name of ['normal', 'color']) assert.equal(mesh[name].length, vertices * 3);
        for (const name of ['retro', 'groundDelta']) assert.equal(mesh[name].length, vertices);
      }
      for (const o of obstacles) {
        assert.ok(Math.floor(o.x / CHUNK) === cx && Math.floor(o.z / CHUNK) === cz, 'each piece in the chunk it stands in');
        const { d, id, s } = world.roadAt(o.x, o.z);
        if (o.type === 'rail') {
          rails++;
          // Round the tip of a hairpin a straight length cuts the corner, in to the road's edge but not onto it.
          const road = d > 5.8 ? null : world.roadsNear(o.x, o.z, 60).find(road => road.id === id), k = road && Math.round(s / road.length * (road.count - 1));
          const tip = road && road.curve.slice(Math.max(0, k - 2), k + 3).some(curve => Math.abs(curve) > 1 / 50);
          assert.ok(d > (tip ? ROAD_HALF - .1 : 5.8) && d < 6.4, `a guardrail ${d} m from the road`);
        }
      }
    }
    // Guardrails go only on tight bends and high embankments, so gentle
    // country has few of them.
    assert.ok(rails > 15, `seed ${world.seed}: ${rails} guardrail pieces`); total += rails;
    const again = createWorld(world.seed), first = buildRoadside(world, terrain, 0, 0), second = buildRoadside(again, createTerrain(again), 0, 0);
    assert.deepEqual(second.obstacles, first.obstacles); assert.deepEqual(second.mesh?.position, first.mesh?.position);
  }
  assert.ok(total > 50, `${total} guardrail pieces in all`);
});

test('a car driven into a guardrail is stopped by it', () => {
  // The first rail found within 1.2 km, and all that stands in its chunk and those around it.
  const world = worlds[1], terrain = createTerrain(world), standing = (cx, cz) => buildRoadside(world, terrain, cx, cz).obstacles; let at = null;
  for (let cx = -12; cx <= 12 && !at; cx++) for (let cz = -12; cz <= 12 && !at; cz++) if (standing(cx, cz).some(o => o.type === 'rail')) at = [cx, cz];
  const obstacles = [-1, 0, 1].flatMap(dx => [-1, 0, 1].flatMap(dz => standing(at[0] + dx, at[1] + dz)));
  const rail = standing(...at).find(o => o.type === 'rail'), road = world.roadAt(rail.x, rail.z), heading = Math.atan2(rail.x - road.x, rail.z - road.z);
  const car = createVehicle(world, road.x - Math.sin(heading) * 3, road.z - Math.cos(heading) * 3, heading);
  car.vx = Math.sin(heading) * 25; car.vz = Math.cos(heading) * 25;
  for (let i = 0; i < 120; i++) stepVehicle(car, { up: true }, world, obstacles);
  assert.ok(Math.hypot(car.x - road.x, car.z - road.z) < Math.hypot(rail.x - road.x, rail.z - road.z) - .9, 'held on the road side of the rail');
});

test('a car knocks a sign over and drives on', () => {
  const world = createWorld(3), terrain = createTerrain(world), obstacles = [];
  world.prepareRoads(0, 0, 1000, Infinity);
  for (let cx = -8; cx <= 8; cx++) for (let cz = -8; cz <= 8; cz++) obstacles.push(...buildRoadside(world, terrain, cx, cz).obstacles);
  // The junction the car starts at is kept clear of signs: the nearest ones beyond it
  // (but not a bend's chevrons, where there is a guardrail to stop the car).
  const railed = sign => obstacles.some(o => o.type === 'rail' && Math.hypot(o.x - sign.x, o.z - sign.z) < 12);
  const signs = obstacles.filter(o => o.type === 'sign' && !railed(o)).sort((a, b) => Math.hypot(a.x, a.z) - Math.hypot(b.x, b.z)).slice(0, 4);
  assert.ok(signs.length >= 3, 'stop signs and fingerposts near the start');
  for (const sign of signs) {
    const heading = Math.atan2(sign.x, sign.z), car = createVehicle(world, sign.x - Math.sin(heading) * 25, sign.z - Math.cos(heading) * 25, heading);
    car.vx = Math.sin(heading) * 15; car.vz = Math.cos(heading) * 15;
    for (let i = 0; i < 360; i++) stepVehicle(car, {}, world, obstacles);
    assert.ok(world.brokenProps.has(sign.id), `${sign.id} knocked over`);
    assert.ok(Math.hypot(car.x - sign.x, car.z - sign.z) > 5, 'the car carries on past it');
  }
  assert.equal(world.drainBreakEvents().filter(e => e.type === 'sign').length, signs.length);
});

test('roadMap preserves the clear other-road channel on single roads, and roundabouts near cell seams are found from negative x', () => {
  const world = worlds[0], road = openRoad(world);
  const p = world.alongRoad(road, road.length / 2), here = world.roadAt(p.x, p.z);
  assert.ok(here.od > 25, 'mid-road point is well clear of other roads');
  const x0 = Math.floor(p.x / CHUNK) * CHUNK, z0 = Math.floor(p.z / CHUNK) * CHUNK;
  const { map } = world.roadMap(x0, z0, CHUNK, 128, true);
  const q = roadTexel(p.x - x0, p.z - z0);
  assert.equal(map[q + 2], 255, 'single-road texel keeps other-road distance at 25.5 m (not clamped to 12.75 m)');
  // Seed 3 has roundabout 0,1 shifted into negative x (~ -55 m); its western
  // rim lies past x = -60, where a narrow 40 m ring pad missed cell 0.
  const fresh = createWorld(3);
  const ring = fresh.roadsNear(0, 2000, 500).find(r => r.id === 'ring:0,1');
  assert.ok(ring && ring.ring.x < -40, `ring:0,1 at x=${ring?.ring.x}`);
  const west = fresh.roadAt(ring.ring.x - 16, ring.ring.z);
  assert.equal(west.id, 'ring:0,1', 'western rim of roundabout is found from negative x');
});
