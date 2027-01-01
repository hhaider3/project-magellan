import * as THREE from 'three';
import { GLTFLoader } from './vendor/loaders/GLTFLoader.js';
import { MeshoptDecoder } from './vendor/libs/meshopt_decoder.module.js';
import { assembleSakura, SAKURA_URL } from './sakura-model.mjs?v=bark-1';
import { PROP_TYPES, farModelName, farShape } from './prop-types.mjs?v=bark-1';
import { FIELD_TAG, fieldPropPath } from './field-props.mjs?v=bark-1';
import { ATLAS, atlasColor, loadSceneryTextures, plainCopy, sceneryMaterials } from './scenery-materials.mjs?v=bark-1';

export { fieldPropPath };
// A scenery model's file (field-props.mjs). The cherry is sakura-model.mjs's.
const fieldProp = (folder, name) => new URL(`./${fieldPropPath(folder, name)}?v=${FIELD_TAG}`, import.meta.url);
// The models of each type, in the order the world numbers them
// (prop.variant: VARIANT, prop-types.mjs). It picks the special trees, bushes
// and outcrops by place; without a variant, a prop's position picks among the
// type's everyday models.
const names = Object.fromEntries(Object.entries(PROP_TYPES).map(([type, { models }]) => [type, models.map(({ name }) => name)]));
// Those that are another's shape in a color of their own: { name: { of, color } }.
const recoloured = Object.fromEntries(Object.values(PROP_TYPES).flatMap(({ models }) => models.filter(({ of }) => of).map(({ name, of, color }) => [name, { of, color }])));
// Which model files each part of the library is made from: [folder, name].
const farNames = Object.entries(PROP_TYPES).flatMap(([type, { models }]) => models.filter((_, variant) => farShape(type, variant) === 'own').map(({ name }) => farModelName(name)));
export const NATURE_FILES = [...Object.values(names).flat().filter(name => name !== 'Sakura_Blossom' && !recoloured[name]), ...farNames].map(name => ['nature', name]);
// The scenes of several loaded files as one, for the assembly below.
export function joinScenes(scenes) {
  const all = new THREE.Group();
  for (const scene of scenes) all.add(...scene.children);
  return all;
}

// What the game shades with, and how many numbers each takes a corner.
const ATTRIBUTES = { position: 3, normal: 3, color: 3, uv: 2 };
function mergeParts(parts) {
  const count = parts.reduce((n, g) => n + g.attributes.position.count, 0);
  const result = new THREE.BufferGeometry();
  for (const [name, size] of Object.entries(ATTRIBUTES)) {
    const data = new Float32Array(count * size); let at = 0;
    for (const part of parts) {
      const attribute = part.getAttribute(name);
      for (let i = 0; i < attribute.count; i++) for (let k = 0; k < size; k++) data[at++] = attribute.getComponent(i, k);
    }
    result.setAttribute(name, new THREE.BufferAttribute(data, size));
  }
  result.computeBoundingBox(); result.computeBoundingSphere();
  return result;
}

