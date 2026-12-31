import * as THREE from 'three';
import { waterWave } from './lakes.mjs?v=ocean-1';
import { hash, random } from './noise.mjs?v=regions-1';

// The lens crosses the waves later than the hull in chase view, earlier
// in bonnet view. Blend the light, fog and weather on that same crossing.
export function cameraImmersion(pose, level, camera) {
  return THREE.MathUtils.smoothstep(lensDepth(pose, level, camera), -.42, .5);
}
// The water's haze doesn't blend: whatever lies below already has it when seen
// from above (BELOW_GLSL), so the fog takes over right as the lens goes under.
export function cameraHaze(pose, level, camera) {
  return lensDepth(pose, level, camera) > 0 ? 1 : 0;
}
function lensDepth(pose, level, { position: { x, y, z } }) {
  return !pose.dive || level == null ? -Infinity : level + waterWave(x, z, pose.time) - y;
}

// The light that waves focus on whatever lies below them, worked out once:
// rays sent down through a patch of rippled water land where its slopes bend
// them and pile up in bright threads. The patch repeats seamlessly.
export function causticTexture(size = 256) {
  const rand = random(4177), waves = [];
  while (waves.length < 20) {
    const angle = waves.length * 2.4 + rand(), k = 2.2 + rand() * 6.5, kx = Math.round(Math.cos(angle) * k), kz = Math.round(Math.sin(angle) * k), real = Math.hypot(kx, kz);
    if (real > 2) waves.push([kx, kz, real ** -1.9, rand() * Math.PI * 2]);
  }
  // (Deep enough for the ripples to focus, not so deep that they cross and blur.)
  const focus = 1.25 * size / (Math.PI * 2) / Math.sqrt(waves.reduce((sum, [kx, kz, height]) => sum + (height * (kx * kx + kz * kz)) ** 2 / 2, 0));
  // Each ray's landing place, in texels.
  const n = size * 2, turn = Math.PI * 2 / n, light = new Float32Array(size * size), table = (k, phase) => Array.from({ length: n }, (_, i) => [Math.cos(k * i * turn + phase), Math.sin(k * i * turn + phase)]);
  const parts = waves.map(([kx, kz, height, phase]) => ({ kx, kz, height, across: table(kx, phase), along: table(kz, 0) }));
  for (let z = 0; z < n; z++) for (let x = 0; x < n; x++) {
    let sx = 0, sz = 0;
    for (const { kx, kz, height, across, along } of parts) { const c = (across[x][0] * along[z][0] - across[x][1] * along[z][1]) * height; sx += c * kx; sz += c * kz; }
    const px = x / 2 + sx * focus + size * 4, pz = z / 2 + sz * focus + size * 4, ix = Math.floor(px), iz = Math.floor(pz), u = px - ix, v = pz - iz;
    const x0 = ix % size, x1 = (ix + 1) % size, z0 = iz % size * size, z1 = (iz + 1) % size * size;
    light[z0 + x0] += (1 - u) * (1 - v); light[z0 + x1] += u * (1 - v); light[z1 + x0] += (1 - u) * v; light[z1 + x1] += u * v;
  }
  // (Four rays a texel on average: 1 is even light. Threads reach four times that.)
  const data = new Uint8Array(size * size * 4);
  for (let i = 0; i < light.length; i++) { const v = Math.min(255, light[i] / 4 * 64); data[i * 4] = data[i * 4 + 1] = data[i * 4 + 2] = v; data[i * 4 + 3] = 255; }
  const texture = new THREE.DataTexture(data, size, size);
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping; texture.magFilter = THREE.LinearFilter; texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.generateMipmaps = true; texture.anisotropy = 4; texture.needsUpdate = true;
  return texture;
}
// Two copies drift through each other, so the threads knit and part as they do
// under real waves. Around 0 on average: brighter threads, dimmer between
// them. Needs uTime.
export const CAUSTICS_GLSL = `uniform sampler2D uCaustics;
  float causticLight(vec2 p){
    float a=texture2D(uCaustics,p*.098+uTime*vec2(.021,.013)).r, b=texture2D(uCaustics,mat2(.81,-.59,.59,.81)*p*.117+uTime*vec2(-.016,.019)).r;
    return (a+b)*(.5+(a+b)*1.5)*1.5-.86;
  }`;

