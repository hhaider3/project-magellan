import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, createVehicle, stepVehicle, FIXED_DT, CHUNK, ROAD_HALF } from '../world.mjs';
import { createLandforms } from '../landforms.mjs';
import { createOceans } from '../oceans.mjs';
import { createRoads } from '../roads.mjs';
import { sharedWorld } from './worlds.mjs';

// Two seeds' roads and rivers within 3 km of the start, worked out once. (Each
// has an ocean to the west: seed 3's rivers, and its bridges with a long enough
// run-up, are found further out, within 5 km.)
const RADIUS = 3000, WIDE = 5000;
const readied = (seed, radius) => { const world = sharedWorld(seed); world.prepareRoads(0, 0, radius, Infinity); return world; };
const worlds = [3, 11].map(seed => readied(seed, RADIUS));
const roadsOf = world => world.roadsNear(0, 0, RADIUS), networkOf = world => world.roadsNear(0, 0, RADIUS, true);
const bridgesOf = (world, radius = RADIUS) => world.roadsNear(0, 0, radius).flatMap(road => road.bridges.map(bridge => ({ road, bridge, unit: road.length / (road.count - 1) })));

test('roads follow the land: evenly spaced points, an 11% grade at most, and junctions that meet', () => {
  for (const world of worlds) {
    const roads = networkOf(world), junctions = new Map();
    assert.ok(roads.length > 20, `seed ${world.seed}: ${roads.length} roads`);
    for (const road of roads) {
      const unit = road.length / (road.count - 1);
      assert.ok(unit > 9.5 && unit < 10.5, `${road.id}: points every ${unit} m`);
      for (let k = 0; k < road.count - 1; k++) assert.ok(Math.abs(road.level[k + 1] - road.level[k]) <= unit * .11 + 1e-4, `${road.id} climbs too steeply at point ${k}`);
      // Both ends sit at their waypoint's height, shared by every road there.
      const [a, b] = road.id.split('>');
      for (const [node, level] of [[a, road.level[0]], [b, road.level[road.count - 1]]]) {
        if (junctions.has(node)) assert.ok(Math.abs(junctions.get(node) - level) < 1e-4, `roads meet at ${node} at one height`);
        else junctions.set(node, level);
      }
    }
    // The first road leaves the start heading roughly north.
    assert.ok(world.roadAt(0, 0).d < 1 && Math.cos(world.startHeading) > .7);
  }
});

test('the land is cut and filled to each road, and rivers carve their valleys without cutting into roads beside them', () => {
  for (const world of worlds) {
    let worst = 0;
    for (const road of roadsOf(world)) for (let s = 150; s < road.length - 150; s += 25) {
      const p = world.alongRoad(road, s), here = world.roadAt(p.x, p.z);
      // Away from junctions, other roads, bridges and ramps.
      if (here.id !== road.id || here.od < 30 || here.approach || world.rampAt(p.x, p.z)) continue;
      worst = Math.max(worst, Math.abs(world.surface(p.x, p.z) - here.level));
    }
    assert.ok(worst < 1, `seed ${world.seed}: the ground strays ${worst.toFixed(2)} m from a road's level`);
  }
});

