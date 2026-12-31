import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, createVehicle, stepVehicle, recoverVehicle, FIXED_DT } from '../world.mjs';
import { toggleSubmarine } from '../amphibious-motion.mjs';
import { beachStart, lakeExtent, offshore, oceanTiles, OCEAN_TILE, reefStart } from '../oceans.mjs';
import { buildSeabed, FLORA, FLORA_STRIDE, SWIMMER_STRIDE, SWIMMERS } from '../seabed-data.mjs';
import { buildFlora, buildSwimmer, hasSimple } from '../reef-models.mjs';
import { buildWaterData } from '../water-data.mjs';
import { sharedWorld } from './worlds.mjs';
const CHUNK = 96;
const chunkAt = (world, x, z) => buildSeabed(world, Math.floor(x / CHUNK) * CHUNK, Math.floor(z / CHUNK) * CHUNK, CHUNK);
const totals = bed => Object.fromEntries(FLORA.map((kind, i) => [kind, bed.counts[i]]));

test('every world has an ocean a short drive from the start: huge, deep, with islands and a dry coast', () => {
  for (const seed of [3, 1, 20260919]) {
    const world = sharedWorld(seed), ocean = world.starterOcean;
    assert.ok(ocean?.ocean && ocean.sea);
    assert.ok(lakeExtent(ocean) > 2500, `${lakeExtent(ocean)} m`);
    const beach = beachStart(world, ocean), away = Math.hypot(beach.x, beach.z);
    assert.ok(away > 1200 && away < 3500, `seed ${seed}: the coast is ${away} m from the start`);
    assert.equal(world.waterAt(beach.x, beach.z), null, 'the beach is dry');
    let deepest = 0, open = 0, land = 0, n = 0;
    for (let x = ocean.x - ocean.rx; x <= ocean.x + ocean.rx; x += 150) for (let z = ocean.z - ocean.rz; z <= ocean.z + ocean.rz; z += 150) {
      if (offshore(ocean, x, z) > -300) continue;
      const depth = ocean.level - world.groundSurface(x, z); n++;
      deepest = Math.max(deepest, depth); if (depth > 40) open++; if (depth < 0) land++;
    }
    assert.ok(deepest > 120, `seed ${seed}: ${deepest} m at its deepest`);
    assert.ok(open / n > .55, `seed ${seed}: ${open} of ${n} samples over 40 m deep`);
    assert.ok(land > 0 && land / n < .1, `seed ${seed}: ${land} of ${n} samples are islands`);
  }
});

test('the same seed makes the same ocean, whatever was asked for first', () => {
  const world = sharedWorld(3), again = createWorld(3), ocean = world.starterOcean;
  again.lakesNear(60000, -40000, 9000);
  for (let i = 0; i < 40; i++) {
    const x = ocean.x + Math.sin(i * 2.4) * i * 70, z = ocean.z + Math.cos(i * 2.4) * i * 70;
    assert.equal(again.groundSurface(x, z), world.groundSurface(x, z));
  }
});

test('nothing on land stands in an ocean, and no pond or inland sea overlaps one', () => {
  const world = sharedWorld(3), ocean = world.starterOcean;
  for (const lake of world.lakesNear(ocean.x, ocean.z, 5000)) if (!lake.ocean) assert.ok(offshore(ocean, lake.x, lake.z) > 0, `${lake.id} is inland`);
  const cx = Math.floor(ocean.x / CHUNK), cz = Math.floor(ocean.z / CHUNK);
  for (let dx = -2; dx <= 2; dx++) for (let dz = -2; dz <= 2; dz++) for (const prop of world.props(cx + dx, cz + dz)) assert.equal(world.waterAt(prop.x, prop.z), null);
});

test('ocean water streams in tiles that meet edge to edge', () => {
  const world = sharedWorld(3), ocean = world.starterOcean, at = reefStart(world, ocean), tiles = oceanTiles(ocean, at.x, at.z, 500);
  assert.ok(tiles.length >= 4 && new Set(tiles.map(tile => tile.id)).size === tiles.length);
  const data = buildWaterData(world, tiles[0]), xs = [], zs = [];
  for (let i = 0; i < data.bedDepth.length; i++) { xs.push(data.position[i * 3]); zs.push(data.position[i * 3 + 2]); }
  assert.equal(Math.max(...xs) - Math.min(...xs), OCEAN_TILE); assert.equal(Math.max(...zs) - Math.min(...zs), OCEAN_TILE);
  assert.equal(Math.abs(Math.min(...xs) % OCEAN_TILE), 0); assert.equal(Math.abs(Math.min(...zs) % OCEAN_TILE), 0);
});

test('the sub reaches the deep in seconds, stops where it is let go, and comes home', () => {
  const world = sharedWorld(3), at = reefStart(world, world.starterOcean);
  while (world.starterOcean.level - world.groundSurface(at.x, at.z) < 110) { at.x += Math.sin(at.heading) * 10; at.z += Math.cos(at.heading) * 10; }
  const car = createVehicle(world, at.x, at.z, at.heading), run = (seconds, input) => { for (let i = 0; i < seconds / FIXED_DT; i++) stepVehicle(car, input, world, []); };
  assert.ok(toggleSubmarine(car));
  let elapsed = 0;
  while (car.y > -90 && elapsed < 25) { stepVehicle(car, { brake: true }, world, []); elapsed += FIXED_DT; }
  assert.ok(elapsed < 20, `${elapsed} s down to 90 m`);
  const depth = -car.y; run(4, {});
  assert.ok(Math.abs(-car.y - depth) < 9, `drifted ${-car.y - depth} m`);
  assert.ok(car.y > car.groundY);
  assert.ok(recoverVehicle(car, world)); assert.equal(world.waterAt(car.x, car.z), null);
});

