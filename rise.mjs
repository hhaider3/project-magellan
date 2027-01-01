// The shot that turns the view into the map as you reach a lookout: the
// camera climbs from wherever it is to straight above the tower, north up,
// where its picture and the map (chart.mjs) are the same land at the same
// scale, so one can become the other on the way.
import { clamp, mix, smoothstep } from './noise.mjs?v=crags-1';

export const RISE_SECONDS = 5.2;
export const PACE_SECONDS = .7; // the drive slows to a stop over the first of it
const START = 14;               // m: how far ahead of the camera the climb pivots at first
const STEEPEST = Math.PI / 2 - .012; // (never quite straight down, so the view keeps a direction)
const WIPE = [560, 2700];       // m: how high the view is as the map starts to spread over it, and once it covers it
const LENS = 34;                // degrees: the field of view at the top; a longer one than the drive's flattens the hills, as a map does

const turn = angle => Math.atan2(Math.sin(angle), Math.cos(angle)); // the short way round

// from: the camera as it is: where, its heading (0 north, π/2 west, as the
// car's), pitch (down is positive), roll and field of view (degrees).
// tower: its foot. height: the view's, in page pixels. scale: the map's at the
// end (page pixels a metre).
export function createRise({ from, tower, height, scale }) {
  const half = degrees => Math.tan(degrees * Math.PI / 360), flat = Math.cos(from.pitch);
  const pivot = { x: from.x + Math.sin(from.heading) * flat * START, y: from.y - Math.sin(from.pitch) * START, z: from.z + Math.cos(from.heading) * flat * START };
  const top = height / (2 * scale * half(LENS)), north = turn(from.heading);
  return {
    // The shot, a share (0 to 1) of the way through.
    at(share) {
      const p = clamp(share, 0, 1), over = smoothstep(0, .46, p);
      // The distance grows by an even factor, so the land shrinks steadily.
      const distance = START * (top / START) ** smoothstep(0, 1, p), pitch = mix(from.pitch, STEEPEST, smoothstep(0, .5, p)), heading = north * (1 - smoothstep(.06, .6, p));
      const fov = mix(from.fov, LENS, smoothstep(.35, .85, p)), level = Math.cos(pitch), span = 2 * distance * half(fov);
      return {
        x: mix(pivot.x, tower.x, over) - Math.sin(heading) * level * distance,
        y: mix(pivot.y, tower.y, over) + Math.sin(pitch) * distance,
        z: mix(pivot.z, tower.z, over) - Math.cos(heading) * level * distance,
        heading, pitch, roll: from.roll * (1 - smoothstep(0, .3, p)), fov, distance,
        scale: height / span,
        // How far the map has spread (0 to 1), by how much land is in view.
        spread: clamp(Math.log(span / WIPE[0]) / Math.log(WIPE[1] / WIPE[0]), 0, 1),
        // How far the weather and the clouds have been left below.
        clear: smoothstep(50, 330, distance),
      };
    },
  };
}
