# Performance verification

## Car and terrain frame alignment

`scripts/audit-frame-alignment.mjs` checks the actual renderer after each frame, using a test-only response injection. Three 20-second drives cover the seed-3 road, a seed-100003 turn into the desert, and the seed-3 water approach. On Apple M2 / Chrome ANGLE Metal at 960×600, the corrected build checked 3,602 rendered frames and 33 chunk crossings. No missing ground, shifting terrain transforms, backwards pose time, stale camera view matrices, terrain-detail-center mismatch or water-clock mismatch was detected. The car's world-space pivot matched its interpolated pose within floating-point precision. Raycast terrain heights agreed with physics sampling to less than 0.002 mm. The normal interpolation delay remained below one 120 Hz physics tick (8.33 ms).

The audit did find a spatial mismatch before the correction: linear interpolation of supported endpoint heights did not follow the actual terrain between those endpoints. The largest measured difference was 6.6 mm on the road, 5.2 mm on the desert turn and 20.4 mm on the water route's grounded portions. Grounded car presentation now samples support at the interpolated horizontal position and heading, retaining its ground clearance. In the repeat audit, the measured support-height error was zero in all three routes. Airborne, launch/landing and transformation intervals preserve their existing interpolation, and no physics state is modified by rendering.

These measurements establish pose/terrain alignment for the sampled routes, not the absence of every visible jitter or GPU/compositor stall. The probe adds raycasting and diagnostic work, so use the separate frame-timing harness for performance measurements. Unit regressions also cover synthetic ridges/valleys, the previously failing desert path, preserved flight/transformation interpolation, clearance and world resets.

## The Canyons, and finer distant land

Two changes made together: the Canyons, and distant land drawn from points 8 m apart instead of 24 (the horizon 24 instead of 48), so that mountains and cliffs keep their shape as they come nearer. Apple M2, headless Chromium with ANGLE Metal, High, 2448×1530; 11 s along the roads at 40 m/s, then 5 s turning on the spot:

| | Late frames | Draw calls / triangles | GPU time a frame, mean / p95 (ms) | Load (s) |
| --- | ---: | ---: | ---: | ---: |
| Woods, seed 11, before (79b8dbe) | 0 of 660 | 367 / 845,000 | 11.6 / 13.6 | 4.5 |
| Woods, seed 11, after | 0 of 660 | 368 / 1,025,000 | 12.0 / 13.6 | 5.1 |
| Canyons, seed 11 | 0 of 660 | 389 / 862,000 | 12.0 / 13.9 | 5.5 |
| Canyons, seed 42 | 0 of 660 | 337 / 732,000 | 11.3 / 14.0 | 5.7 |

- **Arches and towers** are built in the terrain workers, one mesh a tile: 1,000–6,400 triangles each up close and 230–1,200 far off. The two change over at 300–360 m, as the other landmarks do.
- **The rock's colours** come from one 512-texel strip read by height, shared by the ground, the arches and their far models.
- **The land costs more to work out:** about 1.3 µs a point in and around the Canyons against 0.5 µs for the same points before, all of it in the workers and the road planning.

## No more slow frames in between

The average frame was fine; a few were far slower, up to a 50 ms freeze. What they were doing, and what changed:

- **Roads and rivers ahead.** Working them out was sliced, but some steps still built whole roads on the spot (a mountain track beside a junction whose roads weren't ready, or a sea's rivers met while routing). Every step now waits for what it needs and builds that in slices too. Each call resumes where the last one stopped and always gets at least one step further, so a slow phone can't get stuck.
- **Distant landmarks.** Their sites and ground are found a cell at a time, once the roads there are ready, and the stand-ins are built in smaller steps.
- **The minimap** keeps the squares of land it already has and reads only those that come into view.
- **Jobs no longer pile up.** Installing new land, the roads ahead and freeing the land behind share 2.5 ms a frame. Crossing into a new chunk, the minimap and the HUD each get a frame of their own, and none of them takes one that redraws the distant shadows.
- **Things that never move** (land, props, landmarks) are left out of three.js's round of working out where everything stands.
- **The start of a drive.** Every car shares one baked reflection of its surroundings: the next car's, baked in the background, held up a drive just begun by 30–60 ms. The shaders for rivers, bridges, rain, snow, sand and each kind of shadow are now first drawn while loading.

