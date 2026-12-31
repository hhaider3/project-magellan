// Draws what lives underwater around a submarine or boat: the corals, weeds
// and rocks of the seabed (placed in the worker, seabed-data.mjs) and the
// shoals, reef fish, jellyfish and rays that swim over it (shapes:
// reef-models.mjs). Each kind is one instanced draw of only those in view,
// gathered again as the camera moves; everything sways and swims in the
// vertex shader. Nothing is asked for, kept or drawn until there is water near.
// What comes or goes within sight grows in or shrinks away over a second or
// so; everything else does with distance.
import * as THREE from 'three';
import { hash, mix } from './noise.mjs?v=regions-1';
import { FLORA, FLORA_STRIDE, SWIMMER_STRIDE } from './seabed-data.mjs?v=ocean-1';
import { buildFlora, buildSwimmer, hasSimple } from './reef-models.mjs?v=forest-1';
import { BELOW_GLSL, CAUSTICS_GLSL } from './underwater.mjs?v=dive-1';

const CHUNK = 96, GROW_SECONDS = 1.4;
// view: how far anything is drawn (m); share: how much of what grows there;
// detail: how far off the full shapes last; fish: how many swim, at most.
const LEVELS = [
  { view: 52, share: .5, detail: 0, fish: 260, most: 700 },
  { view: 76, share: .75, detail: 10, fish: 560, most: 1100 },
  { view: 96, share: 1, detail: 17, fish: 950, most: 1600 },
  { view: 112, share: 1, detail: 24, fish: 1500, most: 2200 },
];
// How far off each kind is still drawn, of the view: small things less far.
const SMALL = { grass: .46, starfish: .16, urchin: .2, weed: .62 };
const reachOf = (kind, size, view) => view * (kind === 'kelp' || kind === 'glow' ? 1 : SMALL[kind] ?? Math.min(1, .3 + size * .62));

const TINT_GLSL = `vec3 unpackTint(float c){ return pow(vec3(floor(c/65536.),mod(floor(c/256.),256.),mod(c,256.))/255.,vec3(2.2)); }`;
// What the seabed's plants and its animals share: the light the waves focus on
// them, their glow in the dark, and synthwave's neon.
const PAINTED = `
  diffuseColor.rgb=mix(vTint*vPaint.x,vec3(.86,.83,.74),vPaint.y*.8);
  diffuseColor.rgb*=.74+.52*grainy;
  float upward=dot(normalize(vNormal)*(gl_FrontFacing?1.:-1.),viewMatrix[1].xyz);
  float under=uLevel-vAt.y;
  diffuseColor.rgb*=1.+causticLight(vAt.xz+vAt.y*.35)*(.3+.7*max(upward,0.))*.95*uSunny*exp(-max(under,0.)*.045)*smoothstep(0.,.6,under);
  if(uSynth>.5)diffuseColor.rgb*=.08;`;
const GLOWING = `#include <emissivemap_fragment>
  totalEmissiveRadiance+=vTint*vPaint.z*uGlow*(.75+.25*sin(uTime*1.4+vPhase*40.));
  if(uSynth>.5)totalEmissiveRadiance+=mix(vec3(1.,.1,.62),vec3(.08,.75,1.),step(.5,fract(vPhase*7.)))*(.05+.5*pow(vPaint.x,3.)+.6*vPaint.y);`;

function lambert(key, uniforms, head, normal, place, extra = {}, body = '') {
  const material = new THREE.MeshLambertMaterial({ side: THREE.DoubleSide, ...extra });
  material.customProgramCacheKey = () => `reef-${key}`;
  material.onBeforeCompile = shader => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = `uniform float uTime, uView; uniform vec3 uSub; attribute vec4 paint; varying vec4 vPaint; varying vec3 vTint, vAt; varying float vPhase;\n${TINT_GLSL}\n${head}\n` + shader.vertexShader
      .replace('#include <beginnormal_vertex>', normal).replace('#include <begin_vertex>', place);
    shader.fragmentShader = `uniform float uTime,uLevel,uGlow,uSunny,uSynth; uniform vec3 uFill; varying vec4 vPaint; varying vec3 vTint, vAt; varying float vPhase;\n${CAUSTICS_GLSL}\n${BELOW_GLSL}\n` + shader.fragmentShader
      .replace('#include <color_fragment>', body + PAINTED).replace('#include <emissivemap_fragment>', GLOWING).replace('#include <fog_fragment>', '#include <fog_fragment>\ngl_FragColor.rgb=seenBelow(gl_FragColor.rgb,vAt);');
  };
  return material;
}

