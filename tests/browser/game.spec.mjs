import { PNG } from 'pngjs';
import { test, expect, offline, picture, softwareRendering, within } from './harness.mjs';
import { PROP_TYPES } from '../../prop-types.mjs';
import { PALM_FILES, SYNTH_PROP_FILES } from '../../nature-models.mjs';

// The order matters for speed only: tests that can share an open game stand
// together, those that need the car where its world put it first (harness.mjs).
// Two tests whose steps are shorter than a slow frame (the Roadster's air
// brake, the plane's control inputs) are skipped under software rendering and
// run on a real GPU; their physics is covered by the unit tests either way.

test('missing scenery keeps the start button disabled and displays a load error', async ({ page }) => {
  await offline(page);
  await page.route('**/field-props/nature/pine-alpine.glb*', route => route.abort());
  await page.goto('/?seed=3&test=browser');
  await expect(page.locator('#loadError')).toBeVisible({ timeout: within(15000) });
  await expect(page.getByRole('button', { name: 'Unable to load scenery', exact: true })).toBeDisabled();
});

test('a missing car asset gives a visible error and prevents starting without a vehicle', async ({ page }) => {
  await offline(page);
  await page.route('**/atlas-amphibious.glb*', route => route.abort());
  await page.goto('/?seed=3&test=browser');
  await expect(page.locator('#loadError')).toBeVisible({ timeout: within(15000) });
  await expect(page.getByRole('button', { name: 'Unable to load the car', exact: true })).toBeDisabled();
});

test('break sound playback produces audio and a muted output is silent', async ({ page }) => {
  // An empty page from the game's server is enough to load the module.
  await page.route('**/blank', route => route.fulfill({ contentType: 'text/html', body: '<!doctype html><title>Break sounds</title>' }));
  await page.goto('/blank');
  const result = await page.evaluate(async () => {
    const { createBreakAudio } = await import('/break-audio.mjs?v=grass-1');
    async function render(muted) {
      const context = new OfflineAudioContext(1, 44100, 44100), master = context.createGain();
      master.gain.value = muted ? 0 : 1; master.connect(context.destination);
      const effects = createBreakAudio(context, master, 2);
      for (const type of ['tree', 'rock', 'cactus', 'boulder']) effects.play(type, 40);
      const active = effects.active, rendered = await context.startRendering(), samples = rendered.getChannelData(0);
      return { active, rms: Math.sqrt(samples.reduce((sum, x) => sum + x * x, 0) / samples.length), ended: effects.active };
    }
    return { audible: await render(false), muted: await render(true) };
  });
  expect(result.audible.active).toBe(2); expect(result.audible.rms).toBeGreaterThan(.01);
  expect(result.audible.ended).toBe(0); expect(result.muted.rms).toBe(0);
});

