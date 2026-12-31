// Fallen trunks, and the hollow ones still standing. How a log lies on the
// ground, what a car meets of it, and where the great ones lie right across a
// road with a way sawn through them, as Tunnel Log does in Sequoia National
// Park. Pure logic, no renderer.
import { clamp, hash } from './noise.mjs?v=regions-1';
import { PROP_TYPES, VARIANT, propSize } from './prop-types.mjs?v=forest-1';
import { ROAD_HALF } from './roads.mjs?v=forest-1';

// How far a point is from a segment, or from a prop: a log's whole length counts.
export function segmentGap(x, z, { ax, az, bx, bz }) {
  const ex = bx - ax, ez = bz - az, t = clamp(((x - ax) * ex + (z - az) * ez) / (ex * ex + ez * ez || 1), 0, 1);
  return Math.hypot(ax + ex * t - x, az + ez * t - z);
}
export const gapTo = (p, x, z) => p.ax === undefined ? Math.hypot(p.x - x, p.z - z) : segmentGap(x, z, p);
// The ends of a log lying along its own z, turned as it is drawn.
export function lengthOf(p, half) {
  const s = Math.sin(p.turn) * half, c = Math.cos(p.turn) * half;
  return { ax: p.x - s, az: p.z - c, bx: p.x + s, bz: p.z + c };
}

// The way through a tunnel log (scripts/build-sequoia.py): half its width,
// its height, and how far each half of the log runs on beyond it (m, × size).
export const TUNNEL = { half: 5.5, roof: 5.4, end: 22, thick: 4.3 };
// What is solid of one: the log either side of the road, as two runs of posts
// each so its sawn faces stay flat, and the roof over it.
export function tunnelSolids(p) {
  const { half, roof, end, thick } = TUNNEL, k = p.size, r = 1.3 * k, s = Math.sin(p.turn), c = Math.cos(p.turn);
  const run = (across, from, to) => ({ ax: p.x + c * across + s * from, az: p.z - s * across + c * from, bx: p.x + c * across + s * to, bz: p.z - s * across + c * to });
  const list = [];
  for (const side of [-1, 1]) for (const across of [-1, 0, 1]) list.push({ type: 'log', id: `${p.id}:${side}${across}`, x: p.x, z: p.z, y: p.y, h: 2 * thick * k, r, ...run(across * (thick * k - r), side * (half * k + r), side * end * k) });
  list.push({ type: 'log', id: `${p.id}:roof`, roof: true, x: p.x, z: p.z, y: p.y + roof * k, h: (2 * thick - roof) * k, r: thick * k * .8, ...run(0, -half * k, half * k) });
  return list;
}

// The way through an ancient sequoia, burnt out by old fires, along its own z
// (scripts/build-sequoia.py): half its width, how high it is where a car still
// fits, and how far from the trunk's middle it opens (m, × size).
export const HOLLOW = { half: 1.88, roof: 5.8, end: 3 };
// What is solid of one: a wall either side, and the whole trunk above.
export function hollowSolids(p) {
  const { half, roof, end } = HOLLOW, k = p.size, r = .92 * k, s = Math.sin(p.turn), c = Math.cos(p.turn), { taper } = PROP_TYPES.sequoia;
  const walls = [-1, 1].map(side => {
    const across = side * (half * k + r), to = end * k - r;
    return { type: 'log', id: `${p.id}:${side}`, x: p.x, z: p.z, y: p.y, h: roof * k, r, ax: p.x + c * across - s * to, az: p.z - s * across - c * to, bx: p.x + c * across + s * to, bz: p.z - s * across + c * to };
  });
  return [...walls, { type: 'sequoia', id: `${p.id}:above`, roof: true, x: p.x, z: p.z, y: p.y + roof * k, h: p.h - roof * k, r: p.r * (1 - taper * roof * k / p.h) }];
}

