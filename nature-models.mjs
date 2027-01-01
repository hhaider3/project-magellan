import * as THREE from 'three';
import { GLTFLoader } from './vendor/loaders/GLTFLoader.js';
import { MeshoptDecoder } from './vendor/libs/meshopt_decoder.module.js';
import { assembleSakura, SAKURA_URL } from './sakura-model.mjs?v=plain-1';
import { PROP_TYPES, farModelName, farShape } from './prop-types.mjs?v=logs-1';
import { FIELD_TAG, fieldPropPath } from './field-props.mjs?v=field-1';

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

function mergeParts(parts) {
  const count = parts.reduce((n, g) => n + g.attributes.position.count, 0);
  const result = new THREE.BufferGeometry();
  for (const name of ['position', 'normal', 'color']) {
    const data = new Float32Array(count * 3); let at = 0;
    for (const part of parts) {
      const attribute = part.getAttribute(name);
      for (let i = 0; i < attribute.count; i++) {
        data[at++] = attribute.getX(i); data[at++] = attribute.getY(i); data[at++] = attribute.getZ(i);
      }
    }
    result.setAttribute(name, new THREE.BufferAttribute(data, 3));
  }
  result.computeBoundingBox(); result.computeBoundingSphere();
  return result;
}

// Light that never reaches in, baked into the vertex colours at load (so the
// breakable sections, made from the same parts, match): each prop darkens
// toward where it meets the ground, and a tree's crown toward its trunk, the
// low inner needles most. Crown normals also lean out and up from the trunk,
// so a pine shades as one rounded mass rather than as separate flat fans
// (trunks, stone and cacti stay faceted). Ground level is y = 0 (outcrops run
// a metre or two below it). Returns the colour the prop shows from afar: its
// plain average, as the far stand-ins have always had it, times how much the
// visible surface darkened (the crown's outside counts, its hidden inside
// hardly at all).
const shadeStep = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
function bakeShade(parts, kind) {
  const [darkest, reach] = PROP_TYPES[kind].shade;
  const tree = Boolean(PROP_TYPES[kind].tall), foliage = parts.map(part => {
    if (part.userData.part) return part.userData.part === 'Foliage'; // (it says so itself)
    const c = part.getAttribute('color'); let r = 0, g = 0;
    for (let i = 0; i < c.count; i++) { r += c.getX(i); g += c.getY(i); }
    return tree && g > r; // green needles; the trunk and a snag's bare limbs are brown
  });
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
    const p = part.getAttribute('position'), n = part.getAttribute('normal'), c = part.getAttribute('color');
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
      if (y >= floor) { plain[0] += c.getX(i); plain[1] += c.getY(i); plain[2] += c.getZ(i); counted++; }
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

// A tree that arrives as one mesh, in the six sections it breaks into (and
// that bakeShade tells trunk from needles by). Its mesh is many separate
// pieces already: lengths of trunk, roots, and each fan of needles or frond.
// Pieces joined by a shared corner stay together; the dark, brown ones (wood)
// and the rest (needles, fronds, a snag's pale limbs) each go three ways by
// height, wood first, as the authored sections used to. Every triangle lands
// in exactly one section, unchanged.
const SECTIONS = 6;
// The separate pieces a mesh is made of, as the vertices of each: how low and
// high it is, and its colours added up.
function loosePieces(geometry) {
  const position = geometry.getAttribute('position'), color = geometry.getAttribute('color'), count = position.count;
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
    const id = find(i), piece = pieces.get(id) ?? pieces.set(id, { vertices: [], low: Infinity, high: -Infinity, rgb: [0, 0, 0] }).get(id);
    piece.vertices.push(i); piece.low = Math.min(piece.low, position.getY(i)); piece.high = Math.max(piece.high, position.getY(i));
    piece.rgb[0] += color.getX(i); piece.rgb[1] += color.getY(i); piece.rgb[2] += color.getZ(i);
  }
  return [...pieces.values()];
}
function treeSections(geometry) {
  const wood = [], leafy = [];
  for (const piece of loosePieces(geometry)) {
    const [r, g, b] = piece.rgb.map(c => c / piece.vertices.length);
    (r >= g && Math.max(r, g, b) < .3 ? wood : leafy).push(piece);
  }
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
    const vertices = group.flatMap(piece => piece.vertices).sort((a, b) => a - b), part = new THREE.BufferGeometry();
    for (const [name, attribute] of Object.entries(geometry.attributes)) {
      const size = attribute.itemSize, values = new Float32Array(vertices.length * size);
      vertices.forEach((from, to) => { for (let k = 0; k < size; k++) values[to * size + k] = attribute.array[from * size + k]; });
      part.setAttribute(name, new THREE.BufferAttribute(values, size));
    }
    return part;
  });
}

// A log in the lengths it breaks into, cut across at each of cuts and, if it
// is a great one (more than THICK from its middle to its side), split down the
// middle too. The cut faces
// are closed, in the colour of the wood inside. Whatever is small enough (a
// fern, a root, a broken stub) stays whole, on the length its middle is over.
const THICK = 1.5;
function logSections(geometry, { cuts, wood }) {
  const arrays = ['position', 'normal', 'color'].map(name => geometry.getAttribute(name)), inside = new THREE.Color(wood).toArray();
  const corner = i => arrays.flatMap(a => [a.getX(i), a.getY(i), a.getZ(i)]); // [x y z, normal, colour]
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
    const flat = v => [...v.slice(0, 3), ...normal, ...inside], turned = (axis === 1 ? -1 : 1) * normal[axis] < 0;
    ring.forEach((v, i) => { const next = ring[(i + 1) % ring.length]; kept.push([flat(middle), ...(turned ? [next, v] : [v, next]).map(flat)]); });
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
    ['position', 'normal', 'color'].forEach((name, k) => part.setAttribute(name, new THREE.Float32BufferAttribute(corners.flatMap(c => c.slice(k * 3, k * 3 + 3)), 3)));
    return part;
  });
}

