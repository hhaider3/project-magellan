import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { REGIONS, MAKEUP, STORMS, TRIES, defineRegions, withRegions, slot, regionWeights, regionHere, regionCalled, presence, mapColour } from '../regions.mjs';
import { PROP_TYPES, VARIANT, FAR_SHAPES, farShape, swapOf } from '../prop-types.mjs';
import { createWorld, CHUNK, GRID } from '../world.mjs';
import { createLandforms } from '../landforms.mjs';
import { createTerrain } from '../terrain.mjs';
import { buildGrass } from '../grass-data.mjs';
import { weatherAt } from '../weather.mjs';
import { assembleNatureLibrary, NATURE_FILES } from '../nature-models.mjs';
import { loadFieldProps, cherry } from './field-props.mjs';
import { sharedWorld } from './worlds.mjs';

// These run on every region in the table (regions.mjs), so a new one is
// checked as soon as it has an entry. Regions of the climate chart, and those
// that take a share of the weather and light (all but the highlands):
const placed = REGIONS.filter(region => region.place), sharing = REGIONS.filter(region => region.share !== null);
// The most scenery a region may have round the car, where props are drawn as
// their real models: 340 m. Today's heaviest, the pine woods, comes to about
// 725,000 triangles and 810 props, on a computer that has 1-2 ms of a 60 fps
// frame to spare (docs/performance.md). The forests' trees give way to their
// far models sooner (swapOf), and what grows under them has none at all: each
// prop is counted as whichever of its models is drawn.
const REACH = 340, MOST_TRIANGLES = 1_000_000, MOST_PROPS = 1600, STANDIN = 60;
const SEEDS = [3, 42];
const { scene } = await loadFieldProps(NATURE_FILES), library = assembleNatureLibrary(scene, cherry()), triangles = {};
for (const { kind, triangles: count } of library.stats) (triangles[kind] ??= []).push(count);

// The props within reach of a point.
function propsRound(world, { x, z }) {
  const found = [];
  for (let cx = Math.floor((x - REACH) / CHUNK); cx * CHUNK < x + REACH; cx++) for (let cz = Math.floor((z - REACH) / CHUNK); cz * CHUNK < z + REACH; cz++) {
    found.push(...world.props(cx, cz).filter(p => p.type in PROP_TYPES && Math.hypot(p.x - x, p.z - z) < REACH));
  }
  return found;
}
const groundAt = (world, { x, z }) => { const cx = Math.floor(x / CHUNK), cz = Math.floor(z / CHUNK); return { cx, cz, ground: createTerrain(world).build(cx * CHUNK, cz * CHUNK, CHUNK, GRID) }; };
// The average make-up of a chunk's ground, 0-1 by kind.
function makeupOf({ makeup }) {
  const sums = MAKEUP.map(() => 0);
  for (let i = 0; i < makeup.length; i++) sums[i % MAKEUP.length] += makeup[i] / 255 / (makeup.length / MAKEUP.length);
  return Object.fromEntries(MAKEUP.map((kind, i) => [kind, sums[i]]));
}
const bladesOf = grass => grass.roots.length;

