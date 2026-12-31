import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, createVehicle, stepVehicle, CHUNK, GRID } from '../world.mjs';
import { createLandforms } from '../landforms.mjs';
import { createTerrain } from '../terrain.mjs';
import { FLOOR, RIM } from '../canyons.mjs';
import { regionHere } from '../regions.mjs';
import { ARCHES, FORMS, ROCK_CELL, TOWERS, buildRocks, openingOf, reachOf, rockMesh, rockObstacles, solidsOf } from '../arches.mjs';
import { LOW, SPAN, TEXELS, bedColour, strataTexels } from '../strata.mjs';
import { wingStrikes } from '../flight-motion.mjs';
import { sharedWorld } from './worlds.mjs';

const world = sharedWorld(11), REACH = 3000;
const rocks = world.rocksIn(-REACH, -REACH, REACH, REACH), of = form => rocks.filter(rock => rock.form === form);

test('the Canyons have a level floor, high rims and cliffs between, and the start is left open', () => {
  let floor = 0, rim = 0, land = 0, steepest = 0;
  for (let x = -REACH; x <= REACH; x += 60) for (let z = -REACH; z <= REACH; z += 60) {
    if (world.regionAt('canyons', x, z) < .9 || Math.hypot(x, z) < 1400) continue;
    const h = world.height(x, z); land++;
    if (Math.abs(h - FLOOR) < 9) floor++; if (h > RIM - 15) rim++;
    steepest = Math.max(steepest, Math.abs(world.height(x + GRID, z) - h) / GRID);
  }
  assert.ok(land > 1000 && floor / land > .3, `floor: ${floor} of ${land}`); assert.ok(rim / land > .05, `rims: ${rim} of ${land}`); assert.ok(steepest > 2.5, `cliffs only ${steepest}`);
  for (const seed of [3, 42]) { const other = sharedWorld(seed); for (let a = 0; a < 12; a++) assert.ok(other.height(Math.round(Math.sin(a) * 300), Math.round(Math.cos(a) * 300)) < 90, `seed ${seed}: walls at the start`); }
});

test('no wall is ever cut off mid-air: cliffs climb within a few metres, inside the region and at its borders', () => {
  for (const seed of [11, 909]) {
    const land = createLandforms(seed); let walked = 0, sheer = 0, worst = 0, where = '';
    for (let z = -REACH; z <= REACH; z += 197) for (let x = -REACH, before = null; x <= REACH; x++) {
      if (x % 40 === 0 && land.regionMask('canyons', x, z) < .02 && land.regionMask('canyons', x + 40, z) < .02) { x += 39; before = null; continue; }
      const h = land.sample(x, z, 1).height, step = before === null ? 0 : Math.abs(h - before); before = h; walked++;
      if (step > 8) sheer++; if (step > worst) { worst = step; where = `${x}, ${z}`; }
    }
    assert.ok(walked > 20000, `${walked} m walked`);
    assert.ok(worst < 30 && sheer / walked < .002, `seed ${seed}: ${worst.toFixed(1)} m in one at ${where}; ${sheer} of ${walked} m sheer`);
  }
});

test('roads go round the canyon walls, at grades a car can drive', () => {
  let metres = 0, high = 0;
  for (let x = -REACH; x <= REACH; x += 1000) for (let z = -REACH; z <= REACH; z += 1000) for (const e of world.roadsNear(x, z, 500, true)) for (let k = 0; k < e.count - 1; k++) {
    if (world.regionAt('canyons', e.points[k * 2], e.points[k * 2 + 1]) < .7) continue;
    const step = Math.hypot(e.points[k * 2 + 2] - e.points[k * 2], e.points[k * 2 + 3] - e.points[k * 2 + 1]);
    metres += step; if (e.level[k] > RIM * .6) high += step;
    assert.ok(Math.abs(e.level[k + 1] - e.level[k]) < step * .17 + .01, `${e.id} climbs too steeply`);
  }
  assert.ok(metres > 8000, `${metres} m of road`); assert.ok(high < metres * .15, `${high} of ${metres} m of road is up on the plateau`);
});

