import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, CHUNK, GRID, FEATURE_SPACING, VARIANT, cellWeights } from '../world.mjs';
import { createLandforms, SNOW_LINE } from '../landforms.mjs';
import { sharedWorld } from './worlds.mjs';

test('same seed reproduces terrain, roads and props, independent of visit order', () => {
  const a = sharedWorld(483921), b = createWorld(483921);
  const coords = [[0, 0], [-500, 690], [100000, -80000]];
  // One world visits the places in order, the other backwards.
  const look = (world, [x, z]) => ({ surface: world.surface(x, z), road: world.roadAt(x, z), desert: world.desertAt(x, z), props: world.props(Math.floor(x / CHUNK), Math.floor(z / CHUNK)) });
  const first = coords.map(at => look(a, at));
  for (const i of [...coords.keys()].reverse()) assert.deepEqual(look(b, coords[i]), first[i]);
  assert.ok(first.some(({ props }) => props.length));
  assert.notEqual(a.height(850, 300), sharedWorld(1).height(850, 300));
});

test('terrain agrees with the rendered triangle grid and has no chunk discontinuities', () => {
  const world = sharedWorld(483921);
  for (let x = -400; x < 400; x += GRID) for (let z = -400; z < 400; z += 20) {
    assert.equal(world.surface(x, z), world.height(x, z));
    // Each square split along its diagonal nearer in height (cellWeights).
    const a = world.height(x, z), b = world.height(x + GRID, z), c = world.height(x, z + GRID), d = world.height(x + GRID, z + GRID), w = cellWeights(.25, .25, a, b, c, d);
    assert.ok(Math.abs(world.surface(x + 1, z + 1) - (a * w[0] + b * w[1] + c * w[2] + d * w[3])) < 1e-10);
  }
  for (let c = -25; c <= 25; c++) for (let i = 0; i < 20; i++) {
    const x = c * CHUNK, z = i * 67 - 300;
    assert.ok(Math.abs(world.surface(x - .0001, z) - world.surface(x + .0001, z)) < .001);
  }
});

test('landforms stay mostly drivable across seeds, with real cliffs, and no artificial spawn walls', () => {
  let maxSlope = 0;
  const steepShare = (seed, slope, reach) => {
    let samples = 0, steep = 0;
    for (let x = -reach; x < reach; x += 73) for (let z = -reach; z < reach; z += 79) {
      const s = slope(x, z);
      maxSlope = Math.max(maxSlope, s); samples++; if (s > 1) steep++;
    }
    // Mesa walls and mountain crags are steeper than 45°, but only in places
    // (most in mesa country, as around seed 483921's start).
    assert.ok(steep / samples < .07, `seed ${seed}: ${(steep / samples * 100).toFixed(1)}% of the ground is steeper than 45°`);
  };
  // The lie of the land, before roads and rivers cut into it, is quick to work out...
  for (const seed of [1, 77, 12345, 483921, 999999, 82930]) {
    const land = createLandforms(seed), h = (x, z) => land.sample(x, z).height;
    steepShare(seed, (x, z) => Math.hypot(h(x + 2, z) - h(x - 2, z), h(x, z + 2) - h(x, z - 2)) / 4, 2400);
    assert.ok(Math.abs(h(1, 0) - h(0, 0)) < 1.1);
    // Open plains around the start.
    for (const [x, z] of [[300, 0], [0, 300], [-300, 0], [0, -300]]) assert.ok(land.mountainAt(x, z) === 0, `seed ${seed}: plains at the start`);
  }
  assert.ok(maxSlope > 1.5, `cliffs exist: steepest sampled slope ${maxSlope}`);
  // ...and the finished ground is no steeper.
  for (const seed of [1, 483921]) steepShare(seed, (x, z) => { const g = sharedWorld(seed).gradient(x, z); return Math.hypot(g.x, g.z); }, 1200);
});

test('the land slopes every way alike, with no grid to its hills', () => {
  // Plains made of plain value noise face along the compass: half of their
  // slopes within 15° of it, where a third would be even.
  let along = 0, samples = 0;
  for (const seed of [1, 3, 42]) {
    const land = createLandforms(seed), h = (x, z) => land.sample(x, z).height;
    for (let x = -3000; x < 3000; x += 67) for (let z = -3000; z < 3000; z += 71) {
      const here = land.sample(x, z), gx = h(x + 4, z) - h(x - 4, z), gz = h(x, z + 4) - h(x, z - 4);
      if (here.height > 40 || land.mountainAt(x, z) > 0 || here.wall > 0 || Math.hypot(gx, gz) < .08) continue;
      const angle = Math.abs(Math.atan2(gz, gx)) % (Math.PI / 2); samples++;
      if (Math.min(angle, Math.PI / 2 - angle) < Math.PI / 12) along++;
    }
  }
  assert.ok(samples > 3000, `${samples} slopes`); assert.ok(along / samples < .39, `${(along / samples * 100).toFixed(0)}% of them face along the compass`);
});

test('mountain ranges rise to snowy peaks a few hundred metres high, away from the start', () => {
  for (const seed of [3, 12345]) {
    const land = createLandforms(seed);
    let peak = { h: -Infinity }, snowy = 0, mountains = 0, samples = 0;
    for (let x = -6000; x <= 6000; x += 120) for (let z = -6000; z <= 6000; z += 120) {
      const h = land.sample(x, z).height; samples++;
      if (h > peak.h) peak = { x, z, h }; if (h > SNOW_LINE) snowy++; if (land.mountainAt(x, z) > .5) mountains++;
    }
    assert.ok(peak.h > 300 && peak.h < 450, `seed ${seed}: peak ${peak.h} m, under the thin air`);
    assert.ok(snowy > 0 && snowy / samples < .05, `seed ${seed}: snow on the peaks only (${snowy})`);
    assert.ok(mountains / samples > .05 && mountains / samples < .35, `seed ${seed}: ranges cover ${(mountains / samples * 100).toFixed(0)}%`);
    // The finished world has the same peak: nothing is built on it.
    if (seed === 3) assert.ok(Math.abs(sharedWorld(seed).height(peak.x, peak.z) - peak.h) < 1, 'the peak stands in the finished world');
  }
});