// Light that never reaches in, baked into the vertex colours at load (so the
// breakable sections, made from the same parts, match): each prop darkens
// toward where it meets the ground, and a tree's crown toward its trunk, the
// low inner needles most. Crown normals also lean out and up from the trunk,
// so a pine shades as one rounded mass rather than as separate flat fans
// (trunks, stone and cacti keep their own). Ground level is y = 0 (outcrops run
// a metre or two below it). Returns the colour the prop shows from afar: its
// plain average (its tints over the picture it is covered with), times how
// much the visible surface darkened (the crown's outside counts, its hidden
// inside hardly at all).
const STONE = [ATLAS.mean, ATLAS.mean, ATLAS.mean];
const shadeStep = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
function bakeShade(parts, kind) {
  const [darkest, reach] = PROP_TYPES[kind].shade;
  const tree = Boolean(PROP_TYPES[kind].tall), foliage = parts.map(part => tree && part.userData.part === 'Foliage');
  let top = 0, low = Infinity, high = -Infinity;
  parts.forEach((part, k) => {
    const p = part.getAttribute('position');
    for (let i = 0; i < p.count; i++) { const y = p.getY(i); top = Math.max(top, y); if (foliage[k]) { low = Math.min(low, y); high = Math.max(high, y); } }
  });
  // The trunk's line (pines lean) and the crown's reach, per height band.
  const BANDS = 24, band = y => Math.min(BANDS - 1, Math.max(0, Math.floor(y / top * BANDS)));
  const axis = Array.from({ length: BANDS }, () => [0, 0, 0]), spread = new Float32Array(BANDS);
  const crowned = foliage.some(Boolean);
  if (crowned) {
    parts.forEach((part, k) => {
      if (foliage[k]) return;
      const p = part.getAttribute('position');
      for (let i = 0; i < p.count; i++) { const a = axis[band(p.getY(i))]; a[0] += p.getX(i); a[1] += p.getZ(i); a[2]++; }
    });
    let last = null;
    for (const a of axis) if (a[2]) { a[0] /= a[2]; a[1] /= a[2]; last = a; } else if (last) { a[0] = last[0]; a[1] = last[1]; }
    const first = axis.find(a => a[2]) ?? [0, 0]; // (a trunk all moss counts as leaves: it stands on its origin)
    for (const a of axis) { if (a[2]) break; a[0] = first[0]; a[1] = first[1]; }
    parts.forEach((part, k) => {
      if (!foliage[k]) return;
      const p = part.getAttribute('position');
      for (let i = 0; i < p.count; i++) { const b = band(p.getY(i)), a = axis[b]; spread[b] = Math.max(spread[b], Math.hypot(p.getX(i) - a[0], p.getZ(i) - a[1])); }
    });
  }
  const reachAt = b => Math.max(spread[b], spread[Math.max(0, b - 1)] * .85, spread[Math.min(BANDS - 1, b + 1)] * .85);
  const floor = tree ? top * .3 : -Infinity, plain = [0, 0, 0];
  let seen = 0, shadeSeen = 0, counted = 0;
  parts.forEach((part, k) => {
    const p = part.getAttribute('position'), n = part.getAttribute('normal'), c = part.getAttribute('color'), at = part.getAttribute('uv'), stone = part.userData.part === 'Stone';
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
      if (y >= floor) { const [r, g, b] = stone ? STONE : atlasColor(at.getX(i), at.getY(i)); plain[0] += c.getX(i) * r; plain[1] += c.getY(i) * g; plain[2] += c.getZ(i) * b; counted++; }
      let shade = darkest + (1 - darkest) * shadeStep(0, reach, y), open = 1;
      if (crowned) {
        const b = band(y), a = axis[b], dx = x - a[0], dz = z - a[1], r = Math.hypot(dx, dz), out = reachAt(b);
        if (y >= low && out > .05) {
          // Inside the crown: dark by the trunk, open at the tips, and more
          // open toward the top, which sees more of the sky.
          open = Math.min(1, r / out);
          const t = Math.min(1, Math.max(0, (y - low) / (high - low)));
          shade *= 1 - (1 - (.5 + .5 * shadeStep(.1, .95, open))) * (1 - .45 * t);
        } else if (y < low) shade *= .85; // the trunk beneath the canopy
        if (foliage[k] && r > 1e-4) {
          let nx = dx / r, ny = .55, nz = dz / r; const l = Math.hypot(nx, ny, nz);
          nx = n.getX(i) * .4 + nx / l * .6; ny = n.getY(i) * .4 + ny / l * .6; nz = n.getZ(i) * .4 + nz / l * .6;
          const m = Math.hypot(nx, ny, nz) || 1; n.setXYZ(i, nx / m, ny / m, nz / m);
        }
      }
      c.setXYZ(i, c.getX(i) * shade, c.getY(i) * shade, c.getZ(i) * shade);
      // Seen from afar: a crown's outside, and mostly the tops of stones and
      // bushes (whose shaded feet are a thin line at that distance).
      if (y >= floor && y > 0) { const up = (.5 + .5 * n.getY(i)) ** (crowned ? 2 : 4), w = open * open * up * (crowned ? 1 : (y / top) ** 2); seen += w; shadeSeen += shade * w; }
    }
  });
  const dim = seen > 0 ? shadeSeen / seen : 1;
  return new THREE.Color(plain[0] / counted * dim, plain[1] / counted * dim, plain[2] / counted * dim);
}