// The water's colour as seen through it, by how deep the lens is (m), and how
// far that is (m). Sea water keeps its blues down to the dark; ponds are
// greener and cloudier.
const steps = list => list.map(([depth, color, see]) => ({ depth, color: new THREE.Color(color), see }));
const WATERS = {
  sea: steps([[0, '#3dbcc6', 132], [9, '#249fc0', 138], [24, '#1173a6', 126], [50, '#084777', 106], [90, '#042347', 86], [150, '#020c1f', 70]]),
  pond: steps([[0, '#5fb39a', 72], [6, '#3f9180', 74], [14, '#256a64', 68], [27, '#134249', 58]]),
  neon: steps([[0, '#6a35a8', 96], [14, '#432079', 92], [50, '#22104a', 78], [150, '#0a0420', 60]]),
};
const between = (list, depth, into) => {
  let i = 0;
  while (i < list.length - 2 && depth > list[i + 1].depth) i++;
  const a = list[i], b = list[i + 1], t = THREE.MathUtils.clamp((depth - a.depth) / (b.depth - a.depth), 0, 1);
  into.copy(a.color).lerp(b.color, t); return a.see + (b.see - a.see) * t;
};
const watersOf = (body, synthwave) => synthwave ? WATERS.neon : body && !body.sea ? WATERS.pond : WATERS.sea;
// (By night it is dark from the surface down.)
const brightness = (day, synthwave) => synthwave ? 1 : .1 + .9 * day;
// The water just under the surface, as underwaterLight will show it, for
// looking down into it: sets its colour, gives how far one sees (m).
export function waterBelow(body, synthwave, day, reach, color) {
  const see = between(watersOf(body, synthwave), 0, color) * reach;
  color.multiplyScalar(brightness(day, synthwave)); return see;
}
// Water is brighter toward the surface and black below (the same shades as
// sky.mjs's underwater fog).
export const WATER_SHADE = `float waterShade(float up){ return up>0.? 1.+up*(.32+up*.5) : 1.+up*.62; }`;
// For whatever lies on the bed (the ground, the reef), while the lens is still
// above a surface that is clearing for a dive: the haze of just the water in
// front of it, by the same curve as the fog's, so that it looks the same from
// both sides of the waterline. uBelow: the water's colour and how far one
// sees; uUnder: the surface's height, and how much of this there is, 0 to 1.
export const BELOW_GLSL = `uniform vec4 uBelow; uniform vec2 uUnder; ${WATER_SHADE}
  vec3 seenBelow(vec3 shown,vec3 at){
    float under=uUnder.x-at.y, above=max(cameraPosition.y-uUnder.x,0.);
    if(uUnder.y<=0.||under<=0.)return shown;
    vec3 way=at-cameraPosition; float far=length(way), path=far*under/(under+above);
    return mix(shown,uBelow.rgb*waterShade(way.y/far),(1.-exp(-3.1*pow(path/uBelow.w,1.35)))*uUnder.y);
  }`;
const water = new THREE.Color(), tint = new THREE.Color(), white = new THREE.Color(1, 1, 1);
// Turns the scene's light and fog to what is left of them at the lens: red
// goes first, then green, until in the deep only what the sub's own lamps
// reach has any colour. Below the surface the fog is water (sky.mjs's fog):
// fog.near is then how far under the lens is, 0 to 1, and fog.far how far it
// sees. reach (0-1) shortens that on the lower graphics settings; haze is
// how much of the fog there is, immersion of the rest. Gives the water's colour.
export function underwaterLight(scene, sun, hemisphere, immersion, haze, depth, day, synthwave, body, reach = 1) {
  const fog = scene.fog, clear = between(watersOf(body, synthwave), Math.max(0, depth), water) * reach;
  water.multiplyScalar(brightness(day, synthwave));
  if (haze) {
    fog.color.lerp(water, haze);
    fog.near = Math.max(.001, haze);
    fog.far *= (clear / fog.far) ** haze;
  }
  // What daylight is left, by colour.
  const d = Math.max(0, depth);
  tint.setRGB(Math.exp(-d * .045), Math.exp(-d * .021), Math.exp(-d * .014));
  const strongest = Math.max(tint.b, .001), left = Math.max(.055, Math.exp(-d * .0185));
  tint.multiplyScalar(1 / strongest);
  sun.color.multiply(white.setRGB(1, 1, 1).lerp(tint, immersion)); sun.intensity *= 1 - immersion * (1 - left * 1.6);
  hemisphere.color.lerp(white.set('#d3f1f4').multiply(tint), immersion * .9);
  hemisphere.groundColor.lerp(white.set('#a5cbb8').multiply(tint), immersion * .85);
  hemisphere.intensity = THREE.MathUtils.lerp(hemisphere.intensity, (.3 + 1.3 * day) * (.1 + .9 * left), immersion);
  return water;
}

