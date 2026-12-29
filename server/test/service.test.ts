import { createHash, randomBytes } from 'node:crypto';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { unstable_dev, type Unstable_DevWorker } from 'wrangler';

// Runs the real service in Cloudflare's own runtime on this computer, and connects to it the
// way Claude does. All golf data here is made up.

const CALLBACK = 'https://claude.ai/api/mcp/auth_callback';
const PHONE = 'p'.repeat(43);
const OTHER_PHONE = 'q'.repeat(43);
let worker: Unstable_DevWorker;
let origin: string;

beforeAll(async () => {
  worker = await unstable_dev('src/index.ts', {
    config: 'wrangler.jsonc',
    persistTo: mkdtempSync(join(tmpdir(), 'caddie-')),
    logLevel: 'error',
    experimental: { disableExperimentalWarning: true },
  });
  origin = `http://${worker.address}:${worker.port}`;
}, 60_000);
afterAll(() => worker?.stop());

const phone = (method: string, path: string, body?: object, secret = PHONE) =>
  fetch(origin + path, { method, headers: { Authorization: `Bearer ${secret}` }, body: body && JSON.stringify(body) });

const getCode = async () => ((await (await phone('POST', '/phone/code')).json()) as { code: string }).code;

async function register(redirect = CALLBACK): Promise<string> {
  const response = await fetch(`${origin}/oauth/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ client_name: 'Claude', redirect_uris: [redirect], token_endpoint_auth_method: 'none' }),
  });
  return ((await response.json()) as { client_id: string }).client_id;
}

const verifier = randomBytes(32).toString('base64url');
async function openSignin(clientId: string, redirect = CALLBACK) {
  const query = new URLSearchParams({
    response_type: 'code',
    client_id: clientId,
    redirect_uri: redirect,
    state: 's',
    scope: 'golf:read offline_access',
    code_challenge: createHash('sha256').update(verifier).digest('base64url'),
    code_challenge_method: 'S256',
    resource: `${origin}/mcp`,
  });
  const url = `${origin}/authorize?${query}`;
  const response = await fetch(url);
  const html = await response.text();
  let cookie = '';
  let handle = '';
  const read = (from: Response, text: string) => {
    cookie = (from.headers.get('set-cookie') ?? '').split(';')[0]!;
    handle = /name="handle" value="([^"]+)"/.exec(text)?.[1] ?? '';
  };
  read(response, html);
  // Like a browser, uses whichever form came back last.
  const submit = async (code: string) => {
    const result = await fetch(url, {
      method: 'POST',
      redirect: 'manual',
      headers: { Cookie: cookie, Origin: origin },
      body: new URLSearchParams({ handle, code }),
    });
    if (result.status === 403) read(result, await result.clone().text());
    return result;
  };
  return { status: response.status, html, submit };
}

async function signIn(): Promise<{ access_token: string; refresh_token?: string }> {
  const clientId = await register();
  const page = await openSignin(clientId);
  const approved = await page.submit(await getCode());
  expect(approved.status).toBe(302);
  const location = new URL(approved.headers.get('location')!);
  expect(location.origin + location.pathname).toBe(CALLBACK);
  const tokens = await fetch(`${origin}/oauth/token`, {
    method: 'POST',
    body: new URLSearchParams({
      grant_type: 'authorization_code',
      code: location.searchParams.get('code')!,
      client_id: clientId,
      redirect_uri: CALLBACK,
      code_verifier: verifier,
    }),
  });
  expect(tokens.status).toBe(200);
  return (await tokens.json()) as { access_token: string; refresh_token?: string };
}

async function claude(token: string): Promise<Client> {
  const client = new Client({ name: 'test', version: '1' });
  await client.connect(
    new StreamableHTTPClientTransport(new URL(`${origin}/mcp`), {
      requestInit: { headers: { Authorization: `Bearer ${token}` } },
    }),
  );
  return client;
}
const callText = async (client: Client, name: string, args = {}) =>
  ((await client.callTool({ name, arguments: args })).content as { text: string }[])[0]!.text;

beforeEach(async () => {
  await phone('DELETE', '/phone');
  expect((await phone('POST', '/phone/claim')).status).toBe(200);
});

describe('the phone', () => {
  it('is the only one that can use the service once connected', async () => {
    expect((await phone('POST', '/phone/claim')).status).toBe(200);
    expect((await phone('POST', '/phone/claim', undefined, OTHER_PHONE)).status).toBe(409);
    expect((await phone('PUT', '/phone/data', { changed: {}, names: [] }, OTHER_PHONE)).status).toBe(401);
    expect((await phone('POST', '/phone/code', undefined, OTHER_PHONE)).status).toBe(401);
    expect((await phone('DELETE', '/phone', undefined, OTHER_PHONE)).status).toBe(401);
    expect((await phone('GET', '/phone/suggestions', undefined, OTHER_PHONE)).status).toBe(401);
    expect((await phone('POST', '/phone/suggestions/answered', { ids: [] }, OTHER_PHONE)).status).toBe(401);
    expect((await fetch(`${origin}/phone/code`, { method: 'POST' })).status).toBe(401);
  });
  it('cannot save anything unexpected', async () => {
    for (const body of [
      { changed: { other: '{}' }, names: [] },
      { changed: { now: 1 }, names: ['now'] },
      { names: [] },
    ])
      expect((await phone('PUT', '/phone/data', body)).status).toBe(400);
    for (const body of [{}, { ids: 'all' }, { ids: [1] }])
      expect((await phone('POST', '/phone/suggestions/answered', body)).status).toBe(400);
  });
});

describe('signing in from Claude', () => {
  it('needs a sign-in before anything can be read', async () => {
    const response = await fetch(`${origin}/mcp`, { method: 'POST', body: '{}' });
    expect(response.status).toBe(401);
    const metadata = /resource_metadata="([^"]+)"/.exec(response.headers.get('www-authenticate') ?? '')?.[1];
    expect(await (await fetch(metadata!)).json()).toMatchObject({
      resource: `${origin}/mcp`,
      authorization_servers: [origin],
    });
  });
  it('refuses a wrong code, and a code that was already used', async () => {
    const page = await openSignin(await register());
    const code = await getCode();
    const wrong = await page.submit('WRONG');
    expect(wrong.status).toBe(403);
    expect(await wrong.text()).toContain('name="handle"');
    expect((await page.submit(code.toLowerCase())).status).toBe(302);
    expect((await (await openSignin(await register())).submit(code)).status).toBe(403);
  });
  it('cancels a code after 100 wrong guesses', async () => {
    const page = await openSignin(await register());
    const code = await getCode();
    for (let i = 0; i < 100; i++) await page.submit('WRONG');
    expect((await page.submit(code)).status).toBe(403);
  });
  it('does not use up a code on a sign-in page that is not from this browser', async () => {
    const code = await getCode();
    for (const typed of [code, ...Array<string>(100).fill('WRONG')]) {
      const body = new URLSearchParams({ handle: 'made-up', code: typed });
      expect((await fetch(`${origin}/authorize`, { method: 'POST', body })).status).toBe(400);
    }
    expect((await (await openSignin(await register())).submit(code)).status).toBe(302);
  });
  it('refuses any app other than Claude', async () => {
    const elsewhere = 'https://example.com/callback';
    const page = await openSignin(await register(elsewhere), elsewhere);
    expect(page.status).toBe(403);
    expect(page.html).not.toContain('handle');
  });
  it('stays signed in with a refresh token', async () => {
    expect((await signIn()).refresh_token).toBeTruthy();
  });
});

describe('Claude', () => {
  it('reads what the phone sent, and nothing it removed', async () => {
    const stats = JSON.stringify({ finishedRounds: 2 });
    const round = JSON.stringify({ course: 'Test Links' });
    await phone('PUT', '/phone/data', { changed: { stats, 'round:r-1': round }, names: ['stats', 'round:r-1'] });
    const client = await claude((await signIn()).access_token);

    const { tools } = await client.listTools();
    expect(tools.map((t) => t.name).sort()).toEqual([
      'get_club_stats',
      'get_course_to_play',
      'get_current_hole',
      'get_game_stats',
      'get_round',
      'suggest_advice',
    ]);
    expect(tools.filter((t) => !t.annotations?.readOnlyHint).map((t) => t.name)).toEqual(['suggest_advice']);
    expect(client.getInstructions()).toContain('Never estimate');
    expect(JSON.parse(await callText(client, 'get_game_stats'))).toMatchObject({
      sentMinutesAgo: 0,
      data: { finishedRounds: 2 },
    });
    expect(await callText(client, 'get_round', { roundId: 'r-1' })).toContain('Test Links');
    expect(await callText(client, 'get_current_hole')).toContain('No round is being played');

    await phone('PUT', '/phone/data', { changed: {}, names: ['stats'] });
    expect(await callText(client, 'get_round', { roundId: 'r-1' })).toContain('No round has that');
  });
  describe('suggesting advice', () => {
    const COURSE = 'way/1';
    const waiting = async () =>
      ((await (await phone('GET', '/phone/suggestions')).json()) as { suggestions: Record<string, unknown>[] })
        .suggestions;
    const plan = (hole: number, text: string, courseId = COURSE) => ({ kind: 'hole', courseId, hole, text });
    let client: Client;
    const suggest = (...suggestions: object[]) => callText(client, 'suggest_advice', { suggestions });
    beforeEach(async () => {
      const course = JSON.stringify({ courseId: COURSE, holes: [{ hole: 1 }, { hole: 2 }] });
      const now = JSON.stringify({ courseId: 'own/2', hole: 7 });
      await phone('PUT', '/phone/data', { changed: { course, now }, names: ['course', 'now'] });
      client = await claude((await signIn()).access_token);
    });

    it('waits for the phone, and never touches the data the phone sent', async () => {
      expect(await callText(client, 'get_course_to_play')).toContain(COURSE);
      expect(await suggest(plan(1, 'Hit 7 iron.'), plan(7, 'Aim left.', 'own/2'), { kind: 'focus', text: 'Tee shots' })).toContain('Sent');
      const list = await waiting();
      expect(list).toMatchObject([
        plan(1, 'Hit 7 iron.'),
        plan(7, 'Aim left.', 'own/2'),
        { kind: 'focus', courseId: null, hole: null, text: 'Tee shots' },
      ]);
      expect(await callText(client, 'get_course_to_play')).toContain('"holes":[{"hole":1},{"hole":2}]');
      await phone('POST', '/phone/suggestions/answered', { ids: [list[0]!.id, 'unknown'] });
      expect((await waiting()).map((s) => s.hole)).toEqual([7, null]);
    });
    it('replaces a plan still waiting, under a new id', async () => {
      await suggest(plan(1, 'Driver.'), plan(2, 'Wedge.'));
      const [old] = await waiting();
      await suggest(plan(1, '5 wood.'));
      await phone('POST', '/phone/suggestions/answered', { ids: [old!.id] });
      expect((await waiting()).map((s) => s.text).sort()).toEqual(['5 wood.', 'Wedge.']);
    });
    it('sends nothing when any hole is unknown or the text is too long', async () => {
      expect(await suggest(plan(1, 'Fine.'), plan(3, 'No such hole.'))).toContain("don't match");
      expect(await suggest(plan(1, 'Wrong course.', 'way/9'))).toContain("don't match");
      expect(await suggest({ kind: 'hole', text: 'Which hole?' })).toContain("don't match");
      await suggest({ kind: 'focus', text: 'x'.repeat(601) }).catch(() => undefined);
      expect(await waiting()).toEqual([]);
    });
    it('stops when too many are waiting', async () => {
      const ideas = (from: number) => Array.from({ length: 40 }, (_, i) => ({ kind: 'practice', text: `Idea ${from + i}` }));
      await suggest(...ideas(0));
      expect(await suggest(...ideas(40))).toContain('Too many');
      expect(await waiting()).toHaveLength(40);
    });
    it('is deleted when the phone disconnects', async () => {
      await suggest(plan(1, 'Driver.'));
      await phone('DELETE', '/phone');
      await phone('POST', '/phone/claim');
      expect(await waiting()).toEqual([]);
    });
  });
  it('is signed out and the data deleted when the phone disconnects', async () => {
    await phone('PUT', '/phone/data', { changed: { stats: '{"finishedRounds":2}' }, names: ['stats'] });
    const { access_token } = await signIn();
    await phone('DELETE', '/phone');
    const response = await fetch(`${origin}/mcp`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${access_token}` },
      body: '{}',
    });
    expect(response.status).toBe(401);
    await phone('POST', '/phone/claim');
    expect(await callText(await claude((await signIn()).access_token), 'get_game_stats')).toContain(
      'has not sent this yet',
    );
  });
});
