// The shape of the land: open plains, hill country and mountain ranges, its
// climate and so where each region lies, and what a region does to its own
// land (regions.mjs: the desert's dunes and mesas). Pure logic (numbers in, numbers out), shared by
// the worker that builds the terrain and the physics that drives on it.
//
// A broad "land type" field decides where each kind of country lies: 0 is
// flat plains, rising through hills to mountains near 1. Ranges follow long,
// warped belts, so they read as chains of peaks rather than round blobs.
import { noise, fbm, rotate, smoothstep, clamp, mix } from './noise.mjs?v=regions-1';
import { REGIONS, SNOW_LINE, TREELINE } from './regions.mjs?v=canyons-1';
export { SNOW_LINE, TREELINE };

// Ridged multifractal, 0–1: sharp crests, and each octave's detail weighted by
// the one below, so ridgelines are rugged while valley floors stay smooth.
// Each crest is rounded just a little: a perfect V is sharper than the 4 m
// terrain grid can show, and would alias into saw teeth along the slopes.
const CREST = .08;
export function ridged(x, z, seed, octaves) {
  let sum = 0, norm = 0, amp = 1, weight = 1;
  for (let i = 0; i < octaves; i++) {
    const v = noise(x, z, seed + i * 31) * 2 - 1;
    let n = (1 - Math.sqrt(v * v + CREST * CREST)) / (1 - CREST);
    n *= n * weight; weight = clamp(n * 1.8, 0, 1);
    sum += n * amp; norm += amp;
    [x, z] = rotate(x * 2.07, z * 2.07); amp *= .5;
  }
  return sum / norm;
}

// Highest peaks rise about this far above the land around them.
export const PEAK = 380;
// Plains stay open around the start; ranges may rise beyond about 1.7 km.
const START_PLAINS = 700, START_OPEN = 1700;

// How the land lies where no region changes it (relief, regions.mjs).
const PLAIN = { swell: 7, hills: 1, rollers: 1 };

