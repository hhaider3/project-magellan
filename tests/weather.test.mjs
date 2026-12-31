import test from 'node:test';
import assert from 'node:assert/strict';
import { weatherAt, regionWeights, precipitationChance, sandstormChance, snowstormChance, PRECIPITATION, CLOUDINESS, SANDSTORM, SNOWSTORM, WEATHER_CELL, WEATHER_AREA } from '../weather.mjs';
import { SNOW_LINE } from '../landforms.mjs';
import { sharedWorld } from './worlds.mjs';

// A world that is one kind of region everywhere.
const region = ({ height = 40, desert = 0, woods = 0 }) => ({ seed: 3, height: () => height, desertAt: () => desert, woodlandAt: () => woods });
const regions = { snow: region({ height: SNOW_LINE + 40 }), desert: region({ desert: 1 }), woods: region({ woods: 1 }), meadow: region({}) };
function share(world, samples = 6000) {
  const kinds = { clear: 0, rain: 0, snow: 0, snowstorm: 0, sandstorm: 0 };
  for (let i = 0; i < samples; i++) kinds[weatherAt(world, (i % 41) * WEATHER_AREA, Math.floor(i / 41) * WEATHER_AREA, i * WEATHER_CELL).kind]++;
  for (const k in kinds) kinds[k] /= samples;
  return kinds;
}

test('snowy regions almost always snow, and never rain', () => {
  const s = share(regions.snow);
  assert.ok(Math.abs(s.snow + s.snowstorm - .9) < .02, `snow ${s.snow} + snowstorms ${s.snowstorm}`); assert.equal(s.rain, 0);
});

test('part of the snow comes as snowstorms, only in the snow, holding for a cell, and they can be forced', () => {
  const s = share(regions.snow);
  assert.ok(Math.abs(s.snowstorm - SNOWSTORM) < .02, `snowstorms ${s.snowstorm}`);
  for (const name of ['desert', 'woods', 'meadow']) assert.equal(share(regions[name]).snowstorm, 0, name);
  assert.equal(snowstormChance({ snow: .3, frost: .2 }), 0);
  const at = t => weatherAt(regions.snow, 500, 700, t);
  for (let cell = 0; cell < 200; cell++) {
    const start = at(cell * WEATHER_CELL + 1), end = at(cell * WEATHER_CELL + WEATHER_CELL - 1);
    assert.equal(start.kind, end.kind);
    if (start.kind === 'snowstorm') { assert.ok(start.strength >= .55 && start.strength <= 1); assert.equal(start.cloudiness, 1); }
  }
  const forced = weatherAt(regions.meadow, 0, 0, 0, 'snowstorm');
  assert.equal(forced.kind, 'snowstorm'); assert.equal(forced.strength, 1); assert.equal(forced.cloudiness, 1);
});

test('deserts are mostly sunny, often have sandstorms, rain very rarely and never snow', () => {
  const s = share(regions.desert);
  assert.ok(s.clear > .6, `sunny ${s.clear}`); assert.ok(s.rain > 0 && s.rain < .06, `rain ${s.rain}`); assert.equal(s.snow, 0);
  assert.ok(Math.abs(s.sandstorm - SANDSTORM) < .02, `sandstorms ${s.sandstorm}`);
});

test('sandstorms blow only in the desert, hold for a cell and can be forced', () => {
  for (const name of ['snow', 'woods', 'meadow']) assert.equal(share(regions[name]).sandstorm, 0, name);
  assert.equal(sandstormChance({ desert: .3 }), 0);
  const at = t => weatherAt(regions.desert, 500, 700, t);
  let storms = 0;
  for (let cell = 0; cell < 200; cell++) {
    const start = at(cell * WEATHER_CELL + 1), end = at(cell * WEATHER_CELL + WEATHER_CELL - 1);
    assert.equal(start.kind, end.kind);
    if (start.kind === 'sandstorm') { storms++; assert.ok(start.strength >= .55 && start.strength <= 1); assert.ok(start.cloudiness < .5, 'no overcast in a sandstorm'); }
  }
  assert.ok(storms > 10, `${storms} storms`);
  const forced = weatherAt(regions.meadow, 0, 0, 0, 'sandstorm');
  assert.equal(forced.kind, 'sandstorm'); assert.equal(forced.strength, 1);
});

