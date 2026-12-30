// The Canyons' beds of rock: which colour the stone is at each height. They lie
// level at the same heights throughout, so a band on one butte carries on
// across the valley on the next, and arches (arches.mjs) match the cliffs
// behind them. Painted once into a strip of colour that the ground and arch
// shaders read by height, a pixel at a time: the land's own 4 m grid could
// never show a band on a cliff. Pure logic, no browser needed.
import { hash, mix, smoothstep } from './noise.mjs?v=regions-1';

// The strip runs from LOW to LOW + SPAN metres above sea level.
export const LOW = -20, SPAN = 160, TEXELS = 512;
// From the bottom up: where each bed ends (m), its colour at the bottom and
// top, and how strongly its thin layers stand out. The cliffs of the canyon
// walls (canyons.mjs, valley floor at 14 m) are the thick, even beds; the
// slopes between them are the soft, stripy ones.
const BEDS = [
  { to: 15, from: '#a5502f', up: '#ab5836', thin: .1 },
  { to: 27, from: '#8d3f2a', up: '#a04c31', thin: .3 },
  { to: 31, from: '#c07148', up: '#b05f3b', thin: .2 },
  { to: 55, from: '#b75c35', up: '#cd7745', thin: .09 },
  { to: 58, from: '#e0ab7e', up: '#d3956a', thin: .1 },
  { to: 67, from: '#83402f', up: '#99503a', thin: .34 },
  { to: 95, from: '#b4573a', up: '#c9704a', thin: .1 },
  { to: 101, from: '#7c4038', up: '#94534a', thin: .3 },
  { to: 121, from: '#d79a6b', up: '#ecc89f', thin: .1 },
  { to: 1e9, from: '#dca77b', up: '#dca77b', thin: .12 },
];
const rgb = hex => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255);
const beds = BEDS.map((bed, i) => ({ ...bed, start: i ? BEDS[i - 1].to : LOW, from: rgb(bed.from), up: rgb(bed.up) }));
// Thin layers, 0.5-2.4 m thick, each a little lighter or darker than the next.
const layers = [];
for (let y = LOW, i = 0; y < LOW + SPAN; i++) { const thick = .5 + 1.9 * hash(i, 3, 77) ** 2; layers.push({ from: y, to: y + thick, tone: hash(i, 7, 77) * 2 - 1 }); y += thick; }

// The colour of the rock at a height (sRGB, 0-1).
export function bedColour(y) {
  const at = beds.findIndex(bed => y < bed.to), bed = beds[at], t = Math.min(1, (y - bed.start) / (Math.min(bed.to, LOW + SPAN) - bed.start));
  const { tone } = layers.find(layer => y < layer.to) ?? layers.at(-1);
  // Each bed's foot is a little shaded, under the ledge of the one above.
  const ledge = 1 - .16 * smoothstep(.9, 1, t) * (at < beds.length - 1 ? 1 : 0);
  return bed.from.map((c, k) => Math.min(1, Math.max(0, mix(c, bed.up[k], t) * (1 + tone * bed.thin) * ledge)));
}
// How far the layer at a height stands proud of the face, -1 to 1: the light
// ones are hard, the dark ones soft and worn back.
export function proud(y) {
  let sum = 0;
  for (const dy of [-.35, 0, .35]) sum += (layers.find(layer => y + dy < layer.to) ?? layers.at(-1)).tone;
  return sum / 3;
}
// The strip, bottom to top: TEXELS colours of four bytes (sRGB).
export function strataTexels() {
  const texels = new Uint8Array(TEXELS * 4);
  for (let i = 0; i < TEXELS; i++) texels.set([...bedColour(LOW + (i + .5) / TEXELS * SPAN).map(c => Math.round(c * 255)), 255], i * 4);
  return texels;
}

// For a shader: strata(y), the rock at a height, and strataSoft(y), the same
// averaged over some 10 m, as the dust and rubble shed from it are coloured.
// Needs uStrata (the strip, with mipmaps).
export const STRATA_GLSL = `uniform sampler2D uStrata;
  vec3 strata(float y){return texture2D(uStrata,vec2(.5,(y-(${LOW.toFixed(1)}))/${SPAN.toFixed(1)})).rgb;}
  vec3 strataSoft(float y){return textureLod(uStrata,vec2(.5,(y-(${LOW.toFixed(1)}))/${SPAN.toFixed(1)}),5.0).rgb;}
  // How dark the desert varnish is on a face at p (map metres): streaks down
  // it, as p barely changes from its top to its foot.
  float varnish(vec2 p,float metresPerPixel){float seen=1.0-smoothstep(.8,3.0,metresPerPixel);
    return seen*smoothstep(.5,.82,smoothGrain(p*.31+vec2(4.0,9.0))*.6+smoothGrain(p*.93)*.4);}
`;
