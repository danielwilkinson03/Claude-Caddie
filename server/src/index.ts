import OAuthProvider from '@cloudflare/workers-oauth-provider';
import { serveMcp } from './mcp';
import { servePhone } from './phone';
import { serveSignin } from './signin';

export { Locker } from './locker';

const lockerOf = (env: Env) => env.LOCKER.get(env.LOCKER.idFromName('golf'));

function createProvider(origin: string) {
  return new OAuthProvider<Env>({
    apiRoute: '/mcp',
    apiHandler: { fetch: (request, env) => serveMcp(request, lockerOf(env)) },
    defaultHandler: {
      async fetch(request, env) {
        const { pathname } = new URL(request.url);
        if (pathname === '/authorize') return serveSignin(request, env, lockerOf(env));
        if (pathname === '/phone' || pathname.startsWith('/phone/')) return servePhone(request, env, lockerOf(env));
        if (pathname === '/')
          return new Response(
            'Claude Caddie is running. Copy this address into the Claude Caddie app, under Settings.',
          );
        return new Response('Not found', { status: 404 });
      },
    },
    authorizeEndpoint: '/authorize',
    tokenEndpoint: '/oauth/token',
    clientRegistrationEndpoint: '/oauth/register',
    clientIdMetadataDocumentEnabled: true,
    scopesSupported: ['golf:read', 'offline_access'],
    requiredScopes: ['golf:read'],
    resourceMetadata: { resource: `${origin}/mcp`, authorization_servers: [origin], resource_name: 'Claude Caddie' },
    // Stay signed in through a winter without golf.
    refreshTokenTTL: 180 * 86_400,
    refreshTokenIdleTTL: 180 * 86_400,
  });
}

// The address isn't known until the service is deployed, so it is taken from the first request.
const providers = new Map<string, ReturnType<typeof createProvider>>();

export default {
  fetch(request, env, ctx) {
    const { origin } = new URL(request.url);
    let provider = providers.get(origin);
    if (!provider) providers.set(origin, (provider = createProvider(origin)));
    return provider.fetch(request, env, ctx);
  },
} satisfies ExportedHandler<Env>;