test('worker loading, actual WebGL rendering, and stationary scenery stay stable', async ({ openGame }, testInfo) => {
  const game = await openGame(), { page } = game;
  const state = await game.snapshot();
  expect(state.grass.tufts).toBeGreaterThan(0); expect(state.grass.meshes).toBeLessThanOrEqual(9);
  expect(state.grass.triangles).toBeLessThanOrEqual(175000); // High: 15-triangle tufts within 78 m
  expect(state.loading).toBe(false); expect(state.farTiles).toBe(81);
  expect(state.natureAsset.ready).toBe(true); expect(state.natureAsset.error).toBeNull();
  // Every model in the nature library: each type's in prop-types.mjs (the cherry's under its own name), the palms and synthwave's props.
  const everyday = Object.values(PROP_TYPES).flatMap(({ models }) => models.map(({ name }) => name === 'Sakura_Blossom' ? 'Sakura_Realistic' : name));
  const neon = [...PALM_FILES, ...SYNTH_PROP_FILES].map(([, name]) => name).filter(name => !name.endsWith('_Far'));
  // And the forests' plants again in neon, for synthwave: copies of everyday models. (The unit tests check that the great trees, logs, stumps and ferns each have one.)
  const loaded = state.natureAsset.assets.map(({ name }) => name).sort(), copies = everyday.map(name => `${name}_Neon`).filter(name => loaded.includes(name));
  expect(copies.length).toBeGreaterThan(0);
  expect(loaded).toEqual([...everyday, ...neon, ...copies].sort());
  expect(state.natureAsset.instances.tree).toBeGreaterThan(10); expect(state.natureAsset.instances.rock).toBeGreaterThan(0);
  expect(state.metrics.workerBuild.count).toBeGreaterThanOrEqual(162);
  // The car, including 32 submarine meshes. Stowed parts stay hidden so driving keeps its draw budget.
  expect(state.carAsset.ready).toBe(true); expect(state.carAsset.error).toBeNull();
  expect(state.carAsset.triangles).toBeLessThan(75000); expect(state.carMeshes).toBeLessThanOrEqual(110 + 32);
  expect(state.carDraws).toBeLessThanOrEqual(72);
  await page.getByRole('button', { name: 'Start exploring', exact: true }).click();
  // The menu camera is already settled. Wait for gameplay to render before
  // checking convergence, otherwise a slow GPU can pass on that stale state.
  await game.pace(6);
  await game.until('the camera settles behind the car', s => s.metrics.frame?.count > 1 && s.cameraError < 1e-7, { timeout: 20000 });
  await game.pace(1);
  // Pause the simulation clock so the new water ripples are stationary too.
  await page.keyboard.press('Escape');
  // Wait for the pause menu's fade to finish: only the scene should differ.
  await page.waitForFunction(() => document.querySelector('#menu').getAnimations().length === 0);
  // The exact pixels may differ across GPUs; within one settled session they must not flicker.
  const drawnAgain = async () => { const { metrics } = await game.snapshot(); await game.until('the paused scene is drawn again', (s, before) => s.metrics.renderCPU.count >= before + 2, { given: metrics.renderCPU.count }); };
  await drawnAgain(); const first = await page.locator('#game canvas').screenshot();
  await drawnAgain(); const second = await page.locator('#game canvas').screenshot();
  await testInfo.attach('stationary-before', { body: first, contentType: 'image/png' });
  await testInfo.attach('stationary-after', { body: second, contentType: 'image/png' });
  const a = PNG.sync.read(first), b = PNG.sync.read(second);
  let changed = 0;
  for (let i = 0; i < a.data.length; i += 4) if (Math.max(...[0, 1, 2].map(channel => Math.abs(a.data[i + channel] - b.data[i + channel]))) > 8) changed++;
  expect(changed / (a.width * a.height), 'stationary scenery should not disappear between frames').toBeLessThan(.0005);
  expect((await game.snapshot()).draws).toBeGreaterThan(0);
  expect(game.errors).toEqual([]);
});

test('driving across chunks streams the world ahead and keeps the render pose close', async ({ openGame }) => {
  const game = await openGame({ atStart: true }), { page } = game;
  await game.start(); await game.pace(4);
  await page.keyboard.down('KeyW');
  const moving = await game.until('430 m are driven', s => s.vehicle.distance > 430, { timeout: 45000 });
  await page.keyboard.up('KeyW');
  expect(moving.grass.meshes).toBeLessThanOrEqual(9);
  const renderLag = Math.hypot(moving.vehicle.x - moving.renderPose.x, moving.vehicle.z - moving.renderPose.z);
  expect(renderLag).toBeGreaterThan(0); expect(renderLag).toBeLessThan(1);
  expect(game.errors).toEqual([]);
});

test('Blender vehicle steers, spins its wheels and switches its lamps', async ({ openGame }) => {
  const game = await openGame(), { page } = game;
  await game.start();
  await page.keyboard.press('KeyL');
  await game.until('the headlights come on', s => s.carAsset.headlights === 2);
  await page.keyboard.press('KeyR'); // at rest
  const { carAsset: still } = await game.snapshot();
  await page.keyboard.down('KeyW'); await page.keyboard.down('KeyA');
  const { carAsset: turning } = await game.until('the wheels turn', (s, spin) => Math.abs(s.carAsset.wheelSpin[0] - spin) > .2 && Math.abs(s.carAsset.wheelSteer[0]) > .01, { given: still.wheelSpin[0] });
  expect(turning.wheelSteer[1]).toBe(0); expect(turning.wheelSteer[3]).toBe(0);
  await page.keyboard.up('KeyA'); await page.keyboard.up('KeyW');
  await page.keyboard.down('KeyS');
  await game.until('the brake lights come on', s => s.carAsset.brakes === 2);
  await page.keyboard.up('KeyS'); await page.keyboard.press('KeyR');
  await picture(page, 'blender-car-in-game');
  await page.keyboard.press('KeyL');
  await game.until('the headlights go off', s => s.carAsset.headlights < 2);
  expect(game.errors).toEqual([]);
});

