// Looks through a made-up course in the preview and plans a hole, in a Pixel 9 Pro sized window with location off until the round, and
// once the course is downloaded, every connection blocked. Part of `npm run screens`. Alone: `npm run build && npm run check:preview`.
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

const out = 'screens/preview';
mkdirSync(out, { recursive: true });
const ORIGIN = 'http://localhost:4197/';
const tools = await createServer({ server: { middlewareMode: true }, appType: 'custom', logLevel: 'error' });
const { fakeCourse, fakeSpot } = await tools.ssrLoadModule('/src/course/fakeCourse.ts');
const { parseCourses } = await tools.ssrLoadModule('/src/course/osm.ts');
const { pointInRing } = await tools.ssrLoadModule('/src/course/geo.ts');
const drawn = parseCourses('way/1', 'Example', fakeCourse.elements)[0];
const server = await preview({ preview: { port: 4197, strictPort: true }, logLevel: 'error' });
const browser = await playwright.chromium.launch();
try {
  // No location permission: the preview must never need it.
  const context = await browser.newContext({ viewport: { width: 410, height: 914 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  let online = true;
  let photosUp = false;
  const blocked = [];
  await context.route((url) => url.hostname !== 'localhost', (route) => {
    if (!online) {
      blocked.push(route.request().url());
      return route.abort();
    }
    const url = new URL(route.request().url());
    const headers = { 'access-control-allow-origin': '*' };
    if (url.hostname === 'imagery.nationalmap.gov')
      return photosUp ? route.fulfill({ body: fakePhoto(url, drawn, pointInRing), contentType: 'image/jpeg', headers }) : route.abort();
    const name = 'Example Links of the Very Long Name Golf and Country Club';
    if (url.hostname === 'nominatim.openstreetmap.org')
      return route.fulfill({ json: [{ osm_type: 'way', osm_id: 1, type: 'golf_course', name, display_name: name, boundingbox: ['29.99', '30.01', '-40.01', '-39.99'] }], headers });
    if (url.pathname.endsWith('/interpreter')) return route.fulfill({ json: { elements: fakeCourse.elements }, headers });
    return route.abort();
  });
  const page = await context.newPage();
  page.setDefaultTimeout(8000);
  const crashes = [];
  page.on('pageerror', (e) => crashes.push(e.message));
  await page.addInitScript(() =>
    addEventListener('DOMContentLoaded', () => {
      document.documentElement.style.setProperty('--safe-area-inset-top', '52px');
      document.documentElement.style.setProperty('--safe-area-inset-bottom', '24px');
    }),
  );
  const button = (name, exact = false) => page.getByRole('button', { name, exact }).first();
  const text = async () => (await page.locator('#root').innerText()).replace(/\s+/g, ' ');
  const reads = async (...wanted) => {
    const now = await text();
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
  const map = () => page.locator('.pv-map svg').boundingBox();
  const spots = () => page.locator('.pv-spot').count();
  const drag = async (from, to) => {
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move((from.x + to.x) / 2, (from.y + to.y) / 2);
    await page.mouse.move(to.x, to.y);
    await page.mouse.up();
  };
  const legs = async () => {
    const all = await page.locator('.pv-shots .btn').allInnerTexts();
    return all.map((t) => Number(t.match(/\n\s*(\d+)\s*\n/)[1]));
  };

  const look = async () => {
    await button('Courses', true).click();
    await button(/holes · par/).click();
    await button('Look at the holes').click();
  };

  await page.goto(ORIGIN);
  await button('Clubs').click();
  await button('Start with a common set').click();
  for (const [club, yards] of [['Driver', 240], ['7 Iron', 150], ['8 Iron', 140]]) {
    await button(club, true).or(button(club)).first().click();
    await page.getByLabel('Your usual distance, in yards').fill(String(yards));
    await button('Save', true).click();
  }
  await button('Courses', true).click();
  await shot('1-no-courses');
  await page.getByLabel('Course name').fill('Example');
  await button('Search', true).click();
  await page.getByText('Download', { exact: true }).click();
  await button(/holes · par/).waitFor();
  await page.getByText(/Saving satellite photos, 0 of/).waitFor();
  await shot('2-courses');

  // Until the photos arrive, the drawn map shows.
  await button(/holes · par/).click();
  await button('Look at the holes').click();
  await page.locator('.hm-fairway').waitFor();
  assert.equal(await page.locator('.hm-photo').count(), 0);
  await shot('2b-drawn-until-photos-arrive');
  photosUp = true;
  await page.evaluate(() => window.dispatchEvent(new Event('online')));
  await page.locator('.hm-photo').first().waitFor({ timeout: 60_000 });
  await button('Back').click();
  await page.getByText('Satellite photos saved').waitFor({ timeout: 60_000 });

  // Airplane mode from here, including closing and reopening the app.
  online = false;
  await page.reload();
  await look();
  await page.getByLabel(/Map of the course/).waitFor();
  assert.equal(await page.locator('.pv-number').count(), 3, 'every hole on the map has its number');
  assert.ok(await page.locator('.hm-photo').count(), 'photos show without a connection');
  assert.equal(await page.locator('.hm-fairway').count(), 0, 'and replace the drawing');
  await shot('3-whole-course');

  await button('Hole 1, par 4').click();
  await reads('From the tee · hole is 400 yd on the map', 'Front 385', 'Center 400', 'Back 415', 'Water right 152 clear 205', '2 bunkers left 221 clear 257');
  await shot('4-hole');
  await button('Tee at 350 yards').click();
  await reads('Center 350', 'Water right 103');
  await button('Tee at 400 yards').click();

  // Tap where the drive should finish.
  const area = await map();
  const middle = { x: area.x + area.width / 2, y: area.y + area.height * 0.45 };
  await page.touchscreen.tap(middle.x, middle.y);
  let [first, second] = await legs();
  assert.ok(Math.abs(first + second - 400) <= 2, `a spot on the line splits the 400 yards, got ${first} and ${second}`);
  await drag(middle, { x: middle.x, y: middle.y - 40 });
  assert.equal(await spots(), 1, 'dragging a spot must not add another');
  const [further] = await legs();
  assert.ok(further > first, 'dragging it up the hole makes the first shot longer');
  await button('To green').click();
  await reads('From spot 1');
  await shot('5-planned');
  await page.touchscreen.tap(middle.x + 30, middle.y - 90);
  await page.touchscreen.tap(middle.x - 30, middle.y - 115);
  await page.touchscreen.tap(middle.x - 60, middle.y);
  assert.equal(await spots(), 3, 'no more than three spots');
  await shot('6-three-spots');
  await button('Remove spot 3').click();
  await button('Remove spot 2').click();
  await button('Tee at 350 yards').click();
  const kept = await legs();

  // Swiping changes hole, and the plan is still there after the app closes.
  await drag({ x: area.x + area.width - 20, y: area.y + 60 }, { x: area.x + 40, y: area.y + 70 });
  await page.getByText('Hole 2', { exact: true }).waitFor();
  await reads('160 yd on the map', 'Center 160');
  await shot('7-par-3');
  await button('Next hole').click();
  await reads("green isn't on the map");
  await shot('8-green-not-mapped');
  await button('Next hole').click();
  await reads("Hole 4 isn't on the map");
  await shot('9-hole-not-mapped');
  await page.waitForTimeout(300);
  await page.reload();
  await look();
  // On the course map, a tap on a hole opens it.
  const number = await page.locator('.pv-number circle').first().boundingBox();
  await page.touchscreen.tap(number.x + 10, number.y + 10);
  await page.getByText('Hole 1', { exact: true }).waitFor();
  assert.deepEqual(await legs(), kept, 'the plan and tee are remembered');
  await button('All holes').click();
  await button('Back').click();
  await button(/holes · par/).waitFor();

  assert.deepEqual(blocked.filter((url) => !/elevation-tiles|3DEPElevation/.test(url)), [], 'the preview must not need a connection');

  // In a round, the plan is on the map until each spot is reached, and holes without one look as before.
  const stand = async (up, right = 0, accuracy = 4) => {
    const { lat, lon } = fakeSpot(up, right);
    await context.setGeolocation({ latitude: lat, longitude: lon, accuracy });
    await page.waitForTimeout(1200);
  };
  await context.grantPermissions(['geolocation']);
  await stand(50);
  await button('Home', true).click();
  await button('Start round').click();
  await page.getByText('Play', { exact: true }).click();
  await page.locator('.pv-spot').waitFor();
  assert.ok(Math.abs(Number(await page.locator('.pv-spot .pv-leg').textContent()) - kept[0]) <= 1, 'yards to the planned spot from where he stands');
  await shot('10-plan-in-round');
  await stand(50, 0, 18);
  assert.equal(await spots(), 1);
  assert.equal(await page.locator('.pv-spot .pv-leg').count(), 0, 'no yards to the spot from a weak position');
  await stand(330);
  assert.equal(await spots(), 0, 'a spot he has passed is gone');
  await shot('11-plan-passed');
  await stand(330, 0, 45);
  assert.equal(await spots(), 0, 'and stays gone when GPS gets too weak');
  await button('Next hole').click();
  assert.equal(await spots(), 0, 'nothing on a hole without a plan');

  // With made-up rounds behind him: his record on the hole, his misses, and advice that keeps him out of the pond.
  await page.waitForTimeout(300);
  const at = (up, right) => ({ ...fakeSpot(up, right), accuracyM: 4, at: 0 });
  const made = [0, 1, 2, 3].map((r) => ({
    startedAt: Date.now() - (9 - r) * 86_400_000,
    scores: { 1: { strokes: [6, 5, 4, 6][r], putts: 2, penalties: r % 3 ? 0 : 1, fairway: ['right', 'hit', 'right', 'right'][r] } },
    shots: [0, 1, 2].flatMap((i) => [
      ['Driver', 0, 238 + 4 * i, -24 + r], ['5 Iron', 0, 176 + 4 * i, 33 + r], ['7 Iron', 250, 393 + r * 6, 9 - i * 9 + r],
      ['8 Iron', 0, 134 + 4 * i, 2 * r - 3],
    ].map(([club, from, to, side]) => ({ club, start: at(from, 0), end: at(to, side) }))),
  }));
  await page.evaluate((made) => new Promise((done) => {
    const open = indexedDB.open('claude-caddie');
    open.onsuccess = () => {
      const table = open.result.transaction('docs', 'readwrite').objectStore('docs');
      table.getAll().onsuccess = (e) => {
        const all = e.target.result;
        const clubs = all.filter((d) => d.collection === 'clubs').map((d) => JSON.parse(d.json));
        const { json } = all.find((d) => d.collection === 'rounds');
        made.forEach((m, r) => {
          const shots = m.shots.map((s, i) => ({ ...s, id: `m${r}-${i}`, hole: 1, at: i, club: clubs.find((c) => c.name === s.club).id }));
          const round = { ...JSON.parse(json), ...m, id: `made-${r}`, finishedAt: m.startedAt + 1, shots };
          table.put({ collection: 'rounds', id: round.id, json: JSON.stringify(round) });
        });
      };
      table.transaction.oncomplete = () => { open.result.close(); done(); };
    };
  }), made);
  await stand(0);
  await page.reload();
  await page.getByText('Mark shot').waitFor();
  await button('Previous hole').click();
  await page.locator('.suggestion').waitFor();
  await reads('To your spot, 2', 'of your Driver shots reach sand left.');
  await shot('12-advice-in-round');
  await button('Scorecard').click();
  await button('Main menu').click();
  await button('Clubs', true).click();
  await button('5 Iron').click();
  await reads('You usually miss right.', '100%');
  await shot('13-miss-pattern');
  await button('Close').click();
  await button('7 Iron').click();
  await reads('No clear miss to one side', 'Pin high');
  await shot('14-miss-pattern-greens');
  await button('Close').click();
  await button('Driver').click();
  await shot('15-miss-pattern-tee-shots');
  await button('Close').click();
  await button('4 Hybrid').click();
  await reads('0 of 10 shots so far');
  await button('Close').click();
  await look();
  await reads('avg 5.3');
  await shot('16-whole-course-averages');
  await button('Hole 1, par 4').click();
  await button('Average 5.3 · best 4').click();
  await reads('Drive went right, 3 of 4 times', 'Penalty strokes, 2 of 4 times');
  await shot('17-hole-history');
  await button('Close').click();
  await button('Tee at 400 yards').click();
  await button('Remove spot 1').click();
  await reads('Hit Driver. ', 'of your Driver shots reach sand left.');
  await shot('18-advice-from-the-tee');
  // A spot beside the pond: his 5 iron goes that far, but it leaks into the water.
  const again = await map();
  await page.touchscreen.tap(again.x + again.width / 2, again.y + again.height * 0.56);
  await shot('19-advice-beside-water');
  await reads('of your 5 Iron shots reach water right.');

  assert.deepEqual(crashes, []);
  console.log(`Preview check passed. Pictures are in ${out}`);
} catch (error) {
  await browser.contexts()[0]?.pages()[0]?.screenshot({ path: join(out, 'failed.png') });
  throw error;
} finally {
  await browser.close();
  await server.close();
  await tools.close();
}
