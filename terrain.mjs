import * as THREE from './vendor/three.module.js';
import { GRID, smoothstep, clamp, cellWeights, splitsAlongAD } from './world.mjs?v=regions-1';
// The horizon tier's grid: fine enough (48 m) to keep the ranges' shape, so
// mountains barely change as they come nearer.
export const ULTRA_GRID = 48;
import { lakeRadius } from './lakes.mjs?v=review-1';
import { SNOW_LINE, TREELINE, MAKEUP, presence, regionsOf } from './regions.mjs?v=regions-1';
import { noise } from './noise.mjs?v=regions-1';
export function createTerrain(world) {
  const seed = world.seed;
  // The common ground's colours, and what each is made of: shares of grass,
  // sand, snow and rock (MAKEUP, regions.mjs). Every point carries its own mix
  // beside its colour, for the ground shader to choose its texture, verges and
  // road cover by. Dry ground and scree count as rock.
  const ground = (color, is) => ({ color: new THREE.Color(color), is: MAKEUP.map(kind => is[kind] ?? 0) });
  const common = { grass: ground('#7e9059', { grass: 1 }), lush: ground('#536e48', { grass: 1 }), dry: ground('#b2a477', { rock: 1 }), alpine: ground('#8f9463', { grass: .5, rock: .5 }),
    sand: ground('#d9b873', { sand: 1 }), scree: ground('#99958b', { rock: 1 }), snow: ground('#e2e5e3', { snow: 1 }) };
  const granite = new THREE.Color('#8e9385'), graniteDark = new THREE.Color('#72776f'), ROCK = MAKEUP.map(kind => kind === 'rock' ? 1 : 0);
  // What each region lays on it (ground, regions.mjs), in the table's order.
  const laid = regionsOf(world).filter(region => region.ground || region.beaches).map((region, at) => {
    const own = region.ground;
    return { region, at, style: own?.style, beaches: region.beaches, ...own && { cover: ground(own.color, own.is), shade: new THREE.Color(own.shade ?? own.color), over: own.over, by: own.by, hollows: own.hollows, rock: own.rock?.map(color => new THREE.Color(color)) } };
  });
  const tints = laid.filter(({ style }) => style === 'tint'), patchy = laid.filter(({ style }) => style === 'patches'), drifting = laid.filter(({ style }) => style === 'drifts');
  const rocky = laid.filter(({ rock }) => rock), sheltered = laid.filter(({ hollows = 1 }) => hollows !== 1), beachless = laid.filter(({ beaches }) => beaches);
  const share = new Float64Array(laid.length), made = new Float64Array(MAKEUP.length);
  const tmpColor = new THREE.Color(), rockColor = new THREE.Color(), ownRock = new THREE.Color();
  // Covers part of a point (by, 0-1) with this ground: its colour and its mix.
  function lay({ color, is }, by) {
    tmpColor.lerp(color, by);
    for (let i = 0; i < made.length; i++) made[i] += (is[i] - made[i]) * by;
  }
  // The midday sun's direction across the ground: slopes facing it are drier
  // and hold less snow.
  const sunX = -.872, sunZ = .489;
  // Far (24 m) and horizon (96 m) samples are revisited by neighbouring tiles.
  const sampleCaches = { 24: new Map(), 48: new Map() };
  // Synthwave's ground shader paints the land itself (game.mjs), so its samples
  // carry no colours, and everyday ones can't be reused for it or it for them.
  const NO_COLOR = [0, 0, 0], NOTHING = MAKEUP.map(() => 0);
  let cachedSynth = false;
  function remember(cache, key, sample) {
    if (cache) {
      if (cache.size >= 30000) cache.delete(cache.keys().next().value);
      cache.set(key, sample);
    }
    return sample;
  }
  function terrainSample(x, z, step) {
    const synth = Boolean(world.isSynthwave?.());
    if (synth !== cachedSynth) { cachedSynth = synth; for (const stale of Object.values(sampleCaches)) stale.clear(); }
    const key = `${x},${z}`, cache = sampleCaches[step];
    if (cache?.has(key)) return cache.get(key);
    // Shading follows the ground over 8 m (or the tier's own cell); colour
    // (rock, scree, snow, sunny slopes) follows its lie over 24 m on every
    // tier, so the small ripples of a mountainside don't stripe it grass and
    // rock column by column, and colours stay put as the tiers swap.
    const h = world.height(x, z), delta = Math.max(4, step / 2);
    const gx = (world.height(x + delta, z) - world.height(x - delta, z)) / (2 * delta);
    const gz = (world.height(x, z + delta) - world.height(x, z - delta)) / (2 * delta);
    const length = Math.hypot(gx, 1, gz);
    if (synth) return remember(cache, key, { height: h, normal: [-gx / length, 1 / length, -gz / length], color: NO_COLOR, made: NOTHING });
    const wx = (world.height(x + 12, z) - world.height(x - 12, z)) / 24, wz = (world.height(x, z + 12) - world.height(x, z - 12)) / 24;
    const slope = Math.hypot(wx, wz), mountain = world.mountainAt(x, z);
    for (const { region, at } of laid) share[at] = presence(world, region, x, z, h);
    // 1 facing the midday sun, -1 facing away (flat ground counts as neither).
    const sunny = clamp(-(wx * sunX + wz * sunZ) / (slope + .05), -1, 1) * smoothstep(.05, .3, slope);
    // Grass: lusher in the woods, with smooth drier patches, drier on sunny
    // slopes, turning to alpine meadow above the trees.
    tmpColor.copy(common.grass.color); made.set(common.grass.is);
    for (const { at, cover, over, by } of tints) lay(cover, smoothstep(over[0], over[1], share[at]) * by);
    const patches = noise(x / 70, z / 70, seed + 18) * .6 + noise(x / 23 + 4.1, z / 23, seed + 19) * .4;
    lay(common.dry, smoothstep(.5, .8, patches) * .12 + Math.max(0, sunny) * .1);
    // Valleys and hollows hold water and grow lusher; ridges and rises dry out.
    const dip = world.hollow(x, z);
    lay(common.lush, smoothstep(.4, 3, dip) * .35);
    lay(common.dry, smoothstep(.4, 3, -dip) * .14);
    lay(common.alpine, smoothstep(TREELINE - 25, TREELINE + 35, h) * .65);
    // The desert's edge breaks up into tongues and islands of sand (and so
    // does any region laid in patches), reaching furthest across the dry
    // patches and lingering in the hollows, rather than fading evenly (none
    // where grass grows: at most .12 of the region).
    const edgeAt = .88 - .62 * smoothstep(.25, .75, patches) - smoothstep(.4, 3, dip) * .06;
    for (const { at, cover } of patchy) lay(cover, smoothstep(edgeAt - .1, edgeAt + .1, share[at]));
    // Loose rock on the high, moderately steep mountain slopes, and rubble
    // gathered at the foot of slopes in the ranges and under the mesas.
    const scree = mountain * smoothstep(.3, .5, slope) * smoothstep(TREELINE - 40, TREELINE + 20, h);
    lay(common.scree, scree * .55);
    const foot = smoothstep(.6, 3, dip) * smoothstep(.12, .3, slope) * (1 - smoothstep(.55, .8, slope)) * clamp(rocky.reduce((sum, { at }) => sum + share[at], mountain * 2), 0, 1);
    rockColor.copy(common.scree.color);
    for (const { at, rock } of rocky) rockColor.lerp(rock[1], share[at] * .7);
    lay({ color: rockColor, is: ROCK }, foot * .5);
    // Rock faces where it is too steep for soil, and bare ground high in the
    // ranges: a region's own (the desert's layered sandstone), banded granite
    // elsewhere.
    // The bands climb with height, so on a steep face neighbouring grid points
    // sit far apart in them: where the grid can't follow them they fade to
    // their average, instead of aliasing into blocks.
    const climb = Math.hypot(gx, gz) * Math.max(step, GRID) * .25, legible = 1 - smoothstep(.9, 1.8, climb);
    const bands = .5 + .5 * Math.sin(h * .25 + noise(x / 40, z / 40, seed + 20) * 3) * legible;
    rockColor.copy(granite).lerp(graniteDark, bands * .7);
    for (const { at, rock } of rocky) rockColor.lerp(ownRock.copy(rock[0]).lerp(rock[1], bands), share[at]);
    // In the ranges rock shows through at gentler slopes, and more above the trees.
    const bare = smoothstep(.5 - .14 * mountain, .9 - .2 * mountain, slope) + mountain * smoothstep(TREELINE - 20, TREELINE + 50, h) * smoothstep(.15, .4, slope) * .6;
    lay({ color: rockColor, is: ROCK }, clamp(bare, 0, 1) * .9);
    // The lie of the land as light: hollows and valley floors see less of
    // the sky and are a little darker, rises and ridges a little lighter.
    // Before the snow, which stays white; gentler on sand (hollows).
    let shaded = 1;
    for (const { at, hollows } of sheltered) shaded *= 1 - share[at] * (1 - hollows);
    tmpColor.multiplyScalar(1 - smoothstep(.4, 4, dip) * .11 * shaded + smoothstep(.4, 4, -dip) * .05);
    // Snow above a ragged line, lower on shady faces; the steepest faces shed it.
    const line = SNOW_LINE + (noise(x / 180, z / 180, seed + 21) - .5) * 50 + sunny * 25;
    lay(common.snow, smoothstep(line - 15, line + 25, h) * (1 - smoothstep(.85, 1.2, slope)) * .92);
    const lake = world.lakeAt?.(x, z);
    // (No sandy beaches round the Frostlands' frozen lakes: snow lies to the ice.)
    if (lake) {
      let beach = (1 - smoothstep(.5, 3.8, h - lake.level)) * (1 - smoothstep(1.05, lake.sea ? 1.3 : 1.4, lakeRadius(lake, x, z))) * .84;
      for (const { at, beaches } of beachless) beach *= 1 - smoothstep(beaches[0], beaches[1], share[at]);
      lay(common.sand, beach);
    }
    // The Frostlands (and any region laid in drifts): snow right down to the
    // valley floors and the shores, thinner on sunny rises and wind-scoured
    // patches, bluer in the hollows, with rock showing through on steep faces.
    // At the region's edge it breaks up into drifts rather than fading evenly,
    // lingering longest in the hollows and on the shady faces.
    for (const { at, cover, shade } of drifting) {
      if (!(share[at] > 0)) continue;
      const drifts = smoothstep(.25, .75, noise(x / 260 + 7.3, z / 260, seed + 22) * .6 + noise(x / 90, z / 90 - 3.1, seed + 23) * .4);
      const edge = clamp(.06 + .88 * drifts - smoothstep(.4, 3, dip) * .2 + sunny * .1, .06, .94);
      rockColor.copy(cover.color).lerp(shade, smoothstep(.4, 3, dip) * .6);
      lay({ color: rockColor, is: cover.is }, smoothstep(edge - .05, edge + .05, share[at]) * (1 - smoothstep(.75, 1.1, slope)) * (.96 - smoothstep(.62, .8, patches) * .22 - Math.max(0, sunny) * .14));
    }
    return remember(cache, key, { height: h, normal: [-gx / length, 1 / length, -gz / length], color: [tmpColor.r, tmpColor.g, tmpColor.b], made: [...made] });
  }
  // The surface a coarser tier actually draws: its grid triangles, split the
  // same way as the rendered index buffers (cellWeights).
  function gridSample(x, z, step) {
    const ix = Math.floor(x / step) * step, iz = Math.floor(z / step) * step;
    const u = (x - ix) / step, v = (z - iz) / step, at = [[ix, iz], [ix + step, iz], [ix, iz + step], [ix + step, iz + step]];
    const samples = at.map(([px, pz]) => terrainSample(px, pz, step)), weights = cellWeights(u, v, ...samples.map(s => s.height));
    const result = { height: 0, normal: [0,0,0], color: [0,0,0], made: [0,0,0,0] };
    for (let k = 0; k < 4; k++) {
      const sample = samples[k], weight = weights[k];
      if (!weight) continue;
      result.height += sample.height * weight;
      for (let i=0; i<3; i++) { result.normal[i] += sample.normal[i]*weight; result.color[i] += sample.color[i]*weight; }
      for (let i=0; i<4; i++) result.made[i] += sample.made[i]*weight;
    }
    return result;
  }
  function gridHeight(x, z, step) {
    const ix = Math.floor(x / step) * step, iz = Math.floor(z / step) * step;
    const u = (x - ix) / step, v = (z - iz) / step;
    const a = world.height(ix, iz), b = world.height(ix + step, iz), c = world.height(ix, iz + step), d = world.height(ix + step, iz + step);
    const w = cellWeights(u, v, a, b, c, d);
    return a * w[0] + b * w[1] + c * w[2] + d * w[3];
  }
  const coarseSample = (x, z) => gridSample(x, z, 24), ultraSample = (x, z) => gridSample(x, z, ULTRA_GRID);
  const coarseHeight = (x, z) => gridHeight(x, z, 24), ultraHeight = (x, z) => gridHeight(x, z, ULTRA_GRID);
  function terrainGeometry(wx, wz, size, step, exclude = null) {
    const positions = [], colors = [], normals = [], indices = [], split = [], coarseHeights = [], coarseNormals = [], coarseColors = [], ultraHeights = [], makeup = [], coarseMakeup = [];
    const n = Math.round(size / step);
    for (let iz = 0; iz <= n; iz++) for (let ix = 0; ix <= n; ix++) {
      const x = wx + ix * step, z = wz + iz * step, h = world.height(x, z);
      positions.push(ix * step, h, iz * step);
      const fine = terrainSample(x, z, step);
      normals.push(...fine.normal); colors.push(...fine.color); makeup.push(...fine.made);
      const distant = step === GRID ? coarseSample(x, z) : fine;
      coarseHeights.push(distant.height); coarseNormals.push(...distant.normal); coarseColors.push(...distant.color); coarseMakeup.push(...distant.made);
      // Far tiles blend toward the horizon tier's surface before meeting it.
      ultraHeights.push(step === 24 ? ultraHeight(x, z) : distant.height);
    }
    // Which diagonal each square is split along (the far tiers rebuild their
    // index lists as nearer tiles come and go, with this).
    for (let iz = 0; iz < n; iz++) for (let ix = 0; ix < n; ix++) {
      const a = iz * (n + 1) + ix, b = a + 1, c = a + n + 1, d = c + 1;
      split.push(splitsAlongAD(positions[a * 3 + 1], positions[b * 3 + 1], positions[c * 3 + 1], positions[d * 3 + 1]) ? 1 : 0);
    }
    for (let iz = 0; iz < n; iz++) for (let ix = 0; ix < n; ix++) {
      const x = wx + (ix + .5) * step, z = wz + (iz + .5) * step;
      if (exclude && x >= exclude.x0 && x < exclude.x1 && z >= exclude.z0 && z < exclude.z1) continue;
      const a = iz * (n + 1) + ix, b = a + 1, c = a + n + 1, d = c + 1;
      if (split[iz * n + ix]) indices.push(a, c, d, a, d, b);
      else indices.push(a, c, b, b, c, d);
    }
    // (The mixes as bytes, 0-255: the shader reads them as 0-1.)
    const bytes = shares => Uint8Array.from(shares, part => Math.round(part * 255));
    return { position: new Float32Array(positions), normal: new Float32Array(normals), color: new Float32Array(colors), index: new Uint32Array(indices), split: new Uint8Array(split), coarseHeight: new Float32Array(coarseHeights), coarseNormal: new Float32Array(coarseNormals), coarseColor: new Float32Array(coarseColors), ultraHeight: new Float32Array(ultraHeights), makeup: bytes(makeup), coarseMakeup: bytes(coarseMakeup) };
  }
  return { build: terrainGeometry, coarseSample, ultraSample, coarseHeight, ultraHeight };
}
