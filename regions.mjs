// Every region of the world, in one table: where it lies, what grows there,
// its ground, weather, light, roads, sounds and name. Everything else reads
// it from here. Pure logic (no browser or renderer), shared by the worker
// that builds the land, the physics and the game.
//
// To add a region: write one entry, before `highlands`. Only `id`, `name`,
// `place` and `weather` are needed; the rest has a default (see `defaults`),
// so a region with nothing else said is a meadow with its own name and
// weather. tests/regions.test.mjs checks every entry here, new ones too, and
// ?region=<id> starts a drive in it.
//
// WHERE IT LIES. Two broad fields make the climate of every point:
//   cold  0 hot … 1 cold        dry  0 wet … 1 dry
// Both bunch around the middle: a tenth of the land lies below .29 and a
// tenth above .7, a quarter below .38 and a quarter above .61. `place` takes
// them and gives how much a point belongs, 0–1; slot() makes one from a range
// on each. Regions earlier in the table come first: a later one only gets
// what they leave, so no region has to know about the others.
import { fbm, mix, noise, smoothstep } from './noise.mjs?v=crags-1';
import { canyonLand } from './canyons.mjs?v=crags-1';
import { PROP_TYPES, VARIANT } from './prop-types.mjs?v=logs-1';

// Snow lies above SNOW_LINE (metres above sea level), on the upper third of
// the peaks, and trees give way to alpine meadow and rock around TREELINE.
export const SNOW_LINE = 250, TREELINE = 195;

// A place on the climate chart: a range of cold and of dry (either may be
// left out), fading in and out over `soft` to each side of its ends.
export function slot({ cold, dry }, soft = .02) {
  const within = (range, v) => range ? smoothstep(range[0] - soft, range[0] + soft, v) * (1 - smoothstep(range[1] - soft, range[1] + soft, v)) : 1;
  return climate => within(cold, climate.cold) * within(dry, climate.dry);
}

// How much of a desert the climate makes: drier ground, the easier the hotter
// it is, and none in the cold. The Sandlands lie above about .56 of it.
const aridity = ({ cold, dry }) => dry + (.32 * (1 - smoothstep(.29, .41, cold)) - .45 * smoothstep(.41, .56, cold));