test('each depth has its own life: reef on the shelf, lights in the dark, weeds in a pond', () => {
  const world = sharedWorld(3), ocean = world.starterOcean, at = reefStart(world, ocean), reef = totals(chunkAt(world, at.x, at.z));
  for (const kind of ['rock', 'staghorn', 'brain', 'table', 'fan', 'sponge', 'anemone']) assert.ok(reef[kind] > 10, `${reef[kind]} ${kind} on the reef`);
  assert.equal(reef.glow, 0);
  let kelp = 0, glow = 0;
  for (let i = 0; i < 60; i++) {
    const out = i * 30, x = at.x + Math.sin(at.heading) * out, z = at.z + Math.cos(at.heading) * out, bed = chunkAt(world, x, z), n = totals(bed);
    kelp += n.kelp; glow += n.glow;
    for (let k = 0, p = 0; k < FLORA.length; k++) for (let j = 0; j < bed.counts[k]; j++, p += FLORA_STRIDE) {
      const depth = ocean.level - bed.places[p + 1];
      if (FLORA[k] === 'glow') assert.ok(depth > 60, `a light at ${depth} m`);
      if (FLORA[k] === 'grass') assert.ok(depth < 17, `seagrass at ${depth} m`);
      if (FLORA[k] === 'kelp') assert.ok(bed.places[p + 5] < depth, 'kelp stays under water');
    }
  }
  assert.ok(kelp > 20 && glow > 100, `${kelp} kelp, ${glow} lights`);
  const lake = world.starterLake, pond = totals(chunkAt(world, lake.x, lake.z));
  assert.ok(pond.weed > 10 && pond.kelp === 0);
});

test('the seabed is the same each time, on the bed, under the water, and swims in it', () => {
  const world = sharedWorld(3), ocean = world.starterOcean, at = reefStart(world, ocean), bed = chunkAt(world, at.x, at.z);
  assert.deepEqual(chunkAt(createWorld(3), at.x, at.z), bed);
  assert.ok(bed.places.every(Number.isFinite) && bed.swimmers.every(Number.isFinite));
  assert.equal(bed.places.length, bed.counts.reduce((a, b) => a + b, 0) * FLORA_STRIDE);
  for (let p = 0; p < bed.places.length; p += FLORA_STRIDE) {
    const [x, y, z] = bed.places.subarray(p, p + 3);
    assert.ok(y < ocean.level && Math.abs(y - world.groundSurface(x, z)) < 5, `${y} over ${world.groundSurface(x, z)}`);
  }
  assert.ok(bed.swimmers.length >= SWIMMER_STRIDE * 4);
  for (let p = 0; p < bed.swimmers.length; p += SWIMMER_STRIDE) {
    assert.ok(SWIMMERS[bed.swimmers[p + 3]]);
    assert.ok(bed.swimmers[p + 1] < ocean.level && bed.swimmers[p + 1] > world.groundSurface(bed.swimmers[p], bed.swimmers[p + 2]));
  }
  // Dry land has none of it.
  const dry = buildSeabed(world, 0, 0, CHUNK);
  assert.equal(dry.places.length + dry.swimmers.length, 0);
});

test('reef shapes are whole, and their far versions are cheaper', () => {
  const whole = shape => {
    const points = shape.position.length / 3;
    assert.equal(shape.paint.length, points * 4);
    assert.ok(shape.index.length && shape.index.length % 3 === 0 && shape.index.every(i => i < points));
    assert.ok(shape.position.every(Number.isFinite) && shape.paint.every(Number.isFinite));
    return shape.index.length / 3;
  };
  for (const kind of FLORA) { const full = whole(buildFlora(kind)); assert.ok(full <= 900, `${kind}: ${full} triangles`); if (hasSimple(kind)) assert.ok(whole(buildFlora(kind, true)) < full * .75, kind); }
  for (const kind of ['fish', 'ray', 'jelly']) whole(buildSwimmer(kind));
});

test('the full kelp settles into exactly the simple one, so the change between them is not seen', () => {
  const full = buildFlora('kelp'), simple = buildFlora('kelp', true), n = full.position.length / 3, { into } = full, met = new Set();
  assert.equal(into.length, n * 3); assert.equal(simple.into, undefined);
  for (let i = 0; i < n; i++) {
    const [a, b, t] = into.slice(i * 3, i * 3 + 3);
    assert.ok(a < simple.position.length / 3 && b < simple.position.length / 3 && t >= 0 && t <= 1);
    if (t === 0) met.add(a);
  }
  assert.equal(met.size, simple.position.length / 3, 'every point of the simple one is reached');
  // Settled, it covers what the simple one does: nothing left over, nothing missing.
  const area = (at, index) => { let sum = 0; for (let i = 0; i < index.length; i += 3) { const [a, b, c] = [0, 1, 2].map(k => at(index[i + k])), u = b.map((v, k) => v - a[k]), v = c.map((w, k) => w - a[k]); sum += Math.hypot(u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]) / 2; } return sum; };
  const own = i => [0, 1, 2].map(k => simple.position[i * 3 + k]), settled = i => { const [a, b, t] = into.slice(i * 3, i * 3 + 3), p = own(a), q = own(b); return p.map((v, k) => v + (q[k] - v) * t); };
  const [to, from] = [area(own, simple.index), area(settled, full.index)];
  assert.ok(Math.abs(to - from) < to * .02, `${from} and ${to} m²`);
});
