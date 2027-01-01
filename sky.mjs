import * as THREE from 'three';
import { CLOUD_NOISE } from './cloud-cover.mjs?v=light-1';

// The sky dome: a gradient from the horizon to the zenith that follows the time
// of day, a warm glow hugging the horizon around the sun at sunrise and
// sunset, the sun's disc and halo, the moon and stars at night, and clouds
// that drift with the wind and are lit from the sun's side (darker bases,
// bright edges, a silver lining near the sun). It travels with the camera.
// Clouds come from a small tiling noise texture made at startup, so the shader
// costs a few texture reads per pixel rather than long hash chains.
function noiseTexture() {
  const { data: shades, size } = CLOUD_NOISE, data = new Uint8Array(size * size * 4);
  for (let i = 0; i < shades.length; i++) { data.fill(shades[i], i * 4, i * 4 + 3); data[i * 4 + 3] = 255; }
  const texture = new THREE.DataTexture(data, size, size);
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping; texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearMipmapLinearFilter; texture.generateMipmaps = true; texture.needsUpdate = true;
  return texture;
}

// Aerial haze, for every material with fog (patched into three's fog chunk
// once, before anything compiles). Fog used to be clear out to fogNear and
// thicken from there to fogFar; distant land now also takes a thin haze that
// starts at the camera and grows with distance, reaching the full fog at
// fogFar exactly as before (the storm culling and the far tiers' swap rely on
// it). Around sunrise and sunset the haze toward the sun takes the sun's
// colour, as the sky's own glow there does, so the low sun lights up the air
// in front of the hills as well as above them. A negative fogNear (its size is
// the distance as before) turns both on.
// water.mjs and cycle-trail.mjs repeat the curve by hand: keep them the same.
const AERIAL_HAZE = .15, SUN_HAZE = .018;
const aerialFogGLSL = (near, far, depth) => `(smoothstep(abs(${near}),${far},${depth})+(1.0-smoothstep(abs(${near}),${far},${depth}))*(${near}<0.0?${AERIAL_HAZE.toFixed(2)}*${depth}/${far}:0.0))`;
let hazeInstalled = false;
export function installAerialHaze() {
  if (hazeInstalled) return;
  hazeInstalled = true;
  const stock = 'float fogFactor = smoothstep( fogNear, fogFar, vFogDepth );', apply = 'gl_FragColor.rgb = mix( gl_FragColor.rgb, fogColor, fogFactor );';
  if (!THREE.ShaderChunk.fog_fragment.includes(stock) || !THREE.ShaderChunk.fog_fragment.includes(apply)) throw new Error('Unexpected three.js fog chunk');
  THREE.ShaderChunk.fog_fragment = THREE.ShaderChunk.fog_fragment.replace(stock, `float fogFactor = clamp(${aerialFogGLSL('fogNear', 'fogFar', 'vFogDepth')}, 0.0, 1.0);`).replace(apply, `vec3 hazeColor = fogColor;
	#if defined( STANDARD ) && NUM_DIR_LIGHTS > 0
	// The key light (directionalLights[0]) is the sun by day, warm only when
	// low; the moon's blue never warms it.
	if ( fogNear < 0.0 ) {
		vec3 keyColor = directionalLights[ 0 ].color, keyDir = directionalLights[ 0 ].direction;
		float toward = max( dot( normalize( - vViewPosition ), keyDir ), 0.0 ), low = smoothstep( .36, .06, dot( keyDir, viewMatrix[ 1 ].xyz ) );
		hazeColor += mix( keyColor, vec3( keyColor.r ), .4 ) * ( max( keyColor.r - keyColor.b, 0.0 ) / max( keyColor.r, 1e-3 ) ) * ( pow( toward, 5.0 ) * .75 + toward * toward * .18 ) * low * ${SUN_HAZE.toFixed(3)};
	}
	#endif
	// Underwater (fogNear from 0 to 1: how far under the lens is), the fog is
	// the water itself, thickening evenly from the lens, lighter up toward the
	// surface and darker down (underwater.mjs's waterShade).
	if ( fogNear > 0.0 && fogNear <= 1.0 ) {
		float seen = vFogDepth, up = 0.0;
		#if defined( STANDARD ) || defined( LAMBERT )
			seen = length( vViewPosition ); up = dot( - vViewPosition / max( seen, .001 ), viewMatrix[ 1 ].xyz );
		#endif
		hazeColor = fogColor * mix( 1.0, up > 0.0 ? 1.0 + up * ( .32 + up * .5 ) : 1.0 + up * .62, fogNear );
		fogFactor = mix( smoothstep( fogFar * .24, fogFar, seen ), 1.0 - exp( - 3.1 * pow( seen / fogFar, 1.35 ) ), fogNear );
	}
	gl_FragColor.rgb = mix( gl_FragColor.rgb, hazeColor, fogFactor );`);
}

