// The Canyons' free-standing rock: natural arches and towers, which the land
// itself (one height at each point) can't make. Each is grown from its own
// seed, so no two are alike, out of the same beds of rock as the cliffs
// (strata.mjs). Pure logic (numbers in, numbers out), shared by the worker,
// which builds what is drawn, and the physics, which needs what is solid; both
// come from the same outline, so what you see is what you hit.
//
// An arch is a rock's cross-section swept along from one foot to the other,
// between the outline of its opening and its outer outline. A tower is rings
// of rock, one above another. In a rock's own space x runs across the opening,
// y is up from the ground at its middle and z runs through it.
import { hash, mix, noise, smoothstep, clamp } from './noise.mjs?v=regions-1';
import { proud } from './strata.mjs?v=canyons-1';

// How far below the ground at its middle a rock carries on (m).
const ROOT = 5;
// The kinds, and how big each comes: every pair is a range to pick from (m).
// opening: half its width, and its height. feet and top: how thick the rock is
// there; deep: half its thickness front to back, at the feet and the top.
// (A window's outer outline is the wall of rock it is worn through instead.)
export const FORMS = {
  // Tall and slender, alone on open ground (after Delicate Arch).
  delicate: { opening: [[5.2, 6.8], [12, 16]], feet: [3.2, 5], top: [2.8, 3.8], deep: [[2.4, 3], [1.9, 2.4]], lean: .1 },
  // A long, thin ribbon of rock (after Landscape Arch).
  ribbon: { opening: [[16, 23], [11, 15]], feet: [6, 9], top: [2, 2.7], deep: [[3.6, 4.6], [1.7, 2.2]], lean: .05 },
  // An opening worn through a standing wall (after the Windows).
  window: { opening: [[7, 9.5], [8.5, 11.5]], wall: [[9, 15], [5.5, 9]], deep: [[4.2, 5.4], [3.4, 4.2]] },
  // Two arches from one foot (after Double Arch).
  double: { opening: [[9, 12], [11, 15]], feet: [4.5, 6], top: [3, 4], deep: [[3.2, 4], [2.3, 2.9]], twin: true },
  // Broad enough for a road (its opening is given by the road's own width).
  gate: { opening: [[11, 14], [12, 16]], feet: [6, 9], top: [4, 5.6], deep: [[4.6, 6], [3.4, 4.4]] },
  // Towers (after Monument Valley's): how tall, how broad (its radius) once
  // clear of its skirt of rubble, and its shape from above, wide and deep.
  spire: { tower: true, tall: [38, 58], broad: [6.4, 9], slab: [1.15, .72] },
  sisters: { tower: true, tall: [32, 46], broad: [5.4, 7], slab: [.95, .8], count: 3 },
  balanced: { tower: true, tall: [14, 19], broad: [4.4, 5.8], slab: [1.1, .85], balanced: true },
};
export const ARCHES = Object.keys(FORMS).filter(form => !FORMS[form].tower), TOWERS = Object.keys(FORMS).filter(form => FORMS[form].tower);

const power = (v, e) => Math.sign(v) * Math.abs(v) ** e;
// Smooth bumps in three dimensions, about -1 to 1.
const rough = (x, y, z, seed) => noise(x + y * .37, z - y * .61, seed) + noise(x * .8 - z * .6 + 9.3, y, seed + 1) - 1;

