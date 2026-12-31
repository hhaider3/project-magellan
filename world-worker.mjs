import { createWorld, CHUNK, GRID } from './world.mjs?v=forest-1';
import { createTerrain, FAR_GRID, ULTRA_GRID } from './terrain.mjs?v=forest-1';
import { FAR_TYPES, farShape } from './prop-types.mjs?v=forest-1';
import { buildGrass } from './grass-data.mjs?v=forest-1';
import { buildUndergrowth } from './undergrowth-data.mjs?v=forest-1';
import { buildWaterData, buildDistantWater, buildRiverWater } from './water-data.mjs?v=ocean-1';
import { buildSeabed } from './seabed-data.mjs?v=ocean-1';
import { buildBridges } from './bridge-data.mjs?v=classes-2';
import { buildRoadside } from './roadside-data.mjs?v=forest-1';
import { loadRoadsideModels } from './roadside-models.mjs?v=field-1';
import { buildRocks, rockObstacles } from './arches.mjs?v=canyons-1';
import { FAR_SIZE, ULTRA_SIZE } from './streaming-layout.mjs?v=forest-1';
let world, terrain;
// The roadside's models (roadside-models.mjs), fetched lazily only by the
// worker lane that builds near chunks (Worker 1 handles far/horizon/water and
// never blocks on roadside GLBs).
let roadsideModels = null;
const getRoadsideModels = () => roadsideModels ??= loadRoadsideModels((path, tag) => fetch(new URL(`./${path}?v=${tag}`, import.meta.url)).then(response => {
  if (!response.ok) throw new Error(`${path} could not be loaded (${response.status})`);
  return response.arrayBuffer();
}));
self.onmessage = async ({ data: job }) => {
  try {
    const models = job.kind === 'near' ? await getRoadsideModels() : null;
    if (!world || world.seed !== job.seed) { world = createWorld(job.seed); terrain = createTerrain(world); }
    world.setSynthwave(Boolean(job.synthwave)); // its palms and open lakes (world.mjs)
    const start = performance.now();
    if (job.kind === 'distant-water') {
      const water = buildDistantWater(world, terrain, job.x, job.z), { ranges, ...arrays } = water;
      self.postMessage({ ...job, ranges, water: arrays, workMs: performance.now() - start }, Object.values(arrays).map(array => array.buffer));
      return;
    }
    if (job.kind === 'water') {
      const water = buildWaterData(world, job.lake, terrain);
      self.postMessage({ ...job, water, workMs: performance.now() - start }, Object.values(water).map(array => array.buffer));
      return;
    }
    // What grows and swims in the water nearby, a chunk of it at a time.
    if (job.kind === 'seabed') {
      const bed = buildSeabed(world, job.cx * CHUNK, job.cz * CHUNK, CHUNK);
      self.postMessage({ ...job, bed, workMs: performance.now() - start }, Object.values(bed).map(array => array.buffer));
      return;
    }
    const size = job.kind === 'near' ? CHUNK : job.kind === 'ultra' ? ULTRA_SIZE : FAR_SIZE;
    const wx = job.cx * size, wz = job.cz * size;
    const ground = terrain.build(wx, wz, size, job.kind === 'near' ? GRID : job.kind === 'ultra' ? ULTRA_GRID : FAR_GRID);
    // The tile's road maps, for the ground shader to paint its roads from
    // (classes, solid lines, dips, junctions), and its river water (near
    // chunks and far tiles).
    const maps = world.roadMap(wx, wz, size, undefined, job.kind === 'near');
    const result = { ...job, ground, roadMap: maps.map, roadInfo: maps.info };
    if (job.kind !== 'ultra') result.river = buildRiverWater(world, terrain, wx, wz, size, job.kind === 'near' ? 0 : 1, job.kind === 'near' ? 1 : 3);
    if (job.kind === 'near') result.bridges = buildBridges(world, wx, wz, size);
    // Natural arches and towers of rock: what is drawn of them, and (near) what is solid.
    if (job.kind !== 'ultra') {
      const rocks = world.rocksIn(wx, wz, wx + size, wz + size);
      result.rocks = buildRocks(rocks, terrain, wx, wz, job.kind === 'near'); result.rocksAt = rocks.map(({ x, z, form }) => ({ x, z, form }));
      if (job.kind === 'near') result.rockObstacles = rockObstacles(rocks);
    }
    if (job.kind === 'near') {
      if (!job.synthwave) result.grass = buildGrass(world, job.cx, job.cz, ground); // synthwave's grid lies bare
      // (settle: how far each prop's ground moves as it turns into the far tier's.)
      result.props = world.props(job.cx, job.cz).map(p => ({ ...p, settle: terrain.coarseHeight(p.x, p.z) - world.surface(p.x, p.z) }));
      if (!job.synthwave) result.undergrowth = buildUndergrowth(world, job.cx, job.cz, ground, result.props); // a forest's floor, or null
      result.features = world.featuresNear(wx + CHUNK / 2, wz + CHUNK / 2, 100).filter(f => Math.floor(f.x / CHUNK) === job.cx && Math.floor(f.z / CHUNK) === job.cz);
      // Marker posts, guardrails, chevrons and signs (roadside-data.mjs).
      result.roadside = buildRoadside(world, terrain, job.cx, job.cz, models);
    }
    if (job.kind === 'far') {
      // Distant scenery: the same seeded props the near chunks will place, of
      // the types with a far stand-in (with the model each one uses), so each
      // stand-in swaps with its real model in place and the landscape never
      // changes shape.
      const trees = { id: [], type: [], variant: [], x: [], z: [], size: [], turn: [], fineY: [], coarseY: [], ultraY: [] };
      for (let dz = 0; dz < 4; dz++) for (let dx = 0; dx < 4; dx++) {
        for (const p of world.props(job.cx * 4 + dx, job.cz * 4 + dz)) {
          if (!FAR_TYPES.includes(p.type) || !farShape(p.type, p.variant)) continue;
          trees.id.push(p.id); trees.type.push(p.type); trees.variant.push(p.variant ?? -1); trees.x.push(p.x); trees.z.push(p.z); trees.size.push(p.size); trees.turn.push(p.turn);
          trees.fineY.push(p.y); trees.coarseY.push(terrain.coarseHeight(p.x, p.z)); trees.ultraY.push(terrain.ultraHeight(p.x, p.z));
        }
      }
      result.trees = trees;
    }
    result.workMs = performance.now() - start;
    self.postMessage(result, [...Object.values(ground), ...Object.values(result.grass || {}), ...Object.values(result.undergrowth || {}), ...Object.values(result.river || {}), ...Object.values(result.bridges || {}), ...Object.values(result.rocks || {}), ...Object.values(result.roadside?.mesh || {}), ...Object.values(result.roadside?.signs || {}).filter(v => ArrayBuffer.isView(v)), result.roadMap, result.roadInfo].map(array => array.buffer));
  } catch (error) { self.postMessage({ id: job.id, generation: job.generation, error: error.message }); }
};
