// Plays a made-up course in a Pixel 9 Pro sized window with a simulated GPS position, then checks the distances
// on screen with every connection blocked. Part of `npm run screens`. Alone: `npm run build && npm run check:course`.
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

const out = 'screens/course';
mkdirSync(out, { recursive: true });

const tools = await createServer({ server: { middlewareMode: true }, appType: 'custom', logLevel: 'error' });
const { fakeCourse, fakeSpot } = await tools.ssrLoadModule('/src/course/fakeCourse.ts');
const { parseCourses } = await tools.ssrLoadModule('/src/course/osm.ts');
const { pointInRing } = await tools.ssrLoadModule('/src/course/geo.ts');
const drawn = parseCourses('way/1', 'Example', fakeCourse.elements)[0];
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
  let held = null; // While set, the search waits for it before failing.
  const blocked = [];
  const forecastsAsked = [];
  await context.route((url) => url.hostname !== 'localhost', async (route) => {
    if (!online) {
      if (route.request().url().includes('nominatim')) await held;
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
      forecastsAsked.push(url.href);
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
  await page.getByText('Satellite photos saved').waitFor({ timeout: 60_000 });
  // Rain and sunset show before a round, for a rounded position only.
  const outlook = page.locator('.outlook');
  await outlook.getByText(/^Rain likely from \d+ [AP]M$/).waitFor();
  assert.match(await outlook.innerText(), /Up to 80% chance in the next 4½ hours, possible from \d+ [AP]M\s+(Sunset|The sun set at) \d+(:\d\d)? [AP]M/);
  assert.ok(forecastsAsked.every((u) => /latitude=-?\d+\.\d\d&longitude=-?\d+\.\d\d&/.test(u)), 'only a rounded position is sent');
  const panelHeight = async () => (await outlook.boundingBox()).height;
  const withRain = await panelHeight();
  await shot('2-downloaded');
  await button('Back').click(); // Heights still arrive after he leaves.

  // Ground heights follow in the background.
  await page.waitForFunction(
    () => new Promise((done) => {
      const open = indexedDB.open('claude-caddie');
      open.onsuccess = () => {
        const db = open.result;
        const all = db.transaction([...db.objectStoreNames]).objectStore(db.objectStoreNames[0]).getAll();
        all.onsuccess = () => { db.close(); done(['stepLat', 'downhillDeg'].every((t) => JSON.stringify(all.result).includes(t))); };
      };
    }),
  );

  // Airplane mode from here, including closing and reopening the app.
  online = false;
  blocked.length = 0;
  await page.reload();
  await page.getByText('Start round').click();
  await outlook.getByText("Couldn't get the forecast").waitFor();
  assert.equal(await panelHeight(), withRain, 'a rain warning must not move the courses');
  const playAt = await page.getByText('Play', { exact: true }).boundingBox();
  await context.setOffline(true);
  await outlook.getByText('No connection to check the forecast').waitFor();
  assert.match(await outlook.innerText(), /Rain unknown[^]*(Sunset|The sun set at) \d/, 'sunset needs no connection');
  assert.deepEqual(await page.getByText('Play', { exact: true }).boundingBox(), playAt, 'the courses must not move');
  await shot('2b-rain-unknown');
  await context.setOffline(false);
  await page.getByText('Play', { exact: true }).click();
  await stand(0);
  assert.equal(await outlook.count(), 0, 'nothing about rain or sunset during a round');
  await reads('Front 385', 'Center 400', 'Back 415', 'Water right 152 clear 205', '2 bunkers left');
  assert.ok(await page.locator('.hm-photo').count(), 'photos show without a connection');
  const inPanel = (scale) => page.locator('div.hm-green').evaluate((panel, scale) => {
    // The phone's text size setting makes text bigger, but not the boxes around it.
    const all = [...panel.querySelectorAll('b, small')];
    const sizes = all.map((e) => parseFloat(getComputedStyle(e).fontSize));
    all.forEach((e, i) => (e.style.fontSize = `${sizes[i] * scale}px`));
    const text = document.createRange();
    const fits = all.every((e) => (text.selectNodeContents(e), text.getBoundingClientRect().right <= panel.getBoundingClientRect().right - 6));
    all.forEach((e) => (e.style.fontSize = ''));
    return fits;
  }, scale);
  for (const scale of [1, 1.3]) assert.ok(await inPanel(scale), `the numbers fit their panel with text ${scale} times the size`);
  const pin = await page.locator('.hm-pin').boundingBox();
  const numbers = await page.locator('.hm-panel').boundingBox();
  const head = await page.locator('.round-head').boundingBox();
  assert.ok(pin.x > numbers.x + numbers.width && pin.y > head.y + head.height, 'nothing covers the flag');
  await shot('3-tee');
  const map = await page.locator('.hm-picture svg').boundingBox();
  await page.touchscreen.tap(map.x + map.width / 2, map.y + map.height / 2);
  await reads('to center');
  await shot('4-tap-to-measure');

  // Map tools, all without a connection. Nothing but one button shows until he taps it.
  const sheet = page.getByRole('dialog');
  assert.equal(await page.locator('.hm-club, .hm-flag').count(), 0);
  await button('Tools').click();
  await sheet.getByText('First enter how far you hit each club').waitFor();
  await shot('4c-tools');
  await button('Set the flag').click();
  await sheet.getByText('High at the back right, low at the front left. It falls about 2%.').waitFor();
  const green = await page.locator('.gs-map svg').boundingBox();
  const middle = [green.x + green.width / 2, green.y + green.height / 2];
  await page.touchscreen.tap(green.x + 8, green.y + 8);
  await sheet.getByText('Tap where you see the flag.').waitFor(); // Off the green, so nothing is saved.
  await page.touchscreen.tap(...middle);
  await sheet.getByText('400 yd to your flag spot').waitFor();
  await page.mouse.move(middle[0] + 60, middle[1] + 90);
  await page.mouse.down();
  await page.mouse.move(middle[0] + 60, middle[1] + 20, { steps: 5 });
  await page.mouse.up();
  await sheet.getByText(/^40[5-9] yd to your flag spot$/).waitFor();
  await shot('4d-set-the-flag');
  await button('Done').click();
  await reads('Flag spot 40', 'to flag spot');
  assert.equal(await page.locator('.hm-flag').count(), 1);
  await shot('4e-flag-on-the-map');
  await page.reload(); // Closing the app doesn't lose it.
  await stand(200);
  await reads('Flag spot 20', 'Center 200');
  await stand(200, 0, 18);
  await reads('Flag spot 20', '±20 yd');
  await stand(200);

  // The arrow turns the other way as the phone turns.
  const turnPhone = (deg) => page.evaluate((alpha) =>
    window.dispatchEvent(new DeviceOrientationEvent('deviceorientationabsolute', { alpha, beta: 30, gamma: 0, absolute: true })), (360 - deg) % 360);
  await button('Tools').click();
  await button('Point me to the green').click();
  await page.waitForTimeout(100);
  await turnPhone(270);
  await sheet.getByText('Turn right').waitFor();
  assert.match(await page.locator('.fg-arrow path').getAttribute('transform'), /^rotate\((89|90)\./);
  await shot('4f-point-to-green');
  await turnPhone(2);
  await sheet.getByText('Straight ahead').waitFor();
  await shot('4g-straight-ahead');
  await button('Close').click();
  await button('Tools').click();
  await button('Point me to the green').click();
  await stand(200); // The browser's GPS goes quiet if he stands still.
  await sheet.getByText("This phone's compass isn't working.").waitFor(); // Nothing is reported this time.
  await button('Close').click();
  await button('Tools').click();
  await button('Move the flag').click();
  await button('Remove flag').click();
  await button('Done').click();
  assert.ok(!(await page.locator('.map').innerText()).includes('Flag spot'));
  await page.getByLabel('Next hole').click();
  await button('Tools').click();
  await button('Set the flag').click();
  await sheet.getByText("Can't tell which way this green slopes.").waitFor();
  await shot('4h-slope-unknown');
  await button('Done').click();
  await page.getByLabel('Previous hole').click();

  const conditions = page.getByLabel('Conditions', { exact: true });
  await stand(0);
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
  const lineFits = await conditions.evaluate((e) => {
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
  assert.ok(lineFits, 'the conditions line must fit');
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
  await shot('7e-suggestion');
  // Club lines: only when he asks, only from a good position, and they stay on for the next hole.
  await button('Tools').click();
  await page.getByRole('switch', { name: 'Club distances on the map' }).click();
  assert.equal(await page.locator('.hm-club').count(), 2);
  await reads('Example Long 170', 'Example Short 150');
  await shot('7e2-club-lines');
  await stand(250, 0, 18);
  assert.equal(await page.locator('.hm-club').count(), 0);
  await reads('Club lines need a better GPS position.');
  await stand(0);
  assert.equal(await page.locator('.hm-club').count(), 2);
  await shot('7e3-club-lines-from-the-tee');
  await stand(250);
  await button('Tools').click();
  await page.getByRole('switch', { name: 'Club distances on the map' }).click();
  assert.equal(await page.locator('.hm-club').count(), 0);
  // A smaller window, such as split screen: the center number and the buttons still show.
  for (const [width, height] of [[360, 640], [412, 520], [412, 450]]) {
    await page.setViewportSize({ width, height });
    await page.waitForTimeout(300);
    const dock = await page.locator('.dock').boundingBox();
    const mark = await page.getByText('Mark shot').boundingBox();
    await shot(`7f-window-${width}x${height}`);
    for (const number of await page.locator('div.hm-green b').all()) {
      const { y, height } = await number.boundingBox();
      assert.ok(y + height <= dock.y, `the ${width}x${height} window hides a distance`);
    }
    assert.ok(mark.y + mark.height <= height, `the ${width}x${height} window hides the buttons`);
    const listed = await page.locator('.hm-hazards').evaluate((list) =>
      [...list.children].filter((li) => li.getBoundingClientRect().left < list.getBoundingClientRect().right - 1).length);
    assert.equal(await page.locator('.hm-badge').count(), listed, 'every number on the map is in the list');
  }
  await page.setViewportSize({ width: 412, height: 870 });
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
  await page.getByRole('button', { name: /Hole 1, par 4/ }).click();
  assert.equal(await page.locator('.review-map .hm-shot path').count(), 1);
  assert.equal(await page.locator('.review-map div.hm-green').first().isVisible().catch(() => false), false);
  await shot('8-review');

  // Shots he forgot: tapped in on the map, put in playing order, and never given a distance.
  await page.getByText('230 yd').waitFor();
  await button('6 strokes').click();
  await button('2 putts').click();
  await page.getByText('3 shots are missing').waitFor();
  const tapMap = async (share) => {
    await button('Show a missing shot on the map').click();
    const { x, y, width, height } = await page.locator('.review-map svg').boundingBox();
    await shot(`8b-where-was-it-${share * 100}`);
    await page.touchscreen.tap(x + width / 2, y + height * share);
  };
  await tapMap(0.35);
  await page.getByText('· No end marked').waitFor();
  await shot('8c-placed');
  await button('Example Short').click();
  await button('Done').click();
  await tapMap(0.6);
  await page.getByText('Shown on the map, so not measured').first().waitFor();
  await button('Example Long').click();
  await button('Move it on the map').click();
  await button('Cancel').click();
  await button('Done').click();
  await page.getByText('1 shot is missing').waitFor();
  const listed = await page.locator('.list li').allInnerTexts();
  assert.deepEqual(listed.map((t) => t.replace(/\s+/g, ' ').replace(/ ›$/, '')), [
    '1. Choose club 230 yd', '2. Example Long Shown on the map, so not measured', '3. Example Short No end marked',
  ]);
  await shot('8d-filled-in');
  await button('5 strokes').click();
  assert.equal(await page.getByText('missing').count(), 0);
  await button('4 strokes').click();
  await page.getByText('You marked 1 more shot than').waitFor();
  await button('5 strokes').click();
  // Looking for weather is fine, as long as the round carries on without it.
  const needed = () => blocked.filter((u) => !u.startsWith('https://api.open-meteo.com/'));
  assert.deepEqual(needed(), [], 'a round must not need a connection');

  // A green missing from the map: he marks it once, and later rounds measure to it.
  const fits = async (name) => {
    const cut = await page.evaluate(() =>
      [...document.querySelectorAll('button')].filter((b) => b.scrollWidth > b.clientWidth + 1 || b.offsetHeight < 48).map((b) => b.textContent));
    assert.deepEqual(cut, [], name);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${name} is too wide`);
    await shot(name);
  };
  const finish = async () => {
    await page.getByLabel('Scorecard').click();
    await page.getByText('Finish round').click();
    await page.getByText(/Finish anyway/).click();
    await page.getByLabel('Back', { exact: true }).click();
    await page.getByText('Start round').waitFor();
    await page.waitForTimeout(300); // Saving finishes just after the tap, and some steps reload the page next.
  };
  await page.goto('http://localhost:4198/');
  // The same page late in the afternoon (the made-up course is at 40 degrees west), and after dark.
  for (const [name, time, words] of [
    ['8b-short-of-daylight', '2026-10-15T16:20:00Z', /Time for about \d+ holes at 15 minutes a hole/],
    ['8c-after-dark', '2026-10-15T22:30:00Z', /No daylight left today/],
  ]) {
    const later = await context.newPage();
    await later.clock.install({ time: new Date(time) });
    await later.goto('http://localhost:4198/');
    await later.getByText('Start round').click();
    await later.locator('.outlook').getByText(words).waitFor();
    assert.ok(await later.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${name} is too wide`);
    await later.screenshot({ path: join(out, `${name}.png`) });
    await later.close();
  }
  await page.getByText('Start round').click();
  await button('Options for').click();
  await fits('9-options');
  await button('Course and slope rating').click();
  await page.getByLabel('Rating', { exact: true }).fill('71.4');
  await page.getByLabel('Slope').fill('128');
  await button('Save rating').click();
  await page.getByText('Enter the one for nine holes').waitFor();
  await page.getByLabel('Rating', { exact: true }).fill('35.7');
  await fits('10-rating');
  await button('Save rating').click();
  await page.getByText('35.7 / 128').waitFor();
  await button('Pars').click();
  await button('Hole 4, par 4').click();
  await button('Hole 4, par 5').waitFor();
  await fits('11-pars');
  await button('Pars').click();
  await button('Start on hole 1').click();
  await button('Start on 3', true).click();
  await fits('12-start-hole');
  await button('Play 9 holes').click();
  await page.getByText('Hole 3', { exact: true }).waitFor();
  await stand(515, 380, 25);
  await button('On the green?').click();
  await page.getByText('Waiting for a good GPS reading').waitFor();
  assert.ok(await button('Mark the middle here').isDisabled(), 'a weak position must not be marked');
  await stand(0, 400);
  await page.getByText(/finishing \d+ yd from you/).waitFor();
  await fits('13-mark-far-from-green');
  await stand(520, 380);
  await button('Mark the middle here').click();
  await stand(320, 380);
  await reads('Center, your mark 200');
  assert.match((await conditions.innerText()).replace(/\s+/g, ' '), /^200 plays like \d+ /, 'hills count for a green he marked');
  await fits('14-marked-green');
  await page.getByLabel('Next hole').click();
  await page.getByText('Par 5').waitFor();
  await finish();
  await page.reload();
  await page.getByText('Start round').click();
  assert.ok(!(await page.locator('.cp').innerText()).includes('No green distances'));
  await page.getByText('Play', { exact: true }).click();
  await page.getByLabel('Next hole').click();
  await page.getByLabel('Next hole').click();
  await stand(320, 380);
  await reads('Center, your mark 200');
  await finish();

  // A course with no map at all is remembered too.
  await page.getByText('Start round').click();
  await page.getByPlaceholder('Course name (optional)').fill('Example Meadow');
  await button('18 holes', true).click();
  await stand(0, 2000);
  await reads('No map for this course');
  await fits('15-no-map');
  await button('On the green?').click();
  await button('Mark the middle here').click();
  await button('Score', true).click();
  await button('Not a par 4').click();
  await button('Raise Par').click();
  await button('Close').click();
  await finish();
  await page.reload();
  await stand(150, 2000);
  await page.getByText('Start round').click();
  await page.getByText('18 holes · par 73 · no map').waitFor();
  await fits('16-your-courses');
  await button('Options for Example Meadow').click();
  await button('Back 9').click();
  await button('Start on hole 10').waitFor();
  await button('Front 9').click();
  await button('Play 9 holes').click();
  await page.getByText('Par 5').waitFor();
  await stand(150, 2000);
  await reads('Center, your mark 150');
  await fits('17-no-map-marked');
  await button('Change green mark').click();
  await page.getByText('The mark is 150 yd from you').waitFor();
  await button('Move the mark').click();
  await page.getByText('That moves the mark 150 yd').waitFor();
  await fits('18-change-mark');
  await button('Remove the mark').click();
  await button('Tap again to remove it').click();
  await reads('No map for this course');
  await finish();

  // Reaching the next tee changes holes, and asks for a score he forgot.
  // The simulated GPS only reports when it is set, so set it every second as the phone would.
  const stay = async (seconds, ...where) => {
    for (let i = 0; i < seconds; i++) {
      await context.setGeolocation(spot(...where));
      await page.waitForTimeout(1000);
    }
  };
  const smallWindows = async (name) => {
    for (const [width, height] of [[360, 640], [412, 520], [412, 450]]) {
      await page.setViewportSize({ width, height });
      await page.waitForTimeout(300);
      const dock = await page.locator('.dock').boundingBox();
      await shot(`${name}-${width}x${height}`);
      for (const number of await page.locator('div.hm-green b').all()) {
        const box = await number.boundingBox();
        assert.ok(box.y + box.height <= dock.y, `the ${width}x${height} window hides a distance after moving on`);
      }
    }
    await page.setViewportSize({ width: 412, height: 870 });
  };
  const onHole = (n) => page.locator('.hole-name').getByText(`Hole ${n}`, { exact: true }).waitFor();
  await page.getByText('Start round').click();
  await button('Example Links of the').click();
  await onHole(1);
  await stand(0);
  await stay(2, 400);
  await stay(6, 400, 200);
  await page.getByText('Moved to hole 2. Hole 1 has no score.').waitFor();
  await onHole(2);
  await stand(400, 200);
  await reads('Center 160');
  await fits('21-moved-to-next-hole');
  await smallWindows('21-window');
  await button('Add score').click();
  await page.getByLabel('Hole 1 score').waitFor();
  await button('5 strokes').click();
  await fits('22-missed-score');
  await button('Back to hole 2').click();
  // Taking it back sticks, even though he is still standing on that tee.
  await button('Back to hole 1').click();
  await stay(6, 400, 200);
  await onHole(1);
  await stand(400, 100);
  await stay(6, 400, 200);
  await onHole(2);
  assert.equal(await page.getByText('has no score').count(), 0);
  // The third tee without going near the second green: it asks, and a shot already marked there goes along.
  await stay(6, 0, 400);
  await page.getByText('Are you on hole 3 now?').waitFor();
  await onHole(2);
  await fits('23-asks');
  await button('Not yet').click();
  await stay(6, 0, 400);
  assert.equal(await page.getByText('Are you on hole 3 now?').count(), 0);
  await stand(100, 300);
  await stay(6, 0, 400);
  await page.getByText('Are you on hole 3 now?').waitFor();
  await stay(1, 0, 400);
  await page.getByText('Mark shot').click();
  await button('Close').click();
  await button('Go to hole 3').click();
  await onHole(3);
  await page.getByText('Hole 2 has no score.').waitFor();
  await page.getByText('Shot 1').waitFor();
  await fits('24-took-the-shot-along');
  await page.getByText('Mark shot').click();
  await button('Close').click();
  await stay(2, 100, 400);
  await fits('25-still-no-score');
  await smallWindows('25-window');
  await finish();
  // With the switch off, it leaves the holes to him.
  await button('Settings').click();
  await page.getByRole('switch', { name: 'Move to the next hole by itself' }).click();
  await button('Back').click();
  await page.getByText('Start round').click();
  await button('Example Links of the').click();
  await stand(400);
  await stay(6, 400, 200);
  await onHole(1);
  await finish();
  assert.deepEqual(needed(), [], 'a round must not need a connection');

  // He can't remove a course while playing it.
  await page.getByText('Start round').click();
  await button('Example Meadow').click();
  await page.getByText('Hole 1', { exact: true }).waitFor();
  await button('Scorecard').click();
  await button('Main menu').click();
  await button('Courses', true).click();
  await button('Example Meadow').click();
  await page.getByText('Finish the round you have going').waitFor();
  assert.equal(await page.getByText('Remove this course').count(), 0);
  await button('Close').click();
  await button('Resume round').click();
  await finish();

  // A search that fails while he is on another menu still says so when he comes back.
  await button('Courses', true).click();
  await page.setViewportSize({ width: 412, height: 520 }); // Split screen.
  await page.waitForTimeout(200);
  assert.ok(await page.getByLabel('Main menu').isVisible(), 'split screen keeps the menu');
  await page.setViewportSize({ width: 412, height: 870 });
  await page.getByLabel('Course name').fill('Example');
  await page.setViewportSize({ width: 412, height: 520 }); // The keyboard opens.
  await page.getByLabel('Main menu').waitFor({ state: 'hidden' });
  await page.setViewportSize({ width: 412, height: 870 });
  let release;
  held = new Promise((done) => (release = done));
  await button('Search', true).click();
  await page.getByText('Searching').waitFor();
  await button('Stats', true).click();
  release();
  await button('Courses', true).click();
  await page.locator('.cp .notice').waitFor({ timeout: 20_000 });
  assert.match(blocked.pop(), /nominatim/); // The one connection he asked for.
  await button('Home', true).click();

  // The Courses tab: the same courses, their history, and the same way to start.
  await button('Courses', true).click();
  await fits('19-courses');
  await button('Example Meadow').click();
  await page.getByText('Rounds here').waitFor();
  await fits('20-course');
  await button('Play 18 holes').click();
  await page.getByText('Hole 1', { exact: true }).waitFor();
  await finish();
  assert.deepEqual(needed(), [], 'a round must not need a connection');
  assert.deepEqual(crashes, []);
  console.log(`Course check passed. Pictures are in ${out}`);
} catch (error) {
  await browser.contexts()[0]?.pages()[0]?.screenshot({ path: join(out, 'failed.png') });
  throw error;
} finally {
  await browser.close();
  await server.close();
  await tools.close();
}
