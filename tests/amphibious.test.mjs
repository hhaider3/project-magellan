import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, createVehicle, stepVehicle, recoverVehicle, FIXED_DT } from '../world.mjs';
import { createLakes, lakeRadius, lakeExtent } from '../lakes.mjs';
import { canDive, diveSpeed, toggleSubmarine, SUBMARINE_SECONDS } from '../amphibious-motion.mjs';
import { toggleFlight } from '../flight-motion.mjs';
import { sharedWorld } from './worlds.mjs';
const advance = (car, world, seconds, input = {}) => {
  for (let i = 0; i < Math.round(seconds / FIXED_DT); i++) stepVehicle(car, input, world, []);
};

test('lake terrain and water regenerate deterministically after cache eviction', () => {
  const world = sharedWorld(3), lake = world.starterLake;
  assert.equal(world.waterAt(0, 0), null);
  const water = world.waterAt(lake.x, lake.z);
  assert.ok(water.depth > 18 && water.depth < 30);
  assert.equal(water.depth, water.level - world.surface(lake.x, lake.z));
  const lakes = createLakes(3, () => 10, () => ({ d: 150 }));
  const original = structuredClone(lakes.starter);
  for (let i = 0; i < 300; i++) lakes.near(i * 840, i * 840, 0);
  assert.deepEqual(lakes.lakeAt(original.x, original.z), original);
  assert.deepEqual(world.starterLake, createWorld(3).starterLake);
  for (let cx = 0; cx < 4; cx++) for (let cz = 0; cz < 4; cz++) {
    for (const prop of world.props(cx, cz)) assert.equal(world.waterAt(prop.x, prop.z), null);
  }
});

test('drive through a real lake: unfold continuously, float, cross and return to wheels', () => {
  // (Seed 77 starts in the Frostlands, where its lake is frozen.)
  for (const seed of [1, 3, 100003]) {
    const world = sharedWorld(seed), lake = world.starterLake;
    const car = createVehicle(world, lake.x, lake.z - lake.rz * 1.12, 0);
    let partial = false, boat = false, returning = false, previous = 0;
    for (let i = 0; i < 120 * 17; i++) {
      stepVehicle(car, { up: true }, world, []);
      assert.ok(Math.abs(car.transform - previous) <= FIXED_DT / 2.4 + 1e-10);
      previous = car.transform;
      partial ||= car.transform > .1 && car.transform < .9;
      boat ||= car.transform === 1;
      returning ||= boat && !car.boatMode && car.transform > 0;
      if (car.floating) {
        assert.ok(car.y >= car.waterLevel - .98, `seed ${seed} floats at ${car.y - car.waterLevel}`);
        assert.equal(car.airtime, 0);
        assert.equal(car.grounded, false);
      }
    }
    assert.ok(partial && boat && returning);
    assert.equal(car.transform, 0); assert.equal(car.boatMode, false);
    // Gently shelving shores: the hull is down for about half of the ~220 m crossing.
    assert.equal(car.transformations, 1); assert.ok(car.boatDistance > 100, `seed ${seed}: ${car.boatDistance} m afloat`);
    assert.ok(car.z > lake.z + lake.rz); assert.ok(car.speed > 10);
  }
});

test('mountain lakes have closed downhill shores and leave nearby roads dry', () => {
  for (const seed of [12345, 483921]) {
    const world = sharedWorld(seed), lakes = world.lakesNear(0, 0, 2500);
    assert.ok(lakes.length > 5, `seed ${seed}: ${lakes.length} lakes`);
    for (const lake of lakes) for (let i = 0; i < 64; i++) {
      // Follow each basin's own (irregular, for seas) shoreline just outside the rim.
      const a = i * Math.PI / 32, unit = { x: lake.x + Math.sin(a) * lake.rx, z: lake.z + Math.cos(a) * lake.rz };
      const shape = 1 / lakeRadius(lake, unit.x, unit.z);
      const x = lake.x + Math.sin(a) * lake.rx * 1.019 * shape, z = lake.z + Math.cos(a) * lake.rz * 1.019 * shape;
      // (A slipway or a river mouth cuts down through the bank into the water.)
      const road = world.roadAt(x, z), river = lake.sea ? world.riverAt(x, z) : null;
      if (!(road.slipway && road.d < 13) && !(river && river.d < river.width / 2 + 4)) assert.ok(world.surface(x, z) > lake.level, `closed rim: ${seed} ${lake.id}`);
      if (lake.sea) continue;
      // Roads keep out of the water, except on bridges over rivers and the
      // slipways that run down into lakes.
      if (!road.bridge && !road.slipway) assert.equal(world.waterAt(road.x, road.z), null, `dry road: ${seed} ${lake.id}`);
    }
  }
});

