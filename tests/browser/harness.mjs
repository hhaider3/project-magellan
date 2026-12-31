// What the browser tests share: opening the game (once, for all the tests that
// can use the same page), waiting on it frame by frame, and a faster clock for
// the long drives.
import { test as base, expect } from '@playwright/test';
export { expect };

// CI has no GPU and renders on the CPU: about a second a frame at the game's
// usual settings, and half a minute to load a world. So there the game opens on
// Low graphics (phones keep their own preset), and pictures for the report are
// left out (each takes seconds to capture).
export const softwareRendering = () => (test.info().project.use.launchOptions?.args ?? []).some(arg => arg.includes('swiftshader'));
// Time limits are written for a GPU; on the CPU the same steps get three times as long.
export const within = ms => softwareRendering() ? ms * 3 : ms;
export const picture = async (page, name) => { if (!softwareRendering()) await test.info().attach(name, { body: await page.screenshot(), contentType: 'image/png' }); };
// Gameplay must remain functional without external fonts/CDNs.
export const offline = page => page.route('https://**/*', route => route.abort());

const DESKTOP = { width: 960, height: 600 }, PHONE = { width: 844, height: 390 }, UPRIGHT = { width: 390, height: 844 };

// Runs in the page before the game. The game's clock can go faster than real
// time (window.__pace, 1 to start with): the frames' timestamps and
// performance.now() move on together, once a frame, so the time limits inside
// a frame stay real, and the physics takes the same fixed steps, more of them a
// frame. And window.__nextSeed picks the world the New world button makes.
function prepare() {
  const now = performance.now.bind(performance), nextFrame = requestAnimationFrame.bind(window), random = crypto.getRandomValues.bind(crypto);
  let ahead = 0, last = now();
  window.__pace = 1;
  performance.now = () => now() + ahead;
  window.requestAnimationFrame = callback => nextFrame(time => {
    if (time > last) { ahead += (window.__pace - 1) * (time - last); last = time; }
    callback(time + ahead);
  });
  crypto.getRandomValues = array => {
    random(array);
    if (window.__nextSeed && array instanceof Uint32Array) { array[0] = window.__nextSeed - 100000; window.__nextSeed = 0; }
    return array;
  };
}

// One game at a time, kept open from test to test while they ask for the same
// one. (A failed test ends its worker, so the next always opens a fresh page.)
class Games {
  constructor(browser) { this.browser = browser; this.current = null; }
  // atStart: the car must still be where its world put it.
  async open({ seed = 3, mode = 'browser', vehicle = 'atlas', phone = false, upright = false, atStart = false } = {}) {
    const key = JSON.stringify([mode, vehicle, phone]);
    const reusable = this.current?.key === key && new URL(this.current.page.url()).searchParams.get('seed') === String(seed)
      && (!atStart || (await this.current.snapshot()).vehicle.distance === 0);
    if (reusable) { if (phone) await this.current.page.setViewportSize(upright ? UPRIGHT : PHONE); return this.current; }
    await this.close();
    const software = softwareRendering();
    const context = await this.browser.newContext(phone
      // (Half-resolution pixels on the CPU, as for the desktop tests.)
      ? { hasTouch: true, isMobile: true, reducedMotion: 'reduce', viewport: upright ? UPRIGHT : PHONE, deviceScaleFactor: software ? .5 : 2 }
      : { viewport: DESKTOP });
    const page = await context.newPage();
    this.current = new Game(context, page, key);
    await offline(page); await page.addInitScript(prepare);
    await page.goto(`/?seed=${seed}&test=${mode}${vehicle === 'atlas' ? '' : `&vehicle=${vehicle}`}${software && !phone ? '&quality=low' : ''}`);
    // (Checked every frame: expect looks only once a second by the time a world is ready.)
    await page.waitForFunction(() => !document.querySelector('#startBtn').disabled, null, { timeout: within(60000), polling: 'raf' });
    await expect(page.getByRole('button', { name: 'Start exploring', exact: true })).toBeEnabled();
    return this.current;
  }
  async close() { const { current } = this; this.current = null; await current?.context.close(); }
}

class Game {
  constructor(context, page, key) {
    Object.assign(this, { context, page, key, errors: [] });
    page.on('pageerror', error => this.errors.push(error.message));
    page.on('console', message => { if (message.type() === 'error' && /WebGL|shader|buffer|drawElements|worker/i.test(message.text())) this.errors.push(message.text()); });
  }
  snapshot() { return this.page.evaluate(() => window.__driveTest.snapshot()); }
  pace(times) { return this.page.evaluate(times => { window.__pace = times; }, times); }
  // Looks at the game after every frame until `reached(state, given)` holds,
  // and returns that very state: no slow frame or quick moment is missed, and
  // nothing has moved on by the time it is checked. (`reached` runs in the
  // page, so whatever it needs comes in `given`.)
  async until(what, reached, { given = null, timeout = 10000 } = {}) {
    try {
      const handle = await this.page.waitForFunction(([source, given]) => {
        const state = window.__driveTest.snapshot();
        return (0, eval)(source)(state, given) ? state : null;
      }, [`(${reached})`, given], { timeout: within(timeout), polling: 'raf' });
      return await handle.jsonValue();
    } catch (error) {
      if (error.name !== 'TimeoutError') throw error;
      const { vehicle, flight, loading, generation, controls, fallingTrees, debris } = await this.snapshot();
      throw Error(`${what}: not within ${within(timeout)} ms (${reached}). Last seen: ${JSON.stringify({ vehicle, flight, loading, generation, controls, fallingTrees, debris })}`, { cause: error });
    }
  }
  // Behind the menu, or driving.
  async start() { await this.page.locator('#startBtn').click(); await expect(this.page.locator('#menu')).toHaveClass(/closed/); }
  async pause() { if (await this.page.locator('#pauseBtn').isVisible()) await this.page.locator('#pauseBtn').dispatchEvent('click'); await expect(this.page.locator('#menu')).not.toHaveClass(/closed/); }
  // The world the New world button (or N) makes next, 100000–999999.
  nextWorld(seed) { return this.page.evaluate(seed => { window.__nextSeed = seed; }, seed); }
}

export const test = base.extend({
  games: [async ({ browser }, use) => { const games = new Games(browser); await use(games); await games.close(); }, { scope: 'worker' }],
  // openGame(options): the game, at normal pace and behind its menu.
  openGame: async ({ games }, use) => {
    await use(options => games.open(options));
    if (test.info().status === 'passed' && games.current) { await games.current.pace(1); await games.current.pause(); }
  },
  // A test that asks for a plain page gets it with no game running behind it.
  page: async ({ games, page }, use) => { await games.close(); await use(page); },
});
