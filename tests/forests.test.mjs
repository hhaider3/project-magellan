import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { CHUNK, createVehicle, createWorld, resolveObstacles, stepVehicle } from '../world.mjs';
import { REGIONS, regionCalled } from '../regions.mjs';
import { PROP_TYPES, VARIANT, breaksAt, farModelName, farShape } from '../prop-types.mjs';
import { HOLLOW, TUNNEL, gapTo, hollowSolids, tunnelSolids } from '../logs.mjs';
import { ROAD_HALF } from '../roads.mjs';
import { addNeonForest, assembleNatureLibrary, fieldPropPath, NATURE_FILES } from '../nature-models.mjs';
import { wingStrikes } from '../flight-motion.mjs';
import { createTreeBreakage } from '../tree-breakage.mjs';
import * as THREE from '../vendor/three.module.js';
import { loadFieldProps, cherry } from './field-props.mjs';
import { sharedWorld } from './worlds.mjs';

// The game's models, with synthwave's copies of the forests' own.
const library = addNeonForest(assembleNatureLibrary((await loadFieldProps(NATURE_FILES)).scene, cherry()));
const FORESTS = ['rainforest', 'sequoia'].map(id => regionCalled(id)), SEEDS = [3, 42];
// Everything that grows within `reach` chunks of where a drive in a region starts.
function propsOf(world, region, reach = 3) {
  const at = world.startIn(region), cx = Math.floor(at.x / CHUNK), cz = Math.floor(at.z / CHUNK), list = [];
  for (let dx = -reach; dx <= reach; dx++) for (let dz = -reach; dz <= reach; dz++) list.push(...world.props(cx + dx, cz + dz));
  return { at, list };
}
const tunnelLog = p => p.type === 'log' && p.solids;
const great = p => p.type === 'giant' || p.type === 'sequoia';
const drive = (world, x, z, heading, speed) => Object.assign(createVehicle(world, x, z, heading), { vx: Math.sin(heading) * speed, vz: Math.cos(heading) * speed });

test('both forests stand tall and thick, with their own trees, and no trunk is in a road or in another', () => {
  for (const region of FORESTS) for (const seed of SEEDS) {
    const world = sharedWorld(seed), { list } = propsOf(world, region), trees = list.filter(great);
    const own = trees.filter(p => world.regionAt(region.id, p.x, p.z) > .6);
    assert.ok(own.length > (region.id === 'rainforest' ? 300 : 120), `${own.length} great trees`);
    const kinds = new Set(own.map(p => `${p.type} ${p.variant}`)), wanted = region.plants.canopy.list.map(({ type, variant }) => `${type} ${variant}`);
    assert.ok(wanted.filter(kind => kinds.has(kind)).length >= 4, [...kinds].join());
    for (const p of trees) {
      assert.ok(world.roadAt(p.x, p.z).d > ROAD_HALF + 1 + p.r, `${p.id} stands ${world.roadAt(p.x, p.z).d - p.r} m from the road's line`);
      assert.ok(!world.waterAt(p.x, p.z));
      for (const q of list) if (q !== p && !tunnelLog(q) && q.type in PROP_TYPES && Math.floor(q.x / CHUNK) === Math.floor(p.x / CHUNK) && Math.floor(q.z / CHUNK) === Math.floor(p.z / CHUNK)) assert.ok(gapTo(q, p.x, p.z) > Math.max(p.r, q.r) * .9, `${p.id} and ${q.id}`);
    }
    // The sequoias tower over everything, and stand well apart.
    const sequoias = trees.filter(p => p.type === 'sequoia');
    if (region.id === 'sequoia') { assert.ok(sequoias.length > 8 && sequoias.every(p => p.h > 40 && p.r > 2.5)); for (const p of sequoias) for (const q of sequoias) assert.ok(p === q || Math.hypot(p.x - q.x, p.z - q.z) > 16); }
    else assert.equal(sequoias.length, 0);
  }
});