// How far off a plant's full shape lasts, besides its size, times the level's
// detail: the tall kelp's, which settles into its simple one, twice as far.
const LASTS = .5, KELP_LASTS = 2;
// How far the view may move before all of it is gathered again (m).
const STRAY = 2.65;
// settles: whether its full shape turns into the simple one with distance
// (attributes settled…), done before the one is ever drawn for the other.
const floraMaterial = (uniforms, settles = false) => lambert(settles ? 'flora-settling' : 'flora', uniforms, `attribute vec4 place, look;${settles ? ' attribute vec3 settled, settledNormal; attribute vec4 settledPaint; uniform float uDetail;' : ''}`, `
    float turnC=cos(look.x), turnS=sin(look.x);
    ${settles ? `float lasts=uDetail*(${KELP_LASTS.toFixed(1)}+place.w), settling=smoothstep(lasts*.45,lasts-${(STRAY + .5).toFixed(2)},distance(cameraPosition,place.xyz+vec3(0.,.5*place.w*look.y,0.)));
    vec3 shape=mix(position,settled,settling), shapeNormal=mix(normal,settledNormal,settling); vec4 shapePaint=mix(paint,settledPaint,settling);` : 'vec3 shape=position, shapeNormal=normal; vec4 shapePaint=paint;'}
    vec3 objectNormal=normalize(vec3(turnC*shapeNormal.x+turnS*shapeNormal.z,shapeNormal.y/max(.35,min(look.y,1.6)),turnC*shapeNormal.z-turnS*shapeNormal.x)+1e-5);`, `
    float reach=floor(look.w), grown=1.-smoothstep(reach*.8,reach,distance(cameraPosition,place.xyz));
    vPhase=fract(look.w); vPaint=shapePaint; vTint=unpackTint(look.z)*(.82+.36*vPhase);
    vec3 transformed=shape*place.w*grown; transformed.y*=look.y;
    transformed.xz=vec2(turnC*transformed.x+turnS*transformed.z,turnC*transformed.z-turnS*transformed.x);
    float tall=max(transformed.y,0.);
    // The swell rolls through, bending everything together; taller stems more
    // and later up their length.
    float beat=uTime*.85+dot(place.xz,vec2(.09,.06))-tall*.3+vPhase*1.6;
    transformed.xz+=shapePaint.a*tall*.1*vec2(sin(beat)+.45*sin(beat*1.9+1.),.6*cos(beat*.8+.7));
    // The sub's wash, and the lens, part whatever they pass.
    vec3 off=transformed+place.xyz-uSub, near=transformed+place.xyz-cameraPosition; off.y*=.5;
    transformed.xz+=shapePaint.a*min(tall,1.5)*(normalize(off.xz+.001)*exp(-dot(off,off)/8.)+1.4*normalize(near.xz+.001)*exp(-dot(near,near)/3.));
    transformed+=place.xyz; vAt=transformed;`, {}, `
    // (Leaves let light through; stone and coral have a grain.)
    float grainy=texture2D(uCaustics,(vAt.xz+vAt.y*vec2(.62,.78))*.55).r;`);

