import type { Locker } from './locker';

// What the Claude Caddie app on the phone calls. Every request carries the phone's own secret.

export const OWNER = 'golfer';
const MAX_BODY = 5_000_000;
const DOC_NAME = /^(now|stats|clubs|course|round:[\w-]{1,100})$/;

const CORS = {
  'Access-Control-Allow-Origin': '*', // Safe: nothing here works without the phone's secret.
  'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE',
  'Access-Control-Allow-Headers': 'Authorization, Content-Type',
  'Access-Control-Max-Age': '86400',
};
const reply = (status: number, body: object) => Response.json(body, { status, headers: CORS });

async function hash(secret: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(secret));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

function parseSync(text: string): { changed: Record<string, string>; names: string[] } | null {
  try {
    const { changed, names } = JSON.parse(text) as { changed?: unknown; names?: unknown };
    if (typeof changed !== 'object' || changed === null || !Array.isArray(names)) return null;
    const all = [...names, ...Object.keys(changed)];
    if (!all.every((n) => typeof n === 'string' && DOC_NAME.test(n))) return null;
    if (!Object.values(changed).every((v) => typeof v === 'string')) return null;
    return { changed: changed as Record<string, string>, names: names as string[] };
  } catch {
    return null;
  }
}

function parseIds(text: string): string[] | null {
  try {
    const { ids } = JSON.parse(text) as { ids?: unknown };
    return Array.isArray(ids) && ids.length <= 500 && ids.every((id) => typeof id === 'string') ? ids : null;
  } catch {
    return null;
  }
}

export async function servePhone(request: Request, env: Env, locker: DurableObjectStub<Locker>): Promise<Response> {
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });
  const secret = /^Bearer ([\w-]{40,100})$/.exec(request.headers.get('Authorization') ?? '')?.[1];
  if (!secret) return reply(401, { error: 'not-connected' });
  const phone = await hash(secret);
  const route = `${request.method} ${new URL(request.url).pathname}`;

  if (route === 'POST /phone/claim')
    return (await locker.claim(phone)) ? reply(200, { ok: true }) : reply(409, { error: 'taken' });
  if (!(await locker.isPhone(phone))) return reply(401, { error: 'not-connected' });

  switch (route) {
    case 'PUT /phone/data': {
      const text = await request.text();
      const sync = text.length <= MAX_BODY ? parseSync(text) : null;
      if (!sync) return reply(400, { error: 'bad-data' });
      await locker.sync(sync.changed, sync.names);
      return reply(200, { ok: true });
    }
    case 'POST /phone/code':
      return reply(200, { code: await locker.newCode() });
    case 'GET /phone/suggestions':
      return reply(200, { suggestions: (await locker.waiting()).map((json) => JSON.parse(json) as object) });
    case 'POST /phone/suggestions/answered': {
      const text = await request.text();
      const ids = text.length <= MAX_BODY ? parseIds(text) : null;
      if (!ids) return reply(400, { error: 'bad-data' });
      await locker.answered(ids);
      return reply(200, { ok: true });
    }
    case 'DELETE /phone': {
      // Signs Claude out first, so that nothing can read the service once it has a new owner.
      const { items } = await env.OAUTH_PROVIDER.listUserGrants(OWNER);
      for (const grant of items) await env.OAUTH_PROVIDER.revokeGrant(grant.id, OWNER);
      await locker.erase();
      return reply(200, { ok: true });
    }
    default:
      return reply(404, { error: 'not-found' });
  }
}
