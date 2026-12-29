// Plays both ends of the free Claude connection on this computer: the real private service (server/) in Cloudflare's own runtime, the
// app in a Pixel 9 Pro sized window, and a stand-in for Claude that signs in with a code from the app and suggests a game plan. Claude
// itself isn't involved. Alone: `npm ci --prefix server && npm run build && npm run check:claude`. The golfer and course are made up.
import assert from 'node:assert/strict';
import { execSync } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { mkdirSync, mkdtempSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { createServer, preview } from 'vite';

const require = createRequire(import.meta.url);
let playwright;
try {
  playwright = require('playwright');
} catch {
  playwright = require(join(execSync('npm root -g').toString().trim(), 'playwright'));
}
const fromServer = createRequire(resolve('server/package.json'));
const { unstable_dev } = fromServer('wrangler');
const { Client, StreamableHTTPClientTransport } = fromServer('@modelcontextprotocol/client');

const out = 'screens/claude';
mkdirSync(out, { recursive: true });
const ORIGIN = 'http://localhost:4199/';
const tools = await createServer({ server: { middlewareMode: true }, appType: 'custom', logLevel: 'error' });
const { fakeCourse, fakeSpot } = await tools.ssrLoadModule('/src/course/fakeCourse.ts');
const { pack } = await tools.ssrLoadModule('/src/course/pack.ts');
const server = await preview({ preview: { port: 4199, strictPort: true }, logLevel: 'error' });
const worker = await unstable_dev(resolve('server/src/index.ts'), {
  config: resolve('server/wrangler.jsonc'),
  persistTo: mkdtempSync(join(tmpdir(), 'caddie-')),
  logLevel: 'error',
  experimental: { disableExperimentalWarning: true },
});
const service = `http://localhost:${worker.port}`;

/** Signs in the way the Claude app does, with the code he reads off his phone. */
async function signIn(code) {
  const callback = 'https://claude.ai/api/mcp/auth_callback';
  const verifier = randomBytes(32).toString('base64url');
  const registered = await fetch(`${service}/oauth/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ client_name: 'Claude', redirect_uris: [callback], token_endpoint_auth_method: 'none' }),
  });
  const { client_id } = await registered.json();
  const url = `${service}/authorize?${new URLSearchParams({
    response_type: 'code', client_id, redirect_uri: callback, state: 's', scope: 'golf:read offline_access',
    code_challenge: createHash('sha256').update(verifier).digest('base64url'), code_challenge_method: 'S256', resource: `${service}/mcp`,
  })}`;
  const form = await fetch(url);
  const handle = /name="handle" value="([^"]+)"/.exec(await form.text())[1];
  const approved = await fetch(url, {
    method: 'POST',
    redirect: 'manual',
    headers: { Cookie: form.headers.get('set-cookie').split(';')[0], Origin: service },
    body: new URLSearchParams({ handle, code }),
  });
  assert.equal(approved.status, 302, 'the code from the app signs Claude in');
  const tokens = await fetch(`${service}/oauth/token`, {
    method: 'POST',
    body: new URLSearchParams({
      grant_type: 'authorization_code', code: new URL(approved.headers.get('location')).searchParams.get('code'),
      client_id, redirect_uri: callback, code_verifier: verifier,
    }),
  });
  const client = new Client({ name: 'stand-in', version: '1' });
  const headers = { Authorization: `Bearer ${(await tokens.json()).access_token}` };
  await client.connect(new StreamableHTTPClientTransport(new URL(`${service}/mcp`), { requestInit: { headers } }));
  return async (name, args = {}) => (await client.callTool({ name, arguments: args })).content[0].text;
}

const browser = await playwright.chromium.launch();
try {
  const { lat, lon } = fakeSpot(0);
  const context = await browser.newContext({
    viewport: { width: 410, height: 914 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true,
    permissions: ['geolocation'], geolocation: { latitude: lat, longitude: lon, accuracy: 4 },
  });
  let online = true;
  await context.route(
    (url) => url.origin !== new URL(ORIGIN).origin,
    (route) => (online && route.request().url().startsWith(service) ? route.continue() : route.abort()),
  );
  const page = await context.newPage();
  page.setDefaultTimeout(8000);
  const crashes = [];
  page.on('pageerror', (e) => crashes.push(e.message));
  await page.addInitScript(() => {
    window.open = (url) => void (window.opened = String(url));
    addEventListener('DOMContentLoaded', () => {
      document.documentElement.style.setProperty('--safe-area-inset-top', '52px');
      document.documentElement.style.setProperty('--safe-area-inset-bottom', '24px');
    });
  });
  const button = (name, exact = false) => page.getByRole('button', { name, exact }).first();
  const text = async () => (await page.locator('#root').innerText()).replace(/\s+/g, ' ');
  const reads = async (...wanted) => {
    for (const t of wanted) await page.getByText(t).first().waitFor();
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
  /** What Android does when he comes back from the Claude app. */
  const comeBack = () => page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  const savedAdvice = () =>
    page.evaluate(
      () =>
        new Promise((done) => {
          const open = indexedDB.open('claude-caddie');
          open.onsuccess = () => {
            const db = open.result;
            const all = db.transaction(db.objectStoreNames[0]).objectStore(db.objectStoreNames[0]).getAll();
            all.onsuccess = () => {
              db.close();
              done(all.result.filter((d) => d.collection === 'advice').map((d) => JSON.parse(d.json).text));
            };
          };
        }),
    );

  // A phone with clubs, a course and one finished round.
  const name = 'Example Links of the Very Long Name Golf and Country Club';
  const course = { format: 1, id: 'way/1', name, downloadedAt: 1, elements: fakeCourse.elements.map(pack) };
  const clubs = [['Driver', 240], ['7 Iron', 150]].map(([club, carryYards], order) => ({ id: club, name: club, carryYards, order }));
  const round = {
    id: 'r1', courseId: 'way/1', courseName: name, startedAt: 1e12, finishedAt: 1e12 + 1, currentHole: 1, shots: [],
    holes: [{ number: 1, par: 4 }], scores: { 1: { strokes: 6, putts: 2, penalties: 1 } },
  };
  const docs = [
    { collection: 'courses', id: course.id, value: course },
    { collection: 'rounds', id: round.id, value: round },
    ...clubs.map((value) => ({ collection: 'clubs', id: value.id, value })),
  ];
  await page.goto(ORIGIN);
  await button('Settings').click();
  await page.locator('input[type=file]').setInputFiles({
    name: 'backup.json', mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify({ app: 'claude-caddie', version: 4, exportedAt: 1, docs })),
  });
  await button('Restore', true).click();
  await reads('Backup restored.');

  // Connects, and signs the stand-in for Claude in.
  await page.getByLabel('Address of your Claude service').fill(service);
  await button('Connect', true).click();
  await reads('Connected.');
  await button('Get a code').click();
  const claude = await signIn(await page.locator('.claude-code').textContent());
  assert.match(await claude('get_course_to_play'), /No course has been picked/);
  await button('Back').click();

  await button(/^Ask Claude/).click();
  await shot('1-ask-claude');
  await button(/^Game plan from Claude/).click();
  await page.waitForFunction(() => window.opened);
  const opened = new URL(await page.evaluate(() => window.opened));
  assert.equal(opened.origin, 'https://claude.ai');
  assert.match(opened.searchParams.get('q'), /game plan for Example Links/);

  // Claude reads the course and suggests a plan, with one invented distance.
  const { data } = JSON.parse(await claude('get_course_to_play'));
  assert.deepEqual(data.holes[0].greenFromTeeYards, { front: 385, center: 400, back: 415 });
  assert.equal(data.holes[0].hisScoresHere.averageStrokes, 6);
  assert.doesNotMatch(JSON.stringify(data), /"lat"|"lon"/);
  const left = data.holes[0].teeShots[0].leavesAboutYards;
  const plan = (hole, advice) => ({ kind: 'hole', courseId: data.courseId, hole, text: advice });
  const sent = await claude('suggest_advice', {
    suggestions: [
      plan(1, `**Driver**, left half. It leaves about ${left} yards. The water on the right starts at 152 yards.`),
      plan(2, 'Middle of the green. Anything 137 yards or more is fine.'),
      { kind: 'focus', text: 'Keep the ball in play off the tee. Penalties cost you the most.' },
      { kind: 'practice', text: 'Hit ten drives at a narrow target, then count how many stay in it.' },
    ],
  });
  assert.match(sent, /^Sent\./);
  await comeBack();
  await reads('Claude suggests', 'Hole 1', `It leaves about ${left} yards.`, 'What to work on', 'Practice idea');
  assert.ok(!(await text()).includes('137'), 'an invented distance never shows');
  assert.ok((await text()).includes('[distance left out]'));
  assert.deepEqual(await savedAdvice(), [], 'nothing is saved before he keeps it');
  await page.locator('.claude-advice').first().evaluate((e) => e.scrollIntoView({ block: 'center' }));
  await shot('2-suggestions');
  await button('Back').click();
  await reads('Claude has 4 suggestions');
  await shot('3-home');
  await button('Claude has 4 suggestions').click();

  // He answers without signal. It is saved at once, and the service hears about it later.
  online = false;
  await button('No thanks: Hole 2').click();
  await button('Keep all 3').click();
  await reads('Saved from Claude', 'Keep the ball in play off the tee.');
  await shot('4-saved');
  await page.waitForTimeout(500);
  assert.equal((await savedAdvice()).length, 3);
  online = true;
  await comeBack();
  await page.waitForFunction(() => localStorage.getItem('claude-answered') === '[]');
  assert.equal(await page.getByText('Claude suggests').count(), 0, 'answered suggestions never come back');

  // A better plan for hole 1 replaces the one he has.
  await claude('suggest_advice', { suggestions: [plan(1, '7 Iron off the tee. It leaves the water short of you.')] });
  await comeBack();
  await reads('Keeping this replaces the plan you have for this hole.');
  await button('Keep: Hole 1').click();
  await page.waitForTimeout(500);
  assert.equal((await savedAdvice()).filter((t) => t.includes('water')).length, 1);

  // With no signal, after closing and reopening the app: in the preview, and on the hole.
  await button('Back').click();
  online = false;
  await page.reload();
  await button('Courses', true).click();
  await button(/holes · par/).click();
  await button('Look at the holes').click();
  await reads('Game plan from Claude');
  await shot('5-course');
  await button('Hole 1, par 4').click();
  await shot('6-hole-preview');
  await button("Claude's plan for this hole").click();
  await reads('7 Iron off the tee.', 'Distances are from the tee');
  await shot('7-plan');
  await button('Close').click();
  await button('Next hole').click();
  await page.getByText('Hole 2', { exact: true }).waitFor();
  assert.equal(await button("Claude's plan for this hole").count(), 0, 'nothing on a hole without a plan');
  await button('All holes').click();
  await button('Back').click();
  await button('Home', true).click();
  await button('Start round').click();
  await page.getByText('Play', { exact: true }).click();
  await button('Ask Claude').waitFor();
  assert.ok(!(await text()).includes('7 Iron off the tee'), 'the plan stays off the hole screen until he asks');
  await button('Ask Claude').click();
  await reads('Your plan for hole 1', '7 Iron off the tee.');
  await shot('8-plan-in-round');

  assert.deepEqual(crashes, []);
  console.log(`Claude check passed. Pictures are in ${out}`);
} catch (error) {
  await browser.contexts()[0]?.pages()[0]?.screenshot({ path: join(out, 'failed.png') });
  throw error;
} finally {
  await browser.close();
  await server.close();
  await tools.close();
  await worker.stop();
}
