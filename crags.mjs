// The mountains' rock: granite broken along its joints into slabs and blocks.
// One small square of it, which repeats without a seam, is worked out once and
// laid over bare rock at several sizes at once, from whole buttresses down to
// stones, a pixel at a time: the land's own 4 m grid is far too coarse to show
// any of it. (The Canyons' rock lies in level beds instead: strata.mjs.) As a
// texture it has mipmaps, so it fades evenly to its average with distance and
// can't shimmer. Pure logic, no browser needed.
import { clamp, hash, mix, smoothstep } from './noise.mjs?v=crags-1';

// The square is this many texels a side.
export const CRAG_TEXELS = 256;
// The sizes it breaks into: how many blocks across and up the square (taller
// than wide, as faces split), how far they stand out from each other, and how
// deep the joints that gape are cut.
const SIZES = [{ across: 5, up: 4, seed: 901, high: 1, cut: .2 }, { across: 11, up: 8, seed: 921, high: .42, cut: .5 }, { across: 26, up: 19, seed: 941, high: .17, cut: .5 }];
const wrap = (i, n) => (i % n + n) % n;

// One size of block over the whole square, added to the surface: each block is
// a plane with a lean of its own, and a few of the joints between them gape.
function breakUp(surface, bendX, bendY, { across, up, seed, high, cut }) {
  const n = CRAG_TEXELS, each = k => Float32Array.from({ length: across * up }, (_, i) => hash(i % across, Math.floor(i / across), seed + k));
  const [atX, atY, rise, leanX, leanY] = [0, 1, 2, 3, 4].map(each);
  for (let j = 0, k = 0; j < n; j++) for (let i = 0; i < n; i++, k++) {
    const x = ((i + .5) / n + bendX[k]) * across, y = ((j + .5) / n + bendY[k]) * up, ix = Math.floor(x), iy = Math.floor(y);
    let first = 9, second = 9, own = 0, other = 0, dx = 0, dy = 0;
    for (let b = iy - 1; b <= iy + 1; b++) for (let a = ix - 1; a <= ix + 1; a++) {
      const cell = wrap(b, up) * across + wrap(a, across), px = x - a - atX[cell], py = y - b - atY[cell];
      // (Straight-sided, as stone splits: between round and diamond distance.)
      const d = Math.sqrt(px * px + py * py) * .5 + (Math.abs(px) + Math.abs(py)) * .38;
      if (d < first) { second = first; other = own; first = d; own = cell; dx = px; dy = py; } else if (d < second) { second = d; other = cell; }
    }
    const gape = smoothstep(.72, 1, hash(Math.min(own, other), Math.max(own, other), seed + 5));
    surface[k] += high * ((rise[own] - .5) * .55 + dx * (leanX[own] - .5) * 2.1 + dy * (leanY[own] - .65) * 1.8 - gape * cut * (1 - smoothstep(0, .11, second - first)));
  }
}
// Smooth noise over the square, -.5 to .5, that wraps after `across` cells.
function grain(across, seed) {
  const n = CRAG_TEXELS, values = new Float32Array(n * n), corners = Float32Array.from({ length: across * across }, (_, i) => hash(i % across, Math.floor(i / across), seed) - .5);
  for (let j = 0, k = 0; j < n; j++) for (let i = 0; i < n; i++, k++) {
    const x = (i + .5) / n * across, y = (j + .5) / n * across, ix = Math.floor(x), iy = Math.floor(y), s = smoothstep(0, 1, x - ix), t = smoothstep(0, 1, y - iy);
    const a = iy * across, b = (iy + 1) % across * across, ix1 = (ix + 1) % across;
    values[k] = mix(mix(corners[a + ix], corners[a + ix1], s), mix(corners[b + ix], corners[b + ix1], s), t);
  }
  return values;
}
// The average over a square of 2r + 1 texels round each one, wrapping.
function blurred(values, r) {
  const n = CRAG_TEXELS, pass = (from, along, across) => {
    const to = new Float32Array(n * n);
    for (let j = 0; j < n; j++) {
      let sum = 0;
      for (let i = -r; i <= r; i++) sum += from[j * across + wrap(i, n) * along];
      for (let i = 0; i < n; i++) { to[j * across + i * along] = sum / (2 * r + 1); sum += from[j * across + wrap(i + r + 1, n) * along] - from[j * across + wrap(i - r, n) * along]; }
    }
    return to;
  };
  return pass(pass(values, 1, n), n, 1);
}
// The square, row by row, four bytes a texel: how steeply the surface climbs
// across it and up it (127.5 level, 0 and 255 a slope of STEEPEST: as slopes, not
// heights, so that averaging them with distance smooths the light on them too),
// how light the stone is (dark in clefts and under ledges, where less of the
// sky reaches) and how stained. Each averages one half, so that from far off
// rock keeps the colour and light the land gives it.
// HEIGHT: how far a block stands out, of the square's width.
const STEEPEST = 1.6, HEIGHT = .11;
export function cragTexels() {
  const n = CRAG_TEXELS, surface = new Float32Array(n * n), wander = [grain(7, 911), grain(7, 912)].map(values => values.map(v => v * .03));
  const rough = [[32, .11], [64, .07], [128, .045]].map(([across, high], i) => [grain(across, 931 + i), high]);
  for (const size of SIZES) breakUp(surface, ...wander, size);
  for (const [values, high] of rough) for (let k = 0; k < surface.length; k++) surface[k] += values[k] * high;
  // (Steps between blocks are softened over a texel, or they'd show its grid up close.)
  surface.set(blurred(surface, 1));
  const near = blurred(surface, 3), wide = blurred(surface, 14), patches = grain(6, 916), flecks = grain(40, 917);
  const slope = (ahead, behind) => clamp((surface[ahead] - surface[behind]) * n / 2 * HEIGHT / STEEPEST, -1, 1);
  const across = surface.map((_, k) => slope(k - k % n + wrap(k + 1, n), k - k % n + wrap(k - 1, n))), up = surface.map((_, k) => slope(wrap(k + n, n * n), wrap(k - n, n * n)));
  const light = surface.map((v, k) => (v - near[k]) * 1.5 + (v - wide[k]) * .8 + patches[k] * .25 + flecks[k] * .12), stain = patches.map((v, k) => v + flecks[k] * .6);
  // Each one's average is taken out: what is left at a distance is nothing.
  const texels = new Uint8Array(n * n * 4);
  for (const [at, values, spread] of [[0, across], [1, up], [2, light, 44], [3, stain, 44]]) {
    const mean = values.reduce((sum, v) => sum + v, 0) / values.length, by = spread ? spread / Math.sqrt(values.reduce((sum, v) => sum + (v - mean) ** 2, 0) / values.length) : 127.5;
    for (let k = 0; k < values.length; k++) texels[k * 4 + at] = clamp(Math.round(127.5 + (values[k] - mean) * by), 0, 255);
  }
  return texels;
}