// What an entry gets if it doesn't say.
const defaults = {
  // Other words a ?region= link finds it by (its id and name always do).
  also: [],
  // How much of a point must be this region for its name to show.
  named: .55,
  // Lowland regions keep out of the mountains and fade out over these heights (m).
  lowland: [150, 200],
  // The land's own shape: how tall its swells are (m), and how much of the
  // hills and small rollers it keeps; shape(height, site) then changes it.
  // (One that sets site.wall, 0-1, keeps roads off the ground where it does.)
  relief: { swell: 7, hills: 1, rollers: 1 }, shape: null,
  // The ground: null leaves it grass. `color` and what it `is` made of (grass,
  // sand, snow, rock: shares that add up to 1; roads, verges and the ground's
  // fine texture go by it, never by its colour). style: 'patches' breaks up
  // at the edges into tongues and islands, 'drifts' lies over everything as
  // snow does, 'tint' colours the grass. rock: its bare rock, light and dark.
  // spread: how much sooner than usual its patches run together (1: they
  // still leave grass at three quarters of the way in).
  // hollows: how much of the usual shade its hollows get. beds: true for rock
  // in level beds of many colours (strata.mjs) on its steep faces. layered:
  // true for rock in plain level layers, where elsewhere it is broken into
  // crags (crags.mjs).
  ground: null,
  // Grass blades stop above this much of it (until), or thin out over a range
  // of it (over); null: as its ground does (none where it isn't grass).
  grass: null,
  // Sandy beaches fade out over this much of it (null: they don't).
  beaches: null,
  // Country roads that run mostly through more of it than this are dirt
  // (pavedMain: but a main road that runs through it is paved, roads.mjs).
  dirtRoads: null, pavedMain: false,
  // Its stones, where they aren't granite and shale.
  stone: null,
  // What grows, where the region is more than `from`: each try rolls 0–1 and
  // takes the first line it is under (a type and variant of prop-types.mjs,
  // and anything of the type's it changes); the roll's first `stones` are
  // stones. tries: how many a 96 m chunk gets, and room: how far apart (m).
  // null: the common pines, bushes and stones. fringe: what changes at the
  // region's edges, among the common plants.
  // A forest can say more:
  //   canopy  { tries, room, mixes, list }: its great trees, which take the
  //           first tries and stand `room` apart, before the rest grow in
  //           between. mixes: how much of the list any one spot draws on, so
  //           neighbours in the list share a stand and others lie further on.
  //   glades  how much of it (0-1) is open, with no great trees.
  //   edge    how close to a chunk's edge its plants grow (m; 9 leaves aisles).
  //   verge   how close to a road's line (m; 12 elsewhere).
  //   frays   how far its edge scatters into its neighbours, in shares of it.
  // and a line of a list, how much more room it needs around it (room), and
  // the steepest ground it grows on (steep).
  plants: null, fringe: {},
  // What covers the ground under the trees, close by: a kind of floor in
  // undergrowth-data.mjs (ferns, flowers, twigs).
  undergrowth: null,
  // Fallen giants lie across its roads, with a way cut through (logs.mjs).
  tunnelLogs: false,
  // Its sky and weather (weather.mjs): what falls and how often, how cloudy
  // it is, and the storm it has.
  weather: { falls: 'rain', chance: .2, cloudy: .36 },
  // The light thrown up from its ground, and the far bank as water mirrors it
  // (null: as the woods, or white where there's snow to slip on).
  light: '#747552', bank: null,
  // How far mist closes in the view here, 0-1, near the ground.
  mist: 0,
  // The dust off its dirt tracks (null: earth), or none above noDust of it.
  dust: null, noDust: null,
  // How far the walls of a road's cutting reach past its shoulders at most (m;
  // null: as elsewhere, a broad slope). Low for rock that stands steep.
  cuts: null,
  // arches: true where natural arches and towers of rock stand (arches.mjs).
  arches: false,
  // How far from a world's start it keeps (m), so drives begin in open country.
  startsBeyond: 0,
  // Tyres off the road sound as on sand above this much of it.
  sandy: null,
  // How slippery its ground is, of packed snow's slip (snowy regions: synthwave
  // leaves them out), and how much of it freezes lakes.
  slip: 0, freezes: null,
  // Its colour on the minimap: a hue, saturation and lift to blend in, or
  // paint(band) above `from` of it (null: meadow green).
  map: null,
};