test('pine woods rain about 40% of the time and are sunny the rest', () => {
  const s = share(regions.woods);
  assert.ok(Math.abs(s.rain - .4) < .02, `rain ${s.rain}`); assert.ok(Math.abs(s.clear - .6) < .02); assert.equal(s.snow, 0);
});

test('open meadows rain sometimes', () => {
  const s = share(regions.meadow);
  assert.ok(Math.abs(s.rain - PRECIPITATION.meadow) < .02, `rain ${s.rain}`);
});

test('weather holds within an area for a couple of minutes, then moves on, and can be forced', () => {
  const world = regions.woods, at = t => weatherAt(world, 500, 700, t).kind;
  for (let cell = 0; cell < 50; cell++) assert.equal(at(cell * WEATHER_CELL + 1), at(cell * WEATHER_CELL + WEATHER_CELL - 1));
  assert.ok(new Set(Array.from({ length: 50 }, (_, cell) => at(cell * WEATHER_CELL))).size > 1);
  assert.deepEqual(weatherAt(regions.desert, 0, 0, 0, 'snow').kind, 'snow');
});

test('region weights in a real world sum to one and the chance blends between regions', () => {
  // (From the start out to its first peaks, sands and snows.)
  const world = sharedWorld(3), here = new Set();
  for (let i = 0; i < 200; i++) {
    const x = (i % 20) * 330 - 1900, z = Math.floor(i / 20) * 330 - 1900, w = regionWeights(world, x, z);
    assert.ok(Math.abs(Object.values(w).reduce((sum, share) => sum + share, 0) - 1) < 1e-9);
    for (const v of Object.values(w)) assert.ok(v >= -1e-9 && v <= 1 + 1e-9);
    const { chance } = precipitationChance(w);
    assert.ok(chance >= PRECIPITATION.desert - 1e-9 && chance <= PRECIPITATION.snow + 1e-9);
  }
});

test('cloud cover follows the region, wanders slowly, gathers before rain and is overcast during it', () => {
  const sample = (world, t) => weatherAt(world, 500, 700, t);
  const median = world => { const v = []; for (let t = 0; t < 7200; t += 7) { const w = sample(world, t); if (w.kind === 'clear') v.push(w.cloudiness); } v.sort((a, b) => a - b); return v[v.length >> 1]; };
  const desert = median(regions.desert), meadow = median(regions.meadow), woods = median(regions.woods), snow = median(regions.snow);
  assert.ok(desert < .2 && desert < meadow && meadow < woods && woods < snow, `${desert} ${meadow} ${woods} ${snow}`);
  for (const [name, world] of Object.entries(regions)) assert.ok(Math.abs(median(world) - CLOUDINESS[name]) < .08, name);
  // Smooth: no jumps between moments, except where rain itself starts or stops.
  for (let t = 0; t < 3600; t += .25) {
    const a = sample(regions.woods, t), b = sample(regions.woods, t + .25);
    if (a.kind === b.kind) assert.ok(Math.abs(a.cloudiness - b.cloudiness) < .02, `jump at ${t}`);
    if (a.kind !== 'clear') assert.equal(a.cloudiness, 1);
  }
  // Right before a wet spell, the sky has already clouded over.
  let checked = 0;
  for (let cell = 1; cell < 300 && checked < 10; cell++) {
    const before = sample(regions.woods, cell * WEATHER_CELL - .5), during = sample(regions.woods, cell * WEATHER_CELL + .5);
    if (before.kind === 'clear' && during.kind !== 'clear') { assert.ok(before.cloudiness > .85, `gathered: ${before.cloudiness}`); checked++; }
  }
  assert.ok(checked > 3);
  assert.equal(weatherAt(regions.desert, 0, 0, 0, 'rain').cloudiness, 1);
});