const SWIM_HEAD = `attribute vec4 home, own, look;
  // home: the school's own place and how wide it is; own: three rolls and a
  // size; look: kind, tint, pace, the school's roll.
  vec3 swimming(float t){
    vec3 o=own.xyz*2.-1., p;
    #if SWIMMER == 0
    if(look.x<.5){
      // A shoal: one looping course, everyone keeping station in it.
      float w=t*.1*look.z+look.w*6.283, b=t*.5+own.x*6.283;
      p=home.xyz+vec3(sin(w)*17.+sin(w*2.3+1.)*4.,sin(w*1.7)*1.1,cos(w*.9+.4)*15.)+o*home.w*vec3(1.,.42,1.)+.3*vec3(sin(b),.5*cos(b*1.3),cos(b));
    }else{
      // Reef fish: each about its own business.
      float b=t*(.3+.35*own.y)*look.z+own.x*6.283;
      p=home.xyz+o*home.w*vec3(1.,.42,1.)+vec3(sin(b)*1.5,.3*sin(b*1.7+own.z*6.),cos(b*1.23)*1.5);
    }
    #elif SWIMMER == 1
    float w=t*look.z*1.5/home.w+look.w*6.283+own.x*.9;
    p=home.xyz+vec3(sin(w),.1*sin(w*2.1),cos(w))*(home.w+o.y*3.)+vec3(0.,o.z*1.2,0.);
    #else
    float r=own.x*6.283;
    p=home.xyz+o*home.w*vec3(1.,.5,1.)+vec3(sin(t*.07+r)*2.5,.35*sin(t*1.7+r-.9)+1.2*sin(t*.11+r),cos(t*.06+r*2.)*2.5);
    #endif
    // They shy away from the sub.
    vec3 off=p-uSub;
    return p+normalize(off+.001)*vec3(1.,.45,1.)*SHY*exp(-dot(off,off)/36.);
  }`;
const swimmerMaterial = (uniforms, kind, extra) => lambert(`swimmer-${kind}`, uniforms, `#define SWIMMER ${kind}\n#define SHY ${[5.5, 3, .8][kind].toFixed(1)}\n${SWIM_HEAD}`, `
    float t=uTime; vec3 at=swimming(t);
    #if SWIMMER == 2
    vec3 ahead=vec3(sin(own.y*6.283),0.,cos(own.y*6.283));
    #else
    vec3 ahead=swimming(t+.15)-at; ahead.y*=.7; ahead=normalize(ahead+vec3(1e-4,0.,0.));
    #endif
    vec3 side=normalize(vec3(ahead.z,0.,-ahead.x)), over=cross(ahead,side);
    vec3 objectNormal=side*normal.x+over*normal.y+ahead*normal.z;`, `
    vPaint=paint; vPhase=own.x; vTint=unpackTint(look.y)*(.8+.4*own.z);
    float size=own.w*(1.-smoothstep(uView*.8,uView,distance(cameraPosition,at)));
    vec3 q=position;
    #if SWIMMER == 0
    q.x+=sin(t*(8.+5.*own.y)*look.z+own.x*6.283+position.z*5.)*paint.a*.13;
    // (Every other school wears stripes.)
    vPaint.x*=1.-.72*step(.5,fract(look.w*5.))*step(.5,look.x)*smoothstep(.1,.5,sin(position.z*21.+1.));
    #elif SWIMMER == 1
    q.y+=sin(t*1.8+own.x*6.283-abs(q.x)*1.7)*.42*paint.a*paint.a;
    #else
    float pulse=sin(t*1.7+own.x*6.283);
    q.xz*=1.+.17*pulse*min(paint.a,.62); q.y*=1.-.1*pulse;
    q.xz+=max(0.,-q.y)*.16*vec2(sin(t*1.3+q.y*3.5+own.y*6.),cos(t*1.1+q.y*3.+own.z*6.));
    #endif
    q*=size;
    vec3 transformed=at+side*q.x+over*q.y+ahead*q.z; vAt=transformed;`, extra, `
    float grainy=.5;`);