test('no ditches beside roads: the land runs evenly from a road back to the hills, never below both and never in a sudden step', () => {
  for (const world of worlds) {
    // The land as it lies with its ocean, whose coast slopes down to the beach.
    const land = createLandforms(world.seed), oceans = createOceans(world.seed), lie = (x, z, offroad) => oceans.shape(x, z, () => land.sample(x, z, offroad));
    let checked = 0, deepest = 0, step = 0, where = '', stepAt = '';
    for (const road of networkOf(world)) for (let s = 40; s < road.length - 40; s += 90) for (const side of [-1, 1]) {
      const foot = world.alongRoad(road, s), ramps = [world.starterRamp, world.twistRamp, ...world.featuresNear(foot.x, foot.z)];
      let before = null;
      for (let d = 6; d <= 64; d++) {
        const p = world.alongRoad(road, s, side * d), here = world.roadAt(p.x, p.z), river = world.riverAt(p.x, p.z);
        // Lakes, rivers, bridges and ramps shape the land their own way.
        if (world.lakeAt(p.x, p.z) || river && river.d < river.width / 2 + 70 || here.bridge || here.approach || ramps.some(ramp => world.rampLift(ramp, p.x, p.z) > 0)) { before = null; continue; }
        // (So do canyon walls, which roads keep off: tests/canyons.test.mjs.)
        const natural = lie(p.x, p.z, 1);
        if (natural.wall > 0) { before = null; continue; }
        const h = world.height(p.x, p.z), lowest = Math.min(lie(p.x, p.z, 0).height, natural.height, here.level, here.od < 80 ? here.olevel : Infinity);
        checked++;
        if (lowest - h > deepest) { deepest = lowest - h; where = `${p.x.toFixed(0)}, ${p.z.toFixed(0)}, ${here.d.toFixed(0)} m from ${here.id}`; }
        // (Nearer in, the bank between a tight hairpin's own legs may be a wall.)
        if (here.d > 10 && before !== null && Math.abs(h - before) > step) { step = Math.abs(h - before); stepAt = `${p.x.toFixed(0)}, ${p.z.toFixed(0)}, ${here.d.toFixed(0)} m from ${here.id}`; }
        before = h;
      }
    }
    assert.ok(checked > 10000, `${checked} places beside roads`);
    assert.ok(deepest < 1, `seed ${world.seed}: a ditch ${deepest.toFixed(1)} m below both the road and the land at ${where}`);
    // (Steepest where a mountain track runs 40 m above a road just 50 m away.)
    assert.ok(step < 4.5, `seed ${world.seed}: the land steps ${step.toFixed(1)} m in 1 m at ${stepAt}`);
  }
});

test('rivers run down from the hills to their seas, held in by their banks', () => {
  for (const world of worlds) {
    const rivers = world.riversNear(0, 0, WIDE);
    assert.ok(rivers.length > 0, `seed ${world.seed} has rivers`);
    let samples = 0, inChannel = 0, sailable = 0;
    for (const river of rivers) {
      const sea = world.seasNear(river.points[river.count * 2 - 2], river.points[river.count * 2 - 1], 500).find(s => s.id === river.sea);
      assert.ok(Math.abs(river.level[river.count - 1] - (sea.level - .05)) < 1e-3, `${river.id} meets its sea's level`);
      for (let k = 0; k < river.count - 1; k++) {
        assert.ok(river.level[k + 1] <= river.level[k] + 1e-4, `${river.id} never flows uphill`);
        assert.ok(river.width[k + 1] >= river.width[k] - 1e-4, `${river.id} widens downstream`);
      }
      for (let k = 5; k < river.count - 5; k += 3) {
        const x = river.points[k * 2], z = river.points[k * 2 + 1], dx = river.points[k * 2 + 2] - x, dz = river.points[k * 2 + 3] - z, len = Math.hypot(dx, dz);
        const water = world.waterAt(x, z); samples++;
        if (water?.lake.name === 'THE RIVER') inChannel++;
        if (water?.depth > .9) sailable++;
        // Just beyond either bank the ground stands above the water.
        for (const side of [-1, 1]) {
          const off = river.width[k] / 2 + 3, bx = x - dz / len * off * side, bz = z + dx / len * off * side, here = world.riverAt(bx, bz);
          if (here?.id !== river.id || world.roadAt(bx, bz).d < 20 || world.lakeAt(bx, bz)) continue;
          assert.ok(world.groundSurface(bx, bz) > here.level, `${river.id} spills over its bank at ${bx.toFixed(0)}, ${bz.toFixed(0)}`);
        }
      }
    }
    assert.ok(inChannel > 40 && sailable > 30, `seed ${world.seed}: ${inChannel} channel samples, ${sailable} deep enough for the boat`);
    assert.ok(inChannel > samples * .9 && sailable > inChannel * .7, `seed ${world.seed}: of ${samples} samples ${inChannel} in the channel, ${sailable} deep enough for the boat`);
  }
});

