import test from 'node:test';
import assert from 'node:assert/strict';
import { createRise } from '../rise.mjs';

const tower = { x: 200, y: 12, z: -90 }, height = 800, scale = .145;
const from = { x: 178, y: 18, z: -118, heading: 2.4, pitch: .22, roll: .05, fov: 58 };
const near = (a, b, within, what) => assert.ok(Math.abs(a - b) <= within, `${what}: ${a}, not ${b}`);

test('the climb starts exactly from the camera as it was', () => {
  const shot = createRise({ from, tower, height, scale }).at(0);
  for (const key of ['x', 'y', 'z', 'pitch', 'roll', 'fov']) near(shot[key], from[key], 1e-9, key);
  near(Math.sin(shot.heading), Math.sin(from.heading), 1e-9, 'heading'); near(Math.cos(shot.heading), Math.cos(from.heading), 1e-9, 'heading');
  assert.equal(shot.spread, 0); assert.equal(shot.clear, 0);
});

test('it ends straight above the tower, north up, at the map’s own scale', () => {
  const shot = createRise({ from, tower, height, scale }).at(1);
  near(shot.scale, scale, 1e-9, 'scale'); near(shot.heading, 0, 1e-9, 'heading'); near(shot.roll, 0, 1e-9, 'roll');
  near(shot.pitch, Math.PI / 2, .02, 'pitch');
  // What the middle of the view looks at is the tower's foot.
  near(shot.x + Math.sin(shot.heading) * Math.cos(shot.pitch) * shot.distance, tower.x, 1e-6, 'x');
  near(shot.y - Math.sin(shot.pitch) * shot.distance, tower.y, 1e-6, 'y');
  near(shot.z + Math.cos(shot.heading) * Math.cos(shot.pitch) * shot.distance, tower.z, 1e-6, 'z');
  assert.equal(shot.spread, 1);
});

test('it only ever climbs, and the map spreads only once the view is straight down', () => {
  for (const heading of [-3, -1.2, 0, 1.9, 3.1]) {
    const path = createRise({ from: { ...from, heading }, tower, height, scale });
    let last = path.at(0);
    for (let i = 1; i <= 200; i++) {
      const shot = path.at(i / 200);
      assert.ok(shot.y >= last.y - 1e-9 && shot.distance >= last.distance && shot.scale <= last.scale && shot.spread >= last.spread, `step ${i} from ${heading}`);
      assert.ok(Math.abs(shot.heading) <= Math.abs(last.heading) + 1e-9, 'it turns the short way');
      if (shot.spread > 0) { near(shot.pitch, Math.PI / 2, .02, 'pitch'); near(shot.heading, 0, .06, 'heading'); }
      last = shot;
    }
  }
});
