import * as THREE from 'three';

// What the trees, bushes, logs, cacti and stones are covered with: one atlas
// of leafy sprays and bark for all that grows, and one picture of broken stone
// (scripts/build-scenery-atlas.py makes both, scripts/dress-scenery.py lays
// them on the models). With a single picture, a whole tree is still one draw.
const TAG = 'scenery-1';
const address = name => new URL(`./assets/nature/scenery/${name}?v=${TAG}`, import.meta.url);
// Where the atlas has what, in its own pixels, and each spray's average
// colour (linear): as in atlas.json, which the two scripts share.
export const ATLAS = {
  size: 2048, mean: .5,
  sprays: {
    needles: { x: 0, y: 0, w: 512, h: 512, color: [.211, .3283, .138] }, snow: { x: 512, y: 0, w: 512, h: 512, color: [.636, .6983, .7195] },
    frond: { x: 1024, y: 0, w: 512, h: 512, color: [.2491, .3686, .1205] }, tuft: { x: 1536, y: 0, w: 512, h: 512, color: [.2111, .2939, .1365] },
    maple: { x: 0, y: 512, w: 512, h: 512, color: [.3828, .4964, .1306] }, leaves: { x: 512, y: 512, w: 512, h: 512, color: [.3588, .4843, .1894] },
    sage: { x: 1024, y: 512, w: 512, h: 512, color: [.3586, .4285, .3164] }, fern: { x: 1536, y: 512, w: 512, h: 256, color: [.3067, .4473, .1654] },
    beard: { x: 1536, y: 768, w: 512, h: 256, color: [.3542, .4119, .1379] },
  },
  strips: { plates: { y: 1040, h: 224 }, furrows: { y: 1296, h: 224 }, bare: { y: 1552, h: 224 }, moss: { y: 1808, h: 96 }, cactus: { y: 1936, h: 96 } },
};
export const CUTOFF = .5;
const GREY = [ATLAS.mean, ATLAS.mean, ATLAS.mean], sprays = Object.values(ATLAS.sprays);
// The atlas's average colour about a place on it (u, v): a model's own colours
// are tints over this.
export function atlasColor(u, v) {
  if (v >= .5) return GREY;
  const x = Math.min(.9999, Math.max(0, u)) * ATLAS.size, y = Math.max(0, v) * ATLAS.size;
  return sprays.find(s => x >= s.x && x < s.x + s.w && y >= s.y && y < s.y + s.h)?.color ?? GREY;
}