test('rivers keep to the low ground: along valleys more than ridges, in no deep cutting, and round the canyon walls', () => {
  let valley = 0, ridge = 0, walled = 0, samples = 0;
  for (const world of worlds) {
    const land = createLandforms(world.seed), oceans = createOceans(world.seed), lie = (x, z) => oceans.shape(x, z, () => land.sample(x, z));
    for (const river of world.riversNear(0, 0, WIDE)) for (let k = 1; k < river.count - 12; k += 2) {
      const x = river.points[k * 2], z = river.points[k * 2 + 1], dx = river.points[k * 2 + 2] - x, dz = river.points[k * 2 + 3] - z, len = Math.hypot(dx, dz);
      // (Where a sea or its beach shapes the land, there is no valley to keep to.)
      if (world.lakeAt(x, z)) continue;
      const here = lie(x, z), [left, right] = [-120, 120].map(off => lie(x - dz / len * off, z + dx / len * off).height - here.height);
      samples++; if (here.wall > .3) walled++;
      if (left > 1 && right > 1) valley++; if (left < -1 && right < -1) ridge++;
      assert.ok(here.height - river.level[k] < 30, `${river.id} cuts ${(here.height - river.level[k]).toFixed(0)} m deep at ${x.toFixed(0)}, ${z.toFixed(0)}`);
    }
  }
  assert.ok(samples > 200, `${samples} places along rivers`);
  assert.ok(valley > ridge * 2, `of ${samples} places ${valley} are in a valley and ${ridge} on a ridge`);
  assert.ok(walled < samples * .05, `${walled} of ${samples} places are in a canyon's walls`);
});

test('bridges carry roads over rivers, well clear of the water, with boats passing beneath', () => {
  assert.ok(worlds.reduce((sum, world) => sum + bridgesOf(world).length, 0) >= 4);
  for (const world of worlds) {
    const bridges = bridgesOf(world);
    assert.ok(bridges.length >= 1, `seed ${world.seed}: ${bridges.length} bridges`);
    for (const { road, bridge, unit } of bridges) {
      for (let k = bridge.i0; k <= bridge.i1; k++) {
        const river = world.riverAt(road.points[k * 2], road.points[k * 2 + 1]);
        if (river && river.d < river.width / 2) assert.ok(bridge.level >= river.level + 3.2 - 1e-3, `${road.id}: deck ${bridge.level} over water at ${river.level}`);
      }
      // No step anywhere from the approach, onto the deck and off again.
      let worst = 0;
      for (let s = (bridge.i0 - 8) * unit; s < (bridge.i1 + 8) * unit; s++) {
        const p = world.alongRoad(road, s), q = world.alongRoad(road, s + 1);
        worst = Math.max(worst, Math.abs(world.surface(q.x, q.z) - world.surface(p.x, p.z)));
      }
      assert.ok(worst < .2, `${road.id}: a ${worst.toFixed(2)} m step on the way over`);
      // Over the river (the deck's point nearest its middle: a deck can cross
      // a narrow river off its own centre) the car drives on the deck, while a
      // boat on the river below stays on the water.
      let mid = null, river = null;
      for (let s = bridge.i0 * unit; s <= bridge.i1 * unit; s += .5) {
        const p = world.alongRoad(road, s), here = world.riverAt(p.x, p.z);
        if (here && (!river || here.d < river.d)) { mid = p; river = here; }
      }
      assert.ok(Math.abs(world.surface(mid.x, mid.z) - bridge.level) < 1e-3);
      assert.ok(world.surface(mid.x, mid.z, river.level) < river.level);
      assert.ok(world.waterAt(mid.x, mid.z)?.depth > 0, `${road.id}: the river runs on under the deck`);
    }
  }
});

