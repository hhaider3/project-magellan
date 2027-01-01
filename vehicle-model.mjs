import * as THREE from 'three';
import { GLTFLoader } from './vendor/loaders/GLTFLoader.js';
import { MeshoptDecoder } from './vendor/libs/meshopt_decoder.module.js';
import { RoomEnvironment } from './vendor/environments/RoomEnvironment.js';
import { SYNTHWAVE } from './synthwave.mjs?v=synth-1';

export const VEHICLE_URLS = {
  atlas: new URL('./assets/vehicles/atlas-amphibious.glb?v=dive-1', import.meta.url),
  roadster: new URL('./assets/vehicles/roadster-rocket.glb?v=roadster-6', import.meta.url),
  lightcycle: new URL('./assets/vehicles/light-cycle-rider.glb?v=flight-2', import.meta.url),
};
export const VEHICLE_URL = VEHICLE_URLS.atlas;
export const VEHICLE_NAMES = { atlas: 'ATLAS', roadster: 'Roadster', lightcycle: 'Light Cycle' };

// Parts that exist only in one form. While that form is fully stowed they sit
// inside the body, so they are hidden to keep car-mode draw calls unchanged.
const FORM_ONLY = {
  Transform_To_Boat: /^(Pontoon_|Keel_Deploy|Bridge_Deck|Jet_)/,
  Transform_To_Plane: /^(WingSeg1_|TailBoom1_|Prop_Hub|Flight_Nose|Flight_Tail|TailFin_)/, // the ATLAS's, and the Light Cycle's
  Transform_To_Submarine: /^(Pressure_Hull_|Hydroplane_|Dive_Bow|Dive_Sail|Dive_Tail)/,
};
// Scrub one of Blender's authored clips in either direction without replacing
// meshes. All three clips animate separate nodes, so they can layer.
export function createTransformation(model, clips, name = 'Transform_To_Boat') {
  const clip = clips.find(c => c.name === name);
  if (!clip) throw new Error(`Vehicle asset is missing its ${name} animation`);
  const mixer = new THREE.AnimationMixer(model), action = mixer.clipAction(clip);
  action.play(); action.paused = true;
  const stowable = [];
  model.traverse(node => { if (FORM_ONLY[name]?.test(node.name)) stowable.push(node); });
  const core = name === 'Transform_To_Submarine' && model.getObjectByName('Dive_Core');
  let last = -1;
  return { duration: clip.duration, stowable, update(progress) {
    progress = THREE.MathUtils.clamp(progress, 0, 1);
    if (last === progress) return;
    last = progress;
    action.time = progress * clip.duration;
    mixer.update(0);
    for (const node of stowable) node.visible = progress > 0;
    if (core) core.visible = progress < .6; // the boat is fully enclosed
  } };
}

// The Roadster's nozzle mouths: Blender empties whose 'thrust' extra is the
// gas direction in model axes. Grouped as the game fires them.
export function thrusterNozzles(model) {
  const nozzles = { rear: [], lift: [], yawL: [], yawR: [] };
  model.traverse(node => {
    const match = /^Exhaust_(Rear|Lift|Yaw)_(\w+)$/.exec(node.name);
    if (!match) return;
    const group = match[1] === 'Yaw' ? (match[2] === 'L' ? 'yawL' : 'yawR') : match[1].toLowerCase();
    nozzles[group].push({ node, thrust: new THREE.Vector3().fromArray(node.userData.thrust), radius: node.userData.exitRadius });
  });
  return nozzles;
}

// The deck panel lifts clear of its tray before it pitches. The two posts
// translate with the carriage and stay vertical below the rotating hinge.
export function poseRoadsterWing(wing, brake, lift = 0) {
  const carriage = wing.parent;
  const extension = Math.min(1, Math.max(brake / .42, lift));
  carriage.position.y = carriage.userData.restHeight + extension * carriage.userData.travel;
  wing.rotation.x = Math.max(0, (brake - .30) / .70) * wing.userData.brakeAngle;
}