test('fallen trunks lie on the ground along their length, within their chunk, and stop a car anywhere along it', () => {
  let seen = 0;
  for (const region of FORESTS) for (const seed of SEEDS) {
    const world = sharedWorld(seed), { list } = propsOf(world, region);
    for (const log of list.filter(p => p.type === 'log' && !p.solids)) {
      seen++;
      const half = Math.hypot(log.bx - log.ax, log.bz - log.az) / 2;
      assert.ok(Math.abs(half - (PROP_TYPES.log.models[log.variant].long ?? PROP_TYPES.log.long) * log.size) < 1e-6);
      for (const [x, z] of [[log.ax, log.az], [log.bx, log.bz]]) {
        assert.ok(Math.abs(world.surface(x, z) - log.y) < log.r, `an end of ${log.id} hangs or is buried`);
        assert.equal(Math.floor(x / CHUNK), Math.floor(log.x / CHUNK)); assert.ok(world.roadAt(x, z).d > ROAD_HALF);
      }
      // Pushed onto it near one end, a car ends up beside it.
      const x = log.x + (log.bx - log.x) * .8, z = log.z + (log.bz - log.z) * .8, car = drive(world, x + .1, z, log.turn + Math.PI / 2, 5);
      resolveObstacles(car, [log], world);
      assert.ok(gapTo(log, car.x, car.z) > log.r + .9);
    }
  }
  assert.ok(seen > 40, `${seen} logs`);
});

test('a road runs clean through a tunnel log, and nowhere else through it', () => {
  let logs = 0;
  // (Seed 3's nearest grove has no road straight enough for one.)
  for (const seed of [7, 42, 11]) {
    const world = sharedWorld(seed), { list } = propsOf(world, regionCalled('sequoia'), 9), found = list.filter(tunnelLog);
    logs += found.length;
    for (const log of found) {
      const heading = log.turn - Math.PI / 2, s = Math.sin(heading), c = Math.cos(heading), road = world.roadAt(log.x, log.z);
      assert.ok(road.d < 2 && !road.bridge); assert.equal(log.variant, VARIANT.log.tunnel);
      // Straight through, a metre and a half either side of the middle too, nothing touches the car.
      for (const aside of [-2.5, 0, 2.5]) for (let along = -12; along <= 12; along += .5) {
        const x = log.x + s * along + c * aside, z = log.z + c * along - s * aside, car = drive(world, x, z, heading, 20);
        car.y = log.y; resolveObstacles(car, [log], world);
        assert.ok(car.x === x && car.z === z, `${log.id} stops a car ${aside} m aside, ${along} m along`);
      }
      // Beside the way through, and over it, it is solid.
      for (const [aside, up] of [[8, 0], [-12, 0], [18, 0], [0, 6]]) { const car = drive(world, log.x + c * aside, log.z - s * aside, heading, 20); car.y = log.y + up; const { x, z } = car; resolveObstacles(car, [log], world); assert.ok(Math.hypot(car.x - x, car.z - z) > .5, `${log.id} lets a car in ${aside} m aside, ${up} m up`); }
      for (const other of found) assert.ok(other === log || Math.hypot(other.x - log.x, other.z - log.z) > 200);
      // Nothing grows inside it.
      for (const p of list) if (p !== log && p.type in PROP_TYPES) assert.ok(gapTo(log, p.x, p.z) > log.r, `${p.id} in ${log.id}`);
    }
    // A link to the region starts up the road from one.
    const at = world.startIn(regionCalled('sequoia')), near = Math.min(...found.map(p => Math.hypot(p.x - at.x, p.z - at.z)));
    assert.ok(near < 100, `the nearest is ${Math.round(near)} m from the start`);
  }
  assert.ok(logs >= 6, `${logs} tunnel logs`);
  assert.equal(tunnelSolids({ id: 'a', x: 0, y: 0, z: 0, turn: 0, size: 1 }).length, 7);
});

