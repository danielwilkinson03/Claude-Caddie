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
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2' };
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
    small: [...document.querySelectorAll('button')].filter((b) => b.getClientRects().length).filter((b) => b.offsetHeight < 48 || b.offsetWidth < 44).map((b) => b.textContent),
    cut: [...document.querySelectorAll('button')].filter((b) => b.scrollWidth > b.clientWidth + 1).map((b) => b.textContent),
  }));
  assert.deepEqual(bad, { wide: false, small: [], cut: [] }, name);
  await page.screenshot({ path: `screens/${name}.png` });
};

/** Three rounds with every shot marked, on a course without a map: a flag he placed says where each green is. */
function fullyMarkedRounds() {
  const pars = [4, 4, 3, 5, 4, 4, 3, 5, 4, 4, 4, 3, 5, 4, 4, 3, 5, 4];
  const lengths = { 3: 160, 4: 390, 5: 510 };
  // Where each shot is hit from, in yards from the tee. A 7 on a par 4, for example, has one chip too many.
  const shots = { 3: [0, 145], 4: [0, 215, 360], 5: [0, 215, 385, 490] };
  const rounds = [0, 1, 2].map((r) => ({
    id: `marked-${r}`,
    courseId: null,
    courseName: 'Marked Links',
    startedAt: Date.now() - (3 - r) * 3_600_000,
    finishedAt: Date.now() - (3 - r) * 3_600_000 + 1,
    holes: pars.map((par, i) => ({ number: i + 1, par })),
    currentHole: 18,
    scores: Object.fromEntries(
      pars.map((par, i) => {
        const putts = i % 6 === r ? 3 : 2;
        const penalties = i % 9 === 4 ? 1 : 0;
        return [i + 1, { strokes: shots[par].length + putts + penalties, putts, penalties, firstPutt: putts === 3 ? '20to40' : '5to10' }];
      }),
    ),
    shots: pars.flatMap((par, i) =>
      shots[par].map((yards, s) => ({
        id: `marked-${r}-${i}-${s}`, hole: i + 1, club: null, start: { lat: yards * YARD, lon: 0, accuracyM: 4, at: s }, end: null, at: i * 10 + s,
      })),
    ),
    flags: Object.fromEntries(pars.map((par, i) => [i + 1, { lat: lengths[par] * YARD, lon: 0 }])),
  }));
  const docs = rounds.map((value) => ({ collection: 'rounds', id: value.id, value }));
  return { app: 'claude-caddie', version: 4, exportedAt: Date.now(), docs };
}