// A tree in the six sections it breaks into. Its meshes, the wood and the
// leaves, are many separate pieces already: lengths of trunk, roots, and each
// spray of needles. Pieces joined by a shared corner stay together; the wood
// and the leaves each go three ways by height (a bare tree's wood goes six),
// the wood first. Every triangle lands in exactly one section, unchanged.
const SECTIONS = 6;
// The separate pieces a mesh is made of, as the vertices of each: how low and
// high it is.
function loosePieces(geometry) {
  const position = geometry.getAttribute('position'), count = position.count;
  const parent = Int32Array.from({ length: count }, (_, i) => i);
  const find = i => { while (parent[i] !== i) { parent[i] = parent[parent[i]]; i = parent[i]; } return i; };
  const at = new Map();
  for (let i = 0; i < count; i++) {
    const key = `${Math.round(position.getX(i) * 8192)},${Math.round(position.getY(i) * 8192)},${Math.round(position.getZ(i) * 8192)}`;
    if (at.has(key)) parent[find(i)] = find(at.get(key)); else at.set(key, i);
  }
  for (let i = 0; i < count; i += 3) { parent[find(i + 1)] = find(i); parent[find(i + 2)] = find(i); }
  const pieces = new Map();
  for (let i = 0; i < count; i++) {
    const id = find(i), piece = pieces.get(id) ?? pieces.set(id, { vertices: [], low: Infinity, high: -Infinity }).get(id);
    piece.vertices.push(i); piece.low = Math.min(piece.low, position.getY(i)); piece.high = Math.max(piece.high, position.getY(i));
  }
  return [...pieces.values()];
}
function treeSections(parts) {
  const of = name => parts.filter(part => part.userData.part === name).flatMap(part => loosePieces(part).map(piece => ({ ...piece, part })));
  const wood = of('Wood'), leafy = of('Foliage');
  // Each kind in as many sections as it can fill, three apiece where both can.
  let ofWood = Math.min(SECTIONS / 2, wood.length), ofLeafy = Math.min(SECTIONS - ofWood, leafy.length);
  ofWood = Math.min(SECTIONS - ofLeafy, wood.length);
  // Bottom to top, in runs of about the same number of triangles.
  const runs = (list, n) => {
    list.sort((a, b) => a.low + a.high - b.low - b.high);
    const total = list.reduce((sum, piece) => sum + piece.vertices.length, 0), groups = [];
    let group = [], size = 0, done = 0;
    list.forEach((piece, i) => {
      group.push(piece); size += piece.vertices.length;
      // (A run ends where taking the next piece too would leave it further from its share.)
      const left = list.length - i - 1, wanted = n - groups.length - 1, next = list[i + 1]?.vertices.length ?? 0;
      if (wanted > 0 && left > 0 && (done + size + next / 2 > total * (groups.length + 1) / n || left === wanted)) { groups.push(group); done += size; group = []; size = 0; }
    });
    groups.push(group);
    return groups;
  };
  return [...(ofWood ? runs(wood, ofWood) : []), ...(ofLeafy ? runs(leafy, ofLeafy) : [])].map(group => {
    const source = group[0].part, vertices = group.flatMap(piece => piece.vertices).sort((a, b) => a - b), part = new THREE.BufferGeometry();
    for (const [name, size] of Object.entries(ATTRIBUTES)) {
      const attribute = source.getAttribute(name), values = new Float32Array(vertices.length * size);
      vertices.forEach((from, to) => { for (let k = 0; k < size; k++) values[to * size + k] = attribute.getComponent(from, k); });
      part.setAttribute(name, new THREE.BufferAttribute(values, size));
    }
    part.userData = { ...source.userData };
    return part;
  });
}

