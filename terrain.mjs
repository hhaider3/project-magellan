import * as THREE from './vendor/three.module.js';
import { GRID, smoothstep, clamp, cellWeights, splitsAlongAD } from './world.mjs?v=crags-1';
// The far and horizon tiers' grids: fine enough that mountains and cliffs keep
// their shape, and the way the light falls on them, as they come nearer (at
// 24 m and 48 m whole crags and canyon walls moved by up to 30 m).
export const FAR_GRID = 8, ULTRA_GRID = 24;
// Their colours, slower to work out than their heights, come from every third
// or second point, and in the far tier from those between too wherever the
// land is steep or its cover changes (coversOf).
const COVER_EVERY = { [FAR_GRID]: 3, [ULTRA_GRID]: 2 };
import { lakeRadius, offshore } from './lakes.mjs?v=crags-1';
import { SNOW_LINE, TREELINE, MAKEUP, presence, regionsOf } from './regions.mjs?v=crags-1';
import { noise } from './noise.mjs?v=crags-1';
export function createTerrain(world) {
  const seed = world.seed;
  // The common ground's colours, and what each is made of: shares of grass,
  // sand, snow and rock (MAKEUP, regions.mjs). Every point carries its own mix
  // beside its colour, for the ground shader to choose its texture, verges and
  // road cover by. Dry ground and scree count as rock.
  const ground = (color, is) => ({ color: new THREE.Color(color), is: MAKEUP.map(kind => is[kind] ?? 0) });
  const common = { grass: ground('#7e9059', { grass: 1 }), lush: ground('#536e48', { grass: 1 }), dry: ground('#b2a477', { rock: 1 }), alpine: ground('#8f9463', { grass: .5, rock: .5 }),
    sand: ground('#d9b873', { sand: 1 }), scree: ground('#99958b', { rock: 1 }), snow: ground('#e2e5e3', { snow: 1 }) };
  // The beds of lakes, seas and oceans (seabed below).
  const bed = { sand: ground('#f2dcaa', { sand: 1 }), coarse: ground('#d6b988', { sand: .8, rock: .2 }), reef: ground('#927f6d', { rock: 1 }), algae: ground('#66704a', { rock: .7, grass: .3 }), meadow: ground('#5f7443', { grass: 1 }),
    mud: ground('#77705a', { rock: .5, sand: .5 }), silt: ground('#a8a48c', { sand: .7, rock: .3 }), ooze: ground('#5c6066', { sand: .5, rock: .5 }), stone: ground('#6a6d6b', { rock: 1 }) };
  const granite = new THREE.Color('#8e9385'), graniteDark = new THREE.Color('#72776f'), ROCK = MAKEUP.map(kind => kind === 'rock' ? 1 : 0);
  // What each region lays on it (ground, regions.mjs), in the table's order.
  const laid = regionsOf(world).filter(region => region.ground || region.beaches).map((region, at) => {
    const own = region.ground;
    return { region, at, style: own?.style, beaches: region.beaches, ...own && { cover: ground(own.color, own.is), shade: new THREE.Color(own.shade ?? own.color), over: own.over, by: own.by, spread: own.spread, hollows: own.hollows, rock: own.rock?.map(color => new THREE.Color(color)) } };
  });
  const tints = laid.filter(({ style }) => style === 'tint'), patchy = laid.filter(({ style }) => style === 'patches'), drifting = laid.filter(({ style }) => style === 'drifts');
  const rocky = laid.filter(({ rock }) => rock), sheltered = laid.filter(({ hollows = 1 }) => hollows !== 1), beachless = laid.filter(({ beaches }) => beaches);
  // Regions whose rock lies in beds of their own colours (strata.mjs), which
  // the ground shader paints on their steep faces.
  const bedded = laid.filter(({ region }) => region.ground?.beds);
  // And those whose rock lies in level layers; everywhere else it is broken
  // into crags (crags.mjs).
  const layered = laid.filter(({ region }) => region.ground?.layered);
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
  // What covers the bed of open water, by its depth and what grows there
  // (seabed-data.mjs plants the same patches): pale sand and meadows in the
  // shallows, coral rubble round the reefs, silt and then ooze in the dark,
  // bare stone wherever it is steep.
  function seabed(x, z, h, lake, slope) {
    const depth = lake.level - h, reef = world.reefAt(x, z), blotch = noise(x / 19 + 5, z / 19, seed + 24);
    const base = lake.sea ? bed.sand : bed.mud;
    tmpColor.copy(base.color); made.set(base.is);
    lay(bed.coarse, smoothstep(.45, .75, blotch) * .5);
    lay(bed.meadow, world.meadowAt(x, z) * smoothstep(1, 2.4, depth) * (1 - smoothstep(9, 15, depth)) * .72);
    lay(bed.reef, smoothstep(.12, .6, reef) * smoothstep(2, 4, depth) * (lake.sea ? .85 : .5));
    lay(bed.algae, smoothstep(.12, .6, reef) * smoothstep(.4, .7, noise(x / 9, z / 9 + 3, seed + 25)) * smoothstep(2, 4, depth) * .7);
    lay(bed.silt, smoothstep(28, 62, depth) * (.9 - .5 * reef));
    lay(bed.ooze, smoothstep(70, 130, depth) * .8);
    lay(bed.stone, smoothstep(.45, .85, slope) * .9);
  }
  // What covers the ground at a point: its colour, what it is made of, and how
  // much its rock lies in beds and how much in crags, put in place i of a
  // tile's (coversOf). step: the tile's grid (m).
  function cover(x, z, step, { color, made: makeup, beds, crags }, i) {
    // Colour (rock, scree, snow, sunny slopes) follows the lie of the land over
    // 24 m on every tier, so the small ripples of a mountainside don't stripe it
    // grass and rock column by column, and colours stay put as the tiers swap.
    const h = world.height(x, z), delta = step === GRID ? 4 : step, across = (dx, dz) => world.height(x + dx, z + dz) - world.height(x - dx, z - dz);
    const gx = across(delta, 0) / (2 * delta), gz = across(0, delta) / (2 * delta);
    // (On the far tier's 8 m grid the points 12 m off lie between its own: halfway between those 8 and 16 m off is as good.)
    const over24 = (dx, dz) => (step === FAR_GRID ? (across(dx * 8, dz * 8) + across(dx * 16, dz * 16)) / 2 : across(dx * 12, dz * 12)) / 24;
    const wx = over24(1, 0), wz = over24(0, 1);
    const slope = Math.hypot(wx, wz), under = world.lakeAt?.(x, z);
    if (under && h < under.level - 1.6) {
      seabed(x, z, h, under, slope);
      color[i * 3] = tmpColor.r; color[i * 3 + 1] = tmpColor.g; color[i * 3 + 2] = tmpColor.b; makeup.set(made, i * 4); beds[i] = crags[i] = 0;
      return;
    }
    const mountain = world.mountainAt(x, z);
    for (const { region, at } of laid) share[at] = presence(world, region, x, z, h);
    // 1 facing the midday sun, -1 facing away (flat ground counts as neither).
    const sunny = clamp(-(wx * sunX + wz * sunZ) / (slope + .05), -1, 1) * smoothstep(.05, .3, slope);
    // Grass: lusher in the woods, with smooth drier patches, drier on sunny
    // slopes, turning to alpine meadow above the trees.
    tmpColor.copy(common.grass.color); made.set(common.grass.is);
    const patches = noise(x / 70, z / 70, seed + 18) * .6 + noise(x / 23 + 4.1, z / 23, seed + 19) * .4;
    // (A forest's floor is of two colours, moss and fallen needles.)
    for (const { at, cover, shade, over, by } of tints) if (share[at] > over[0]) lay({ color: rockColor.copy(cover.color).lerp(shade, smoothstep(.38, .62, patches) * .85), is: cover.is }, smoothstep(over[0], over[1], share[at]) * by);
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
    for (const { at, cover, spread } of patchy) lay(cover, smoothstep(edgeAt - .1, edgeAt + .1, share[at] * spread));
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
    const climb = Math.hypot(gx, gz) * (step === ULTRA_GRID ? 48 : GRID) * .25, legible = 1 - smoothstep(.9, 1.8, climb);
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
    const lake = under;
    // (No sandy beaches round the Frostlands' frozen lakes: snow lies to the ice.)
    if (lake) {
      let beach = (1 - smoothstep(lake.ocean ? 2.5 : .5, lake.ocean ? 6.5 : 3.8, h - lake.level)) * (lake.ocean ? 1 - smoothstep(70, 190, offshore(lake, x, z)) : 1 - smoothstep(1.05, lake.sea ? 1.3 : 1.4, lakeRadius(lake, x, z))) * .84;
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
    let bedding = 0;
    for (const { at } of bedded) bedding = Math.max(bedding, smoothstep(.12, .45, share[at]));
    // (Layered as soon as its colour shows: cracks across sandstone would look wrong.)
    let craggy = 1;
    for (const { at } of layered) craggy = Math.min(craggy, 1 - smoothstep(.1, .5, share[at]));
    color[i * 3] = tmpColor.r; color[i * 3 + 1] = tmpColor.g; color[i * 3 + 2] = tmpColor.b; makeup.set(made, i * 4); beds[i] = bedding; crags[i] = craggy;
  }
  // The land on a square of n × n cells of step metres: the height at each
  // corner and which way the ground faces there (over a cell either side).
  function gridOf(x0, z0, n, step) {
    const wide = n + 3, around = new Float64Array(wide * wide), heights = new Float64Array((n + 1) ** 2), normals = new Float32Array((n + 1) ** 2 * 3);
    for (let iz = 0; iz < wide; iz++) for (let ix = 0; ix < wide; ix++) {
      if ((ix % (n + 2) || iz % (n + 2))) around[iz * wide + ix] = world.height(x0 + (ix - 1) * step, z0 + (iz - 1) * step); // (not the four corners outside it)
    }
    for (let iz = 0, i = 0; iz <= n; iz++) for (let ix = 0; ix <= n; ix++, i++) {
      const at = (iz + 1) * wide + ix + 1, gx = (around[at + 1] - around[at - 1]) / (2 * step), gz = (around[at + wide] - around[at - wide]) / (2 * step), length = Math.hypot(gx, 1, gz);
      heights[i] = around[at]; normals[i * 3] = -gx / length; normals[i * 3 + 1] = 1 / length; normals[i * 3 + 2] = -gz / length;
    }
    return { x0, z0, n, step, heights, normals };
  }
  // Where a point lies on a grid, as its triangles are drawn (cellWeights):
  // the corners of its square and how much of each (corner, weight).
  const corner = [0, 0, 0, 0];
  let weight = corner;
  function locate({ x0, z0, n, step, heights }, x, z) {
    const u = (x - x0) / step, v = (z - z0) / step, ix = Math.min(n - 1, Math.floor(u)), iz = Math.min(n - 1, Math.floor(v)), a = iz * (n + 1) + ix;
    corner[0] = a; corner[1] = a + 1; corner[2] = a + n + 1; corner[3] = a + n + 2;
    weight = cellWeights(u - ix, v - iz, heights[a], heights[a + 1], heights[a + n + 1], heights[a + n + 2]);
  }
  // Blends values (size numbers a corner) for the point just located.
  function blend(values, size, out, at) {
    for (let k = 0; k < size; k++) out[at + k] = values[corner[0] * size + k] * weight[0] + values[corner[1] * size + k] * weight[1] + values[corner[2] * size + k] * weight[2] + values[corner[3] * size + k] * weight[3];
  }
  // The covers at every point of a grid. The coarser tiers' are worked out at
  // every few points and blended between them; but where a far tile's square of
  // them is steep, or they differ, at those between too, so that rock and snow
  // lie as they do in the near chunks and nothing seems to change shape as the
  // one turns into the other. (Most of the plains is even, and quick.)
  const emptyCovers = count => ({ color: new Float32Array(count * 3), made: new Float32Array(count * 4), beds: new Float32Array(count), crags: new Float32Array(count) });
  function coversOf({ x0, z0, n, step, heights }) {
    const side = n + 1, covers = emptyCovers(side * side), every = COVER_EVERY[step] ?? 1;
    // (Synthwave's ground shader paints the land itself, game.mjs: it needs none.)
    if (world.isSynthwave?.()) return covers;
    const work = (ix, iz) => cover(x0 + ix * step, z0 + iz * step, step, covers, iz * side + ix);
    for (let iz = 0; iz <= n; iz += every) for (let ix = 0; ix <= n; ix += every) work(ix, iz);
    if (every === 1) return covers;
    const { color, made, beds, crags } = covers, known = new Uint8Array(side * side), squares = [];
    const apart = (values, size, k) => {
      const a = values[corner[0] * size + k], b = values[corner[1] * size + k], c = values[corner[2] * size + k], d = values[corner[3] * size + k];
      return Math.max(a, b, c, d) - Math.min(a, b, c, d);
    };
    const even = () => {
      if (apart(heights, 1, 0) > .2 * every * step) return false;
      for (let k = 0; k < 4; k++) if (apart(made, 4, k) > .12 || k < 3 && apart(color, 3, k) > .04) return false;
      return true;
    };
    const square = (ix, iz) => { const a = iz * side + ix; corner[0] = a; corner[1] = a + every; corner[2] = a + every * side; corner[3] = a + every * side + every; return a; };
    for (let iz = 0; iz < n; iz += every) for (let ix = 0; ix < n; ix += every) {
      const a = square(ix, iz);
      for (const i of corner) known[i] = 1;
      if (step !== FAR_GRID || even()) { squares.push(ix, iz); continue; }
      for (let j = 0; j <= every; j++) for (let i = 0; i <= every; i++) { const p = a + j * side + i; if (!known[p]) { known[p] = 1; work(ix + i, iz + j); } }
    }
    weight = [0, 0, 0, 0];
    for (let q = 0; q < squares.length; q += 2) {
      const a = square(squares[q], squares[q + 1]);
      for (let j = 0; j <= every; j++) for (let i = 0; i <= every; i++) {
        const p = a + j * side + i, u = i / every, v = j / every;
        if (known[p]) continue;
        known[p] = 1; weight[0] = (1 - u) * (1 - v); weight[1] = u * (1 - v); weight[2] = (1 - u) * v; weight[3] = u * v;
        blend(color, 3, color, p * 3); blend(made, 4, made, p * 4); blend(beds, 1, beds, p); blend(crags, 1, crags, p);
      }
    }
    return covers;
  }
  // The surface a coarser tier actually draws: its grid's triangles, split the
  // same way as the rendered index buffers.
  function gridHeight(x, z, step) {
    const ix = Math.floor(x / step) * step, iz = Math.floor(z / step) * step;
    const u = (x - ix) / step, v = (z - iz) / step;
    const a = world.height(ix, iz), b = world.height(ix + step, iz), c = world.height(ix, iz + step), d = world.height(ix + step, iz + step);
    const w = cellWeights(u, v, a, b, c, d);
    return a * w[0] + b * w[1] + c * w[2] + d * w[3];
  }
  const coarseHeight = (x, z) => gridHeight(x, z, FAR_GRID), ultraHeight = (x, z) => gridHeight(x, z, ULTRA_GRID);
  // A tile's mesh, with what it blends to with distance: a near chunk to the
  // far tier's surface (coarse…), a far tile to the horizon tier's (ultra…).
  function terrainGeometry(wx, wz, size, step) {
    const n = Math.round(size / step), side = n + 1, count = side * side, near = step === GRID;
    const own = gridOf(wx, wz, n, step), covers = coversOf(own);
    const next = near ? FAR_GRID : step === FAR_GRID ? ULTRA_GRID : 0, beyond = next ? gridOf(wx, wz, Math.round(size / next), next) : own;
    const position = new Float32Array(count * 3), beyondHeight = new Float32Array(count), beyondNormal = next ? new Float32Array(count * 3) : null;
    // (A near chunk's covers as the far tier has them are its own, at that tier's points.)
    const distant = next ? emptyCovers(count) : covers, from = near ? emptyCovers(beyond.heights.length) : next ? coversOf(beyond) : null, skip = next / step;
    if (near) for (let i = 0; i < beyond.heights.length; i++) {
      const p = Math.floor(i / (beyond.n + 1)) * skip * side + i % (beyond.n + 1) * skip;
      from.color.set(covers.color.subarray(p * 3, p * 3 + 3), i * 3); from.made.set(covers.made.subarray(p * 4, p * 4 + 4), i * 4); from.beds[i] = covers.beds[p];
    }
    for (let iz = 0, i = 0; iz <= n; iz++) for (let ix = 0; ix <= n; ix++, i++) {
      position[i * 3] = ix * step; position[i * 3 + 1] = own.heights[i]; position[i * 3 + 2] = iz * step;
      if (!next) { beyondHeight[i] = own.heights[i]; continue; }
      locate(beyond, wx + ix * step, wz + iz * step);
      blend(beyond.heights, 1, beyondHeight, i); blend(beyond.normals, 3, beyondNormal, i * 3);
      blend(from.color, 3, distant.color, i * 3); blend(from.made, 4, distant.made, i * 4); blend(from.beds, 1, distant.beds, i);
    }
    // Which diagonal each square is split along (the far tiers rebuild their
    // index lists as nearer tiles come and go, with this).
    const split = new Uint8Array(n * n), index = new Uint16Array(n * n * 6);
    for (let iz = 0, q = 0; iz < n; iz++) for (let ix = 0; ix < n; ix++, q++) {
      const a = iz * side + ix, b = a + 1, c = a + side, d = c + 1;
      split[q] = splitsAlongAD(position[a * 3 + 1], position[b * 3 + 1], position[c * 3 + 1], position[d * 3 + 1]) ? 1 : 0;
      index.set(split[q] ? [a, c, d, a, d, b] : [a, c, b, b, c, d], q * 6);
    }
    // (The mixes as bytes, 0-255: the shader reads them as 0-1. The beds: its
    // own, the far tier's and the horizon's. Graphics hardware likes four a
    // point, so the crags go with them: one for every tier, as they change only
    // from region to region.)
    const bytes = shares => Uint8Array.from(shares, part => Math.round(part * 255));
    const beds = new Uint8Array(count * 4);
    for (let i = 0; i < count; i++) { beds[i * 4] = Math.round(covers.beds[i] * 255); beds[i * 4 + 1] = Math.round((near ? distant : covers).beds[i] * 255); beds[i * 4 + 2] = Math.round(distant.beds[i] * 255); beds[i * 4 + 3] = Math.round(covers.crags[i] * 255); }
    const mesh = { position, normal: own.normals, color: covers.color, index, split, makeup: bytes(covers.made), beds };
    if (near) return { ...mesh, coarseHeight: beyondHeight, coarseNormal: beyondNormal, coarseColor: distant.color, coarseMakeup: bytes(distant.made) };
    // (What a tier has no second version of, the renderer reads twice: geometryFromData.)
    return next ? { ...mesh, coarseHeight: Float32Array.from(own.heights), ultraHeight: beyondHeight, ultraNormal: beyondNormal, ultraColor: distant.color, ultraMakeup: bytes(distant.made) } : { ...mesh, coarseHeight: beyondHeight };
  }
  return { build: terrainGeometry, coarseHeight, ultraHeight };
}