async function restore(file) {
  await tap('Settings');
  await page.locator('input[type=file]').setInputFiles({ name: 'backup.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(file)) });
  await tap('Restore', true);
  await see('Backup restored.');
  await tap('Back');
}

/** 24 rounds with a rating of 72 and slope of 113, so each differential is simply the strokes over 72. */
function madeUpRounds() {
  const DAY = 86_400_000;
  const overs = [24, 22, 25, 21, 23, 20, 22, 24, 19, 21, 23, 18, 20, 22, 17, 19, 21, 16, 18, 20, 15, 17, 19, 14];
  const pars = [4, 4, 3, 5, 4, 4, 3, 5, 4, 4, 4, 3, 5, 4, 4, 3, 5, 4];
  const holes = pars.map((par, i) => ({ number: i + 1, par, strokeIndex: ((i * 7) % 18) + 1 }));
  const fix = (yards) => ({ lat: yards * YARD, lon: 0, accuracyM: 4, at: 0 });
  const lengths = { Driver: 240, '3 Wood': 215, '5 Iron': 175, '7 Iron': 150, '9 Iron': 125, PW: 110 };
  const clubs = Object.keys(lengths).map((name, order) => ({ id: `x${order}`, name, carryYards: null, order: 20 + order }));
  const rounds = overs.map((over, r) => ({
    id: `made-up-${r}`,
    courseId: null,
    courseName: r % 2 ? 'Example Links' : 'Sample Creek Golf Club',
    startedAt: Date.now() - (30 - r) * 6 * DAY,
    finishedAt: Date.now() - (30 - r) * 6 * DAY + 1,
    holes,
    currentHole: 18,
    scores: Object.fromEntries(
      holes.map((h, i) => {
        const at = (i * 5 + r) % 18;
        const strokes = h.par + (at < over - 18 ? 2 : at < over ? 1 : 0);
        const fairway = h.par === 3 ? null : ['hit', 'left', 'hit', 'right', 'right'][(i + r) % 5];
        return [h.number, { strokes, putts: (i + r) % 9 ? 2 : 3, penalties: (i + r) % 13 ? 0 : 1, fairway }];
      }),
    ),
    shots: clubs.slice(0, r < 3 ? 6 : 5).map((club, i) => ({
      id: `made-up-${r}-${i}`,
      hole: i + 1,
      club: club.id,
      start: fix(0),
      end: fix(lengths[club.name] + ((r * 7 + i * 3) % 25) - 12),
      at: r * 100 + i,
    })),
    tee: { rating: 72, slope: 113 },
  }));
  const docs = [
    ...clubs.map((value) => ({ collection: 'clubs', id: value.id, value })),
    ...rounds.map((value) => ({ collection: 'rounds', id: value.id, value })),
  ];
  return { app: 'claude-caddie', version: 2, exportedAt: Date.now(), docs };
}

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
await tap('Home', true);
await see('Download a course');
assert.equal(await page.getByText('Add your clubs').count(), 0, 'a finished step goes away');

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
await tap('First putt 20 to 40 feet');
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

// The volume button does nothing until he turns it on. Then it works without looking, and a slip is easy to undo.
const volume = () => page.evaluate(() => dispatchEvent(new KeyboardEvent('keydown', { key: 'AudioVolumeUp' })));
const sheets = () => page.getByRole('dialog').count();
await volume();
await page.waitForTimeout(200);
assert.equal(await sheets(), 0, 'the volume button is off to begin with');
await tap('Scorecard');
await tap('Main menu');
await tap('Settings');
await page.getByRole('switch', { name: 'Mark shots with the volume button' }).tap();
await shot('10a-settings-switches');
await tap('Back');
await volume();
await tap('Resume round');
await see('Shot 1');
await volume();
await see('Shot 2 marked');
await volume(); // Pressed twice by mistake.
await shot('10a-volume-button');
await tap('Remove this shot');
await see('Shot 1 · Driver');
await page.waitForTimeout(3000);
await volume();
await see('Shot 2 marked');
await tap('Remove this shot');
await tap('Score', true);
await page.waitForTimeout(3000);
await volume(); // Squeezed while entering a score.
await see('Hole 2 score');
await tap('Close');
await see('Shot 1 · Driver');
await tap('Scorecard');
await tap('Main menu');
await tap('Settings');
await page.getByRole('switch', { name: 'Mark shots with the volume button' }).tap();
await tap('Back');
await tap('Resume round');

// Leaving mid-round: the menus are all there, and the way back is on every one of them.
await tap('Scorecard');
await tap('Main menu');
await tap('Resume round');
await see('Hole 2');
await tap('Scorecard');
await tap('Main menu');
await shot('10b-home-mid-round');
await tap('Courses', true);
await shot('10c-courses-mid-round');
await tap('Resume round');

// Closing the app mid-round loses nothing, and it reopens on the same hole.
await page.reload();
await see('Hole 2');
await see('Shot 1 · Driver');
await tap('Previous hole');
await see('Score 4');
await tap('Score 4');
await tap('Other scores');
await tap('8 strokes');
await shot('10d-other-scores');
await tap('5 strokes');
await tap('Close');
await tap('Scorecard');
await see('5 strokes, 2 putts, 1 of 18 holes scored');
await shot('11-scorecard');
await tap('Finish round');
await tap('17 holes have no score');
await see('Ask Claude about this round'); // Finishing opens the round itself.
await see('Three quick questions');
await shot('11b-questions');
await page.getByLabel('What felt good?').fill('Putting, and I stayed patient after a bad start.');
// Leaving halfway keeps what he typed, and he can carry on later.
await page.reload();
await tap('Rounds', true);
await tap('Example Links');
await see('Putting, and I stayed patient');
await tap('Change your answers');
await page.getByLabel('How were you playing?').fill('Tired');
await tap('Done', true);
await shot('12-finished-round');
await tap('Hole 1, par 4');
await see('Add a shot I forgot');
await tap('6 strokes');
await see('2 shots are missing');
await shot('13-fix-finished-hole');
await tap('5 strokes');
await tap('Back');
await tap('Fill in shots you forgot');
await tap('Next ›');
await see('Hole 2');
await tap('Back');
await see('5 strokes, 2 putts, 1 of 18 holes scored');
// The handicap needs the rating, and it can be added to a finished round.
await tap('Course and slope rating');
await page.getByLabel('Rating', { exact: true }).fill('71.4');
await page.getByLabel('Slope').fill('128');
await shot('12b-round-rating');
await tap('Save rating');
await see('71.4 / 128');
await page.reload();
await see('Start round');
await tap('Rounds', true);
await tap('Example Links');
await see('5 strokes, 2 putts');
await tap('Back');

// Statistics: honest with one short round, then right with a backup of made-up rounds.
await tap('Stats', true);
await see('Not enough rounds yet');
await see('Play 10 more rounds');
await shot('13-stats-too-few');
await tap('Home', true);
await tap('Settings');
await shot('13b-settings');
await page.locator('input[type=file]').setInputFiles({
  name: 'backup.json',
  mimeType: 'application/json',
  buffer: Buffer.from(JSON.stringify(madeUpRounds())),
});
await tap('Restore', true);
await see('Backup restored.');
await tap('Back');
await see('Last round');
await shot('14-home-with-rounds');
await tap('Ask Claude');
await shot('14b-ask-claude-home');
await tap('Back');
await tap('Stats', true);
await see('From your best 8 rounds of the last 20.');
assert.equal(await page.locator('.handicap .hero').textContent(), '16.8'); // The lowest 8 of the last 20 average 16.75.
await shot('15-stats-overview');
await page.getByText("How it's worked out").tap();
await page.getByRole('heading', { name: 'Scores', exact: true }).evaluate((h) => h.scrollIntoView());
await shot('15b-stats-scores');
await tap('Scoring', true);
await see('From your last 20 rounds.');
await shot('15c-stats-scoring');
await tap('Last 5', true);
await see('From your last 5 rounds.');
await tap('All', true);
await see('From your last 25 rounds.');
await page.getByRole('group', { name: 'Statistics' }).getByRole('button', { name: 'Clubs' }).tap();
await shot('15d-stats-clubs');

// The rounds list: by month, best first, and one course at a time. It is as he left it after opening a round.
await tap('Rounds', true);
await shot('16-rounds');
await tap('Best', true);
await page.getByLabel('Course', { exact: true }).selectOption('Sample Creek Golf Club');
await see('Fewest over par first');
assert.match(await page.locator('.round-row').first().innerText(), /\+15$/); // The lowest of the made-up rounds there.
await shot('16b-rounds-best');
await page.locator('.round-row').first().tap();
await shot('16c-round');
await tap('Back');
await see('Fewest over par first');
await tap('Clubs', true);
await see('Biggest gap');
await shot('17-clubs');
await tap('7 Iron');
await page.getByRole('button', { name: 'Close' }).tap();
await tap('Home', true);
await see('Start round');

// Where strokes go: honest while too few shots are marked, then split once they are.
await tap('Stats', true);
await tap('Strokes', true);
await see('0 of the 18 holes it needs');
await see("don't add up to your score");
await see('What causes your big numbers');
await shot('18-strokes-too-few');
await tap('Overview', true);
await tap('Set a goal');
await see('The app suggests one once 18 holes');
await tap('Close');
await tap('Home', true);
await restore(fullyMarkedRounds());
await tap('Stats', true);
await tap('Strokes', true);
await see('From 54 of the');
await see(/costs? you the most/);
await shot('18b-strokes');
await page.getByRole('heading', { name: 'What causes your big numbers' }).evaluate((h) => h.scrollIntoView());
await see('Too many are unexplained');
await shot('18c-big-numbers');

// A goal: set it, see it on the home screen, and find it again after closing the app.
await tap('Overview', true);
await tap('Set a goal');
await page.getByRole('button', { name: 'Lower' }).tap();
await tap('Handicap');
await see('Handicap of');
await tap('Score', true);
await see('Suggested');
await tap('Putting');
await shot('19-set-goal');
await tap('Save goal');
await see('Working on putting');
await page.getByRole('heading', { name: 'Your goal' }).evaluate((h) => h.scrollIntoView());
await shot('19b-goal');
await page.reload();
await see('Goal: break');
await shot('19c-home-goal');
await tap('Goal: break');
await see('Change goal');
await tap('Home', true);

// A newer official version: offered on the home screen and in Settings, and never during a round.
const online = await browser.newContext({ viewport: { width: 410, height: 914 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
let tags = ['build-90', 'v1.0.70', 'v1.0.80'];
let refused = false;
await online.route('**/*', (route) => {
  const url = new URL(route.request().url());
  if (url.hostname === 'api.github.com')
    return route.fulfill({
      status: refused ? 403 : 200,
      json: url.pathname.includes('/git/') ? tags.map((t) => ({ ref: `refs/tags/${t}` })) : { assets: [{ name: 'claude-caddie.apk' }] },
      headers: { 'Access-Control-Allow-Origin': '*' },
    });
  if (url.origin !== ORIGIN) return route.abort();
  const file = url.pathname === '/' ? '/index.html' : url.pathname;
  return route.fulfill({ body: readFileSync(join('dist', file)), contentType: TYPES[extname(file)] });
});
const phone = await online.newPage();
phone.setDefaultTimeout(12_000);
// Stands in for Android, which is what knows the installed version.
await phone.addInitScript(() => {
  window.Capacitor = {
    PluginHeaders: [{ name: 'App', methods: [{ name: 'getInfo', rtype: 'promise' }, { name: 'addListener' }, { name: 'removeListener' }] }],
    nativePromise: async () => ({ id: 'caddie', version: '1.0.70', build: '70' }),
    nativeCallback: () => 'x',
  };
});
await phone.goto(ORIGIN);
const offer = phone.getByRole('link', { name: 'Get version 1.0.80' });
await offer.waitFor();
assert.match(await offer.getAttribute('href'), /releases\/download\/v1\.0\.80\/claude-caddie\.apk$/);
await phone.screenshot({ path: 'screens/20-update-home.png' });
await phone.getByRole('button', { name: 'Settings' }).tap();
await phone.getByText('Version 1.0.70').scrollIntoViewIfNeeded();
await offer.waitFor();
await phone.screenshot({ path: 'screens/20b-update-settings.png' });
await phone.getByRole('button', { name: 'Back', exact: true }).tap();
await phone.getByRole('button', { name: 'Start round' }).tap();
await phone.getByRole('button', { name: '18 holes' }).tap();
await phone.getByText('Hole 1').first().waitFor();
assert.equal(await offer.count(), 0, 'no update notice during a round');
await phone.getByRole('button', { name: 'Scorecard' }).tap();
await phone.getByRole('button', { name: 'Main menu' }).tap();
await phone.getByRole('button', { name: 'Resume round' }).first().waitFor();
assert.equal(await offer.count(), 0, 'nor in the menus until it is finished');
await phone.getByRole('button', { name: 'Settings' }).tap();
await phone.getByText('Version 1.0.70').waitFor();
assert.equal(await offer.count(), 0, 'nor in Settings');
tags = ['build-90', 'v1.0.70'];
await phone.reload();
await phone.getByRole('button', { name: 'Scorecard' }).tap();
await phone.getByRole('button', { name: 'Main menu' }).tap();
await phone.getByRole('button', { name: 'Settings' }).tap();
await phone.getByText('You have the newest version.').waitFor();
refused = true;
await phone.reload();
await phone.getByRole('button', { name: 'Scorecard' }).tap();
await phone.getByRole('button', { name: 'Main menu' }).tap();
await phone.getByRole('button', { name: 'Settings' }).tap();
await phone.getByText("Couldn't check for a newer one.").waitFor();

await browser.close();
assert.deepEqual(outside, [], 'nothing should need a connection');
assert.deepEqual(errors, [], 'no errors in the app');
console.log('All checks passed. Pictures are in screens/.');