test('every vehicle smashes through a fallen log at speed and is stopped by it at a crawl, and a standing tree never breaks', () => {
  const met = new Set();
  for (const seed of SEEDS) {
    const world = sharedWorld(seed), props = FORESTS.flatMap(region => propsOf(world, region, 2).list);
    for (const variant of Object.values(VARIANT.log)) for (const log of props.filter(p => p.type === 'log' && p.variant === variant).slice(0, 4)) for (const kind of ['atlas', 'roadster', 'lightcycle']) for (const fast of [true, false]) {
      // Square on, a car's length short of it (of one side of a tunnel log).
      const speed = breaksAt(log) + (fast ? 3 : -3), heading = log.turn + Math.PI / 2, s = Math.sin(heading), c = Math.cos(heading), along = log.solids ? 12 : 0, off = log.r + 3;
      const car = Object.assign(createVehicle(world, log.x - c * along - s * off, log.z + s * along - c * off, heading, kind), { vx: s * speed, vz: c * speed, y: log.y }), past = () => (car.x - log.x) * s + (car.z - log.z) * c;
      for (let i = 0; i < 120 && past() < off; i++) { car.x += car.vx / 60; car.z += car.vz / 60; resolveObstacles(car, [log], world); }
      const events = world.drainBreakEvents(), broken = world.brokenProps.has(log.id); world.brokenProps.clear();
      assert.equal(broken, fast, `${kind} at ${speed} m/s, ${log.id}`); assert.equal(past() >= off, fast);
      // One break, of the log itself: the game takes all of it away.
      assert.deepEqual(events.map(({ id, type }) => [id, type]), fast ? [[log.id, 'log']] : []);
      if (fast) { assert.ok(car.smashed === 1 && Math.hypot(car.vx, car.vz) > speed * .8); assert.ok(gapTo(log, events[0].hitX, events[0].hitZ) < log.r + 1); }
      met.add(variant);
    }
    // The hollow sequoias' walls, and every other great tree, stay up.
    for (const tree of props.filter(great).slice(0, 40)) {
      const car = drive(world, tree.x - Math.cos(tree.turn) * 2.8, tree.z + Math.sin(tree.turn) * 2.8, tree.turn + Math.PI / 2, 120);
      car.y = tree.y; resolveObstacles(car, [tree], world); assert.ok(!world.brokenProps.size, tree.id);
    }
  }
  assert.equal(met.size, 3);
});

test('a plane\'s wing breaks a fallen log anywhere along it, and flies clear through the way in a tunnel log', () => {
  const world = sharedWorld(42), logs = FORESTS.flatMap(region => propsOf(world, region, 2).list).filter(p => p.type === 'log');
  const plane = (log, along, up, over = 0) => {
    const heading = log.turn + Math.PI / 2, s = Math.sin(heading), c = Math.cos(heading), half = heading / 2;
    // (along: how far along the log, from its middle; over: how far past it.)
    return Object.assign(createVehicle(world, log.x - c * along + s * over, log.z + s * along + c * over, heading), { flight: 1, flying: true, flightMode: true, airspeed: 45, vx: s * 45, vy: 0, vz: c * 45, y: log.y + up, qx: 0, qy: Math.sin(half), qz: 0, qw: Math.cos(half) });
  };
  for (const variant of Object.values(VARIANT.log)) {
    const log = logs.find(p => p.variant === variant), half = Math.hypot(log.bx - log.ax, log.bz - log.az) / 2;
    for (const end of [-1, 1]) {
      // Past the end of the log, with one wing across it halfway up.
      const car = plane(log, end * (half + 1.5), log.h / 2 - 1.2), strikes = wingStrikes(car, [log], world), [event] = world.drainBreakEvents();
      assert.equal(strikes, 1); assert.equal(event?.id, log.id); assert.ok(gapTo(log, event.hitX, event.hitZ) < log.r + .1);
      assert.equal(wingStrikes(car, [log], world), 0, 'once broken, it is gone'); world.brokenProps.clear();
    }
    assert.equal(wingStrikes(plane(log, 0, log.h + 3), [log], world), 0, 'over it');
    if (log.solids) for (let over = -8; over <= 8; over++) assert.equal(wingStrikes(plane(log, 0, .6, over), [log], world), 0, `${over} m through the way`);
  }
});