test('F unfolds the wings and folds them away again', async ({ openGame }) => {
  const game = await openGame(), { page } = game;
  await game.start(); await game.pace(3);
  await page.keyboard.press('KeyF');
  expect((await game.until('the wings show', s => s.flight.wingsVisible)).flight.mode).toBe(true);
  await expect(page.locator('#flyAction')).toHaveText('land');
  await page.keyboard.press('KeyF');
  expect((await game.until('the wings are stowed', s => !s.flight.wingsVisible)).flight.mode).toBe(false);
  await expect(page.locator('#flyAction')).toHaveText('fly');
  expect(game.errors).toEqual([]);
});

// N's next world, which the plane then takes off from: flat at the start, with woods and lakes in view.
const PLANE_WORLD = 100001;
test('keyboard jump, recovery, and new-world reset', async ({ openGame }) => {
  const game = await openGame(), { page } = game;
  await game.start(); await page.keyboard.press('KeyR'); await game.pace(2);
  const before = await game.snapshot();
  await page.keyboard.press('Space');
  await game.until('the car jumps', (s, jumps) => s.vehicle.jumps === jumps + 1, { given: before.vehicle.jumps });
  await game.until('it lands', s => s.vehicle.grounded);
  await page.keyboard.down('KeyW');
  await game.until('it drives 20 m', (s, from) => s.vehicle.distance > from + 20, { given: before.vehicle.distance, timeout: 30000 });
  await page.keyboard.up('KeyW'); await page.keyboard.press('KeyR');
  const recovered = await game.snapshot();
  expect(Math.abs(recovered.vehicle.speed)).toBeLessThan(.01);
  expect(Math.hypot(recovered.target[0] - recovered.vehicle.x, recovered.target[2] - recovered.vehicle.z)).toBeLessThan(8);
  await game.nextWorld(PLANE_WORLD);
  await page.keyboard.press('KeyN');
  const fresh = await game.until('the new world loads', (s, last) => s.generation === last + 1 && !s.loading, { given: before.generation, timeout: 60000 });
  expect(new URL(page.url()).searchParams.get('seed')).toBe(String(PLANE_WORLD));
  expect(fresh.vehicle.distance).toBe(0); expect(fresh.accumulator).toBeLessThan(1 / 120);
  expect(Math.hypot(fresh.target[0], fresh.target[2])).toBeLessThan(8);
  // The old world's work is cancelled; the new one may keep its usual three jobs in flight.
  expect(fresh.chunks).toBeLessThanOrEqual(121); expect(fresh.stalePending).toBe(0); expect(fresh.pending).toBeLessThanOrEqual(3);
  expect(game.errors).toEqual([]);
});

test('the plane takes off, climbs, flies on three axes, and lands', async ({ openGame }) => {
  test.skip(softwareRendering(), 'control inputs shorter than a slow frame need GPU frame rates');
  const game = await openGame({ seed: PLANE_WORLD, atStart: true }), { page } = game;
  const parked = await game.snapshot();
  await game.start(); await game.pace(4);
  await page.keyboard.down('KeyW'); await page.keyboard.press('KeyF');
  await game.until('the wings show', s => s.flight.wingsVisible);
  await expect(page.locator('#flyAction')).toHaveText('land');
  await game.until('it takes off', s => s.flight.flying, { timeout: 40000 });
  // Pitch up briefly: the nose then holds its climb angle.
  await game.pace(1);
  await page.keyboard.down('Space');
  await game.until('the nose comes up', s => s.vehicle.climb > .4);
  await page.keyboard.up('Space'); await game.pace(8);
  const climbing = await game.until('it climbs to 40 m', s => s.flight.altitude > 40, { timeout: 40000 });
  expect(climbing.flight.wingspan).toBeGreaterThan(6); expect(climbing.flight.progress).toBe(1);
  // The map is built for the view from the air: a horizon terrain tier,
  // distant forests and water, and fog that recedes as the plane climbs.
  expect(climbing.horizon.ultraTiles).toBe(49); expect(climbing.horizon.impostors).toBeGreaterThan(1000);
  expect(climbing.horizon.distantWater).toBeGreaterThan(0);
  const before = await game.until('the fog draws back', s => s.horizon.fogFar > 3500, { timeout: 40000 });
  // Three axes: Q/E yaw, A/D roll, and the arrows pitch.
  await game.pace(1);
  await page.keyboard.down('KeyQ');
  const yawed = await game.until('Q yaws', (s, heading) => Math.abs(s.vehicle.heading - heading) > .03, { given: before.vehicle.heading });
  await page.keyboard.up('KeyQ'); await page.keyboard.down('KeyD');
  await game.until('D rolls', s => s.vehicle.roll > .3);
  await page.keyboard.up('KeyD'); await page.keyboard.down('ArrowUp');
  await game.until('the up arrow pitches down', (s, climb) => s.vehicle.climb < climb - .05, { given: yawed.vehicle.climb });
  await page.keyboard.up('ArrowUp');
  await expect(page.locator('#gear')).toHaveText('A');
  await game.until('the propeller turns', (s, angle) => s.flight.propeller > angle, { given: climbing.flight.propeller });
  await picture(page, 'flying');
  await page.keyboard.up('KeyW'); await page.keyboard.press('KeyF'); await game.pace(8);
  const landed = await game.until('it lands and stows its wings', s => !s.flight.flying && !s.flight.wingsVisible, { timeout: 90000 });
  expect(landed.flight.mode).toBe(false); expect(landed.vehicle.flights).toBe(parked.vehicle.flights + 1);
  expect(landed.vehicle.flightDistance).toBeGreaterThan(200);
  expect(game.errors).toEqual([]);
});