// The pieces a rock is made of: the arches' sweeps and the towers' columns,
// each with everything about it picked. rock: { form, seed, half } (half: how
// far its opening must reach either side of the middle, for a road).
const shapes = new Map();
function piecesOf(rock) {
  const key = `${rock.form}:${rock.seed}:${rock.half ?? ''}`;
  if (shapes.has(key)) return shapes.get(key);
  const form = FORMS[rock.form], { seed } = rock;
  let roll = 0;
  const pick = ([a, b]) => mix(a, b, hash(++roll, 5, seed)), even = () => hash(++roll, 5, seed) * 2 - 1;
  const pieces = [];
  if (form.tower) {
    const count = form.count ?? 1, tall = pick(form.tall), fat = count > 1 ? [1.15, .62, .88] : [1];
    let x = 0;
    for (let i = 0; i < count; i++) {
      const broad = pick(form.broad) * fat[i];
      if (i) x += (pieces[i - 1].broad + broad) * 1.18;
      // Its walls step in at ledges, where softer beds have worn back.
      pieces.push({ column: true, x, z: even() * (count > 1 ? 3 : 0), tall: tall * (count > 1 ? [1, .72, .9][i] : 1), broad, slab: form.slab, turn: count > 1 ? even() * .5 : even() * 3, ledges: [pick([.4, .52]), pick([.7, .84])], step: [pick([.8, .9]), pick([.58, .74])], balanced: form.balanced, slip: [even() * .8, even() * .8], seed: seed + i * 71 });
    }
    for (const piece of pieces) piece.x -= x / 2;
  } else {
    const count = form.twin ? 2 : 1;
    for (let i = 0; i < count; i++) {
      const a = rock.half ? rock.half + pick([0, 2]) : pick(form.opening[0]), b = pick(form.opening[1]) * (i ? .8 : 1);
      pieces.push({ a, b, square: pick([.72, .95]), feet: form.wall ? null : [pick(form.feet), pick(form.feet)], top: form.wall ? 0 : pick(form.top), wall: form.wall && [a + pick(form.wall[0]), a + pick(form.wall[0]), b + pick(form.wall[1])],
        deep: [pick(form.deep[0]), pick(form.deep[1])], lean: even() * (form.lean ?? 0), skew: even() * (rock.half ? .03 : .12),
        // The second of a pair swings out from the first one's left foot.
        hinge: i ? -pieces[0].a : null, turn: i ? .75 + .25 * even() : 0, seed: seed + i * 71 });
    }
  }
  if (shapes.size > 400) shapes.delete(shapes.keys().next().value);
  shapes.set(key, pieces);
  return pieces;
}

// One cross-section of an arch, at t from its left foot (0) to its right (1);
// beyond either end the feet go on down into the ground. It runs from the
// opening's edge (ix, iy) out along (dx, dy) for 2 × half metres, and `deep`
// either side of the arch's plane at z.
function section(piece, t) {
  const angle = Math.PI * (1 - clamp(t, 0, 1)), c = Math.cos(angle), s = Math.sin(angle), below = Math.max(0, -t, t - 1);
  const ix = piece.a * power(c, piece.square), iy = piece.b * power(Math.max(0, s), piece.square);
  let dx, dy, thick;
  if (piece.wall) {
    // Out to the standing wall's own outline: upright ends, a level, ragged top.
    const [left, right, top] = piece.wall, ox = (c < 0 ? left : right) * power(c, .42), oy = top * Math.max(0, s) ** .34 * (1 + .12 * (noise(c * 2.6 + 7, 3, piece.seed + 5) - .5));
    dx = ox - ix; dy = oy - iy; thick = Math.hypot(dx, dy); dx /= thick; dy /= thick;
  } else {
    dx = c / piece.a; dy = s / piece.b; const l = Math.hypot(dx, dy); dx /= l; dy /= l;
    const foot = 1 - smoothstep(0, piece.b * .45, iy);
    thick = mix(mix(...piece.feet, smoothstep(.3, .7, t)), piece.top, Math.max(0, s) ** 1.4) * (1 + .35 * foot) * (1 + .7 * (noise(t * 6 + 3, 1, piece.seed + 6) - .5));
  }
  const up = iy - below * 60, deep = mix(piece.deep[0], piece.deep[1], smoothstep(.1, .8, s)) * (1 + .25 * (1 - smoothstep(0, piece.b * .4, iy)) + .4 * (noise(t * 5 + 8, 4, piece.seed + 7) - .5));
  return { x: ix + dx * thick / 2 + piece.skew * iy, y: up + dy * thick / 2, z: piece.lean * iy, dx, dy, half: thick / 2, deep };
}
// How much of t past either foot reaches ROOT metres down.
const BELOW = ROOT / 60;
// A piece's own space to its rock's (the second of a pair is turned about a foot).
function place(piece, x, z) {
  if (!piece.turn || piece.column) return [x + (piece.column ? piece.x : 0), z + (piece.column ? piece.z : 0)];
  const c = Math.cos(piece.turn), s = Math.sin(piece.turn), from = x + piece.a;
  return [piece.hinge + from * c + z * s, -from * s + z * c];
}
// A tower's radius at a height: a skirt of rubble, then upright walls that
// step in at each ledge to a flat top; or a worn pillar with a great block
// resting on it.
const NECK = .5;
function radius(piece, y) {
  const up = y / piece.tall, { broad } = piece;
  if (piece.balanced) {
    if (up < NECK) return broad * mix(1.45, .5, smoothstep(-.15, NECK * .85, up));
    const k = (up - NECK) / (1 - NECK);
    return broad * (.62 + .44 * smoothstep(0, .2, k) - .2 * smoothstep(.72, 1, k));
  }
  const edge = .55 / piece.tall, [low, high] = piece.ledges, [mid, top] = piece.step;
  const walls = 1 - (1 - mid) * smoothstep(low - edge, low + edge, up) - (mid - top) * smoothstep(high - edge, high + edge, up);
  return broad * (walls * mix(1.04, .97, up) + .95 * (1 - smoothstep(-.05, .2, up)) ** 1.4);
}
// Its outline from above at an angle: a rough block, split down its face by
// upright cracks. (The same all the way up, so the cracks run from ledge to ledge.)
function outline(piece, angle) {
  const c = Math.cos(angle), s = Math.sin(angle), [wide, deep] = piece.slab;
  const cracks = 1 + .3 * (noise(c * 1.5 + 5, s * 1.5 + 5, piece.seed + 3) - .5) + .2 * (noise(c * 4.3 + 9, s * 4.3 + 9, piece.seed + 4) - .5);
  return [power(c, .5) * wide * cracks, power(s, .5) * deep * cracks];
}