const table = [
  {
    // The high peaks: not a place on the climate chart, but anywhere this high.
    id: 'snow', name: 'THE PEAKS', also: ['peak', 'summit', 'snowfields'],
    share: (world, x, z) => smoothstep(SNOW_LINE - 15, SNOW_LINE + 15, world.height(Math.round(x), Math.round(z))),
    here: (world, x, z) => world.surface(x, z) > SNOW_LINE,
    // Snowfields almost always snow.
    weather: { falls: 'snow', chance: .9, cloudy: .66, storm: 'snowstorm' },
    light: '#c9ced2',
  },
  {
    // Broad cold regions, where snow lies right down to the valley floors: the
    // cold end of the climate. It only colours and clothes the land; the land's
    // shape is the same as anywhere else.
    id: 'frost', name: 'THE FROSTLANDS', also: ['ice', 'winter', 'arctic'], field: 'frostAt',
    place: ({ cold }) => smoothstep(.61, .66, cold), lowland: null,
    ground: { style: 'drifts', color: '#e2e5e3', shade: '#c9d5dc', is: { snow: 1 } },
    grass: { until: .3 }, beaches: [.3, .6],
    fringe: { snowyTrees: [.25, .6], bush: ['juniper', .4], cherries: .2 },
    // They snow half the time, and never rain.
    weather: { falls: 'snow', chance: .5, cloudy: .58, storm: 'snowstorm' },
    light: '#b4bcc2', noDust: .3, sandy: .5, slip: 1, freezes: .5,
    map: { from: .5, paint: band => `hsl(205 ${8 + band * .3}% ${58 + band * 1.2}%)` },
  },
  {
    // Broad, warped dry regions: commoner in the hot half of the climate, and
    // fading out well before the cold.
    id: 'desert', name: 'THE SANDLANDS', also: ['sand', 'dunes'], field: 'desertAt',
    place: climate => smoothstep(.5, .62, aridity(climate)),
    relief: { swell: 4, hills: .5, rollers: 0 },
    shape(h, { x, z, seed, share, hills, offroad }) {
      // Dunes: long ridges across a slowly turning wind, gentle to windward
      // with a steep lee face, strongest out on the flats.
      const wind = (noise(x / 3000, z / 3000, seed + 430) - .5) * 1.6 + .6;
      const along = (x * Math.cos(wind) + z * Math.sin(wind)) / 150 + (fbm(x / 420, z / 420, seed + 431, 2) - .5) * 2.4;
      const f = along - Math.floor(along);
      const profile = f < .8 ? Math.sin(f / .8 * Math.PI / 2) ** 2 : (1 - (f - .8) / .2) ** 2;
      h += profile * 11 * smoothstep(.35, .65, fbm(x / 800, z / 800, seed + 432, 2)) * share * (1 - hills) * offroad;
      // Mesas: flat-topped buttes with cliff walls, in the desert hills.
      const m = fbm(x / 520, z / 520, seed + 433, 3);
      return h + (smoothstep(.565, .605, m) * 34 + smoothstep(.655, .69, m) * 16) * share * smoothstep(.2, .6, hills);
    },
    ground: { style: 'patches', color: '#d9b873', is: { sand: 1 }, rock: ['#c28a5a', '#9c6440'], hollows: .4, layered: true },
    grass: { until: .12 },
    stone: { outcrop: 'sandstone', boulder: 'sandstone', rock: 'shale' },
    plants: { from: .55, stones: .22, list: [
      { under: .62, type: 'cactus' }, { under: .76, type: 'bush', variant: 'desert', height: .9 }, { under: 1, type: 'rock', scale: .7, height: .5 },
    ] },
    fringe: { deadTrees: .12, bush: ['desert', .3], cherries: .05 },
    // Almost always sunny: rain very rarely, and never snow.
    weather: { falls: 'rain', chance: .03, cloudy: .1, storm: 'sandstorm' },
    light: '#a68a62', bank: '#a08660', dust: [.74, .64, .46], sandy: 0,
    map: { hue: 40, sat: 38, lift: 13 },
  },
  {
    // High, dry country of red rock: canyons, mesas and buttes (canyons.mjs),
    // with natural arches here and there (arches.mjs). On the chart they lie
    // between the desert and the greener country: temperate, and drier than
    // most. Their borders are broad, for the plateaus to wear away across.
    id: 'canyons', name: 'THE CANYONS', also: ['canyon', 'arches', 'arch', 'mesa', 'buttes', 'redrock'],
    place: ({ cold, dry }) => smoothstep(.3, .4, cold) * (1 - smoothstep(.57, .65, cold)) * smoothstep(.43, .53, dry) * (1 - smoothstep(.56, .68, aridity({ cold, dry }))),
    relief: { swell: 3, hills: .25, rollers: .35 }, shape: canyonLand,
    ground: { style: 'patches', color: '#c2744a', spread: 1.75, is: { sand: .8, rock: .2 }, rock: ['#c4703f', '#8a4229'], hollows: .4, beds: true },
    stone: { outcrop: 'sandstone', boulder: 'sandstone', rock: 'redstone' },
    plants: { from: .5, stones: .2, list: [
      { under: .52, type: 'bush', variant: 'desert', height: .9 }, { under: .74, type: 'bush', variant: 'juniper', height: .7 }, { under: .8, type: 'tree', variant: 'dead' }, { under: 1, type: 'rock', scale: .8, height: .5 },
    ] },
    fringe: { deadTrees: .3, bush: ['desert', .35], cherries: .05 },
    weather: { falls: 'rain', chance: .08, cloudy: .2 },
    light: '#a5684a', bank: '#a3664a', dust: [.74, .47, .32], sandy: .3, dirtRoads: .82, cuts: 11, arches: true, startsBeyond: 1200,
    map: { hue: 18, sat: 42, lift: 9 },
  },
  {
    // Old-growth rainforest of the Pacific Northwest, as on the Olympic
    // Peninsula and down the Columbia Gorge: the cool, wet side of the chart,
    // up the mountains too. Mossy giants over ferns and fallen trunks, in mist
    // and rain more often than not.
    id: 'rainforest', name: 'THE RAINFOREST', also: ['rainforests', 'hoh', 'quinault', 'olympic', 'cascadia', 'oregon', 'washington'], lowland: null,
    place: slot({ cold: [.42, .64], dry: [0, .365] }),
    relief: { swell: 11, hills: 1.2 },
    ground: { style: 'tint', color: '#3f5427', shade: '#46472a', over: [.22, .6], by: .94, is: { grass: 1 }, rock: ['#5d645a', '#3f463e'] },
    grass: { over: [.3, .6] }, beaches: [.3, .7], undergrowth: 'rainforest',
    stone: { outcrop: 'mossy', boulder: 'mossy', rock: 'mossy' },
    plants: { from: .5, frays: .3, stones: .04, tries: 112, room: 3, edge: 2, verge: 7.8,
      canopy: { tries: 60, room: 7.4, mixes: .5, glades: .16, list: [
        { under: .2, type: 'giant', variant: 'maple', scale: 1.15, steep: .5 }, { under: .44, type: 'giant', variant: 'spruce', scale: 1.3, steep: .6 }, { under: .66, type: 'giant', variant: 'hemlock', scale: 1.2, steep: .75 },
        { under: .83, type: 'giant', variant: 'cedar', scale: 1.25, steep: .6 }, { under: 1, type: 'giant', variant: 'fir', scale: 1.3, steep: .75 },
      ] },
      list: [
        { under: .3, type: 'fern', variant: 'sword' }, { under: .46, type: 'tree', variant: 'vine' }, { under: .66, type: 'tree', variant: 'sapling' }, { under: .74, type: 'log', variant: 'nurse', steep: .45 },
        { under: .79, type: 'stump', variant: 'mossy', steep: .45 }, { under: .82, type: 'giant', variant: 'snag' }, { under: .87, type: 'boulder' }, { under: 1, type: 'fern', variant: 'sword', scale: 1.3 },
      ] },
    fringe: { cherries: .15 },
    weather: { falls: 'rain', chance: .56, cloudy: .66 }, mist: .8,
    light: '#46522f', bank: '#2f3d26', noDust: .3, dirtRoads: .6, pavedMain: true,
    map: { hue: 132, sat: 30, lift: -7 },
  },
  {
    // Groves of giant sequoias, as in the Sierra Nevada: rare, on the warm
    // side of the temperate country, between the rainforest and the desert.
    // The biggest trees there are, well apart over a dry, sunlit floor of
    // needles, with firs and sugar pines among them.
    id: 'sequoia', name: 'THE SEQUOIA GROVES', also: ['sequoias', 'redwood', 'redwoods', 'bigtrees', 'giants', 'grove', 'sierra'],
    place: slot({ cold: [.335, .42], dry: [0, .42] }), startsBeyond: 1000,
    relief: { swell: 9, hills: .8, rollers: .8 },
    ground: { style: 'tint', color: '#7a5238', shade: '#735f45', over: [.22, .6], by: .95, is: { grass: 1 }, rock: ['#a9a79c', '#7f7d74'] },
    grass: { over: [.3, .65] }, undergrowth: 'sequoia', tunnelLogs: true,
    stone: { outcrop: 'granite', boulder: 'granite', rock: 'granite' },
    plants: { from: .5, frays: .3, stones: .06, tries: 76, room: 3.6, edge: 3, verge: 9.5,
      canopy: { tries: 52, room: 8, mixes: .8, glades: .18, list: [
        { under: .26, type: 'sequoia', variant: 'giant', room: 9, steep: .4 }, { under: .4, type: 'sequoia', variant: 'ancient', room: 9, steep: .4 }, { under: .58, type: 'giant', variant: 'redwood', steep: .6 },
        { under: .82, type: 'giant', variant: 'whitefir', steep: .7 }, { under: 1, type: 'giant', variant: 'sugarpine', steep: .7 },
      ] },
      list: [
        { under: .34, type: 'fern', variant: 'manzanita' }, { under: .5, type: 'tree', variant: 'sapling' }, { under: .56, type: 'log', variant: 'sequoia', steep: .3 }, { under: .6, type: 'stump', variant: 'sequoia', steep: .35 },
        { under: .7, type: 'boulder' }, { under: .76, type: 'giant', variant: 'redwood' }, { under: 1, type: 'fern', variant: 'manzanita', scale: .8 },
      ] },
    fringe: { cherries: .15 },
    weather: { falls: 'rain', chance: .1, cloudy: .2 }, mist: .15,
    light: '#7d6040', bank: '#5d5136', dust: [.5, .38, .27], dirtRoads: .5, pavedMain: true,
    map: { hue: 30, sat: 36, lift: -4 },
  },
  // ——— New regions go here: they take their slot from the woods and meadows. ———
  {
    // The mountain ranges below the snow: only a name, over whatever is there.
    id: 'highlands', name: 'THE HIGHLANDS', also: ['mountains', 'mountain', 'hills'], field: 'mountainAt', named: .62,
    share: null,
  },
  {
    // Pine woods come and go every few hundred metres (world.woodlandAt),
    // everywhere the regions above leave room, and each thing they change
    // changes at its own density.
    id: 'woods', name: 'PINE COUNTRY', synthName: 'PALM COUNTRY', also: ['pines', 'forest', 'palms'], field: 'woodlandAt', named: .58,
    share: (world, x, z) => smoothstep(.45, .65, world.woodlandAt(x, z)),
    ground: { style: 'tint', color: '#536e48', over: [.3, .8], by: .65, is: { grass: 1 } },
    grass: { over: [.55, .75] }, dirtRoads: .55,
    weather: { falls: 'rain', chance: .4, cloudy: .48 },
    light: '#626a48',
  },
  {
    // Whatever is left.
    id: 'meadow', name: 'OPEN MEADOW', also: ['meadows', 'plains', 'grassland'],
    share: () => 1, here: () => true,
    weather: { falls: 'rain', chance: .2, cloudy: .36 },
    light: '#747552',
  },
];

