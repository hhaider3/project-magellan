// What a tile of land needs of the ground's shader, which leaves out the rest
// (terrainSurface, game.mjs). Code for roads, canyon beds or mountain rock slows
// every pixel it is offered to, even where it turns out there is none: the longer
// a shader, the fewer pixels a graphics card works on at once. And most tiles
// have few of them. CLOSE is the detail that only shows from nearby: speckle,
// thin beds, the light that waves throw on a lake's bed. Pure logic, no browser needed.
export const LAND_PARTS = ['ROAD', 'BEDS', 'ROCK', 'CLOSE'];
// Every mix of them there can be, each a shader of its own.
export const landMixes = Array.from({ length: 1 << LAND_PARTS.length }, (_, mix) => LAND_PARTS.filter((_, i) => mix >> i & 1));

// ground: the tile's numbers, a byte a share (terrain.mjs). roadMap: its map of
// the nearest road (roads.mjs).
export function landParts({ beds, makeup, coarseMakeup, ultraMakeup }, roadMap) {
  // (Only the near tier's tiles carry the far tier's makeup.)
  const has = { ROAD: false, BEDS: false, ROCK: false, CLOSE: Boolean(coarseMakeup) };
  // (255: no road within the 12.75 m the map tells of.)
  for (let i = 0; i < roadMap.length && !has.ROAD; i += 4) has.ROAD = roadMap[i] < 255;
  let crags = false;
  for (let i = 0; i < beds.length; i += 4) { has.BEDS ||= beds[i] > 1 || beds[i + 1] > 1 || beds[i + 2] > 1; crags ||= beds[i + 3] > 0; }
  // Rock shows from two fifths of whatever isn't snow: a little sooner here, as
  // the shader goes by mixes between these points.
  if (crags) for (const made of [makeup, coarseMakeup, ultraMakeup]) for (let i = 0; made && i < made.length && !has.ROCK; i += 4) has.ROCK = made[i + 3] > 2 && made[i + 3] > .3 * (255 - made[i + 2]);
  return LAND_PARTS.filter(part => has[part]);
}