test('richer scenery leaves roads and ramp approaches clear', () => {
  const world = sharedWorld(483921); let count = 0;
  for (let cx = -12; cx < 12; cx++) for (let cz = -12; cz < 12; cz++) {
    const props = world.props(cx, cz); count += props.length;
    for (const p of props) {
      // Camps and lookouts stand at the end of their own lane: clear of every other road.
      const road = world.roadAt(p.x, p.z);
      assert.ok((road.id === `spur:${p.id}` ? road.od : road.d) >= 12, `${p.id} clear of the roads`); assert.ok(Math.hypot(p.x, p.z) >= 24); assert.notEqual(p.type, 'mountain');
      if (!['camp', 'lookout'].includes(p.type)) assert.ok(!world.reserved(p.x, p.z));
    }
  }
  assert.ok(count / 576 > 10 && count / 576 < 25, `average ${count / 576} props per chunk`);
});

test('ramps and landmarks regenerate across feature-cache eviction and negative cell seams', () => {
  const world = createWorld(592831), near = () => world.featuresNear(-210, 350, 1100), before = near();
  assert.ok(before.length > 10, `${before.length} landmarks`);
  // The cache holds 256 cells: these are 324 others, side by side so that they share their roads.
  for (let i = 0; i < 18; i++) for (let j = 0; j < 18; j++) world.featuresNear(1000 + i * FEATURE_SPACING, 1000 + j * FEATURE_SPACING, 1);
  assert.deepEqual(near(), before);
  for (let i = -6; i <= 6; i++) for (const z of [-197, -10, 131]) {
    const x = i * FEATURE_SPACING;
    assert.ok(Math.abs(world.height(x - .0001, z) - world.height(x + .0001, z)) < .001);
  }
});

test('sand regions are continuous, and absent above the snow line', () => {
  const world = sharedWorld(100003), land = createLandforms(100003);
  let desert = 0, grass = 0, snow = 0;
  for (let x = -4000; x <= 4000; x += 160) for (let z = -4000; z <= 4000; z += 160) {
    // (On the natural land: the finished ground differs only by its roads.)
    const elevation = land.sample(x, z).height, amount = world.desertAt(x, z, elevation);
    assert.ok(amount >= 0 && amount <= 1);
    assert.ok(Math.abs(amount - world.desertAt(x + .001, z, elevation)) < .001);
    if (amount > .9) desert++;
    if (amount < .1) grass++;
    if (elevation >= SNOW_LINE) { snow++; assert.equal(amount, 0); }
  }
  assert.ok(desert > 100 && grass > 100 && snow > 0, 'all three regions coexist');
});

test('cacti grow on sand, preserve clear routes, and replace grassland vegetation', () => {
  const world = sharedWorld(100003); let cacti = 0;
  for (let cx = -4; cx <= 4; cx++) for (let cz = -4; cz <= 4; cz++) for (const prop of world.props(cx, cz)) {
    if (prop.type === 'cactus') {
      cacti++;
      assert.ok(world.desertAt(prop.x, prop.z) > .55);
      assert.ok(world.roadAt(prop.x, prop.z).d >= 12 && !world.reserved(prop.x, prop.z));
      assert.ok(prop.r > 0 && prop.h > 0);
    }
    // On sand: no trees, and only dry desert scrub for bushes.
    if (world.desertAt(prop.x, prop.z) > .55) assert.ok(prop.type !== 'tree' && (prop.type !== 'bush' || prop.variant === VARIANT.bush.desert), `${prop.type} ${prop.variant} on sand`);
  }
  assert.ok(cacti > 100);
});

test('rocks, boulders, scree and junipers never perch on sharp summits or ridges', () => {
  // On a knife edge the ground falls away on both sides of a flat prop's
  // footprint (while the 2 m gradient at its centre reads level), leaving it
  // hanging in the air. On an even slope opposite edges average out.
  const reach = { rock: .9, boulder: .85, scree: 2.8, bush: .8 }, allowed = { rock: .18, boulder: .12, scree: .12, bush: .2 };
  let high = 0;
  // Seed 3's nearest range, and the hills and mesas round seed 483921's start.
  for (const [seed, x0, z0, every] of [[3, -38, -18, 2], [483921, -12, -12, 3]]) {
    const world = sharedWorld(seed);
    for (let cx = x0; cx < x0 + 24; cx += every) for (let cz = z0; cz < z0 + 24; cz += every) for (const p of world.props(cx, cz)) {
      if (!reach[p.type]) continue;
      if (p.y > 250) high++;
      for (let k = 0; k < 4; k++) {
        const a = k * Math.PI / 4, dx = Math.cos(a) * reach[p.type] * p.size, dz = Math.sin(a) * reach[p.type] * p.size;
        const bulge = p.y - (world.surface(p.x + dx, p.z + dz) + world.surface(p.x - dx, p.z - dz)) / 2;
        assert.ok(bulge <= allowed[p.type] * p.size + 1e-9, `${p.type} ${p.id} sits ${bulge.toFixed(2)} m proud of its edges`);
      }
    }
  }
  assert.ok(high > 10, 'the high ground still has its rocks');
});