test('a road’s banks round off at a bridge, and nowhere does a hairpin step from one leg to the other', () => {
  // (Measured from one side of a centimetre to the other: a slope, however steep, is no step.)
  const jump = (world, a, b) => {
    let low = world.height(a.x, a.z), high = world.height(b.x, b.z);
    for (let k = 0; k < 9; k++) {
      const m = { x: (a.x + b.x) / 2, z: (a.z + b.z) / 2 }, h = world.height(m.x, m.z);
      if (Math.abs(h - low) > Math.abs(high - h)) { b = m; high = h; } else { a = m; low = h; }
    }
    return Math.abs(high - low);
  };
  for (const world of [...worlds, highland()]) {
    for (const { road, bridge, unit } of bridgesOf(world)) for (const end of [bridge.i0 - .6, bridge.i1 + .6]) for (const side of [-26, -15, -11, 11, 15, 26]) for (let s = end * unit - 8; s < end * unit + 8; s++) {
      const a = world.alongRoad(road, s, side), b = world.alongRoad(road, s + 1, side);
      if (Math.hypot(a.x - b.x, a.z - b.z) < 3 && Math.abs(world.height(a.x, a.z) - world.height(b.x, b.z)) > 1) assert.ok(jump(world, a, b) < 1, `${road.id}: its bank ends in a drop at ${a.x.toFixed(0)}, ${a.z.toFixed(0)}`);
    }
    for (const road of world.roadsNear(0, 0, RADIUS).filter(road => !road.ring)) for (let k = 0; k < road.count - 3; k++) {
      for (let n = 3; n < 8 && k + n < road.count; n++) {
        const apart = Math.hypot(road.points[(k + n) * 2] - road.points[k * 2], road.points[(k + n) * 2 + 1] - road.points[k * 2 + 1]);
        assert.ok(apart > 13, `${road.id}: a hairpin's legs are ${apart.toFixed(1)} m apart`);
      }
      // Only round its tightest bends: the shoulder on the inside.
      if (Math.abs(road.curve[k]) < 1 / 35) continue;
      for (const side of [-8.6, 8.6].map(side => side + Math.sign(side) * road.extra)) for (let s = 0; s < 10; s++) {
        const at = k * road.length / (road.count - 1) + s, a = world.alongRoad(road, at, side), b = world.alongRoad(road, at + 1, side);
        if (Math.hypot(a.x - b.x, a.z - b.z) < 3 && Math.abs(world.height(a.x, a.z) - world.height(b.x, b.z)) > 1) assert.ok(jump(world, a, b) < 1, `${road.id}: its shoulder steps at ${a.x.toFixed(0)}, ${a.z.toFixed(0)}`);
      }
    }
  }
});

test('a car at full speed crosses bridges on the deck without launching off the approaches', () => {
  for (const world of worlds) {
    const bridges = bridgesOf(world, WIDE).filter(({ road, bridge }) => bridge.i0 > 30 && bridge.i1 < road.count - 30).slice(0, 3);
    assert.ok(bridges.length > 0);
    for (const { road, bridge, unit } of bridges) {
      // Start 300 m out, at top speed by the time the deck is reached.
      const start = world.alongRoad(road, (bridge.i0 - 30) * unit), car = createVehicle(world, start.x, start.z, start.heading);
      car.vx = Math.sin(start.heading) * 80; car.vz = Math.cos(start.heading) * 80;
      let onDeck = 0, highest = 0;
      for (let i = 0; i < Math.round(6 / FIXED_DT); i++) {
        // Steer along the road.
        const here = world.roadAt(car.x, car.z), side = (car.x - here.x) * Math.cos(here.heading) - (car.z - here.z) * Math.sin(here.heading);
        car.heading = here.heading - Math.max(-.3, Math.min(.3, side * .05));
        stepVehicle(car, { up: true }, world, []);
        const now = world.roadAt(car.x, car.z);
        if (now.approach !== bridge || now.d > 4) continue;
        if (now.bridge) { onDeck++; assert.ok(car.y >= now.level, `${road.id}: the car dropped through the deck`); }
        if (!car.grounded) highest = Math.max(highest, car.y - world.surface(car.x, car.z, car.y));
        assert.equal(car.boatMode, false);
      }
      assert.ok(onDeck > 20, `${road.id}: crossed the deck (${onDeck} steps)`);
      assert.ok(highest < 1, `${road.id}: left the road by ${highest.toFixed(2)} m`);
    }
  }
});