// A log in the lengths it breaks into, cut across at each of cuts and, if it
// is a great one (more than THICK from its middle to its side), split down the
// middle too. The cut faces
// are closed, in the colour of the wood inside and with its rings. Whatever is small enough (a
// fern, a root, a broken stub) stays whole, on the length its middle is over.
const THICK = 1.5;
function logSections(geometry, { cuts, wood }) {
  const arrays = Object.keys(ATTRIBUTES).map(name => geometry.getAttribute(name)), inside = new THREE.Color(wood).toArray().map(c => Math.min(1, c / ATLAS.mean)), rings = ATLAS.strips.bare;
  const corner = i => arrays.flatMap(a => Array.from({ length: a.itemSize }, (_, k) => a.getComponent(i, k))); // [x y z, normal, colour, u v]
  // One side of a plane across an axis (side 1: above it), closed if it's solid.
  function half(faces, axis, at, side, solid) {
    const kept = [], edge = new Map();
    for (const face of faces) {
      const out = [];
      face.forEach((a, i) => {
        const b = face[(i + 1) % face.length], da = (a[axis] - at) * side, db = (b[axis] - at) * side;
        if (da >= 0) out.push(a);
        if (da >= 0 === db >= 0) return;
        const t = da / (da - db), v = a.map((value, k) => value + (b[k] - value) * t); v[axis] = at;
        out.push(v); edge.set(v.slice(0, 3).map(value => Math.round(value * 1e4)).join(), v);
      });
      if (out.length > 2) kept.push(out);
    }
    if (!solid || edge.size < 3) return kept;
    const [u, w] = [0, 1, 2].filter(k => k !== axis), ring = [...edge.values()], middle = [0, 0, 0], normal = [0, 0, 0];
    for (const v of ring) for (let k = 0; k < 3; k++) middle[k] += v[k] / ring.length;
    normal[axis] = -side; ring.sort((a, b) => Math.atan2(a[w] - middle[w], a[u] - middle[u]) - Math.atan2(b[w] - middle[w], b[u] - middle[u]));
    // The atlas's bare wood has its grain along it: bent round the middle, that is a trunk's rings.
    const wide = Math.max(...ring.map(v => Math.hypot(v[u] - middle[u], v[w] - middle[w]))), round = v => Math.atan2(v[w] - middle[w], v[u] - middle[u]) / Math.PI;
    const flat = (v, turn) => [...v.slice(0, 3), ...normal, ...inside, turn, (rings.y + Math.hypot(v[u] - middle[u], v[w] - middle[w]) / wide * rings.h) / ATLAS.size], turned = (axis === 1 ? -1 : 1) * normal[axis] < 0;
    ring.forEach((v, i) => {
      const next = ring[(i + 1) % ring.length], from = round(v), to = round(next) + (round(next) < from ? 2 : 0), edge = [flat(v, from), flat(next, to)];
      kept.push([flat(middle, (from + to) / 2), ...(turned ? edge.reverse() : edge)]);
    });
    return kept;
  }
  const bounds = [-Infinity, ...cuts, Infinity], sections = cuts.concat(0).map(() => [[], []]), pieces = loosePieces(geometry).sort((a, b) => b.vertices.length - a.vertices.length);
  const split = Math.max(...pieces[0].vertices.map(i => arrays[0].getX(i))) > THICK;
  pieces.forEach(({ vertices }, order) => {
    const faces = []; let low = Infinity, high = -Infinity, left = Infinity, right = -Infinity;
    for (let i = 0; i < vertices.length; i += 3) faces.push([corner(vertices[i]), corner(vertices[i + 1]), corner(vertices[i + 2])]);
    for (const [x, , z] of faces.flat()) { low = Math.min(low, z); high = Math.max(high, z); left = Math.min(left, x); right = Math.max(right, x); }
    const trunk = order === 0, mid = (low + high) / 2;
    if (!trunk && high - low < (cuts.at(-1) - cuts[0]) / 2) { sections[bounds.findLastIndex(at => at <= mid)][split && left + right > 0 ? 1 : 0].push(...faces); return; }
    for (let k = 0; k < sections.length; k++) {
      let length = faces;
      if (k > 0) length = half(length, 2, bounds[k], 1, trunk);
      if (k < cuts.length) length = half(length, 2, bounds[k + 1], -1, trunk);
      if (split) for (const side of [0, 1]) sections[k][side].push(...half(length, 0, 0, side ? 1 : -1, trunk)); else sections[k][0].push(...length);
    }
  });
  return sections.flat().filter(faces => faces.length).map(faces => {
    const corners = faces.flatMap(face => face.slice(2).flatMap((c, i) => [face[0], face[i + 1], c])), part = new THREE.BufferGeometry();
    let at = 0; for (const [name, size] of Object.entries(ATTRIBUTES)) { const from = at; part.setAttribute(name, new THREE.Float32BufferAttribute(corners.flatMap(c => c.slice(from, from + size)), size)); at += size; }
    return part;
  });
}