test('boat depth hysteresis, reverse animation, steering, braking and jump suppression', () => {
  let depth = 2;
  const world = { surface: () => -depth, gradient: () => ({ x: 0, z: 0 }), roadAt: (x, z) => ({ x, z, d: 100 }), props: () => [], waterAt: () => ({ level: 0, depth }) };
  const car = createVehicle(world);
  advance(car, world, 3, { up: true, left: true, jump: true });
  assert.ok(car.heading > .8); assert.ok(car.speed > 5); assert.equal(car.jumps, 0);
  assert.equal(car.landings, 0); assert.equal(car.bestJump, 0);
  depth = .6; advance(car, world, .5); assert.equal(car.transform, 1);
  depth = .35; advance(car, world, 1); assert.ok(car.transform > .5 && car.transform < .7);
  const partial = car.transform;
  depth = 2; car.y = -.52; advance(car, world, .25);
  assert.ok(car.transform > partial && car.transform < 1);
  advance(car, world, 7, { down: true }); assert.ok(car.speed < -2);
});

test('airborne entry does not transform until contact, and recovery restores a dry car', () => {
  const world = sharedWorld(3), lake = world.starterLake;
  const car = createVehicle(world, lake.x, lake.z);
  car.y = lake.level + 12; car.vy = -25; car.boatMode = car.floating = false; car.transform = 0;
  stepVehicle(car, {}, world, []); assert.equal(car.transform, 0);
  advance(car, world, 4);
  assert.equal(car.transform, 1); assert.ok(Math.abs(car.y - (lake.level - .52)) < .15);
  const distance = car.boatDistance;
  assert.ok(recoverVehicle(car, world));
  assert.equal(world.waterAt(car.x, car.z), null); assert.equal(car.transform, 0);
  assert.equal(car.floating, false); assert.equal(car.boatDistance, distance);
});

test('inland seas are large, irregular, deep, clear of ponds, and start a kilometre from spawn', () => {
  for (const seed of [3, 12345, 483921]) {
    const world = sharedWorld(seed), sea = world.starterSea;
    assert.ok(sea && sea.sea);
    const shoreDistance = Math.hypot(sea.x, sea.z) - lakeExtent(sea);
    assert.ok(shoreDistance > 900 && shoreDistance < 1800, `starter sea shore ${shoreDistance} m from spawn`);
    const around = world.lakesNear(0, 0, 9000), seas = around.filter(l => l.sea && !l.ocean), ponds = around.filter(l => !l.sea);
    assert.ok(seas.length >= 3 && seas.some(({ id }) => id === sea.id), `${seas.length} seas within 9 km`);
    for (const s of seas) {
      // Far bigger than a pond: open water across most of a kilometre or more.
      assert.ok(Math.min(s.rx, s.rz) >= 420 && lakeExtent(s) < 830);
      // (Sounded in the starter sea only: the depth needs the finished land there, roads and all.)
      let wet = 0, deep = 0, n = 0;
      if (s.id === sea.id) for (let u = -.8; u <= .8; u += .2) for (let v = -.8; v <= .8; v += .2) {
        const x = s.x + u * s.rx, z = s.z + v * s.rz; if (Math.hypot(u, v) > .8) continue;
        // (Open or frozen over: the basin is the same.)
        const water = world.waterAt(x, z) ?? world.iceAt(x, z); n++; if (water) wet++; if (water?.depth > 20) deep++;
      }
      if (s.id === sea.id) assert.ok(wet / n > .95 && deep / n > .6, `${s.id} open water ${wet}/${n}, deep ${deep}`);
      // Bays and headlands: the shoreline radius varies around the coast.
      const radii = Array.from({ length: 36 }, (_, i) => 1 / lakeRadius(s, s.x + Math.sin(i / 36 * Math.PI * 2) * s.rx, s.z + Math.cos(i / 36 * Math.PI * 2) * s.rz));
      assert.ok(Math.max(...radii) - Math.min(...radii) > .08, `${s.id} irregular shore`);
      for (const pond of ponds) assert.ok(Math.hypot(pond.x - s.x, pond.z - s.z) > lakeExtent(s) * 1.5 + 300, `${pond.id} clear of ${s.id}`);
    }
    // Revisited terrain and water are identical after the basin caches cycle.
    const before = world.surface(sea.x + 300, sea.z - 200);
    world.lakesNear(60000, -40000, 9000);
    assert.equal(world.surface(sea.x + 300, sea.z - 200), before);
  }
});

