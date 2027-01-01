import { waterWave } from './lakes.mjs?v=crags-1';
import { controlAxis } from './controls.mjs?v=slider-1';
export const TRANSFORM_SECONDS = 2.4;
export const BOAT_ENTER_DEPTH = .9;
export const BOAT_EXIT_DEPTH = .4;
export const SUBMARINE_SECONDS = 2.2;
export const DIVE_MIN_DEPTH = 5;
const DRAFT = .52, CLEARANCE = .9;
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const smooth = t => t * t * (3 - 2 * t);
// The fastest the sub rises or sinks (m/s): gentle near the surface, quicker
// the deeper it is.
export const diveSpeed = depth => 4.5 + Math.min(8.5, Math.max(0, depth - 8) * .14);

export function canDive(car) {
  return car.kind === 'atlas' && car.boatMode && car.floating && car.waterDepth >= DIVE_MIN_DEPTH
    && !car.flightMode && !car.flying && car.flight === 0;
}

// The boat stays deployed underneath. A request during its opening waits for
// the wheels to dock. A second press reverses even a part-completed seal.
export function toggleSubmarine(car) {
  if (car.submarineMode) car.submarineMode = false;
  else if (canDive(car)) {
    car.submarineMode = true;
    car.targetDepth = Math.min(car.waterDepth - CLEARANCE, Math.max(6.5, car.waterLevel - car.y));
  }
  return car.submarineMode;
}

function stepDive(car, dt) {
  if (!car.boatMode || car.waterDepth < DIVE_MIN_DEPTH - .7 || car.flightMode) car.submarineMode = false;
  if (car.submarineMode) {
    if (car.transform === 1) car.dive = Math.min(1, car.dive + dt / SUBMARINE_SECONDS);
  } else if (car.dive > 0) {
    // The two pressure shells meet at frame 65 of 111. Retract the mast
    // during ascent, but keep the hull sealed until it breaks the surface.
    const depth = car.floating ? car.waterLevel - car.y : 0;
    const sealed = depth > 2.6 ? .8 : depth > 1.05 ? .6 : 0;
    car.dive = Math.max(Math.min(sealed, car.dive), car.dive - dt / SUBMARINE_SECONDS);
  }
  if (!car.submarineMode && !car.dive) car.targetDepth = 0;
}

function diveTarget(car, input, world, level, bed, surface, dt) {
  if (car.dive <= .6 || !car.submarineMode) return surface;
  // Space and Shift trim the ballast. Releasing them holds the selected
  // keel depth. Sound ahead of the bow (or stern in reverse) on a rising bed.
  // Held down, the pumps build up: the deep is 150 m or more below. The chosen
  // depth never runs far ahead of the sub, so letting go stops it there.
  const trim = Number(!!input.brake) - Number(!!input.jump), depthNow = level - car.y;
  car.trimRate = trim && trim === Math.sign(car.trimRate || trim) ? trim * Math.min(11, Math.max(3.5, Math.abs(car.trimRate || 0) + 2.4 * dt)) : 0;
  const lead = diveSpeed(depthNow) * .4 + 1;
  if (trim) car.targetDepth = clamp(car.targetDepth + car.trimRate * dt, depthNow - lead, depthNow + lead);
  car.targetDepth = clamp(car.targetDepth, 4.2, Math.max(4.2, level - bed - CLEARANCE));
  const ahead = world.surface(car.x + car.vx * .55, car.z + car.vz * .55, car.y);
  const depth = clamp(car.targetDepth, DRAFT, Math.max(DRAFT, level - ahead - CLEARANCE));
  return surface + (level - depth - surface) * smooth((car.dive - .6) / .4);
}