// The same light and dark in another color, which is what its average becomes.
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
  let parts = [], twoSided = false;
  root.traverse(node => {
    if (!node.isMesh) return;
    const geometry = node.geometry.index ? node.geometry.toNonIndexed() : node.geometry.clone();
    geometry.applyMatrix4(new THREE.Matrix4().multiplyMatrices(inverse, node.matrixWorld));
    if (!geometry.hasAttribute('color')) throw new Error(`${name} is missing its vertex colors`);
    // Only what the game shades with: an RGBA colour's alpha, or texture coordinates, aren't.
    for (const extra of Object.keys(geometry.attributes)) if (!['position', 'normal', 'color'].includes(extra)) geometry.deleteAttribute(extra);
    const [, part] = node.name.match(/_(Wood|Foliage)(_\d+)?$/) ?? []; // the great trees name theirs
    if (part) geometry.userData = { part };
    twoSided ||= node.material.side === THREE.DoubleSide; // leaves made of single sheets
    parts.push(geometry);
  });
  if (!parts.length) throw new Error(`${name} contains no geometry`);
  if (kind === 'tree' && parts.length === 1) { const whole = parts[0]; parts = treeSections(whole); whole.dispose(); }
  // A model drawn clear of its origin (the creeping juniper's pads) is set down on the ground.
  let lowest = Infinity;
  for (const part of parts) { part.computeBoundingBox(); lowest = Math.min(lowest, part.boundingBox.min.y); }
  if (lowest > .02) for (const part of parts) part.translate(0, -lowest - .03, 0);
  if (color) recolour(parts, new THREE.Color(color));
  const farColor = shade ? bakeShade(parts, kind) : null;
  const geometry = mergeParts(parts);
  const sections = kind === 'tree' ? parts : cut ? logSections(geometry, cut) : null;
  const fragments = sections?.map(part => {
    const geometry = mergeParts([part]); geometry.computeBoundingBox();
    const center = geometry.boundingBox.getCenter(new THREE.Vector3());
    const half = geometry.boundingBox.getSize(new THREE.Vector3()).multiplyScalar(.5);
    // (Roots a few centimetres in the ground aren't lifted out of it as the tree breaks.)
    if (center.y - half.y < 0) half.y = Math.max(0, center.y);
    geometry.translate(-center.x, -center.y, -center.z);
    return { geometry, center, half };
  }) ?? null;
  for (const part of parts) part.dispose();
  return { geometry, fragments, sections: fragments?.length ?? 0, farColor, twoSided };
}
const disposeScene = scene => scene.traverse(node => {
  if (!node.isMesh) return;
  node.geometry.dispose();
  for (const mat of Array.isArray(node.material) ? node.material : [node.material]) mat.dispose();
});

// This pure assembly step is shared by the game, visual preview and asset tests.
export function assembleNatureLibrary(scene, treeOverrides = new Map()) {
  scene.updateMatrixWorld(true);
  const variants = {}, treeSources = [], stats = [];
  const material = new THREE.MeshStandardMaterial({ color: '#ffffff', vertexColors: true, roughness: .94 });
  // The bushes' leaves are single sheets, seen from both sides.
  const leafMaterial = new THREE.MeshStandardMaterial({ name: 'Leaves', color: '#ffffff', vertexColors: true, roughness: .94, side: THREE.DoubleSide });
  for (const [kind, list] of Object.entries(names)) {
    variants[kind] = list.map((name, variant) => {
      const replacement = kind === 'tree' ? treeOverrides.get(name) : null;
      if (replacement) {
        treeSources.push({ ...replacement.treeSource, variant });
        stats.push({ name: replacement.name, kind, triangles: replacement.triangles, fragments: replacement.treeSource.fragments.length });
        return replacement;
      }
      const { geometry, fragments, sections, farColor, twoSided } = assembleRoot(scene, name, kind, true, kind === 'log' ? { ...PROP_TYPES.log, ...PROP_TYPES.log.models[variant] } : null);
      if (fragments) treeSources.push({ fragments, color: '#ffffff', vertexColors: true, type: kind, variant });
      stats.push({ name, kind, triangles: geometry.attributes.position.count / 3, fragments: sections });
      const far = farShape(kind, variant) === 'own' ? assembleRoot(scene, farModelName(name), kind, true) : null;
      return { name, geometry, material: twoSided && kind !== 'tree' ? leafMaterial : material, farColor, ...(far && { standin: far.geometry }) };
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
  return { variants, treeSources, material, stats, variantFor };
}

export async function loadNatureLibrary() {
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder); // the models are packed (scripts/compress-models.mjs)
  const scenes = files => Promise.all(files.map(([folder, name]) => loader.loadAsync(fieldProp(folder, name).href))).then(loaded => joinScenes(loaded.map(gltf => gltf.scene)));
  const [nature, sakura] = await Promise.all([scenes(NATURE_FILES), loader.loadAsync(SAKURA_URL.href)]);
  return assembleNatureLibrary(nature, new Map([['Sakura_Blossom', assembleSakura(sakura.scene)]]));
}
