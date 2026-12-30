// Weather by region: pure logic, no renderer, so the odds are unit-tested.
// Every WEATHER_AREA square and WEATHER_CELL seconds draws one seeded roll,
// and it rains (or snows) when the roll falls under the region's chance. So
// weather is the same for everyone in an area for a couple of minutes, then
// moves on; the game eases between states, so nothing switches abruptly.
import { hash } from './world.mjs?v=regions-1';
import { smoothstep } from './noise.mjs?v=regions-1';
import { REGIONS, STORMS, regionsOf, regionWeights } from './regions.mjs?v=regions-1';
export { regionWeights };

export const WEATHER_CELL = 120; // seconds
export const WEATHER_AREA = 2000; // metres
// What falls in each region and how often, and how cloudy its sky usually is
// (0 clear, 1 overcast), are in its entry in regions.mjs. The cloud wanders
// around that over a few minutes, and builds toward overcast shortly before
// rain or snow.
const odds = key => Object.fromEntries(REGIONS.filter(region => region.share !== null).map(region => [region.id, region.weather[key]]));
export const PRECIPITATION = odds('chance'), CLOUDINESS = odds('cloudy');
// Deserts sometimes have a sandstorm instead: the wind picks the sand up and
// visibility drops to under a hundred metres. Only deep in the sand, so storms
// never blow out over meadows or woods. In the snow (the snowfields and the
// Frostlands), part of the snowfall comes as a snowstorm: a gale drives it
// into a whiteout, closing the view in as a sandstorm does.
export const SANDSTORM = STORMS.sandstorm.chance, SNOWSTORM = STORMS.snowstorm.chance;
export const CLOUD_DRIFT_CELL = 80; // seconds between cloudiness keyframes
const GATHER = 35; // seconds of build-up before precipitation starts

// The chance of precipitation here, and whether it would fall as snow.
export function precipitationChance(weights, regions = REGIONS) {
  let chance = 0, snowy = 0;
  for (const { id, weather } of regions) {
    chance += weather.chance * (weights[id] ?? 0);
    if (weather.falls === 'snow') snowy += weights[id] ?? 0;
  }
  return { chance, kind: snowy > .5 ? 'snow' : 'rain' };
}

// The chance of a storm here: only where a point is mostly regions that have
// that storm (and so any snow in a snowstorm falls as snow, never rain).
function stormChance(storm, weights, regions) {
  let share = 0;
  for (const { id, weather } of regions) if (weather.storm === storm) share += weights[id] ?? 0;
  return STORMS[storm].chance * smoothstep(...STORMS[storm].core, share);
}
export const sandstormChance = (weights, regions = REGIONS) => stormChance('sandstorm', weights, regions);
export const snowstormChance = (weights, regions = REGIONS) => stormChance('snowstorm', weights, regions);

// The seeded roll for an area and time cell: uniform in [0, 1), plus how heavy
// any precipitation is.
export function weatherRoll(seed, x, z, time) {
  const ax = Math.floor(x / WEATHER_AREA), az = Math.floor(z / WEATHER_AREA), cell = Math.floor(time / WEATHER_CELL);
  return { roll: hash(ax * 7919 + cell, az * 104729 - cell, seed + 7307), heaviness: .55 + .45 * hash(ax + cell * 31, az - cell * 17, seed + 7311) };
}

// Smooth, seeded wander of the cloud cover: -1 to 1, changing over minutes.
export function cloudWander(seed, x, z, time) {
  const ax = Math.floor(x / WEATHER_AREA), az = Math.floor(z / WEATHER_AREA), t = time / CLOUD_DRIFT_CELL, cell = Math.floor(t);
  const f = smoothstep(0, 1, t - cell), at = c => hash(ax * 613 + c, az * 409 - c, seed + 7321) * 2 - 1;
  return at(cell) * (1 - f) + at(cell + 1) * f;
}

// What the weather should be at a point: 'clear', 'rain', 'snow',
// 'snowstorm' or 'sandstorm', with a
// strength from 0 to 1, and how cloudy the sky is (0–1). A forced kind
// (?weather=…) skips the roll.
export function weatherAt(world, x, z, time, forced = null) {
  const regions = regionsOf(world), weights = regionWeights(world, x, z), { chance, kind } = precipitationChance(weights, regions);
  const region = Object.entries(weights).sort((a, b) => b[1] - a[1])[0][0];
  let base = 0;
  for (const { id, weather } of regions) base += weather.cloudy * (weights[id] ?? 0);
  // Desert skies stay mostly clear, so they wander less.
  const clouds = Math.min(.92, Math.max(0, base + cloudWander(world.seed, x, z, time) * (.06 + .2 * base)));
  const storms = sandstormChance(weights, regions), blizzards = snowstormChance(weights, regions);
  // A sandstorm hides the sky behind the sand itself, so it brings no cloud.
  if (forced) return { kind: forced, strength: forced === 'clear' ? 0 : 1, chance, storms, blizzards, region, cloudiness: forced === 'clear' || forced === 'sandstorm' ? clouds : 1 };
  const { roll, heaviness } = weatherRoll(world.seed, x, z, time);
  // The lowest part of the snow's share of the roll blows up into a snowstorm.
  if (roll < blizzards) return { kind: 'snowstorm', strength: heaviness, chance, storms, blizzards, region, cloudiness: 1 };
  if (roll < chance) return { kind, strength: heaviness, chance, storms, blizzards, region, cloudiness: 1 };
  // The same roll, just above the precipitation's share: never both at once.
  if (roll < chance + storms) return { kind: 'sandstorm', strength: heaviness, chance, storms, blizzards, region, cloudiness: clouds };
  // Clouds gather ahead of the next spell of rain or snow.
  const upcoming = weatherRoll(world.seed, x, z, time + GATHER).roll < chance;
  const into = upcoming ? smoothstep(WEATHER_CELL - GATHER, WEATHER_CELL, time % WEATHER_CELL) : 0;
  return { kind: 'clear', strength: 0, chance, storms, blizzards, region, cloudiness: clouds + (.95 - clouds) * into };
}
