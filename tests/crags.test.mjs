import test from 'node:test';
import assert from 'node:assert/strict';
import { CHUNK, GRID } from '../world.mjs';
import { createTerrain, FAR_GRID } from '../terrain.mjs';
import { FAR_SIZE } from '../streaming-layout.mjs';
import { presence, regionsOf } from '../regions.mjs';
import { CRAG_TEXELS, cragTexels } from '../crags.mjs';
import { sharedWorld } from './worlds.mjs';

const n = CRAG_TEXELS, texels = cragTexels(), at = (i, j, k) => texels[((j + n) % n * n + (i + n) % n) * 4 + k];

test('the square of broken rock repeats without a seam, the same every time', () => {
  assert.equal(texels.length, n * n * 4); assert.deepEqual(cragTexels(), texels);
  // Across its edges it changes no more than it does across any other line.
  for (let k = 0; k < 4; k++) {
    const stepAcross = i => { let sum = 0; for (let j = 0; j < n; j++) sum += Math.abs(at(i, j, k) - at(i - 1, j, k)); return sum / n; }, stepUp = j => { let sum = 0; for (let i = 0; i < n; i++) sum += Math.abs(at(i, j, k) - at(i, j - 1, k)); return sum / n; };
    for (const step of [stepAcross, stepUp]) { const inside = Array.from({ length: n - 1 }, (_, i) => step(i + 1)); assert.ok(step(0) <= Math.max(...inside), `channel ${k}: ${step(0)} at the edge, at most ${Math.max(...inside)} inside`); }
  }
});

test('broken rock is rugged up close and averages to plain, level stone from afar', () => {
  // (So distant mountains keep the colour and light the land gives them.)
  for (let k = 0; k < 4; k++) {
    let sum = 0, square = 0;
    for (let i = k; i < texels.length; i += 4) { sum += texels[i]; square += texels[i] ** 2; }
    const mean = sum / n / n, spread = Math.sqrt(square / n / n - mean ** 2);
    assert.ok(Math.abs(mean - 127.5) < 3, `channel ${k} averages ${mean}`); assert.ok(spread > 15, `channel ${k} varies by only ${spread}`);
  }
});

test('mountains are broken into crags, and sandstone country keeps its level layers, the same in every tier', () => {
  const world = sharedWorld(3), sandy = sharedWorld(100003), terrain = createTerrain(world);
  const cragsOf = ({ beds }) => beds.filter((_, i) => i % 4 === 3);
  const chunkAt = (from, x, z) => cragsOf(createTerrain(from).build(Math.floor(x / CHUNK) * CHUNK, Math.floor(z / CHUNK) * CHUNK, CHUNK, GRID));
  assert.ok(world.mountainAt(-3220, -700) > .9 && Math.min(...chunkAt(world, -3220, -700)) > 250, 'a granite mountain');
  const desert = regionsOf(sandy).find(({ id }) => id === 'desert'), dunes = sandy.startIn(desert);
  assert.ok(presence(sandy, desert, dunes.x, dunes.z, sandy.height(dunes.x, dunes.z)) > .9 && Math.max(...chunkAt(sandy, dunes.x, dunes.z)) < 128, 'the Sandlands');
  // A far tile says what the near chunks in it do, so nothing changes as one gives way to the other.
  const x0 = Math.floor(-3220 / FAR_SIZE) * FAR_SIZE, z0 = Math.floor(-700 / FAR_SIZE) * FAR_SIZE, far = cragsOf(terrain.build(x0, z0, FAR_SIZE, FAR_GRID)), near = cragsOf(terrain.build(x0, z0, CHUNK, GRID));
  const side = FAR_SIZE / FAR_GRID + 1, nearSide = CHUNK / GRID + 1, skip = FAR_GRID / GRID;
  for (let j = 0; j * FAR_GRID <= CHUNK; j++) for (let i = 0; i * FAR_GRID <= CHUNK; i++) assert.ok(Math.abs(far[j * side + i] - near[j * skip * nearSide + i * skip]) < 12);
});