// For a shader: crag(at, atX, atY, facing, metresPerPixel, slope), the rock at a
// point of the world (and how that changes to the next pixel across and up) on
// a face that looks that way: how much lighter or darker it is (0 on average)
// and how stained (0-1); slope is how its surface climbs, for the light on it
// (cragNormal). Laid on from the sides of a box turned askew, so that its
// joints and slabs lean and line up with neither the map nor the horizon.
// Needs uCrags (the square, with mipmaps).
// Mountains fill the view from afar, so it must stay cheap. Only the two sides
// a face looks at most are read, the third having faded out by the time it
// takes over from one of them; and they are asked for together, with no branch
// between them, as the graphics card would wait for each in turn. They share
// one mipmap level, worked out once: on a face seen at a slant it lies between
// what its long way and its short way would want.
// read: side a or b of the square laid over size metres, shifted so that no
// two sizes line up. reads: both sides.
const read = (side, size, shift) => { const by = Math.log2(CRAG_TEXELS / size); return `textureLod(uCrags,(${side}+${shift.toFixed(1)})/${size.toFixed(1)}+${side}0,level${by < 0 ? '-' : '+'}${Math.abs(by).toFixed(3)})-.5`; };
const reads = (k, size, shift) => `vec4 a${k}=${read('a', size, shift)},b${k}=${read('b', size, shift)};`, steep = by => (STEEPEST * by).toFixed(2);
export const CRAGS_GLSL = `uniform sampler2D uCrags;
  const mat3 askew=mat3(.8138,.2962,-.5000,-.3420,.9397,0.0,.4698,.1710,.8660);
  // A point as seen from one side of the box (its x side, its y side or else its z side), and back.
  vec2 cragSide(vec3 q,bool x,bool y){return x?q.zy:y?q.xz:q.xy;}
  vec3 cragBack(vec2 g,bool x,bool y){return x?vec3(0.0,g.y,g.x):y?vec3(g.x,0.0,g.y):vec3(g,0.0);}
  vec2 crag(vec3 at,vec3 atX,vec3 atY,vec3 facing,float metresPerPixel,out vec3 slope){
    vec3 q=askew*at,n=abs(askew*facing);
    // The side it looks at most (a), and the next (b) with its share.
    bool ax=n.x>=n.y&&n.x>=n.z,ay=!ax&&n.y>=n.z,bx=!ax&&(ay?n.x>=n.z:n.x>=n.y),by=!ay&&!bx&&(!ax||n.y>=n.z);
    float most=ax?n.x:ay?n.y:n.z,next=bx?n.x:by?n.y:n.z,least=max(.3,n.x+n.y+n.z-most-next),share=max(next-least,0.0);
    share*=share;share/=share+(most-least)*(most-least)+1e-6;
    vec2 a=cragSide(q,ax,ay),b=cragSide(q,bx,by);float a0=ax?0.0:ay?.61:.37,b0=bx?0.0:by?.61:.37;
    float along=dot(atX,atX),up=dot(atY,atY),level=.5*log2(max(min(along,up),max(along,up)*.16));
    // (The widest give way to the rest within some 30 m, where their texels would show.)
    float wide=mix(.3,1.0,smoothstep(.008,.05,metresPerPixel));
    ${reads(1, 290, 0)}
    ${reads(2, 61, 31)}
    vec2 climbA=a1.xy*(${steep(2.2)}*wide)+a2.xy*${steep(1.9)},climbB=b1.xy*(${steep(2.2)}*wide)+b2.xy*${steep(1.9)};
    vec2 rock=mix(a1.zw,b1.zw,share)*vec2(1.5*wide,1.1)+mix(a2.zw,b2.zw,share)*vec2(1.2,.6);
    if(metresPerPixel<.3){
      ${reads(3, 13, 7)}
      climbA+=a3.xy*${steep(1.3)};climbB+=b3.xy*${steep(1.3)};rock+=mix(a3.zw,b3.zw,share)*vec2(.8,.3);
    }
    slope=(cragBack(climbA*(1.0-share),ax,ay)+cragBack(climbB*share,bx,by))*askew;return vec2(rock.x,clamp(.5+rock.y,0.0,1.0));}
  // The way a face looks once its rock's slopes are counted in, never turned
  // toward the sun (sunward) from a face that looks away from it: nothing casts
  // a shadow on far rock, so stones on a dark side would glitter.
  vec3 cragNormal(vec3 facing,vec3 slope,vec3 sunward){
    vec3 n=normalize(facing-slope+facing*dot(slope,facing));float lit=dot(facing,sunward);
    return normalize(n-sunward*max(0.0,dot(n,sunward)-lit-.7*smoothstep(-.05,.35,lit)));}
`;