test('trees fracture into visible sections, release bounded debris, and breaking audio respects mute', async ({ openGame }) => {
  const game = await openGame({ seed: 77, mode: 'tree-smash', atStart: true }), { page } = game;
  // The speaker button opens the sound panel; mute is in it.
  await page.getByRole('button', { name: 'Sound settings', exact: true }).click();
  await page.getByRole('button', { name: 'Unmute sound', exact: true }).click();
  await game.start();
  await page.keyboard.down('KeyW');
  const impact = await game.until('a tree falls', s => s.fallingTrees > 0, { timeout: 30000 });
  await page.keyboard.up('KeyW');
  expect(impact.fallingTrees).toBeLessThanOrEqual(8); expect(impact.hiddenProps).toBeGreaterThan(0);
  expect(impact.brokenProps).toBeGreaterThan(0);
  expect(impact.debris).toBeGreaterThan(0); expect(impact.debris).toBeLessThanOrEqual(192);
  expect(impact.sound.played).toBeGreaterThan(0); expect(impact.sound.masterGain).toBe(1);
  // The music started with the unmute, and the effects bus is at full volume while driving.
  expect(impact.sound.music.started).toBeGreaterThan(0); expect(impact.sound.music.track).toBeTruthy();
  await game.until('the effects are at full volume', s => Math.abs(s.sound.sfxGain - 1) < .005, { timeout: 2000 });
  await picture(page, 'fractured-tree');
  await page.getByRole('button', { name: 'Sound settings', exact: true }).click();
  await page.getByRole('button', { name: 'Mute sound', exact: true }).click();
  await game.pace(4);
  // AudioParam.value updates on the next audio render quantum, not at once.
  await game.until('the sound is off', s => s.sound.masterGain === 0, { timeout: 2000 });
  await game.until('the pieces are cleared away', s => s.fallingTrees === 0 && s.debris === 0, { timeout: 30000 });
  await game.until('the break sounds end', s => s.sound.active === 0, { timeout: 5000 });
  expect(game.errors).toEqual([]);
});

test('deep water transforms the Blender car, floats with a wake, and reverses on shore', async ({ openGame }) => {
  const game = await openGame({ mode: 'water', atStart: true }), { page } = game;
  const initial = await game.snapshot();
  expect(initial.vehicle.transform).toBe(0); expect(initial.water.lakes).toBeGreaterThan(0);
  await game.start(); await game.pace(3);
  await page.keyboard.down('KeyW');
  const unfolding = await game.until('the hull unfolds', s => s.vehicle.transform > .15, { timeout: 45000 });
  expect(unfolding.vehicle.transform).toBeLessThan(1);
  expect(unfolding.carAsset.hullSpan).toBeGreaterThan(initial.carAsset.hullSpan);
  await picture(page, 'blender-transforming');
  const boat = await game.until('it is a boat', s => s.vehicle.transform === 1, { timeout: 30000 });
  expect(boat.vehicle.floating).toBe(true); expect(boat.vehicle.airtime).toBe(0);
  expect(boat.water.wakes).toBeGreaterThan(0); expect(boat.water.wakes).toBeLessThanOrEqual(220);
  expect(boat.carAsset.hullSpan).toBeGreaterThan(initial.carAsset.hullSpan * 1.5);
  expect(boat.vehicle.y).toBeGreaterThan(boat.vehicle.waterLevel - .85);
  await expect(page.locator('#surfaceState')).toHaveText('BOAT MODE');
  await picture(page, 'blender-boat-on-lake');
  await game.pace(6);
  const shore = await game.until('it is a car again on the far shore', s => s.vehicle.transform === 0, { timeout: 90000 });
  await page.keyboard.up('KeyW');
  expect(shore.vehicle.boatMode).toBe(false); expect(shore.vehicle.boatDistance).toBeGreaterThan(100); // gently shelving shores
  expect(shore.carAsset.hullSpan).toBeCloseTo(initial.carAsset.hullSpan, 4);
  await picture(page, 'returned-to-car');
  expect(game.errors).toEqual([]);
});

