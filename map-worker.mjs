// Draws the map's tiles (relief-map.mjs) and finds the lookouts around the
// car. It has a worker of its own, started as you near the first lookout or
// first open the map: a tile takes about 50 ms and the roads of new country
// longer, which would hold up the two workers that build the land ahead.
import { createWorld } from './world.mjs?v=canyons-1';
import { reliefTile, tileRoads, tileSites } from './relief-map.mjs?v=chart-1';
let world = null;
const sent = new Set(); // the roads the game already has
self.onmessage = ({ data: job }) => {
  try {
    world ??= createWorld(job.seed);
    world.setSynthwave(job.synthwave);
    if (job.kind === 'lookouts') {
      const lookouts = world.featuresNear(job.x, job.z, job.radius).filter(site => site.type === 'lookout').map(({ id, type, x, z }) => ({ id, type, x, z }));
      self.postMessage({ kind: job.kind, lookouts });
      return;
    }
    const { tx, tz, step, shades } = job, pixels = reliefTile(world, tx, tz, { step, shades, neon: job.synthwave });
    self.postMessage({ kind: job.kind, tx, tz, pixels, sites: tileSites(world, tx, tz), roads: tileRoads(world, tx, tz, sent) }, [pixels.buffer]);
  } catch (error) { self.postMessage({ kind: job.kind, tx: job.tx, tz: job.tz, error: error.message }); }
};
