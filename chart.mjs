// The map you win by reaching lookout towers: which land is on it, its tiles
// (drawn by map-worker.mjs), and how it is painted, for the minimap and the
// big map (map-view.mjs) alike.
import { CHART_RADIUS, MAP_STEP, MAP_TILE, tileAt, tilesRound } from './relief-map.mjs?v=forest-1';

const FADE = 140;          // m: how softly the map ends at its edge
const MOST_TILES = 1200;   // about 25 lookouts' worth, 64 KB each
const IN_FLIGHT = 2;       // jobs with the worker, so it never waits for the game
const REVEAL = 350;        // ms: how long a new tile takes to appear
const SEARCHES = [900, 1800, 3000]; // m: lookouts to visit are looked for this far off, nearest first
const STORE = 'endless-drive-map';

// Each kind of road: how wide it really is (m), at least how wide it is drawn
// (px), and its colour, by day and in synthwave.
const ROADS = {
  dirt: { metres: 5, least: 1, colour: '#fbe39d', neon: '#a868e0' },
  other: { metres: 7.5, least: 1.3, colour: '#484a54', neon: '#86ecff' },
  highway: { metres: 14, least: 2.2, colour: '#17181d', neon: '#28e2ff' },
};

// A view is the point in its middle and its scale, in pixels a metre. North
// (+z) is up and west (+x) is left.
export const across = (view, width, x) => width / 2 - (x - view.x) * view.scale;
export const down = (view, height, z) => height / 2 - (z - view.z) * view.scale;

// roads: an array (it is gone through once for each kind). unit: canvas pixels
// to a pixel of the page.
export function strokeRoads(ctx, roads, view, { neon = false, unit = 1 } = {}) {
  const { width, height } = ctx.canvas, halfX = width / 2 / view.scale + 20, halfZ = height / 2 / view.scale + 20;
  const every = Math.max(1, Math.round(2 * unit / (view.scale * 10))); // about a point every two pixels
  ctx.save(); ctx.lineCap = ctx.lineJoin = 'round';
  for (const [kind, look] of Object.entries(ROADS)) {
    ctx.beginPath();
    for (const { kind: of, box, points } of roads) {
      if ((of in ROADS ? of : 'other') !== kind || box[0] > view.x + halfX || box[2] < view.x - halfX || box[1] > view.z + halfZ || box[3] < view.z - halfZ) continue;
      const last = points.length / 2 - 1;
      ctx.moveTo(across(view, width, points[0]), down(view, height, points[1]));
      for (let k = every; k < last; k += every) ctx.lineTo(across(view, width, points[k * 2]), down(view, height, points[k * 2 + 1]));
      ctx.lineTo(across(view, width, points[last * 2]), down(view, height, points[last * 2 + 1]));
    }
    ctx.strokeStyle = neon ? look.neon : look.colour; ctx.lineWidth = Math.max(look.least * unit, look.metres * view.scale); ctx.stroke();
  }
  ctx.restore();
}

// Landmarks, each about 16 units tall round its middle. A lookout you have
// still to visit is gold.
const SITES = {
  lookout: { path: 'M-6.5-4.5 0-9.5 6.5-4.5zM-4.5-4.5h9v4h-9zM-3.5-.5-5.5 8M3.5-.5 5.5 8M-4.6 4 3.9 1M4.6 4-3.9 1', lines: true },
  camp: { path: 'M-5.5 5.5v-6.5L0-6l5.5 5v6.5z' },
  ramp: { path: 'M0-9 7 5H-7z' },
  arch: { path: 'M-7 5V0A7 7 0 0 1 7 0V5H3.2V0A3.2 3.2 0 0 0-3.2 0V5z' },
  spire: { path: 'M0-8 4.5 5h-9z' },
};
for (const site of Object.values(SITES)) site.path = new Path2D(site.path);
const siteColour = (site, visited, neon) => site.type === 'lookout' ? visited ? '#f5f1df' : neon ? '#ffe85a' : '#ffc94d'
  : site.type === 'ramp' ? site.twist ? '#c69bf0' : '#ffb15e' : site.type === 'camp' ? '#d8e4ce' : neon ? '#ff7ad9' : '#f6cfa6';
