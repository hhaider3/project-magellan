// What grows or lies at one spot: the rules every region shares (stones where
// the slopes shed them, nothing but rock above the trees), then the region's
// own plants, or the common pines, bushes and cherries (regions.mjs). The
// kinds of prop, and how big each is, are in prop-types.mjs. Pure logic.
import { hash, mix, smoothstep } from './noise.mjs?v=regions-1';
import { SNOW_LINE, TREELINE, TRIES, ROOM, presence, regionsOf } from './regions.mjs?v=regions-1';
import { VARIANT } from './prop-types.mjs?v=regions-1';

export function createPlanting(world, seed) {
  const regions = regionsOf(world).filter(region => region.place), stony = regions.filter(region => region.stone);
  const planted = regions.filter(region => region.plants), crowded = planted.filter(region => region.plants.tries > TRIES);
  const { bush, tree, outcrop, boulder, rock } = VARIANT;
  // How much of each region placed by its climate a spot is, asked for once.
  const presences = (x, z) => new Map(regions.map(region => [region, presence(world, region, x, z)]));
  // The most tries any part of a square needs (all of them are rolled, so a
  // chunk comes out the same every time; growAt skips those a spot doesn't take).
  function triesFor(x0, z0, size) {
    let tries = TRIES;
    for (const region of crowded) for (const [u, v] of [[.5, .5], [0, 0], [1, 0], [0, 1], [1, 1]]) {
      if (presence(world, region, x0 + u * size, z0 + v * size) > 0) tries = Math.max(tries, region.plants.tries);
    }
    return tries;
  }
  // Stone of the country it lies in, as the outcrops are: granite boulders,
  // granite stones in the ranges and a mix of granite and shale in the
  // lowlands, or a region's own (blended across its border by a seeded roll).
  function stoneAt(type, x, z) {
    const roll = hash(Math.round(x * 4), Math.round(z * 4), seed + 157);
    let own = null, share = 0;
    for (const region of stony) { const s = smoothstep(.15, .45, presence(world, region, x, z)); if (s > share) { own = region.stone; share = s; } }
    if (type === 'boulder') return roll < share ? own.boulder : boulder.granite;
    return roll < mix(.35, 1, smoothstep(.1, .35, world.mountainAt(x, z))) * (1 - share) ? rock.granite : own?.rock ?? rock.shale;
  }
  // What grows at try i of a chunk, at { x, z, y, slope }: chance, 0–1, is its
  // roll, and near(metres, only) whether a prop (of those `only` picks) stands
  // that close. Returns { type, variant } with anything of the type's it
  // changes, or null.
  function growAt(i, { x, z, y, slope, chance, here, near }) {
    const mountain = world.mountainAt(x, z), own = planted.find(region => here.get(region) > region.plants.from);
    if (i >= (own?.plants.tries ?? TRIES)) return null;
    let stone = null, dry = 0;
    for (const region of stony) if (here.get(region) > dry) { stone = region.stone; dry = here.get(region); }
    // Outcrops: crags on steep mountain ground, sandstone ledges on mesa
    // walls and desert slopes, slabs on steep hillsides. Big, so spaced out.
    if (slope > .45 && chance < .16 && (mountain > .3 || dry > .3 || slope > .7)) {
      return near(20) ? null : { type: 'outcrop', variant: mountain > .3 ? outcrop.granite : dry > .3 ? stone.outcrop : outcrop.slab };
    }
    if (slope > .9) return null;
    if (near(12, p => p.type === 'outcrop') || near(own?.plants.room ?? ROOM)) return null;
    // Boulders, rocks and scree gather at the foot of slopes, in the ranges
    // and beneath the mesas.
    if ((mountain > .15 || dry > .3) && chance < .45 && world.footOfSlope(x, z, slope) > .35) return { type: chance < .16 ? 'boulder' : mountain > .15 && chance < .32 ? 'scree' : 'rock' };
    // Loose stone on the high, moderately steep mountain slopes.
    if (mountain > .25 && slope > .3 && y > TREELINE - 50 && chance > .8) return { type: 'scree' };
    // Above the treeline: rocks and boulders, and low junipers below the snow.
    const alpine = smoothstep(TREELINE - 30, TREELINE + 10, y);
    if (alpine > .5) {
      if (chance < (y > SNOW_LINE ? .12 : .3)) return { type: chance < .1 ? 'boulder' : 'rock' };
      return y < SNOW_LINE - 10 && chance < .5 ? { type: 'bush', variant: bush.juniper, height: .6 } : null;
    }
    // Stones anywhere, then the region's own plants.
    if (chance < .1 && mountain > .25) return { type: 'boulder' };
    if (chance < (own?.plants.stones ?? .22)) return { type: 'rock' };
    if (own) return own.plants.list.find(plant => chance < plant.under);
    // Cherries line stretches of lowland shore round ponds, lakes and seas.
    const fringe = (key, over) => { for (const [region, share] of here) if (region.fringe[key] !== undefined && over(region.fringe[key], share)) return region.fringe[key]; };
    const shore = mountain < .2 && y < TREELINE - 90 && fringe('cherries', (from, share) => share >= from) === undefined && world.blossomAt(x, z) > .5 ? world.shoreAt(x, z, y) : null, grove = shore !== null;
    const woodland = world.woodlandAt(x, z);
    if (chance < (grove ? .8 : mix(.46, .95, smoothstep(.3, .75, woodland)) * (1 - alpine * 1.6)) && mountain < .95) {
      if (grove) return near(13, p => p.type === 'tree') ? null : { type: 'tree', variant: tree.sakura, water: shore }; // room for the broad crowns
      // Snow-dusted pines on the cold upper slopes and all through the
      // Frostlands, wind-stunted ones at the treeline, and dead snags where
      // the land dries out.
      let upper = smoothstep(TREELINE - 80, TREELINE - 40, y), snags = false;
      for (const [{ fringe: { snowyTrees, deadTrees } }, share] of here) {
        if (snowyTrees) upper = Math.max(upper, smoothstep(...snowyTrees, share) * 1.7);
        if (deadTrees !== undefined && share > deadTrees) snags = true;
      }
      // (A second, independent roll for which tree grows here.)
      const pick = hash(Math.round(x * 4), Math.round(z * 4), seed + 111);
      return { type: 'tree', variant: y > TREELINE - 35 ? tree.stunted : pick < upper * .6 ? tree.snow : snags && pick < .35 || pick < .015 ? tree.dead : undefined };
    }
    return { type: 'bush', variant: fringe('bush', ([, from], share) => share > from)?.[0] ?? (y > TREELINE - 60 ? bush.juniper : undefined) };
  }
  return { presences, triesFor, stoneAt, growAt };
}