// Each corner once, however many triangles meet there: the forests draw tens of
// millions of corners a frame, and every one listed apart is worked out apart.
function shareCorners(geometry) {
  const lists = Object.values(geometry.attributes), { count } = lists[0], bits = lists.map(({ array }) => new Uint32Array(array.buffer, array.byteOffset, array.length));
  const size = 2 ** Math.ceil(Math.log2(count * 2)), table = new Int32Array(size).fill(-1), kept = [], index = new Uint32Array(count);
  const same = (i, j) => bits.every((b, k) => { const n = lists[k].itemSize; for (let c = 0; c < n; c++) if (b[i * n + c] !== b[j * n + c]) return false; return true; });
  for (let i = 0; i < count; i++) {
    let h = 0;
    bits.forEach((b, k) => { const n = lists[k].itemSize; for (let c = 0; c < n; c++) { h = Math.imul(h ^ b[i * n + c], 0x9e3779b1); h ^= h >>> 15; } });
    let slot = h & size - 1;
    while (table[slot] >= 0 && !same(kept[table[slot]], i)) slot = slot + 1 & size - 1;
    if (table[slot] < 0) { table[slot] = kept.length; kept.push(i); }
    index[i] = table[slot];
  }
  for (const [name, { array, itemSize }] of Object.entries(geometry.attributes)) {
    const out = new Float32Array(kept.length * itemSize);
    kept.forEach((i, j) => { for (let c = 0; c < itemSize; c++) out[j * itemSize + c] = array[i * itemSize + c]; });
    geometry.setAttribute(name, new THREE.BufferAttribute(out, itemSize));
  }
  geometry.setIndex(new THREE.BufferAttribute(kept.length > 65535 ? index : Uint16Array.from(index), 1));
  return geometry;
}

// The same light and dark in another color, which is what its average becomes
// (stone: to is over what its picture is on average).
function recolour(parts, to) {
  const bright = c => i => (c.getX(i) + c.getY(i) + c.getZ(i)) / 3;
  let sum = 0, count = 0;
  for (const part of parts) { const c = part.getAttribute('color'), at = bright(c); for (let i = 0; i < c.count; i++) sum += at(i); count += c.count; }
  for (const part of parts) { const c = part.getAttribute('color'), at = bright(c); for (let i = 0; i < c.count; i++) { const k = at(i) * count / sum; c.setXYZ(i, to.r * k, to.g * k, to.b * k); } }
}

// One Blender asset from its root (at its ground contact): its meshes merged
// into one geometry, and for a tree, each mesh as a breakable section (a log
// is cut into its own: cut, its entry in prop-types.mjs). With
// shade, the everyday models get their baked shading (bakeShade) and a far colour.
function assembleRoot(scene, name, kind, shade = false, cut = null) {
  const { of = name, color } = recoloured[name] ?? {}, root = scene.getObjectByName(of);
  if (!root) throw new Error(`Scenery asset is missing ${name}`);
  const inverse = root.matrixWorld.clone().invert();
  let parts = [], stone = false;
  root.traverse(node => {
    if (!node.isMesh) return;
    const geometry = node.geometry.index ? node.geometry.toNonIndexed() : node.geometry.clone();
    geometry.applyMatrix4(new THREE.Matrix4().multiplyMatrices(inverse, node.matrixWorld));
    if (!geometry.hasAttribute('color')) throw new Error(`${name} is missing its vertex colors`);
    if (!geometry.hasAttribute('uv')) throw new Error(`${name} is missing its texture coordinates`);
    for (const extra of Object.keys(geometry.attributes)) if (!ATTRIBUTES[extra]) geometry.deleteAttribute(extra);
    const [, part = 'Wood'] = node.name.match(/_(Wood|Foliage|Stone)(_\d+)?$/) ?? []; // (scripts/dress-scenery.py names them)
    geometry.userData = { part }; stone ||= part === 'Stone';
    parts.push(geometry);
  });
  if (!parts.length) throw new Error(`${name} contains no geometry`);
  if (kind === 'tree') { const whole = parts; parts = treeSections(whole); for (const part of whole) part.dispose(); }
  // A model drawn clear of its origin (the creeping juniper's pads) is set down on the ground.
  let lowest = Infinity;
  for (const part of parts) { part.computeBoundingBox(); lowest = Math.min(lowest, part.boundingBox.min.y); }
  if (lowest > .02) for (const part of parts) part.translate(0, -lowest - .03, 0);
  if (color) recolour(parts, new THREE.Color(color).multiplyScalar(1 / ATLAS.mean));
  const farColor = shade ? bakeShade(parts, kind) : null;
  const geometry = mergeParts(parts);
  const sections = kind === 'tree' ? parts : cut ? logSections(geometry, cut) : null;
  const fragments = sections?.map(part => {
    const geometry = mergeParts([part]); geometry.computeBoundingBox();
    const center = geometry.boundingBox.getCenter(new THREE.Vector3());
    const half = geometry.boundingBox.getSize(new THREE.Vector3()).multiplyScalar(.5);
    // (Roots a few centimetres in the ground aren't lifted out of it as the tree breaks.)
    if (center.y - half.y < 0) half.y = Math.max(0, center.y);
    return { geometry: shareCorners(geometry.translate(-center.x, -center.y, -center.z)), center, half };
  }) ?? null;
  for (const part of parts) part.dispose();
  return { geometry: shareCorners(geometry), fragments, sections: fragments?.length ?? 0, farColor, stone };
}
const disposeScene = scene => scene.traverse(node => {
  if (!node.isMesh) return;
  node.geometry.dispose();
  for (const mat of Array.isArray(node.material) ? node.material : [node.material]) mat.dispose();
});