test('roads and rivers worked out a slice at a time match those worked out at once', () => {
  // (Out where a new world has worked nothing out yet: it starts with the roads
  // within 1,500 m. By an ocean's rivers, and by an inland sea's, with bridges.)
  for (const [whole, ...at] of [[worlds[0], -1700, 2000, 1100], [worlds[1], 2400, -2700, 1300]]) {
    const sliced = createWorld(whole.seed); let calls = 0;
    while (!sliced.prepareRoads(...at, 2)) calls++;
    assert.ok(calls > 3, `seed ${whole.seed}: spread over ${calls + 1} calls`);
    const strip = list => list.map(({ id, points, level, bridges }) => ({ id, points, level, bridges })).sort((a, b) => a.id < b.id ? -1 : 1);
    const roads = world => strip(world.roadsNear(...at));
    assert.ok(roads(sliced).length > 10); assert.deepEqual(roads(sliced), roads(whole));
    const rivers = world => world.riversNear(...at).map(({ id, points, level }) => ({ id, points, level })).sort((a, b) => a.id < b.id ? -1 : 1);
    assert.ok(rivers(sliced).length, `seed ${whole.seed}: a river there`); assert.deepEqual(rivers(sliced), rivers(whole));
  }
});

// (Counted, not timed. Here a mountain track leaves its road beside a
// junction whose other roads weren't ready yet: built on the spot, they read
// the ground 15,000 times in one step, a 50 ms freeze.)
test('the look-ahead never works out a whole road or mountain track in one step', () => {
  const land = createLandforms(100003); let reads = 0, most = 0, calls = 0, done = false;
  const roads = createRoads({ seed: 100003, ground: (x, z) => { reads++; return land.sample(x, z).height; }, mountainAt: land.mountainAt, wet: () => false });
  // With no time to spare, each call still gets one step further.
  while (!done) { reads = 0; done = roads.prepare(-121, 1634, 1500, 0); most = Math.max(most, reads); assert.ok(++calls < 200000, 'it finishes'); }
  assert.ok(most <= 250, `at most ${most} ground reads in a step`);
});

test('a distant landmark’s surroundings, prepared a slice at a time, match those worked out at once', () => {
  const sliced = createWorld(3), at = [5200, -4300]; let calls = 0;
  while (!sliced.prepareAt(...at, 144, .5)) calls++;
  assert.ok(calls > 3, `spread over ${calls + 1} calls`);
  // (Past the roads worked out above, so the other world works them out as it is asked.)
  assert.ok(sliced.featuresNear(...at, 400).length > 0); assert.deepEqual(sliced.featuresNear(...at, 400), worlds[0].featuresNear(...at, 400));
});

test('junctions: a main road through each, and side roads that stop clear of it', () => {
  for (const world of worlds) {
    const seen = new Set(); let junctions = 0, sides = 0;
    for (const road of roadsOf(world)) for (const id of road.id.split('>')) {
      if (seen.has(id)) continue; seen.add(id);
      const junction = world.junctionAt(id);
      if (!junction) continue;
      junctions++;
      for (const arm of junction.arms) {
        if (arm.main) continue;
        sides++;
        // Across the whole incoming lane (narrower on dirt tracks and lanes),
        // the stop line lies on this road alone. An arm that merges with
        // another road has no stop line (on a roundabout, it joins the ring
        // alongside it).
        if (arm.merge) continue;
        const s = arm.start ? arm.setback : arm.e.length - arm.setback;
        for (const lateral of [.3, 2, 4].map(l => Math.min(l, ROAD_HALF + arm.e.extra - .5))) {
          const p = world.alongRoad(arm.e, s, (arm.start ? 1 : -1) * lateral), here = world.roadAt(p.x, p.z);
          assert.ok(here.id === arm.e.id && here.od > ROAD_HALF, `${id}: the stop line on ${arm.e.id} is clear of the other roads`);
        }
      }
    }
    assert.ok(junctions > 15 && sides > 30, `seed ${world.seed}: ${junctions} junctions, ${sides} side roads`);
  }
});