// The atlas comes as an opaque picture, its colours above and what is cut out
// below (so that the clear pixels round a leaf keep the leaf's colour). Here
// the two become one texture, with mipmaps that keep each spray as full from
// afar as it is close to: averaged as usual, its alpha would thin out level by
// level until a far crown was bare twigs (as keepCoverage, sakura-model.mjs,
// says of the cherry's). They stop while a spray is still a few pixels across:
// any smaller, and neighbours on the atlas would run together.
// (So do the plants of a forest's floor: parts says where on it each is, in
// the sheet's own pixels.)
function cutOuts(image, whole, parts) {
  const levels = [], counts = new Map(), low = Math.max(...parts.map(({ y, h }) => y + h)) / whole; // (below that nothing is cut)
  const canvas = size => { const context = new OffscreenCanvas(size, size).getContext('2d', { willReadFrequently: true }); context.imageSmoothingEnabled = true; return context; };
  let colour = canvas(whole), alpha = canvas(whole);
  colour.drawImage(image, 0, 0); alpha.drawImage(image, 0, -whole);
  for (let size = whole; size >= 16; size >>= 1) {
    if (size < whole) {
      const halved = [colour, alpha].map(from => { const to = canvas(size); to.drawImage(from.canvas, 0, 0, size, size); return to; });
      [colour, alpha] = halved;
    }
    const pixels = colour.getImageData(0, 0, size, size).data, cut = alpha.getImageData(0, 0, size, size * low).data, scale = size / whole;
    for (const spray of parts) {
      const x0 = spray.x * scale, y0 = spray.y * scale, w = spray.w * scale, h = spray.h * scale, histogram = new Uint32Array(256);
      for (let y = y0; y < y0 + h; y++) for (let i = (y * size + x0) * 4, end = i + w * 4; i < end; i += 4) histogram[cut[i]]++;
      let gain = 1;
      if (size === whole) { let n = 0; for (let a = Math.ceil(CUTOFF * 255); a < 256; a++) n += histogram[a]; counts.set(spray, n / (w * h)); }
      else {
        // The alpha that as many of its pixels reach as passed the cut-off at full size becomes the cut-off.
        let n = 0, a = 255; const wanted = counts.get(spray) * w * h;
        while (a > 1 && n + histogram[a] < wanted) n += histogram[a--];
        gain = CUTOFF * 255 / a;
      }
      for (let y = y0; y < y0 + h; y++) for (let i = (y * size + x0) * 4, end = i + w * 4; i < end; i += 4) pixels[i + 3] = Math.min(255, cut[i] * gain);
    }
    levels.push({ data: new Uint8Array(pixels.buffer), width: size, height: size });
  }
  const texture = new THREE.DataTexture(levels[0].data, whole, whole);
  texture.mipmaps = levels; texture.generateMipmaps = false;
  return texture;
}
function finish(texture, name) {
  Object.assign(texture, { name, colorSpace: THREE.SRGBColorSpace, wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping, magFilter: THREE.LinearFilter, minFilter: THREE.LinearMipmapLinearFilter, anisotropy: 2, needsUpdate: true });
  return texture;
}
const load = async name => createImageBitmap(await (await fetch(address(name))).blob(), { premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
export async function loadSceneryTextures() {
  const [picture, stone] = await Promise.all([load('sprays.webp'), load('stone.webp')]);
  const atlas = finish(cutOuts(picture, ATLAS.size, sprays), 'Sprays and bark'); picture.close();
  const rock = finish(new THREE.Texture(stone), 'Broken stone'); rock.flipY = false;
  return { atlas, stone: rock };
}
// What grows on a forest's floor (sheet: as undergrowth-models.mjs has it).
export async function loadFloorTexture(sheet) {
  const picture = await load('floor.webp'), texture = finish(cutOuts(picture, sheet.size, Object.values(sheet.parts)), 'Forest floor'); picture.close();
  return texture;
}

// Leaves are lit as their crown is, whichever side of a card is seen: three.js
// would turn a card's light round for its back, and every spray seen from
// below the branch it grows on would go black.
// And a card is either there or not, but for the pixel its cut edge runs
// through: taken as it is, the alpha of every thin needle would be a share of
// the pixel's samples, and whole crowns would be half seen through.
//
// They fill the screen many times over in a forest, so their light is the
// plain kind: matte (no highlights, which their roughness all but hid), and
// the sun's shadow from the four nearest places in its map, blended, where
// three.js softens the edge with dozens that ragged leaves would never show.
const SHADOW = `float getShadow( sampler2D map, vec2 size, float bias, float radius, vec4 at ) {
  at.xyz /= at.w; at.z += bias;
  if ( at.x < 0.0 || at.y < 0.0 || at.x > 1.0 || at.y > 1.0 || at.z > 1.0 ) return 1.0;
  vec2 p = at.xy * size - .5, f = fract( p ), t = 1.0 / size, c = ( floor( p ) + .5 ) * t;
  return mix( mix( texture2DCompare( map, c, at.z ), texture2DCompare( map, c + vec2( t.x, 0.0 ), at.z ), f.x ),
    mix( texture2DCompare( map, c + vec2( 0.0, t.y ), at.z ), texture2DCompare( map, c + t, at.z ), f.x ), f.y );
}
float getSoftShadow(`;
export const lightShadow = fragment => fragment.replace('#include <shadowmap_pars_fragment>', () => THREE.ShaderChunk.shadowmap_pars_fragment.replace('float getShadow(', SHADOW)); // (the chunk as the game has changed it: shadow-fade.mjs)
const MATTE = `#include <lights_physical_pars_fragment>
void RE_Direct_Matte( const in IncidentLight directLight, const in vec3 geometryPosition, const in vec3 geometryNormal, const in vec3 geometryViewDir, const in vec3 geometryClearcoatNormal, const in PhysicalMaterial material, inout ReflectedLight reflectedLight ) {
  reflectedLight.directDiffuse += saturate( dot( geometryNormal, directLight.direction ) ) * directLight.color * BRDF_Lambert( material.diffuseColor );
}
#undef RE_Direct
#define RE_Direct RE_Direct_Matte
#undef RE_IndirectSpecular`;
const CUT = `diffuseColor.a = clamp((diffuseColor.a - alphaTest) / max(fwidth(diffuseColor.a), .0001) + .5, 0.0, 1.0);
  if (diffuseColor.a <= .0) discard;`;
export const sharpCut = fragment => fragment.replace('#include <alphatest_fragment>', CUT);
const skyLit = shader => {
  shader.fragmentShader = sharpCut(lightShadow(shader.fragmentShader)).replace('#include <normal_fragment_begin>', THREE.ShaderChunk.normal_fragment_begin.replace('normal *= faceDirection;', ''))
    .replace('#include <lights_physical_pars_fragment>', MATTE);
};
function surface(name, map, leafy) {
  const material = new THREE.MeshStandardMaterial({ name, map, vertexColors: true, roughness: leafy ? .9 : .94, ...(leafy && { alphaTest: CUTOFF, side: THREE.DoubleSide }) });
  if (leafy) { Object.assign(material.userData, { compile: skyLit, compileKey: 'skylit' }); material.onBeforeCompile = skyLit; material.customProgramCacheKey = () => 'skylit'; }
  return material;
}
// The two materials everything here is drawn with, and each one's own for its
// shadow (sakura-model.mjs says why). Without textures (in Node), plain.
export function sceneryMaterials({ atlas = null, stone = null } = {}) {
  const shadow = name => new THREE.MeshDepthMaterial({ name: `${name} shadow`, depthPacking: THREE.RGBADepthPacking });
  return { growing: surface('Scenery', atlas, true), stone: surface('Stone', stone, false), growingShadow: shadow('Scenery'), stoneShadow: shadow('Stone') };
}
// Another like it, clear of whatever the game has since added to its shader.
export const plainCopy = material => surface(material.name, material.map, material.alphaTest > 0);
