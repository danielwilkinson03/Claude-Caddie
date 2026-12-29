// Sets up a made-up course that has no holes on the map, by tapping its photo in a Pixel 9 Pro sized window, then plays
// it with every connection blocked. Part of `npm run screens`. Alone: `npm run build && npm run check:draw`.
import assert from 'node:assert/strict';
import { execSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { createServer, preview } from 'vite';
import { fakePhoto } from './fakePhotos.mjs';

const require = createRequire(import.meta.url);
let playwright;
try {
  playwright = require('playwright');
} catch {
  playwright = require(join(execSync('npm root -g').toString().trim(), 'playwright'));
}

const out = 'screens/draw';
mkdirSync(out, { recursive: true });
const tools = await createServer({ server: { middlewareMode: true }, appType: 'custom', logLevel: 'error' });
const { fakeCourse, fakeSpot } = await tools.ssrLoadModule('/src/course/fakeCourse.ts');
const { parseCourses } = await tools.ssrLoadModule('/src/course/osm.ts');
const { pointInRing } = await tools.ssrLoadModule('/src/course/geo.ts');
const { freeView } = await tools.ssrLoadModule('/src/course/view.ts');
const real = parseCourses('way/1', 'Example', fakeCourse.elements)[0];
// Only the property's outline and its water are on the map.
const bare = fakeCourse.elements.filter((e) => e.tags.leisure || e.tags.natural || e.tags.waterway);
const server = await preview({ preview: { port: 4194, strictPort: true }, logLevel: 'error' });
const browser = await playwright.chromium.launch();
try {
  const spot = (up, right = 0, accuracy = 4) => {
    const { lat, lon } = fakeSpot(up, right);
    return { latitude: lat, longitude: lon, accuracy };
  };
  const context = await browser.newContext({
    viewport: { width: 410, height: 914 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, permissions: ['geolocation'], geolocation: spot(0),
  });
  let online = true;
  const blocked = [];
  await context.route((url) => url.hostname !== 'localhost', (route) => {
    if (!online) {
      blocked.push(route.request().url());
      return route.abort();
    }
    const url = new URL(route.request().url());
    const headers = { 'access-control-allow-origin': '*' };
    const name = 'Example Links of the Very Long Name Golf and Country Club';
    if (url.hostname === 'imagery.nationalmap.gov') return route.fulfill({ body: fakePhoto(url, real, pointInRing), contentType: 'image/jpeg', headers });
    if (url.hostname === 'nominatim.openstreetmap.org')
      return route.fulfill({ json: [{ osm_type: 'way', osm_id: 1, type: 'golf_course', name, display_name: name, boundingbox: ['29.99', '30.01', '-40.01', '-39.99'] }], headers });
    if (url.pathname.endsWith('/interpreter')) return route.fulfill({ json: { elements: bare }, headers });
    return route.abort();
  });
  const page = await context.newPage();
  page.setDefaultTimeout(10_000);
  const crashes = [];
  page.on('pageerror', (e) => crashes.push(e.message));
  await page.addInitScript(() =>
    addEventListener('DOMContentLoaded', () => {
      document.documentElement.style.setProperty('--safe-area-inset-top', '52px');
      document.documentElement.style.setProperty('--safe-area-inset-bottom', '24px');
    }),
  );
  const button = (name, exact = false) => page.getByRole('button', { name, exact }).first();
  const says = (text) => page.getByRole('status').filter({ hasText: text }).waitFor();
  const reads = async (...wanted) => {
    const now = (await page.locator('#root').innerText()).replace(/\s+/g, ' ');
    for (const t of wanted) assert.ok(now.includes(t), `expected "${t}" on screen, saw "${now}"`);
  };
  const shot = async (name) => {
    const bad = await page.evaluate(() => ({
      wide: document.documentElement.scrollWidth > innerWidth || document.documentElement.scrollHeight > innerHeight,
      small: [...document.querySelectorAll('button')].filter((b) => b.offsetHeight < 48 || b.offsetWidth < 44).map((b) => b.textContent),
      cut: [...document.querySelectorAll('button')].filter((b) => b.scrollWidth > b.clientWidth + 1).map((b) => b.textContent),
    }));
    await page.screenshot({ path: join(out, `${name}.png`) });
    assert.deepEqual(bad, { wide: false, small: [], cut: [] }, name);
  };

  /** Where the photo is looking, followed the same way the screen moves it. */
  let look;
  const tap = async (place) => {
    await page.waitForTimeout(120); // The buttons under the photo change with each step, and the photo with them.
    const box = await page.locator('.dr-map svg').boundingBox();
    const at = freeView(look.middle, look.scale, box.width, box.height).toScreen(place);
    assert.ok(at.x > 0 && at.y > 0 && at.x < box.width && at.y < box.height, 'the place to tap must be in the picture');
    await page.touchscreen.tap(box.x + at.x, box.y + at.y);
  };
  const near = async (place) => {
    await tap(place);
    look = { middle: place, scale: 2.4 };
  };

  await page.goto('http://localhost:4194/');
  await button('Courses', true).click();
  await page.getByLabel('Course name').fill('Example');
  await button('Search', true).click();
  await page.getByText('Download', { exact: true }).click();
  await page.getByText('How many holes does it have?').waitFor();
  await shot('1-how-many-holes');
  await button('9', true).click();
  await says('Tap the tee of hole 1.');
  await page.getByText(/Getting satellite photos/).waitFor({ state: 'detached', timeout: 60_000 });
  await shot('2-whole-property');
  // Changing the number of holes while on one that goes away.
  await button(/^Hole 1.*All holes/).click();
  await button('18 holes').click();
  await button(/^Hole 1.*All holes/).click();
  await button('Hole 12, not placed').click();
  await says('Tap the tee of hole 12.');
  await button(/^Hole 12.*All holes/).click();
  await button('9 holes', true).click();
  await says('Tap the tee of hole 1.');

  // Airplane mode from here: the photos are on the phone, so placing holes needs no signal either.
  online = false;
  const map = await page.locator('.dr-map').boundingBox();
  await page.reload();
  await button('Courses', true).click();
  await button(/holes · par/).click();
  await button('Set up holes on the photo').click();
  await says('Tap the tee of hole 1.');
  look = { middle: fakeSpot(300, 200), scale: wholeScale(map) };
  await near(fakeSpot(0));
  await says('Now tap the exact spot.');
  await shot('3-tee');
  await tap(fakeSpot(0));
  await says('Tap the middle of the green on hole 1.');
  look = { middle: fakeSpot(0), scale: 0.75 };
  await button('Zoom out').click();
  look.scale /= 1.8;
  await near(fakeSpot(400));
  await says('Now tap the exact spot.');
  await tap(fakeSpot(403, 4)); // Not quite the middle.
  await says('Is the white line the edge of the green?');
  await shot('4-green-found');
  await button('Yes', true).click();
  await page.getByText(/^Hole 1 is (399|400|401) yd from tee to green/).waitFor();
  await button('Par 4').click();
  await shot('5-placed');

  // Hole 2's green, drawn by hand.
  await button('Hole 2', true).click();
  look = { middle: fakeSpot(400), scale: 1.4 };
  await says('Tap the tee of hole 2.');
  await button('Zoom out').click();
  look.scale /= 1.8;
  await near(fakeSpot(400, 200));
  await says('Now tap the exact spot.');
  await tap(fakeSpot(400, 200));
  await says('Tap the middle of the green on hole 2.');
  look = { middle: fakeSpot(400, 200), scale: 0.75 };
  await near(fakeSpot(240, 200));
  await says('Now tap the exact spot.');
  await tap(fakeSpot(240, 200));
  await says('Is the white line the edge of the green?');
  look = { middle: fakeSpot(240, 200), scale: 4 };
  await button("No, I'll draw it").click();
  const round = Array.from({ length: 10 }, (_, i) => fakeSpot(240 + 12 * Math.cos((i / 5) * Math.PI), 200 + 14 * Math.sin((i / 5) * Math.PI)));
  for (const i of [0, 5, 1, 6, 2]) await tap(round[i]);
  await button('Done', true).click();
  await says('crosses itself');
  for (let i = 0; i < 5; i++) await button('Undo', true).click();
  for (const p of round) await tap(p);
  await shot('6-drawing-by-hand');
  await button('Done', true).click();
  await page.getByText(/^Hole 2 is (159|160|161) yd from tee to green/).waitFor();

  await button(/^Hole 2.*All holes/).click();
  await shot('7-all-holes');
  await button('Bunkers and water').click();
  await button('Finish').click();
  await button(/holes · par/).click();
  await button('Set up holes on the photo').click();
  await says('Tap the tee of hole 3.');
  await button(/^Hole 3.*All holes/).click();
  await button('Bunkers and water').click();
  // A bunker, taken off again and put back.
  await says('Tap a bunker to add it.');
  look = { middle: fakeSpot(300, 200), scale: wholeScale(await page.locator('.dr-map').boundingBox()) };
  await near(fakeSpot(230, -24));
  await tap(fakeSpot(230, -24));
  await says('Is the white line the edge of the bunker?');
  await shot('8-bunker');
  await button('Yes', true).click();
  assert.equal(await page.locator('.dr-hazard:not(.known)').count(), 1);
  await tap(fakeSpot(230, -24));
  assert.equal(await page.locator('.dr-hazard:not(.known)').count(), 0, 'tapping it again takes it off');
  await tap(fakeSpot(230, -24));
  await button('Yes', true).click();

  // The map's own pond can't be added twice.
  await button('Water', true).click();
  await tap(fakeSpot(175, 35));
  await says('That water is already on the map.');

  // Dragging and pinching move the photo and place nothing.
  const box = await page.locator('.dr-map svg').boundingBox();
  const cdp = await context.newCDPSession(page);
  const [x, y] = [box.x + box.width / 2, box.y + box.height / 2];
  const touch = (type, ...points) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: points.map(([px, py], id) => ({ x: px, y: py, id })) });
  const wide = async () => (await page.locator('.dr-hazard:not(.known)').boundingBox()).width;
  const before = await wide();
  await touch('touchStart', [x - 40, y], [x + 40, y]);
  for (const d of [50, 60, 70, 80]) await touch('touchMove', [x - d, y], [x + d, y]);
  await touch('touchEnd');
  await page.waitForTimeout(100);
  const after = await wide();
  assert.ok(after / before > 1.7 && after / before < 2.3, `spreading two fingers to twice as wide doubles the photo, got ${after / before}`);
  assert.equal(await page.locator('.dr-hazard:not(.known)').count(), 1);
  await button('Finish').click();
  assert.ok(await button(/9 holes · par/).isVisible());
  await shot('9-courses');

  // Playing it, after the app has been closed.
  await page.waitForTimeout(300);
  await page.reload();
  await button('Start round').click();
  await page.getByText('Play', { exact: true }).first().click();
  await context.setGeolocation(spot(100));
  await page.waitForTimeout(1500);
  await page.getByText('Center, from photo').waitFor();
  await reads('Front 28', 'from photo 300', 'Back 31', 'Bunker left', 'Water right');
  await shot('10-playing');
  await button('Next hole').click();
  await button('Next hole').click();
  await page.waitForTimeout(300);
  await reads("Hole 3 isn't on the map");

  // A hole that was placed for him, such as from a file, says so until he accepts it.
  await page.evaluate(() => new Promise((done) => {
    const open = indexedDB.open('claude-caddie');
    open.onsuccess = () => {
      const table = open.result.transaction('docs', 'readwrite').objectStore('docs');
      table.getAll().onsuccess = (e) => {
        const saved = e.target.result.find((d) => d.collection === 'courseDrawings');
        const drawing = JSON.parse(saved.json);
        drawing.holes[1].unchecked = true;
        table.put({ ...saved, json: JSON.stringify(drawing) });
      };
      table.transaction.oncomplete = () => { open.result.close(); done(); };
    };
  }));
  await page.reload();
  await button('Previous hole').click();
  await button('Previous hole').click();
  await page.getByText('Center, not checked').waitFor();
  await shot('11-not-checked');
  await button('Scorecard').click();
  await button('Main menu').click();
  await button('Courses', true).click();
  await reads('Hole 1 was placed for you and not checked yet.');
  await button(/9 holes · par/).click();
  await button('Set up holes on the photo').click();
  await says('Hole 1 was placed for you');
  await button(/^Hole \d.*All holes/).click();
  await button('Hole 1, not checked').click();
  await says('Hole 1 was placed for you, 400 yd long.');
  await shot('12-check-it');
  await button("Yes, it's right").click();
  await button(/^Hole \d.*All holes/).click();
  await button('Hole 1, placed').waitFor();
  assert.deepEqual(blocked.filter((url) => !/elevation-tiles|3DEPElevation|open-meteo/.test(url)), [], 'nothing here needs a connection');
  assert.deepEqual(crashes, []);
  console.log(`Placing holes check passed. Pictures are in ${out}`);
} catch (error) {
  await browser.contexts()[0]?.pages()[0]?.screenshot({ path: join(out, 'failed.png') });
  throw error;
} finally {
  await browser.close();
  await server.close();
  await tools.close();
}

/** The scale at which the whole made-up property fits. */
function wholeScale(map) {
  return Math.min((map.width - 50) / (700 * 0.9144), (map.height - 50) / (800 * 0.9144));
}