// How far from its middle a rock reaches along the ground (m).
export function reachOf(rock) {
  let reach = 0;
  for (const piece of piecesOf(rock)) {
    if (piece.column) { reach = Math.max(reach, Math.hypot(piece.x, piece.z) + radius(piece, 0) * Math.max(...piece.slab)); continue; }
    for (const t of [0, 1]) { const at = section(piece, t), [x, z] = place(piece, at.x + at.dx * at.half, at.z); reach = Math.max(reach, Math.hypot(x, z) + at.deep * .5); }
  }
  return reach;
}
// The opening of an arch, for what goes through it: half its width at the
// ground and its height.
export const openingOf = rock => { const [{ a, b }] = piecesOf(rock); return { half: a, height: b }; };

// What is solid of a rock: upright cylinders { x, z, r, y, h } in its own space.
const solids = new Map();
export function solidsOf(rock) {
  const key = `${rock.form}:${rock.seed}:${rock.half ?? ''}`;
  if (solids.has(key)) return solids.get(key);
  const list = [];
  for (const piece of piecesOf(rock)) {
    if (piece.column) {
      const n = Math.ceil(piece.tall / 4.5), step = piece.tall / n, [wide, deep] = piece.slab, c = Math.cos(piece.turn), s = Math.sin(piece.turn);
      for (let i = 0; i < n; i++) {
        const big = Math.max(radius(piece, (i + .2) * step), radius(piece, (i + .8) * step)), slip = piece.balanced && i / n >= NECK ? piece.slip : [0, 0];
        // As thick as the slab, side by side along it.
        const r = big * deep * 1.02, along = Math.max(0, big * wide * 1.04 - r);
        for (const o of along > .5 ? [-1, 0, 1] : [0]) list.push({ x: piece.x + slip[0] + c * o * along, z: piece.z + slip[1] - s * o * along, r, y: i ? i * step : -ROOT, h: i ? step : step + ROOT });
      }
      continue;
    }
    // A row of them across each of enough sections to leave no gap.
    let last = null;
    for (let t = 0; t <= 1; t += 1 / 160) {
      const at = section(piece, t), r = Math.min(at.half, at.deep) * .96, far = last ? Math.hypot(at.x - last.x, at.y - last.y) : Infinity;
      if (far < r * .95 && t + 1 / 160 <= 1) continue;
      const along = at.half - r, deep = at.deep - r, across = Math.max(1, Math.ceil(Math.max(along, deep) / r * .9) + (Math.max(along, deep) > .3 ? 1 : 0));
      const tall = Math.max(r, last ? Math.min(far, 6) * .6 : r);
      for (let k = 0; k < across; k++) {
        const o = across > 1 ? k / (across - 1) * 2 - 1 : 0, [x, z] = place(piece, at.x + at.dx * o * along, at.z + o * deep * (along > deep ? 0 : 1));
        const y = at.y + at.dy * o * along, foot = at.y - at.dy * at.half < 3;
        list.push({ x, z, r, y: foot ? -ROOT : y - tall, h: foot ? y + tall + ROOT : tall * 2 });
      }
      last = at;
    }
  }
  if (solids.size > 400) solids.delete(solids.keys().next().value);
  solids.set(key, list);
  return list;
}

