// Draws a forest's floor around the car: the ferns, sorrel, moss, flowers and
// litter the worker has placed in each chunk (undergrowth-data.mjs, shapes:
// undergrowth-models.mjs).
//
// The chunks only hold their plants. All of them are drawn together, one
// instanced draw for each kind at each level of detail, of only the plants
// near enough and in view, gathered again as the car or the camera moves. That
// takes about ten draws in the thick of a forest where one or two a chunk
// would come to as many, and each plant can have the detail its own distance
// needs. Everything that must not be seen to happen (plants thinning out,
// changing to a cheaper shape, ending) is done by the vertex shader before the
// gathering leaves a plant out or swaps its shape.
import * as THREE from 'three';
import { CHUNK, smoothstep } from './world.mjs?v=bark-1';
import { STRIDE, PATCHES, PATCH } from './undergrowth-data.mjs?v=bark-1';
import { KINDS, PICTURED, SHEET, buildShape } from './undergrowth-models.mjs?v=bark-1';
import { CUTOFF, lightShadow, loadFloorTexture, sharpCut } from './scenery-materials.mjs?v=bark-1';

// How far the car goes before the plants are gathered again (m), and how far
// the view turns; what is gathered allows for as much more.
const STEP = 2.5, TURN = .07, MARGIN = 3.2;
// Beyond THIN[0] m the plants thin out, to this much less at the end of the
// range, and those that stay grow to fill in.
const THIN = [20, .5];
const CALM = .6; // as the grass (grass.mjs)
// How far off the first two levels of detail are done (m): the finest is left
// out of the simple presets, which take the plainest sooner.
const SWAP = [10.5, 21], SIMPLE_SWAP = [0, 14];