for (const region of REGIONS) test(`${region.name}: a link reaches it, and its land, weather, props and drawing cost are sound`, () => {
  for (const seed of SEEDS) {
    const world = sharedWorld(seed), at = world.startIn(region);
    assert.ok(at, `none within reach of the start in world ${seed}`);
    assert.equal(regionHere(world, at.x, at.z).id, region.id);
    assert.ok(!world.waterAt(at.x, at.z) && !world.iceAt(at.x, at.z), 'starts on dry land');
    // Its shares of the weather and light add up, with it to the fore.
    const weights = regionWeights(world, at.x, at.z);
    assert.ok(Math.abs(Object.values(weights).reduce((sum, w) => sum + w, 0) - 1) < 1e-9);
    if (region.share !== null) assert.ok(weights[region.id] >= .45, `${region.id} has ${weights[region.id]} of the weather`);
    // Its own weather, about as often as its entry says.
    if (region.place) {
      const kinds = {}, ROLLS = 1500;
      for (let i = 0; i < ROLLS; i++) { const { kind, chance } = weatherAt(world, at.x, at.z, i * 400); kinds[kind] = (kinds[kind] ?? 0) + 1; assert.ok(chance >= 0 && chance <= 1); }
      const { falls, chance, storm } = region.weather, fell = ((kinds[falls] ?? 0) + (falls === 'snow' ? kinds.snowstorm ?? 0 : 0)) / ROLLS;
      assert.ok(Math.abs(fell - chance) < .08, `${falls} falls ${fell} of the time, not ${chance}`);
      assert.equal(kinds[falls === 'snow' ? 'rain' : 'snow'] ?? 0, 0);
      for (const kind of Object.keys(STORMS)) if (kind !== storm) assert.equal(kinds[kind] ?? 0, 0, `${kind} in ${region.id}`);
      if (storm) assert.ok(kinds[storm] > 0, `no ${storm} in ${ROLLS} rolls`);
    }
    // Its ground: a whole mix at every point, mostly what its entry says.
    const { cx, cz, ground } = groundAt(world, at);
    for (const mixes of [ground.makeup, ground.coarseMakeup]) for (let i = 0; i < mixes.length; i += 4) assert.ok(Math.abs(mixes[i] + mixes[i + 1] + mixes[i + 2] + mixes[i + 3] - 255) <= 2);
    assert.ok([...ground.color, ...ground.position].every(Number.isFinite));
    const made = makeupOf(ground);
    if (region.place && region.ground) for (const kind of MAKEUP) if (region.ground.is[kind] >= .5) assert.ok(made[kind] > .5 * region.ground.is[kind], `${kind} is ${made[kind]} of the ground`);
    // Grass grows only where the ground is grass.
    const blades = bladesOf(buildGrass(world, cx, cz, ground));
    if (region.place && region.grass?.until !== undefined) assert.equal(blades, 0, 'no grass at its heart');
    // Its props are ones the game can draw, and not too many of them.
    const props = propsRound(world, at);
    assert.ok(props.length > 80, `only ${props.length} props`);
    for (const p of props) assert.ok(p.variant === undefined || PROP_TYPES[p.type].models[p.variant], `${p.type} ${p.variant}`);
    const standing = props.filter(p => farShape(p.type, p.variant));
    const drawn = props.reduce((sum, p) => {
      const [from, spread] = swapOf(p.type, p.variant), variant = library.variantFor(p), far = library.variants[p.type][variant].standin;
      if (Math.hypot(p.x - at.x, p.z - at.z) < from + spread) return sum + triangles[p.type][variant];
      return sum + (far ? far.attributes.position.count / 3 : standing.includes(p) ? STANDIN : 0);
    }, 0);
    assert.ok(drawn <= MOST_TRIANGLES, `${Math.round(drawn / 1000)},000 triangles of scenery round the car: use fewer props or lighter models`);
    assert.ok(standing.length <= MOST_PROPS, `${standing.length} props round the car with a far stand-in too`);
    assert.match(mapColour(world, at.x, at.z, world.height(at.x, at.z), 5), /^hsl\([\d.]+ [\d.]+% [\d.]+%\)$/);
  }
});

test('every region has room of its own on the climate chart, and the open country keeps most of the land', () => {
  const covered = Object.fromEntries(REGIONS.map(({ id }) => [id, 0])), raw = { ...covered }, kept = { ...covered };
  let points = 0;
  for (const seed of [3, 77, 11, 100003, 42, 909]) {
    const land = createLandforms(seed);
    for (let x = -12000; x < 12000; x += 400) for (let z = -12000; z < 12000; z += 400) {
      points++;
      const climate = land.climateAt(x, z);
      for (const region of placed) { const own = region.place(climate), share = land.regionMask(region.id, x, z); assert.ok(own >= 0 && own <= 1); raw[region.id] += own; kept[region.id] += share; covered[region.id] += share > .5 ? 1 : 0; }
    }
  }
  for (const { id } of placed) {
    assert.ok(covered[id] / points > .02, `${id} covers only ${(100 * covered[id] / points).toFixed(1)}% of the land`);
    assert.ok(kept[id] / raw[id] > .85, `${id} loses ${(100 - 100 * kept[id] / raw[id]).toFixed(0)}% of its slot to regions before it in the table`);
  }
  // Green country: the meadows, the pine woods and the forests between them.
  const FORESTS = ['rainforest', 'sequoia'], bare = placed.filter(({ id }) => !FORESTS.includes(id));
  assert.ok(bare.reduce((sum, { id }) => sum + covered[id], 0) / points < .7, 'woods, forests and meadows keep at least three tenths');
  assert.ok(FORESTS.reduce((sum, id) => sum + covered[id], 0) / points < .14, 'and open country more than half of that');
  assert.ok(covered.sequoia < covered.rainforest / 2, 'the sequoias are the rarer');
});

test('a link finds a region by its id, its name or a word of it, and no word means two', () => {
  for (const region of REGIONS) for (const word of [region.id, region.name, region.id.toUpperCase(), ...region.also]) assert.equal(regionCalled(word), region, word);
  assert.equal(regionCalled('Frostlands').id, 'frost'); assert.equal(regionCalled('the-peaks').id, 'snow'); assert.equal(regionCalled('forest').id, 'woods');
  for (const word of ['', null, 'nowhere', 'the']) assert.equal(regionCalled(word), null);
  // Snowy regions aren't in synthwave, whichever they are.
  const world = createWorld(77), { x, z } = world.startIn(regionCalled('frost'));
  world.setSynthwave(true);
  for (const region of REGIONS.filter(({ slip }) => slip)) assert.equal(presence(world, region, x, z), 0);
});