// This pure assembly step is shared by the game, visual preview and asset tests.
// textures: loadSceneryTextures's (scenery-materials.mjs), if there are any.
export function assembleNatureLibrary(scene, treeOverrides = new Map(), textures = undefined) {
  scene.updateMatrixWorld(true);
  const variants = {}, treeSources = [], stats = [];
  const materials = sceneryMaterials(textures), broken = plainCopy(materials.growing);
  for (const [kind, list] of Object.entries(names)) {
    variants[kind] = list.map((name, variant) => {
      const replacement = kind === 'tree' ? treeOverrides.get(name) : null;
      if (replacement) {
        treeSources.push({ ...replacement.treeSource, variant });
        stats.push({ name: replacement.name, kind, triangles: replacement.triangles, fragments: replacement.treeSource.fragments.length });
        return replacement;
      }
      const { geometry, fragments, sections, farColor, stone } = assembleRoot(scene, name, kind, true, kind === 'log' ? { ...PROP_TYPES.log, ...PROP_TYPES.log.models[variant] } : null);
      if (fragments) treeSources.push({ fragments: fragments.map(fragment => ({ ...fragment, material: broken, depthMaterial: materials.growingShadow })), type: kind, variant });
      stats.push({ name, kind, triangles: geometry.index.count / 3, fragments: sections });
      const far = farShape(kind, variant) === 'own' ? assembleRoot(scene, farModelName(name), kind, true) : null;
      return { name, geometry, material: stone ? materials.stone : materials.growing, depthMaterial: stone ? materials.stoneShadow : materials.growingShadow, farColor, ...(far && { standin: far.geometry }) };
    });
  }
  // Layout transforms exist only for the Blender studio. Runtime instances use
  // each model's ground origin, and keep the world's existing seeded transforms.
  disposeScene(scene);
  function variantFor(prop) {
    const count = variants[prop.type]?.length ?? 1;
    if (prop.variant !== undefined && prop.variant >= 0) return Math.min(prop.variant, count - 1);
    const pool = Math.min(count, PROP_TYPES[prop.type]?.everyday ?? count);
    const seed = Math.imul(Math.round(prop.x * 8), 73856093) ^ Math.imul(Math.round(prop.z * 8), 19349663);
    return (seed >>> 0) % pool;
  }
  return { variants, treeSources, material: materials.growing, stats, variantFor };
}

export async function loadNatureLibrary() {
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder); // the models are packed (scripts/compress-models.mjs)
  const scenes = files => Promise.all(files.map(([folder, name]) => loader.loadAsync(fieldProp(folder, name).href))).then(loaded => joinScenes(loaded.map(gltf => gltf.scene)));
  const [nature, sakura, textures] = await Promise.all([scenes(NATURE_FILES), loader.loadAsync(SAKURA_URL.href), loadSceneryTextures()]);
  return assembleNatureLibrary(nature, new Map([['Sakura_Blossom', assembleSakura(sakura.scene)]]), textures);
}
