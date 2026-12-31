import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from '../vendor/three.module.js';
import { CHUNK, GRID } from '../world.mjs';
import { REGIONS } from '../regions.mjs';
import { createTerrain } from '../terrain.mjs';
import { gapTo } from '../logs.mjs';
import { qualityLevels } from '../quality.mjs';
import { buildUndergrowth, STRIDE, PATCHES, PATCH } from '../undergrowth-data.mjs';
import { KINDS, KIND, buildShape } from '../undergrowth-models.mjs';
import { createUndergrowth } from '../undergrowth.mjs';
import { sharedWorld } from './worlds.mjs';

const world = sharedWorld(42), terrain = createTerrain(world), floors = Object.fromEntries(qualityLevels(false).map(({ name, floor }) => [name, floor]));
const groundOf = (cx, cz) => terrain.build(cx * CHUNK, cz * CHUNK, CHUNK, GRID);
// The nine chunks round where a drive in each forest starts, and the middle of
// them, from where all that is ever drawn lies within them.
const forests = Object.fromEntries(REGIONS.filter(({ undergrowth }) => undergrowth).map(region => {
  const start = world.startIn(region), mx = Math.floor(start.x / CHUNK), mz = Math.floor(start.z / CHUNK), at = { x: (mx + .5) * CHUNK, z: (mz + .5) * CHUNK }, chunks = [];
  for (let cx = mx - 1; cx <= mx + 1; cx++) for (let cz = mz - 1; cz <= mz + 1; cz++) {
    const ground = groundOf(cx, cz), props = world.props(cx, cz);
    chunks.push({ cx, cz, ground, props, data: buildUndergrowth(world, cx, cz, ground, props) });
  }
  return [region.undergrowth, { at, chunks }];
}));
// Every plant of a chunk: its kind, patch and numbers.
function* plantsOf({ plants, starts }) {
  for (let pile = 0; pile < starts.length - 1; pile++) for (let n = starts[pile]; n < starts[pile + 1]; n++) {
    const [x, y, z, size, turn, rank, slope, color] = plants.subarray(n * STRIDE, (n + 1) * STRIDE);
    yield { kind: KINDS[Math.floor(pile / PATCHES ** 2)].name, patch: pile % PATCHES ** 2, x, y, z, size, turn, rank, slope, color };
  }
}

test('each forest has its own floor, the same every time, clear of roads, water and trunks', () => {
  const grown = {};
  for (const [floor, { chunks }] of Object.entries(forests)) {
    const kinds = grown[floor] = new Set();
    for (const { cx, cz, ground, props, data } of chunks.filter((_, i) => i % 2 === 0)) {
      if (!data) continue;
      assert.deepEqual(buildUndergrowth(world, cx, cz, ground, props), data);
      assert.ok(Object.values(data).every(array => ArrayBuffer.isView(array) && !(array instanceof DataView)), 'all of it can be handed over by the worker');
      assert.equal(data.starts.at(-1) * STRIDE, data.plants.length); assert.ok(data.plants.every(Number.isFinite));
      for (const { kind, patch, x, y, z, size, rank } of plantsOf(data)) {
        kinds.add(kind);
        const px = x + cx * CHUNK, pz = z + cz * CHUNK;
        assert.equal(Math.floor(z / PATCH) * PATCHES + Math.floor(x / PATCH), patch);
        assert.ok(Math.abs(y + .02 - world.groundSurface(px, pz)) < 1e-3 && rank >= 0 && rank <= 1 && size > .4 && size < 1.6);
        assert.ok(world.roadAt(px, pz).d >= 6.499, `${kind} ${world.roadAt(px, pz).d} m from a road`);
        assert.ok(!world.waterAt(px, pz) && !world.iceAt(px, pz) && !world.reserved(px, pz));
        for (const p of props) if (p.r) assert.ok(gapTo(p, px, pz) >= p.r + .29, `${kind} in a ${p.type}`);
      }
    }
  }
  assert.ok(['fern', 'sorrel', 'moss', 'twigs', 'mushroom', 'seedling'].every(kind => grown.rainforest.has(kind)));
  assert.ok(['bracken', 'lupine', 'cones', 'bark', 'duff', 'seedling'].every(kind => grown.sequoia.has(kind)));
  assert.ok(!grown.rainforest.has('bracken') && !grown.sequoia.has('fern'));
});

test('nothing grows outside the forests, in water, on steep ground or above the trees', () => {
  const { cx, cz, ground, data } = forests.rainforest.chunks.find(({ data }) => data?.plants.length > 20000);
  const on = (ground, changes = {}) => buildUndergrowth({ ...world, ...changes }, cx, cz, ground);
  assert.ok(on(ground).plants.length >= data.plants.length);
  assert.equal(on(ground, { regionAt: () => 0 }), null); assert.equal(on(ground, { regions: REGIONS.filter(({ undergrowth }) => !undergrowth) }), null);
  assert.equal(on(ground, { waterAt: () => ({ depth: 1 }), lakeAt: () => ({}) }), null);
  const shaped = height => { const position = ground.position.slice(); for (let i = 0; i < position.length; i += 3) position[i + 1] = height(position[i]); return { ...ground, position }; };
  assert.equal(on(shaped(x => x * .62)), null); assert.equal(on(shaped(() => 200)), null);
  // It thins out toward the forest's edge.
  assert.ok(on(ground, { regionAt: () => .35 }).plants.length < on(ground, { regionAt: () => 1 }).plants.length * .6);
});

