// How much the clouds overhead take of the light, read from the very clouds
// the sky draws: the same noise and the same sums as its shader, worked out
// here for a few directions. So the land is sunlit when the sky shows the sun,
// and in flat grey light when it is covered, rain or no rain. Pure logic, no
// renderer, so it is unit-tested.
import { smoothstep } from './noise.mjs?v=crags-1';

const SIZE = 256, CELLS = 32;
// The sky's noise: smooth, tiling, 0 to 255.
export const CLOUD_NOISE = (() => {
  let seed = 1234;
  const random = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
  const lattice = Array.from({ length: CELLS * CELLS }, random), data = new Uint8Array(SIZE * SIZE);
  const at = (x, z) => lattice[z % CELLS * CELLS + x % CELLS];
  for (let y = 0; y < SIZE; y++) for (let x = 0; x < SIZE; x++) {
    const fx = x / SIZE * CELLS, fz = y / SIZE * CELLS, ix = Math.floor(fx), iz = Math.floor(fz);
    let u = fx - ix, v = fz - iz; u = u * u * (3 - 2 * u); v = v * v * (3 - 2 * v);
    data[y * SIZE + x] = Math.round(((at(ix, iz) * (1 - u) + at(ix + 1, iz) * u) * (1 - v) + (at(ix, iz + 1) * (1 - u) + at(ix + 1, iz + 1) * u) * v) * 255);
  }
  return { data, size: SIZE };
})();

const mix = (a, b, t) => a + (b - a) * t, clamp01 = v => Math.min(1, Math.max(0, v));
// As the graphics card reads it: blended between the four nearest texels.
function noise(x, y) {
  const fx = x * SIZE - .5, fy = y * SIZE - .5, ix = Math.floor(fx), iy = Math.floor(fy), u = fx - ix, v = fy - iy, wrap = SIZE - 1, { data } = CLOUD_NOISE;
  const x0 = ix & wrap, x1 = (ix + 1) & wrap, y0 = (iy & wrap) * SIZE, y1 = ((iy + 1) & wrap) * SIZE;
  return ((data[y0 + x0] * (1 - u) + data[y0 + x1] * u) * (1 - v) + (data[y1 + x0] * (1 - u) + data[y1 + x1] * u) * v) / 255;
}
function fbm(x, y) {
  let sum = 0, share = .5;
  for (const scale of [2.03, 2.01, 2.02, 1]) { sum += noise(x, y) * share; share /= 2; [x, y] = [(.8 * x + .6 * y) * scale, (-.6 * x + .8 * y) * scale]; }
  return sum / .9375;
}

// How thick the cloud is that the sky shows in a direction (a unit vector),
// 0 to 1. clouds: the cloudiness; cover: how far rain or snow has closed the
// sky into a deck; seconds: the sky's clock. This is sky.mjs's shader, step
// by step ("Clouds drift with the wind"): keep the two the same.
export function cloudDensity([x, y, z], clouds, cover, seconds) {
  const over = Math.max(y, 0) + .12;
  let px = x / over * .11 + .0018 * seconds, py = z / over * .11 + .0011 * seconds;
  const warpX = noise(px * .5 + .0011 * seconds, py * .5 - .0006 * seconds) - .5, warpY = noise(px * .5 + .43 - .0008 * seconds, py * .5 + .71 - .0012 * seconds) - .5;
  px += warpX * .045; py += warpY * .045;
  const qx = px * .055 - .0003 * seconds, qy = py * .055 + .0002 * seconds;
  const gather = noise(qx, qy), size = noise(qx * 1.3 + .37, qy * 1.3 + .11), wisp = smoothstep(.63, .8, noise(qx * .8 + .71, qy * .8 + .53));
  let n = mix(fbm(px, py), fbm(px * .45 + .19, py * .45 + .83), smoothstep(.35, .65, size));
  let ax = .8 + (size - .5) * .6, ay = .6 + (gather - .5) * .6; const length = Math.hypot(ax, ay); ax /= length; ay /= length;
  const wx = (px * ax + py * ay) * .32, wy = (py * ax - px * ay) * 2.2;
  n = mix(n, noise(wx, wy) * .62 + noise(wx * 2.1 + .3, wy * 2.1 + .3) * .38, wisp);
  const deck = smoothstep(.12, .45, cover), amount = clamp01(Math.max(clouds, cover) + (gather - .5) * .55 * (1 - deck));
  const low = mix(.74, .2, amount), edge = mix(.07, .24, wisp) + .08 * (1 - amount);
  return mix(smoothstep(low, low + edge, n) * mix(1, .42, wisp * (1 - deck)) * smoothstep(0, .14, y), 1, deck * smoothstep(-.02, .02, y));
}

// The cloud in front of the sun (or the moon): over a patch 5° across, so the
// light comes and goes softly as a cloud's edge passes.
const PATCH = [[0, 0], [.045, 0], [-.045, 0], [0, .045], [0, -.045]];
export function cloudBefore([x, y, z], clouds, cover, seconds) {
  const flat = Math.hypot(x, z) || 1, rx = z / flat, rz = -x / flat;
  let sum = 0;
  for (const [side, up] of PATCH) sum += cloudDensity([x + rx * side - x / flat * y * up, y + flat * up, z + rz * side - z / flat * y * up], clouds, cover, seconds);
  return sum / PATCH.length;
}
// And across the whole sky, from 12° up to overhead.
const DOME = Array.from({ length: 40 }, (_, i) => { const up = .2 + .78 * (i + .5) / 40, turn = i * 2.39996, out = Math.sqrt(1 - up * up); return [Math.cos(turn) * out, up, Math.sin(turn) * out]; });
export const cloudAcross = (clouds, cover, seconds) => DOME.reduce((sum, way) => sum + cloudDensity(way, clouds, cover, seconds), 0) / DOME.length;

// What that leaves of the light. shade: how far the direct light is taken, 0
// to 1. A lone cloud passing the sun takes half (it shades only some of the
// land in view); under a mostly covered sky, whatever gap the sun finds, there
// is hardly any. grey: how far the sky as a whole is an overcast, so that the
// fill comes from cloud and not from blue sky.
export function lightUnder(before, across) {
  const grey = smoothstep(.55, .88, across);
  return { grey, shade: Math.max(grey, before * mix(.5, 1, smoothstep(.3, .7, across))) };
}