// What lies beyond everything else down there: open water, with shafts of
// sunlight slanting down through it.
export function createDepths(scene) {
  const uniforms = { uColor: { value: new THREE.Color() }, uShown: { value: 0 } };
  const backdrop = new THREE.Mesh(new THREE.SphereGeometry(20, 24, 16), new THREE.ShaderMaterial({
    side: THREE.BackSide, transparent: true, depthWrite: false, uniforms,
    vertexShader: 'varying vec3 way; void main(){ way=position; gl_Position=(projectionMatrix*modelViewMatrix*vec4(position,1.)).xyww; }',
    fragmentShader: `varying vec3 way; uniform vec3 uColor; uniform float uShown; ${WATER_SHADE}
      void main(){ gl_FragColor=vec4(uColor*waterShade(normalize(way).y),uShown); }`,
  }));
  backdrop.name = 'Open water'; backdrop.frustumCulled = false; backdrop.visible = false; backdrop.renderOrder = -5; scene.add(backdrop);
  const count = 46, quad = new THREE.InstancedBufferGeometry(), rolls = new Float32Array(count * 4);
  quad.setAttribute('position', new THREE.Float32BufferAttribute([-1, 0, 0, 1, 0, 0, -1, 1, 0, 1, 1, 0], 3)); quad.setIndex([0, 2, 1, 1, 2, 3]);
  for (let i = 0; i < rolls.length; i++) rolls[i] = hash(i, 5, 77);
  quad.setAttribute('roll', new THREE.InstancedBufferAttribute(rolls, 4));
  const beams = { uTime: { value: 0 }, uLevel: { value: 0 }, uSlant: { value: new THREE.Vector3(0, -1, 0) }, uBright: { value: 0 }, uColor: { value: new THREE.Color() } };
  const shafts = new THREE.Mesh(quad, new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, uniforms: beams,
    vertexShader: `attribute vec4 roll; uniform float uTime,uLevel; uniform vec3 uSlant; varying float across,down,strength;
      void main(){
        // Each stands somewhere in a box that travels with the lens.
        vec2 box=vec2(64.), at=roll.xy*box+uTime*vec2(.25,.17);
        float length_=26.+22.*roll.z;
        vec3 mid=vec3(0.,uLevel,0.); vec2 eye=cameraPosition.xz-uSlant.xz/uSlant.y*(cameraPosition.y-uLevel);
        mid.xz=eye+mod(at-eye+.5*box,box)-.5*box;
        vec3 p=mid+uSlant*length_*position.y, side=normalize(cross(uSlant,p-cameraPosition));
        p+=side*position.x*(.12+.95*roll.w*roll.w)*(.6+1.3*position.y);
        across=position.x; down=position.y;
        float far=distance(p,cameraPosition);
        strength=(.35+.65*pow(.5+.5*sin(uTime*(.35+.5*roll.w)+roll.z*40.),2.))*smoothstep(2.,9.,far)*(1.-smoothstep(22.,33.,length(mid.xz-eye)));
        gl_Position=projectionMatrix*viewMatrix*vec4(p,1.);
      }`,
    fragmentShader: `varying float across,down,strength; uniform vec3 uColor; uniform float uBright;
      void main(){ float edge=1.-across*across; gl_FragColor=vec4(uColor*uBright*strength*edge*edge*pow(1.-down,1.6)*smoothstep(0.,.16,down),1.); }`,
  }));
  // The dive lights' beam, seen in dark water. It hangs with the headlights
  // (game.mjs), z ahead.
  const cone = new THREE.BufferGeometry(), rings = 9, around = 30, ring = [], faces = [];
  for (let j = 0; j <= rings; j++) for (let i = 0; i <= around; i++) ring.push(Math.sin(i / around * Math.PI * 2), Math.cos(i / around * Math.PI * 2), (j / rings) ** 1.6);
  for (let j = 0; j < rings; j++) for (let i = 0; i < around; i++) { const a = j * (around + 1) + i, b = a + around + 1; faces.push(a, b, a + 1, a + 1, b, b + 1); }
  cone.setAttribute('position', new THREE.Float32BufferAttribute(ring, 3)); cone.setIndex(faces);
  const lamp = { uBright: { value: 0 }, uColor: { value: new THREE.Color() } };
  const beam = new THREE.Mesh(cone, new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, uniforms: lamp,
    vertexShader: `varying float along,facing;
      void main(){
        along=position.z;
        vec4 p=modelMatrix*vec4(position.xy*(.22+along*11.),along*30.,1.);
        vec3 n=normalize(mat3(modelMatrix)*vec3(position.xy,-.37));
        facing=dot(n,normalize(cameraPosition-p.xyz));
        gl_Position=projectionMatrix*viewMatrix*p;
      }`,
    // (Thickest through the middle, where the cone is seen face on.)
    fragmentShader: `varying float along,facing; uniform vec3 uColor; uniform float uBright;
      void main(){ gl_FragColor=vec4(uColor*uBright*smoothstep(0.,.55,abs(facing))*exp(-along*3.6)*(1.-along)*smoothstep(0.,.02,along),1.); }`,
  }));
  beam.name = 'Dive light beam'; beam.frustumCulled = false; beam.visible = false; beam.renderOrder = 2;
  shafts.name = 'Sun shafts'; shafts.frustumCulled = false; shafts.visible = false; shafts.renderOrder = 2; scene.add(shafts);
  // sunny: how much direct sun comes through the surface, 0 to 1.
  // lit: how strong the dive lights are, 0 to 1.
  function update({ camera, color, immersion, level, seconds, sunDirection, sunny, beams: many, lit }) {
    backdrop.visible = immersion > 0;
    beam.visible = immersion * lit > .02;
    if (!backdrop.visible) { shafts.visible = false; return; }
    lamp.uBright.value = immersion * lit * .5; lamp.uColor.value.set('#ffffff').lerp(color, .35);
    backdrop.position.copy(camera.position); backdrop.updateMatrixWorld();
    uniforms.uColor.value.copy(color).convertLinearToSRGB(); uniforms.uShown.value = THREE.MathUtils.smoothstep(immersion, .2, .7);
    const depth = level - camera.position.y, bright = immersion * sunny * (1 - THREE.MathUtils.smoothstep(depth, 16, 46));
    shafts.visible = many > 0 && bright > .02;
    if (!shafts.visible) return;
    quad.instanceCount = Math.round(count * many);
    // Bent by the surface, the sun never stands lower than 42° from overhead.
    beams.uSlant.value.set(-sunDirection.x * .75, 0, -sunDirection.z * .75); beams.uSlant.value.y = -Math.sqrt(Math.max(.1, 1 - beams.uSlant.value.lengthSq()));
    beams.uTime.value = seconds; beams.uLevel.value = level; beams.uBright.value = bright * .2; beams.uColor.value.copy(uniforms.uColor.value).lerp(white.set('#ffffff'), .35);
  }
  return { update, beam, warm(on) { backdrop.visible = shafts.visible = beam.visible = on; } };
}

