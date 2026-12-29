// Plays with made-up friends and all three side games at Pixel 9 Pro size, with every connection blocked.
// Part of `npm run screens`. Alone: `npm run build && npm run check:games`. Pictures go to screens/games/.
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

const out = 'screens/games';
mkdirSync(out, { recursive: true });
const ORIGIN = 'https://localhost';
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2' };
const browser = await playwright.chromium.launch();
const context = await browser.newContext({ viewport: { width: 410, height: 914 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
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
page.setDefaultTimeout(8000);
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
await page.addInitScript(() =>
  addEventListener('DOMContentLoaded', () => {
    document.documentElement.style.setProperty('--safe-area-inset-top', '52px');
    document.documentElement.style.setProperty('--safe-area-inset-bottom', '24px');
  }),
);

const tap = (name, exact = false) => page.getByRole('button', { name, exact }).first().tap();
const see = (text) => page.getByText(text).first().waitFor();
const results = async () => (await page.getByRole('region', { name: 'Group' }).innerText()).replace(/\s+/g, ' ');
const reads = async (...wanted) => {
  const now = await results();
  for (const text of wanted) assert.ok(now.includes(text), `expected "${text}", saw "${now}"`);
};
const shot = async (name) => {
  const bad = await page.evaluate(() => ({
    wide: document.documentElement.scrollWidth > innerWidth,
    small: [...document.querySelectorAll('button')].filter((b) => b.getClientRects().length).filter((b) => b.offsetHeight < 48 || b.offsetWidth < 44).map((b) => b.textContent),
    cut: [...document.querySelectorAll('button')].filter((b) => b.scrollWidth > b.clientWidth + 1).map((b) => b.textContent),
  }));
  assert.deepEqual(bad, { wide: false, small: [], cut: [] }, name);
  await page.screenshot({ path: `${out}/${name}.png` });
};
const showCard = async (part) => page.getByText(part, { exact: true }).first().evaluate((e) => e.scrollIntoView({ block: 'start' }));
const onDisk = async (text) => {
  const saved = () =>
    page.evaluate(
      () =>
        new Promise((done) => {
          const open = indexedDB.open('claude-caddie', 1);
          open.onsuccess = () => {
            const all = open.result.transaction('docs').objectStore('docs').getAll();
            all.onsuccess = () => {
              open.result.close();
              done(all.result.filter((d) => d.collection === 'rounds').map((d) => d.json).join());
            };
          };
        }),
    );
  for (let tries = 0; !(await saved()).includes(text); tries++) {
    assert.ok(tries < 50, `never saved: ${text}`);
    await page.waitForTimeout(100);
  }
};
const LONG = 'Bartholomew Longname';

try {
  await page.goto(ORIGIN);

  // Alone: nothing about friends or games in the round.
  await tap('Start round');
  assert.equal(await page.getByLabel('Friend 1 name').count(), 0);
  await tap('18 holes');
  // Before the first score, the card still offers it, for a round started from Courses.
  await tap('Scorecard');
  await shot('00-add-friends');
  await page.getByRole('button', { name: "Add friends' scores" }).waitFor();
  await tap('Close');
  await tap('Score', true);
  assert.equal(await page.getByText('Friends', { exact: true }).count(), 0, 'no friends on the score panel');
  await tap('4 strokes');
  await tap('Go to hole 2');
  await tap('Scorecard');
  assert.equal(await page.getByRole('region', { name: 'Group' }).count(), 0, 'no group on the card');
  assert.equal(await page.getByText("Add friends' scores").count(), 0, 'and no offer once he is playing alone');
  await tap('Finish round');
  await tap('Finish anyway');
  await tap('Back');

  // With friends.
  await tap('Start round');
  await page.getByPlaceholder('Course name (optional)').fill('Example Links');
  await page.getByRole('switch', { name: 'Playing with others' }).tap();
  await shot('01-start-group');
  await page.getByLabel('Friend 1 name').fill('Ann');
  await tap('Add a friend');
  await page.getByLabel('Friend 2 name').fill(LONG);
  await tap('Skins');
  await tap('Match play');
  await tap('Nassau');
  await page.getByLabel('Friend 1 strokes').fill('2.4');
  await page.getByLabel('Friend 2 name').focus();
  assert.equal(await page.getByLabel('Friend 1 strokes').inputValue(), '2');
  await shot('02-start-games');
  await tap('18 holes');

  await tap('Score', true);
  await tap('4 strokes');
  await tap('Ann, 5 strokes', true);
  await page.locator('.sheet').evaluate((e) => e.scrollTo(0, 0));
  await shot('02b-score-top');
  await tap(`${LONG}, other scores`);
  await shot('03-other-scores');
  await tap(`${LONG}, 9 strokes`);
  await shot('04-scores');
  const next = await page.getByRole('button', { name: 'Go to hole 2' }).boundingBox();
  assert.ok(next.y + next.height <= 914 - 24, 'the next hole is in reach without scrolling');
  assert.ok((await page.locator('.sheet .nine').boundingBox()).height > 60, 'the nine is not squashed');
  await tap('Go to hole 2');
  await tap('Score', true);
  await tap('4 strokes');
  await tap('Ann, 5 strokes', true);
  await tap('Close');

  // No hole handicaps on a course without a map, so nothing is guessed until they are typed in.
  await tap('Scorecard');
  await reads('You 8 (E)', 'Ann 10 (+2)', `${LONG} 9 (+5)`, "this course doesn't have them all");
  await tap('Save hole handicaps');
  await see('Hole 1 needs a handicap from 1 to 18.');
  for (let i = 1; i <= 18; i++) await page.getByLabel(`Hole ${i} handicap`).fill(String(i));
  await shot('05-hole-handicaps');
  await tap('Save hole handicaps');
  // Ann's two strokes land on holes 1 and 2, so both are tied with him. The skins wait for the missing score.
  await reads('through hole 1', '1 skin carried', 'You and Ann Level after 2', "You're 1 up after 1", `${LONG} has no score on hole 2`);
  await shot('06-card');
  await showCard('Group');
  await shot('07-standings');

  // A mistyped hole handicap can be put right.
  await tap('Change hole handicaps');
  await page.getByLabel('Hole 2 handicap').fill('3');
  await page.getByLabel('Hole 3 handicap').fill('2');
  await tap('Save hole handicaps');
  await reads("You're 1 up after 2");
  await tap('Change hole handicaps');
  await page.getByLabel('Hole 2 handicap').fill('2');
  await page.getByLabel('Hole 3 handicap').fill('3');
  await tap('Save hole handicaps');
  await reads('Level after 2');

  // Closing the app loses nothing. The save finishes just after the tap, so wait until it is on disk.
  await onDisk('"number":2,"par":4,"strokeIndex":2');
  await page.reload();
  await tap('Scorecard');
  await reads('Ann 10 (+2)', 'Level after 2');
  await tap('Close');
  await tap('Score 4');
  await see('gets 1');
  await tap(`${LONG}, 5 strokes`);
  await tap('Go to hole 3');

  // Nobody ties again, so he wins every hole from here.
  for (let hole = 3; hole <= 18; hole++) {
    await see(`Hole ${hole}`);
    await tap('Score', true);
    await tap('4 strokes');
    await tap('Ann, 5 strokes', true);
    await tap(`${LONG}, 5 strokes`, true);
    await tap(hole < 18 ? `Go to hole ${hole + 1}` : 'See scorecard');
  }
  // One skin is tied on each of holes 1 and 2, and hole 3 collects them.
  await reads('You 72 (E)', 'Skins You 18 Ann 0', 'You and Ann You won 9 & 7', 'Front 9 You won 4 & 3', 'Back 9 You won 5 & 4');
  await showCard('Group');
  await shot('08-all-results');

  // Removing someone says what goes with them, and Cancel keeps it.
  await tap('Change group or games');
  await tap(`Remove ${LONG}`);
  await see(`Saving deletes the scores of ${LONG}`);
  await shot('09-change-group');
  await tap('Cancel');
  await reads(LONG);
  await tap('Finish round');
  await tap('Tap again to finish');
  await see('Ask Claude about this round');
  await shot('10-finished');
  await tap('Hole 3, par 4');
  await tap('Ann, 3 strokes', true);
  await tap('Back');
  await reads('You 15', 'Ann 3');
  await tap('Back');

  // The next round offers the same people, the course remembers its hole handicaps, and nine holes can't be a Nassau.
  await tap('Start round');
  await page.getByRole('switch', { name: 'Playing with others' }).tap();
  assert.equal(await page.getByLabel('Friend 2 name').inputValue(), LONG);
  await page.getByPlaceholder('Course name (optional)').fill('Example Links');
  await tap('9 holes');
  await see('Hcp 1');
  await tap('Scorecard');
  await reads('Skins Not started', 'A Nassau needs all 18 holes');
  await tap('Finish round');
  await tap('Finish anyway');
  await tap('Back');

  // Friends can be added to a round he started alone.
  await tap('Rounds', true);
  await page.locator('.round-row').last().tap();
  await tap("Add friends' scores");
  await tap('Save group');
  await tap('Hole 1, par 4');
  await tap('Ann, 5 strokes', true);
  await tap('Back');
  await reads('Ann 5 (+1)');
  assert.deepEqual(outside, [], 'nothing should need a connection');
  assert.deepEqual(errors, [], 'no errors in the app');
  console.log(`Group scores and side games work without a connection. Pictures are in ${out}/.`);
} catch (error) {
  await page.screenshot({ path: `${out}/failed.png` });
  throw error;
} finally {
  await browser.close();
}