test('lanes lead off the roads to camps, lookouts and lakes, joining at a T and ending there', () => {
  for (const world of worlds) {
    const spurs = roadsOf(world).filter(road => road.spur && !road.spur.track);
    assert.ok(spurs.length > 20, `seed ${world.seed}: ${spurs.length} lanes`);
    for (const spur of spurs) {
      const [start, end] = world.roadEnds(spur);
      assert.ok(start && !start.main && start.setback > ROAD_HALF && end === null, `${spur.id}: a T junction where it leaves its road, a dead end at the other`);
      // It starts on its road, at its road's height.
      const parent = world.roadsNear(spur.points[0], spur.points[1], 1, true).find(e => e.id === spur.spur.parent), p = world.alongRoad(parent, spur.spur.s);
      const f = spur.spur.s / parent.length * (parent.count - 1), k = Math.min(Math.floor(f), parent.count - 2);
      assert.ok(Math.hypot(p.x - spur.points[0], p.z - spur.points[1]) < .5 && Math.abs(spur.level[0] - (parent.level[k] + (parent.level[k + 1] - parent.level[k]) * (f - k))) < .05, `${spur.id} leaves its road`);
      for (let k = 1; k < spur.count; k++) assert.ok(Math.abs(spur.level[k] - spur.level[k - 1]) <= spur.length / (spur.count - 1) * .15, `${spur.id} stays drivable`);
      const x = spur.points[spur.count * 2 - 2], z = spur.points[spur.count * 2 - 1];
      if (spur.spur.slipway) assert.ok(world.waterAt(x, z) || world.iceAt(x, z), `${spur.id} runs down into the water (or onto the ice)`);
      else assert.ok(world.featuresNear(x, z, 40).some(f => ['camp', 'lookout'].includes(f.type) && Math.hypot(f.x - x, f.z - z) < 14), `${spur.id} ends at its site`);
    }
  }
});

test('now and then a junction is a roundabout: a ring round a bare island, every road giving way', () => {
  let rings = 0;
  for (const world of worlds) for (const ring of roadsOf(world).filter(road => road.ring)) {
    rings++;
    const junction = ring.ring;
    assert.ok(junction.arms.length >= 4 && junction.arms.every(arm => !arm.main && arm.ring && arm.setback >= 16 + ROAD_HALF), `${ring.id}: every road gives way outside the ring`);
    assert.ok(Math.hypot(ring.points[0] - ring.points[ring.count * 2 - 2], ring.points[1] - ring.points[ring.count * 2 - 1]) < .01, 'the ring closes');
    // The island has no asphalt painted on it.
    const x0 = Math.floor(junction.x / CHUNK) * CHUNK, z0 = Math.floor(junction.z / CHUNK) * CHUNK, { map } = world.roadMap(x0, z0, CHUNK, 128, true);
    const q = (Math.round((junction.z - z0) / CHUNK * 127) * 128 + Math.round((junction.x - x0) / CHUNK * 127)) * 4;
    assert.ok(map[q] * .05 > ROAD_HALF + 3, `${ring.id}: a bare island`);
  }
  assert.ok(rings > 0, 'some roundabouts near the start');
});

