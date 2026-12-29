import { AuthorizationError, CimdFetchError } from '@cloudflare/workers-oauth-provider';
import type { Locker } from './locker';
import { OWNER } from './phone';

// The page Claude opens when the connector is added. Typing the code from the phone proves
// that the person signing in is the golfer.

/** Only Claude's own apps may connect, so nobody can trick the golfer into approving another one. */
const ALLOWED_HOSTS = new Set(['claude.ai', 'claude.com']);

function page(title: string, body: string, status = 200, headers = new Headers()): Response {
  headers.set('Content-Type', 'text/html; charset=utf-8');
  return new Response(
    `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width">
<title>${title}</title><style>
body{font:18px/1.45 system-ui,sans-serif;max-width:26rem;margin:3rem auto;padding:0 1rem;color:#0b0f0a}
input,button{font:inherit;width:100%;padding:.8rem;border-radius:12px;border:2px solid #8a9485;box-sizing:border-box}
input{font-size:1.6rem;letter-spacing:.2em;text-align:center;text-transform:uppercase}
button{margin-top:1rem;background:#0a5c2b;border-color:#0a5c2b;color:#fff;font-weight:700}
.error{color:#a11212;font-weight:600}</style><h1>${title}</h1>${body}</html>`,
    { status, headers },
  );
}

const TITLE = 'Connect Claude to your golf data';
const form = (handle: string, error = '') => `
${error && `<p class="error" role="alert">${error}</p>`}
<p>This lets Claude read your scores, shots and club distances. It can't change them.</p>
<p>Claude can also suggest hole plans and things to work on. Nothing is saved until you keep it in Claude Caddie.</p>
<p>In Claude Caddie on your phone, open <b>Settings</b>, tap <b>Get a code</b>, and type it here.</p>
<form method="post"><input type="hidden" name="handle" value="${handle}">
<input name="code" aria-label="Code" autocomplete="off" autocapitalize="characters" maxlength="12" required autofocus>
<button>Connect</button></form>`;

export async function serveSignin(request: Request, env: Env, locker: DurableObjectStub<Locker>): Promise<Response> {
  const oauth = env.OAUTH_PROVIDER;
  try {
    if (request.method === 'GET') {
      const wanted = await oauth.parseAuthRequest(request);
      const details = await oauth.describeConsent(wanted);
      if (!ALLOWED_HOSTS.has(details.redirectHost))
        return page('Not allowed', '<p>Only the Claude app can connect here.</p>', 403);
      const consent = await oauth.beginConsent(wanted);
      return page(TITLE, form(consent.handle), 200, consent.headers);
    }
    if (request.method !== 'POST') return page('Not found', '', 404);

    const typed = await request.formData();
    const handle = String(typed.get('handle'));
    if (!/^[\w.~-]+$/.test(handle))
      return page('Something went wrong', '<p>Go back to Claude and connect again.</p>', 400);
    // First, because it fails for a page that has expired or belongs to another browser, and that must not use up a code.
    const approved = await oauth.approveConsent(request, handle, { scope: ['golf:read'] });
    if (!(await locker.useCode(String(typed.get('code'))))) {
      const again = await oauth.beginConsent(approved.request);
      const error = "That code didn't work. Get a new one on your phone and try again.";
      return page(TITLE, form(again.handle, error), 403, again.headers);
    }
    const { redirectTo } = await oauth.completeAuthorization({
      request: approved.request,
      userId: OWNER,
      metadata: {},
      scope: approved.request.scope,
      props: {},
    });
    approved.headers.set('Location', redirectTo);
    return new Response(null, { status: 302, headers: approved.headers });
  } catch (error) {
    if (error instanceof AuthorizationError || error instanceof CimdFetchError)
      return page('Something went wrong', '<p>Go back to Claude and connect again.</p>', 400);
    throw error;
  }
}