// center: the car's place on the ground plane, shared with the rest of the
// scenery; look: the ground's weather uniforms, as for the grass.
export function createUndergrowth(center, quality = { density: 1, range: 90, fade: 42 }, look = {}) {
  const uniforms = {
    uCenter: center, uWet: look.uWet ?? { value: 0 }, uSnow: look.uSnowCover ?? { value: 0 },
    // How far off the first and second levels of detail end, and all of it
    // does; how much of what grows is drawn.
    uSwap: { value: new THREE.Vector2() }, uRange: { value: new THREE.Vector2() }, uDensity: { value: 1 },
    uTime: { value: 0 }, uCar: { value: new THREE.Vector3(1e6, -1e6, 1e6) }, uWind: { value: new THREE.Vector2(.8, .6) }, uRush: { value: 0 }, uCalm: { value: 0 }, uSheet: { value: null },
  };
  let density = 1, range = 90, simple = false, stale = true;
  function setQuality(next) {
    ({ density, range } = next); simple = Boolean(next.simple); stale = true;
    uniforms.uDensity.value = density; uniforms.uRange.value.set(next.fade / range, range);
    uniforms.uSwap.value.set(...simple ? SIMPLE_SWAP : SWAP);
  }
  setQuality(quality);

  // Lit from above on both sides like the grass, with their colours worked out
  // at the corners. What has a picture (leafy) is cut out of it, in greys that
  // those colours tint; the rest are solid triangles.
  const dress = (leafy, shader) => {
    Object.assign(shader.uniforms, uniforms);
    if (leafy) shader.vertexShader = 'attribute vec4 leaf; varying vec3 vLeaf;\n' + shader.vertexShader;
    shader.vertexShader = `attribute vec4 place, look, settled, paint, settledPaint, plain; attribute vec3 settledNormal;
      uniform vec2 uCenter, uSwap, uRange, uWind; uniform float uDensity, uTime, uRush, uCalm, uWet, uSnow; uniform vec3 uCar;
      varying vec3 vPlant;\n#define GROUND_LIT 1.07 // (what the ground's own material catches besides)\n` + shader.vertexShader;
    shader.vertexShader = shader.vertexShader.replace('#include <beginnormal_vertex>', `
      vec3 rootWorld = (modelMatrix * vec4(place.xyz, 1.0)).xyz;
      // How far off it is; from the air, how far down counts too.
      float seen = length(vec3(rootWorld.xz - uCenter, max(0.0, uCar.y - rootWorld.y - 8.0)));
      // Leaflets close up into the next, cheaper shape before it takes over;
      // the second level's not until the first is no longer drawn anywhere.
      float swap = settled.w > 0.0 ? uSwap.x * settled.w : -uSwap.y * settled.w;
      float still = settled.w < 0.0 && uSwap.x > 0.0 ? ${(STEP + MARGIN).toFixed(1)} - uSwap.x * settled.w : 0.0;
      float ease = smoothstep(max(swap * .55, still), swap + .01, seen) * step(.001, abs(settled.w));
      float c = cos(look.x), s = sin(look.x);
      vec2 slope = vec2(floor(look.z / 4096.0), mod(look.z, 4096.0)) / 2047.5 - 1.0;
      vec3 objectNormal = mix(normal, settledNormal, ease);
      objectNormal.xz = mat2(c, s, -s, c) * objectNormal.xz - slope * objectNormal.y;
    `).replace('#include <normal_vertex>', '#include <normal_vertex>\nvNormal = transformedNormal; // (at its own length, as a corner halfway between two others has it)')
    .replace('#include <begin_vertex>', `
      float own = fract(look.x * 7.13), far = smoothstep(${THIN[0].toFixed(1)}, uRange.y, seen), reach = uRange.y * plain.a;
      float keep = uDensity * (1.0 - ${THIN[1].toFixed(2)} * far);
      float size = place.w * (1.0 - smoothstep(reach * uRange.x, reach, seen)) * (1.0 - smoothstep(keep - .07, keep, look.y));
      // Those that stay fill in for those that have gone, here and at a lower quality.
      size *= 1.0 + .45 * far + .3 * (1.0 - uDensity);
      // At speed whatever is right by the camera only flickers past: it shrinks
      // away, as the grass does. Snow buries the lowest part.
      size *= 1.0 - uRush * (1.0 - smoothstep(3.0, 8.0, distance(rootWorld, cameraPosition)));
      size *= 1.0 - .2 * uSnow;
      vec3 transformed = mix(position, settled.xyz, ease);
      vec4 tint = mix(paint, settledPaint, ease);
      float flutter = sin(uTime * 3.1 + own * 40.0 + dot(transformed.xz, vec2(2.1, 1.7)));
      transformed.xz = mat2(c, s, -s, c) * transformed.xz;
      transformed.y *= .82 + .36 * fract(own * 5.7);
      float tall = transformed.y;
      transformed *= size;
      // Gusts roll across the floor as they do over the grass, gently: little
      // wind gets down here.
      float gust = sin(dot(rootWorld.xz, vec2(.8, .6)) * .09 + uTime * 1.6) * .5 + .5;
      float bare = clamp((tint.a - .7) / .3, 0.0, 1.0); // how much of the ground's own colour it takes
      transformed.xz += (bare > 0.0 ? 0.0 : tint.a) * size * (uWind * (.05 + .16 * gust * gust) + vec2(-uWind.y, uWind.x) * flutter * .04);
      // The car parts them, and presses down what it drives over.
      vec2 away = rootWorld.xz - uCar.xz; float gap = length(away);
      float push = (1.0 - smoothstep(1.0, 3.3, gap)) * (1.0 - smoothstep(1.5, 3.0, abs(rootWorld.y - uCar.y)));
      transformed.xz += away / max(gap, .05) * push * tall * size * .8; transformed.y *= 1.0 - push * .7;
      // They lie along the ground they grow on.
      transformed.y += dot(slope, transformed.xz);
      transformed += place.xyz;

      // Its own shade of its kind's colour, with a little of the ground's in it;
      // here and there one is yellowing.
      vec3 ground = vec3(floor(look.w / 65536.0), mod(floor(look.w / 256.0), 256.0), mod(look.w, 256.0)) / 255.0; ground *= ground;
      vPlant = mix(tint.rgb * tint.rgb * (.8 + .4 * own), ground * 1.1, .14);
      vPlant *= mix(vec3(1.0), vec3(1.3, 1.1, .75), smoothstep(.72, 1.0, fract(own * 11.3)) * .7);
      // At speed their light and dark ease together, as motion blur would smear
      // them; what is partly ground eases into that.
      float earthy = step(.7, tint.a);
      vPlant = mix(vPlant, mix(plain.rgb * plain.rgb, ground, max(.3, earthy)), uCalm);
      vPlant = mix(vPlant, ground * GROUND_LIT, bare);
      vPlant *= 1.0 - .22 * uWet;
      // Snow lies on whatever faces up, most on what stands highest, and on what
      // is partly ground as it does on the ground (game.mjs).
      vPlant = mix(vPlant, vec3(.74, .77, .78), uSnow * mix(.42 + .36 * smoothstep(.0, .5, tall), .62, earthy));
      ${leafy ? '// (Its picture fades where it is the ground that shows, and as its light and dark ease.)\nvLeaf = vec3(mix(leaf.xy, leaf.zw, ease), (1.0 - bare) * (1.0 - .6 * uCalm));' : ''}
    `);
    shader.fragmentShader = 'varying vec3 vPlant;\n' + lightShadow(shader.fragmentShader)
      .replace('#include <normal_fragment_begin>', '#include <normal_fragment_begin>\nnormal = normalize(vNormal);')
      .replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.rgb *= vPlant;');
    if (leafy) shader.fragmentShader = 'uniform sampler2D uSheet; varying vec3 vLeaf;\n' + sharpCut(shader.fragmentShader).replace('#include <color_fragment>', `#include <color_fragment>
      vec4 leaf = texture2D(uSheet, vLeaf.xy); diffuseColor.a = leaf.a; diffuseColor.rgb *= mix(vec3(1.0), leaf.rgb * 2.0, vLeaf.z);`);
  };
  const materialOf = leafy => {
    const material = new THREE.MeshLambertMaterial({ name: leafy ? 'Undergrowth leaves' : 'Undergrowth', side: THREE.DoubleSide, ...(leafy && { alphaTest: CUTOFF }) });
    material.onBeforeCompile = shader => dress(leafy, shader); material.customProgramCacheKey = () => `undergrowth-v2-${leafy}`;
    return material;
  };
  const solid = materialOf(false), leaves = materialOf(true);
  const load = async () => { uniforms.uSheet.value = await loadFloorTexture(SHEET); }; // (its pictures; the game waits for them)

  // The meshes, one for each kind at each level: they stand together at a
  // chunk's corner near the car (so no plant's place is a large number) and
  // hang under one of the chunks' own objects, whichever is nearest.
  const field = new THREE.Group(); field.name = 'Undergrowth';
  field.updateMatrixWorld = () => {}; // (placed by hand, wherever it hangs)
  let eye = null; // the camera it was last drawn by
  function drawOf({ name, levels, reach, nearer }, level) {
    const shape = buildShape(name, level), geometry = new THREE.InstancedBufferGeometry(), count = shape.position.length / 3, corners = shape.index.length;
    geometry.setIndex(new THREE.BufferAttribute(shape.index, 1));
    geometry.setAttribute('position', new THREE.BufferAttribute(shape.position, 3)); geometry.setAttribute('normal', new THREE.BufferAttribute(shape.normal, 4, true));
    // (Which swap it settles by: the first level's as a share, the second's
    // as that share below zero, none 0.)
    const swap = level === levels - 1 ? 0 : level ? -nearer : nearer, settled = new Float32Array(count * 4), sum = [0, 0, 0];
    for (let i = 0; i < count; i++) { settled.set(shape.settled.subarray(i * 3, i * 3 + 3), i * 4); settled[i * 4 + 3] = swap; }
    for (const i of shape.index) for (let k = 0; k < 3; k++) sum[k] += (shape.paint[i * 4 + k] / 255) ** 2;
    const plain = new Uint8Array(count * 4), whole = [...sum.map(v => Math.round(Math.sqrt(v / corners) * 255)), Math.round(reach * 255)];
    for (let i = 0; i < count; i++) plain.set(whole, i * 4);
    geometry.setAttribute('settled', new THREE.BufferAttribute(settled, 4)); geometry.setAttribute('settledNormal', new THREE.BufferAttribute(shape.settledNormal, 4, true));
    geometry.setAttribute('paint', new THREE.BufferAttribute(shape.paint, 4, true)); geometry.setAttribute('settledPaint', new THREE.BufferAttribute(shape.settledPaint, 4, true)); geometry.setAttribute('plain', new THREE.BufferAttribute(plain, 4, true));
    if (PICTURED.has(name)) geometry.setAttribute('leaf', new THREE.BufferAttribute(shape.leaf, 4, true));
    geometry.instanceCount = 0;
    const mesh = new THREE.Mesh(geometry, PICTURED.has(name) ? leaves : solid); mesh.name = `Undergrowth ${name} ${level}`;
    mesh.receiveShadow = true; mesh.frustumCulled = mesh.matrixAutoUpdate = mesh.visible = false;
    mesh.onBeforeRender = (renderer, scene, camera) => { if (camera.isPerspectiveCamera) eye = camera; };
    return { mesh, geometry, triangles: corners / 3, values: new Float32Array(0), buffer: null, count: 0 };
  }
  // The most detailed first: they are nearest, and hide what is behind them.
  const draws = KINDS.map(() => []);
  for (let level = 0; level < 3; level++) KINDS.forEach((kind, k) => { if (level < kind.levels) field.add((draws[k][level] = drawOf(kind, level)).mesh); });
  // Room for more plants in a draw, twice as many each time.
  function widen(draw) {
    const { geometry, values } = draw;
    if (draw.buffer) geometry.dispose(); // (or the outgrown buffer would stay on the GPU)
    draw.values = new Float32Array(Math.max(256 * STRIDE, values.length * 2)); draw.values.set(values);
    draw.buffer = new THREE.InstancedInterleavedBuffer(draw.values, STRIDE).setUsage(THREE.DynamicDrawUsage);
    geometry.setAttribute('place', new THREE.InterleavedBufferAttribute(draw.buffer, 4, 0)); geometry.setAttribute('look', new THREE.InterleavedBufferAttribute(draw.buffer, 4, 4));
    geometry._maxInstanceCount = undefined; // (three.js would keep to the old room)
  }

  const kept = new WeakMap(); // a chunk's object → its plants
  function build(data) {
    if (!data) return null; // (whatever the quality: it may be turned up later)
    const object = new THREE.Group(); object.name = 'Undergrowth plants';
    kept.set(object, data);
    return object;
  }
  // Each frame, for each chunk: that it is still there. (Each only once: frames
  // may go by with nothing animated.)
  const here = new Map(); let last = [], asked = false;
  function update(object, cx, cz, x, z) {
    asked = true;
    if (!object || !(density > 0) || !kept.has(object)) return;
    const gap = Math.hypot(Math.max(cx * CHUNK - x, 0, x - (cx + 1) * CHUNK), Math.max(cz * CHUNK - z, 0, z - (cz + 1) * CHUNK));
    if (gap < range + MARGIN) here.set(object, { cx, cz, gap }); else here.delete(object);
  }

  const from = new THREE.Vector3(Infinity, 0, 0), facing = new THREE.Vector3(), way = new THREE.Vector3(), at = new THREE.Vector3();
  // Everything near enough and in view, into its draw.
  function gather() {
    const { x, y: z } = center.value, high = uniforms.uCar.value.y - 8, { x: nearSwap, y: farSwap } = uniforms.uSwap.value, total = PATCHES * PATCHES;
    const ox = Math.floor(x / CHUNK) * CHUNK, oz = Math.floor(z / CHUNK) * CHUNK;
    for (const levels of draws) for (const draw of levels) draw.count = 0;
    let wide = Math.PI, sin = 0, cos = -1;
    if (eye) { const v = Math.tan(eye.fov * Math.PI / 360) / (eye.zoom || 1); wide = Math.atan(Math.hypot(v, v * eye.aspect)) + 2 * TURN; sin = Math.sin(wide); cos = Math.cos(wide); }
    const reaches = KINDS.map(({ reach }) => range * reach + MARGIN), keepAt = away => density * (1 - THIN[1] * smoothstep(THIN[0], range, away - MARGIN));
    const patches = [];
    for (const [object, { cx, cz }] of here) {
      const { plants, starts, heights } = kept.get(object), px = cx * CHUNK, pz = cz * CHUNK;
      for (let patch = 0; patch < total; patch++) {
        const low = heights[patch * 2], top = heights[patch * 2 + 1];
        if (low > top) continue;
        const left = px + patch % PATCHES * PATCH, near = pz + Math.floor(patch / PATCHES) * PATCH;
        const away = Math.hypot(Math.max(left - x, 0, x - left - PATCH), Math.max(near - z, 0, z - near - PATCH), Math.max(0, high - top));
        if (away > range + MARGIN) continue;
        if (eye) {
          // Out of the cone the camera sees, by more than the patch reaches?
          const dx = left + PATCH / 2 - at.x, dy = (low + top) / 2 - at.y, dz = near + PATCH / 2 - at.z, along = dx * way.x + dy * way.y + dz * way.z, across = Math.sqrt(Math.max(0, dx * dx + dy * dy + dz * dz - along * along)), size = PATCH * .71 + 1.5 + (top - low) / 2;
          if (across * cos - along * sin > size) continue;
        }
        patches.push({ away, patch, plants, starts, dx: px - ox, dz: pz - oz });
      }
    }
    patches.sort((a, b) => a.away - b.away); // nearest first: they hide the rest
    const cx = x - ox, cz = z - oz;
    for (const { away, patch, plants, starts, dx, dz } of patches) {
      const most = keepAt(away), least = keepAt(away + PATCH * 1.5); // (kept at its near side, and at its far one)
      for (let k = 0; k < KINDS.length; k++) {
        const reach = reaches[k], { nearer } = KINDS[k], levels = draws[k], end = starts[k * total + patch + 1] * STRIDE;
        if (away > reach) continue;
        const first = simple ? Math.min(1, levels.length - 1) : 0, a = nearSwap * nearer + MARGIN, b = farSwap * nearer + MARGIN;
        for (let i = starts[k * total + patch] * STRIDE; i < end; i += STRIDE) {
          const rank = plants[i + 5];
          if (rank > most) break;
          const px = plants[i] + dx, pz = plants[i + 2] + dz, ex = px - cx, ez = pz - cz, down = Math.max(0, high - plants[i + 1]), off = Math.sqrt(ex * ex + ez * ez + down * down); // (Math.hypot is several times slower)
          if (off > reach || rank > least && rank > keepAt(off)) continue;
          const draw = levels[Math.max(first, Math.min(levels.length - 1, off < a ? 0 : off < b ? 1 : 2))], j = draw.count++ * STRIDE;
          if (j >= draw.values.length) widen(draw);
          const { values } = draw;
          values[j] = px; values[j + 1] = plants[i + 1]; values[j + 2] = pz; values[j + 3] = plants[i + 3];
          values[j + 4] = plants[i + 4]; values[j + 5] = rank; values[j + 6] = plants[i + 6]; values[j + 7] = plants[i + 7];
        }
      }
    }
    field.matrixWorld.makeTranslation(ox, 0, oz);
    for (const levels of draws) for (const { mesh, geometry, buffer, count } of levels) {
      geometry.instanceCount = count; mesh.visible = count > 0; mesh.matrixWorld.copy(field.matrixWorld);
      if (count) { buffer.clearUpdateRanges(); buffer.addUpdateRange(0, count * STRIDE); buffer.needsUpdate = true; }
    }
    // It goes where the nearest chunk goes, and with the last of them.
    let nearest = null, least = Infinity;
    for (const [object, { gap }] of here) if (gap < least) { nearest = object; least = gap; }
    if (nearest && field.parent !== nearest) nearest.add(field);
  }
  // Gathers again if anything has moved enough since the last time.
  function settle() {
    if (!asked) return;
    const { x, y: z } = center.value, high = Math.max(-1e5, uniforms.uCar.value.y);
    if (eye) { eye.getWorldDirection(way); at.setFromMatrixPosition(eye.matrixWorld); }
    const objects = [...here.keys()], same = objects.length === last.length && objects.every((object, i) => object === last[i]);
    if (stale || !same || Math.hypot(from.x - x, from.z - z, from.y - high) > STEP || eye && facing.dot(way) < Math.cos(TURN)) {
      gather();
      stale = false; from.set(x, high, z); facing.copy(way);
    }
    last = objects; here.clear(); asked = false;
  }

  // Each frame, after the updates: the clock for the wind, where the car is
  // (in world space), the wind on the ground plane (1 is a breeze), and the
  // speed in m/s, which calms them as it does the grass.
  function animate(seconds, x, y, z, windX = .8, windZ = .6, speed = 0) {
    uniforms.uTime.value = seconds; uniforms.uCar.value.set(x, y, z); uniforms.uWind.value.set(windX, windZ);
    uniforms.uRush.value = smoothstep(22, 50, speed); uniforms.uCalm.value = CALM * smoothstep(11, 33, speed);
    settle();
  }
  // Lets go of a chunk's plants (they would go with its object anyway).
  function dispose(object) {
    if (!object) return;
    if (field.parent === object) object.remove(field);
    kept.delete(object); here.delete(object); stale = true;
  }
  const drawn = value => { settle(); let sum = 0; for (const levels of draws) for (const draw of levels) if (draw.count) sum += value(draw); return sum; };
  // An empty mesh with each of the plants' materials, for building its shader while loading.
  const warmups = [solid, leaves].map(material => new THREE.Mesh(new THREE.BufferGeometry(), material));
  return { build, update, animate, setQuality, dispose, load, leaves, warmups, get range() { return range; }, get density() { return density; },
    get triangles() { return drawn(draw => draw.count * draw.triangles); }, get draws() { return drawn(() => 1); }, get plants() { return drawn(draw => draw.count); },
    get counts() { return Object.fromEntries(field.children.filter(mesh => mesh.visible).map(mesh => [mesh.name.slice(12), mesh.geometry.instanceCount])); } };
}