// Seed 9's mountains come nearer the start than most.
const highland = () => readied(9, 4000);
test('roads climb into the mountains in hairpin bends, never steeper than 11%', () => {
  let mountain = 0, hairpins = 0; const world = highland();
  for (const road of world.roadsNear(0, 0, 4000, true)) {
    const unit = road.length / (road.count - 1);
    for (let k = 0; k < road.count; k++) {
      if (world.mountainAt(road.points[k * 2], road.points[k * 2 + 1]) > .35) mountain++;
      if (k && Math.abs(road.curve[k]) > 1 / 35 && Math.abs(road.curve[k - 1]) <= 1 / 35) hairpins++;
      if (k) assert.ok(Math.abs(road.level[k] - road.level[k - 1]) <= unit * .11 + 1e-4, `${road.id} climbs too steeply`);
    }
  }
  assert.ok(mountain > 200 && hairpins > 5, `${mountain} road points in the mountains, ${hairpins} hairpins`);
});

test('highways, country roads and dirt tracks: each kind as wide as it should be', () => {
  for (const world of worlds) {
    const kinds = {};
    for (const road of networkOf(world)) {
      kinds[road.kind] = (kinds[road.kind] || 0) + road.length;
      const unit = road.length / (road.count - 1);
      if (road.kind === 'highway') for (let k = 1; k < road.count; k++) assert.ok(Math.abs(road.level[k] - road.level[k - 1]) <= unit * .075 + 1e-4, `${road.id}: a highway stays gentle`);
    }
    // (Seed 11 is wild country: more of its roads are dirt.)
    assert.ok(kinds.highway > 7000 && kinds.road > 10000 && kinds.dirt > 5000, `seed ${world.seed}: ${JSON.stringify(kinds)}`);
    // Each road's edge is ROAD_HALF from the line, by its own width: a point 6 m out is on a highway, off a dirt track.
    const highway = networkOf(world).find(r => r.kind === 'highway' && !r.bridges.length), track = networkOf(world).find(r => r.kind === 'dirt' && !r.bridges.length);
    for (const [road, inside] of [[highway, true], [track, false]]) {
      const p = world.alongRoad(road, road.length / 2, 6), here = world.roadAt(p.x, p.z);
      if (here.id === road.id) assert.equal(here.d < ROAD_HALF, inside, `${road.kind} at 6 m`);
    }
  }
});

test('roads that run side by side share one level, so neither steps up onto the other', () => {
  let beside = 0;
  for (const world of worlds) {
    const roads = networkOf(world);
    for (const a of roads) for (const b of roads) {
      if (b.id <= a.id || a.box[0] > b.box[2] + 10 || a.box[2] < b.box[0] - 10 || a.box[1] > b.box[3] + 10 || a.box[3] < b.box[1] - 10) continue;
      for (let i = 0; i < a.count; i++) for (let k = 0; k < b.count - 1; k++) {
        const x = a.points[i * 2], z = a.points[i * 2 + 1], bx = b.points[k * 2], bz = b.points[k * 2 + 1], dx = b.points[k * 2 + 2] - bx, dz = b.points[k * 2 + 3] - bz;
        if (Math.abs(bx - x) > 24 || Math.abs(bz - z) > 24) continue;
        const t = Math.max(0, Math.min(1, ((x - bx) * dx + (z - bz) * dz) / (dx * dx + dz * dz)));
        if (Math.hypot(bx + dx * t - x, bz + dz * t - z) > 2 * ROAD_HALF + a.extra + b.extra) continue;
        const gap = Math.abs(b.level[k] + (b.level[k + 1] - b.level[k]) * t - a.level[i]);
        beside++; assert.ok(gap < 1.1, `seed ${world.seed}: ${a.id} and ${b.id} lie over each other, ${gap.toFixed(2)} m apart`);
      }
    }
  }
  assert.ok(beside > 100, `${beside} points beside another road`);
});

