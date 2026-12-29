// Turns every on-course feature on at once, on one made-up hole, and checks that they fit together: a group with all the
// side games, the flag, club lines, a plan, wind, club advice, the volume button and moving to the next hole by itself.
import assert from 'node:assert/strict';
import { execSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { createServer, preview } from 'vite';
import { fakePhoto, png } from './fakePhotos.mjs';

const require = createRequire(import.meta.url);
let playwright;
try {
  playwright = require('playwright');
} catch {
  playwright = require(join(execSync('npm root -g').toString().trim(), 'playwright'));
}
const { chromium } = playwright;

/** A map square in which the ground rises a foot for every pixel north: 16 or 17 ft over 150 yards here. */
function heightTile(y) {
  return png(256, (_, r) => Math.round((50 + 0.3048 * (6768 * 256 - (y * 256 + r)) + 32768) * 256));
}

const out = 'screens/together';
mkdirSync(out, { recursive: true });

const tools = await createServer({ server: { middlewareMode: true }, appType: 'custom', logLevel: 'error' });
const { fakeCourse, fakeSpot } = await tools.ssrLoadModule('/src/course/fakeCourse.ts');
const { parseCourses } = await tools.ssrLoadModule('/src/course/osm.ts');
const { pointInRing } = await tools.ssrLoadModule('/src/course/geo.ts');
const drawn = parseCourses('way/1', 'Example', fakeCourse.elements)[0];
const server = await preview({ preview: { port: 4196, strictPort: true }, logLevel: 'error' });
const browser = await chromium.launch();
try {
  const spot = (up, right = 0, accuracy = 4) => {
    const { lat, lon } = fakeSpot(up, right);
    return { latitude: lat, longitude: lon, accuracy };
  };
  const context = await browser.newContext({
    viewport: { width: 410, height: 914 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true,
    permissions: ['geolocation'], geolocation: spot(0),
  });
  let online = false;
  const blocked = [];
  await context.route((url) => url.hostname !== 'localhost', async (route) => {
    if (!online) {
      blocked.push(route.request().url());
      return route.abort();
    }
    const url = new URL(route.request().url());
    const headers = { 'access-control-allow-origin': '*' };
    if (url.hostname === 'elevation.nationalmap.gov') {
      // Hole 1's green falls 2% to the south-west. On hole 2 the survey is too coarse to tell.
      const { points } = JSON.parse(new URLSearchParams(route.request().postData()).get('geometry'));
      const samples = points.map(([lon, lat], locationId) => ({
        locationId, value: String(20 + 0.02 * Math.SQRT1_2 * ((lat - 30) * 110_850 + (lon + 40) * 96_490)), resolution: lon < -39.999 ? 1 : 10,
      }));
      return route.fulfill({ json: { samples }, headers });
    }
    if (url.hostname === 'imagery.nationalmap.gov')
      return route.fulfill({ body: fakePhoto(url, drawn, pointInRing), contentType: 'image/jpeg', headers });
    const tile = url.pathname.match(/terrarium\/14\/\d+\/(\d+)\.png$/);
    if (tile) return route.fulfill({ body: heightTile(+tile[1]), contentType: 'image/png', headers });
    if (url.searchParams.has('hourly')) {
      const hour = Math.floor(Date.now() / 3_600_000) * 3600;
      const chances = [0, 10, 30, 45, 80, 20, 0, 0];
      return route.fulfill({ json: { hourly: { time: chances.map((_, i) => hour + i * 3600), precipitation_probability: chances } }, headers });
    }
    if (url.hostname === 'api.open-meteo.com') {
      const time = Math.floor(Date.now() / 1000) - 5 * 60;
      return route.fulfill({
        json: { current: { time, temperature_2m: 70, wind_speed_10m: 10, wind_direction_10m: 0, wind_gusts_10m: 18 } }, headers,
      });
    }
    const query = new URLSearchParams(route.request().postData() ?? '').get('data') ?? '';
    const elements = query.includes('around:')
      ? [{ type: 'way', id: 1, tags: { name: 'Example Links of the Very Long Name Golf and Country Club' }, bounds: { minlat: 29.99, minlon: -40.01, maxlat: 30.01, maxlon: -39.99 } }]
      : fakeCourse.elements;
    return route.fulfill({ json: { elements }, headers });
  });
  const page = await context.newPage();
  page.setDefaultTimeout(8000);
  const button = (name, exact = false) => page.getByRole('button', { name, exact }).first();
  const crashes = [];
  page.on('pageerror', (e) => crashes.push(e.message));
  const shot = (name) => page.screenshot({ path: join(out, `${name}.png`) });
  const stand = async (...where) => {
    await context.setGeolocation(spot(...where));
    await page.waitForTimeout(1200);
  };

  await page.addInitScript(() =>
    addEventListener('DOMContentLoaded', () => {
      document.documentElement.style.setProperty('--safe-area-inset-top', '52px');
      document.documentElement.style.setProperty('--safe-area-inset-bottom', '24px');
    }),
  );
  const ORIGIN = 'http://localhost:4196/';
  // The simulated GPS only reports when it is set, so set it every second as the phone would.
  const stay = async (seconds, ...where) => {
    for (let i = 0; i < seconds; i++) {
      await context.setGeolocation(spot(...where));
      await page.waitForTimeout(1000);
    }
  };
  const volume = () => page.evaluate(() => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'AudioVolumeUp' })));
  /** One panel at a time, nothing wider than the screen, the numbers clear of the buttons and room left for the hole. */
  const fits = async (name, ...open) => {
    await page.waitForTimeout(300);
    const now = await page.evaluate(() => {
      const box = (q) => document.querySelector(q)?.getBoundingClientRect();
      return {
        open: [...document.querySelectorAll('[role=dialog]')].map((d) => d.getAttribute('aria-label')),
        tooWide: document.documentElement.scrollWidth > innerWidth,
        cut: [...document.querySelectorAll('button')].filter((b) => b.scrollWidth > b.clientWidth + 1).map((b) => b.textContent),
        numbersHidden: box('div.hm-green').bottom > box('.dock').top,
        room: box('.dock').top - box('.round-head').bottom,
      };
    });
    await shot(name);
    assert.ok(now.room > 400, `${name} leaves only ${now.room} pixels for the hole`);
    delete now.room;
    assert.deepEqual(now, { open, tooWide: false, cut: [], numbersHidden: false }, name);
  };

  online = true;
  await page.goto(ORIGIN);
  await button('Clubs').click();
  await button('Start with a common set').click();
  await button('Home', true).click();
  await button('Settings').click();
  await page.getByRole('switch', { name: 'Mark shots with the volume button' }).click();
  await button('Back').click();
  await button('Start round').click();
  await button('Courses near me').click();
  await page.getByText('Download', { exact: true }).click();
  await page.getByText('Satellite photos saved').waitFor({ timeout: 60_000 });
  await page.getByRole('switch', { name: 'Playing with others' }).click();
  for (const [i, n] of ['Ann', 'Bartholomew', 'Cy'].entries()) {
    if (i) await button('Add a friend').click();
    await page.getByLabel(`Friend ${i + 1} name`).fill(n);
  }
  await button('Skins').click();
  await button('Match play').click();
  await page.getByLabel('Friend 1 strokes').fill('9');
  await shot('1-start');
  await page.getByText('Play', { exact: true }).click();
  await stand(0);
  await page.waitForTimeout(500);

  // Earlier made-up rounds, so that advice, misses and history all have something to say, and a plan with two spots.
  const at = (up, right) => ({ ...fakeSpot(up, right), accuracyM: 4, at: 0 });
  const made = [0, 1, 2, 3].map((r) => ({
    startedAt: Date.now() - (9 - r) * 86_400_000, group: undefined,
    scores: { 1: { strokes: [6, 5, 4, 6][r], putts: 2, penalties: r % 3 ? 0 : 1, fairway: 'right' } },
    shots: [0, 1, 2].flatMap((i) => [
      ['Driver', 0, 238 + 4 * i, -24 + r], ['5 Iron', 0, 176 + 4 * i, 33 + r], ['7 Iron', 250, 393 + r * 6, 9 - i * 9 + r], ['8 Iron', 0, 134 + 4 * i, 2 * r - 3],
      ['3 Wood', 0, 215 + 4 * i, r], ['PW', 0, 110 + 4 * i, r],
    ].map(([club, from, to, side]) => ({ club, start: at(from, 0), end: at(to, side) }))),
  }));
  await page.evaluate(({ made }) => new Promise((done, no) => {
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
          delete round.group;
          table.put({ collection: 'rounds', id: round.id, json: JSON.stringify(round) });
        });
      };
      table.transaction.oncomplete = () => { open.result.close(); done(); };
      table.transaction.onerror = no;
    };
  }), { made });
  await page.reload();
  await stand(0);
  await button('Scorecard').click();
  await button('Main menu').click();
  await button('Courses', true).click();
  await button(/holes · par/).click();
  await button('Look at the holes').click();
  await button('Hole 1, par 4').click();
  const pm = await page.locator('.hm-picture svg').boundingBox();
  await page.touchscreen.tap(pm.x + pm.width / 2, pm.y + pm.height * 0.45);
  await page.touchscreen.tap(pm.x + pm.width / 2 - 10, pm.y + pm.height * 0.25);
  await shot('2-plan');
  await button('All holes').click();
  await button('Back').click();
  await page.getByText('Resume round').click();
  await stand(0);
  await page.getByText('10 mph').waitFor();
  online = false; // Airplane mode for the rest of the round.
  blocked.length = 0;
  await fits('3-tee');
  await button('Tools').click();
  await page.getByRole('switch', { name: 'Club distances on the map' }).click();
  await fits('4-lines');
  assert.equal(await page.locator('.hm-club').count(), 5);

  // The volume button marks a shot from inside a tool, and the club question takes the tool's place.
  await button('Tools').click();
  await volume();
  await fits('5-volume-in-tools', 'Shot 1 marked');
  await button('Driver').click();
  await button('Tools').click();
  await button('Set the flag').click();
  await stay(4, 0); // A second press sooner than this is a slip.
  await volume();
  await fits('6-volume-in-flag', 'Shot 2 marked');
  await button('Remove this shot').click();
  await button('Tools').click();
  await button('Set the flag').click();
  const green = await page.locator('.gs-map svg').boundingBox();
  await page.touchscreen.tap(green.x + green.width / 2, green.y + green.height / 2);
  await button('Done').click();

  // Halfway down the hole with everything showing. Into the wind the spot plays longer, which explains the club.
  await stay(2, 120);
  await page.locator('.suggestion').getByText(/To your spot, \d+ yd, plays like \d+\./).waitFor();
  await fits('7-everything');
  await stay(2, 230);
  await fits('8-second-shot');
  await button('Score', true).click();
  await fits('9-score-group', 'Hole 1 score');
  await button('4 strokes').click();
  await button('2 putts').click();
  await button('Ann, 5 strokes').click();
  const next = await button('Go to hole 2').boundingBox();
  assert.ok(next.y + next.height <= 914 - 24, 'the next hole is in reach with three friends');
  await button('Close').click();

  // At the next tee it moves on, and asks for the friends' scores he missed.
  await stay(8, 380);
  await stay(7, 400, 200);
  await page.getByText('Moved to hole 2. Hole 1 has no score for some friends.').waitFor();
  assert.equal(await page.locator('.last-shot').count(), 0, 'shots on the last hole stay there');
  await fits('10-moved-on');
  await button('Add score').click();
  await button('Bartholomew, 4 strokes').click();
  await page.getByRole('button', { name: 'Close', exact: true }).click();
  await page.getByText('Hole 1 has no score for Cy.').waitFor();
  await button('Add score').click();
  await button('Cy, 6 strokes').click();
  await button('Back to hole 2').click();
  assert.equal(await page.getByText('has no score').count(), 0);
  await volume();
  await fits('11-next-tee', 'Shot 1 marked');
  await button('Close').click();
  await button('Scorecard').click();
  await shot('12-card');
  await button('Finish round').click(); await page.getByText('Finish anyway').click();
  await page.waitForTimeout(300);
  await page.screenshot({ path: join(out, '13-finished.png'), fullPage: true });
  assert.deepEqual(blocked.filter((u) => !u.startsWith('https://api.open-meteo.com/')), [], 'a round must not need a connection');
  assert.deepEqual(crashes, []);
  console.log(`Everything fits together. Pictures are in ${out}`);
} catch (error) {
  await browser.contexts()[0]?.pages()[0]?.screenshot({ path: join(out, 'failed.png') });
  throw error;
} finally {
  await browser.close();
  await server.close();
  await tools.close();
}
