// Every kind of prop that grows or lies on the land, in one table: its models,
// how big it is, how it breaks and what it looks like from afar. The world
// (which plants them), the model library, the far stand-ins, crashes, debris
// and sounds all read it from here. No browser or renderer needed.
//
// To add a model: put its file in assets/nature/field-props/nature (named for
// the asset in it, see field-props.mjs) and a line in its type's `models`,
// after the others, with the name regions ask for it by (`as`, regions.mjs).
// To add a type: a new entry, with a stand-in shape from game.mjs
// (standinShapes) as `far`.
//
// models    the everyday ones first: a prop with no variant is one of the
//           first `everyday` of them (all, if unset), picked by its place.
//           A model may have its own radius, height or far shape, or be
//           another's (`of`) in a color of its own, needing no file.
// scale     how many times the prop's rolled size the model is drawn at
// radius    what a car hits, and height, both × the rolled size (m)
// low       a height that doesn't grow with size (m)
// bump      the radius a car or wing meets where `radius` is 0
// footprint [radius, bulge allowed] × size: low, wide props sit flat (world.mjs)
// far       its stand-in's shape, or 'own' for a far model of its own (named for
//           it, with _Far); without one it only fades out
// swap      how far off it gives way to that stand-in, or fades (m), and over
//           how many metres further its kind spreads that; below SWAP_LOW they
//           do on Low too, where the rest have no stand-ins (game.mjs)
// shade     how dark its foot is, and how high that reaches (nature-models.mjs)
// tall      a tree: its crown is shaded as one, and its stand-in keeps the
//           model's height; or sparse, is mostly air (game.mjs, fitStandins)
// taper     how much of its radius a trunk loses by the top (0: none)
// long      half the length of a trunk lying along its z, × size
// breaks    the speed a car smashes it at (m/s; a model may have its own),
//           the sound it makes
//           (break-audio.mjs), and dip, how far the music drops for it
// wing      what a wing meets: how far it reaches × size, and what the strike
//           does to the plane (flight-motion.mjs)
// debris    its pieces: how many, their colours and shape (debris.mjs)
// cuts      where along its z a log breaks into lengths, and wood, the colour
//           it is inside (nature-models.mjs, logSections)
// Cherries stand twice a pine's height of trunk and crown, along the shores.
export const SAKURA_HEIGHT = 10.2;
export const SWAP = [260, 80], SWAP_LOW = 255;
const STONE_PIECES = { count: 12, color: '#92958a' }, REDWOOD_PIECES = { count: 36, color: '#8a4d35', leaves: '#b7896c', splinters: true };
export const PROP_TYPES = {
  tree: {
    models: [
      { name: 'Pine_Alpine' }, { name: 'Pine_Windswept' }, { name: 'Pine_Snow', as: 'snow' }, { name: 'Pine_Stunted', as: 'stunted', height: 3.4 },
      { name: 'Tree_Dead', as: 'dead', height: 5.8, far: 'snag' }, { name: 'Sakura_Blossom', as: 'sakura', radius: .6, height: SAKURA_HEIGHT, far: 'blossom' },
      { name: 'Maple_Vine', as: 'vine', height: 4.6, far: null, swap: [140, 50] }, { name: 'Hemlock_Young', as: 'sapling', height: 5.5, far: null, swap: [140, 50] },
    ],
    everyday: 2, radius: .24, height: 6.8, far: 'tree', tall: true, shade: [.62, 1.2],
    breaks: 18, sound: 'tree', dip: .45, wing: { reach: 1.25, cone: true, scrub: .93, yaw: .16, roll: .22 },
    debris: { count: 6, color: '#91724c', leaves: '#426547', splinters: true },
  },
  cactus: {
    models: [{ name: 'Cactus_Saguaro' }, { name: 'Cactus_Forked' }],
    radius: .38, height: 4.7, far: 'cactus', shade: [.7, .8],
    breaks: 18, sound: 'cactus', dip: .25, wing: { reach: .8, scrub: .96, yaw: .08, roll: .1 },
    debris: { count: 12, color: '#63824b', tall: 2.4 },
  },
  rock: {
    models: [{ name: 'Rock_Granite', as: 'granite' }, { name: 'Rock_Shale', as: 'shale' }, { name: 'Rock_Redstone', as: 'redstone', of: 'Rock_Shale', color: '#b9683f' }, { name: 'Rock_Mossy', as: 'mossy', of: 'Rock_Granite', color: '#56623f' }],
    everyday: 2, radius: 0, height: .65, bump: .55, footprint: [.9, .18], far: 'rock', shade: [.6, .35],
    breaks: 18, sound: 'rock', dip: .25, wing: { reach: .55, scrub: .95, yaw: .1, roll: .14 },
    debris: STONE_PIECES,
  },
  boulder: {
    models: [{ name: 'Boulder_Granite', as: 'granite' }, { name: 'Boulder_Sandstone', as: 'sandstone' }, { name: 'Boulder_Mossy', as: 'mossy' }],
    everyday: 2, scale: 2.3, radius: 1.5, height: 2.6, footprint: [.85, .12], far: 'boulder', shade: [.58, .9],
    breaks: 26, sound: 'boulder', dip: .45, wing: { reach: 1.5, heavy: true, scrub: .8, yaw: .3, roll: .35 },
    debris: STONE_PIECES,
  },
  bush: {
    models: [{ name: 'Bush_Meadow', as: 'meadow' }, { name: 'Bush_Desert', as: 'desert' }, { name: 'Bush_Juniper', as: 'juniper' }],
    everyday: 1, radius: 0, height: 1, footprint: [.8, .2], far: 'bush', sparse: true, shade: [.62, .45],
  },
  outcrop: {
    models: [{ name: 'Outcrop_Granite', as: 'granite' }, { name: 'Outcrop_Sandstone', as: 'sandstone' }, { name: 'Outcrop_Slab', as: 'slab', height: 2.2 }, { name: 'Outcrop_Mossy', as: 'mossy', of: 'Outcrop_Granite', color: '#4d5644' }],
    radius: 2.1, height: 5.5, far: 'outcrop', shade: [.62, 1.2],
  },
  scree: {
    models: [{ name: 'Scree_Field' }],
    radius: 0, low: .4, footprint: [2.8, .12], shade: [.85, .18],
  },
  // The great trees of the forests: nothing brings one down. Each hides
  // everything behind it, so the far tiles carry them all.
  giant: {
    models: [
      { name: 'Spruce_Sitka', as: 'spruce', far: 'own', radius: 1, height: 31 }, { name: 'Fir_Douglas', as: 'fir', far: 'own', radius: .9, height: 35 },
      { name: 'Cedar_Red', as: 'cedar', far: 'own', radius: 1.3, height: 27 }, { name: 'Hemlock_Western', as: 'hemlock', far: 'own', radius: .6, height: 25 },
      { name: 'Maple_Bigleaf', as: 'maple', far: 'own', radius: .75, height: 14.6 }, { name: 'Snag_Mossy', as: 'snag', far: 'own', radius: .75, height: 12 },
      { name: 'Sequoia_Young', as: 'redwood', far: 'own', radius: .85, height: 27 }, { name: 'Fir_White', as: 'whitefir', far: 'own', radius: .55, height: 26 }, { name: 'Pine_Sugar', as: 'sugarpine', far: 'own', radius: .8, height: 33 },
    ],
    radius: 1, height: 30, far: 'tree', swap: [150, 40], tall: true, taper: .8, shade: [.55, 5],
    wing: { reach: 1.4, heavy: true, solid: true, scrub: .6, yaw: .3, roll: .35 },
  },
  sequoia: {
    models: [{ name: 'Sequoia_Giant', as: 'giant', far: 'own', height: 64 }, { name: 'Sequoia_Ancient', as: 'ancient', far: 'own', radius: 3.8, height: 56 }],
    radius: 3.5, height: 64, far: 'tree', swap: [205, 45], tall: true, taper: .55, shade: [.62, 9],
    wing: { reach: 3.6, heavy: true, solid: true, scrub: .6, yaw: .3, roll: .35 },
  },
  // Fallen trunks, lying along their own z: a car meets them all along their
  // length (half of it: long), and smashes through at speed. The great ones
  // take a boulder's worth; the tunnel log's middle cuts are the way through.
  log: {
    models: [{ name: 'Log_Nurse', as: 'nurse' }, { name: 'Log_Sequoia', as: 'sequoia', far: 'own', radius: 1.8, height: 3.3, long: 13, breaks: 26, cuts: [-9, -4.5, 0, 4.5, 9], wood: '#b7896c', debris: REDWOOD_PIECES }, { name: 'Log_Tunnel', as: 'tunnel', far: 'own', radius: 4.2, height: 8.4, long: 22.5, breaks: 26, cuts: [-14, -5.4, 0, 5.4, 14], wood: '#b7896c', debris: { ...REDWOOD_PIECES, count: 56 } }],
    radius: .7, height: 1.1, long: 5.3, swap: [140, 50], shade: [.6, .9],
    wing: { reach: 1, heavy: true, scrub: .85, yaw: .25, roll: .3 }, // (its own radius, all along it)
    breaks: 18, sound: 'tree', dip: .45, cuts: [-3.5, -1.8, 0, 1.7, 3.4], wood: '#a08058',
    debris: { count: 14, color: '#91724c', leaves: '#4d6236', splinters: true },
  },
  stump: {
    models: [{ name: 'Stump_Mossy', as: 'mossy' }, { name: 'Stump_Sequoia', as: 'sequoia', radius: 2.9, height: 3.6 }],
    radius: 1.45, height: 2, swap: [140, 50], shade: [.6, 1.1],
  },
  fern: {
    models: [{ name: 'Fern_Clump', as: 'sword' }, { name: 'Bush_Manzanita', as: 'manzanita' }],
    radius: 0, height: .9, swap: [95, 45], footprint: [.8, .25], shade: [.6, .4],
  },
};
// The named models' places in their type's list: VARIANT.tree.snow is 2.
export const VARIANT = Object.fromEntries(Object.entries(PROP_TYPES).map(([type, { models }]) => [type, Object.fromEntries(models.flatMap(({ as }, i) => as ? [[as, i]] : []))]).filter(([, named]) => Object.keys(named).length));
// How fast a car must meet a prop to smash it (undefined: nothing does).
export const breaksAt = ({ type, variant }) => PROP_TYPES[type]?.models[variant]?.breaks ?? PROP_TYPES[type]?.breaks;
// The stand-in of one of a type's models: a shape, 'own', or null for none.
export const farShape = (type, variant) => { const own = PROP_TYPES[type].models[variant]?.far; return own === undefined ? PROP_TYPES[type].far ?? null : own; };
// The types with a stand-in for the far tiles to carry.
export const FAR_TYPES = Object.keys(PROP_TYPES).filter(type => PROP_TYPES[type].models.some((_, variant) => farShape(type, variant)));
// Every [type, shape] the far tiles draw, each its own mesh (and a mesh for each model with a far one of its own).
export const FAR_SHAPES = FAR_TYPES.flatMap(type => [...new Set([PROP_TYPES[type].far, ...PROP_TYPES[type].models.map(({ far }) => far)])].filter(shape => shape && shape !== 'own').map(shape => [type, shape]));
export const farModelName = name => `${name}_Far`;
// Where a model gives way to its stand-in: from, and over how much further.
export const swapOf = (type, variant) => PROP_TYPES[type]?.models[variant]?.swap ?? PROP_TYPES[type]?.swap ?? SWAP;
// A prop of this type and rolled size: how big it's drawn and what a car
// hits. own: anything of the type's a planting rule changes.
export function propSize(type, variant, size, own = {}) {
  const kind = PROP_TYPES[type], { scale = 1, radius, height, low } = { ...kind, ...kind.models[variant], ...own };
  return { size: size * scale, r: size * radius, h: low ?? size * height };
}