// Fills in an entry's defaults and turns its props' names into numbers,
// refusing anything that would only fail later, out on the road.
export function defineRegions(entries) {
  const seen = new Set();
  return entries.map(entry => {
    const wrong = what => { throw new Error(`Region ${entry.id}: ${what}`); };
    if (!entry.id || seen.has(entry.id)) wrong('needs an id of its own');
    seen.add(entry.id);
    if (!entry.name) wrong('needs a name');
    if (!entry.place && !entry.field && !entry.share) wrong('needs a place on the climate chart');
    for (const key of Object.keys(entry)) if (!(key in defaults) && !['id', 'name', 'synthName', 'place', 'share', 'here', 'field'].includes(key)) wrong(`“${key}” isn’t something a region has`);
    const region = { ...defaults, ...entry, relief: { ...defaults.relief, ...entry.relief } };
    if (region.share !== null && !['rain', 'snow'].includes(region.weather.falls)) wrong(`${region.weather.falls} can’t fall`);
    if (region.weather.storm && !STORMS[region.weather.storm]) wrong(`there is no ${region.weather.storm}`);
    if (region.ground) {
      const { is, style = 'patches' } = region.ground, made = MAKEUP.reduce((sum, kind) => sum + (is?.[kind] ?? 0), 0);
      if (!['patches', 'drifts', 'tint'].includes(style)) wrong(`${style} isn’t a way to lay ground`);
      if (Math.abs(made - 1) > 1e-6 || Object.keys(is).some(kind => !MAKEUP.includes(kind))) wrong(`its ground must be made of ${MAKEUP.join(', ')}, adding up to 1`);
      region.ground = { hollows: 1, over: [.2, .8], by: 1, spread: 1, ...region.ground, style };
      // (Grass stops where such ground can first show: terrain.mjs.)
      if (!region.grass && style !== 'tint' && !(is.grass >= .5)) region.grass = { until: style === 'drifts' ? .3 : .12 };
    }
    const known = (type, variant) => {
      if (!PROP_TYPES[type]) wrong(`there is no prop called ${type}`);
      if (variant !== undefined && VARIANT[type]?.[variant] === undefined) wrong(`there is no ${variant} ${type}`);
      return VARIANT[type]?.[variant];
    };
    if (region.stone) region.stone = Object.fromEntries(Object.entries(region.stone).map(([type, variant]) => [type, known(type, variant)]));
    if (region.fringe.bush) region.fringe = { ...region.fringe, bush: [known('bush', region.fringe.bush[0]), region.fringe.bush[1]] };
    if (region.plants) {
      const named = list => {
        if (list.at(-1)?.under !== 1) wrong('the last of its plants must be under 1, or some tries grow nothing');
        return list.map(plant => ({ ...plant, variant: known(plant.type, plant.variant) }));
      };
      const { list, canopy } = region.plants;
      region.plants = { from: .55, stones: .22, tries: TRIES, room: ROOM, edge: 9, verge: 12, frays: 0, ...region.plants, list: named(list), canopy: canopy ? { mixes: 1, glades: 0, ...canopy, list: named(canopy.list) } : null };
    }
    return region;
  });
}
// How many props each 96 m chunk tries to grow, and how far apart (m), unless
// a region says otherwise.
export const TRIES = 30, ROOM = 7.5;
// What ground is made of.
export const MAKEUP = ['grass', 'sand', 'snow', 'rock'];
// Storms blow only in the heart of the regions that have them: the chance
// there, reached as those regions go from the first share of a point to the
// second. A snowstorm is a share of the snow, not extra to it.
export const STORMS = { sandstorm: { chance: .3, core: [.45, .8] }, snowstorm: { chance: .25, core: [.5, .8] } };

