import type { OAuthHelpers } from '@cloudflare/workers-oauth-provider';
import type { Locker } from './locker';

declare global {
  interface Env {
    OAUTH_KV: KVNamespace;
    LOCKER: DurableObjectNamespace<Locker>;
    /** Added to each request by the sign-in library. */
    OAUTH_PROVIDER: OAuthHelpers;
  }
}