test('the main roads through the great forests are paved, and the smaller ones dirt', () => {
  let paved = 0, dirt = 0;
  const between = n => (n % 3 + 3) % 3 === 1; // (highways link every third row and column; these run midway)
  // (Seed 42 starts near both forests.)
  for (const world of [...worlds, readied(42, RADIUS)]) for (const road of networkOf(world)) {
    const [a, b] = road.id.split('>').map(id => id.split(',').map(Number)), across = a[1] === b[1], up = a[0] === b[0];
    let forest = 0, high = 0;
    for (let k = 0; k < road.count; k++) { const x = road.points[k * 2], z = road.points[k * 2 + 1]; if (Math.max(world.regionAt('rainforest', x, z), world.regionAt('sequoia', x, z)) > .7) forest++; if (world.mountainAt(x, z) > .4) high++; }
    if (road.kind === 'highway' || forest < 12 || high > road.count * .5) continue;
    if (across && between(a[1]) || up && between(a[0])) { paved++; assert.equal(road.kind, 'road', `${road.id}, ${forest * 10} m of it in the forest`); }
    else if (forest > road.count * .7) { dirt++; assert.equal(road.kind, 'dirt', road.id); }
  }
  assert.ok(paved >= 8 && dirt >= 2, `${paved} paved, ${dirt} dirt`);
});

test('mountain tracks climb from the roads to the high tops, some above the snow line', () => {
  let tracks = 0, highest = 0;
  for (const [world, radius] of [[highland(), 4000], [worlds[1], RADIUS]]) for (const track of world.roadsNear(0, 0, radius).filter(road => road.spur?.track)) {
    tracks++; highest = Math.max(highest, ...track.level);
    assert.equal(track.kind, 'dirt');
    const unit = track.length / (track.count - 1);
    for (let k = 1; k < track.count; k++) assert.ok(Math.abs(track.level[k] - track.level[k - 1]) <= unit * .17 + 1e-4, `${track.id} stays drivable`);
    assert.ok(world.roadEnds(track)[0] && world.roadEnds(track)[1] === null, `${track.id}: a T junction at the road, a dead end at the top`);
  }
  assert.ok(tracks >= 3 && highest > 250, `${tracks} tracks, the highest reaching ${highest.toFixed(0)} m`);
});

test('dirt is slower and looser than tarmac', () => {
  const run = kind => {
    const world = { surface: () => 0, gradient: () => ({ x: 0, z: 0 }), roadAt: (x, z) => ({ d: 0, x, z, kind }), props: () => [] };
    const car = createVehicle(world); for (let i = 0; i < 2400; i++) stepVehicle(car, { up: true }, world, []);
    const top = car.speed; car.steer = 0;
    for (let i = 0; i < 60; i++) stepVehicle(car, { up: true, left: true }, world, []);
    return { top, slip: Math.abs(car.vx * Math.cos(car.heading) - car.vz * Math.sin(car.heading)), dirt: car.onDirt };
  };
  const tarmac = run('road'), dirt = run('dirt');
  assert.ok(dirt.dirt && !tarmac.dirt);
  assert.ok(dirt.top < tarmac.top * .95 && dirt.top > tarmac.top * .7, `dirt ${dirt.top * 3.6} km/h, tarmac ${tarmac.top * 3.6} km/h`);
  assert.ok(dirt.slip > tarmac.slip, 'the car slides more on dirt');
});

test('river mouths stay navigable all the way into their seas, without a dammed beach ridge', () => {
  for (const world of worlds) {
    for (const river of world.riversNear(0, 0, RADIUS)) {
      let minDepth = Infinity;
      for (let k = Math.max(0, river.count - 12); k < river.count; k++) {
        const water = world.waterAt(river.points[k * 2], river.points[k * 2 + 1]);
        assert.ok(water, `${river.id} dry at mouth sample ${k}/${river.count - 1}`);
        minDepth = Math.min(minDepth, water.depth);
      }
      assert.ok(minDepth > .9, `${river.id} mouth min depth ${minDepth.toFixed(2)} m`);
    }
  }
});