// What is drawn of a rock, in its own space: position, normal, shade (0-1, how
// much light reaches in) and index. base: the height of the ground at its
// middle, for its ledges to follow the beds. detail: 1 near by, 0 from afar.
export function rockMesh(rock, base, detail = 1) {
  const position = [], shade = [], index = [];
  const rings = (count, around, at, inward = false) => {
    const first = position.length / 3;
    for (let i = 0; i <= count; i++) for (let k = 0; k < around; k++) at(i / count, k / around * Math.PI * 2);
    for (let i = 0; i < count; i++) for (let k = 0; k < around; k++) {
      const a = first + i * around + k, b = first + i * around + (k + 1) % around, c = a + around, d = b + around;
      if (inward) index.push(a, c, b, b, c, d); else index.push(a, b, c, b, d, c);
    }
    return first;
  };
  const wear = (x, y, z, seed, out) => (detail ? proud(base + y + bedShift(rock, base)) * .34 * out : 0) + rough(x / 5.5, y / 5.5, z / 5.5, seed) * .95 + (detail ? rough(x / 1.9, y / 1.9, z / 1.9, seed + 9) * .26 : 0);
  const pieces = piecesOf(rock);
  for (const piece of pieces) {
    if (piece.column) {
      const around = detail ? pieces.length > 1 ? 20 : 26 : 12, count = Math.round(piece.tall * (detail ? 1.15 : .4)) + 3, c = Math.cos(piece.turn), s = Math.sin(piece.turn);
      const first = rings(count, around, (t, angle) => {
        let y = -ROOT + t * (piece.tall + ROOT); const r = radius(piece, Math.max(0, y)), [ox, oz] = outline(piece, angle), skirt = piece.balanced ? 0 : 1 - smoothstep(.1, .22, y / piece.tall);
        // The skirt is rounder than the walls that rise from it.
        const px = mix(ox, Math.cos(angle) * 1.02, skirt * .7) * r, pz = mix(oz, Math.sin(angle) * .95, skirt * .7) * r;
        const block = piece.balanced ? smoothstep(NECK - .03, NECK + .03, y / piece.tall) : 0;
        const x = px * c + pz * s + piece.slip[0] * block, z = -px * s + pz * c + piece.slip[1] * block, l = Math.hypot(px, pz) || 1, out = wear(x, y, z, piece.seed, 1) * .8;
        // A ragged top: the rim is worn down here and there.
        const worn = (noise(Math.cos(angle) * 1.8 + 3, Math.sin(angle) * 1.8 + 3, piece.seed + 8) - .3) * piece.tall * .07;
        y = Math.min(y, piece.tall - Math.max(0, worn));
        const [wx, wz] = place(piece, x + (px * c + pz * s) / l * out, z + (-px * s + pz * c) / l * out);
        position.push(wx, y, wz); shade.push(.78 + .22 * smoothstep(-1, 5, y));
      }, true); // (rings going up run the other way round from rings going over)
      // Its top, closed with a fan.
      const top = position.length / 3, last = first + count * around; let x = 0, z = 0;
      for (let k = 0; k < around; k++) { x += position[(last + k) * 3] / around; z += position[(last + k) * 3 + 2] / around; }
      position.push(x, piece.tall - .4, z); shade.push(1);
      for (let k = 0; k < around; k++) index.push(last + (k + 1) % around, last + k, top);
      continue;
    }
    const long = Math.PI * (piece.a + piece.b) / 2 + ROOT * 2, around = detail ? piece.wall ? 26 : 20 : 8, count = Math.round(clamp(long * (detail ? 1.25 : .42), detail ? 40 : 14, 74));
    rings(count, around, (u, angle) => {
      const t = -BELOW + u * (1 + BELOW * 2), at = section(piece, t), co = power(Math.cos(angle), .55), si = power(Math.sin(angle), .55);
      // Outward: along the section away from the opening, and through the arch.
      let nx = at.dx * co / at.half, ny = at.dy * co / at.half, nz = si / at.deep; const l = Math.hypot(nx, ny, nz) || 1; nx /= l; ny /= l; nz /= l;
      const px = at.x + at.dx * co * at.half, py = at.y + at.dy * co * at.half, pz = at.z + si * at.deep;
      const out = wear(px, py, pz, piece.seed, 1 - Math.abs(ny)) * Math.min(1, Math.min(at.half, at.deep) / 2.6);
      const [x, z] = place(piece, px + nx * out, pz + nz * out);
      position.push(x, py + ny * out, z);
      // The underside of the span sees less sky, and so do the feet.
      shade.push((1 - .28 * smoothstep(.2, 1, -ny)) * (.78 + .22 * smoothstep(-1, 5, py)));
    });
  }
  return { position: new Float32Array(position), normal: normalsOf(position, index), shade: new Float32Array(shade), index: new Uint32Array(index) };
}
// Smooth normals, each triangle counting by its area.
function normalsOf(position, index) {
  const normal = new Float32Array(position.length);
  for (let i = 0; i < index.length; i += 3) {
    const [a, b, c] = [index[i] * 3, index[i + 1] * 3, index[i + 2] * 3], ux = position[b] - position[a], uy = position[b + 1] - position[a + 1], uz = position[b + 2] - position[a + 2], vx = position[c] - position[a], vy = position[c + 1] - position[a + 1], vz = position[c + 2] - position[a + 2];
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    for (const v of [a, b, c]) { normal[v] += nx; normal[v + 1] += ny; normal[v + 2] += nz; }
  }
  for (let i = 0; i < normal.length; i += 3) { const l = Math.hypot(normal[i], normal[i + 1], normal[i + 2]) || 1; normal[i] /= l; normal[i + 1] /= l; normal[i + 2] /= l; }
  return normal;
}
// Arches are worn from the thick orange bed, or in places the red one above,
// wherever they stand: how far up the beds an arch's rock is taken from (m).
// Towers match the cliffs.
export const bedShift = (rock, base) => FORMS[rock.form].tower ? 0 : (hash(rock.seed, 9, 41) < .68 ? 32 : 69) - base;

