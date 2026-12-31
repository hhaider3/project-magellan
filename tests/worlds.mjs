// What the unit tests share: worlds. Making a world and working out its roads
// is most of what the tests spend, so the tests in a file that only look at a
// world, or drive through it, use one between them for each seed. A test that
// changes its world (breaks things, twists a ramp, turns on synthwave), or
// that is about a world being made afresh, makes its own with createWorld.
import { createWorld } from '../world.mjs';

const worlds = new Map();
export function sharedWorld(seed) {
  if (!worlds.has(seed)) worlds.set(seed, createWorld(seed));
  return worlds.get(seed);
}