test('a car driving off the coast into a sea becomes a boat and can cruise on it', () => {
  const world = sharedWorld(3), sea = world.starterSea;
  // Start on the shore, facing the middle of the sea.
  const heading = Math.atan2(sea.x - 0, sea.z - 0), start = { x: sea.x - Math.sin(heading) * lakeExtent(sea) * 1.25, z: sea.z - Math.cos(heading) * lakeExtent(sea) * 1.25 };
  const car = createVehicle(world, start.x, start.z, heading);
  assert.equal(car.floating, false);
  advance(car, world, 60, { up: true });
  assert.equal(car.boatMode, true); assert.ok(car.boatDistance > 200, `boat distance ${car.boatDistance}`);
});

test('shallow water between 0.40 m and 0.55 m keeps boat mode floating and clears onDirt', () => {
  let depth = 2;
  const world = { surface: () => -depth, gradient: () => ({ x: 0, z: 0 }), roadAt: (x, z) => ({ x, z, d: 0, kind: 'dirt' }), props: () => [], waterAt: () => ({ level: 0, depth }) };
  const car = createVehicle(world);
  advance(car, world, 3, { up: true });
  assert.equal(car.boatMode, true); assert.equal(car.transform, 1); assert.equal(car.floating, true); assert.equal(car.onDirt, false);
  car.onDirt = true;
  depth = .48; // inside the hysteresis band (0.40 < depth <= 0.55)
  advance(car, world, .5, { up: true });
  assert.equal(car.boatMode, true); assert.equal(car.floating, true, 'stays afloat across the shallow hysteresis band');
  assert.equal(car.transform, 1); assert.equal(car.onDirt, false, 'floating clears onDirt');
});

test('recoverVehicle rescues a vehicle stranded in the middle of an open inland sea', () => {
  const world = sharedWorld(3), sea = world.starterSea;
  const car = createVehicle(world, sea.x, sea.z, 0);
  assert.equal(car.floating, true);
  assert.equal(recoverVehicle(car, world), true, 'finds dry shore from mid-sea');
  assert.equal(world.waterAt(car.x, car.z), null, 'recovered onto dry land');
  assert.equal(car.floating, false); assert.equal(car.transform, 0);
});

test('only the Atlas boat can dive, with sufficient depth, open water and stowed wings', () => {
  const world = sharedWorld(3), lake = world.starterLake;
  for (const kind of ['lightcycle', 'roadster']) {
    const car = createVehicle(world, lake.x, lake.z, 0, kind);
    assert.equal(toggleSubmarine(car), false);
    advance(car, world, .5); assert.equal(car.dive, 0);
  }
  const ice = sharedWorld(77), frozen = createVehicle(ice, ice.starterLake.x, ice.starterLake.z);
  assert.ok(ice.iceAt(frozen.x, frozen.z)); assert.equal(toggleSubmarine(frozen), false);
  assert.equal(toggleSubmarine(createVehicle(world)), false);
  const shoal = createVehicle({ surface: () => -3, waterAt: () => ({ level: 0, depth: 3 }) });
  assert.equal(shoal.floating, true); assert.equal(toggleSubmarine(shoal), false);
  const boat = createVehicle(world, lake.x, lake.z);
  assert.equal(canDive(boat), true); toggleFlight(boat);
  assert.equal(toggleSubmarine(boat), false);
  advance(boat, world, .5); toggleFlight(boat);
  assert.equal(toggleSubmarine(boat), false, 'wait for the wings to finish folding');
});