test('a log comes apart in closed lengths of itself, open where it was hit', () => {
  const ground = { surface: () => -9 }, volume = (geometry, { x, y, z }) => {
    const p = geometry.attributes.position, [a, b, c] = [0, 1, 2].map(() => new THREE.Vector3()); let sum = 0;
    for (let i = 0; i < p.count; i += 3) { [a, b, c].forEach((v, k) => { v.fromBufferAttribute(p, i + k); v.x += x; v.y += y; v.z += z; }); sum += a.dot(b.cross(c)) / 6; }
    return sum;
  };
  for (const [as, variant] of Object.entries(VARIANT.log)) {
    const whole = library.variants.log[variant].geometry, { fragments } = library.treeSources.find(source => source.type === 'log' && source.variant === variant);
    assert.equal(fragments.length, as === 'nurse' ? 6 : 12);
    // (A cut face left open, or facing inward, would change how much they hold.)
    const held = fragments.reduce((sum, { geometry, center }) => sum + volume(geometry, center), 0), before = volume(whole, new THREE.Vector3());
    assert.ok(Math.abs(held - before) < before * .002, `${as}: ${held} m³ of ${before}`);
    const scene = new THREE.Scene(), effect = createTreeBreakage(scene, library.treeSources), shown = () => scene.children.filter(mesh => mesh.count);
    effect.burst({ type: 'log', variant, x: 0, y: .08, z: 0, turn: 0, size: 1, vx: 40, vz: 0, hitX: -2, hitZ: 12 * (as === 'tunnel') });
    effect.update(0, ground); scene.updateMatrixWorld(true);
    assert.equal(shown().length, fragments.length, 'its own pieces, and none of a tree');
    const box = new THREE.Box3().setFromObject(scene), { min, max } = whole.boundingBox;
    assert.ok(box.min.distanceTo(min) < .01 && box.max.distanceTo(max) < .01, `${as} starts where it lay`);
    // The length of a great one that was hit is gone at once; a small one's all tumble.
    effect.update(.15, ground);
    assert.ok(as === 'nurse' ? shown().length === 6 : shown().length < 12 && shown().length >= 8, `${as}: ${shown().length} left`);
    effect.update(3, ground); assert.equal(shown().length, 0);
  }
  assert.equal(library.treeSources.filter(({ type }) => type === 'log').length, 6, 'and so do the synthwave copies');
});

test('every vehicle drives through the hollow of an ancient sequoia, both ways, and only there', () => {
  let trees = 0;
  for (const seed of SEEDS) {
    const world = sharedWorld(seed), { list } = propsOf(world, regionCalled('sequoia'), 2);
    for (const tree of list.filter(p => p.type === 'sequoia' && p.variant === VARIANT.sequoia.ancient).slice(0, 6)) {
      trees++;
      const near = list.filter(p => Math.hypot(p.x - tree.x, p.z - tree.z) < 40);
      for (const kind of ['atlas', 'roadster', 'lightcycle']) for (const heading of [tree.turn, tree.turn + Math.PI]) {
        const s = Math.sin(heading), c = Math.cos(heading), car = createVehicle(world, tree.x - s * 10, tree.z - c * 10, heading, kind), past = () => (car.x - tree.x) * s + (car.z - tree.z) * c;
        Object.assign(car, { vx: s * 15, vz: c * 15, speed: 15 });
        for (let i = 0; i < 400 && past() < 8; i++) stepVehicle(car, { up: true }, world, near);
        assert.ok(past() >= 8, `${kind} stops ${past()} m from the middle of ${tree.id}`);
      }
      // The wood beside the way through, and the trunk above it, are solid.
      const s = Math.sin(tree.turn), c = Math.cos(tree.turn), at = (aside, up) => Object.assign(drive(world, tree.x + c * aside, tree.z - s * aside, tree.turn, 0), { y: tree.y + up });
      for (const [aside, up] of [[2.8, 0], [-2.8, 0], [0, 20]]) { const car = at(aside * tree.size, up), { x, z } = car; resolveObstacles(car, [tree], world); assert.ok(Math.hypot(car.x - x, car.z - z) > .3, `${tree.id} lets a car stand ${aside} m aside, ${up} m up`); }
      // A jump inside stops beneath the roof, and stays inside.
      const car = at(0, HOLLOW.roof * tree.size - 1.8), { x, z } = car; car.vy = 6; resolveObstacles(car, [tree], world);
      assert.ok(car.x === x && car.z === z && car.vy <= 0 && car.y < tree.y + HOLLOW.roof * tree.size - 2);
    }
  }
  assert.ok(trees >= 4, `${trees} ancient sequoias`);
  assert.equal(hollowSolids({ id: 'a', x: 0, y: 0, z: 0, turn: 0, size: 1, h: 56, r: 3.5 }).length, 3);
});

