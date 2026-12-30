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
// far       its stand-in's shape; without one it only fades out
// shade     how dark its foot is, and how high that reaches (nature-models.mjs)
// tall      its stand-in keeps the model's height, or sparse, is mostly air
//           (game.mjs, fitStandins)
// breaks    the speed a car smashes it at (m/s), the sound it makes
//           (break-audio.mjs), and dip, how far the music drops for it
// wing      what a wing meets: how far it reaches × size, and what the strike
//           does to the plane (flight-motion.mjs)
// debris    its pieces: how many, their colours and shape (debris.mjs)
// Cherries stand twice a pine's height of trunk and crown, along the shores.
export const SAKURA_HEIGHT = 10.2;
const STONE_PIECES = { count: 12, color: '#92958a' };
export const PROP_TYPES = {
  tree: {
    models: [
      { name: 'Pine_Alpine' }, { name: 'Pine_Windswept' }, { name: 'Pine_Snow', as: 'snow' }, { name: 'Pine_Stunted', as: 'stunted', height: 3.4 },
      { name: 'Tree_Dead', as: 'dead', height: 5.8, far: 'snag' }, { name: 'Sakura_Blossom', as: 'sakura', radius: .6, height: SAKURA_HEIGHT, far: 'blossom' },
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
    models: [{ name: 'Rock_Granite', as: 'granite' }, { name: 'Rock_Shale', as: 'shale' }, { name: 'Rock_Redstone', as: 'redstone', of: 'Rock_Shale', color: '#b9683f' }],
    everyday: 2, radius: 0, height: .65, bump: .55, footprint: [.9, .18], far: 'rock', shade: [.6, .35],
    breaks: 18, sound: 'rock', dip: .25, wing: { reach: .55, scrub: .95, yaw: .1, roll: .14 },
    debris: STONE_PIECES,
  },
  boulder: {
    models: [{ name: 'Boulder_Granite', as: 'granite' }, { name: 'Boulder_Sandstone', as: 'sandstone' }],
    scale: 2.3, radius: 1.5, height: 2.6, footprint: [.85, .12], far: 'boulder', shade: [.58, .9],
    breaks: 26, sound: 'boulder', dip: .45, wing: { reach: 1.5, heavy: true, scrub: .8, yaw: .3, roll: .35 },
    debris: STONE_PIECES,
  },
  bush: {
    models: [{ name: 'Bush_Meadow', as: 'meadow' }, { name: 'Bush_Desert', as: 'desert' }, { name: 'Bush_Juniper', as: 'juniper' }],
    everyday: 1, radius: 0, height: 1, footprint: [.8, .2], far: 'bush', sparse: true, shade: [.62, .45],
  },
  outcrop: {
    models: [{ name: 'Outcrop_Granite', as: 'granite' }, { name: 'Outcrop_Sandstone', as: 'sandstone' }, { name: 'Outcrop_Slab', as: 'slab', height: 2.2 }],
    radius: 2.1, height: 5.5, far: 'outcrop', shade: [.62, 1.2],
  },
  scree: {
    models: [{ name: 'Scree_Field' }],
    radius: 0, low: .4, footprint: [2.8, .12], shade: [.85, .18],
  },
};
// The named models' places in their type's list: VARIANT.tree.snow is 2.
export const VARIANT = Object.fromEntries(Object.entries(PROP_TYPES).map(([type, { models }]) => [type, Object.fromEntries(models.flatMap(({ as }, i) => as ? [[as, i]] : []))]).filter(([, named]) => Object.keys(named).length));
// The types with a stand-in for the far tiles to carry.
export const FAR_TYPES = Object.keys(PROP_TYPES).filter(type => PROP_TYPES[type].far);
// The stand-in shape of one of a type's models.
export const farShape = (type, variant) => PROP_TYPES[type].models[variant]?.far ?? PROP_TYPES[type].far;
// Every [type, shape] the far tiles draw, each its own mesh.
export const FAR_SHAPES = FAR_TYPES.flatMap(type => [...new Set([PROP_TYPES[type].far, ...PROP_TYPES[type].models.map(({ far }) => far).filter(Boolean)])].map(shape => [type, shape]));
// A prop of this type and rolled size: how big it's drawn and what a car
// hits. own: anything of the type's a planting rule changes.
export function propSize(type, variant, size, own = {}) {
  const kind = PROP_TYPES[type], { scale = 1, radius, height, low } = { ...kind, ...kind.models[variant], ...own };
  return { size: size * scale, r: size * radius, h: low ?? size * height };
}
