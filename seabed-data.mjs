// What grows on the bed of every pond, sea and ocean, worked out in the
// worker a chunk at a time, and only near the water (game.mjs asks for it from
// some way off, so that it is there before one is; reef.mjs draws it). Habitats go by depth and by the seeded
// patches in oceans.mjs: seagrass meadows in the shallows, coral reefs and
// kelp forests down to about 40 m, sparse fans and sponges below them, and
// life that makes its own light in the dark. Pure logic, no renderer.
import { hash, mix, noise, smoothstep } from './noise.mjs?v=regions-1';

// Everything that grows, in the order its places are stored (reef-models.mjs
// has their shapes). reach: how far off the smallest and largest are drawn (m).
export const FLORA = ['rock', 'staghorn', 'brain', 'table', 'fan', 'sponge', 'finger', 'anemone', 'kelp', 'grass', 'lettuce', 'starfish', 'urchin', 'glow', 'weed'];
export const FLORA_STRIDE = 8; // x, y, z, size, turn, stretch, tint (0xrrggbb), phase
const KIND = Object.fromEntries(FLORA.map((name, i) => [name, i]));
// The swimmers a chunk is home to: x, y, z, kind, count, spread, phase, tint.
export const SWIMMERS = ['shoal', 'reef fish', 'jellyfish', 'ray'];
export const SWIMMER_STRIDE = 8;

const rgb = hex => parseInt(hex.slice(1), 16);
const TINTS = {
  coral: ['#e2725a', '#d9578a', '#a666c9', '#e8a14a', '#e6cf74', '#5fb7a7', '#c98663', '#7f86dd'].map(rgb),
  massive: ['#b08a54', '#8f9a56', '#a7715c', '#c2a572', '#7d8f7a'].map(rgb),
  fan: ['#a43f8f', '#d2563f', '#e09a35', '#7a4bb0', '#c43a5c'].map(rgb),
  sponge: ['#e0a62f', '#c9563b', '#8d5fb5', '#d98fa8', '#5f8fc4'].map(rgb),
  anemone: ['#d98fb0', '#8fc79a', '#e0c08a', '#b58ae0'].map(rgb),
  rock: ['#7b7368', '#6d6a60', '#867a6e', '#6a7064'].map(rgb),
  kelp: ['#8a8a2e', '#7a7f2c', '#96862f'].map(rgb),
  grass: ['#5f8f3c', '#6f9a45', '#4f8246'].map(rgb),
  weed: ['#5c8a3a', '#7a9440', '#48793f', '#8a7a3c'].map(rgb),
  star: ['#e2662e', '#c8323f', '#e0a23a', '#6a7fd0'].map(rgb),
  urchin: ['#2c2236', '#4a2140', '#2a2f44'].map(rgb),
  glow: ['#39e6ff', '#57ffb8', '#7d7bff', '#ff6fd8'].map(rgb),
};
const pick = (list, roll) => list[Math.max(0, Math.min(list.length - 1, Math.floor(roll * list.length)))];