// Synthwave's sky for the paint and glass to reflect, alike all round:
// indigo overhead to hot pink at the horizon, and the dark land below
// glowing magenta toward it, as its far grid does.
function synthwaveRoom() {
  const room = new THREE.Scene(), color = name => ({ value: new THREE.Color(SYNTHWAVE[name]) });
  const material = new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false,
    uniforms: { uHorizon: color('horizon'), uLow: color('low'), uMid: color('mid'), uHigh: color('high'), uZenith: color('zenith'), uFloor: color('floor'), uGrid: color('gridLow') },
    vertexShader: 'varying vec3 vDir; void main(){ vDir=position; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0); }',
    fragmentShader: `uniform vec3 uHorizon, uLow, uMid, uHigh, uZenith, uFloor, uGrid; varying vec3 vDir;
      void main(){ float y=normalize(vDir).y, up=max(y,0.0);
        vec3 sky=mix(mix(mix(mix(uHorizon,uLow,smoothstep(0.0,.12,up)),uMid,smoothstep(.08,.34,up)),uHigh,smoothstep(.26,.6,up)),uZenith,smoothstep(.5,1.0,up));
        vec3 land=mix(uGrid*.35,uFloor*.15,smoothstep(0.0,-.2,y));
        gl_FragColor=vec4(y>0.0?sky:land,1.0); }`,
  });
  room.add(new THREE.Mesh(new THREE.SphereGeometry(10, 48, 24), material));
  room.dispose = () => { material.dispose(); room.children[0].geometry.dispose(); };
  return room;
}
// What the paint and glass reflect: a soft studio room ('studio'), or the
// synthwave sky ('synthwave').
function bakeReflections(renderer, look) {
  const pmrem = new THREE.PMREMGenerator(renderer), room = look === 'synthwave' ? synthwaveRoom() : new RoomEnvironment();
  const reflections = pmrem.fromScene(room, .04);
  room.dispose(); pmrem.dispose();
  return reflections;
}

// Every car reflects the same room, so each look is baked once and shared.
// (Baked per car, the next car's, loaded in the background for V, held up the
// drive for 30–60 ms if you had set off by then.)
const rooms = new Map();
function reflectionsOf(renderer, look) {
  if (!rooms.has(look)) rooms.set(look, bakeReflections(renderer, look));
  return rooms.get(look);
}
// After a lost graphics context the baked rooms are gone (a render target's
// pixels don't survive): forget them, then relight every car.
export function forgetReflections() { for (const room of rooms.values()) room.dispose(); rooms.clear(); }