export const REGIONS = defineRegions(table);
// The table with these entries added where new regions go (for trying one out: tests/regions.test.mjs).
export function withRegions(...entries) {
  const at = table.findIndex(({ id }) => id === 'highlands');
  return defineRegions([...table.slice(0, at), ...entries, ...table.slice(at)]);
}
export const regionsOf = world => world.regions ?? REGIONS;

// How much of a point is this region, 0–1 (for the woods and highlands, how
// deep in them it is). y: the height there, if already known. A world made
// for a test may leave any of it out.
export const presence = (world, region, x, z, y) => (region.field ? world[region.field]?.(x, z, y) : world.regionAt?.(region.id, x, z, y)) ?? 0;

// How a point is shared between the regions: the shares add up to 1. Each
// takes its part of what those before it leave.
export function regionWeights(world, x, z) {
  const weights = {};
  let left = 1;
  for (const region of regionsOf(world)) {
    if (region.share === null) continue;
    const share = left * (region.share ? region.share(world, x, z) : presence(world, region, x, z));
    weights[region.id] = share; left -= share;
  }
  return weights;
}

// The region whose name a point goes by.
export const regionHere = (world, x, z) => regionsOf(world).find(region => region.here ? region.here(world, x, z) : presence(world, region, x, z) > region.named);