test('a dive waits for the boat, closes at the surface, reverses midway and holds depth', () => {
  const world = sharedWorld(3), lake = world.starterLake;
  const car = createVehicle(world, lake.x, lake.z);
  car.transform = .5;
  toggleSubmarine(car); toggleSubmarine(car);
  stepVehicle(car, {}, world, []);
  assert.equal(car.targetDepth, 0, 'cancelling while the boat opens releases the depth setting');
  assert.ok(toggleSubmarine(car)); advance(car, world, 1);
  assert.equal(car.dive, 0); advance(car, world, 1);
  assert.equal(car.transform, 1); assert.ok(car.dive > .3 && car.dive < .4);
  assert.ok(Math.abs(car.y - lake.level + .52) < .1);
  const partial = car.dive;
  toggleSubmarine(car); advance(car, world, .3);
  assert.ok(car.dive > 0 && Math.abs(partial - car.dive - .3 / SUBMARINE_SECONDS) < .001);
  toggleSubmarine(car); advance(car, world, 4);
  assert.equal(car.dive, 1); assert.ok(Math.abs(lake.level - car.y - 6.5) < .01);
  advance(car, world, 1, { jump: true }); advance(car, world, 1);
  assert.ok(lake.level - car.y < 4.3 && lake.level - car.y > 4.1);
  const held = car.y; advance(car, world, 1); assert.ok(Math.abs(car.y - held) < .01);
  advance(car, world, 4, { brake: true });
  assert.ok(car.y - car.groundY >= .89 && car.y - car.groundY < 1.1);
  assert.equal(car.grounded, false); assert.equal(car.airtime, 0); assert.equal(car.jumps, 0);
  advance(car, world, 1.5, { up: true, left: true, brake: true });
  assert.ok(car.speed > 6 && car.heading > .6, 'trim does not brake the sub');
  advance(car, world, 3, { down: true }); assert.ok(car.speed < -2);
  assert.ok(recoverVehicle(car, world));
  assert.equal(car.dive, 0); assert.equal(car.submarineMode, false); assert.equal(car.targetDepth, 0);
});

test('surfacing from a deep sea keeps the hull sealed until the waterline and defers flight', () => {
  const world = sharedWorld(3), sea = world.starterSea;
  for (const fly of [false, true]) {
    const car = createVehicle(world, sea.x, sea.z);
    toggleSubmarine(car); advance(car, world, 8, { brake: true });
    assert.ok(sea.level - car.y > 10);
    if (fly) toggleFlight(car); else toggleSubmarine(car);
    let elapsed = 0;
    while (car.dive > 0 && elapsed < 9) {
      const last = car.dive, y = car.y;
      stepVehicle(car, {}, world, []); elapsed += FIXED_DT;
      assert.ok(last - car.dive <= FIXED_DT / SUBMARINE_SECONDS + 1e-9);
      assert.ok(Math.abs(y - car.y) <= (diveSpeed(sea.level - Math.min(y, car.y)) + .01) * FIXED_DT);
      if (sea.level - car.y > 1.1) assert.ok(car.dive >= .6);
      assert.equal(car.flight, 0);
    }
    assert.equal(car.dive, 0); assert.equal(car.submarineMode, false);
    assert.ok(car.boatMode && Math.abs(car.y - sea.level + .52) < .1);
    advance(car, world, .8); assert.equal(car.flight > 0, fly);
  }
});

test('the sub clears a rising lake bed and automatically returns to boat, then wheels', () => {
  const world = sharedWorld(3), lake = world.starterLake, car = createVehicle(world, lake.x, lake.z);
  toggleSubmarine(car); advance(car, world, 4, { brake: true });
  // (A pond's shelf leaves it room to be a boat again before the beach.)
  let surfacing = false, boat = false;
  for (let i = 0; i < 14 / FIXED_DT; i++) {
    stepVehicle(car, { up: true }, world, []);
    if (car.dive > .6) assert.ok(car.y > car.groundY);
    surfacing ||= !car.submarineMode && car.dive > 0;
    boat ||= car.boatMode && car.dive === 0;
  }
  assert.ok(surfacing && boat);
  assert.equal(car.dive, 0); assert.equal(car.transform, 0); assert.equal(car.boatMode, false);
  assert.ok(car.z > lake.z + lake.rz);
});