test('the Roadster boosts, skims a lake and hovers on its thrusters, and swaps with the ATLAS', async ({ openGame }) => {
  test.skip(softwareRendering(), 'the air brake rises over a short stop, which a frame or two a second can miss');
  const game = await openGame({ mode: 'water', vehicle: 'roadster', atStart: true }), { page } = game;
  const initial = await game.snapshot();
  expect(initial.carAsset).toMatchObject({ ready: true, error: null, kind: 'roadster', name: 'Roadster Rocket', plumes: 0 });
  expect(initial.vehicle).toMatchObject({ kind: 'roadster', gas: 1, transform: 0 });
  await expect(page.locator('#vehicleRoadster')).toHaveAttribute('aria-pressed', 'true');
  await game.start();
  await expect(page.locator('#gasRow')).toBeVisible();
  await expect(page.locator('#flyAction')).toHaveText('hover');
  // E fires the four rear nozzles: plumes, a draining tank and the BOOST readout.
  await page.keyboard.down('KeyW'); await page.keyboard.down('KeyE');
  await game.until('the rear nozzles fire', s => s.carAsset.plumes >= 4);
  await expect(page.locator('#surfaceState')).toHaveText('BOOST');
  await picture(page, 'roadster-boost');
  await page.keyboard.up('KeyE');
  expect((await game.snapshot()).vehicle.gas).toBeLessThan(1);
  // Deep water: no boat, it rides on the thrusters just above the surface
  // (once down from any hop off the shore).
  const skimming = await game.until('it rides on the water', s => s.vehicle.overWater && s.vehicle.grounded, { timeout: 30000 });
  expect(skimming.vehicle).toMatchObject({ floating: false, boatMode: false, transform: 0 });
  expect(skimming.vehicle.y - skimming.vehicle.waterLevel).toBeCloseTo(.41, 1);
  expect(skimming.renderPose.y).toBeGreaterThan(skimming.vehicle.waterLevel);
  await game.until('it leaves a wake', s => s.water.wakes > 0);
  await expect(page.locator('#surfaceState')).toHaveText('SKIMMING THE WATER');
  await picture(page, 'roadster-skimming-lake');
  // Held F lifts it into a hover. (Off the throttle, or it could be across the lake before it comes down.)
  await page.keyboard.up('KeyW'); await page.keyboard.down('KeyF');
  await game.until('it hovers 2 m up', s => !s.vehicle.grounded && s.vehicle.lift > 0 && s.vehicle.y - s.vehicle.groundY > 2);
  await expect(page.locator('#surfaceState')).toHaveText('HOVERING ON THRUSTERS');
  await picture(page, 'roadster-hovering');
  await page.keyboard.up('KeyF');
  // Settings → Vehicle swaps in the ATLAS where it is: a boat, on the lake.
  await game.until('it comes down on the lake', s => s.vehicle.grounded && s.vehicle.overWater);
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'ATLAS', exact: true }).click();
  const atlas = await game.until('the ATLAS takes its place', s => s.carAsset.kind === 'atlas', { timeout: 30000 });
  expect(atlas.vehicle).toMatchObject({ kind: 'atlas', floating: true });
  expect(atlas.vehicle.distance).toBeGreaterThan(50);
  await expect(page.locator('#vehicleAtlas')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('#gasRow')).toBeHidden();
  // V switches back mid-drive, to the Roadster's red telemetry HUD.
  await page.getByRole('button', { name: 'Keep exploring', exact: true }).click();
  await expect(page.locator('#telemetry')).toBeHidden();
  await page.keyboard.press('KeyV');
  await game.until('the Roadster is back', s => s.carAsset.kind === 'roadster');
  await expect(page.locator('#telemetry')).toBeVisible();
  await expect(page.locator('#tmFan')).toHaveText('THRUSTER LIFT'); // still on the lake
  // Braking at speed stands the rear wing up as an air brake.
  await page.keyboard.down('KeyW'); await page.keyboard.down('KeyE');
  await game.until('it is at speed', s => s.vehicle.speed > 20);
  await page.keyboard.up('KeyE'); await page.keyboard.up('KeyW'); await page.keyboard.down('KeyS');
  await game.until('the wing stands up', s => s.carAsset.wingAngle > .5, { timeout: 5000 });
  await expect(page.locator('#tmWing')).toHaveText('AIR BRAKE');
  await page.keyboard.up('KeyS');
  // G switches the suction fans off and on.
  await page.keyboard.press('KeyG');
  await game.until('the fans stop', s => s.vehicle.fans === false);
  await expect(page.locator('#tmFan')).toHaveText(/OFF|THRUSTER LIFT/);
  await page.keyboard.press('KeyG');
  await game.until('the fans start', s => s.vehicle.fans === true);
  expect(game.errors).toEqual([]);
});

