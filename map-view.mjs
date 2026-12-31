// The big map (M, or a click on the minimap): a dialog over the paused drive.
// Drag to move it, scroll or pinch to zoom. Reaching a lookout, the view from
// high above it turns into the map (rise.mjs): the dialog then lies clear over
// the whole view, the map spreads out from its middle, and it settles into its frame.
import { across, down, drawCar, drawSite } from './chart.mjs?v=forest-1';
import { CHART_RADIUS } from './relief-map.mjs?v=forest-1';
import { clamp } from './noise.mjs?v=regions-1';

const CLOSEST = 1, FURTHEST = .035;  // page pixels a metre
const COMPASS = ['north', 'north-west', 'west', 'south-west', 'south', 'south-east', 'east', 'north-east'];
const distance = m => m < 1000 ? `${Math.round(m / 10) * 10} m` : `${(m / 1000).toFixed(1)} km`;

// car: gives the car as it is now. closed: called once the map has closed.
// hurry: called when a key or a tap asks for the rest of the climb at once.
export function createMapView({ chart, car, closed, hurry }) {
  const $ = id => document.getElementById(id), dialog = $('mapDialog'), canvas = $('bigMap'), ctx = canvas.getContext('2d');
  const view = { x: 0, z: 0, scale: .2 }, pointers = new Map();
  const EDGE = 150; // page pixels: how softly the spreading map ends
  let ratio = 1, frame = 0, spread = null; // spread: how far the map has spread over the view (page pixels; null: it's all there)

  function paint() {
    frame = 0;
    if (!dialog.open || !canvas.width) return;
    const { width, height } = canvas, neon = chart.neon, at = { x: view.x, z: view.z, scale: view.scale * ratio };
    if (spread !== null) { ctx.clearRect(0, 0, width, height); if (spread <= 0) return; }
    ctx.fillStyle = neon ? '#150a28' : '#1d2f29'; ctx.fillRect(0, 0, width, height);
    const revealing = chart.paint(ctx, at, { withRoads: true, unit: ratio, reveal: true });
    // From far off only the lookouts and the great rocks are marked. Lookouts go on top.
    const close = view.scale > .09, size = ratio * clamp(.6 + view.scale * 1.6, .7, 1.15), towers = [];
    for (const site of chart.sites()) {
      const x = across(at, width, site.x), y = down(at, height, site.z);
      if (x < -20 || y < -20 || x > width + 20 || y > height + 20) continue;
      if (site.type === 'lookout') towers.push([site, x, y]);
      else if (close) drawSite(ctx, site, x, y, size * .75, { neon });
    }
    for (const [site, x, y] of towers) drawSite(ctx, site, x, y, size * 1.1, { neon, visited: chart.visited(site.id) });
    const { x, z, heading } = car();
    drawCar(ctx, across(at, width, x), down(at, height, z), heading, ratio * 1.15, neon);
    if (spread !== null) {
      // Only what the map has reached stays, behind a thin bright front.
      const r = spread * ratio, soft = Math.min(r, EDGE * ratio), front = ctx.createRadialGradient(width / 2, height / 2, r - soft, width / 2, height / 2, r), tint = neon ? '95,240,255' : '255,246,222';
      front.addColorStop(0, `rgba(${tint},0)`); front.addColorStop(.8, `rgba(${tint},.5)`); front.addColorStop(1, `rgba(${tint},0)`);
      ctx.fillStyle = front; ctx.fillRect(0, 0, width, height);
      const kept = ctx.createRadialGradient(width / 2, height / 2, r - soft, width / 2, height / 2, r);
      kept.addColorStop(0, '#000'); kept.addColorStop(1, '#0000');
      ctx.globalCompositeOperation = 'destination-in'; ctx.fillStyle = kept; ctx.fillRect(0, 0, width, height); ctx.globalCompositeOperation = 'source-over';
    }
    describe();
    if (revealing) refresh();
  }
  function refresh() { if (dialog.open) frame ||= requestAnimationFrame(paint); }

  // The line at the top says what's on the map, or how to get something on it.
  let said = '';
  function describe() {
    const { x, z } = car(), next = chart.nextLookout(x, z), radius = distance(CHART_RADIUS).replace('.0', '');
    const where = next && `${distance(next.d)} ${COMPASS[(Math.round(Math.atan2(next.x - x, next.z - z) / (Math.PI / 4)) + 8) % 8]}`;
    const text = chart.error ? 'The map couldn’t be drawn. Reload the page to try again.'
      : !chart.visits ? `Drive to a lookout tower to map the ${radius} around it. ${where ? `The nearest is ${where}.` : chart.searching ? 'Looking for the nearest…' : 'None within 3 km of here.'}`
      : `${chart.visits} lookout${chart.visits > 1 ? 's' : ''} visited${chart.drawing ? ' · drawing the land…' : where ? ` · next one ${where}` : ''}`;
    if (text !== said) $('mapStatus').textContent = said = text;
    // A round distance, 60 to 150 page pixels long.
    const metres = [50, 100, 200, 500, 1000, 2000, 5000].find(m => m * view.scale >= 60) ?? 5000;
    $('mapScale').style.width = `${metres * view.scale}px`; $('mapScaleLabel').textContent = metres < 1000 ? `${metres} m` : `${metres / 1000} km`;
  }

  // Zooms by a factor, keeping the land under a point of the page where it is.
  function zoom(by, x, y) {
    const box = canvas.getBoundingClientRect(), dx = (x ?? box.left + box.width / 2) - box.left - box.width / 2, dy = (y ?? box.top + box.height / 2) - box.top - box.height / 2;
    const scale = clamp(view.scale * by, FURTHEST, CLOSEST), shift = 1 / scale - 1 / view.scale;
    view.x += dx * shift; view.z += dy * shift; view.scale = scale; refresh();
  }
  function move(dx, dy) { view.x += dx / view.scale; view.z += dy / view.scale; refresh(); }
  function centre() { const { x, z } = car(); view.x = x; view.z = z; refresh(); }

  canvas.addEventListener('pointerdown', e => { if (e.button) return; if (spread !== null) { hurry(); return; } canvas.setPointerCapture(e.pointerId); pointers.set(e.pointerId, { x: e.clientX, y: e.clientY }); canvas.classList.add('held'); });
  canvas.addEventListener('pointermove', e => {
    const was = pointers.get(e.pointerId);
    if (!was) return;
    const now = { x: e.clientX, y: e.clientY }, other = [...pointers].find(([id]) => id !== e.pointerId)?.[1];
    pointers.set(e.pointerId, now);
    // Two fingers: the point between them moves the map, their spread zooms it.
    move((now.x - was.x) / (other ? 2 : 1), (now.y - was.y) / (other ? 2 : 1));
    if (other) zoom(Math.hypot(now.x - other.x, now.y - other.y) / Math.max(1, Math.hypot(was.x - other.x, was.y - other.y)), (now.x + other.x) / 2, (now.y + other.y) / 2);
  });
  for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) canvas.addEventListener(type, e => { pointers.delete(e.pointerId); if (!pointers.size) canvas.classList.remove('held'); });
  canvas.addEventListener('wheel', e => {
    e.preventDefault(); if (spread !== null) return;
    // (A trackpad pinch arrives as a wheel with ctrl held, in small steps.)
    zoom(Math.exp(-e.deltaY * (e.deltaMode ? 16 : 1) * (e.ctrlKey ? .01 : .0016)), e.clientX, e.clientY);
  }, { passive: false });
  $('mapZoomIn').onclick = () => zoom(1.5); $('mapZoomOut').onclick = () => zoom(1 / 1.5); $('mapCentre').onclick = centre; $('mapClose').onclick = () => dialog.close();
  new ResizeObserver(() => {
    ratio = Math.min(devicePixelRatio || 1, 2);
    canvas.width = Math.round(canvas.clientWidth * ratio); canvas.height = Math.round(canvas.clientHeight * ratio);
    cancelAnimationFrame(frame); paint(); // (at once: resizing clears it)
  }).observe(canvas);
  dialog.addEventListener('close', () => { pointers.clear(); canvas.classList.remove('held'); spread = null; dialog.classList.remove('rising', 'settling'); closed(); });
  dialog.addEventListener('transitionend', e => { if (e.target === dialog && e.propertyName === 'width') dialog.classList.remove('settling'); });

  // The key shows each mark as the map draws it.
  function drawKey() {
    for (const mark of dialog.querySelectorAll('canvas[data-site]')) {
      const c = mark.getContext('2d'), [type, state] = mark.dataset.site.split(':');
      c.clearRect(0, 0, mark.width, mark.height); drawSite(c, { type, heading: 0, twist: state === 'twist' }, mark.width / 2, mark.height / 2 + 1, 1.8, { neon: chart.neon, visited: state === 'visited' });
    }
  }
  const pressed = new Set(); // keys pressed since the map opened: one still held from driving doesn't move it
  function show() {
    if (dialog.open) return;
    pressed.clear(); dialog.showModal(); drawKey(); centre();
    // As much as a lookout shows, with a little room round it.
    view.scale = clamp(Math.min(canvas.clientWidth, canvas.clientHeight) / (CHART_RADIUS * 2.15), .12, .5);
    const { x, z } = car(); chart.search(x, z);
  }
  return {
    get open() { return dialog.open; }, refresh, show,
    close: () => dialog.close(),
    // Opens it clear over the whole view, to turn that into the map round a
    // point. Gives the scale it will have in its frame.
    rise({ x, z }) {
      show();
      for (const part of ['top', 'key']) dialog.style.setProperty(`--map-${part}`, `${dialog.querySelector(`.map-${part}`).offsetHeight}px`);
      dialog.classList.add('rising'); canvas.focus({ preventScroll: true });
      spread = 0; view.x = x; view.z = z;
      return view.scale;
    },
    // The view from above now: its scale, and how far the map has spread over
    // it (0 to 1). Fully spread, it settles into its frame.
    follow(scale, share) {
      view.scale = scale;
      if (share < 1) spread = share * (Math.hypot(innerWidth, innerHeight) / 2 + EDGE);
      else if (spread !== null) { spread = null; dialog.classList.replace('rising', 'settling'); }
      cancelAnimationFrame(frame); paint();
    },
    // The map's own keys: arrows or WASD move it, + and - zoom, C finds the car.
    // (Escape closes any dialog by itself.)
    key(e) {
      if (!e.repeat) pressed.add(e.code); else if (!pressed.has(e.code)) return;
      if (spread !== null) { if (['KeyM', 'Space', 'Enter'].includes(e.code)) { e.preventDefault(); hurry(); } return; }
      const step = 70, way = { ArrowLeft: [1, 0], KeyA: [1, 0], ArrowRight: [-1, 0], KeyD: [-1, 0], ArrowUp: [0, 1], KeyW: [0, 1], ArrowDown: [0, -1], KeyS: [0, -1] }[e.code];
      if (e.code === 'KeyM' && !e.repeat) dialog.close();
      else if (way) { e.preventDefault(); move(way[0] * step, way[1] * step); }
      else if (e.key === '+' || e.key === '=') zoom(1.3);
      else if (e.key === '-') zoom(1 / 1.3);
      else if (e.code === 'KeyC') centre();
    },
  };
}