Apple M2, headless Chromium with ANGLE Metal, High, 2448×1530, FPS meter on, 20 s along the roads at 301 km/h, old and new builds in turn. CPU time per frame, milliseconds:

| | Before (58a0b55) p95 / p99 / max | After p95 / p99 / max |
| --- | ---: | ---: |
| Seed 3, median of three drives | 5.9 / 7.0 / 10.0 | 4.9 / 5.6 / 6.4 |
| Seed 11 | 6.2 / 7.2 / 9.3 | 4.9 / 5.7 / 6.5 |
| Seed 100003 | 6.2 / 8.5 / 17.2 | 5.1 / 6.4 / 10.1 |

(Seed 100003's freeze, 50 ms in the first recording, comes and goes with timing: replayed offline, that call took 35 ms before and none takes over 1.6 ms after.) Both builds kept to the screen's 60 frames a second in these drives, apart from that freeze and one drive of the new build with five late frames within a third of a second, when every part of the frame ran two to three times slower at once (most likely other programs; three more drives there had none). GPU time did not change: its p95 and p99 are the same driving as parked.

The roads, rivers and ground of four seeds are identical to before, and the pictures match to within 1 in 255 (day, dusk, snow, synthwave and an emulated phone, by the method below). The minimap's squares now stay put on the land as you drive over it, instead of being drawn afresh around the car.

## Less GPU work per frame, and a shorter load

Four changes that leave the picture as it was:

- The road part of the ground shader works out the verge's noise only where a verge can show and the tarmac's only where there is tarmac (puddles only when wet, slush only on snow), and no surface is shaded for the two suns that only carry shadow maps, nor for the headlight outside its beam.
- With motion blur off, computers draw straight to an antialiased screen, as phones do, instead of into the blur's target and across. The shader warm-up draws the same way, and the blur's full-size targets are given back until it is turned on.
- A chunk's prop meshes are skipped once every prop in them is past its swap distance, unless the widest shadow map can still see them.
- While a world loads, the near-chunk worker takes far and horizon tiles once its own chunks are done; it used to sit idle for the last 2.5 s.

Apple M2, headless Chromium with ANGLE Metal, milliseconds per frame with the GPU kept busy (bursts of nine frames, median of 4–6 rounds, old and new builds in turn), parked at the start:

| Scene | Before (a84ec03) | After |
| --- | ---: | ---: |
| High, 2448×1530, seed 3 | 12.9 | 9.9 |
| High, 2448×1530, seed 100003 | 12.9 | 10.5 |
| Medium, emulated phone, 1139×526, seed 3 | 5.9 | 5.1 |
| Low, emulated phone, 844×390, seed 3 | 3.5 | 2.9 |
| Prop meshes drawn, seed 3 (of 569) | 569 | 254 |

Time until "Start exploring" fell by 0.35–0.8 s of about 4.9 s in three paired loads of seed 3, and by 0.1 s of 5.9 s in one of seed 100003. CPU time per frame did not change (3.6 ms mean while driving).

The pictures were compared by stepping both builds through the same drive with a fixed clock and fixed random numbers: by day, at sunrise, at sunset, at night, in rain, a snowstorm and synthwave, on Low, with the blur on, and on an emulated phone, no colour value differed by more than 1 in 255; in 16-bit mode a few pixels differed by up to 9.

## Map-wide streaming after the amphibious update

The lake update generated water meshes on the animation thread whenever new lakes entered the 1 km streaming radius, including during dry road driving with those lakes off-screen. Each chunk crossing also rebuilt the index buffers of every retained coarse terrain tile. Lake generation now runs in the existing world worker and transfers its typed arrays directly into the render geometry. Coarse tiles cache their 16-bit fine-chunk coverage and only replace indices when that coverage changes. Empty wake buffers no longer upload every dry frame.

On an Apple M2, installed Chrome using ANGLE Metal, seed 3, 960×600 at DPR 1, a 20-second W-key road drive crossed 13 chunk boundaries and covered 1,264.55 m in both runs. Baseline: `949e599`, with diagnostic timing scopes added but no behavior changes. Values below are main-thread CPU measurements; `frameCPU` includes simulation and rendering submission, not GPU execution or browser compositing.

| Work | Before | After |
| --- | ---: | ---: |
| Lake synchronization, maximum | 12.9 ms | 0.6 ms |
| Chunk-crossing synchronization, maximum | 16.0 ms | 3.0 ms |
| Whole animation callback, maximum | 19.6 ms | 9.5 ms |
| Whole animation callback, p99 | 6.5 ms | 4.9 ms |
| Whole animation callback, mean | 2.41 ms | 2.45 ms |
| Installing a transferred lake, maximum | — | 0.2 ms |

This establishes smaller CPU spikes, not higher average FPS. Both road runs reported 16.67 ms mean animation intervals and a 16.8 ms maximum. A separate 1280×720, DPR 2 road comparison also reported those intervals in both builds; the game retains its existing 1.7 desktop render-scale cap. A water-entry run completed without dropped animation intervals after the change, but an isolated baseline entry stall was not consistently reproducible and is not claimed as fixed. Headless animation timestamps do not prove that every frame reaches a physical display smoothly, and these samples do not cover every device or route.

Repeat with the development server running:

```sh
PROFILE_GPU=1 PW_CHANNEL=chrome node scripts/profile-frame-timing.mjs output/timing/drive.json
PROFILE_GPU=1 PW_CHANNEL=chrome PROFILE_BASELINE_REF=949e599 node scripts/profile-frame-timing.mjs output/timing/baseline.json
PROFILE_GPU=1 PW_CHANNEL=chrome PROFILE_WIDTH=1280 PROFILE_HEIGHT=720 PROFILE_DPR=2 node scripts/profile-frame-timing.mjs output/timing/retina.json
PROFILE_GPU=1 PW_CHANNEL=chrome PROFILE_MODE=water node scripts/profile-frame-timing.mjs output/timing/water.json
```

The harness defaults to 20 seconds after a 1.5-second warm-up and records the actual renderer. Without `PROFILE_GPU=1`, it uses SwiftShader. The baseline option intercepts the saved revision's game, water, streaming-layout and worker modules without changing the checkout; it inserts missing timing scopes into that response and uses the current profiler. `PROFILE_SECONDS` controls the drive duration. Results are diagnostic samples rather than pass/fail FPS thresholds.

Regression checks require zero terrain sampling during lake requests/installation, transferred-buffer ownership, rejection of obsolete lake results, correct disposal, unchanged water geometry and coarse coverage, and no empty wake-buffer updates. All 60 unit tests and 15 browser checks passed, including ordinary land streaming, parked scenery, collisions, mobile controls, world resets and reversible boat transformation. A direct comparison of all six initial lake meshes also found identical vertex, depth, UV and index bytes before and after extraction into the worker.

## Earlier terrain and scenery optimizations

Measurements taken on the development Mac with Playwright 1.58.2 and installed Chrome, a 1280×720 viewport, seed 1, and SwiftShader software rendering. Run `npm run dev`, then `PW_CHANNEL=chrome npm run profile` to repeat. Timings are CPU timings, not GPU timings.

| Work | Before | After |
| --- | ---: | ---: |
| Car mesh count | 137 | 31 |
| Worst-case recovery prop-generation calls | 1,413 | 16 |
| Minimap height requests per update | 960 | 480 |
| Main-thread chunk construction, mean | 2.76 ms | 0.93 ms |
| Main-thread chunk construction, sampled maximum | 8.1 ms | 3.8 ms |
| Whole-horizon rebuild on a chunk crossing | 21.87 ms average, 55.3 ms maximum | Removed; reusable worker-generated tiles |
| Worker job construction, mean | — | 4.45 ms |
| Main-thread streamed result installation, p95 | — | 2.8 ms |

The old initial terrain/prop generation also measured 262 ms on Node, plus 91 ms for the initial horizon, excluding graphics and DOM work. Those synchronous generation operations now run in a module worker.

The browser drive uses wall-clock key holds, so a slower renderer advances the simulation a different distance. The final total-scene draw counts and FPS therefore are not an apples-to-apples benchmark. The sampled minimap time was 1.11 ms before and 1.62 ms afterward; the redundant work was removed, but this run does not establish a timing win for it. Software rasterization dominated full-frame times and did not show an overall FPS gain. No GPU FPS improvement is claimed from this run.

The regression suite asserts the structural improvements independently of timing: recovery generates each chunk only once; worker-generated terrain keeps exact collision triangles and matching boundaries; far tiles exclude only installed near chunks; resources remain bounded; parked scenery stays stable; keyboard/touch controls, recovery, and repeated world resets work. Main-thread installation uses a 4 ms budget checked between jobs, so an individual job can exceed it on a slow device.