test('the beds of rock are painted from one strip, whole colours all the way up', () => {
  const texels = strataTexels();
  assert.equal(texels.length, TEXELS * 4);
  for (let y = LOW; y < LOW + SPAN; y += 1.7) { const c = bedColour(y); assert.ok(c.every(v => v >= 0 && v <= 1) && c[0] > c[2], `${y} m: ${c}`); }
  // Cliffs orange, the cap pale: the same bed is the same colour everywhere.
  assert.ok(bedColour(112)[2] > bedColour(45)[2] + .15); assert.deepEqual(bedColour(45), bedColour(45));
  // The ground carries them where the Canyons are, and nowhere else.
  const at = rocks[0], bedsIn = (x, z) => { const { beds } = createTerrain(world).build(Math.floor(x / CHUNK) * CHUNK, Math.floor(z / CHUNK) * CHUNK, CHUNK, GRID); return Math.max(...beds.filter((_, i) => i % 4 === 0)); };
  assert.ok(bedsIn(at.x, at.z) > 200);
  let away = null; for (let x = -9000; x < 9000 && !away; x += 700) for (let z = -9000; z < 9000 && !away; z += 700) if ([-200, 0, 200].every(d => !world.regionAt('canyons', x + d, z) && !world.regionAt('canyons', x, z + d))) away = { x, z };
  assert.equal(bedsIn(away.x, away.z), 0);
});

test('arches and towers stand only in the Canyons, clear of roads, water and the sites, and the same every time', () => {
  assert.ok(rocks.length > 40, `${rocks.length} rocks`);
  for (const form of [...ARCHES, 'spire', 'balanced']) assert.ok(of(form).length, `no ${form}`);
  for (const rock of rocks) {
    const reach = reachOf(rock), road = world.roadAt(rock.x, rock.z);
    assert.ok(world.regionAt('canyons', rock.x, rock.z) >= .5); assert.ok(!world.waterAt(rock.x, rock.z) && !world.reserved(rock.x, rock.z));
    if (rock.form !== 'gate') assert.ok(road.d >= reach + 9, `${rock.form} ${road.d} m from a road`);
    else assert.ok(road.d <= Math.max(0, -road.extra) + .1 && !road.bridge && openingOf(rock).half >= 4.7 + road.extra + 5, 'a gate stands over its road, wider than it');
    for (const other of rocks) if (other !== rock) assert.ok(Math.hypot(other.x - rock.x, other.z - rock.z) > 30, 'crowded');
  }
  // Found from any side, whatever was asked before, and in the worker as on the page.
  const again = createWorld(11), { x, z } = rocks[rocks.length >> 1], cell = v => Math.floor(v / ROCK_CELL) * ROCK_CELL;
  assert.deepEqual(again.rocksIn(cell(x), cell(z), cell(x) + ROCK_CELL, cell(z) + ROCK_CELL), world.rocksIn(cell(x), cell(z), cell(x) + ROCK_CELL, cell(z) + ROCK_CELL));
  // Nothing grows in them.
  for (const rock of rocks.slice(0, 12)) for (const p of world.props(Math.floor(rock.x / CHUNK), Math.floor(rock.z / CHUNK))) assert.ok(p.type === 'camp' || p.type === 'lookout' || Math.hypot(p.x - rock.x, p.z - rock.z) >= reachOf(rock), `${p.type} inside a ${rock.form}`);
  // None in a world without the Canyons.
  assert.deepEqual(createWorld(11, { regions: world.regions.filter(({ id }) => id !== 'canyons') }).rocksIn(-REACH, -REACH, REACH, REACH), []);
});

