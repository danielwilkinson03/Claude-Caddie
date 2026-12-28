// Plays part of a round in the built app at Pixel 9 Pro size, with simulated GPS and no connection, checks the
// result, and saves pictures to screens/. Needs Playwright: `npm run screens`.
import assert from 'node:assert/strict';
import { execSync } from 'node:child_process';
import { mkdirSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { extname, join } from 'node:path';

const require = createRequire(import.meta.url);
let playwright;
try {
  playwright = require('playwright');
} catch {
  playwright = require(join(execSync('npm root -g').toString().trim(), 'playwright'));
}

const ORIGIN = 'https://localhost'; // The address Capacitor uses on the phone.
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png' };
const YARD = 0.9144 / 110_574.28; // Degrees of latitude in a yard at the equator.
mkdirSync('screens', { recursive: true });

const browser = await playwright.chromium.launch();
const context = await browser.newContext({
  viewport: { width: 410, height: 914 },
  deviceScaleFactor: 2,
  isMobile: true,
  hasTouch: true,
  permissions: ['geolocation'],
});
const outside = [];
await context.route('**/*', (route) => {
  const url = new URL(route.request().url());
  if (url.origin !== ORIGIN) {
    outside.push(url.href);
    return route.abort();
  }
  const file = url.pathname === '/' ? '/index.html' : url.pathname;
  try {
    return route.fulfill({ body: readFileSync(join('dist', file)), contentType: TYPES[extname(file)] });
  } catch {
    return route.fulfill({ status: 404 });
  }
});
await context.setOffline(true);

const page = await context.newPage();
page.setDefaultTimeout(12_000);
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => m.type() === 'error' && !/favicon/.test(m.text() + m.location().url) && errors.push(m.text()));
// Leave room for the status bar and gesture bar, as the phone does.
await page.addInitScript(() => {
  addEventListener('DOMContentLoaded', () => {
    document.documentElement.style.setProperty('--safe-area-inset-top', '52px');
    document.documentElement.style.setProperty('--safe-area-inset-bottom', '24px');
  });
});

const walkTo = (yards, accuracy = 4) => context.setGeolocation({ latitude: yards * YARD, longitude: 0, accuracy });
const tap = (name, exact = false) => page.getByRole('button', { name, exact }).first().tap();
const see = (text) => page.getByText(text).first().waitFor();
const shot = async (name) => {
  // Nothing may spill off the side of the screen, and every button must be big enough for a thumb.
  const bad = await page.evaluate(() => ({
    wide: document.documentElement.scrollWidth > innerWidth,
    small: [...document.querySelectorAll('button')].filter((b) => b.offsetHeight < 48 || b.offsetWidth < 44).map((b) => b.textContent),
    cut: [...document.querySelectorAll('button')].filter((b) => b.scrollWidth > b.clientWidth + 1).map((b) => b.textContent),
  }));
  assert.deepEqual(bad, { wide: false, small: [], cut: [] }, name);
  await page.screenshot({ path: `screens/${name}.png` });
};

await walkTo(0);
await page.goto(ORIGIN);
await shot('01-home');

await tap('Clubs');
await tap('Start with a common set');
await tap('7 Iron');
await page.getByLabel('Your usual distance, in yards').fill('150');
await shot('02-edit-club');
await tap('Save', true);
await see('150 yd');
await shot('03-clubs');
await tap('Back');

await tap('Start round');
await page.getByPlaceholder('Course name (optional)').fill('Example Links');
await shot('04-start');
await tap('18 holes');
await page.getByText('Finding GPS').waitFor({ state: 'hidden' });
await shot('05-hole');

await tap('Ask Claude');
await see("Claude can't see your golf data yet.");
await see('No connection. Claude needs signal');
await shot('05b-ask-claude');
await tap('Back');
await see('Hole 1');

await tap('Mark shot');
await shot('06-which-club');
await tap('Driver', true);
await walkTo(243);
await see('243 yd from you');
await shot('07-walking');
await tap('Mark shot');
await tap('7 Iron');
await walkTo(243 + 148);
await see('148 yd from you');
await tap('Ball is here');
await tap('Shot 2');
await see('243 yd');
await see('148 yd');
await shot('08-shots');
// A forgotten shot: the one before it no longer claims a distance, and deleting it brings the distance back.
await tap('2. 7 Iron');
await tap('Add a forgotten shot before this one');
await see('Shot 2');
await see('No GPS, so no distance');
await tap('9 Iron');
await tap('Mishit');
await shot('08b-fix-shot');
await tap('Done');
await see('No end marked');
await tap('2. 9 Iron');
await tap('Delete shot');
await tap('Tap again to delete');
await see('243 yd');
await tap('Close');

await tap('Score', true);
await tap('Fairway left');
await tap('2 putts');
await shot('08c-counted-score');
await tap('Score 4?');
await see('You marked 2 shots');
await shot('09-score');
await tap('Go to hole 2');
await see('Hole 2');

// Weak GPS: the shot is still saved, but no distance is shown for it.
await walkTo(500, 40);
await see('GPS is weak');
await tap('Mark shot');
await tap('Driver', true);
await see('Waiting for a good GPS reading');
await shot('10-weak-gps');
await see("this shot can't be measured");

// Closing the app mid-round loses nothing, and it reopens on the same hole.
await page.reload();
await see('Hole 2');
await see('Shot 1 · Driver');
await tap('Previous hole');
await see('Score 4');
await tap('Score 4');
await tap('5 strokes');
await tap('Close');
await tap('Scorecard');
await see('5 strokes, 2 putts, 1 of 18 holes scored');
await shot('11-scorecard');
await tap('Finish round');
await tap('17 holes have no score');
await tap('Rounds');
await tap('Example Links');
await shot('12-finished-round');
await tap('Hole 1, par 4');
await see('Add a shot I forgot');
await tap('6 strokes');
await shot('13-fix-finished-hole');
await tap('5 strokes');
await tap('Next ›');
await see('Hole 2');
await tap('Back');
await see('5 strokes, 2 putts, 1 of 18 holes scored');
await page.reload();
await see('Start round');
await tap('Rounds');
await see('5 (+1)');

await browser.close();
assert.deepEqual(outside, [], 'nothing should need a connection');
assert.deepEqual(errors, [], 'no errors in the app');
console.log('All checks passed. Pictures are in screens/.');