test('a lost graphics context pauses the drive, and it carries on once restored', async ({ openGame }) => {
  const game = await openGame({ mode: 'water', vehicle: 'roadster' }), { page } = game;
  const { vehicle: { distance: start } } = await game.snapshot();
  await game.start(); await game.pace(2);
  await page.keyboard.down('KeyW');
  await game.until('it drives 30 m', (s, from) => s.vehicle.distance > from + 30, { given: start });
  await page.evaluate(() => { window.__lost = document.querySelector('#game canvas').getContext('webgl2').getExtension('WEBGL_lose_context'); window.__lost.loseContext(); });
  await expect(page.locator('#menu')).not.toHaveClass(/closed/); // paused, as on any interruption
  await expect(page.locator('#toast')).toHaveText(/restoring/);
  await page.keyboard.up('KeyW');
  const stopped = (await game.snapshot()).vehicle;
  await page.getByRole('button', { name: 'Keep exploring', exact: true }).click(); // can't resume yet
  await expect(page.locator('#menu')).not.toHaveClass(/closed/);
  await page.evaluate(() => window.__lost.restoreContext());
  await expect(page.locator('#toast')).toHaveText(/restored/);
  // Same world, same place: the drive carries on, and the scene draws again.
  const restored = await game.snapshot();
  expect(restored.vehicle.distance).toBeCloseTo(stopped.distance, 6); expect(restored.vehicle.kind).toBe('roadster');
  await page.getByRole('button', { name: 'Keep exploring', exact: true }).click();
  await page.keyboard.down('KeyW');
  await game.until('it drives on, and is drawn', (s, from) => s.vehicle.distance > from + 20 && s.draws > 50, { given: stopped.distance });
  const shot = PNG.sync.read(await page.screenshot());
  let lit = 0; for (let i = 0; i < shot.data.length; i += 4 * 97) lit += shot.data[i] + shot.data[i + 1] + shot.data[i + 2] > 60 ? 1 : 0;
  expect(lit).toBeGreaterThan(shot.data.length / (4 * 97) * .8); // not a black screen
  await picture(page, 'after-context-restore');
  await page.keyboard.up('KeyW');
  expect(game.errors).toEqual([]);
});