// The floor round a point, as the game draws it.
function drawn(system, center, { chunks }, x, z) {
  center.value.set(x, z);
  for (const chunk of chunks) system.update(chunk.object, chunk.cx, chunk.cz, x, z);
  system.animate(0, x, world.surface(x, z), z);
  return system.triangles;
}
function floorIn(forest, quality) {
  const center = { value: new THREE.Vector2() }, system = createUndergrowth(center, quality), chunks = forest.chunks.map(({ cx, cz, data }) => ({ cx, cz, object: system.build(data) }));
  return { center, system, at: (x, z) => drawn(system, center, { chunks }, x, z), chunks };
}

test('its cost stays within bounds at every quality', () => {
  const most = { low: 60000, medium: 110000, 'medium+': 220000, high: 280000 };
  for (const [name, forest] of Object.entries(forests)) {
    const { system, at } = floorIn(forest, floors.high), counts = {};
    for (const [level, quality] of Object.entries(floors)) {
      system.setQuality(quality); counts[level] = at(forest.at.x, forest.at.z);
      assert.ok(counts[level] > 0 && counts[level] <= most[level], `${counts[level]} triangles on ${level} in the ${name}`);
      assert.ok(system.draws <= 14, `${system.draws} draws`);
    }
    assert.ok(counts.low < counts.medium * .6 && counts.medium < counts['medium+'] * .6, 'the cheaper presets really are');
  }
});

test('a chunk built when none is drawn shows its floor once the quality is turned up', () => {
  const forest = forests.rainforest, { system, at, chunks } = floorIn(forest, { density: 0, range: 40, fade: 18, simple: true }), { x, z } = forest.at;
  assert.ok(chunks.some(({ object }) => object)); assert.equal(system.build(null), null);
  assert.equal(at(x, z), 0); assert.equal(system.draws, 0);
  system.setQuality(floors.high); const all = at(x, z);
  assert.ok(all > 50000); assert.equal(at(x + 1, z), all, 'not gathered again for a metre');
  system.setQuality({ ...floors.high, density: 0 }); assert.equal(at(x, z), 0);
  system.setQuality(floors.high); assert.ok(at(x, z) === all && at(x + 4000, z) === 0, 'none is left behind');
  for (const { object } of chunks) system.dispose(object);
  assert.equal(at(x, z), 0);
});

test('chunks may go while nothing is animated, as in the synthwave world', () => {
  const forest = forests.rainforest, { system, at, chunks } = floorIn(forest, floors.high), { x, z } = forest.at, all = at(x, z);
  for (let frame = 0; frame < 3; frame++) for (const { object, cx, cz } of chunks) system.update(object, cx, cz, x, z);
  for (const { object } of chunks) system.dispose(object);
  system.animate(0, x, world.surface(x, z), z); assert.equal(system.triangles, 0);
  for (const chunk of chunks) chunk.object = system.build(forest.chunks.find(({ cx, cz }) => cx === chunk.cx && cz === chunk.cz).data);
  assert.equal(at(x, z), all, 'and come back as they were');
});

// A shape's area and how far it reaches, as it is or as it settles with distance.
function measure({ index, position }) {
  const p = [0, 1, 2].map(() => new THREE.Vector3()), box = new THREE.Box3().makeEmpty(), cross = new THREE.Vector3();
  let area = 0;
  for (let i = 0; i < index.length; i += 3) {
    p.forEach((v, k) => v.fromArray(position, index[i + k] * 3));
    const size = cross.crossVectors(p[1].sub(p[0]), p[2].sub(p[0])).length() / 2;
    if (size > 1e-7) { area += size; for (const k of [0, 1, 2]) box.expandByPoint(cross.fromArray(position, index[i + k] * 3)); }
  }
  return { area, box: [...box.min.toArray(), ...box.max.toArray()] };
}
test('every shape settles into exactly the cheaper one that takes its place', () => {
  for (const { name, levels, reach } of KINDS) for (let level = 0; level < levels; level++) {
    const shape = buildShape(name, level), corners = shape.position.length / 3;
    assert.ok(corners < 65536 && shape.index.every(i => i < corners) && [...shape.position, ...shape.settled].every(Number.isFinite) && reach <= 1);
    if (level === levels - 1) continue;
    const next = buildShape(name, level + 1), a = measure({ index: shape.index, position: shape.settled }), b = measure(next);
    assert.ok(next.index.length <= shape.index.length * .55, `${name} ${level + 1} is less than half the work`);
    // (A lupine's spikes keep a base that only shows from below.)
    assert.ok(Math.abs(a.area - b.area) < b.area * (name === 'lupine' ? .06 : .002), `${name} ${level}: ${a.area} against ${b.area}`);
    a.box.forEach((v, i) => assert.ok(Math.abs(v - b.box[i]) < 1e-3, `${name} ${level} ends elsewhere`));
  }
  assert.equal(Object.keys(KIND).length, KINDS.length);
});