// Hysteresis prevents repeated transforms when waves skim the same shoreline.
// Buoyancy begins at contact, independently of how far the panels have unfolded.
export function stepAmphibious(car, input, world, dt, groundAt) {
  car.time += dt;
  const water = world.waterAt?.(car.x, car.z);
  const touching = Boolean(water && car.y < water.level + .2);
  car.waterDepth = water?.depth ?? 0; car.waterLevel = water?.level ?? null;
  const requested = touching && water.depth > (car.boatMode ? BOAT_EXIT_DEPTH : BOAT_ENTER_DEPTH);
  if (requested && !car.boatMode) car.transformations++;
  car.boatMode = requested;
  car.transform = clamp(car.transform + (requested ? 1 : -1) * dt / TRANSFORM_SECONDS, 0, 1);
  const wasFloating = car.floating;
  car.floating = touching && (requested || (water.depth > .55 && car.transform > 0));
  stepDive(car, dt);
  if (!car.floating) return false;
  // Water arrests a ramp landing before the cabin can plunge below the surface.
  if (!wasFloating) car.vy = Math.max(-2, car.vy);

  const oldX = car.x, oldZ = car.z;
  const throttle = controlAxis(input.throttle, input.up, input.down);
  const forwardX = Math.sin(car.heading), forwardZ = Math.cos(car.heading);
  const forward = car.vx * forwardX + car.vz * forwardZ;
  car.steer += (controlAxis(input.steer, input.left, input.right) - car.steer) * (1 - Math.exp(-6 * dt));
  const thrust = Math.abs(throttle) * (throttle > 0 ? (forward < -.4 ? 14 : 10) : throttle < 0 ? (forward > .4 ? -17 : -5) : 0);
  const deployed = .35 + .65 * car.transform;
  car.vx += forwardX * thrust * deployed * dt; car.vz += forwardZ * thrust * deployed * dt;
  car.heading += car.steer * .83 * Math.min(1, Math.abs(forward) / 3) * Math.sign(forward || 1) * dt;
  const nx = Math.sin(car.heading), nz = Math.cos(car.heading), along = car.vx * nx + car.vz * nz;
  const slip = Math.exp(-2.2 * dt);
  car.vx = nx * along + (car.vx - nx * along) * slip;
  car.vz = nz * along + (car.vz - nz * along) * slip;
  const trim = car.submarineMode || car.dive > 0;
  const drag = Math.exp(-(.28 + car.dive * .42 + Math.hypot(car.vx, car.vz) * .024 + (input.brake && !trim ? 2 : 0)) * dt);
  car.vx *= drag; car.vz *= drag;
  if (!throttle && Math.hypot(car.vx, car.vz) < .06) car.vx = car.vz = 0;
  car.x += car.vx * dt; car.z += car.vz * dt;

  const support = groundAt(world, car.x, car.z, car.heading, car.y);
  const nextWater = world.waterAt?.(car.x, car.z);
  const level = nextWater?.level ?? water.level;
  const surface = Math.max(support.y, level - DRAFT + waterWave(car.x, car.z, car.time));
  const target = diveTarget(car, input, world, level, support.y, surface, dt);
  car.vy += ((target - car.y) * 49 - car.vy * 14) * dt;
  if (car.dive > 0) { const most = diveSpeed(level - car.y); car.vy = clamp(car.vy, -most, most); }
  const floor = Math.min(surface, support.y + CLEARANCE * car.dive);
  car.y = Math.max(floor, car.y + car.vy * dt);
  if (car.y === floor && car.vy < 0) car.vy = 0;
  car.groundY = support.y; car.grounded = false; car.onRoad = false; car.onDirt = false;
  car.rollVelocity = 0; car.coyote = 0; car.jumpBuffer = 0; car.jumpHeld = !!input.jump;
  car.landLock = .1;
  const pitch = (1 - car.dive) * (-.025 - Math.min(Math.abs(along), 20) * .004 + Math.sin(car.time * 1.8) * .012)
    - car.dive * clamp(car.vy * .05, -.21, .21) * Math.sign(along || 1);
  const roll = -car.steer * Math.min(Math.abs(along) / 20, 1) * (.1 + car.dive * .2) + Math.sin(car.time * 1.3) * .018 * (1 - car.dive);
  car.pitch += (pitch - car.pitch) * (1 - Math.exp(-4 * dt));
  car.roll = Math.atan2(Math.sin(car.roll), Math.cos(car.roll));
  car.roll += (roll - car.roll) * (1 - Math.exp(-5 * dt));
  car.impact *= Math.exp(-8 * dt);
  car.speed = car.vx * nx + car.vz * nz;
  const travelled = Math.hypot(car.x - oldX, car.z - oldZ);
  car.distance += travelled; car.boatDistance += travelled;
  // Floating is not airtime and must not award a jump for crossing a lake.
  car.airtime = 0; car.airDistance = 0; car.airRoll = 0;
  return true;
}