test.describe('mobile Chrome controls', () => {
test('held upright, a phone asks to be turned sideways and will not drive', async ({ openGame }) => {
  const game = await openGame({ phone: true, upright: true }), { page } = game;
  const notice = page.getByRole('alert').filter({ hasText: 'Turn your phone sideways' });
  await expect(notice).toBeVisible();
  await page.locator('#startBtn').dispatchEvent('click'); // the notice covers the button
  await expect(page.locator('body')).not.toHaveClass(/driving/);
  await page.setViewportSize({ width: 844, height: 390 });
  await expect(notice).toBeHidden();
  // A click, not a tap: a tap goes fullscreen, and the test browser can't
  // resize a fullscreen window.
  await page.locator('#startBtn').dispatchEvent('click');
  await expect(page.locator('body')).toHaveClass(/driving/);
  // Turning it upright again pauses the drive.
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(notice).toBeVisible();
  await expect(page.locator('body')).not.toHaveClass(/driving/);
  await page.setViewportSize({ width: 844, height: 390 });
  expect(game.errors).toEqual([]);
});
test('graphics presets cycle, and the steering slider replaces the arrow buttons', async ({ openGame }) => {
  const game = await openGame({ phone: true }), { page } = game; // with the phone's own preset, also on the CPU
  await expect(page.locator('#qualityBtn')).toHaveText('Graphics: Medium');
  let state = await game.snapshot();
  const density = await page.evaluate(() => devicePixelRatio); // 2 on a phone's GPU
  expect(state.quality).toMatchObject({ preset: 'medium', pixelRatio: Math.min(density, 1.35), shadow: 1024, grassDensity: .2 });
  // Medium plains grass stays within its smaller range and draw budget.
  expect(state.grass.range).toBe(48); expect(state.grass.meshes).toBeGreaterThan(0);
  expect(state.grass.meshes).toBeLessThanOrEqual(4); expect(state.grass.tufts).toBeGreaterThan(0);
  expect(state.grass.triangles).toBeLessThanOrEqual(12000); // Medium: cheap 5-triangle tufts, near the old 9,600 cap
  await picture(page, 'mobile-grass');
  // Graphics is in the Settings sheet.
  await page.locator('#settingsBtn').tap();
  await page.locator('#qualityBtn').tap();
  await expect(page.locator('#qualityBtn')).toHaveText('Graphics: High');
  state = await game.snapshot();
  expect(state.quality).toMatchObject({ preset: 'high', pixelRatio: Math.min(density, 2), shadow: 2048, grassDensity: 1 });
  expect(state.grass.range).toBe(78);
  await page.locator('#qualityBtn').tap();
  await expect(page.locator('#qualityBtn')).toHaveText('Graphics: Auto · Medium');
  await page.locator('#startBtn').tap();
  // Speed arrows on the right with FLY beside the brake; Jump and Drift
  // just above the steering slider, which sits where the ← → buttons were.
  for (const name of ['Accelerate', 'Brake or reverse', 'Jump', 'Drift']) await expect(page.getByRole('button', { name, exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Steer left' })).toHaveCount(0);
  const slider = page.getByRole('slider', { name: 'Steering: slide left or right' });
  await expect(slider).toBeVisible();
  const track = await slider.boundingBox(), pedal = await page.getByRole('button', { name: 'Accelerate', exact: true }).boundingBox();
  expect(track.x).toBeLessThan(40); expect(track.y + track.height).toBeGreaterThan(330);
  const jumpBox = await page.getByRole('button', { name: 'Jump', exact: true }).boundingBox(), flyBox = await page.getByRole('button', { name: 'Fly', exact: true }).boundingBox(), brakeBox = await page.getByRole('button', { name: 'Brake or reverse', exact: true }).boundingBox();
  expect(jumpBox.y + jumpBox.height).toBeLessThanOrEqual(track.y + 1); expect(jumpBox.x).toBeLessThan(track.x + track.width); // above the slider
  expect(flyBox.x + flyBox.width).toBeLessThanOrEqual(brakeBox.x + 1); expect(Math.abs(flyBox.y + flyBox.height - brakeBox.y - brakeBox.height)).toBeLessThan(2); // left of the brake
  const steer = { x: track.x + track.width / 2, y: track.y + track.height / 2 }, gas = { x: pedal.x + pedal.width / 2, y: pedal.y + pedal.height / 2 };
  // Two real touch points: one thumb holds Accelerate, the other slides.
  const cdp = await page.context().newCDPSession(page);
  const touch = (type, points) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: points.map(([x, y], id) => ({ x, y, id })) });
  const { vehicle: { heading } } = await game.snapshot();
  await touch('touchStart', [[steer.x, steer.y], [gas.x, gas.y]]);
  await touch('touchMove', [[steer.x - 20, steer.y], [gas.x, gas.y]]);
  const { controls: { steer: partial } } = await game.until('the pedal and the slider answer', s => s.controls.throttle === 1 && s.controls.steer > 0);
  expect(partial).toBeGreaterThan(.4); expect(partial).toBeLessThan(.8);
  // Dragging far past the end gives full lock; returning gives the same
  // partial lock again, because the track never moves with the finger.
  await touch('touchMove', [[steer.x - 260, steer.y - 120], [gas.x, gas.y]]);
  await game.until('full lock', s => s.controls.steer === 1);
  await touch('touchMove', [[steer.x - 20, steer.y], [gas.x, gas.y]]);
  await game.until('the same partial lock', (s, partial) => Math.abs(s.controls.steer - partial) < 5e-6, { given: partial });
  await game.until('it drives and turns', (s, heading) => s.vehicle.speed > 4 && s.vehicle.heading > heading + .05, { given: heading, timeout: 30000 });
  await touch('touchEnd', []);
  await game.until('both let go', s => s.controls.steer === null && s.controls.throttle === 0);
  // FLY switches to the plane form: the slider becomes the flight ring, and
  // Jump and Drift give way to it.
  await page.getByRole('button', { name: 'Fly', exact: true }).tap();
  await game.until('flight mode', s => s.flight.mode);
  await expect(page.getByRole('slider', { name: /Flight control/ })).toBeVisible();
  await expect(page.getByRole('slider', { name: 'Steering: slide left or right' })).toBeHidden();
  for (const name of ['Jump', 'Drift']) await expect(page.getByRole('button', { name, exact: true })).toBeHidden();
  await page.getByRole('button', { name: 'Land', exact: true }).tap();
  await game.until('driving mode', s => !s.flight.mode);
  await expect(page.getByRole('slider', { name: 'Steering: slide left or right' })).toBeVisible();
  await expect(page.getByRole('slider', { name: /Flight control/ })).toBeHidden();
  expect(game.errors).toEqual([]);
});
test('tilt steering: turning the phone steers, and the slider steps aside', async ({ openGame }) => {
  const game = await openGame({ phone: true }), { page } = game;
  // Chrome asks for motion access too; a phone that allows it grants these.
  await page.context().grantPermissions(['accelerometer', 'gyroscope', 'magnetometer']);
  // Feed the phone's orientation as a real one would: turned like a wheel by
  // `wheel` degrees (clockwise positive), tilted back 40°, in the current screen rotation.
  const hold = wheel => page.evaluate(wheel => {
    clearInterval(window.__tilt);
    const send = () => {
      const r = Math.PI / 180, lean = 40 * r, s = (screen.orientation?.angle ?? 0) * r;
      const down = [Math.sin(wheel * r) * Math.cos(lean), -Math.cos(wheel * r) * Math.cos(lean), -Math.sin(lean)];
      const dx = down[0] * Math.cos(s) + down[1] * Math.sin(s), dy = -down[0] * Math.sin(s) + down[1] * Math.cos(s);
      let beta = Math.asin(-dy), gamma = Math.atan2(dx, -down[2]);
      if (gamma >= Math.PI / 2 || gamma < -Math.PI / 2) { beta = Math.PI - beta; gamma += gamma > 0 ? -Math.PI : Math.PI; }
      dispatchEvent(new DeviceOrientationEvent('deviceorientation', { alpha: 0, beta: beta / r, gamma: gamma / r }));
    };
    send(); window.__tilt = setInterval(send, 40);
  }, wheel);
  await hold(0); // before it is asked for: tilt turns itself off if no reading comes within 1.5 s
  await page.locator('#settingsBtn').tap(); await page.locator('#tiltBtn').tap();
  await expect(page.locator('#tiltBtn')).toHaveText('Tilt steering: On');
  await page.locator('#startBtn').click();
  await expect(page.locator('#steerSlider')).toBeHidden();
  await game.until('held level, tilt steers straight', s => s.controls.tiltActive && Math.abs(s.controls.steer) < .05);
  await hold(25);
  await game.until('turned right, it steers right', s => s.controls.steer < -.5);
  await hold(-25);
  await game.until('turned left, it steers left', s => s.controls.steer > .5);
  // Turned off, the slider is back and tilt steers nothing.
  await page.evaluate(() => clearInterval(window.__tilt));
  await page.locator('#pauseBtn').tap(); await page.locator('#settingsBtn').tap(); await page.locator('#tiltBtn').tap();
  await expect(page.locator('#tiltBtn')).toHaveText('Tilt steering: Off');
  await page.locator('#startBtn').click();
  await expect(page.locator('#steerSlider')).toBeVisible();
  expect((await game.snapshot()).controls).toMatchObject({ tilt: false, tiltActive: false });
  expect(game.errors).toEqual([]);
});

test('a second world request cancels old work and touch controls still jump', async ({ openGame }) => {
  const game = await openGame({ phone: true }), { page } = game;
  const { generation } = await game.snapshot();
  // These menu buttons remain available while background generation is active.
  await page.getByRole('button', { name: '↻ New world', exact: true }).click();
  await game.nextWorld(100003);
  await page.getByRole('button', { name: '↻ New world', exact: true }).click();
  const state = await game.until('the second new world loads', (s, last) => s.generation === last + 2 && !s.loading, { given: generation, timeout: 60000 });
  expect(new URL(page.url()).searchParams.get('seed')).toBe('100003');
  expect(state.streamError).toBe(null); expect(state.stalePending).toBe(0); expect(state.vehicle.distance).toBe(0);
  // A desert world: its cacti are drawn as instances of the Blender models.
  expect(state.natureAsset.instances.cactus).toBeGreaterThan(10); expect(state.natureAsset.instances.rock).toBeGreaterThan(0);
  await page.locator('#startBtn').click();
  const jump = page.getByRole('button', { name: 'Jump', exact: true });
  await expect(jump).toBeVisible(); await jump.tap();
  await game.until('the car jumps', s => s.vehicle.jumps === 1);
  expect(game.errors).toEqual([]);
});

});