test('what is drawn of a rock is closed, faces outward, and is what a car hits', () => {
  for (const form of Object.keys(FORMS)) for (const seed of [5, 611, 90210]) {
    const rock = { form, seed, ...form === 'gate' && { half: 14 } }, solids = solidsOf(rock);
    for (const detail of [1, 0]) {
      const { position: p, normal, shade, index } = rockMesh(rock, FLOOR, detail);
      assert.ok(p.every(Number.isFinite) && normal.every(Number.isFinite) && shade.every(v => v > 0 && v <= 1)); assert.ok(index.length / 3 < (detail ? 7000 : 1400), `${form}: ${index.length / 3} triangles`);
      let volume = 0, lowest = Infinity;
      for (let i = 0; i < index.length; i += 3) { const [a, b, c] = [index[i] * 3, index[i + 1] * 3, index[i + 2] * 3]; volume += (p[a] * (p[b + 1] * p[c + 2] - p[b + 2] * p[c + 1]) - p[a + 1] * (p[b] * p[c + 2] - p[b + 2] * p[c]) + p[a + 2] * (p[b] * p[c + 1] - p[b + 1] * p[c])) / 6; }
      for (let i = 1; i < p.length; i += 3) lowest = Math.min(lowest, p[i]);
      assert.ok(volume > 100, `${form} is inside out`); assert.ok(lowest < -4, 'rooted in the ground');
      if (!detail) continue;
      let furthest = 0;
      for (let i = 0; i < p.length; i += 3) if (p[i + 1] > .5) furthest = Math.max(furthest, Math.min(...solids.map(s => Math.hypot(Math.max(0, Math.hypot(p[i] - s.x, p[i + 2] - s.z) - s.r), Math.max(0, s.y - p[i + 1], p[i + 1] - s.y - s.h)))));
      assert.ok(furthest < 3.4, `${form}: its face is ${furthest.toFixed(1)} m from anything solid`);
    }
    if (TOWERS.includes(form)) continue;
    // Its opening is open: a car's height clear, right through the middle and most of the way to each leg.
    const { half, height } = openingOf(rock);
    for (let x = -half * .7; x <= half * .7; x += .5) assert.ok(solids.every(s => Math.hypot(x - s.x, s.z) > s.r + .93 || s.y > 3 || form === 'double' && Math.abs(x) > half * .4), `${form}: blocked ${x.toFixed(1)} m from its middle`);
    assert.ok(height > 8);
  }
});

test('a link to the Canyons starts inside them, on a road, and facing an arch where one is near', () => {
  let arches = 0; const seeds = [3, 11, 42];
  for (const seed of seeds) {
    const world = sharedWorld(seed), region = world.regions.find(({ id }) => id === 'canyons'), at = world.startIn(region);
    assert.equal(regionHere(world, at.x, at.z).id, 'canyons'); assert.ok(world.roadAt(at.x, at.z).d < 2 && Math.hypot(at.x, at.z) > region.startsBeyond * .45);
    arches += world.rocksIn(at.x - 300, at.z - 300, at.x + 300, at.z + 300).some(rock => ARCHES.includes(rock.form));
  }
  assert.ok(arches >= 2, `arches in sight of ${arches} of ${seeds.length} starts`);
});

