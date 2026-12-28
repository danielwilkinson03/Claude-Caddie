// Plays a made-up course in a Pixel 9 Pro sized window with a simulated GPS position, then checks the distances
// on screen with every connection blocked. Part of `npm run screens`. Alone: `npm run build && npm run check:course`.
import assert from 'node:assert/strict';
import { execSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { crc32, deflateSync } from 'node:zlib';
import { createServer, preview } from 'vite';

const require = createRequire(import.meta.url);
let playwright;
try {
  playwright = require('playwright');
} catch {
  playwright = require(join(execSync('npm root -g').toString().trim(), 'playwright'));
}
const { chromium } = playwright;

/** A map square in which the ground rises a foot for every pixel north: 16 or 17 ft over 150 yards here. */
function heightTile(x, y) {
  const rows = Buffer.alloc(256 * (1 + 256 * 3));
  for (let r = 0; r < 256; r++)
    for (let c = 0; c < 256; c++) {
      const metres = 50 + 0.3048 * (6768 * 256 - (y * 256 + r));
      rows.writeUIntBE(Math.round((metres + 32768) * 256), r * 769 + 1 + c * 3, 3);
    }
  const chunk = (type, data) => {
    const body = Buffer.concat([Buffer.from(type), data]);
    const [size, sum] = [Buffer.alloc(4), Buffer.alloc(4)];
    size.writeUInt32BE(data.length);
    sum.writeUInt32BE(crc32(body));
    return Buffer.concat([size, body, sum]);
  };
  const head = Buffer.from([0, 0, 1, 0, 0, 0, 1, 0, 8, 2, 0, 0, 0]);
  const start = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  return Buffer.concat([start, chunk('IHDR', head), chunk('IDAT', deflateSync(rows)), chunk('IEND', Buffer.alloc(0))]);
}

const out = 'screens/course';
mkdirSync(out, { recursive: true });

const tools = await createServer({ server: { middlewareMode: true }, appType: 'custom', logLevel: 'error' });
const { fakeCourse, fakeSpot } = await tools.ssrLoadModule('/src/course/fakeCourse.ts');
const server = await preview({ preview: { port: 4198, strictPort: true }, logLevel: 'error' });
const browser = await chromium.launch();
try {
  const spot = (up, right = 0, accuracy = 4) => {
    const { lat, lon } = fakeSpot(up, right);
    return { latitude: lat, longitude: lon, accuracy };
  };
  const context = await browser.newContext({
    viewport: { width: 412, height: 870 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true,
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
    const tile = url.pathname.match(/terrarium\/14\/(\d+)\/(\d+)\.png$/);
    if (tile) return route.fulfill({ body: heightTile(+tile[1], +tile[2]), contentType: 'image/png', headers });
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
  const crashes = [];
  page.on('pageerror', (e) => crashes.push(e.message));
  const shot = (name) => page.screenshot({ path: join(out, `${name}.png`) });
  const stand = async (...where) => {
    await context.setGeolocation(spot(...where));
    await page.waitForTimeout(1200);
  };
  const reads = async (...texts) => {
    const text = (await page.locator('.map').innerText()).replace(/\s+/g, ' ');
    for (const t of texts) assert.ok(text.includes(t), `expected "${t}" on screen, saw "${text}"`);
  };

  await page.goto('http://localhost:4198/');
  await page.getByText('Start round').click();
  await page.getByText('Courses near me').click();
  await page.getByText(/No connection/).waitFor({ timeout: 20_000 });
  await shot('1-no-signal');
  online = true;
  await page.getByText('Courses near me').click();
  await page.getByText('Download', { exact: true }).click();
  await page.getByText('Play', { exact: true }).waitFor();
  await shot('2-downloaded');

  // Ground heights follow in the background.
  await page.waitForFunction(
    () => new Promise((done) => {
      const open = indexedDB.open('claude-caddie');
      open.onsuccess = () => {
        const db = open.result;
        const all = db.transaction([...db.objectStoreNames]).objectStore(db.objectStoreNames[0]).getAll();
        all.onsuccess = () => { db.close(); done(JSON.stringify(all.result).includes('stepLat')); };
      };
    }),
  );

  // Airplane mode from here, including closing and reopening the app.
  online = false;
  blocked.length = 0;
  await page.reload();
  await page.getByText('Start round').click();
  await page.getByText('Play', { exact: true }).click();
  await stand(0);
  await reads('Front 385', 'Center 400', 'Back 415', 'Water right 152 clear 205', '2 bunkers left');
  await shot('3-tee');
  const map = await page.locator('.hm-picture svg').boundingBox();
  await page.touchscreen.tap(map.x + map.width / 2, map.y + map.height / 2);
  await reads('to center');
  await shot('4-tap-to-measure');
  const conditions = page.getByLabel('Conditions', { exact: true });
  assert.equal(await conditions.count(), 0, 'with no weather and a green out of reach there is nothing to say');
  await stand(250);
  const saysOffline = (await conditions.innerText()).replace(/\s+/g, ' ');
  assert.match(saysOffline, /^150 plays like 15[56] wind unknown · up 1[67] ft$/);
  await shot('4b-hills-without-signal');
  await stand(250, 5, 18);
  assert.equal(await conditions.count(), 0, 'no plays-like number from a weak position');
  await reads('±20 yd', '150');
  await shot('5-weak-gps');
  await stand(396);
  await reads('On the green');
  await stand(-9000);
  await reads("not near this hole");
  await page.getByLabel('Next hole').click();
  await page.getByLabel('Next hole').click();
  await stand(0, 400);
  await reads("green isn't on the map");
  await shot('6-green-not-mapped');
  await page.getByLabel('Next hole').click();
  await reads("isn't on the map");
  await shot('7-hole-not-mapped');

  // Signal returns.
  online = true;
  await page.getByLabel('Previous hole').click();
  await page.getByLabel('Previous hole').click();
  await page.getByLabel('Previous hole').click();
  await stand(250);
  await page.evaluate(() => window.dispatchEvent(new Event('online')));
  await page.getByText('10 mph').waitFor();
  const says = (await conditions.innerText()).replace(/\s+/g, ' ');
  assert.match(says, /^150 plays like 17[01] 10 mph · up 1[67] ft 5 min ago · Open-Meteo$/);
  assert.equal(await conditions.getByRole('img').getAttribute('aria-label'), 'Wind into you');
  const fits = await conditions.evaluate((e) => {
    // The longest wordings, in ordinary text and in text half as wide again.
    const [plays, row] = [e.querySelector('.cl-plays'), e.querySelector('.cl-row')];
    const kept = [plays.innerHTML, row.lastChild.textContent];
    plays.innerHTML = '280 plays like <b>388</b>';
    const ok = ['', '0.25em'].every((spacing) =>
      ['30 mph · hills unknown', '34 mph, too strong for a club suggestion'].every((words) => {
        e.style.letterSpacing = spacing;
        row.lastChild.textContent = words;
        const [a, b] = [plays.getBoundingClientRect(), row.parentElement.getBoundingClientRect()];
        return e.scrollWidth <= e.clientWidth && (a.right <= b.left || a.bottom <= b.top + 1);
      }),
    );
    e.style.letterSpacing = '';
    plays.innerHTML = kept[0];
    row.lastChild.textContent = kept[1];
    return ok;
  });
  assert.ok(fits, 'the conditions line must fit');
  await shot('7b-wind-and-hills');
  await stand(0);
  assert.match((await conditions.innerText()).replace(/\s+/g, ' '), /^10 mph 5 min ago/);
  await shot('7c-wind-from-the-tee');
  online = false;

  // The club suggestion uses the plays-like number, and stops when the wind is too strong to estimate.
  const changeSaved = async (windMph) => {
    await page.evaluate((mph) => new Promise((done) => {
      const open = indexedDB.open('claude-caddie');
      open.onsuccess = () => {
        const table = open.result.transaction('docs', 'readwrite').objectStore('docs');
        const club = (id, name, carryYards, order) =>
          table.put({ collection: 'clubs', id, json: JSON.stringify({ id, name, carryYards, order }) });
        club('a', 'Example Long', 170, 0);
        club('b', 'Example Short', 150, 1);
        table.getAll().onsuccess = (e) => {
          const saved = e.target.result.find((d) => d.collection === 'rounds');
          const round = JSON.parse(saved.json);
          round.weather.windMph = mph;
          table.put({ ...saved, json: JSON.stringify(round) });
        };
        table.transaction.oncomplete = () => { open.result.close(); done(); };
      };
    }), windMph);
    await page.reload();
    await page.getByLabel('Conditions', { exact: true }).waitFor();
    await stand(250);
  };
  await changeSaved(10);
  assert.match(await page.locator('.suggestion').innerText(), /^Example Long/);
  await changeSaved(34);
  assert.match(await conditions.innerText(), /^34 mph, too strong for a club suggestion/);
  assert.equal(await page.locator('.suggestion').count(), 0);
  await shot('7d-too-windy');

  // The finished round shows its shots on the map.
  await stand(0);
  await page.getByText('Mark shot').click();
  await page.getByLabel('Which club?').getByText('Close').click().catch(() => undefined);
  await stand(230, -8);
  await page.getByText('Ball is here').click();
  await page.getByLabel('Scorecard').click();
  await page.getByText('Finish round').click();
  await page.getByText(/Finish anyway/).click();
  await page.getByText('Rounds').click();
  await page.getByRole('button', { name: /Example Links/ }).click();
  await page.getByRole('button', { name: /Hole 1, par 4/ }).click();
  assert.equal(await page.locator('.review-map .hm-shot path').count(), 1);
  assert.equal(await page.locator('.review-map div.hm-green').first().isVisible().catch(() => false), false);
  await shot('8-review');
  // Looking for weather is fine, as long as the round carries on without it.
  assert.deepEqual(blocked.filter((u) => !u.startsWith('https://api.open-meteo.com/')), [], 'a round must not need a connection');
  assert.deepEqual(crashes, []);
  console.log(`Course check passed. Pictures are in ${out}`);
} finally {
  await browser.close();
  await server.close();
  await tools.close();
}
