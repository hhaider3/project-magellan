// The Canyons' own land: a high plateau of level rock beds, cut by winding
// canyons with stepped walls and worn back, where it is oldest, to mesas and
// buttes standing on an open valley floor. Pure logic (numbers in, numbers
// out), used by the Canyons' entry in regions.mjs.
//
// It works from one broad field whose middle value runs in long winding lines:
// the canyons. Away from a line the ground stays at the valley floor for a
// while, then climbs the walls. How wide the floor is decides everything else:
// narrow, and the plateau is whole but for its canyons; wide, and only its
// strongest parts are left, as mesas and buttes.
import { clamp, fbm, hash, mix, noise, smoothstep } from './noise.mjs?v=regions-1';

// Height above sea level of the valley floors (m). The beds of rock lie at the
// same heights everywhere (strata.mjs), so walls that face each other match.
export const FLOOR = 14;
// The walls, from their foot inward: [metres in, metres up]. Cliffs of hard
// rock, with slopes of softer rock and fallen stone between them.
const PLATEAU = [[0, 0], [26, 13], [34, 41], [54, 46], [68, 53], [76, 82], [98, 87], [105, 106], [150, 111]];
// The buttes of the open valleys: one tall cliff on a long skirt of scree.
const BUTTE = [[0, 0], [30, 12], [46, 25], [54, 70], [58, 73], [64, 88], [90, 91], [120, 92], [150, 93]];
export const RIM = PLATEAU.at(-1)[1];
function climb(wall, d) {
  if (d <= 0) return 0;
  for (let i = 1; i < wall.length; i++) if (d < wall[i][0]) { const [a, h] = wall[i - 1], [b, k] = wall[i]; return h + (k - h) * (d - a) / (b - a); }
  return wall.at(-1)[1];
}

// How far in from the foot of a canyon wall a point is (m; below 0 on the
// valley floor), and how open the country is there, 0 plateau to 1 buttes.
const SPREAD = 600, STEP = 8;
const openAt = (x, z, seed) => smoothstep(.48, .66, noise(x / 1700 + 3.7, z / 1700 - 8.1, seed + 601));
// The region's share of a point as a straight ramp across its border, 0-1
// (undoing smoothstep), and how much of the plateau is left along it.
const rampOf = share => .5 - Math.sin(Math.asin(clamp(1 - 2 * share, -1, 1)) / 3);
const EDGE = .35, keptOf = ramp => smoothstep(EDGE, .65, ramp);
// At least this much of a climb is fitted in, however narrow the border (m).
const CLIMB = PLATEAU.at(-1)[0] / (1 - EDGE);
function wallAt({ x, z, seed, shareAt }, ramp) {
  const open = openAt(x, z, seed);
  const wx = (noise(x / 640 + 1.3, z / 640, seed + 602) - .5) * .7, wz = (noise(x / 640, z / 640 - 5.9, seed + 603) - .5) * .7;
  const whole = ramp >= 1, rampX = whole ? 1 : rampOf(shareAt(x + STEP, z)), rampZ = whole ? 1 : rampOf(shareAt(x, z + STEP));
  const narrow = Math.hypot(rampX - ramp, rampZ - ramp) / STEP;
  // Where the region ends gradually its plateaus are worn away toward the
  // edge, to mesas; where it ends within a few hundred metres there's no room.
  const worn = .6 * (1 - smoothstep(.0017, .004, narrow));
  const field = (px, pz, r) => Math.abs(fbm(px / SPREAD + wx, pz / SPREAD + wz, seed + 604, 2, .4) * 2 - 1) - (1 - keptOf(r)) * worn;
  // Its value over its slope is close to a distance, so the walls are as
  // steep wherever they stand.
  const v = field(x, z, ramp), gx = (field(x + STEP, z, rampX) - v) / STEP, gz = (field(x, z + STEP, rampZ) - v) / STEP;
  const away = Math.max((v - mix(.15, .36, open)) / Math.sqrt(gx * gx + gz * gz + 2.2e-6), butteAt(x, z, seed));
  // Never further in than it is from the region's edge, so that a border is a
  // wall like any other.
  return { away: whole ? away : Math.min(away, (ramp - EDGE) * Math.max(CLIMB, 1 / Math.max(narrow, 1e-5))), open };
}
// Lone buttes stand about the open valleys, one to most squares of BUTTES
// metres, each with its own outline: how far in from its foot a point is.
// Whether one stands is settled by how open the country is at its middle: asked
// at each point instead, a butte would be sliced off where the answer changes.
const BUTTES = 430;
function butteAt(x, z, seed) {
  let best = -Infinity;
  const ci = Math.floor(x / BUTTES - .5), cj = Math.floor(z / BUTTES - .5);
  for (let i = ci; i <= ci + 1; i++) for (let j = cj; j <= cj + 1; j++) {
    const rare = hash(i, j, seed + 610) / .8;
    if (rare > 1) continue;
    const bx = (i + .28 + .44 * hash(i, j, seed + 611)) * BUTTES, bz = (j + .28 + .44 * hash(i, j, seed + 612)) * BUTTES, dx = x - bx, dz = z - bz;
    const turn = hash(i, j, seed + 613) * Math.PI, c = Math.cos(turn), s = Math.sin(turn), long = 1 + hash(i, j, seed + 614) ** 2 * 1.3;
    const u = (dx * c + dz * s) / long, w = dz * c - dx * s, r = Math.hypot(u, w), angle = Math.atan2(w, u);
    const size = 68 + 50 * hash(i, j, seed + 615), outline = 1 + .12 * Math.sin(angle * 2 + turn * 5) + .07 * Math.sin(angle * 3 + turn * 9);
    // (Small ones are steeper, so that they too reach a flat top.)
    const inward = (size * outline - r) * Math.max(1, 98 / size);
    if (inward > best && inward > -120 && rare <= openAt(bx, bz, seed)) best = inward;
  }
  return best;
}

export function canyonLand(h, site) {
  const { x, z, seed, share } = site;
  h = mix(h, FLOOR + (h - FLOOR) * .3, share);
  const ramp = rampOf(share);
  if (ramp < EDGE - .15) return h;
  const { away, open } = wallAt(site, ramp);
  site.wall = smoothstep(-45, 0, away);
  if (away < -30) return h;
  // Alcoves and buttresses along the walls.
  const d = away + (noise(x / 44, z / 44, seed + 605) - .5) * 22 + (noise(x / 15 + 2.2, z / 15, seed + 606) - .5) * 7;
  if (d <= 0) return h;
  // Here and there a plateau's wall has come down in one long slope that can be
  // driven (a lone butte would be left a cone).
  const fallen = smoothstep(.66, .74, noise(x / 310 - 6.6, z / 310, seed + 607)) * (1 - open);
  const up = mix(climb(PLATEAU, d), climb(BUTTE, d), open);
  return h + mix(up, Math.min(RIM, d * .62), fallen);
}
