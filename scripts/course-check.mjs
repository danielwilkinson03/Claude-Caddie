// Plays a made-up course in a Pixel 9 Pro sized window with a simulated GPS position, then checks the distances
// on screen with every connection blocked. Part of `npm run screens`. Alone: `npm run build && npm run check:course`.
import assert from 'node:assert/strict';
import { execSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { createServer, preview } from 'vite';

const require = createRequire(import.meta.url);
let playwright;
try {
  playwright = require('playwright');
} catch {
  playwright = require(join(execSync('npm root -g').toString().trim(), 'playwright'));
}
const { chromium } = playwright;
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
    const query = new URLSearchParams(route.request().postData() ?? '').get('data') ?? '';
    const elements = query.includes('around:')
      ? [{ type: 'way', id: 1, tags: { name: 'Example Links of the Very Long Name Golf and Country Club' }, bounds: { minlat: 29.99, minlon: -40.01, maxlat: 30.01, maxlon: -39.99 } }]
      : fakeCourse.elements;
    return route.fulfill({ json: { elements }, headers: { 'access-control-allow-origin': '*' } });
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
  await stand(250, 5, 18);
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
  // The finished round shows its shots on the map.
  await page.getByLabel('Previous hole').click();
  await page.getByLabel('Previous hole').click();
  await page.getByLabel('Previous hole').click();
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
  assert.deepEqual(blocked, [], 'a round must not need a connection');
  assert.deepEqual(crashes, []);
  console.log(`Course check passed. Pictures are in ${out}`);
} finally {
  await browser.close();
  await server.close();
  await tools.close();
}