export function createLandforms(seed, regions = REGIONS) {
  // 0 plains … 1 mountains.
  function landType(x, z) {
    const wx = (noise(x / 2600 + 3.1, z / 2600 - 7.7, seed + 401) - .5) * .9, wz = (noise(x / 2600 - 5.2, z / 2600 + 1.9, seed + 402) - .5) * .9;
    // A very broad ridged field lifts the land along lines: mountain belts.
    const chain = ridged(x / 7000 + wx * .6, z / 7000 + wz * .6, seed + 404, 2);
    const t = fbm(x / 4200 + wx, z / 4200 + wz, seed + 403, 3) * .62 + chain * .5 - .05;
    return mix(.34, t, smoothstep(START_PLAINS, START_OPEN, Math.hypot(x, z)));
  }
  const mountainOf = t => smoothstep(.52, .66, t), hillsOf = t => smoothstep(.4, .52, t);
  // The climate, two broad fields that decide where the regions lie
  // (regions.mjs). cold, 0 hot to 1 cold: one very broad field, so the sand and
  // the snow are decided together and lie far apart, with temperate land
  // between. dry, 0 wet to 1 dry: about half as broad, and warped (one coarse
  // noise layer would read as squares), so each belt of the one is broken up
  // by the other. (The first is shifted so the start isn't on a noise lattice
  // point, where every octave would peak together and most worlds would begin
  // in sand or snow.)
  function climateAt(x, z) {
    const cx = (noise(x / 4000 - 4.4, z / 4000, seed + 217) - .5) * .35, cz = (noise(x / 4000, z / 4000 - 2.7, seed + 218) - .5) * .35;
    const dx = (noise(x / 1900 + 2.2, z / 1900, seed + 192) - .5) * 1.1, dz = (noise(x / 1900, z / 1900 + 6.1, seed + 193) - .5) * 1.1;
    return { cold: fbm(x / 8000 + cx + 6.11, z / 8000 + cz + 6.856, seed + 216, 3, .4), dry: fbm(x / 3400 + dx, z / 3400 + dz, seed + 191, 3) };
  }
  // How much of a point is each region placed by its climate, 0–1, whatever
  // its height: each takes its part of what those before it in the table
  // leave. The last point's are kept, as it's asked about each region in turn.
  const placed = regions.filter(region => region.place), order = new Map(placed.map((region, i) => [region.id, i]));
  const shares = new Float64Array(placed.length), shaped = placed.map((region, i) => ({ region, i })).filter(({ region }) => region.shape || Object.keys(region.relief).some(key => region.relief[key] !== PLAIN[key]));
  const elsewhere = new Float64Array(placed.length);
  let sharesX = NaN, sharesZ = NaN;
  function sharesAt(x, z) {
    if (x === sharesX && z === sharesZ) return shares;
    shareOut(x, z, shares); sharesX = x; sharesZ = z;
    return shares;
  }
  // (Some keep away from the start: startsBeyond.)
  function shareOut(x, z, into) {
    const climate = climateAt(x, z), out = Math.hypot(x, z);
    let left = 1;
    for (let i = 0; i < placed.length; i++) { const { startsBeyond: far } = placed[i]; into[i] = placed[i].place(climate) * (far ? smoothstep(far * .45, far, out) : 1) * left; left -= into[i]; }
    return into;
  }
  const regionMask = (id, x, z) => order.has(id) ? sharesAt(x, z)[order.get(id)] : 0;
  // Everything about the land at a point. offroad (0 on a road, 1 away from
  // it) calms the small rollers under roads, as before.
  function sample(x, z, offroad = 1) {
    const type = landType(x, z), mountain = mountainOf(type), hills = hillsOf(type);
    // The regions here, as far as they aren't mountains, and how they lie.
    let swell = PLAIN.swell, rolling = PLAIN.hills, rollers = PLAIN.rollers;
    const here = sharesAt(x, z);
    for (const { region, i } of shaped) {
      const share = here[i] * (1 - mountain);
      swell = mix(swell, region.relief.swell, share); rolling = mix(rolling, region.relief.hills, share); rollers = mix(rollers, region.relief.rollers, share);
    }
    let h = 12 + (fbm(x / 3200, z / 3200, seed + 410, 2) - .5) * 26;              // broad tilt
    h += (fbm(x / 420, z / 420, seed + 411, 3) - .5) * swell;                      // plains swell
    h += (fbm(x / 240, z / 240, seed + 412, 4) - .5) * 52 * hills * rolling;       // hill country
    h += (noise(x * .019 + 4.1, z * .019 + 3.2, seed + 31) - .5) * (1.2 + offroad * 5 * rollers);
    if (mountain > 0) {
      const wx = (fbm(x / 900 + 9.4, z / 900, seed + 420, 2) - .5) * .8, wz = (fbm(x / 900, z / 900 - 4.4, seed + 421, 2) - .5) * .8;
      const crest = ridged(x / 1150 + wx, z / 1150 + wz, seed + 422, 5), foothills = fbm(x / 700, z / 700, seed + 423, 3);
      h += (Math.pow(crest, 1.35) * PEAK + (foothills - .35) * 70) * mountain;
      // Crags: finer rugged relief on the upper slopes, so faces are not
      // smooth cones up close; the lower slopes stay grassy and smooth.
      const high = smoothstep(.12, .45, crest) * mountain;
      if (high > 0) h += (ridged(x / 95 + wx * 4, z / 95 + wz * 4, seed + 424, 2) - .32) * 16 * high;
    }
    let wall = 0;
    for (const { region, i } of shaped) {
      const share = here[i] * (1 - mountain);
      if (!region.shape || share <= .01) continue;
      const site = { x, z, seed, share, hills, offroad, wall: 0, shareAt: (px, pz) => shareOut(px, pz, elsewhere)[i] * (1 - mountainOf(landType(px, pz))) };
      h = region.shape(h, site); wall = Math.max(wall, site.wall);
    }
    // wall: how much this is ground roads keep off, 0-1: canyon walls and the
    // plateaus above them.
    return { height: h, type, mountain, hills, wall };
  }
  return { sample, landType, climateAt, regionMask, mountainAt: (x, z) => mountainOf(landType(x, z)), hillsAt: (x, z) => hillsOf(landType(x, z)) };
}
