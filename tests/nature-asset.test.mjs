import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { readFile } from 'node:fs/promises';
import { assembleNatureLibrary, NATURE_FILES } from '../nature-models.mjs';
import { ATLAS, atlasColor } from '../scenery-materials.mjs';
import { SHEET } from '../undergrowth-models.mjs';
import { createTreeBreakage } from '../tree-breakage.mjs';
import { cloneOwnedGeometry } from '../scenery.mjs';
import { VARIANT } from '../prop-types.mjs';
import { loadFieldProps, cherry } from './field-props.mjs';

const { scene, files } = await loadFieldProps(NATURE_FILES);
const library = assembleNatureLibrary(scene, cherry());

// The forests' own kinds, and what they add to the others (forests.test.mjs has
// more on them): how tall each stands and how many triangles it may have.
const FOREST = {
  tree: { vine: [4.6, 800], sapling: [5.5, 650] }, boulder: { mossy: [1.7, 750] }, fern: { sword: [.9, 250], manzanita: [1, 350] }, stump: { mossy: [3, 950], sequoia: [4.2, 2100] },
  giant: { spruce: [31, 1900], fir: [35, 1900], cedar: [27, 1900], hemlock: [25, 1900], maple: [14.6, 1900], snag: [12, 450], redwood: [27, 1900], whitefir: [26, 1900], sugarpine: [32.9, 1900] },
  sequoia: { giant: [64, 4200], ancient: [56, 4200] }, log: { nurse: [2, 1300], sequoia: [5.7, 900], tunnel: [10.3, 1850] },
};
const forestModel = (kind, variant) => Object.entries(FOREST[kind] ?? {}).find(([as]) => VARIANT[kind][as] === variant)?.[1];

test('Blender scenery contains colored, correctly scaled assets with bounded geometry', () => {
  // One small file a model, self-contained and without textures: they share the
  // pictures in assets/nature/scenery (the cherry is sakura-model.mjs's).
  for (const { path, json } of files) {
    assert.ok(json.asset.generator.includes('Blender'), path);
    assert.ok(json.buffers.every(b => !b.uri), path); assert.equal(json.images?.length ?? 0, 0, path);
  }
  assert.ok(files.reduce((sum, file) => sum + file.bytes.length, 0) < 1950 * 1024);
  // (Forty models, and three stones again in other colours: the Canyons' red
  // shale, and the rainforest's mossy rock and crag.)
  assert.equal(library.stats.length, 43);
  const counts = { tree: 8, cactus: 2, rock: 4, boulder: 3, bush: 3, outcrop: 4, scree: 1, giant: 9, sequoia: 2, log: 3, stump: 2, fern: 2 };
  for (const [kind, variants] of Object.entries(library.variants)) {
    assert.equal(variants.length, counts[kind], kind);
    for (const [variant, { geometry, material }] of variants.entries()) {
      if (kind === 'tree' && variant === 5) continue; // the cherry, textured: sakura-model.test.mjs
      const triangles = geometry.index.count / 3;
      assert.equal(material.vertexColors, true); assert.equal(material.transparent, false);
      const { position, normal, color } = geometry.attributes;
      assert.equal(position.count, color.count); assert.equal(normal.count, position.count);
      const forest = forestModel(kind, variant);
      if (forest) {
        const { min, max } = geometry.boundingBox, [height, most] = forest;
        assert.ok(triangles < most, `${kind} ${variant}: ${triangles} triangles`);
        assert.ok(Math.abs(max.y - height) < height * .03 + .05, `${kind} ${variant} stands ${max.y} m`);
        // The great ones run into the ground, to stand on a slope.
        assert.ok(min.y > (kind === 'sequoia' ? -3.6 : -1.3) && min.y <= .05, `${kind} ${variant} starts at ${min.y} m`);
      }
      if (!forest) assert.ok(triangles < ({ tree: 1400, cactus: 1600, outcrop: 2000, boulder: 700 }[kind] ?? 350), `${kind} ${variant}: ${triangles} triangles`);
      for (const attribute of [position, normal, color]) assert.ok([...attribute.array].every(Number.isFinite));
      assert.ok([...color.array].every(c => c >= 0 && c <= 1));
      assert.ok(new Set(color.array).size > 6, 'authored color variation survives glTF export');
      if (forest) continue;
      const size = geometry.boundingBox.getSize(new THREE.Vector3());
      // Outcrops run a metre or more into the ground so they sit into slopes.
      if (kind === 'outcrop') assert.ok(geometry.boundingBox.min.y < -.8 && geometry.boundingBox.min.y > -2.5, 'outcrops are rooted in the ground');
      else assert.ok(geometry.boundingBox.min.y > -.3 && geometry.boundingBox.min.y <= .05, `${kind} ${variant}: origin sits at ground level (boulders bed in a little)`);
      assert.ok(size.x < (kind === 'tree' ? 4.3 : kind === 'outcrop' || kind === 'scree' ? 8 : 3.1));
      // Tall pines (alpine, windswept, snow), the stunted treeline pine, the dead snag.
      if (kind === 'tree') assert.ok(variant === 3 ? size.y > 3 && size.y < 3.8 : variant === 4 ? size.y > 5 && size.y < 6.6 : size.y > 6.6 && size.y < 7.1, `tree ${variant}: ${size.y}`);
      if (kind === 'cactus') assert.ok(size.y > 3.8 && size.y < 4.8);
      if (kind === 'rock') assert.ok(size.y < .8);
      if (kind === 'boulder') assert.ok(size.y > 1.5 && size.y < 2.1);
    }
  }
});