// water: what the ground's shader shares with the water's (water.mjs).
export function createReef(scene, { uCaustics, uBelow, uUnder }) {
  const uniforms = { uTime: { value: 0 }, uSub: { value: new THREE.Vector3(0, -1e4, 0) }, uLevel: { value: 0 }, uGlow: { value: 0 }, uSunny: { value: 1 }, uSynth: { value: 0 },
    uView: { value: 100 }, uDetail: { value: 24 }, uFill: { value: new THREE.Color() }, uCaustics, uBelow, uUnder };
  const group = new THREE.Group(); group.name = 'Reef'; group.visible = false; group.matrixAutoUpdate = false; scene.add(group);
  const geometryOf = data => {
    const geometry = new THREE.InstancedBufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(data.position, 3)); geometry.setAttribute('paint', new THREE.BufferAttribute(data.paint, 4));
    geometry.setIndex(new THREE.BufferAttribute(data.index, 1)); geometry.computeVertexNormals(); geometry.instanceCount = 0;
    return geometry;
  };
  function instanced(data, material, most, names, name) {
    const geometry = geometryOf(data), values = new Float32Array(most * names.length * 4), buffer = new THREE.InstancedInterleavedBuffer(values, names.length * 4).setUsage(THREE.DynamicDrawUsage);
    names.forEach((attribute, i) => geometry.setAttribute(attribute, new THREE.InterleavedBufferAttribute(buffer, 4, i * 4)));
    const mesh = new THREE.Mesh(geometry, material); mesh.name = name; mesh.frustumCulled = false; mesh.visible = false; mesh.matrixAutoUpdate = false; group.add(mesh);
    return { mesh, values, buffer, most, count: 0 };
  }
  const flush = (draw, stride) => {
    draw.mesh.geometry.instanceCount = draw.count; draw.mesh.visible = draw.count > 0;
    if (draw.count) { draw.buffer.clearUpdateRanges?.(); draw.buffer.addUpdateRange?.(0, draw.count * stride); draw.buffer.needsUpdate = true; }
  };
  // Gives a full shape the points, normals and paint of the simple one it settles into.
  function settle({ geometry: full }, { geometry: simple }, into) {
    for (const [name, from] of [['settled', 'position'], ['settledNormal', 'normal'], ['settledPaint', 'paint']]) {
      const { array, itemSize: n } = simple.getAttribute(from), values = new Float32Array(into.length / 3 * n);
      for (let i = 0; i < into.length / 3; i++) for (let k = 0; k < n; k++) values[i * n + k] = mix(array[into[i * 3] * n + k], array[into[i * 3 + 1] * n + k], into[i * 3 + 2]);
      full.setAttribute(name, new THREE.BufferAttribute(values, n));
    }
  }
  const most = LEVELS.at(-1).most, flora = floraMaterial(uniforms), settling = floraMaterial(uniforms, true);
  const plants = FLORA.map(kind => {
    const shape = buildFlora(kind), names = ['place', 'look'];
    const full = instanced(shape, shape.into ? settling : flora, kind === 'grass' ? most * 2 : most, names, `Reef ${kind}`);
    const simple = hasSimple(kind) ? instanced(buildFlora(kind, true), flora, most, names, `Reef ${kind}, simple`) : null;
    if (shape.into) settle(full.mesh, simple.mesh, shape.into);
    return { kind, tall: kind === 'kelp' ? 1 : kind === 'weed' ? 3 : 0, full, simple };
  });
  const fishAt = [0, 0, 2, 1].map((slot, kind) => ({ slot, kind }));
  const swimmers = [
    instanced(buildSwimmer('fish'), swimmerMaterial(uniforms, 0), LEVELS.at(-1).fish, ['home', 'own', 'look'], 'Fish'),
    instanced(buildSwimmer('ray'), swimmerMaterial(uniforms, 1), 24, ['home', 'own', 'look'], 'Rays'),
    instanced(buildSwimmer('jelly'), swimmerMaterial(uniforms, 2, { transparent: true, opacity: .62, depthWrite: false }), 90, ['home', 'own', 'look'], 'Jellyfish'),
  ];
  swimmers[2].mesh.renderOrder = 2;

  const beds = new Map(); // chunk key → { cx, cz, counts, places, swimmers, grown: 0 to 1 }
  let level = LEVELS[3], stale = true, centre = null;
  const from = new THREE.Vector3(Infinity, 0, 0), facing = new THREE.Vector3(), way = new THREE.Vector3();
  let wide = 0;

  // The chunks a boat at (x, z) needs, nearest first; drops those left behind.
  function wanted(x, z) {
    const cx = Math.floor(x / CHUNK), cz = Math.floor(z / CHUNK), missing = [], ring = level.view > 60 ? 2 : 1;
    centre = { cx, cz, ring };
    for (const [key, bed] of beds) if (Math.max(Math.abs(bed.cx - cx), Math.abs(bed.cz - cz)) > ring + 1) { beds.delete(key); stale = true; }
    for (let dx = -ring; dx <= ring; dx++) for (let dz = -ring; dz <= ring; dz++) if (!beds.has(`${cx + dx},${cz + dz}`)) missing.push({ cx: cx + dx, cz: cz + dz, away: Math.hypot(dx, dz) });
    return missing.sort((a, b) => a.away - b.away);
  }
  const wants = (cx, cz) => Boolean(centre) && Math.max(Math.abs(cx - centre.cx), Math.abs(cz - centre.cz)) <= centre.ring + 1;
  function install({ cx, cz, bed }) { beds.set(`${cx},${cz}`, { cx, cz, ...bed, grown: 0 }); stale = true; }
  const gapTo = ({ cx, cz }, { x, z }) => Math.hypot(Math.max(0, Math.abs((cx + .5) * CHUNK - x) - CHUNK / 2), Math.max(0, Math.abs((cz + .5) * CHUNK - z) - CHUNK / 2));
  // Grows every bed toward shown (1) or gone (0), at once where it is too far
  // off to see. True while any of it is there.
  function grow(target, camera, dt) {
    let any = false;
    for (const bed of beds.values()) {
      if (bed.grown !== target) {
        const step = gapTo(bed, camera.position) > level.view + 3 ? 1 : Math.min(dt, .05) / GROW_SECONDS;
        bed.grown = target ? Math.min(1, bed.grown + step) : Math.max(0, bed.grown - step); stale = true;
      }
      any ||= bed.grown > 0;
    }
    return any;
  }
  // How much of its size one plant or fish has: each starts in its own time.
  const sizeAt = (grown, phase) => { const t = Math.min(1, Math.max(0, grown * 1.7 - phase * .7)); return t * t * (3 - 2 * t); };

  // Everything in front of the camera and near enough to see.
  function gather(camera, world) {
    for (const { full, simple } of plants) { full.count = 0; if (simple) simple.count = 0; }
    const { x: ex, y: ey, z: ez } = camera.position, { x: fx, y: fy, z: fz } = facing, { view, share, detail } = level, cos2 = Math.cos(wide) ** 2;
    for (const bed of beds.values()) {
      if (!bed.grown || gapTo(bed, camera.position) > view + 3) continue;
      const { counts, places, grown } = bed;
      let i = 0;
      for (let k = 0; k < plants.length; k++) {
        const { kind, tall, full, simple } = plants[k];
        for (let end = i + counts[k] * FLORA_STRIDE; i < end; i += FLORA_STRIDE) {
          const size = places[i + 3], phase = places[i + 7];
          if (phase > share) continue;
          const high = tall * size * places[i + 5], dx = places[i] - ex, dy = places[i + 1] + high * .5 - ey, dz = places[i + 2] - ez, d2 = dx * dx + dy * dy + dz * dz, reach = reachOf(kind, size, view), far = reach + 3 + high * .5;
          if (d2 > far * far) continue;
          const spare = 7 + high * .6, along = dx * fx + dy * fy + dz * fz;
          if (d2 > spare * spare && (along < 0 || along * along < d2 * cos2)) continue;
          const clear = detail * ((kind === 'kelp' ? KELP_LASTS : LASTS) + size), draw = simple && d2 > clear * clear ? simple : full;
          if (draw.count >= draw.most) continue;
          const own = grown < 1 ? sizeAt(grown, phase) : 1;
          if (!own) continue;
          const at = draw.count++ * FLORA_STRIDE, { values } = draw;
          for (let j = 0; j < 7; j++) values[at + j] = places[i + j];
          values[at + 3] *= own;
          values[at + 7] = Math.floor(reach) + Math.min(.999, phase);
        }
      }
    }
    for (const { full, simple } of plants) { flush(full, 8); if (simple) flush(simple, 8); }
    school(ex, ez, world);
  }
  // The schools near enough to meet. (A shoal ranges some 20 m from home.)
  function school(ex, ez, world) {
    for (const draw of swimmers) draw.count = 0;
    const near = [];
    for (const { swimmers: homes, grown } of beds.values()) if (grown) for (let i = 0; i < homes.length; i += SWIMMER_STRIDE) {
      const away = Math.hypot(homes[i] - ex, homes[i + 2] - ez);
      if (away < level.view * (homes[i + 3] === 1 ? .62 : 1) + (homes[i + 3] === 1 ? 0 : 20)) near.push({ homes, i, away, grown });
    }
    near.sort((a, b) => a.away - b.away);
    for (const { homes, i, grown } of near) {
      const [x, y, z, kind, count, spread, roll, tint] = homes.subarray(i, i + SWIMMER_STRIDE), { slot } = fishAt[kind], draw = swimmers[slot], most = slot === 0 ? level.fish : draw.most;
      // Keep the whole of its course off the bed.
      const range = kind === 0 ? 19 : kind === 3 ? spread : spread * .7, thick = kind === 0 ? spread * .42 + 1.6 : kind === 1 ? spread * .42 + .4 : kind === 2 ? spread * .5 + 2 : 2.2;
      let floor = -Infinity;
      for (let k = 0; k < 8; k++) floor = Math.max(floor, world.groundSurface(x + Math.sin(k * .785) * range, z + Math.cos(k * .785) * range));
      const top = uniforms.uLevel.value - .7 - thick, height = Math.min(top, Math.max(y, floor + thick * (kind === 1 ? .6 : 1)));
      if (height < floor + .5) continue;
      for (let n = 0; n < count * (.4 + .6 * level.share) && draw.count < most; n++) {
        const at = draw.count++ * 12, r = k => hash(n, Math.round(roll * 1e5) + k, 91), { values } = draw;
        values[at] = x; values[at + 1] = height; values[at + 2] = z; values[at + 3] = spread;
        values[at + 4] = r(0); values[at + 5] = r(1); values[at + 6] = r(2);
        values[at + 7] = kind === 0 ? mix(.3, .46, r(3)) * (.8 + roll * .8) : kind === 1 ? mix(.22, .44, r(3)) : kind === 2 ? mix(.45, 1.25, r(3)) : mix(.9, 1.7, r(3));
        if (grown < 1) values[at + 7] *= sizeAt(grown, r(0));
        values[at + 8] = kind; values[at + 9] = tint; values[at + 10] = .85 + .4 * roll; values[at + 11] = roll;
      }
    }
    for (const draw of swimmers) flush(draw, 12);
  }

  // Each frame. shown: whether any of it can be seen; dt: since the last
  // frame; dark: 0 in daylight to 1 in the deep or at night.
  function update({ world, camera, level: surface, shown, seconds, dt, sub, sunny, dark, synth }) {
    group.visible = grow(shown ? 1 : 0, camera, dt);
    if (!group.visible) return;
    uniforms.uTime.value = seconds; uniforms.uLevel.value = surface; uniforms.uSunny.value = sunny; uniforms.uGlow.value = .12 + .85 * dark; uniforms.uSynth.value = synth ? 1 : 0;
    if (sub) uniforms.uSub.value.copy(sub); else uniforms.uSub.value.y = -1e4;
    camera.getWorldDirection(way);
    const v = Math.tan(camera.fov * Math.PI / 360), angle = Math.atan(Math.hypot(v, v * camera.aspect)) + .16;
    if (!stale && from.distanceToSquared(camera.position) < STRAY ** 2 && facing.dot(way) > .992 && Math.abs(angle - wide) < .05) return;
    stale = false; from.copy(camera.position); facing.copy(way); wide = angle;
    gather(camera, world);
  }
  function setQuality(index) { level = LEVELS[index]; uniforms.uView.value = level.view; uniforms.uDetail.value = level.detail; stale = true; }
  function clear() { beds.clear(); centre = null; stale = true; group.visible = false; }
  return { group, wanted, wants, install, update, setQuality, clear, get view() { return level.view; }, get chunks() { return beds.size; },
    // For shader warm-up: every material drawn once, too small to see.
    warm(on) { group.visible = on; for (const mesh of group.children) { mesh.visible = on; mesh.geometry.instanceCount = on ? 1 : 0; } stale = true; },
    get counts() { return Object.fromEntries(group.children.filter(mesh => mesh.visible).map(mesh => [mesh.name, mesh.geometry.instanceCount])); } };
}