// Blender owns the geometry, materials, wheel origins and static draw batching.
// The simulation continues to own the pose and collision dimensions in metres.
// kind: 'atlas' (boat, submarine, plane) or 'roadster'
// (with thruster nozzles instead); look: what it reflects (see bakeReflections).
export async function loadVehicleModel(renderer, kind = 'atlas', look = 'studio') {
  // The models are packed for the download (scripts/compress-models.mjs).
  const gltf = await new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).loadAsync(VEHICLE_URLS[kind].href);
  const model = gltf.scene;
  const required = name => {
    const node = model.getObjectByName(name);
    if (!node) throw new Error(`Vehicle asset is missing ${name}`);
    return node;
  };
  const body = required('Body');
  const cycle = kind === 'lightcycle', roadster = kind === 'roadster';
  const wheels = cycle ? ['Front', 'Rear'] : ['FL', 'RL', 'FR', 'RR'];
  const wheelPivots = wheels.map(name => required(`Wheel_${name}`));
  const wheelSpinners = wheels.map(name => required(`Spinner_${name}`));
  if (cycle) { required('Rider'); required('Trail_Emitter'); }
  const atlas = kind === 'atlas';
  const transformation = atlas ? createTransformation(model, gltf.animations) : null;
  const submarine = atlas ? createTransformation(model, gltf.animations, 'Transform_To_Submarine') : null;
  const screw = atlas ? required('Dive_Screw') : null;
  // The ATLAS and the Light Cycle both unfold into a plane (their own clips).
  const flight = atlas || cycle ? createTransformation(model, gltf.animations, 'Transform_To_Plane') : null;
  transformation?.update(0); flight?.update(0); submarine?.update(0);
  // Not animated by the clip: the game spins it about the shaft (model +Z).
  const propeller = atlas ? required('Propeller') : null;
  // The Light Cycle's jet: the three curved blades in its exhaust (the titanium
  // part of Flight_Tail) turn about the thrust line, model +Z. The clip only
  // moves and scales Flight_Tail itself, so the game is free to spin them.
  const turbine = cycle ? required('Flight_Tail').children.find(part => /^Flight_Tail__Machined/.test(part.name)) ?? null : null;
  if (cycle && !turbine) throw new Error('Vehicle asset is missing its exhaust blades');
  const nozzles = roadster ? thrusterNozzles(model) : null;
  if (nozzles && !nozzles.rear.length) throw new Error('Vehicle asset is missing its thruster nozzles');
  // The Roadster's rear wing tilts on its pivot to brake (about model +X).
  const wing = roadster ? required('Rear_Wing') : null;
  const lampShutters = roadster ? required('Lamp_Shutters') : null;
  const materials = new Map(), reflective = new Set();
  let triangles = 0, meshes = 0;
  let reflections = reflectionsOf(renderer, look);
  // What stands round the car, as a tint on that room, and how much of the
  // sun's sharp glint gets to it: less than all of either only under water.
  const around = { uAround: { value: new THREE.Color(1, 1, 1) }, uGlint: { value: 1 } };
  const inItsSurroundings = shader => {
    Object.assign(shader.uniforms, around);
    shader.fragmentShader = `uniform vec3 uAround; uniform float uGlint;\n${shader.fragmentShader}`
      .replace('#include <envmap_physical_pars_fragment>', THREE.ShaderChunk.envmap_physical_pars_fragment.replaceAll('envMapColor.rgb * envMapIntensity', 'envMapColor.rgb * envMapIntensity * uAround'))
      .replace('#include <lights_fragment_begin>', `#include <lights_fragment_begin>
        reflectedLight.directSpecular *= uGlint;
        #ifdef USE_CLEARCOAT
          clearcoatSpecularDirect *= uGlint;
        #endif`);
  };
  model.traverse(node => {
    if (!node.isMesh) return;
    meshes++;
    triangles += (node.geometry.index?.count ?? node.geometry.attributes.position.count) / 3;
    node.castShadow = true; node.receiveShadow = true;
    for (const material of Array.isArray(node.material) ? node.material : [node.material]) {
      material.envMap = reflections.texture;
      material.envMapIntensity = material.userData.reflection = /Glass/.test(material.name) ? .9 : .45;
      material.onBeforeCompile = inItsSurroundings;
      materials.set(material.name, material); reflective.add(material);
    }
  });
  const headMat = materials.get(cycle ? 'Ice white headlamp' : 'Headlamp');
  const brakeMat = materials.get(cycle ? 'Brake lamp' : 'Brake_Lamp');
  if (!headMat || !brakeMat) throw new Error('Vehicle asset is missing its working lamp materials');
  // Take up the baked room again (after forgetReflections). With a look,
  // reflect that instead (if it isn't already).
  function relight(next = null) {
    if (next === look) return;
    look = next ?? look;
    reflections = reflectionsOf(renderer, look);
    for (const material of reflective) { material.envMap = reflections.texture; material.needsUpdate = true; }
  }
  // How strongly the paint and glass reflect, as a share of the studio's
  // (1): the game dims it with the daylight and the weather, since the baked
  // room is lit as for a showroom. tint and glint: uAround and uGlint, above.
  // (The garage's copy shares the materials, so it sets 1 again.)
  let reflecting = 1;
  function reflect(share, tint = null, glint = 1) {
    if (tint) around.uAround.value.copy(tint); else around.uAround.value.setRGB(1, 1, 1);
    around.uGlint.value = glint;
    if (share === reflecting) return;
    reflecting = share;
    for (const material of reflective) material.envMapIntensity = material.userData.reflection * share;
  }
  return { kind, model, clips: gltf.animations, body, relight, reflect, wheelPivots, wheelSpinners, headMat, brakeMat, meshes, triangles, transformation, submarine, screw, flight, propeller, turbine, nozzles, wing, lampShutters,
    batching: [body, ...wheelSpinners, ...(wing ? [wing, wing.parent, lampShutters] : [])].map(group => ({ before: group.userData.sourceParts, after: group.children.filter(o => o.isMesh).length })) };
}