// Where they lie: at most one every SPACING metres of road, where the road is
// straight and level, clear of bridges and other roads, and the ground either
// side carries the log. in(x, z): how much of a point is a region with them.
const SPACING = 850, WITHIN = .85, PLACES = 14, FROM_ENDS = 120, APART = 260;
export function createTunnelLogs({ seed, roads, roadAt, surface, wet, reserved, within }) {
  const byRoad = new Map(), size = 1;
  function alongRoad(e) {
    const known = byRoad.get(e.id);
    if (known) return known;
    const list = [];
    if (byRoad.size > 600) byRoad.clear();
    byRoad.set(e.id, list);
    if (e.kind === 'highway' || e.kind === 'ring') return list; // (too wide for one, or a roundabout)
    for (let j = 0; j * SPACING < e.length; j++) for (let k = 0; k < PLACES; k++) {
      // Several places to try in each stretch, from a seeded start.
      const s = (j + (hash(j, Math.round(e.length), seed + 141) + k / PLACES) % 1) * SPACING;
      if (s < FROM_ENDS || s > e.length - FROM_ENDS) continue;
      const at = roads.along(e, s);
      if (within(at.x, at.z) < WITHIN) continue;
      const before = roads.along(e, s - 16), after = roads.along(e, s + 16), bend = Math.atan2(Math.sin(after.heading - before.heading), Math.cos(after.heading - before.heading));
      const road = roadAt(at.x, at.z), y = surface(at.x, at.z);
      if (Math.abs(bend) > .16 || road.bridge || road.approach || road.d > 2 || Math.abs(surface(after.x, after.z) - surface(before.x, before.z)) > 2.2) continue;
      const turn = at.heading + Math.PI / 2, dx = Math.sin(turn), dz = Math.cos(turn);
      const lies = [-22, -15, -9, 9, 15, 22].every(t => {
        const x = at.x + dx * t, z = at.z + dz * t, rise = surface(x, z) - y;
        return rise > -1.1 && rise < 3.4 && !wet(x, z) && !reserved(x, z) && roadAt(x, z).d > Math.abs(t) - ROAD_HALF - 1;
      });
      if (!lies) continue;
      const variant = VARIANT.log.tunnel, p = { id: `tunnel:${e.id}:${j}`, type: 'log', variant, road: e.id, s, x: at.x, z: at.z, y, turn, ...propSize('log', variant, size) };
      Object.assign(p, lengthOf(p, PROP_TYPES.log.models[variant].long * p.size));
      list.push({ ...p, solids: tunnelSolids(p) });
      break;
    }
    return list;
  }
  // Those that reach into a square, with `margin` metres round it. Of two
  // closer than APART (on one road, or two that meet) only one lies there.
  function inside(x0, z0, x1, z1, margin = 0) {
    const reach = TUNNEL.end + margin, cx = (x0 + x1) / 2, cz = (z0 + z1) / 2, radius = Math.hypot(x1 - x0, z1 - z0) / 2 + reach;
    if (radius < 200 && ![[0, 0], [-1, 0], [1, 0], [0, -1], [0, 1]].some(([u, v]) => within(cx + u * radius, cz + v * radius) > .2)) return [];
    const all = roads.roadsNear(cx, cz, radius + APART, true).flatMap(alongRoad);
    return all.filter(p => p.x > x0 - reach && p.x < x1 + reach && p.z > z0 - reach && p.z < z1 + reach && !all.some(q => q.id < p.id && Math.hypot(q.x - p.x, q.z - p.z) < APART));
  }
  // The start of a drive toward the nearest one, on its own road (null if
  // there's none within reach).
  function before(x, z, reach, fine) {
    const near = inside(x - reach, z - reach, x + reach, z + reach).sort((a, b) => Math.hypot(a.x - x, a.z - z) - Math.hypot(b.x - x, b.z - z));
    for (const log of near) {
      const e = roads.roadsNear(log.x, log.z, 20, true).find(({ id }) => id === log.road);
      for (const way of [1, -1]) {
        const from = log.s - way * 85;
        if (!e || from < 20 || from > e.length - 20) continue;
        const p = roads.along(e, from);
        if (fine(p.x, p.z)) return { x: p.x, z: p.z, heading: way > 0 ? p.heading : p.heading + Math.PI };
      }
    }
    return null;
  }
  return { inside, before };
}