// ——— Where they stand ———
// At most one in each square of ground this wide (m).
export const ROCK_CELL = 192;
// How far a gate's opening clears the road's edge, either side (m).
const GATE_ROOM = 5.5;
// Arches gather in districts a kilometre or two across (after Arches National
// Park); elsewhere in the Canyons there are only towers, and the odd arch.
const IN_DISTRICT = [['delicate', .27], ['window', .27], ['ribbon', .13], ['double', .12], ['balanced', .13], ['spire', .08]];
const ELSEWHERE = [['spire', .34], ['sisters', .24], ['balanced', .22], ['delicate', .12], ['window', .08]];
const choose = (list, roll) => { for (const [form, share] of list) { if (roll < share) return form; roll -= share; } return list[0][0]; };

// here: how much a point is the Canyons, 0-1. world: the finished land and
// what is on it (surface, waterAt, reserved, featuresNear, roads). Everything
// else was there first: rocks stand clear of it all, except a gate, which
// stands over a road.
export function createRocks({ seed, here, world, roads, roadHalf, openStart }) {
  const cells = new Map();
  const level = (x, z, y, reach, slack) => {
    for (let k = 0; k < 8; k++) for (const out of [.55, 1]) if (Math.abs(world.surface(x + Math.sin(k * Math.PI / 4) * reach * out, z + Math.cos(k * Math.PI / 4) * reach * out) - y) > slack) return false;
    return true;
  };
  // Straight, level road with nothing else near: room for a gate over it.
  function gateOn(e, s, id, rockSeed) {
    const at = roads.along(e, s), road = world.roadAt(at.x, at.z), half = roadHalf + e.extra + GATE_ROOM;
    if (s < 75 || s > e.length - 75 || road.id !== e.id) return null;
    for (const ds of [-36, -18, 18, 36]) {
      const p = roads.along(e, s + ds), there = world.roadAt(p.x, p.z), bend = Math.abs(Math.sin(p.heading - at.heading));
      if (bend > .12 || Math.abs((p.x - at.x) * Math.cos(at.heading) - (p.z - at.z) * Math.sin(at.heading)) > 1.6 || Math.abs(there.level - road.level) > 2.4) return null;
      if (there.bridge || there.approach || there.od < 45) return null;
    }
    const rock = { id, form: 'gate', seed: rockSeed, half, x: at.x, z: at.z, y: road.level, heading: at.heading };
    // Both its feet on ground near the road's own level.
    for (const side of [-1, 1]) for (const out of [1, 7]) for (const through of [-4, 4]) {
      const x = at.x + Math.cos(at.heading) * side * (half + out) + Math.sin(at.heading) * through, z = at.z - Math.sin(at.heading) * side * (half + out) + Math.cos(at.heading) * through;
      if (Math.abs(world.surface(x, z) - road.level) > 3.2 || world.waterAt(x, z)) return null;
    }
    return world.featuresNear(at.x, at.z, 75).length || world.reserved(at.x, at.z) ? null : rock;
  }
  function rockIn(cx, cz) {
    const roll = k => hash(cx * 7 + k, cz * 13 - k * 3, seed + 920), id = `rock:${cx},${cz}`, midX = (cx + .5) * ROCK_CELL, midZ = (cz + .5) * ROCK_CELL;
    if (here(midX, midZ) < .5 || Math.hypot(midX, midZ) < openStart + 100) return null;
    const district = smoothstep(.5, .6, noise(midX / 1300 + 4.4, midZ / 1300 - 2.7, seed + 921)), rockSeed = Math.floor(hash(cx, cz, seed + 922) * 1e6);
    const mine = (x, z, edge) => Math.max(Math.abs(x - midX), Math.abs(z - midZ)) < ROCK_CELL / 2 - edge;
    if (roll(1) < mix(.14, .5, district)) {
      const spots = [];
      for (const e of roads.roadsNear(midX, midZ, ROCK_CELL / 2, true)) for (let s = 75; s < e.length - 75; s += 16) { const p = roads.along(e, s); if (mine(p.x, p.z, 16)) spots.push([e, s]); }
      for (let k = 0; k < Math.min(4, spots.length); k++) {
        const rock = gateOn(...spots[Math.floor(roll(10 + k) * spots.length)], id, rockSeed);
        if (rock && here(rock.x, rock.z) > .5) return rock;
      }
    }
    if (roll(2) > mix(.3, .92, district)) return null;
    const rock = { id, form: choose(district > .5 ? IN_DISTRICT : ELSEWHERE, roll(3)), seed: rockSeed }, reach = reachOf(rock), tower = FORMS[rock.form].tower;
    const road = roads.nearestRoad(midX, midZ, 170);
    for (let k = 0; k < 6; k++) {
      let x = midX + (roll(20 + k) - .5) * (ROCK_CELL - 50), z = midZ + (roll(30 + k) - .5) * (ROCK_CELL - 50), facing = roll(40 + k) * Math.PI * 2;
      // Best seen from a road, if one passes: near it, and facing it.
      if (road && k < 4) {
        const side = (k % 2 ? -1 : 1) * (roll(4) < .5 ? -1 : 1), off = reach + 18 + roll(50 + k) * 45;
        x = road.x + Math.cos(road.heading) * off * side + Math.sin(road.heading) * (roll(60 + k) - .5) * 70; z = road.z - Math.sin(road.heading) * off * side + Math.cos(road.heading) * (roll(60 + k) - .5) * 70;
        facing = road.heading + Math.PI / 2 + (roll(70 + k) - .5) * 1.3;
      }
      if (!mine(x, z, 22) || here(x, z) < .5 || world.roadAt(x, z).d < reach + 9) continue;
      const y = world.surface(x, z);
      if (!level(x, z, y, reach, tower ? 4.2 : 3)) continue;
      if (world.featuresNear(x, z, reach + 45).length || world.reserved(x, z) || [0, 1, 2, 3].some(q => { const px = x + Math.sin(q * Math.PI / 2) * reach, pz = z + Math.cos(q * Math.PI / 2) * reach; return world.waterAt(px, pz) || world.reserved(px, pz); }) || world.waterAt(x, z)) continue;
      return { ...rock, x, z, y, heading: facing };
    }
    return null;
  }
  function inCell(cx, cz) {
    const key = `${cx},${cz}`;
    if (cells.has(key)) return cells.get(key);
    const rock = rockIn(cx, cz);
    if (cells.size >= 512) cells.delete(cells.keys().next().value);
    cells.set(key, rock);
    return rock;
  }
  // The rocks whose middles lie in a rectangle.
  function inside(x0, z0, x1, z1) {
    const list = [];
    for (let cx = Math.floor(x0 / ROCK_CELL); cx <= Math.floor(x1 / ROCK_CELL); cx++) for (let cz = Math.floor(z0 / ROCK_CELL); cz <= Math.floor(z1 / ROCK_CELL); cz++) {
      const rock = inCell(cx, cz);
      if (rock && rock.x >= x0 && rock.x < x1 && rock.z >= z0 && rock.z < z1) list.push(rock);
    }
    return list;
  }
  return { inside, near: (x, z, radius) => inside(x - radius, z - radius, x + radius, z + radius).filter(rock => Math.hypot(rock.x - x, rock.z - z) < radius) };
}

