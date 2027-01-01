import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { cloudAcross, cloudBefore, cloudDensity, lightUnder } from '../cloud-cover.mjs';
import { sunDirection } from '../daylight.mjs';

// What is taken of the light, on average over half an hour of a sky.
function taken(clouds, cover = 0) {
  const sum = { shade: 0, grey: 0 }, looks = 300;
  for (let i = 0; i < looks; i++) { const t = i * 6, { shade, grey } = lightUnder(cloudBefore(sunDirection(12), clouds, cover, t), cloudAcross(clouds, cover, t)); sum.shade += shade / looks; sum.grey += grey / looks; }
  return sum;
}

test('a covered sky takes the sun without a drop of rain, and a fair one leaves it', () => {
  const clear = taken(.1), fair = taken(.38), closed = taken(.95);
  assert.ok(clear.shade < .03 && clear.grey < .01, `clear: ${clear.shade}, ${clear.grey}`);
  assert.ok(fair.shade < .2 && fair.grey < .05, `fair: ${fair.shade}, ${fair.grey}`);
  assert.ok(closed.shade > .75 && closed.grey > .65, `closed: ${closed.shade}, ${closed.grey}`);
  let last = 0;
  for (const clouds of [.1, .3, .5, .7, .9]) { const { shade } = taken(clouds); assert.ok(shade > last, `more cloud, less sun: ${clouds}`); last = shade; }
});

test('the deck that rain closes takes all of it, whatever the clouds were', () => {
  for (const clouds of [0, .5, 1]) for (const t of [0, 700, 5000]) {
    assert.ok(cloudDensity(sunDirection(12), clouds, .6, t) > .999);
    assert.deepEqual(lightUnder(cloudBefore(sunDirection(12), clouds, .6, t), cloudAcross(clouds, .6, t)), { grey: 1, shade: 1 });
  }
});

test('a lone cloud before the sun takes half; under a covered sky a gap gives no full sun', () => {
  assert.equal(lightUnder(0, .1).shade, 0); assert.equal(lightUnder(1, .1).shade, .5); assert.equal(lightUnder(1, .1).grey, 0);
  assert.ok(lightUnder(0, .8).shade > .8);
});

test('light comes and goes gradually as the clouds drift', () => {
  let last = null;
  for (let t = 0; t < 1200; t += .1) { const before = cloudBefore(sunDirection(9 + t / 60), .55, 0, t); assert.ok(last === null || Math.abs(before - last) < .06, `jumps at ${t}: ${last} to ${before}`); last = before; }
});

test('the sky draws the very clouds this reads', async () => {
  // The two are kept the same by hand: a change to the shader's sums fails here until both have it.
  const sky = await readFile(new URL('../sky.mjs', import.meta.url), 'utf8');
  for (const line of ['vec2 p=ray.xz/(up+.12)*.11+vec2(.0018,.0011)*uTime;', 'p+=warp*.045;', 'vec2 q=p*.055+vec2(-.0003,.0002)*uTime;', 'float n=mix(fbm(p),fbm(p*.45+vec2(.19,.83)),big);', 'float deck=smoothstep(.12,.45,uCover);',
    'float amount=clamp(max(uClouds,uCover)+(gather-.5)*.55*(1.0-deck),0.0,1.0);', 'float lo=mix(.74,.2,amount), edge=mix(.07,.24,wisp)+.08*(1.0-amount);', 'float density=smoothstep(lo,lo+edge,n)*mix(1.0,.42,wisp*(1.0-deck));', 'density=mix(density*smoothstep(.0,.14,y),1.0,deck*smoothstep(-.02,.02,y));']) assert.ok(sky.includes(line), `sky.mjs no longer has: ${line}`);
});
