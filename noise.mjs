// Shared maths for world generation: easing, seeded hashes, value and fractal noise.
export const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
export const mix = (a, b, t) => a + (b - a) * t;
export function smoothstep(a, b, x) { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); }
export function hash(x, z, seed) {
  let h = seed ^ Math.imul(x, 374761393) ^ Math.imul(z, 668265263);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
export function random(seed) {
  return () => { seed |= 0; seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
}
export function noise(x, z, seed) {
  const ix = Math.floor(x), iz = Math.floor(z);
  // Quintic interpolation keeps the first and second derivatives continuous.
  const fade = t => t * t * t * (t * (t * 6 - 15) + 10);
  const u = fade(x - ix), v = fade(z - iz);
  return mix(mix(hash(ix, iz, seed), hash(ix + 1, iz, seed), u), mix(hash(ix, iz + 1, seed), hash(ix + 1, iz + 1, seed), u), v);
}
export const rotate = (x, z) => [x * .8 - z * .6, x * .6 + z * .8];
// Noise for the shape of the land, 0–1 and spread much as noise() is, but as
// likely to slope one way as any other. noise() sets a height at each corner
// of its grid, so its slopes lean along the grid's lines: unseen in a patch of
// colour, but hills made from it line up in a maze, and ranges run due north or
// due east. Here each corner has a slope of its own too, facing any way round.
const TURNS = 256, FACING_X = new Float64Array(TURNS), FACING_Z = new Float64Array(TURNS);
for (let i = 0; i < TURNS; i++) { FACING_X[i] = Math.cos(i * 2 * Math.PI / TURNS); FACING_Z[i] = Math.sin(i * 2 * Math.PI / TURNS); }
// One corner's share, from its place hashed (as in hash, above).
function corner(h, dx, dz) {
  h = Math.imul(h ^ (h >>> 13), 1274126177); h ^= h >>> 16;
  const turn = h & 255;
  return FACING_X[turn] * dx + FACING_Z[turn] * dz + (h >>> 8 & 255) * (1 / 255);
}
export function evenNoise(x, z, seed) {
  const ix = Math.floor(x), iz = Math.floor(z), dx = x - ix, dz = z - iz;
  const u = dx * dx * dx * (dx * (dx * 6 - 15) + 10), v = dz * dz * dz * (dz * (dz * 6 - 15) + 10);
  const px = seed ^ Math.imul(ix, 374761393), qx = seed ^ Math.imul(ix + 1, 374761393), pz = Math.imul(iz, 668265263), qz = Math.imul(iz + 1, 668265263);
  const a = corner(px ^ pz, dx, dz), b = corner(qx ^ pz, dx - 1, dz), c = corner(px ^ qz, dx, dz - 1), d = corner(qx ^ qz, dx - 1, dz - 1);
  const near = a + (b - a) * u, far = c + (d - c) * u;
  return .1375 + .725 * (near + (far - near) * v);
}
// Fractal noise, 0–1: each octave turned and finer, so no grid shows through.
// layer: the noise it is made of (evenNoise for the shape of the land).
export function fbm(x, z, seed, octaves, gain = .5, layer = noise) {
  let sum = 0, norm = 0, amp = 1;
  for (let i = 0; i < octaves; i++) {
    sum += amp * layer(x, z, seed + i * 17); norm += amp;
    [x, z] = rotate(x * 2.03, z * 2.03); amp *= gain;
  }
  return sum / norm;
}