test('a car drives under every gate in any lane, and no rock lets one through', () => {
  const gates = of('gate'); assert.ok(gates.length >= 3, `${gates.length} gates`);
  for (const gate of gates) for (const lane of [-.8, 0, .8]) {
    const solids = rockObstacles(world.rocksIn(gate.x - 150, gate.z - 150, gate.x + 150, gate.z + 150)), s = Math.sin(gate.heading), c = Math.cos(gate.heading), side = lane * (4 + world.roadAt(gate.x, gate.z).extra);
    const car = createVehicle(world, gate.x - s * 40 + c * side, gate.z - c * 40 - s * side, gate.heading); car.vx = s * 30; car.vz = c * 30;
    let knock = 0; for (let i = 0; i < 330; i++) { stepVehicle(car, { gas: true, up: true }, world, solids); knock = Math.max(knock, car.impact); }
    assert.ok((car.x - gate.x) * s + (car.z - gate.z) * c > 25 && knock < .25, `stopped under the gate at ${gate.x.toFixed()},${gate.z.toFixed()}: knock ${knock.toFixed(2)}`);
  }
  rocks.slice(0, 40).forEach((rock, i) => {
    const solids = rockObstacles([rock]), leg = solids.filter(o => o.y < rock.y + .5 && o.y + o.h > rock.y + 1.5)[0];
    assert.ok(leg, `${rock.form} isn't solid at the ground`);
    // (From ground near its foot: off a cliff beside it a car flies clean over the top.)
    const from = a => [leg.x + Math.sin(a) * (leg.r + 10), leg.z + Math.cos(a) * (leg.r + 10)];
    let a = i * 1.7, hit = false; for (let turn = 0; turn < 40 && world.surface(...from(a)) > leg.y + leg.h; turn++) a += 1.7;
    const car = createVehicle(world, ...from(a), a + Math.PI); car.vx = -Math.sin(a) * 25; car.vz = -Math.cos(a) * 25;
    for (let k = 0; k < 150; k++) { stepVehicle(car, { gas: true, up: true }, world, solids); hit ||= car.impact > 0; assert.ok(Math.hypot(car.x - leg.x, car.z - leg.z) > leg.r * .8, `inside a ${rock.form}`); }
    assert.ok(hit, `never met the ${rock.form} at ${rock.x.toFixed()},${rock.z.toFixed()}`);
  });
});

test('a plane fits through an arch, and a wing that strikes one is knocked back without breaking it', () => {
  const gate = of('gate')[0], solids = rockObstacles([gate]), s = Math.sin(gate.heading), c = Math.cos(gate.heading), broken = [];
  const plane = side => ({ ...createVehicle(world, gate.x + c * side, gate.z - s * side, gate.heading), y: gate.y + 5, flying: true, flightMode: true, flight: 1, qx: 0, qy: Math.sin(gate.heading / 2), qz: 0, qw: Math.cos(gate.heading / 2), vx: s * 50, vy: 0, vz: c * 50, airspeed: 50, impact: 0 });
  const sky = { ...world, breakProp: o => broken.push(o) };
  assert.equal(wingStrikes(plane(0), solids, sky), 0, 'through the middle');
  const clipped = plane(openingOf(gate).half - 2.5);
  assert.ok(wingStrikes(clipped, solids, sky) > 0, 'a wing in the leg'); assert.ok(clipped.airspeed < 45 && clipped.impact >= .3); assert.deepEqual(broken, []);
});

test('each tile gets its own rocks once, near and far, set on the ground it draws', () => {
  const terrain = createTerrain(world), size = CHUNK * 4, rock = rocks[3], x0 = Math.floor(rock.x / size) * size, z0 = Math.floor(rock.z / size) * size, far = world.rocksIn(x0, z0, x0 + size, z0 + size);
  const near = []; for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) near.push(...world.rocksIn(x0 + i * CHUNK, z0 + j * CHUNK, x0 + (i + 1) * CHUNK, z0 + (j + 1) * CHUNK));
  assert.deepEqual(near.map(({ id }) => id).sort(), far.map(({ id }) => id).sort());
  const close = buildRocks(far, terrain, x0, z0, true), away = buildRocks(far, terrain, x0, z0, false);
  // Both change over at one distance, measured from the same point, or a rock would blink out between them.
  const swaps = ({ swapAt, swapCenter }) => new Set([...swapAt].map((at, i) => `${at} ${swapCenter[i * 2]} ${swapCenter[i * 2 + 1]}`));
  assert.deepEqual(swaps(close), swaps(away)); assert.equal(swaps(close).size, far.length);
  assert.equal(close.groundDelta.length * 3, close.position.length); assert.equal(away.groundDeltas.length * 3, away.position.length * 2);
  assert.ok(away.index.length < close.index.length / 3); assert.equal(buildRocks([], terrain, 0, 0, true), null);
});
