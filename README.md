# Endless Drive

**Play it: [project-magellan.pages.dev](https://project-magellan.pages.dev/)**

An endless, procedurally generated world to drive, sail and fly through: meadows, pine country, rainforests, groves of giant sequoias, deserts, red-rock canyons with natural arches, snowy ridges, the snowbound Frostlands, lakes, rivers, inland seas and deep oceans with coral reefs, with jump ramps, barrel-roll ramps, camps and lookout towers along the way. Your vehicle, the ATLAS, is an off-road 4×4 that sails as a boat, dives as a submarine and unfolds into a plane. Or take the Roadster, a low supercar with cold-gas thrusters that boosts, hovers and skims across lakes.

Every visit generates a new world. Add `?seed=123456` to a link to share or revisit the same one, or `?region=canyons` (or `rainforest`, `sequoia`, `desert`, `frost`, `peaks`, `woods`…) to start in one of its regions.

![The ATLAS cruising down a highway past a purple barrel-roll ramp on a hillside](docs/screenshots/hero-road.jpg)

<table>
  <tr>
    <td width="50%"><img src="docs/screenshots/boat.jpg" alt="The ATLAS as a boat, leaving a V-shaped wake across a lake toward a sandy shore"><br><sub><b>Boat mode.</b> Drive into deep water and the car becomes a boat.</sub></td>
    <td width="50%"><img src="docs/screenshots/flying.jpg" alt="The ATLAS flying as a plane high above pine-dotted meadows and a winding road"><br><sub><b>Flying.</b> Unfold the wings anywhere and take off.</sub></td>
  </tr>
  <tr>
    <td><img src="docs/screenshots/roadster-boost.jpg" alt="The white Roadster launching down a highway past an orange ramp, cold gas streaming from its rear thrusters"><br><sub><b>The Roadster.</b> A second car: its rear thrusters boost it to 97 km/h in 0.6 s.</sub></td>
    <td><img src="docs/screenshots/roadster-hover.jpg" alt="The Roadster hovering above a turquoise lake on jets of cold gas, turning toward the sandy shore"><br><sub><b>Hovering.</b> Hold F to hover; over water it skims on its jets.</sub></td>
  </tr>
  <tr>
    <td colspan="2"><img src="docs/screenshots/roadster-hud.jpg" alt="The Roadster cornering on a highway with its red-on-black HUD: pedal bars, a g-meter, wing, fan and thruster states, a thruster pressure gauge and a red-tinted map"><br><sub><b>Roadster HUD.</b> Red telemetry on black glass: pedals, a g-meter, the wing, fans and thrusters, and thruster pressure. Press V to swap cars mid-drive.</sub></td>
  </tr>
  <tr>
    <td><img src="docs/screenshots/sea.jpg" alt="Flying over sand dunes toward a turquoise inland sea ringed by mountains"><br><sub><b>Inland seas.</b> Lakes and seas stretch to the horizon from the air.</sub></td>
    <td><img src="docs/screenshots/bridge.jpg" alt="Driving onto a railed bridge over a river crossing a meadow"><br><sub><b>Rivers and bridges.</b> Rivers wind down to the seas, and roads bridge them.</sub></td>
  </tr>
  <tr>
    <td><img src="docs/screenshots/roundabout.jpg" alt="A two-lane highway arriving at a roundabout with a give-way sign"><br><sub><b>Road network.</b> Highways, country roads, junctions and roundabouts.</sub></td>
    <td><img src="docs/screenshots/dirt-track.jpg" alt="The car on a rutted dirt track through grassland and pines"><br><sub><b>Dirt tracks.</b> Roads through forests and mountains turn to dirt.</sub></td>
  </tr>
  <tr>
    <td><img src="docs/screenshots/ramp-jump.jpg" alt="The car airborne off an orange ramp beside a highway"><br><sub><b>Jump ramps.</b> Orange ramps launch you automatically.</sub></td>
    <td><img src="docs/screenshots/barrel-roll.jpg" alt="The car upside down mid barrel roll, just off a purple twisted ramp"><br><sub><b>Barrel rolls.</b> Purple ramps twist you into a roll.</sub></td>
  </tr>
  <tr>
    <td><img src="docs/screenshots/desert.jpg" alt="A road through sandy desert dotted with cacti, hazy mountains beyond"><br><sub><b>The Sandlands.</b> Deserts, pine woods, meadows and mountains.</sub></td>
    <td><img src="docs/screenshots/snow.jpg" alt="The car climbing a dirt track up a snowy mountainside as snow falls"><br><sub><b>The Peaks.</b> Snow falls on the high ground and settles on the tracks.</sub></td>
  </tr>
  <tr>
    <td><img src="docs/screenshots/sunset.jpg" alt="Driving at dusk under a pink sky, headlights on"><br><sub><b>Day and night.</b> The sun rises and sets, and dusk glows pink.</sub></td>
    <td><img src="docs/screenshots/night.jpg" alt="Driving at night by headlight under a dark blue sky"><br><sub><b>Night.</b> Drive by moonlight and headlights.</sub></td>
  </tr>
  <tr>
    <td colspan="2"><img src="docs/screenshots/rain.jpg" alt="Crossing a river bridge in heavy rain on a wet, reflective road under a grey sky"><br><sub><b>Weather.</b> Each region has its own climate: rain in the pines, snow on the peaks, sun in the desert. Rain leaves the roads wet and shiny.</sub></td>
  </tr>
</table>

- [Running it locally](#running-it-locally)
- [Controls](#controls)
- [What's in the world](#whats-in-the-world)
- [Settings](#settings)
- [Development](#development)
- [How it works](#how-it-works)

## Running it locally

There's no build step. Serve the folder over HTTP (opening `index.html` as a file won't work):

```sh
python3 -m http.server 8000 --bind 127.0.0.1
```

Then open [localhost:8000](http://localhost:8000). For development, `npm run dev` serves on port 8002 with caching disabled.

You need a browser with WebGL, WebAssembly and module workers. Everything else is bundled: Three.js 0.160.0 lives in `vendor/` with its license (and its copy of the meshoptimizer decoder, which unpacks the models), and the game runs without any external connection (Google Fonts are optional, with system font fallbacks).

## Controls

### Driving

| Key | Action |
| --- | --- |
| W / ↑ | Accelerate |
| S / ↓ | Brake, then reverse |
| A D / ← → | Steer |
| Space | Jump (stopped or moving) |
| Shift | Handbrake / drift |
| F | Unfold the wings to fly; press again to fold them and land. Roadster: hold to hover on the thrusters. Light Cycle: neon boost to 500 km/h (press) |
| E | Roadster: boost on the rear thrusters (hold) |
| Q E | Light Cycle: lean further left / right (it also leans by itself as it turns); leaning into a turn tightens it |
| ↓ ↑ | Light Cycle: lift and lower the front wheel (W/S drive it) |
| G | Dive or surface in the ATLAS. Roadster: suction fans on / off. Light Cycle: arm flight (it leaps into the air at 180 km/h and unfolds into a jet); press again to disarm, or in the air to fold and land |
| R | Recover onto nearby clear ground |
| C | Camera: chase, wide or bonnet |
| V | Switch vehicle where you are: the ATLAS, the Roadster and the Light Cycle (also the ⇄ button at the top right) |
| L | Headlights |
| M | Open and close the map (or click the minimap). In it: drag, arrows or WASD to move, scroll or + − to zoom, C back to your car |
| K | Mute / unmute |
| Esc / P | Pause / resume |
| N | New world |
| 1 / 2 / 3 / 4 | Jump to sunrise, noon, sunset or night (also **Time** in the menu) |

In the water the same keys drive the boat: W/S thrust, A/D steer, Shift slows down. You can't jump while floating. The Light Cycle never floats either: reach water and its neon boost fires, however little charge is left, and holds until the far shore while it rides across at up to 500 km/h. The Roadster never floats: over water it skims on its thrusters and drives as it does on land.

### Diving with ATLAS

Sail into open water at least 5 m deep and press **G** to dive. The hull seals before the descent. Use **W/S** for thrust and **A/D** to steer. Hold **Space** to rise or **Shift** to go deeper. Release both to hold depth. The longer you hold, the faster it goes, and it moves faster the deeper it is: about 13 seconds from the surface to 90 m. The dashboard shows your depth and how much room you have beneath the keel.

The headlights are dive lights underwater (**L**), and they matter: little daylight reaches below about 60 m.

Press **G** to surface and return to boat mode. In the shallows the ATLAS surfaces automatically. Pressing **F** underwater brings you up before unfolding the wings.

To try it, start with `?seed=3&test=ocean` (afloat over a reef), `?seed=3&test=abyss` (past the drop-off) or `?seed=3&test=boat` (a pond), or preview the animation under **View cars → ATLAS → Submarine**.

### Flying

Flight has two control schemes. Every visit starts on **full controls**; press **T** (or **SIMPLE** on touch) to switch for that visit.

The ATLAS and the Light Cycle both fly, with the same keys once they're in the air. They get there differently: the ATLAS unfolds its wings with **F** and takes off from a run; the Light Cycle is armed with **G** and leaps off the ground at 180 km/h, unfolding in the air. On the Light Cycle **F** stays the neon boost, which in the air is its afterburner, and **G** lands it.

| Key | Full controls | Simple controls |
| --- | --- | --- |
| W / S | Throttle / air brake | Throttle / air brake |
| ↑ / ↓ | Pitch, flight-stick style (↓ pulls the nose up) | Throttle |
| Space / Shift | Climb / dive (pitch) | Climb / dive, holding level when released |
| A / D, ← / → | Roll | Bank and turn; the wings level when released |
| Q / E | Yaw (rudder) | — |
| F (Light Cycle: G) | Fold the wings and fall to a landing as the car or the bike: the flight controls, engine and air brakes fade as they fold | Same |
| F (Light Cycle) | Afterburner: the neon boost's four-second charge, up to 500 km/h | Same |

### Touch

On phones and compact windows:

- **Steering slider** (lower left): slide to steer. The track stays put, and the knob stops at either end however far your finger travels.
- **↑ / ↓**: accelerate, and brake then reverse.
- **Light Cycle:** LIFT and LOWER fill the row over the steering slider, JUMP sits to its right, BOOST above ↑ and DRIFT above ↓. **FLY** arms its flight (it reads **ARMED** until the bike leaps); in the air it becomes **LAND**, LIFT and LOWER make way for the flight ring, and BOOST is the afterburner.
- **ATLAS** gains a **DIVE** button when afloat. Underwater, use **UP** and **DOWN** to change depth and **SURFACE** to return to the boat.
- **Jump** and **Drift** sit side by side just above the slider. **FLY** is just left of the brake; in the air it becomes **LAND**, with **SIMPLE** above it. In the Roadster it's **HOVER** (hold it), with **BOOST** and **FANS** (suction on / off) beside it.
- **Flight ring:** in the air the steering slider becomes a ring in the same spot. Drag the knob up to climb, down to dive, and sideways to roll (or turn, on simple controls). The ring stays put, the knob stops at its edge and re-centres when you let go, and ↑ / ↓ are the throttle.
- **Tilt steering** (menu → **Settings** → **Tilt steering**, off by default): turn the phone like a steering wheel to steer; full lock is about 35° of turn. The slider steps aside, and Jump and Drift stay put. In the air, turning rolls (or turns, on simple controls), and tilting the top toward you climbs and away dives, measured from how you held the phone when the wings came out. The ring still works and takes over while you touch it. iPhones ask once for motion access when you turn it on.
- **No minimap** on phones, so the controls have room (the HUD still points to the nearest ramp and lake). The map button at the top right opens the big map: drag to move it, pinch to zoom.
- **Fullscreen:** in landscape the game goes fullscreen on your next tap, and leaves it when you turn back to portrait. Safari on iPhone doesn't allow fullscreen for web pages, so on iPhone use Share → **Add to Home Screen**: the game then opens fullscreen like an app.
- **Sensitivity** (50–150%) is in the menu's Settings. It changes how quickly small slider, ring or tilt movements turn; full deflection is always full lock.

The game pauses when the window loses focus. If the browser drops the graphics (phones do when you switch apps), the drive pauses there and carries on from the pause menu once they're restored, with no reload. Sound is on from the start (it begins with your first click or tap, as browsers require); press K to mute, or the speaker button for music and effects volumes, and the game remembers. Trip records and settings are saved in your browser.

## What's in the world

**Terrain.** Open plains around the start, here nearly level and there rolling, give way to hill country and long mountain ranges that run any way across the land: sharp, rugged ridgelines with peaks around 350–400 m, crags on the upper slopes, and snow on the tops (THE PEAKS). Rock shows through on steep faces (granite in the ranges, broken into buttresses, slabs and blocks with dark clefts between them and rust stains; layered red sandstone in the desert), loose scree lies on the high slopes, and grass turns to alpine meadow above the treeline. Snow lies lower on shady slopes and slides off the steepest faces. Deserts (the Sandlands) are broad, winding regions with wind-shaped dunes on the flats and flat-topped mesas with cliff walls in the desert hills; try `?seed=100003` to start in one. Where they lie comes from a climate with two axes, hot to cold and wet to dry: sand and snow sit at opposite ends of the first, so temperate land always lies between them. The Frostlands are the broad cold regions, where snow lies right down to the valley floors: bluer in the hollows, thinner on sunny rises, with rock showing on the steepest faces. At their edges the snow breaks up into drifts that linger in the hollows and on shady faces. Every pine there is snow-covered, no grass grows, and the lakes are frozen; `?seed=77` starts in them, beside a frozen Mirror Lake.

**The Canyons.** Dry, temperate country between the desert and the woods is red rock, after Canyonlands, the Grand Canyon and Monument Valley: plateaus about 100 m high, cut by winding canyons with stepped walls, and, where the country opens out, mesas and buttes on a level valley floor. The beds of rock lie at the same heights everywhere, so the bands of colour on facing walls line up, and dark streaks of desert varnish run down the cliffs. Roads, most of them dirt, keep to the valleys and go round the walls. In places stand natural arches, after Arches National Park: slender free-standing ones, long thin ribbons, windows through thick fins, pairs, and wide ones that a road runs under. Spires and balanced rocks stand among them. All of them are solid, so drive or fly through the openings, not the stone. `?region=canyons` starts near some.

**The Rainforest.** Cool, wet country grows a temperate rainforest, after the Hoh and Quinault valleys on Washington's Olympic Peninsula and Oregon's Columbia Gorge. Sitka spruce, Douglas fir, western hemlock and red cedar stand 20 to 50 m tall and close over the road, with bigleaf maples hung with moss between them and vine maples and young hemlocks underneath. Sword ferns, sorrel and moss cover the floor. Fallen trunks lie along the slopes with seedlings growing on them, and mossy stumps, broken snags and boulders stand among the ferns. Mist hangs between the trees and thins out as you climb above them, and it rains more than half the time. The forest climbs the mountainsides and gives way to pines near the treeline.

**The Sequoia Groves.** Rarer, and never right beside where a new drive begins: groves after Sequoia National Park. Giant sequoias, 45 to 90 m tall on trunks about as wide as the road, stand well apart over young sequoias, white firs and sugar pines, on a floor of rust-brown needles with manzanita, bracken, lupines and granite boulders. Here and there a fallen giant lies right across a road with a way sawn through it, as Tunnel Log does in the park; drive through the middle, or smash through the rest of it above 94 km/h. The most ancient ones still standing have been hollowed out by old fires, and every vehicle fits through the trunk. `?region=sequoia` starts just up the road from a tunnel log. No car brings down any of the great trees in either forest.

**Roads.** Highways (two lanes each way, gentle, in long sweeping curves) link every third waypoint in a grid about 4 km across; country roads join the rest, and those running mostly through forest or mountains are dirt tracks (but the main roads through the rainforest and the sequoia groves, midway between the highways, are paved): narrower, unmarked, rutted and bumpy, slower than tarmac and looser than grass, and dusty. Dirt tracks also climb the mountains in hairpins to the high tops, some above the snow line. The network links waypoints about 1.4 km apart, each on the flattest open ground in its cell, and is routed over the land rather than straight across it: roads wind along valleys and around hills, keep clear of water, and never climb more than 11%; where they cross the mountains they climb in hairpin bends, wide enough that the bank between one leg and the next is a slope and not a wall. The land is cut and filled to each road's smooth profile, so it runs through cuttings over rises and on embankments across dips, and beside it the land slopes evenly back to the hills, with no ditches to get stuck in; where there would be no way through without a long detour or a deep cutting, there is no road. Junctions keep clear of rivers. Roads that leave a junction up the same valley share one level for as long as they run side by side, or one of them goes another way round. Where a road crosses a river it does so on a bridge (a concrete deck with railings and piers, about 3 m above the water), reached by long rounded approaches you can take at full speed, on banks that round off at the water's edge, and boats pass underneath. The first road runs north from the start.

**On the road.** Where roads meet, the straightest pair through the junction is the main road; side roads end in a stop line across their incoming lane, with a stop sign, and a fingerpost stands on one corner. Now and then a busy junction is a roundabout instead: a ring round a grass island (the fingerpost in the middle), with give-way lines and signs where each road joins it. Lanes lead off the roads at T junctions to the camps and lookouts, and in places a slipway runs down into a lake, so you can drive straight in and sail off. Corners are rounded, and the centre line ends before each junction. It is dashed, but a solid double line on tight bends and blind crests. The asphalt is darker where it's new and paler with age, with repair patches, worn paint, darker wheel tracks and gravel shoulders that fray into the grass; desert roads are sun-bleached with sand drifting over the edges, and in snow the verges turn white and slush gathers at the edges. Where snow lies on the land itself (the Frostlands and the peaks), it covers the road too: packed white, worn grey in the wheel tracks with the tarmac showing through here and there, and the paint buried. In the Frostlands the packed snow grips about a third less than tarmac, and the car picks up speed a little slower. Rain makes the roads dark and glossy, mirroring the sky and your headlights, with puddles in the dips; at night the lines and roadside reflectors shine back in the headlights. Guardrails line tight bends and high embankments, chevron boards mark the sharpest bends, and white marker posts line the verges. Guardrails are solid: they stop the car. Signs aren't: hit one and it folds over the way you were going, with a clang, and stays down.

**Ramps.** Orange ramps launch you automatically; Space is optional. Purple ramps twist and throw you into a left- or right-handed barrel roll. The start is open ground: the first orange ramp is about 150 m up the starting road and the first purple one about 450 m, beside it, the first pond (Mirror Lake) about 400 m out, and no other camp, lookout or ramp stands within 320 m. Every camp, lookout and ramp, and each first ramp's run-up, keeps clear of the roads (the network, the mountain tracks and the slipways into lakes, though a camp or lookout has a lane of its own) and of the water. The minimap shows orange and purple triangles for ramps, pale huts for camps and gold towers for lookouts you haven't been to, and the HUD points to the nearest ramp and tracks your airtime and best jump.

**Lookouts and the map.** Drive (or fly low) up to a lookout tower and the camera climbs from your car to straight above it, higher and higher, until the land itself turns into a map: shaded relief with the lakes, rivers, roads and landmarks within 2 km. The drive waits meanwhile; Space or a click hurries the climb, Esc skips it, and closing the map puts you back by the tower. From then on the minimap shows that relief wherever you have it, reaching three times as far as before, and **M** or a click on it opens the big map. Highways are black, country roads grey and dirt tracks pale yellow. Lookouts you haven't been to are gold, on the map and beyond its edge, and the line at the top says how far the nearest is, so there is always a next one to make for. Each world keeps its map until you explore another one (reload its link and the map is still there). With reduced motion set on your device the map opens without the climb.

**Water and the boat.** Small ponds, 20–27 m deep with a shallow shelf round the shore, sit on an 840 m grid (the first about 400 m from spawn), and inland seas 1–1.6 km across and 48–74 m deep sit on a sparse 4 km grid (the first is about 1 km from spawn). Oceans are far bigger (below). Each sea is fed by one to three rivers, 1–5 km long, that come down to it by the lowest ground, along valleys and canyon floors and round hills and mesas, widening from 5 m at the source to 26 m at the mouth; their ripples drift downstream, and most are deep enough to sail. Drive into water deeper than 0.9 m and the ATLAS becomes a boat over 2.4 seconds: the body splits onto planing hulls, the wheels fold away and water jets deploy. Drive back into water shallower than 0.4 m to return to wheels. The water has clear turquoise shallows, reflections of the real sky, sun glitter, shoreline foam, caustics on the lake bed, and boat wakes.

**Oceans.** 5 to 9 km across, on a 16 km grid; the nearest coast is 2–3 km from spawn. From the beach the bed shelves gently to about 25 m, then, some 500 m out, drops away to a floor 140–200 m down, with trenches past 220 m, a few seamounts that rise back toward the light, and up to six islands. Roads, ponds and inland seas keep clear of them, and some rivers run out into them.

**Under the water.** Each depth has its own life. The shelf carries coral reefs (staghorn, brain, table and finger corals, sea fans, sponges and anemones among boulders), with seagrass in the shallows, kelp standing up toward the surface (it loses its smaller blades gradually with distance, so nothing changes shape in front of you) and smaller patches of reef on the open sand. Coral and sponges cling to the drop-off, and below about 60 m, where the daylight gives out, plants and corals glow. Fish shoal over the reef, with rays and jellyfish in open water. Ponds have pondweed instead of kelp. Everything is placed from the seed. Sunlight falls in shafts and ripples over the bed, and the water turns from turquoise to blue to near black on the way down. The submarine's hull darkens with it: it reflects the water around it, and the sun's glint on it is gone by about 45 m, where the shafts of sunlight end.

**Submarine.** Over 2.2 seconds the side hulls tuck in, the two halves of the pressure hull close over the cabin, and the hydroplanes, pump jet and periscope deploy. Press G again at any point to reverse the animation. On ascent the hull stays sealed until it reaches the surface. A stream of rising bubbles replaces the surface wake underwater.

**Frozen lakes.** In the Frostlands every pond, lake and sea is frozen over (rivers keep running): polished blue-grey ice, clearer toward the shore, with snow drifts, pressure cracks, the sky mirrored at a glance and a hard glint of sun. The ice is solid ground, so the ATLAS drives across on its wheels instead of turning into a boat, and the Roadster drives on it rather than skimming. It is very slippery: the tyres put down a fifth of their drive and braking, side grip is a small fraction of tarmac's, so the car slides wide through any turn, and it barely slows when you lift off. The HUD names the lake with · ICE, reads ON THIN ICE, and the lake pointer says FROZEN LAKE · SLIPPERY.

**Flying.** Press F from the car, the boat, or mid-jump. Over 1.6 seconds the tapered wings telescope out of the doors (7.5 m span) and fold their winglets up, twin tail booms slide out of the rear corners and raise an H tail, and a propeller pushes out through the grille and unfolds its blades. On the ground or water the plane taxis and lifts off at about 115 km/h. A jump with the wings half out turns into a glide. It's a real physics model: lift, drag, stalls that shake the wing and drop it, wind and rough air, a ceiling near 650 m, and a top speed of about 340 km/h. Touch down below flying speed and you land as the car (or as the boat on deep water). Wingtips that touch the ground end the flight, and the wings smash trees and rocks they hit. See [Flight model](#flight-model) for the details.

**The Roadster.** Settings → **Vehicle** swaps the ATLAS for a second car where you are. It's an original low-poly study of the Rocket trim of Tesla's 2026 Roadster, with no badges, built to its published size: a 2.825 m wheelbase, 2 m wide and 1.1 m tall. Its handling comes from the published figures:

| | Claimed | In the game |
| --- | --- | --- |
| 0–60 mph on the tyres | under 1.6 s (Performance trim) | 1.59 s, then power-limited above about 125 km/h (1 MW, 1,700 kg) |
| 0–60 mph with the thrusters | under 0.59 s (Rocket trim) | 0.59 s, holding **E** |
| Top speed | over 230 mph (370 km/h) | 370 km/h on tarmac, about 250 on dirt and 160 on grass; boosting, up to 400 km/h (the 2017 claim of 250 mph) |
| Thrusters | 10 cold-gas nozzles: 4 at the rear, 4 at the corners, 2 on the flanks | The same layout: rear nozzles boost, corner nozzles lift, flank nozzles turn it in the air |
| Gas | 600 L at about 690 bar, 5–6 s of thrust | 5.5 s per group of nozzles; refills in 25 s of driving (a real fill takes hours) |

Its suction fans pull air from under the car on land: it climbs faces up to about 65° (the ATLAS slides back from 48°; past about 72° is a wall), corners about 70% harder, and keeps its wheels down over crests that throw the ATLAS into the air (ramps still launch it). Press **G** to switch the fans off (they start on): it then grips like any car, can't climb past about 45°, and flies off crests in big jumps. Brake or drift at speed and the rear wing swings up about 55° into an air brake, tripling its drag. Hold **F** to lift off: the corner jets climb to a 5 m hover and hold it, slow a fall from a big jump, and the flank jets turn the car on the spot. Deep water doesn't turn it into a boat: the jets hold it 0.4 m above the surface at no cost in gas, and it skims across like a hovercraft at up to about 160 km/h, leaving a wake. Each firing nozzle shows a plume of cold gas, raising vapour from the ground or water beneath. Its HUD turns red on black, with a thruster pressure gauge (10,000 psi full) under the speed and a telemetry panel above it: brake and accelerator, a g-meter, and what the wing, fans and thrusters are doing. The chase camera sits closer and lower than the ATLAS's, falls back with speed in the same proportion as the ATLAS's and the Light Cycle's (to about 17 m behind at 370 km/h, from 7 m at rest; the ATLAS's from 11 m to about 22 m at 300 km/h), and follows its turns more tightly. Its steer-by-wire answers quicker too: steering reaches 90% of a new input in 0.13 s, against the ATLAS's 0.23 s. `?vehicle=roadster` opens a link in it.

**Day and night.** The sun rises, crosses the sky and sets: a day lasts 12 minutes and a night 4. Sunrise and sunset light the sky gold and pink, shadows stretch, and clouds glow from the sun's side. At night the moon and stars come out, the world is lit dim blue, and the headlights come on by themselves (press L to take over). The HUD shows the time next to the region. Each world starts at its own time of day or night, chosen from its seed (night about a quarter of the time, as often as you'd meet it while playing), so a shared seed link starts at the same time too. `?time=18` starts at 18:00 instead. Press 1–4 to jump to sunrise, noon, sunset or night; the clock carries on from there.

**Weather.** Each region has its own climate:

| Region | Weather |
| --- | --- |
| Snowfields (above the snow line) | Snow 90% of the time (a quarter of the time as a snowstorm), never rain |
| Frostlands | Snow 50% of the time (half of it as a snowstorm), never rain |
| Deserts | Sunny 97%, rain 3%, never snow |
| Canyons | Sunny 92%, rain 8%, never snow |
| Rainforest | Rain 56%, sunny 44%, misty |
| Sequoia groves | Sunny 90%, rain 10% |
| Pine woods | Rain 40%, sunny 60% |
| Open meadows | Rain 20%, sunny 80% |

Cloud cover follows the region too: desert skies are nearly clear, meadows about a third cloudy, pine woods half, the rainforest two thirds, the Frostlands more than half and snowfields mostly grey. The cover wanders over a few minutes, and clouds gather about half a minute before rain or snow arrives. While it rains or snows, the sky closes into one unbroken overcast down to the horizon. The light on the land follows the clouds you see: it dims a little while one passes the sun, and turns flat and grey, with hardly a shadow, when the sky is covered, rain or no rain. Clouds drift with the wind and slowly change shape, and the cloud banks you can fly through drift too, filling in and thinning out with the cover. Weather changes every couple of minutes per 2 km area and builds and clears over about 20 seconds. Bad weather greys the sky, clouds and water, dims the sun and closes in the fog, and the region label adds · RAIN or · SNOW. `?weather=rain|snow|clear` forces it.

**Thunderstorms.** Heavy rain brings thunder and lightning (snow never does). Lightning strikes at random from close by to 4 km off, about every 6 seconds in the heaviest rain and every 20 or so at its edge, mostly ahead of you. Each strike flickers two to four times, lighting the whole sky, fog, land and rain in a cold violet-white, while a jagged, branching bolt comes down from the clouds. Its thunder follows by the strike's distance at the speed of sound (about 3 seconds a kilometre): a sharp crack and a long roll close by, a low, rolling rumble far off, placed left or right of you. `?weather=rain` brings the heaviest rain, and with it a storm.

**Snowstorms.** In the snowfields and the Frostlands, part of the snow comes as a snowstorm: a gale of 15–25 m/s drives the snow nearly flat, with streaks and billows of spindrift racing past, and the sky closes into a pale grey whiteout. Visibility drops to under a hundred metres in a heavy one, the sun dims to flat, shadowless light, the headlights come on, and the region label adds · SNOWSTORM. As in a sandstorm, nothing past the whiteout is drawn: once the fog closes inside the near chunks' reach, the camera's range shrinks to just past it, and the far and horizon terrain, distant water and cloud banks are skipped. The storm hugs the ground, so you can fly up out of it. `?weather=snowstorm` forces one.

**Synthwave.** **Synth mode**, beside Start in the menu, turns the drive into an endless 1980s sunset (**Normal mode** turns it back; the game remembers which mode you chose, and `?theme=synthwave`, `?theme=16bit` or `?theme=normal` in a link overrides it). Switching rebuilds the land around the car, which takes a few seconds, then waits for you to press Start (or Keep exploring). A huge sun striped across its lower half sits on the horizon straight down the starting road, yellow at the top through orange to pink, its stripes widening toward the bottom and sliding slowly down. The sky runs from deep indigo overhead to hot pink at the horizon, with faint ruled lines and a field of stars, a few tinted pink or cyan, twinkling down into the glow. Every 4–12 seconds a shooting star streaks down toward the horizon somewhere in view, clear of the sun. The land turns dark and is ruled by a glowing 16 m grid, magenta on the low ground and cyan up the mountains, so ranges read as wireframes; far off it melts into the pink haze. Roads are black and glossy, with cyan edges and a yellow centre line. Palms grow where the pines would, near-black with neon frond tips, cyan or hot pink: fewer of them (a fifth on open land, three quarters in the woods), tall, leaning, and young ones at the treeline, and Pine Country becomes Palm Country. Cacti, rocks and boulders turn dark and faceted, the cacti with neon lines up their ribs and the stones edged in neon like the wireframe mountains, and they shatter into dark shards with neon ones among them. The great forests keep their shapes, near-black with neon at the tips of their boughs and down the grooves in their bark. Tall palms line the highways and paved roads in pairs every 48 m, just past the verge, clear of junctions, bridges and ramps. Lakes and the cars' paint and glass mirror the pink sky, and the low sun glints off the cars' roofs. The grass, the cloud banks and the land's own colours are gone (not even worked out), and so are the Frostlands, with their snow and slippery ground; the weather stays clear, and the clock no longer moves the sun. The minimap turns neon to match, and so do the menus: indigo glass with hot pink lines, the title's last line in the sun's gradient and cut by its stripes, hot pink buttons lettered in the sun's yellow, and a garage studio with a glowing grid floor.

**Scenery and destruction.** Pines, shrubs, cacti, rocks, boulders, roadside markers, cabins and lookout towers, all modeled in Blender. Flowering cherries (sakura), 10 m tall, ring stretches of lowland shore round the ponds, lakes and seas (never the rivers); their petals flutter down on the breeze and settle on the grass or float on the water. The scenery follows the land: snow-dusted pines on the cold upper slopes and all through the Frostlands, small wind-bent pines at the treeline, low junipers and boulders above it, dead snags and dry scrub at the desert's edge, granite crags on steep mountain ground, sandstone ledges on the mesas, and scree on the high slopes. Outcrops, stumps and the forests' great trees are solid and never break. Trees, cacti and small rocks shatter if you hit them above 65 km/h (boulders need 94 km/h); trees split into falling sections. Fallen logs break into lengths too, the rainforest's at 65 km/h and the great sequoias' at 94: the stretch you hit bursts into splinters and the rest tumbles apart. Slower than that, a log stops you; a plane's wing breaks one too. Broken props stay broken for the rest of your visit. Clearances keep scenery off roads and ramp approaches.

**Sound.** Five music tracks (Synth, synthwave's own, plays most of the time in that look and now and then otherwise), chosen to suit the drive and crossfading from one to the next, over effects all synthesized in the browser: a V8 engine with gears and exhaust pops, the Light Cycle's neon hum and boost, boat jets, a propeller that follows the engine as it spools, wind, the rumble of a wing near the stall, tyre roar and squeal, rain, transformation motors, and impacts, splashes and breaking scenery placed left or right of the camera.

## The menu

**16-bit.** **16-bit mode**, also beside Start, runs the everyday world (the clock, the weather, the same cars) as a 16-bit console would have. It isn't a filter over the usual picture: the canvas itself is about 224 rows of pixels (360 × 225 on a 1440 × 900 window), enlarged to the window by the browser with hard edges, every pixel the same whole number of screen pixels. The scene is drawn once at that size, one sample a pixel, and a single pass turns it into the 32 shades a console had of each of red, green and blue (32,768 colours), a little more vivid, dithered in a fixed 4 × 4 pattern between shades. What such a machine never drew is left out, whatever the Graphics setting (which reads **16-bit** and stays put, with Auto standing by): no shadows (their maps are released), no grass, no motion blur (its full-size targets are released too), one water layer, the fewest rain and snow flakes, trees, rocks and bushes as their simple stand-ins from 60–75 m off instead of 260–340 m (chunks past that skip their props altogether; with one sample a pixel, each goes over to its real model pixel by pixel, in the dithering's own pattern, over the 24 m inside that), and the land drawn only out to a fog 380 m away (the camera's range ends just past it, and the horizon terrain, distant water and cloud banks are skipped; from the air the fog recedes to about 2 km). Driving at noon on a 1440 × 900 retina window, that is 81,000 pixels a frame in place of 3.7 million (each multisampled four times), 156 draw calls in place of 412, 262,000 triangles in place of a million, and 2.0 ms of GPU time a frame in place of 11.9 ms. It is still the same 3D engine and world, with the same physics; switching to or from Normal mode is immediate (nothing is rebuilt), and Synth mode keeps its own look.

The start and pause menus put the drive first: a title, a line or two and **Start exploring** (**Keep exploring** when paused), with two mode buttons beside it, sharing the row: the two of **Normal mode**, **Synth mode** and **16-bit mode** you aren't in. To or from synth mode the look changes, the world is rebuilt for it and Start is left for you to press; 16-bit mode switches at once. Beside or below them is a short setup list for each drive:

- **Vehicle:** an ATLAS / Roadster switch, and **View cars** for the garage.
- **World:** the seed, **New world** and a copy-link button.
- **Time:** the clock; each press jumps to sunrise, noon, sunset or night. In synth mode, where the sun stays put, it reads "It's a good time".
- **This drive** and **Car** (pause menu only): the trip and your best, **Recover car** and the camera.

Tall screens stack the setup under the title, clear of the car. Shorter windows and phones held sideways put the title on the left and the setup at the right edge, with the car between them, so everything fits on one screen without scrolling.

On large screens with a mouse (at least 900 × 620), **Graphics**, **Motion blur** and the **FPS meter** are rows of the list too, each a click away. On smaller screens and phones, **Settings** at the foot of the list opens a sheet with them, plus tilt steering, sensitivity and a guide to the touch controls on phones. On the narrowest phones held sideways, the mode button is just its sun.

## Settings

The menu (or, on smaller screens, its Settings sheet) has these settings:

**Graphics** sets render resolution, sun shadows, and grass density and range:

| Preset | Resolution | Shadow maps | Grass |
| --- | --- | --- | --- |
| Low | 1× | 512 near, no far map | 10%, cheap tufts, within 36 m |
| Medium | 1.35× | 1024 near and far | 20%, cheap tufts, within 48 m |
| High | 1.7× (up to 2× on phones) | 2048 near, 1024 far | Full, within 78 m |
| Auto (default) | Starts at Medium on phones and High on desktops, and adjusts to keep the frame rate up | | |

Auto steps down after about 2 seconds of frames slower than 48 fps, or when more than 3% of the last 10 seconds of frames stuttered (took over one and a half display refreshes), which an average near 60 fps hides; stutters alone never take it below Medium. It steps back up (through an in-between Medium+ level) after 6 seconds of smooth driving. It ignores one-off hitches and pauses, doesn't retry a level that has failed twice, and remembers where it settled. Where a link turned motion blur on (`?blur=1`), its first step down is to drop the blur, before resolution or shadows. The button then reads **Motion blur: Off (Auto)** for the rest of the visit; pressing it turns blur back on for good. Blur you turned on yourself in Settings is never dropped. `?quality=low|medium|high|auto` overrides the setting.

**FPS meter** shows a debug overlay under the logo with:

- frames per second;
- average, 95th-percentile and worst frame time over the last second;
- CPU time per frame;
- GPU time per frame, average and peak, where the browser can measure it (Chrome and Edge, not Safari). Apple GPUs slow their clock when lightly loaded, so a steady 10 ms is not a full GPU; peaks over 16.7 ms are what cost frames;
- slow frames in the last 10 seconds: each took over one and a half display refreshes, a visible stutter;
- draw calls and triangles;
- the current graphics level and resolution.

A graph plots the last 120 frames against the 60 and 30 fps lines. Browsers usually cap at your display's refresh rate, so a steady 60 fps with a low CPU figure means there's headroom.

**Vehicle** switches between the ATLAS and the Roadster where you are (so does V, or the ⇄ button while driving); from the air it sets the new car down on clear ground nearby. Trip records carry over, and the choice is remembered.

**Motion blur** (off by default on every device; turn it on in Settings) blurs what moves fast across the screen, the way a camera would, so posts, trees and road lines rushing past at speed read as motion instead of a row of separate copies. The car or plane stays sharp. It costs about 2 ms of GPU time a frame at High on a MacBook Air M2: with it off, the scene is drawn straight to the screen, with no extra pass.

### Link options

| Parameter | Effect |
| --- | --- |
| `?seed=N` | Generate world N |
| `?region=rainforest\|sequoia\|canyons\|desert\|frost\|woods\|meadow\|highlands\|snow` | Start on a road in that region: in world N if the link has a seed, otherwise in a new world that has it nearby. A word of its name works too (`frostlands`, `peaks`, `arches`, `redwoods`) |
| `?quality=low\|medium\|high\|auto` | Force a graphics level |
| `?weather=rain\|snow\|snowstorm\|sandstorm\|clear` | Force the weather |
| `?time=H` | Start at hour H (for example `18.5` for 18:30) |
| `?blur=1\|0` | Turn motion blur on or off for this visit |
| `?vehicle=atlas\|roadster` | Start in the ATLAS or the Roadster |
| `?theme=synthwave\|16bit\|normal` | Start in synth mode, 16-bit mode or the everyday look (without it, the one last chosen in the menu; see [Synthwave and 16-bit](#whats-in-the-world)) |
| `?test=water` / `boat` / `fly` / `sea` | Start by the lake, afloat, in the air, or approaching the first sea |
| `?test=ramp` / `twist` / `smash` / `tree-smash` | Repeatable stunt and impact approaches |
| `?test=ocean` / `abyss` | Start afloat over an ocean reef, or past the drop-off where it is deepest |
| `?region=ocean` | Start on the beach of the nearest ocean |
| `?test=lookout` | Start 75 m short of the nearest lookout tower, to see the climb into the map |
| `?test=drive` / `browser` | Test modes with a read-only diagnostics snapshot |

Test modes keep their trip records separate from normal play. The `seed=3` world is the one used for most previews.

## Development

### Project layout

| Area | Files |
| --- | --- |
| Page and UI | `index.html`, `style.css` (menus, HUD, touch controls) |
| Main loop | `game.mjs`: rendering, streaming, vehicle animation, audio, input |
| World | `world.mjs` (terrain, props, vehicle physics), `regions.mjs` (every region: where it lies, its land, ground, plants, weather, light, sound and name), `prop-types.mjs` (every kind of tree, cactus, bush and stone), `land-parts.mjs` (which of roads, canyon beds and mountain rock a tile has, for the ground's shader), `planting.mjs` (what grows where), `logs.mjs` (fallen trunks, the tunnel logs across the sequoias' roads, and the hollow in an ancient sequoia), `undergrowth-data.mjs`, `undergrowth-models.mjs` and `undergrowth.mjs` (the forests' floor: where each fern, flower and cone lies, their shapes, and drawing them), `landforms.mjs` (plains, hills, mountain ranges, and the climate that places the regions), `canyons.mjs` (the Canyons' plateaus, walls and buttes), `strata.mjs` (their beds of rock, by height), `crags.mjs` (the mountains' broken rock), `arches.mjs` (natural arches and towers: their shapes, places and solid parts), `noise.mjs`, `terrain.mjs` (terrain meshes, colours and what the ground is made of), `roads.mjs` (road network, junctions, roundabouts, lanes, bridges, road maps), `rivers.mjs`, `lakes.mjs`, `streaming-layout.mjs`, `world-worker.mjs` (background generation) |
| Vehicle | `vehicle-model.mjs` (loads the glTFs), `vehicle-presentation.mjs` (smooth motion between physics steps), `amphibious-motion.mjs` (boat and submarine), `flight-motion.mjs` (the ATLAS as a plane), `cycle-flight.mjs` (the Light Cycle as a jet), `roadster-motion.mjs` (the Roadster's handling and thrusters), `controls.mjs` (steering response) |
| Water | `lakes.mjs` (ponds and inland seas), `oceans.mjs` (where the oceans lie and their coasts), `water-data.mjs` (meshes, built in the worker), `water.mjs` (shader and wakes), `underwater.mjs` (light, sun shafts, dive lights, bubbles and silt) |
| Seabed | `seabed-data.mjs` (what grows and swims where, built in the worker), `reef-models.mjs` (the shapes of corals, weeds and fish), `reef.mjs` (draws them) |
| Map | `relief-map.mjs` (the shaded relief, roads and landmarks of a tile of land), `map-worker.mjs` (draws the tiles), `chart.mjs` (which land is on your map, and how it is painted), `map-view.mjs` (the big map), `rise.mjs` (the camera's climb from a lookout into it) |
| Weather and sky | `daylight.mjs` (the clock, sun and moon paths, light colours), `sky.mjs` (sky dome, sun, moon, stars, clouds), `cloud-cover.mjs` (how much of the light those clouds take), `synthwave.mjs` (the synthwave look's palette, light and ground grid), `sixteen-bit.mjs` (16-bit mode's canvas size and its colour pass), `weather.mjs` (regional odds), `weather-effects.mjs` (rain, snow, fog colour), `clouds.mjs` (cloud banks), `storm.mjs` (lightning and thunder) |
| Scenery | `scenery.mjs` (ramps, cabins, lookouts), `bridge-data.mjs` (bridge meshes, built in the worker), `roadside-data.mjs` (guardrails, signs and posts, built in the worker from the models `roadside-models.mjs` prepares, read by `glb-mesh.mjs`), `nature-models.mjs` and `sakura-model.mjs` (the scenery's models; `field-props.mjs` names their files), `grass-data.mjs`, `grass.mjs` |
| Effects | `tree-breakage.mjs`, `debris.mjs`, `dust.mjs`, `thrusters.mjs` (the Roadster's plumes and vapour), `petals.mjs` (falling cherry blossom), `shadow-fade.mjs`, `camera-motion.mjs` |
| Sound | `vehicle-audio.mjs`, `break-audio.mjs`, `music.mjs` |
| Tools | `quality.mjs` (presets and Auto), `perf-meter.mjs`, `profiling.mjs` |
| Assets | `assets/vehicles/`, `assets/nature/` (Blender sources and exports), `scripts/` (build, export and profiling scripts) |

### Adding a region

Everything about a region is in its entry in `regions.mjs`; the land, the shader, the weather, the minimap and the rest read it from there. Only `id`, `name`, `place` and `weather` are needed, and the comments in that file say what each of the others does and what you get without it.

```js
{
  id: 'salt', name: 'THE SALT FLATS',
  place: slot({ cold: [.42, .62], dry: [0, .42] }),
  relief: { swell: 1, hills: .1, rollers: 0 },
  ground: { color: '#e6e4dc', is: { sand: 1 } },
  plants: { stones: .5, list: [{ under: 1, type: 'tree', variant: 'dead' }] },
  weather: { falls: 'rain', chance: .05, cloudy: .1 },
}
```

1. **Pick its place on the climate chart.** `cold` and `dry` both run from 0 to 1 and bunch around the middle: half the land lies between .38 and .61. The desert has the hot, dry side, the Canyons the temperate land drier than about .48, and the Frostlands everything colder than about .63, so new regions come out of the woods and meadows on the wetter side. Put the entry where the table says new regions go.
2. **Say what its ground is made of** (`is`: shares of grass, sand, snow and rock). Roads, verges and the ground's fine texture go by this and never by its colour, so pale sand isn't taken for snow.
3. **Choose its plants** from `prop-types.mjs`, or add a type or model there first. A dense region can raise `tries` from the usual 30 a chunk. A forest has a `canopy` as well: a second list, of great trees, planted first with `room` metres between them, in stands of a kind (`mixes`) with open glades; `verge` and `edge` say how near the road it all grows, and `undergrowth` which floor it has.
4. **Run `node --test tests/regions.test.mjs`.** It picks up the new entry by itself and checks that the region can be reached, has room on the chart, gets its weather, ground and plants, and stays under a million triangles of scenery around the car.
5. **Drive there** with `?region=salt`.

### Tests

```sh
npm ci
npx playwright install chromium
npm test                 # unit tests, then browser tests
npm run test:unit        # simulation and geometry only
```

On macOS the browser tests render on the GPU through ANGLE Metal and take a little over a minute on an Apple M2; the unit tests take under 20 seconds. CI (GitHub Actions, on every push and pull request) and other platforms use SwiftShader software rendering, which draws the game on the CPU at a frame or two a second and takes half a minute to load a world. So there the tests open the game on Low graphics (phones keep their own preset) at half resolution, leave out the pictures they attach to the report, and allow each step three times as long. Two tests have steps shorter than a slow frame, so they are skipped under software rendering and run on the GPU only: the Roadster's boost, lake crossing, hover and air brake, and a full take-off, climb and landing. Their physics is covered by the unit tests either way. CI runs the unit tests in one job and the browser tests in three parts side by side. `PW_RENDERER=swiftshader npm run test:browser` reproduces CI locally (about 6 minutes on an M2), `PW_RENDERER=metal` forces the GPU, and `PW_CHANNEL=chrome` uses an installed Chrome. Failure traces and screenshots go to `output/playwright/`.

To stay quick, tests share what is slow to make. Unit tests that only look at a world, or drive through it, take it from `sharedWorld(seed)` in `tests/worlds.mjs`; one that changes its world makes its own with `createWorld`. Browser tests open the game with `openGame` from `tests/browser/harness.mjs`, which keeps one page open for every test that can use it, waits for the game's state (`game.until`) instead of a fixed time, and can run the game's clock faster on long drives. They start their own server on port 8012 (`PORT` picks another), so a game you have open is never what gets tested.

The tests cover, among other things:

- **Terrain and world:** terrain continuity, seeded regeneration, slopes that favour no direction, mountain ranges and snow, scenery clearances, cliffs, and slope limits.
- **Regions:** every region in the table, new ones included: its place, land, weather, plants and drawing cost, and that one entry is all a new region needs.
- **The ground's shaders:** each tile gets every part that shows on it, in any tier, and no other.
- **The mountains' rock:** it repeats without a seam, averages to plain stone from afar, and lies where it should in every tier.
- **The Canyons:** cliffs without breaks, roads that keep off the walls, and arches that are solid where they are drawn and open where they aren't, with every gate clear in any lane.
- **The forests:** great trees clear of the roads and of each other, fallen trunks that lie on the ground, stop a slow car anywhere along them and break into closed lengths for a fast one, tunnel logs open just where the road runs through, every vehicle through the hollow of an ancient sequoia, and far models that match the near ones.
- **Driving:** jumps and ramp launches, top speed, drift and collisions.
- **Boat, submarine and flight** tests cover transformations, buoyancy, depth control, bed clearance, flight physics, take-offs and landings.
- **Oceans and seabed:** their size, depth, islands and dry coasts, diving to the deep and back, what lives at each depth, and the triangle count of every coral and weed.
- **Roadster:** the exported model and its thruster layout, launch times and top speeds against the published figures, the gas tank, hovering, and crossing lakes on the thrusters.
- **Weather and grass:** weather odds, and grass placement and budgets.
- **Rendering:** shadow-map fades, frame-rate independence, the exported vehicle and scenery models, and many simulated long drives.

Manual browser harnesses:

- [tests/play.html](http://localhost:8000/tests/play.html) runs live driving, ramp and geometry checks through the real keyboard handlers. Keep the page focused while it runs.
- `tests/effects.html` previews how trees and logs break up, stage by stage.
- `tests/shadows.html` checks shadow fades.

### Performance tools

With the development server running:

| Command | What it measures |
| --- | --- |
| `PROFILE_GPU=1 PW_CHANNEL=chrome node scripts/profile-frame-timing.mjs output/timing/drive.json` | Frame intervals, CPU percentiles and streaming work over a 20 s seed-3 drive. See [docs/performance.md](docs/performance.md) |
| `PROFILE_GPU=1 PW_CHANNEL=chrome node scripts/audit-frame-alignment.mjs` | Car/world synchronization on road, desert and water drives (not an FPS benchmark) |
| `npm run profile` | Repeatable software-rendered CPU timings, draw counts and scene sizes |
| `PW_CHANNEL=chrome node scripts/profile-grass.mjs` | Grass on/off render cost in the same scene |

Software-rendered FPS isn't representative of real GPU play.

### Blender assets

All geometry is original to this project. Builds were verified with Blender 5.2; substitute your Blender path on other platforms.

After any export, run `npm run compress-models`. It packs the GLBs the game loads to about half their size (10.2 MB to 5.4 MB in all) with `EXT_meshopt_compression`, after rounding vertex data to a grid no coarser than 0.12 mm and dropping texture coordinates from models that have no textures. Nodes, materials, textures, animation and triangles are untouched, and vertices stay 32-bit floats. The game unpacks them with the decoder in `vendor/libs/`; the unit tests fail while a shipped model is uncompressed.

![Studio render of the ATLAS expedition car](assets/vehicles/atlas-preview.png)

**The car.** The game loads `assets/vehicles/atlas-amphibious.glb`. Its source, `atlas-amphibious.blend`, has three independent NLA tracks. Scrub `Transform_To_Boat` or `Transform_To_Plane` with the others muted. To preview `Transform_To_Submarine`, hold the boat at its final frame and mute the plane. Car mode draws at most 72 meshes. The full model has 74,788 triangles. The plane's wings, tail surfaces and propeller blades are lofted from NACA aerofoil sections, with their flaps, ailerons, rudders and elevators as separate surfaces. The original `atlas-expedition.blend` is the modeling base (803 named parts).

```sh
# Rebuild the amphibious car and export it
/Applications/Blender.app/Contents/MacOS/Blender --background --python scripts/build-amphibious.py

# Rebuild the base expedition car from scratch
/Applications/Blender.app/Contents/MacOS/Blender --background --factory-startup --python scripts/build-car.py

# Export manual edits to the base car without rebuilding it
/Applications/Blender.app/Contents/MacOS/Blender --background assets/vehicles/atlas-expedition.blend --python scripts/export_car.py
```

The rig uses X right, Y up and Z forward:

- **Pivots:** `Body` takes the suspension. `Wheel_FL/FR/RL/RR` are the steering pivots, each with its own `Spinner_*` for rolling. (The Roadster also has `Rear_Wing`, which tilts about its X axis as the air brake.)
- **Folding:** the `WheelFold_*` nodes fold the wheels away for the boat.
- **Propellers.** The game spins the plane’s `Propeller` and the submarine’s `Dive_Screw` independently of the animation tracks.
- **Dimensions:** wheel radius 0.57 m, wheelbase 2.74 m, track 2.08 m.

![Rear three-quarter Blender render with the Roadster wing raised above its taillight and four diffuser nozzles](assets/vehicles/roadster-preview.png)

**The Roadster.** The exterior follows Tesla’s October 2026 reveal photographs. A rising shoulder runs from the front fenders into the tapered rear quarters. The copper-tinted windshield continues over the roof and down between the painted rear sails. The six dark wheel spokes frame silver aero sectors. Inside the Rocket trim, the driver’s seat and yoke sit beside the passenger-side pressure vessel. [Tesla Roadster](https://www.tesla.com/roadster) · [Tesla exterior photo gallery](https://www.caranddriver.com/photos/a74152579/tesla-roadster-revealed-exterior-gallery/)

The painted headlamp covers drop when the lights switch on. The rear wing forms the last section of the deck when parked. It rises on two posts for boost or lift and tilts into an air brake under braking. Four exhaust mouths sit above the four fan ducts. The wheel pivots, tyre radii (0.343 m front and 0.367 m rear) and 2.82 m wheelbase match the simulation.

`scripts/build-roadster.py` builds the editable `assets/vehicles/roadster-rocket.blend`, renders both views and exports `roadster-rocket.glb`. The scene and game asset open in the parked pose. The accompanying `roadster-rocket.json` records mesh counts and plume attachment positions.

![Front three-quarter Blender render with the bonnet light blade, flush headlamp covers and wing stowed](assets/vehicles/roadster-front-preview.png)

```sh
# Rebuild the Roadster from scratch, with its preview, and export it
/Applications/Blender.app/Contents/MacOS/Blender --background --factory-startup --python scripts/build-roadster.py

# Export manual edits without rebuilding
/Applications/Blender.app/Contents/MacOS/Blender --background assets/vehicles/roadster-rocket.blend --python scripts/export_roadster.py
```

**The scenery.** `assets/nature/field-props/` holds the scenery the game loads, one small `.glb` file a model (`Pine_Alpine` is `nature/pine-alpine.glb`), each mesh named for its model, standing on its origin and facing +z, in vertex colours with no textures; `field-props.blend` sits beside them, and the three preview sheets show them all:

- `nature/`: the open country's eighteen models are five trees (alpine, windswept and snow-laden pines, a treeline pine and a weathered snag), two saguaros, two rocks (the shale one is also used recoloured, as the Canyons' red stone), two boulders, three bushes (meadow shrub, desert sage, creeping juniper), three outcrops (granite crag, sandstone ledge, tilted slabs) and a scree field. The forests' models are here as well:
  - the rainforest's Sitka spruce, Douglas fir, red cedar, western hemlock, bigleaf maple, broken snag, vine maple, young hemlock, nurse log, stump, boulder and sword fern (`scripts/build-rainforest.py`, with its Blender file and preview in `assets/nature/rainforest/`);
  - the sequoia groves' giant and ancient sequoias, young sequoia, white fir, sugar pine, fallen trunk, tunnel log, burnt stump and manzanita (`scripts/build-sequoia.py`, `assets/nature/sequoia/`).

  Each great tree and sequoia log has a far model too, of 26 to 140 triangles, named for it with `-far`.
- `synthwave/`: synth mode's three palms, two cacti, two rocks (agates) and two boulders (geodes), whose bright colours glow in the game; `distant-palms/` has each palm's far model of about fifty triangles.
- `roadside/`: the stop and give-way signs, left and right chevron boards, the junction fingerpost, the white and amber reflector posts and an 8 m length of guardrail.

The cherry is `assets/nature/sakura-shoreline/shoreline-cherry.glb` (bark and blossom, two textures). Each tree and palm is one mesh; the game sorts its separate pieces (lengths of trunk, fans of needles, fronds) into the six sections it breaks into (`nature-models.mjs`), so keep those pieces unjoined when editing. Keep the mesh names too: the loaders find each model by its name. After any export, run `npm run compress-models` (the list of files is in `scripts/compress-models.mjs`).

The earlier sets (`assets/nature/endless-nature.glb`, `palm-synthwave/`, `synth-props/` and `sakura-realistic/`) and the Blender scripts that build them (`scripts/build-nature.py`, `build-palm.py`, `build-synth-props.py`, `build-sakura.py`) are still in the repository, but the game no longer loads them.

To update the bundled Three.js deliberately, run `npm run vendor` and commit the vendor files with the lockfile. Hosting is static: Cloudflare Pages serves the repository root with no build step. Module URLs carry revision tags (`?v=…`) so a cached old module is never mixed with a new release.

## How it works

### Streaming and the horizon

- **Terrain triangles.** Each grid square (in every tier) is split along whichever diagonal joins its two corners nearer in height, so ridges, gullies and cliff rims follow triangle edges instead of stair-stepping across the grid; the physics drives on exactly the same triangles. Colour follows the lie of the land over 24 m in every tier and rock banding fades where a grid can't follow it, so steep faces show no stripes and colours stay put as the tiers swap. In the coarser tiers it is worked out every 24 m (48 m on the horizon) and blended between; on the far tiles' steep or changing ground it is worked out at every point, so rock and snow already lie where they will up close.
- **Three terrain tiers.** Around the car stream 81 detailed 96 m chunks (4 m grid), then 384 m far tiles (8 m grid), then 1,536 m horizon tiles (24 m grid) reaching about 5 km for the view from the air. The grids are fine enough that mountains, crags and canyon walls keep their outline, and the light on them, as they come nearer. Each tier cuts holes only where the tier inside it has loaded, so there are no gaps while tiles stream in, and the tiers blend into each other (height, light and colour) over set distances, so they meet without cracks and nothing jumps as one tile replaces another.
- **Background loading.** A module worker builds terrain, props, grass and water ahead of time. The main thread installs results within a 2 ms budget per frame (4 ms while loading), loading tiles ahead of a fast car or plane first. There are two workers, one for the near chunks and one for everything further out; while a world first loads, the near one helps with the rest once its own chunks are done. A third, started as you near your first lookout or open the map, draws only the map.
- **Routing ahead.** Roads are routed (A* on a 48 m lattice, then rounded into curves and given a height profile) and rivers traced (the easiest way inland from a low stretch of shore, on a 64 m grid, then given bends and settled into the lowest ground beside them) up to 3 km ahead of the car, at most 1.5 ms of work per frame in small slices (less in a frame that is already busy), so physics and the minimap never wait for them. The worker works out the same network for itself.
- **Rock.** The land's 4 m grid is too coarse to show what rock is like, so the ground shader draws it a pixel at a time, and neither kind changes the shape of the land. The Canyons' beds come from a strip of colour read by height. Mountain rock comes from one 256-texel square of broken stone, worked out at the start, which repeats without a seam: how its surface slopes, how light it is and how stained. It is laid over bare rock at three sizes, 290, 61 and 13 m across, from the three sides of a box turned askew, so its joints lean and line up with neither the map nor the horizon. Its mipmaps average it out with distance, so it doesn't shimmer, and far mountains keep the colour and light the land gives them. A region whose rock lies in plain level layers, as the desert's does, says so with `layered` in its entry. Mountains fill the view from further out, so this is kept cheap: it is read only from the two sides a slope faces most, all of its texture readings are asked for at once, the patterns of meadow and sand that whole rock hides are never worked out under it, and there is none under deep snow.
- **The ground's shaders.** A longer shader is slower on every pixel, even where most of it is skipped, and about half the land near the car has no road, no canyon beds and no mountain rock. So each tile is looked over as it arrives (`land-parts.mjs`, about 0.03 ms) and drawn by a shader with only the parts it has; beyond 384 m it also goes without the detail that only shows from nearby. There are sixteen, one for each mix; all are built at load and kept, so that none is built mid-drive. Something new for the ground to draw that only some land has should be another part.
- **Roads on the ground.** Each terrain tile carries a small road map: the distance to the nearest road and which side of it, the dash pattern along it, and the distance to the next road over. Near chunks add a detail map: where the centre line is solid, the dips where puddles gather, and how far each point is from a junction (and whether it's on a side road's approach). Both maps run right to the tile's edges, so neighbouring tiles agree there and the lines carry on across the seam. The ground shader paints asphalt, edges, centre lines, stop lines and rounded junction corners from them, crisp at any distance, and works out patches, wheel tracks, shoulders, sand, slush and wet gloss on the spot; only ground within a few metres of a road does any of this, and of that the verge skips the tarmac's part and the tarmac the verge's. Bridges carry their own markings; far tiles, which draw no bridges, paint the road across instead.
- **Roadside.** Guardrails, signs and posts are placed from the road network alone (so neighbouring chunks agree) and built in the worker from the roadside models, which it fetches itself as plain arrays, as one mesh per chunk, except that each sign is its own small mesh pivoting at its foot, so it can be knocked over. The guardrail is its 8 m model end to end on a grid measured along the road, each length bent to the road's line and laid on the ground under it; the fingerpost's four fingers are turned one by one to point up the junction's roads; a marker post shows amber to drivers it stands on the right of and white to those it stands on the left of. The models' flat faces in sign paint (cream, amber, red) are the reflective ones. Reflectors and road paint glow by how directly the headlights strike them.
- **Fog.** As you climb, fog recedes from 350–1,450 m to 1,250–4,350 m. Its colour is always the sky's horizon colour after tone mapping, so distant terrain fades into the sky instead of leaving a band on the skyline.
- **Distant detail.** Far tiles carry simple stand-ins for every tree, cactus, rock, boulder and bush, at the same seeded spots, each fitted to its real model by looking at both: once the models load, each model and its plain stand-in are drawn side by side from three sides under the same daylight (all into one small picture, read back once), and the stand-in takes the colour that makes it look as bright as the model does from the ground, averaged as the eye weighs it; a tree or bush is also resized until it covers as much of the view. A pine's stand-in is a short trunk under four tiers of pointed fans, like the models', in two tones measured from its model: the shade in its crown and its lit, or snow-laden, needles. Each prop goes over from its stand-in to its real model at its own distance (starting somewhere in 260–340 m), and never in one frame: it dissolves from one to the other over the next 70 m. The model comes in first, over a stand-in that is still whole; then the stand-in goes from behind the finished model. Both come and go by multisample coverage, a fraction of each pixel at a time. Dead snags have a bare-limbed stand-in, synthwave's palms and the forests' great trees each have their own low far model built with them in Blender (the great trees go over to it sooner, starting at 150 to 250 m, which is what lets a forest stand so thick; the ferns and saplings under them just fade out), and the cherries' blossom (and their pictures) keep their coverage in every mipmap, so from afar a crown stays in bloom rather than thinning to bare branches. One of the two is always whole, so nothing turns see-through, and the scattered swap points leave no visible line. Ramps, cabins and lookouts work the same way: each far tile has one merged stand-in mesh built from the real landmark geometry, and each landmark dissolves as a whole from its own distance (300–360 m). They are built in the main thread a little at a time, in whatever time a frame's installs leave (up to 2.5 ms), pausing even mid-landmark. On Low there are no stand-ins but the great trees', and other real props fade out over 220–350 m instead. A chunk's real models of one kind stop being drawn once all of them have gone over, except where a low sun still throws their shadows into view. Every lake and sea out to 4.6 km is one worker-built water mesh, replaced by detailed patches within about 1 km. All water rides just above whichever terrain tier is drawn beneath it, so coarse terrain never buries a pond.
- **Clouds.** Cloud puffs fade in with distance and are fully transparent before any new patch of sky can appear, so they never pop in.

### Driving physics

- **Fixed steps.** Physics runs at a fixed 120 Hz: acceleration, hill climbing, drift, airtime, landings and collisions. Top speed is about 301 km/h on level road, 236 km/h off-road and 331 km/h downhill.
- **Slopes.** Climbing saps the engine: off-road the car still makes about 220 km/h up a 17° slope, 170 km/h up 27°, 115 km/h up 35°, 90 km/h up 40° and a crawl up 45°. Faces steeper than about 47° can't be climbed at all; the tyres lose their grip and the car slides back.
- **Jumps.** Jumps use a real impulse with gravity, buffered input and a short grace period after leaving a crest. Holding Space doesn't bounce the car.
- **Crests and ramps.** The ground can push the car up but never pull it down. When the surface falls away faster than gravity, the car follows its own ballistic path, so ramp fronts, backs and sides launch like sharp edges while ordinary road bumps never add up to a lift-off. Off the land's own crests taken slowly, the suspension soaks up half the climb, so a bank at a crawl is no jump; from about 100 km/h the car leaves with all of it. A face steeper than about 52° is a wall: the car stops against it (sliding along) instead of riding up it.
- **The Roadster.** A traction-limited launch (17.1 m/s² of grip, less off the tarmac), then power-limited at 1 MW over 1,700 kg; aero drag (∝ v²) and surface drag (∝ v) set its top speed on each surface. The rear thrusters add 28.7 m/s² forward. The corner thrusters give up to 44 m/s² of lift (twice the game's gravity) through a controller that climbs or sinks at up to 8 m/s toward 5 m. Over water its support surface lies 0.35 m above the water, with little side grip. On land the suction fans cut the climbing power loss to a fifth and the slide back down a slope to 30%, move the stall to 67–75° and the wall to 72°, double the side grip, and cancel three quarters of the climb speed it would carry off a crest. The air brake triples the aero drag.
- **Attitude in the air.** A car leaving slanted ground keeps its tilt, drifting slowly toward upright, and settles onto the surface when it lands.
- **Smooth display.** The car is drawn between the two latest physics steps (at most one step of delay), and the camera integrates its motion over each frame, so follow distance doesn't change with your display's refresh rate.

### Flight model

Each step sums:

- gravity;
- propeller thrust along the nose (only while W is held);
- drag growing with speed squared;
- a side force against sideslip;
- lift at right angles to the airflow, proportional to speed squared and the wing's angle of attack.

All of it is measured against the air, and the air moves (see **Wind** below). Pulls are limited to about 5 g, and thin air above 450 m weakens lift, thrust and control.

**Engine and propeller.** Thrust is strongest standing still (just under the plane's weight, so it can't hang on the propeller) and falls to two thirds of that at top speed. The engine takes about half a second to spool up and a little less to run down, and it winds up as the wings lock out. A take-off from a standstill takes about 5 seconds and 75 m.

**The stall.** Past about 16° the wing stalls:

- **Buffet.** The wing shakes just before it lets go: the view trembles, a low rumble comes in and the HUD warns.
- **Drag.** Lift falls and drag climbs steeply with the angle, so a stalled plane loses speed and height fast.
- **Wing drop.** A wing held in the stall drops: the lower one, or the side the rudder (or, under power, the propeller's torque) picks. The nose swings after it and the ailerons lose most of their bite. Releasing the stick ends it; a stall flown hands off drops nothing, nor does the first 3 seconds of a take-off.

**Control feel.** The controls work on the air passing over them. Standing still they do nothing (the propeller's wash gives a little), they're soft near the stall and firm from about 130 km/h up. Full back stick moves the wing a fixed amount from its trimmed angle: fast, that's a 5 g pull at the edge of the buffet; slow, it stalls the wing.

**Wind.** The plane flies in the weather's wind: the one the clouds drift on, about 18 km/h on a calm day and up to 85 km/h in a sandstorm or blizzard, half as strong at the ground.

- **Drift.** A steady wind carries the plane over the ground without changing how it flies. The HUD shows airspeed.
- **Take-offs.** A wind on the nose is airspeed the plane already has, so it lifts off sooner into the wind.
- **Slopes.** Wind blowing up a slope rises with it and carries the plane up; down the lee side it sinks. The effect fades over the first couple of hundred metres.
- **Rough air.** Rain, snow and storms make the air bumpy, as does wind tumbling over the land low down. The gusts are a fixed pattern, so the same flight meets the same air.
- Synthwave's sky is still.

**The view and the HUD.** In a bank the horizon tips part of the way with the wings (17° at most; through a roll or a loop the view stays upright), and the HUD shows the load in g beside the altitude and climb rate. With reduced motion set in the system, the view neither tips nor shakes.

**Ground effect.** Close to the ground or water the drag that comes with lift falls away (by about a third on the wheels, a tenth 2 m up), so the plane floats a little before it settles.

**Hands-off behaviour.**

- **Trim.** The tail trims the nose to the angle where lift balances weight, so hands off the plane holds its flight path.
- **Turning.** A bank alone turns gently, and pulling in a bank turns hard.
- **Inverted.** Upside down, lift points at the ground.
- **No auto-levelling.** Released controls leave the attitude alone, so a dive stays a dive. The one exception is the climb-out to about 35 m after a take-off.
- **Rudder.** The rudder swings the flight path round with the nose at about 20° a second.

**Contacts.**

- **Touching down.** At flying speed, touching the ground or water is a bounce or a skim, wheels first or, in a dive, nose first, as long as enough of that speed is along the ground to fly on. Below it, the plane lands as the car or the boat.
- **Wingtips.** If a wingtip or tail fin touches the ground, or the nose goes in nearly straight down or into a cliff, the flight ends and the ATLAS falls the rest of the way as the car.
- **Take-off grace.** For 3 seconds after lift-off, tail, nose and wingtip touches are absorbed as part of the take-off.
- **Nose held down.** Holding the nose down with the wings out keeps the plane rolling on its wheels.
- **Water take-offs.** On water the hull climbs onto the step before lift-off, so the tail clears the surface.
- **Scenery strikes.** The wings collide with trees, cacti, rocks and boulders at the height they're flying. A strike drags that wing back, yawing and rolling the plane toward it.

**Simple controls** fly through the same physics, except that they catch a stalled wing before it drops. The controls command a bank angle and a climb angle, and the flight path also swings round directly, so a full turn takes about 10 seconds at any speed.

### The Light Cycle's flight model

The Light Cycle has a flight model of its own (`cycle-flight.mjs`), built for what its model becomes: a small jet. The front wheel lies flat as the intake, the rear wheel turns aft as the exhaust, swept wings with elevons slide out of the shoulders and two canted fins rise at the tail.

**Getting into the air.** With both wheels folded away it can't roll, so it has no take-off run:

- **Armed on the ground** (G), it stays a bike until 180 km/h. Then it leaps, leaning as it was leaning, and unfolds over 1.6 seconds in the air. Hands off, it climbs out to about 35 m and levels.
- **Armed in the air**, off a jump or a ramp, it unfolds once it's clear of the ground and doing at least 108 km/h.

**Coming down.** It lands by becoming the bike again:

- **G in the air** folds the wings; it falls and lands on its wheels.
- **Slow** (under about 150 km/h), it lands where it touches.
- **Fast**, it skips off its belly (or its nose, in a dive) and flies on, unless the nose is eased down onto the ground: then it lands at speed.
- **A wingtip, a fin or the rider** in the ground ends the flight, and so does a dive nearly straight down or into a cliff, except in the 3 seconds after the leap.
- **Water** is ground to it, as it is to the bike: it lands on it and the neon boost fires.

**The engine.** A jet's thrust barely fades with speed: about half the craft's weight standing still, 85% of that at top speed. It spools in a third of a second. Top speed is about 400 km/h. The neon boost burns as an afterburner for its four seconds of charge, to 500 km/h.

**The wing.** Thin, swept and short:

- **Stall.** It flies down to about 130 km/h. Past 24° the lift only sags; there is no sharp break and no wing drop, but the drag climbs steeply and the airframe shakes.
- **Turning.** It pulls up to 7 g, and pays for it: a 5 g turn costs about 7 m/s² of speed, more than the jet can replace. The afterburner sustains harder turns.
- **Full stick** takes the wing to just past its stall and no further.

**Momentum in its attitude.** The ATLAS's nose is steered directly. Here the roll, pitch and yaw rates are part of the state, and the air turns them:

- **Pitch.** The tail is a spring toward the trimmed angle of attack and a damper on it: a pull overshoots a little and settles, at about 0.8 Hz at 250 km/h and quicker when faster.
- **Roll.** The elevons work against the roll's own damping, so the roll builds over about a tenth of a second to 170° a second, and coasts to a stop when released.
- **Yaw.** The fins swing the nose into a sideslip. The rudder skids the nose about 8° out of the airflow, and the wing's dihedral then rolls it into the turn; there is no flat turn.
- **Hands off**, it holds its flight path and its bank, as the ATLAS does.

It flies in the same wind and rough air as the ATLAS, and feels the ground more: its wing is low and short.

**What you see.** The three blades in the exhaust turn with the jet, faster with the throttle and on the afterburner. The wall of light is the bike's alone: it ends where the bike leaves the ground and starts again where it lands.

### Time of day

`daylight.mjs` turns the clock into everything the scene needs:

- **Paths.** The sun moves on a tilted circle, peaking at about 55° at noon. The moon rides opposite it.
- **Colours.** The sky's zenith and horizon colours, cloud colours and the hemisphere fill blend between day, golden-hour, dusk and night palettes as the sun's height changes.
- **Key light.** The sun by day, the moon by night. It hands over just below the horizon, where both are almost dark, and casts the shadows.
- **Exposure.** A little brighter at night, as eyes adapt.

The sky dome (`sky.mjs`) draws:

- the gradient;
- a glow along the horizon around a low sun;
- the sun's disc and halo;
- the moon and twinkling stars;
- clouds whose character changes across the sky (very large drifting fields decide where clouds gather or the sky stays open, big masses or small puffs, and crisp heaped clouds or faint stretched wisps), read from a tiling noise texture, drifting with the wind and slowly reshaping (a slower noise field gently warps the pattern), covering as much of the sky as the cloudiness says, and shaded by sampling the cloud toward the sun (darker bases, bright edges, a silver lining).

Everything else follows the same light: fog, water reflections, glitter and colour, rain and snow, and the cloud banks. How much direct sun gets through is worked out from the same noise the sky draws its clouds with (`cloud-cover.mjs`): the cloud in front of the sun, and how much of the whole sky is covered. Weather's overcast dims with the day, so a stormy night is near black. Unit tests check the sun's path, the 12 + 4 minute cycle, and that the light never jumps between frames.

### Water rendering

All in a single pass:

- **Waves.** Two drifting layers of a wave texture generated at startup ride on a broad swell.
- **Reflections.** The surface reflects the real sky gradient and clouds, weighted by Fresnel, so it's transparent looking down and mirror-like at grazing angles.
- **Sun.** The sun adds a sheen and fine glitter.
- **Depth colour.** Light is absorbed with depth, from clear shallows to deep blue.
- **Shore and bed.** Foam broken up by noise laps at the shore, and caustics ripple over the bed of the nearest lake. Corals and weeds are loaded about 400 m before you reach the water, grow in with distance, and show through the shallows (on Low and in 16-bit mode, only once you dive).
- **Diving.** The surface clears as the hull seals, and the bed below already carries the haze of the water in front of it, so the view matches on both sides of the waterline, going down and coming up.
- **Wakes.** Boats leave a V-shaped Kelvin wake (about 19.5°), and splash-downs throw out rings.
- **Open sea.** Big water keeps its own blue toward the horizon, and turns opaque with distance so the seabed's far ridges don't show through.
- **Low preset.** Low graphics draw one wave layer with no reflected clouds, sparkle or caustics.

### Shadows

The sun casts from three maps:

- **Sharp map.** A 96 m map sits ahead of the car along your view.
- **Wide map.** A coarser 220 m map (Medium and High only) takes over toward its edge, so trees and rocks cast shadows from about 150 m away. It's a depth pass only, and the shader blends the two.
- **Vehicle map.** The car (or boat, or plane) casts only into a third map, 11 m across, that moves with it (Medium and High; on Low it stays in the sharp map). At about 1 cm a texel its shadow is crisp, and since it meets the same texels every frame it doesn't step or crawl as the car moves. Motion blur leaves the car's shadow sharp too, along with the car.
- **Hills.** The ground near the car casts into the sharp and wide maps too, so a low sun puts the far side of a hill in shadow, and a tree's shadow can't pass through its own hill and land beyond it. Only slopes turned away from the sun are drawn, so lit ground never shadows itself.
- **Fading.** The sharp and wide maps fade out gradually at their edges instead of cutting off.
- **No crawl.** Those two move only in whole texels, so scenery shadow edges don't crawl as you drive.

### Grass

- **Placement.** Grass is placed in the worker on a 1.2 m grid, where noise clumps decide which cells fill. It avoids sand, snow, steep slopes, roads and ramps.
- **Tufts.** On High, each tuft is five bent blades (15 triangles), coloured from the ground beneath it with a darker root and lighter tip. Low and Medium use a cheaper five-triangle tuft at lower density, so phones stay near their earlier cost.
- **Motion.** In the vertex shader, blades sway in gusts that follow the weather's wind and part where the car drives through.
- **Thinning.** Tufts thin smoothly with distance, and at high speed they shrink away right next to the camera, where they would only flicker.
- **At speed.** Above about 40 km/h the tufts move further between frames than the eye can match them up, so the field would seem to stutter at any frame rate. Their dark roots and bright tips ease toward the ground colour, reaching 60% softer by about 120 km/h, much as motion blur would smear them. Slow down and the contrast comes back.
- **Beyond the grass.** Past the tufts, meadow ground gets a fine speckle and lush and dry blotches. Each fades to its average colour where a pixel grows too big to show it, so the ground doesn't crawl as you move.

### Sound

- **Music.** Four tracks in `assets/music` (Golden Hour Highway, Chrome Highway, Night Drive, Redline), streamed rather than decoded whole, and levelled to the same loudness. Each fades into the next over its closing bars; the next is never the same track, Night Drive mostly after dark and Redline more often in the Roadster. At full volume (the default for both music and effects) the music sits about 4 dB under the engine and road at a cruise, with a slight dip in the low mids so the car cuts through; it dips briefly under crashes, and plays on muffled behind the menu.

The effects are all synthesized live:

- **Engine.** A loop of uneven V8 exhaust pulses runs through a muffler response, with revs that follow six gears.
- **Roadster.** An electric drive's whine replaces the V8, rising with road speed, with the hiss and roar of cold gas whenever the thrusters fire.
- **Light Cycle.** In the air its jet is the neon hum climbing with the speed over a rush of thrust, louder on the afterburner. On the ground, a neon hum of its own: two detuned saws through a resonant filter, gliding up with speed with no gears, throbbing with the wheels' turning and opening up under power and when leaned over. Its neon boost lights with a crack and a rising chord, adds a brighter layer while it lasts and falls away when it ends. A jump zips, spray hisses behind it on water, and the wall of light adds a faint high hum.
- **Transforming.** As the ATLAS transforms, the sound crossfades to a boat engine with a water jet, the low thrum of a submarine screw or a plane engine with a propeller whoosh.
- **Ambience.** Wind, tyre and weather sounds follow speed, surface and the weather.
- **One-shots.** Impacts, splashes, scrapes and strikes are panned from the camera, with a short echo. Big hits briefly duck the engine.
- **Volume.** The speaker button opens Music and Effects sliders, the track playing (with Next) and Mute; K mutes everything at once.