// ground: a chunk is size metres square from (wx, wz).
export function buildSeabed(world, wx, wz, size) {
  const seed = world.seed + 5200, plants = FLORA.map(() => []), swimmers = [];
  const add = (kind, x, y, z, big, turn, stretch, tint, phase) => plants[KIND[kind]].push(x, y, z, big, turn, stretch, tint, phase);
  // Steps through a chunk's share of a jittered grid (the same points
  // whichever chunk asks), with the water over each point.
  function each(step, salt, grow) {
    for (let iz = Math.ceil(wz / step); iz * step < wz + size; iz++) for (let ix = Math.ceil(wx / step); ix * step < wx + size; ix++) {
      const roll = k => hash(ix, iz, seed + salt * 40 + k), x = (ix + (roll(0) - .5) * .9) * step, z = (iz + (roll(1) - .5) * .9) * step;
      const water = world.waterAt(x, z);
      if (water && water.depth > 1.1 && water.lake) grow(x, z, water, roll);
    }
  }
  // Fresh ponds grow weeds, with only pockets of coral; seas and oceans the lot.
  const saltOf = lake => lake.sea ? 1 : .42;
  // Out on open sand, little reefs of their own: a boulder or two and what
  // has settled on them, every forty metres or so.
  const PATCH = 38;
  function patch(x, z) {
    const ix = Math.floor(x / PATCH), iz = Math.floor(z / PATCH), roll = k => hash(ix, iz, seed + 300 + k);
    if (roll(0) > .72) return 0;
    const wide = 3.2 + 6.5 * roll(1) ** 1.5, room = PATCH - wide * 2;
    return 1 - smoothstep(wide * .45, wide, Math.hypot(x - ix * PATCH - wide - roll(2) * room, z - iz * PATCH - wide - roll(3) * room));
  }
  const reefHere = (x, z, lake) => lake.sea ? Math.max(world.reefAt(x, z), .9 * patch(x, z)) : smoothstep(.55, .95, world.reefAt(x, z)) * world.reefAt(x, z);
  // Which corals an area favours: thickets of one kind, not an even mixture.
  const species = (x, z) => noise(x / 17 + 3.7, z / 17, seed + 1) * .72 + noise(x / 6, z / 6 - 5.2, seed + 2) * .28;
  const current = Math.PI * 2 * hash(1, 2, seed); // sea fans stand across it

  // The framework: boulders crowned with coral, tables, great fans and kelp.
  each(4.4, 1, (x, z, { level, depth, lake }, roll) => {
    const salt = saltOf(lake), y = level - depth, turn = roll(2) * 6.283, kelp = world.kelpAt(x, z);
    // A steep wall carries growth of its own, fans and sponges, far down.
    const steep = lake.sea && depth > 20 ? Math.hypot(world.groundSurface(x + 3, z) - y, world.groundSurface(x, z + 3) - y) / 3 : 0, wall = smoothstep(.3, .75, steep) * smoothstep(96, 60, depth);
    const reef = Math.max(reefHere(x, z, lake), .6 * wall);
    // A boulder sits as low as the ground on its downhill side asks.
    const sunk = big => { let low = y; for (let k = 0; k < 4; k++) low = Math.min(low, world.groundSurface(x + Math.sin(k * 1.571) * big * .85, z + Math.cos(k * 1.571) * big * .85)); return y - big * .22 - (y - low) * .8; };
    if (depth > 62 && roll(12) > wall * .8) {
      // The dark: bare rock here and there, and whips and pens that glow.
      const oasis = noise(x / 46, z / 46, seed + 3) + .06;
      if (roll(3) < .05 + .2 * smoothstep(.55, .75, oasis)) { const big = .5 + 1.7 * roll(4) ** 2; add('rock', x, sunk(big), z, big, turn, .6 + .6 * roll(5), pick(TINTS.rock, roll(6)), roll(7)); }
      if (roll(8) < .4 * smoothstep(.5, .72, oasis) * smoothstep(62, 85, depth)) {
        const tint = pick(TINTS.glow, roll(9) < .22 ? roll(5) : noise(x / 27, z / 27, seed + 4) * 1.5 - .25);
        for (let k = 0; k < 3; k++) { const px = x + (roll(10 + k) - .5) * 3.4, pz = z + (roll(14 + k) - .5) * 3.4; add('glow', px, world.groundSurface(px, pz), pz, .5 + 1.1 * roll(18 + k), roll(22 + k) * 6.283, .8 + .7 * roll(26 + k), tint, roll(30 + k)); }
      }
      return;
    }
    if (depth < 2.6) return;
    const ledge = Math.max(smoothstep(62, 34, depth), .8 * wall); // fewer and fewer below the light
    if (kelp > .2 && depth > 6.5 && depth < 34 && roll(3) < kelp * .62 * (1 - .5 * reef)) {
      // Kelp stands up most of the way to the light, streaming at the top.
      if (lake.sea) add('kelp', x, y - .1, z, 1, turn, Math.min(depth - 1.2, 9 + 13 * roll(4)), pick(TINTS.kelp, roll(6)), roll(7));
      else add('weed', x, y - .1, z, 1 + .5 * roll(5), turn, Math.min(depth - 1, 2.5 + 5 * roll(4)) / 3, pick(TINTS.weed, roll(6)), roll(7));
      return;
    }
    if (roll(3) > (.12 + .84 * reef) * mix(.3, 1, ledge) * mix(.55, 1, salt)) return;
    const kind = species(x, z), shade = roll(6);
    if (roll(8) < .42) {
      const big = Math.min(depth * .3, .8 + 1.5 * roll(4) ** 1.6), tall = .55 + .4 * roll(5), base = sunk(big);
      add('rock', x, base, z, big, turn, tall, pick(TINTS.rock, shade), roll(7));
      // Its crown: corals rooted over the top of it.
      const crown = Math.round(reef * (3 + 6 * roll(9)) * ledge);
      for (let k = 0; k < crown; k++) {
        const a = roll(10 + k) * 6.283, out = (.15 + .6 * roll(16 + k)) * big, top = base + Math.sqrt(Math.max(.05, 1 - (out / big) ** 2)) * big * tall * .9;
        const which = (kind + .3 * roll(22 + k)) % 1, one = which < .3 ? 'staghorn' : which < .45 ? 'finger' : which < .62 ? 'lettuce' : which < .8 ? 'anemone' : 'sponge';
        add(one, x + Math.sin(a) * out, top - .05, z + Math.cos(a) * out, .34 + .5 * roll(28 + k), roll(34 + k) * 6.283, .8 + .5 * roll(4), pick(one === 'sponge' ? TINTS.sponge : one === 'anemone' ? TINTS.anemone : TINTS.coral, roll(35 - k)), roll(30 + k));
      }
      return;
    }
    if (depth > 26 && roll(9) < .6 || kind > .66) add('fan', x, y - .05, z, 1.1 + 1.5 * roll(4), current + (roll(5) - .5) * .9, .85 + .4 * roll(7), pick(TINTS.fan, shade), roll(10));
    else if (kind < .36) add('staghorn', x, y - .08, z, 1 + 1.3 * roll(4), turn, .7 + .4 * roll(5), pick(TINTS.coral, noise(x / 24, z / 24, seed + 5) * 1.2 - .1), roll(7));
    else if (kind < .46) add('brain', x, y - .1, z, .7 + 1.3 * roll(4) ** 1.5, turn, .75 + .25 * roll(5), pick(TINTS.massive, shade), roll(7));
    else if (kind < .57) add('table', x, y - .1, z, 1.1 + 1.6 * roll(4), turn, .7 + .5 * roll(5), pick(TINTS.coral, noise(x / 30 + 9, z / 30, seed + 6) * 1.2 - .1), roll(7));
    else add('sponge', x, y - .06, z, .8 + .9 * roll(4), turn, .8 + .6 * roll(5), pick(TINTS.sponge, shade), roll(7));
  });

  // The undergrowth: smaller corals filling the reef, and meadows.
  each(2.1, 2, (x, z, { level, depth, lake }, roll) => {
    if (depth > 46) return;
    const reef = reefHere(x, z, lake), y = level - depth, turn = roll(2) * 6.283;
    const shallow = smoothstep(46, 22, depth);
    if (depth > 2.2 && roll(3) < reef * .78 * mix(.25, 1, shallow)) {
      const kind = species(x + 4, z), big = .26 + .56 * roll(4) ** 1.4, tint = pick(TINTS.coral, noise(x / 11, z / 11 + 6, seed + 7) * 1.3 - .15);
      const one = kind < .32 ? 'staghorn' : kind < .42 ? 'finger' : kind < .5 ? 'brain' : kind < .6 ? 'lettuce' : kind < .68 ? 'anemone' : kind < .8 ? 'table' : 'fan';
      add(one, x, y - .04, z, one === 'fan' ? big * 1.5 : big, one === 'fan' ? current + (roll(5) - .5) : turn, .75 + .5 * roll(5), one === 'brain' ? pick(TINTS.massive, roll(6)) : one === 'anemone' ? pick(TINTS.anemone, roll(6)) : one === 'fan' ? pick(TINTS.fan, roll(6)) : tint, roll(7));
      return;
    }
    if (!lake.sea && depth > 2 && depth < 17 && roll(8) < .3 * smoothstep(.35, .6, noise(x / 21, z / 21, seed + 8))) add('weed', x, y - .06, z, .6 + .6 * roll(4), turn, Math.min(depth - .8, 1 + 3.4 * roll(5) ** 1.5) / 3 / (.6 + .6 * roll(4)) + .15, pick(TINTS.weed, noise(x / 30, z / 30, seed + 9)), roll(7));
    else if (depth > 4 && roll(9) < .012 + .03 * reef) add('starfish', x, y + .02, z, .16 + .2 * roll(4), turn, 1, pick(TINTS.star, roll(6)), roll(7));
    else if (depth > 3 && roll(9) > .985 - .03 * reef) add('urchin', x, y + .04, z, .16 + .14 * roll(4), turn, 1, pick(TINTS.urchin, roll(6)), roll(7));
  });
  each(1.25, 3, (x, z, { level, depth, lake }, roll) => {
    if (depth > 15) return;
    const meadow = world.meadowAt(x, z) * smoothstep(15, lake.sea ? 8 : 11, depth);
    if (roll(3) < .05 + meadow * .8) add('grass', x, level - depth - .04, z, .55 + .65 * roll(4), roll(2) * 6.283, (.6 + .8 * roll(5)) * Math.min(1, depth / 2.6), pick(TINTS.grass, noise(x / 34, z / 34, seed + 10)), roll(7));
  });

  // Swimmers: a shoal or two to every chunk of deep enough water, clouds of
  // small fish over each reef, rays over the sand, drifts of jellyfish.
  for (let k = 0; k < 22; k++) {
    const roll = i => hash(Math.round(wx / size) * 32 + k, Math.round(wz / size), seed + 600 + i), x = wx + roll(0) * size, z = wz + roll(1) * size, water = world.waterAt(x, z);
    if (!water?.lake || water.depth < 4.5) continue;
    const { depth, level, lake } = water, reef = reefHere(x, z, lake), bed = level - depth;
    const swim = (kind, above, count, spread, tint) => swimmers.push(x, Math.min(level - 1.4, bed + above), z, SWIMMERS.indexOf(kind), count, spread, roll(9), tint);
    if (k < 16) { if (depth < 48 && roll(2) < .12 + reef) swim('reef fish', 1.4 + 2.4 * roll(3), Math.round(9 + 16 * roll(4)), 2.8 + 3 * roll(5), pick(REEF_FISH, roll(6))); }
    else if (k < 19) { if (depth > 6.5 && roll(2) < (lake.sea ? .62 : .5)) swim('shoal', depth * (.25 + .45 * roll(3)), Math.round(34 + 60 * roll(4)), Math.min(depth * .3, 3 + 4 * roll(5)), pick(SHOAL, roll(6))); }
    else if (k === 19) { if (lake.sea && depth > 9 && roll(2) < (depth > 60 ? .55 : .24)) swim('jellyfish', depth > 60 ? 4 + 22 * roll(3) : depth * (.35 + .4 * roll(3)), Math.round(4 + 9 * roll(4)), 8 + 9 * roll(5), pick(depth > 60 ? TINTS.glow : JELLIES, roll(6))); }
    else if (lake.sea && depth > 7 && depth < 70 && roll(2) < .3) swim('ray', 2 + Math.min(8, depth * .3) * roll(3), 1 + Math.floor(2.4 * roll(4)), 14 + 12 * roll(5), pick(RAYS, roll(6)));
  }

  const counts = new Uint32Array(FLORA.length), places = new Float32Array(plants.reduce((sum, list) => sum + list.length, 0));
  let at = 0;
  plants.forEach((list, i) => { counts[i] = list.length / FLORA_STRIDE; places.set(list, at); at += list.length; });
  return { counts, places, swimmers: new Float32Array(swimmers) };
}
const REEF_FISH = ['#f2b72c', '#ef7a2d', '#3f86e8', '#e84f8a', '#f2e05a', '#8a5fe0'].map(rgb), SHOAL = ['#b9cdd6', '#a8c4cf', '#c9cfb4', '#8fb4d6'].map(rgb);
const JELLIES = ['#f0c9e4', '#d9e4ff', '#ffd9b8'].map(rgb), RAYS = ['#3d4a58', '#5a5448', '#2f3b4a'].map(rgb);