test('no car brings down a great tree, and its trunk narrows for what flies past it', () => {
  const world = createWorld(5), variant = VARIANT.sequoia.giant;
  const tree = { id: 't', type: 'sequoia', variant, x: 0, z: 0, y: world.surface(0, 0), size: 1, r: 3.5, h: 64 };
  const car = drive(world, 0, -4, 0, 40); car.y = tree.y;
  resolveObstacles(car, [tree], world);
  assert.equal(world.brokenProps.size, 0); assert.ok(Math.hypot(car.x, car.z) > 4.4 && car.vz < 1);
  const past = drive(world, 0, -3.6, 0, 40); past.y = tree.y + 45; const { z } = past; resolveObstacles(past, [tree], world);
  assert.equal(past.z, z, 'clear of the trunk 45 m up');
});

test('every great tree has a far model of the same height that is far lighter, and neon ones for synth mode', async () => {
  for (const type of ['giant', 'sequoia', 'log']) PROP_TYPES[type].models.forEach(({ name, height, long }, variant) => {
    const { geometry, standin } = library.variants[type][variant], count = g => g.attributes.position.count / 3;
    geometry.computeBoundingBox();
    if (farShape(type, variant) !== 'own') { assert.equal(standin, undefined); return; }
    standin.computeBoundingBox();
    assert.ok(count(standin) < count(geometry) / 6, `${farModelName(name)}: ${count(standin)} of ${count(geometry)}`);
    const [near, far] = [geometry, standin].map(({ boundingBox: b }) => [b.max.y, b.max.x - b.min.x, b.max.z - b.min.z]);
    // (A log's far model does without the splinters its torn roots end in.)
    assert.ok(Math.abs(near[0] - far[0]) < near[0] * (type === 'log' ? .1 : .06), `${name}: ${near[0]} and ${far[0]} m tall`);
    for (const k of [1, 2]) assert.ok(Math.abs(near[k] - far[k]) < near[k] * .3, `${name}: ${near[k]} and ${far[k]} m across`);
    if (type !== 'log') assert.ok(Math.abs(near[0] - (height ?? PROP_TYPES[type].height)) < 1.5, `${name} is ${near[0]} m tall`);
    if (long) assert.ok(Math.abs(near[2] / 2 - long) < 1.5, `${name} is ${near[2]} m long`);
  });
  for (const type of ['giant', 'sequoia', 'log', 'stump', 'fern']) PROP_TYPES[type].models.forEach((_, variant) => {
    const lit = library.variants[type][library.variantFor({ type, variant, x: 0, z: 0 }, true)], colour = lit.geometry.attributes.color.array;
    assert.ok(lit.glow && lit.geometry.attributes.position === library.variants[type][variant].geometry.attributes.position, 'the same shape');
    assert.ok(colour.some(v => v > .6) && colour.filter(v => v < .1).length > colour.length / 3, `${type} ${variant} glows here and there`);
  });
  // So is the ancient sequoia's hollow: looking along it, nothing crosses where a car goes.
  const trunk = library.variants.sequoia[VARIANT.sequoia.ancient].geometry.attributes.position;
  for (let x = -HOLLOW.half + .08; x < HOLLOW.half; x += .3) for (let y = .4; y < 5.6; y += .4) {
    if (y > 2.2 && Math.abs(x) > 1.1 || y > 3.2 && Math.abs(x) > .6) continue;
    for (let i = 0; i < trunk.count; i += 3) {
      const [a, b, c] = [0, 1, 2].map(k => { const p = i + k, q = i + (k + 1) % 3; return (trunk.getX(q) - trunk.getX(p)) * (y - trunk.getY(p)) - (trunk.getY(q) - trunk.getY(p)) * (x - trunk.getX(p)); });
      assert.ok(!(a > 0 && b > 0 && c > 0 || a < 0 && b < 0 && c < 0), `wood across the hollow at ${x.toFixed(1)}, ${y.toFixed(1)}`);
    }
  }
  // The way through the tunnel log is open.
  const tunnel = library.variants.log[VARIANT.log.tunnel].geometry.attributes.position;
  for (let i = 0; i < tunnel.count; i++) assert.ok(!(Math.abs(tunnel.getZ(i)) < TUNNEL.half - .15 && tunnel.getY(i) < TUNNEL.roof - .1), 'something hangs in the way');
});

test('each forest file is packed and where the game looks for it', async () => {
  for (const [folder, name] of NATURE_FILES) assert.ok((await readFile(new URL(`../${fieldPropPath(folder, name)}`, import.meta.url))).length > 500, name);
  assert.ok(REGIONS.findIndex(({ id }) => id === 'rainforest') < REGIONS.findIndex(({ id }) => id === 'highlands'));
});