export function drawSite(ctx, site, x, y, size, { visited = false, neon = false } = {}) {
  const { path, lines } = SITES[site.type];
  ctx.save(); ctx.translate(x, y); ctx.scale(size, size); ctx.lineJoin = ctx.lineCap = 'round';
  if (site.type === 'ramp') ctx.rotate(-site.heading);
  ctx.strokeStyle = neon ? '#140726' : '#1c2b25'; ctx.lineWidth = lines ? 4 : 2.6; ctx.stroke(path);
  ctx.fillStyle = ctx.strokeStyle = siteColour(site, visited, neon); ctx.fill(path);
  if (lines) { ctx.lineWidth = 1.4; ctx.stroke(path); }
  ctx.restore();
}
const CAR = new Path2D('M0-11 7 9 0 5-7 9z');
export function drawCar(ctx, x, y, heading, size, neon = false) {
  ctx.save(); ctx.translate(x, y); ctx.scale(size, size); ctx.rotate(-heading); ctx.lineJoin = 'round';
  ctx.strokeStyle = neon ? '#140726' : '#1c2b25'; ctx.lineWidth = 3; ctx.stroke(CAR);
  ctx.fillStyle = neon ? '#ffe85a' : '#fff6de'; ctx.fill(CAR); ctx.restore();
}