// uBelow, uUnder: the water a sub is about to dive into (water.mjs shares
// them), for where no land is drawn behind it.
export function createSky(scene, { uBelow = { value: new THREE.Vector4() }, uUnder = { value: new THREE.Vector2() } } = {}) {
  const color = () => ({ value: new THREE.Color() }), vec = () => ({ value: new THREE.Vector3(0, 1, 0) });
  const uniforms = {
    uZenith: color(), uHorizon: color(), uSunColor: color(), uCloudLit: color(), uCloudShade: color(),
    uBelow, uUnder, uSunDir: vec(), uMoonDir: vec(), uDay: { value: 1 }, uNight: { value: 0 }, uGlow: { value: 0 },
    uCover: { value: 0 }, uClouds: { value: .38 }, uTime: { value: 0 }, uDust: { value: 0 }, uNoise: { value: noiseTexture() },
  };
  const material = new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, uniforms,
    // On the far plane (z = w): drawn after the land (renderOrder below), it
    // shades only the pixels nothing else covered, instead of the whole screen
    // first, and land out past its radius still shows in front of it.
    vertexShader: 'varying vec3 vDir; void main(){ vDir=position; gl_Position=(projectionMatrix*modelViewMatrix*vec4(position,1.0)).xyww; }',
    fragmentShader: `varying vec3 vDir;
      uniform vec3 uZenith, uHorizon, uSunColor, uCloudLit, uCloudShade, uSunDir, uMoonDir;
      uniform float uDay, uNight, uGlow, uCover, uClouds, uTime, uDust; uniform sampler2D uNoise; uniform vec4 uBelow; uniform vec2 uUnder;
      float fbm(vec2 p){
        float n=texture2D(uNoise,p).r*.5;
        p=mat2(.8,-.6,.6,.8)*p*2.03; n+=texture2D(uNoise,p).r*.25;
        p=mat2(.8,-.6,.6,.8)*p*2.01; n+=texture2D(uNoise,p).r*.125;
        p=mat2(.8,-.6,.6,.8)*p*2.02; n+=texture2D(uNoise,p).r*.0625;
        return n/.9375;
      }
      float starHash(vec3 c){return fract(sin(dot(c,vec3(12.9898,78.233,37.719)))*43758.5453);}
      void main(){
        vec3 ray=normalize(vDir); float y=ray.y, up=max(y,0.0);
        vec3 col=mix(uHorizon,uZenith,pow(up,.55));
        // Haze where the sky meets the land, deep enough (about 15° up) that
        // distant hills, which the fog turns the horizon's colour, stand
        // against sky that is as pale as they are, not bluer and darker.
        // (Under the sun's glow, which stays as bright on top of it.)
        col=mix(col,uHorizon,(1.0-smoothstep(0.0,.38,up))*.85);
        col=mix(col,uHorizon*.75,smoothstep(0.0,-.25,y)); // below the horizon
        float cs=max(dot(ray,uSunDir),0.0);
        // Sunrise and sunset glow, strongest toward the sun and along the horizon.
        float band=exp(-up*4.5);
        col+=uSunColor*(pow(cs,5.0)*.75+cs*cs*.18)*band*uGlow;
        // The sun's halo by day: a bright core fading into a wide glow.
        col+=uSunColor*(pow(cs,700.0)*.7+pow(cs,60.0)*.3)*uDay;
        // Sun disc (about 0.8° in radius; not below the horizon), the moon and stars, behind the clouds.
        vec3 lights=uSunColor*smoothstep(.99985,.99992,cs)*smoothstep(-.012,.008,y)*(7.0+5.0*uDay);
        float cm=dot(ray,uMoonDir);
        lights+=vec3(.86,.9,1.0)*(smoothstep(.99962,.9998,cm)*1.6+pow(max(cm,0.0),90.0)*.05)*uNight*smoothstep(-.01,.02,y);
        if(uNight>0.0){ // (no stars to look up by day)
          vec3 cell=floor(ray*230.0), f=fract(ray*230.0)-.5; float h=starHash(cell);
          float star=step(.9965,h)*smoothstep(.16,.0,length(f))*(.6+.4*sin(uTime*2.3+h*80.0));
          lights+=vec3(.92,.95,1.0)*star*1.4*uNight*smoothstep(.02,.18,y);
        }
        // Clouds drift with the wind and slowly change shape: a slower noise
        // field, moving on its own, gently warps where the pattern is read, so
        // clouds swell, merge and tear apart as they go. uClouds (0 clear to 1
        // overcast) sets how much of the sky they cover.
        // (cloud-cover.mjs works out the same density, to light the land by:
        // keep the two the same.)
        vec2 p=ray.xz/(up+.12)*.11+vec2(.0018,.0011)*uTime;
        // (Under one noise cell of warp: more would smear clouds into marbling.)
        vec2 warp=vec2(texture2D(uNoise,p*.5+vec2(.0011,-.0006)*uTime).r,texture2D(uNoise,p*.5+vec2(.43,.71)-vec2(.0008,.0012)*uTime).r)-.5;
        p+=warp*.045;
        // Very large, slowly drifting fields give each part of the sky its own
        // character, so it never repeats one texture: where clouds gather and
        // where it stays open, big cloud masses or small scattered puffs, and
        // crisp heaped cumulus or soft stretched wisps.
        vec2 q=p*.055+vec2(-.0003,.0002)*uTime;
        float gather=texture2D(uNoise,q).r, size=texture2D(uNoise,q*1.3+vec2(.37,.11)).r, wisp=smoothstep(.63,.8,texture2D(uNoise,q*.8+vec2(.71,.53)).r);
        float big=smoothstep(.35,.65,size);
        float n=mix(fbm(p),fbm(p*.45+vec2(.19,.83)),big);
        // Wisps: noise stretched along one direction, thinner and softer.
        vec2 along=normalize(vec2(.8,.6)+(vec2(size,gather)-.5)*.6);
        vec2 w=vec2(dot(p,along)*.32,dot(p,vec2(-along.y,along.x))*2.2);
        float nw=texture2D(uNoise,w).r*.62+texture2D(uNoise,w*2.1+.3).r*.38;
        n=mix(n,nw,wisp);
        float deck=smoothstep(.12,.45,uCover);
        float amount=clamp(max(uClouds,uCover)+(gather-.5)*.55*(1.0-deck),0.0,1.0);
        float lo=mix(.74,.2,amount), edge=mix(.07,.24,wisp)+.08*(1.0-amount);
        float density=smoothstep(lo,lo+edge,n)*mix(1.0,.42,wisp*(1.0-deck));
        // Rain or snow closes the sky into one unbroken overcast deck, right
        // down to the horizon.
        density=mix(density*smoothstep(.0,.14,y),1.0,deck*smoothstep(-.02,.02,y));
        // Lit from the sun's side: denser cloud toward the sun puts a point in
        // shade (heaped clouds shade strongly, wisps barely).
        // (Only where there is cloud: the open sky skips the eight reads.)
        float shade=.6;
        if(density>0.0){
          vec2 toSun=normalize(uSunDir.xz+vec2(1e-4))*.018;
          float ahead=mix(fbm(p+toSun),fbm((p+toSun)*.45+vec2(.19,.83)),big);
          shade=clamp(.6+(n-mix(ahead,nw,wisp))*mix(5.0,1.5,wisp),0.0,1.0);
        }
        shade=mix(shade,.55,deck*.85); // an overcast is lit evenly from above
        vec3 cloud=mix(uCloudShade,uCloudLit,shade)+uSunColor*pow(cs,9.0)*(1.0-density)*.7*(uDay+uGlow);
        col+=lights*(1.0-density);
        // The deck: broad, layered folds of darker and lighter cloud, not the
        // fine pattern of fair-weather clouds.
        float fold=texture2D(uNoise,vec2(dot(p,vec2(.8,.6))*.09,dot(p,vec2(-.6,.8))*.35)+uTime*vec2(.0004,.0001)).r*.6+texture2D(uNoise,p*.21+.5).r*.4;
        cloud*=mix(1.0,.78+.42*fold,deck);
        col=mix(col,cloud,density*mix(.88,1.0,deck));
        // Haze where the sky meets the land (as deep as the clear sky's, above,
        // under a rain or snow deck that covers it).
        col=mix(col,uHorizon,(1.0-smoothstep(0.0,.07,abs(y)))*.55);
        col=mix(col,uHorizon,(1.0-smoothstep(0.0,.38,up))*.85*deck);
        // Thick blowing sand: the sky is the dust itself, the horizon's colour
        // all the way round and up to well above the land, so fully fogged
        // hills and mountains leave no silhouette against it.
        col=mix(col,mix(uHorizon,uZenith,smoothstep(.4,1.0,up)),uDust);
        gl_FragColor=vec4(col,1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        // Through a surface clearing for a dive, past the last of the bed:
        // open water (as underwater.mjs's waterShade has it).
        if(uUnder.y>0.0) gl_FragColor.rgb=mix(gl_FragColor.rgb,uBelow.rgb*(1.0+y*.62),uUnder.y*step(y,0.0));
        // A fixed sub-step dither (the same for a pixel every frame, so it
        // never shimmers) breaks the smooth gradients' 8-bit bands.
        gl_FragColor.rgb+=(fract(52.9829189*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715))))-.5)/255.0;
      }`,
  });
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(6000, 32, 20), material);
  // Drawn after the opaque land (see the vertex shader), before anything see-through.
  mesh.name = 'Sky'; mesh.frustumCulled = false; mesh.renderOrder = 1; scene.add(mesh);
  return {
    mesh, uniforms,
    // light: daylight() output; sky: { zenith, horizon, cloudLit, cloudShade } after weather; cover 0–1.
    update(light, sky, cover, seconds) {
      uniforms.uZenith.value.copy(sky.zenith); uniforms.uHorizon.value.copy(sky.horizon);
      uniforms.uCloudLit.value.copy(sky.cloudLit); uniforms.uCloudShade.value.copy(sky.cloudShade);
      uniforms.uSunColor.value.setRGB(...light.sunColor).multiplyScalar(1 - .85 * cover);
      uniforms.uSunDir.value.set(...light.sun); uniforms.uMoonDir.value.set(...light.moon);
      uniforms.uDay.value = light.day * (1 - .8 * cover); uniforms.uNight.value = light.night * (1 - .9 * cover);
      uniforms.uGlow.value = Math.min(1, light.golden + light.dusk) * (1 - .7 * cover);
      uniforms.uCover.value = cover; uniforms.uTime.value = seconds; uniforms.uClouds.value = sky.cloudiness ?? .38;
    },
    // 0–1: how far a sandstorm has turned the whole sky to plain dust.
    setDust(amount) { uniforms.uDust.value = amount; },
  };
}