test('every type of prop has its models, sizes and a stand-in the game can draw', () => {
  const game = readFileSync(new URL('../game.mjs', import.meta.url), 'utf8'), shapes = game.slice(game.indexOf('const standinShapes'), game.indexOf('})();\n', game.indexOf('const standinShapes')));
  for (const [type, kind] of Object.entries(PROP_TYPES)) {
    assert.equal(library.variants[type].length, kind.models.length); assert.ok(kind.shade.length === 2 && (kind.height || kind.low));
    // Whatever breaks needs a sound, pieces and a wing's strike.
    if (kind.breaks) assert.ok(kind.sound && kind.dip && kind.debris.count && kind.wing.reach, type);
  }
  for (const [type, shape] of FAR_SHAPES) assert.match(shapes, new RegExp(`\\n    ${shape}: `), `no stand-in shape called ${shape} (${type})`);
  assert.deepEqual(VARIANT.tree, { snow: 2, stunted: 3, dead: 4, sakura: 5, vine: 6, sapling: 7 });
});

// A region that isn't in the game, to show one entry is enough: pale salt
// flats in the wet, temperate middle, crowded with stones and dead trees.
const salt = {
  id: 'salt', name: 'THE SALT FLATS', place: slot({ cold: [.42, .62], dry: [0, .42] }),
  relief: { swell: 1, hills: .1, rollers: 0 },
  ground: { color: '#e6e4dc', is: { sand: 1 } },
  plants: { stones: .5, tries: 60, room: 4, list: [{ under: 1, type: 'tree', variant: 'dead', scale: .6 }] },
  weather: { falls: 'rain', chance: .05, cloudy: .1 }, light: '#c8c4b8', map: { hue: 50, sat: 12, lift: 30 },
};
test('one entry is all a new region needs', () => {
  const regions = withRegions(salt), region = regions.find(({ id }) => id === 'salt'), world = createWorld(42, { regions }), before = sharedWorld(42);
  const at = world.startIn(region);
  assert.ok(at); assert.equal(regionHere(world, at.x, at.z).name, 'THE SALT FLATS'); assert.notEqual(regionHere(before, at.x, at.z).id, 'salt');
  assert.ok(regionWeights(world, at.x, at.z).salt > .9); assert.equal(weatherAt(world, at.x, at.z, 0).region, 'salt');
  // As pale as snow, but the ground says it's sand: no snowy roads, and no grass.
  const { cx, cz, ground } = groundAt(world, at), made = makeupOf(ground);
  assert.ok(Math.min(...ground.color.slice(0, 3)) > .6, 'pale'); assert.ok(made.sand > .85 && made.snow === 0, JSON.stringify(made));
  assert.equal(bladesOf(buildGrass(world, cx, cz, ground)), 0);
  // More than the usual 30 tries, closer together, and only what it asks for.
  const props = propsRound(world, at), was = propsRound(before, at), chunk = p => p.id.split(':')[0], most = Math.max(...Object.values(Object.groupBy(props, chunk)).map(list => list.length));
  assert.ok(props.length > was.length && most > TRIES, `${props.length} props, at most ${most} a chunk (${was.length} before)`);
  const own = props.filter(p => world.regionAt('salt', p.x, p.z) > .6 && world.mountainAt(p.x, p.z) < .1 && Math.hypot(world.gradient(p.x, p.z).x, world.gradient(p.x, p.z).z) < .2);
  assert.ok(own.length > 50 && own.every(p => p.type === 'rock' || p.type === 'tree' && p.variant === VARIANT.tree.dead));
  assert.deepEqual(world.props(cx, cz), createWorld(42, { regions }).props(cx, cz), 'the same every time');
  // Every other region stays where it was, and the land away from it.
  let away = 0; const land = createLandforms(42, regions), landBefore = createLandforms(42);
  for (let i = 0; i < 1500; i++) {
    const x = i * 737.3 % 24000 - 12000, z = i * 1913.7 % 24000 - 12000;
    assert.equal(world.frostAt(x, z), before.frostAt(x, z));
    if (world.regionAt('salt', x, z, 0)) continue; // (at sea level: finding the height there would mean working out its roads)
    away++; assert.equal(world.desertAt(x, z, 0), before.desertAt(x, z, 0));
    assert.equal(land.sample(x, z).height, landBefore.sample(x, z).height);
  }
  assert.ok(away > 1000);
});

test('a mistake in an entry is refused with its reason', () => {
  const bad = (change, reason) => assert.throws(() => withRegions({ ...salt, ...change }), reason);
  bad({ id: 'desert' }, /id of its own/); bad({ name: '' }, /name/); bad({ place: undefined }, /climate chart/); bad({ colour: 'red' }, /“colour”/);
  bad({ ground: { color: '#fff', is: { sand: .5 } } }, /adding up to 1/); bad({ ground: { color: '#fff', is: { salt: 1 } } }, /made of/); bad({ ground: { color: '#fff', is: { sand: 1 }, style: 'stripes' } }, /stripes/);
  bad({ weather: { falls: 'frogs', chance: 1, cloudy: 1 } }, /frogs/); bad({ weather: { falls: 'rain', chance: 1, cloudy: 1, storm: 'tornado' } }, /tornado/);
  bad({ plants: { list: [{ under: 1, type: 'palm' }] } }, /palm/); bad({ plants: { list: [{ under: 1, type: 'tree', variant: 'oak' }] } }, /oak/); bad({ plants: { list: [{ under: .5, type: 'tree' }] } }, /under 1/);
  assert.equal(defineRegions([salt])[0].grass.until, .12, 'and what an entry leaves out is filled in');
});