// store: where the lookouts visited are kept (null: nowhere). changed: called
// when there is something new to paint.
export function createChart({ store = null, changed = () => {} } = {}) {
  const tiles = new Map(), roads = new Map(), queue = new Map();
  const layer = document.createElement('canvas').getContext('2d'), mask = document.createElement('canvas').getContext('2d');
  let world = null, worker = null, busy = 0, error = null, lookouts = [], found = new Map(), searches = [], searchedAt = null;
  let focus = { x: 0, z: 0 }, shown = null; // the last view painted, and the tiles it reached

  function forget() {
    worker?.terminate(); worker = null; busy = 0; error = null;
    tiles.clear(); roads.clear(); queue.clear(); found = new Map(); searches = []; searchedAt = null; shown = null;
  }
  // The world and mode the map is of. Another world starts an empty map (or
  // the one you left it with); another mode only draws the same land afresh.
  function use({ seed, synthwave, sixteen }) {
    if (world && world.seed === seed && world.synthwave === synthwave && world.sixteen === sixteen) return;
    forget();
    if (world?.seed !== seed) {
      lookouts = [];
      try { const kept = JSON.parse(store?.getItem(STORE) || 'null'); if (kept?.seed === seed) lookouts = kept.lookouts.filter(({ id, x, z }) => typeof id === 'string' && Number.isFinite(x) && Number.isFinite(z)); } catch {}
    }
    world = { seed, synthwave, sixteen };
    changed();
  }

  // The worker takes the queued tile nearest to what is being looked at, and
  // looks for lookouts once no tile is waiting.
  function nextJob() {
    let best = null, nearest = Infinity;
    for (const tile of queue.values()) {
      const d = Math.hypot((tile.tx + .5) * MAP_TILE - focus.x, (tile.tz + .5) * MAP_TILE - focus.z);
      if (d < nearest) { nearest = d; best = tile; }
    }
    // (16-bit mode's map has a quarter of the pixels, in that machine's 32 shades.)
    if (best) { queue.delete(best.key); best.sent = true; return { kind: 'tile', tx: best.tx, tz: best.tz, step: world.sixteen ? MAP_STEP * 2 : MAP_STEP, shades: world.sixteen ? 32 : 256 }; }
    const radius = searches.shift();
    return radius ? { kind: 'lookouts', ...searchedAt, radius } : null;
  }
  const waiting = new Set(); // tiles the worker is drawing now
  function work() {
    while (busy < IN_FLIGHT && !error) {
      const job = nextJob();
      if (!job) return;
      if (!worker) {
        const mine = worker = new Worker(new URL('./map-worker.mjs?v=forest-1', import.meta.url), { type: 'module' });
        waiting.clear();
        worker.onmessage = ({ data }) => { if (worker === mine) received(data); };
        worker.onerror = event => { if (worker === mine) failed(event.message); };
      }
      if (job.kind === 'tile') waiting.add(`${job.tx},${job.tz}`);
      busy++; worker.postMessage({ ...job, seed: world.seed, synthwave: world.synthwave });
    }
  }
  function failed(message) { error = message || 'the map worker stopped'; console.warn('The map could not be drawn:', error); changed(); }
  function received(data) {
    busy--;
    if (data.error) { failed(data.error); return; }
    if (data.kind === 'lookouts') for (const site of data.lookouts) found.set(site.id, site);
    else {
      const key = `${data.tx},${data.tz}`, n = Math.sqrt(data.pixels.length / 4), image = document.createElement('canvas');
      image.width = image.height = n; image.getContext('2d').putImageData(new ImageData(data.pixels, n), 0, 0);
      waiting.delete(key); tiles.set(key, { tx: data.tx, tz: data.tz, image, sites: data.sites, born: performance.now() });
      for (const road of data.roads) roads.set(road.id, road);
      tidy();
    }
    work(); changed();
  }
  // Lets the tiles furthest away go once there are many; they are drawn again if you look there.
  function tidy() {
    if (tiles.size <= MOST_TILES) return;
    const away = ([, { tx, tz }]) => Math.hypot((tx + .5) * MAP_TILE - focus.x, (tz + .5) * MAP_TILE - focus.z);
    const spare = [...tiles].filter(([, { tx, tz }]) => !shown || tx < shown.x0 || tx > shown.x1 || tz < shown.z0 || tz > shown.z1).sort((a, b) => away(b) - away(a));
    for (const [key] of spare.slice(0, tiles.size - MOST_TILES)) tiles.delete(key);
  }
  // Has the land around a lookout drawn ahead of reaching it (it isn't on the map yet).
  function prepare({ x, z }) { for (const { tx, tz } of tilesRound({ x, z }, CHART_RADIUS)) want(tx, tz); work(); }
  // How far out from a lookout everything is drawn (m).
  function drawnRound({ x, z }) {
    let far = Infinity;
    for (const { tx, tz } of tilesRound({ x, z }, CHART_RADIUS)) if (!tiles.has(`${tx},${tz}`)) far = Math.min(far, Math.hypot(Math.max(tx * MAP_TILE - x, 0, x - (tx + 1) * MAP_TILE), Math.max(tz * MAP_TILE - z, 0, z - (tz + 1) * MAP_TILE)));
    return far;
  }
  function want(tx, tz) {
    const key = `${tx},${tz}`;
    if (!tiles.has(key) && !waiting.has(key) && !queue.has(key)) queue.set(key, { key, tx, tz });
  }

  // How far inside the map a point is (m; negative outside).
  function depth(x, z) { let most = -Infinity; for (const l of lookouts) most = Math.max(most, CHART_RADIUS - Math.hypot(l.x - x, l.z - z)); return most; }
  const visited = id => lookouts.some(l => l.id === id);

  // At a lookout: puts the land around it on the map. False if it already was.
  function visit({ id, x, z }) {
    if (visited(id)) return false;
    lookouts.push({ id, x, z }); focus = { x, z };
    try { store?.setItem(STORE, JSON.stringify({ seed: world.seed, lookouts })); } catch {}
    prepare({ x, z }); changed();
    return true;
  }
  // Looks for lookouts to visit around a point (again only once it has moved on).
  function search(x, z) {
    if (searchedAt && Math.hypot(searchedAt.x - x, searchedAt.z - z) < 500) return;
    searchedAt = { x, z }; searches = [...SEARCHES]; work();
  }

  // Paints the charted land in view, with its roads if asked (withRoads),
  // softly ending at the map's edge, over whatever is there. True while new
  // tiles are still appearing.
  function paint(ctx, view, { withRoads = false, unit = 1, reveal = false } = {}) {
    const { width, height } = ctx.canvas, halfX = width / 2 / view.scale, halfZ = height / 2 / view.scale;
    const near = lookouts.filter(l => Math.abs(l.x - view.x) < halfX + CHART_RADIUS && Math.abs(l.z - view.z) < halfZ + CHART_RADIUS);
    focus = { x: view.x, z: view.z };
    shown = { x0: tileAt(view.x - halfX), x1: tileAt(view.x + halfX), z0: tileAt(view.z - halfZ), z1: tileAt(view.z + halfZ) };
    if (!near.length) return false;
    for (const { canvas } of [layer, mask]) if (canvas.width !== width || canvas.height !== height) { canvas.width = width; canvas.height = height; }
    layer.globalCompositeOperation = 'source-over'; layer.clearRect(0, 0, width, height);
    layer.imageSmoothingEnabled = !world.sixteen; layer.imageSmoothingQuality = 'medium';
    let revealing = false;
    const now = performance.now(), seen = new Set();
    // (A tile's pixels are centred on the points they show: half a pixel over.)
    const half = (world.sixteen ? MAP_STEP * 2 : MAP_STEP) / 2, left = tx => Math.round(across(view, width, (tx + 1) * MAP_TILE - half)), top = tz => Math.round(down(view, height, (tz + 1) * MAP_TILE - half));
    for (const lookout of near) for (const { tx, tz } of tilesRound(lookout, CHART_RADIUS)) {
      const key = `${tx},${tz}`;
      if (seen.has(key) || tx < shown.x0 || tx > shown.x1 + 1 || tz < shown.z0 - 1 || tz > shown.z1 + 1) continue;
      seen.add(key);
      const tile = tiles.get(key);
      if (!tile) { want(tx, tz); continue; }
      const age = reveal ? (now - tile.born) / REVEAL : 1;
      if (age < 1) revealing = true;
      layer.globalAlpha = Math.min(1, age);
      const x = left(tx), y = top(tz); layer.drawImage(tile.image, x, y, left(tx - 1) - x, top(tz - 1) - y);
    }
    layer.globalAlpha = 1; work();
    if (withRoads) strokeRoads(layer, [...roads.values()], view, { neon: world.synthwave, unit });
    mask.clearRect(0, 0, width, height);
    for (const { x, z } of near) {
      const cx = across(view, width, x), cy = down(view, height, z), r = CHART_RADIUS * view.scale, edge = mask.createRadialGradient(cx, cy, r - FADE * view.scale, cx, cy, r);
      edge.addColorStop(0, '#000'); edge.addColorStop(1, '#0000');
      mask.fillStyle = edge; mask.beginPath(); mask.arc(cx, cy, r, 0, Math.PI * 2); mask.fill();
    }
    layer.globalCompositeOperation = 'destination-in'; layer.drawImage(mask.canvas, 0, 0);
    ctx.drawImage(layer.canvas, 0, 0);
    return revealing;
  }

  // Every landmark on the map, and the lookouts known of beyond it.
  function* sites() {
    const told = new Set();
    for (const tile of tiles.values()) for (const site of tile.sites) if (depth(site.x, site.z) > 0) { if (site.id) told.add(site.id); yield site; }
    for (const site of [...lookouts, ...found.values()]) if (!told.has(site.id)) { told.add(site.id); yield { ...site, type: 'lookout' }; }
  }
  // The nearest lookout still to visit, of those known.
  function nextLookout(x, z) {
    let best = null;
    for (const site of sites()) if (site.type === 'lookout' && !visited(site.id)) { const d = Math.hypot(site.x - x, site.z - z); if (!best || d < best.d) best = { ...site, d }; }
    return best;
  }
  return {
    use, prepare, drawnRound, visit, visited, search, paint, sites, nextLookout,
    covers: (x, z) => depth(x, z) > 0,
    // Whether the map already has everything to show at a point, edge and all.
    shows: (x, z) => depth(x, z) > FADE && tiles.has(`${tileAt(x)},${tileAt(z)}`),
    get visits() { return lookouts.length; }, get neon() { return Boolean(world?.synthwave); },
    get drawing() { return queue.size + waiting.size; }, get searching() { return !searchedAt || searches.length > 0 || busy > waiting.size; }, get error() { return error; },
  };
}