test('the pictures the models share are where the models and the game look for them', async () => {
  // The same places and average colours in the file the two Blender scripts share.
  const { size, mean, sprays, strips } = JSON.parse(await readFile(new URL('../assets/nature/scenery/atlas.json', import.meta.url), 'utf8'));
  assert.deepEqual(ATLAS, { size, mean, sprays: Object.fromEntries(Object.entries(sprays).map(([name, { full, ...spray }]) => [name, spray])), strips: Object.fromEntries(Object.entries(strips).map(([name, { y, h }]) => [name, { y, h }])) });
  assert.equal(atlasColor(.1, .1), ATLAS.sprays.needles.color); assert.deepEqual(atlasColor(.5, .9), [mean, mean, mean]);
  // Every leaf lies on one spray, and every piece of bark on one strip of it.
  for (const [kind, variants] of Object.entries(library.variants)) for (const [variant, { geometry, standin, material }] of variants.entries()) {
    if (material !== library.material) continue;
    for (const { index, attributes: { uv } } of [geometry, standin].filter(Boolean)) for (let i = 0; i < index.count; i += 3) {
      const at = [0, 1, 2].map(k => [uv.getX(index.getX(i + k)) * size, uv.getY(index.getX(i + k)) * size]);
      const on = ({ x, y, w, h }, margin = x === undefined ? 17 : 1) => at.every(([u, v]) => (x === undefined || u > x - 1 && u < x + w + 1) && v > y - margin && v < y + h + margin);
      assert.ok([...Object.values(sprays), ...Object.values(strips)].some(part => on(part)), `${kind} ${variant}: ${at.join(' | ')}`);
    }
  }
  // The forest floor's own sheet: nothing on it overlaps.
  const parts = Object.entries(SHEET.parts);
  for (const [name, a] of parts) {
    assert.ok(a.x >= 0 && a.y >= 0 && a.x + a.w <= SHEET.size && a.y + a.h <= SHEET.size, name);
    for (const [other, b] of parts) assert.ok(a === b || a.x + a.w <= b.x || b.x + b.w <= a.x || a.y + a.h <= b.y || b.y + b.h <= a.y, `${name} over ${other}`);
  }
});

test('scenery variants are stable across chunk reloads and templates keep independent color buffers', () => {
  const found = new Set();
  for (let i = -30; i <= 30; i++) {
    const prop = { type: 'tree', x: i * 7.123, z: i * 2.819 };
    const variant = library.variantFor(prop); found.add(variant);
    assert.equal(variant, library.variantFor({ ...prop }));
  }
  assert.equal(found.size, 2);
  const template = library.variants.tree[0].geometry;
  const a = cloneOwnedGeometry(template), b = cloneOwnedGeometry(template);
  a.setAttribute('groundDelta', new THREE.InstancedBufferAttribute(new Float32Array([1, 2]), 1));
  a.attributes.color.setX(0, 1);
  assert.notEqual(a.attributes.color.getX(0), b.attributes.color.getX(0));
  assert.equal(template.hasAttribute('groundDelta'), false);
  assert.equal(template.userData.owned, undefined);
  a.dispose(); b.dispose();
});

test('every imported tree retains its complete colored surfaces at impact, with a shared fragment capacity', () => {
  const ground = { surface: () => 0 };
  for (let variant = 0; variant < 5; variant++) { // (the cherry: sakura-model.test.mjs)
    const scene = new THREE.Scene(), effect = createTreeBreakage(scene, library.treeSources);
    const original = new THREE.Mesh(library.variants.tree[variant].geometry, library.material);
    effect.burst({ x: 0, y: .08, z: 0, turn: 0, size: 1, vx: 0, vz: 83.3, variant });
    effect.update(0, ground); scene.updateMatrixWorld(true);
    const active = scene.children.filter(mesh => mesh.count);
    assert.equal(active.length, 6);
    assert.ok(active.every(mesh => mesh.material.vertexColors && mesh.geometry.hasAttribute('color')));
    const a = new THREE.Box3().setFromObject(original, true), b = new THREE.Box3().setFromObject(scene);
    assert.ok(a.min.distanceTo(b.min) < 1e-5); assert.ok(a.max.distanceTo(b.max) < 1e-5);
    // Actual branch gaps and surfaces must agree, including rays through the crown.
    for (let angle = 0; angle < 8; angle++) for (let y = .2; y < 6.8; y += .29) {
      const direction = new THREE.Vector3(Math.sin(angle), 0, Math.cos(angle));
      const ray = new THREE.Raycaster(new THREE.Vector3(0, y, 0).addScaledVector(direction, 12), direction.negate());
      const before = ray.intersectObject(original)[0], after = ray.intersectObject(scene)[0];
      assert.equal(Boolean(before), Boolean(after));
      if (before) assert.ok(Math.abs(before.distance - after.distance) < 1e-5);
    }
    effect.clear();
    for (let i = 0; i < 20; i++) effect.burst({ x: i, y: .08, z: 0, turn: 0, size: 1, vx: 30, vz: 60, variant: i % 2 });
    effect.update(.08, ground);
    assert.equal(effect.count, 8);
    assert.equal(scene.children.reduce((n, mesh) => n + mesh.count, 0), 48);
    effect.update(3, ground); assert.equal(effect.count, 0);
    assert.ok(scene.children.every(mesh => mesh.count === 0));
  }
});