// ——— In the world ———
const turned = (rock, x, z) => { const c = Math.cos(rock.heading), s = Math.sin(rock.heading); return [x * c + z * s, -x * s + z * c]; };
// Everything solid of some rocks, as the physics takes it (world.mjs,
// flight-motion.mjs): nothing breaks them, and a wing that strikes one is
// thrown back.
export function rockObstacles(rocks) {
  return rocks.flatMap(rock => solidsOf(rock).map((part, i) => {
    const [x, z] = turned(rock, part.x, part.z);
    return { type: 'stone', id: `${rock.id}:${i}`, x: rock.x + x, z: rock.z + z, y: rock.y + part.y, r: part.r, h: part.h, wing: { reach: part.r, heavy: true, solid: true, scrub: .6, yaw: .3, roll: .35 } };
  }));
}
// One mesh of all the rocks in a tile, relative to its corner. near: with full
// detail and settling onto the coarse ground as it does (groundDelta); else
// low, and resting on whichever ground is drawn far off (groundDeltas).
// bed: how much light reaches each point, and how far up the beds its rock is.
export const rockSwapDistance = rock => 300 + 60 * hash(Math.round(rock.x * 4), Math.round(rock.z * 4), 9151);
export function buildRocks(rocks, terrain, originX, originZ, near) {
  if (!rocks.length) return null;
  const meshes = rocks.map(rock => rockMesh(rock, rock.y, near ? 1 : 0)), points = meshes.reduce((n, m) => n + m.shade.length, 0), corners = meshes.reduce((n, m) => n + m.index.length, 0);
  const out = { position: new Float32Array(points * 3), normal: new Float32Array(points * 3), bed: new Float32Array(points * 2), swapAt: new Float32Array(points), swapCenter: new Float32Array(points * 2), index: new Uint32Array(corners) };
  const deltas = new Float32Array(points * (near ? 1 : 2));
  let v = 0, n = 0;
  meshes.forEach((mesh, k) => {
    const rock = rocks[k], shift = bedShift(rock, rock.y), at = rockSwapDistance(rock), first = v;
    const coarse = terrain.coarseHeight(rock.x, rock.z) - rock.y, far = near ? 0 : terrain.ultraHeight(rock.x, rock.z) - rock.y;
    for (let i = 0; i < mesh.shade.length; i++, v++) {
      const [x, z] = turned(rock, mesh.position[i * 3], mesh.position[i * 3 + 2]), [nx, nz] = turned(rock, mesh.normal[i * 3], mesh.normal[i * 3 + 2]);
      out.position.set([rock.x + x - originX, rock.y + mesh.position[i * 3 + 1], rock.z + z - originZ], v * 3); out.normal.set([nx, mesh.normal[i * 3 + 1], nz], v * 3);
      out.bed.set([mesh.shade[i], rock.y + mesh.position[i * 3 + 1] + shift], v * 2); out.swapAt[v] = at; out.swapCenter.set([rock.x, rock.z], v * 2);
      if (near) deltas[v] = coarse; else deltas.set([coarse, far], v * 2);
    }
    for (const i of mesh.index) out.index[n++] = first + i;
  });
  out[near ? 'groundDelta' : 'groundDeltas'] = deltas;
  return out;
}