// One draw for suspended grains and the pump jet's trail. Grains wrap in a
// volume centred on the lens. Bubbles are released in world space, so the
// trail bends behind a turn and keeps rising when the screw stops.
export function createDiveParticles(scene) {
  const grains = 1500, bubbles = 180, count = grains + bubbles;
  const geometry = new THREE.BufferGeometry();
  const positions = new THREE.BufferAttribute(new Float32Array(count * 3), 3).setUsage(THREE.DynamicDrawUsage);
  const sizes = new THREE.BufferAttribute(new Float32Array(count), 1).setUsage(THREE.DynamicDrawUsage);
  geometry.setAttribute('position', positions); geometry.setAttribute('diameter', sizes);
  for (let i = 0; i < grains; i++) {
    positions.setXYZ(i, Math.random() * 44, Math.random() * 12, Math.random() * 44);
    sizes.setX(i, -.015 - Math.random() * .045);
  }
  const uniforms = { uScale: { value: 1 }, uLevel: { value: 0 }, uTime: { value: 0 }, uStrength: { value: 0 }, uLit: { value: 1 } };
  const material = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, uniforms,
    vertexShader: `attribute float diameter;
      uniform float uScale,uTime,uLevel,uStrength;
      varying float bubble,opacity;
      void main(){
        bubble=step(0.,diameter);
        vec3 p=position;
        if(bubble<.5){
          vec3 box=vec3(44.,12.,44.);
          p+=vec3(.14*uTime,.18*sin(p.x+uTime*.65),.07*uTime);
          p=cameraPosition+mod(p-cameraPosition+.5*box,box)-.5*box;
        }
        vec4 eye=viewMatrix*vec4(p,1.);
        gl_Position=projectionMatrix*eye;
        gl_PointSize=clamp(abs(diameter)*uScale/max(.1,-eye.z),1.,32.);
        opacity=uStrength*step(.001,abs(diameter))*smoothstep(.05,.55,uLevel-p.y)
          *smoothstep(.6,2.,-eye.z)*(1.-smoothstep(12.,22.,-eye.z));
      }`,
    fragmentShader: `varying float bubble,opacity; uniform float uLit;
      void main(){
        vec2 d=gl_PointCoord*2.-1.;
        float r=length(d);
        if(r>1.)discard;
        float ring=.09+.5*smoothstep(.55,.85,r)+.7*exp(-24.*dot(d+.41,d+.41));
        gl_FragColor=vec4(vec3(.68,.96,1.)*uLit,opacity*mix(.35*(1.-r),ring*(1.-smoothstep(.85,1.,r)),bubble));
      }`,
  });
  const points = new THREE.Points(geometry, material);
  points.name = 'Submarine bubbles and silt'; points.frustumCulled = false;
  points.visible = false; points.renderOrder = 3; scene.add(points);
  const trail = Array.from({ length: bubbles }, () => ({ age: 0, velocity: new THREE.Vector3(), position: new THREE.Vector3() }));
  let next = 0, emit = 0;
  return function update(pose, car, camera, level, strength, pixels, dt, dark = 0) {
    if (!strength) {
      if (points.visible) { for (const b of trail) b.age = 0; emit = 0; }
      points.visible = false; return;
    }
    points.visible = true;
    uniforms.uScale.value = pixels / (2 * Math.tan(camera.fov * Math.PI / 360));
    uniforms.uStrength.value = strength; uniforms.uLit.value = 1 - .55 * dark; uniforms.uLevel.value = level; uniforms.uTime.value = pose.time;
    emit += dt * (7 + Math.min(75, Math.abs(pose.speed) * 6));
    while (emit >= 1) {
      const b = trail[next]; next = (next + 1) % bubbles; emit--;
      const a = Math.random() * 2 * Math.PI, r = Math.random() * .57;
      b.position.set(r * Math.cos(a), 1.36 + r * Math.sin(a), -4.87).applyQuaternion(car.quaternion).add(car.position);
      b.velocity.set(Math.cos(a) * .6, Math.sin(a) * .6, -1.2 - Math.random() * 2).applyQuaternion(car.quaternion);
      b.age = 1.4 + Math.random() * .8; b.diameter = .035 + Math.random() * .105;
    }
    for (let i = 0; i < bubbles; i++) {
      const b = trail[i], p = b.position;
      if (b.age > 0) {
        b.age -= dt; p.addScaledVector(b.velocity, dt);
        p.y += dt * (1.1 + Math.sin(p.x * 2 + pose.time) * .2);
        positions.setXYZ(grains + i, p.x, p.y, p.z);
      }
      sizes.setX(grains + i, b.age > 0 ? b.diameter * Math.min(1, b.age * 2) : 0);
    }
    positions.needsUpdate = sizes.needsUpdate = true;
  };
}