// The region a word in a link means: its id, a word of its name, or one of
// its other words ("Frostlands", "frost" and "ice" are all the same).
export function regionCalled(word, regions = REGIONS) {
  const plain = text => text.toLowerCase().replace(/[^a-z]/g, ''), wanted = plain(word ?? '');
  if (!wanted) return null;
  const words = region => [region.id, region.name, ...region.name.split(' ').filter(part => part !== 'THE' && part !== 'COUNTRY' && part !== 'OPEN'), ...region.also].map(plain);
  return regions.find(region => plain(region.id) === wanted) ?? regions.find(region => words(region).includes(wanted)) ?? null;
}

// The colour a point's land has on the minimap: greener low down, paler with
// height (band), and each region's own.
export function mapColour(world, x, z, y, band) {
  let hue = 89 - band * 1.5, sat = 16, lift = 0;
  for (const region of regionsOf(world)) {
    if (!region.map) continue;
    const share = presence(world, region, x, z, y);
    if (region.map.paint) { if (share > region.map.from) return region.map.paint(band); continue; }
    hue = mix(hue, region.map.hue, share); sat = mix(sat, region.map.sat, share); lift += share * region.map.lift;
  }
  return `hsl(${hue} ${sat}% ${25 + band * 1.7 + lift}%)`;
}
