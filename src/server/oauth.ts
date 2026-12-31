/**
 * Signing in to the Claude connector with a Cabinetry account.
 *
 * Claude finds this through the 401 the connector answers (connectorAccess),
 * sends the person to /oauth/authorize, and gets back a token that says which
 * account is asking. The protocol itself (client checks, PKCE, codes, token
 * storage and rotation) is Cloudflare's workers-oauth-provider library; this
 * file joins it to Cabinetry's own sign-in and the app's Connect page
 * (src/components/ConnectPage.tsx).
 *
 * Every address is worked out from the one the request came to, so the site
 * can move without a change here.
 */
import { AuthorizationError, CimdFetchError, OAuthAuthorizationServer } from '@cloudflare/workers-oauth-provider';
import { CONNECT_DATA_ID, CONNECT_PATH, type ConnectRequest } from '../connectRequest';
import { CORS, type ConnectorAccess } from '../connector/mcp';
import { planById, planHas } from '../plans/plans';
import { SITE_NAME } from '../site';
import { BackendError, connectorPlan, sitePlansOn, type Account, type Backend, type Env } from './backend';
import { HttpError, json, readJson } from './http';

const TOKEN_PATH = '/oauth/token';
const RESOURCE_METADATA = '/.well-known/oauth-protected-resource';
/** The one thing a connected app may do: use the connector's tools. */
const SCOPE = 'runs';
const DAY_S = 24 * 60 * 60;

interface Props {
  userId: string;
}

const servers = new Map<string, OAuthAuthorizationServer<Env>>();
const resourceOf = (origin: string) => `${origin}/mcp`;

function serverFor(origin: string): OAuthAuthorizationServer<Env> {
  let s = servers.get(origin);
  if (!s) {
    s = new OAuthAuthorizationServer<Env>({
      issuer: origin,
      resources: [resourceOf(origin)],
      authorizeEndpoint: CONNECT_PATH,
      tokenEndpoint: TOKEN_PATH,
      scopesSupported: [SCOPE],
      // Claude names itself by the address of a document it publishes, so
      // there is no open registration for anyone to fill up.
      clientIdMetadataDocumentEnabled: true,
      // A connection stays good while it is used, and lapses after three
      // months without use.
      refreshTokenTTL: 90 * DAY_S,
      refreshTokenIdleTTL: 90 * DAY_S,
    });
    servers.set(origin, s);
  }
  return s;
}

/** Token and discovery requests, or null when the path is not one of them. */
export async function oauthRoute(request: Request, env: Env, ctx: unknown): Promise<Response | null> {
  const { origin, pathname } = new URL(request.url);
  if (pathname === RESOURCE_METADATA || pathname === `${RESOURCE_METADATA}/mcp`) {
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });
    return json(
      {
        resource: resourceOf(origin),
        resource_name: SITE_NAME,
        authorization_servers: [origin],
        scopes_supported: [SCOPE],
        bearer_methods_supported: ['header'],
      },
      200,
      CORS,
    );
  }
  if (pathname === TOKEN_PATH || pathname === '/.well-known/oauth-authorization-server') {
    return serverFor(origin).fetch(request, env, ctx as never);
  }
  if (pathname === CONNECT_PATH && request.method === 'GET') return connectPage(request, env);
  return null;
}

/**
 * The page where someone says yes: the app itself, with the checked request
 * written into it. It never comes from the address, which anyone could write.
 */
async function connectPage(request: Request, env: Env): Promise<Response> {
  const { origin } = new URL(request.url);
  const oauth = serverFor(origin).getOAuthApi(env);
  try {
    const asked = await oauth.parseAuthRequest(request);
    const details = await oauth.describeConsent(asked);
    const consent = await oauth.beginConsent(asked);
    const data: ConnectRequest = {
      handle: consent.handle,
      clientName: details.clientName,
      ...(details.clientDomain ? { clientDomain: details.clientDomain } : {}),
      redirectHost: details.redirectHost,
      local: details.redirectIsLoopback,
    };
    const page = await (await env.ASSETS.fetch(new Request(`${origin}/`))).text();
    // "<" never appears raw, so a hostile app name can't close the tag.
    const script = `<script type="application/json" id="${CONNECT_DATA_ID}">${JSON.stringify(data).replace(/</g, '\\u003c')}</script>`;
    const headers = new Headers(consent.headers);
    headers.set('Content-Type', 'text/html; charset=utf-8');
    headers.set('Cache-Control', 'no-store');
    return new Response(page.replace('</head>', () => `${script}</head>`), { headers });
  } catch (e) {
    if (e instanceof AuthorizationError && e.redirectTo) {
      return new Response(null, { status: 302, headers: { Location: e.redirectTo } });
    }
    if (e instanceof AuthorizationError || e instanceof CimdFetchError) {
      const why = e instanceof AuthorizationError ? e.description : 'The app asking could not be checked.';
      return new Response(`${SITE_NAME} can't connect this app. ${why}`, {
        status: 400,
        headers: { 'Content-Type': 'text/plain; charset=utf-8' },
      });
    }
    throw e;
  }
}

/** POST /api/connect {handle, allow}: the answer from the Connect page. */
export async function answerConnect(request: Request, env: Env, who: Account): Promise<Response> {
  const { handle, allow } = await readJson(request.clone() as Request);
  if (typeof handle !== 'string') throw new HttpError(400, 'That request could not be read.');
  const oauth = serverFor(new URL(request.url).origin).getOAuthApi(env);
  try {
    if (allow !== true) {
      const denied = await oauth.denyConsent(request, handle);
      return json({ redirectTo: denied.redirectTo }, 200, cookiesOf(denied.headers));
    }
    const approved = await oauth.approveConsent(request, handle, { scope: [SCOPE] });
    const { redirectTo } = await oauth.completeAuthorization({
      request: approved.request,
      userId: who.id,
      metadata: {},
      scope: [SCOPE],
      props: { userId: who.id } satisfies Props,
    });
    return json({ redirectTo }, 200, cookiesOf(approved.headers));
  } catch (e) {
    if (e instanceof AuthorizationError) {
      throw new HttpError(400, 'This page has expired. Go back to the app and connect again.');
    }
    throw e;
  }
}

function cookiesOf(from: Headers): Headers {
  const h = new Headers();
  for (const c of from.getSetCookie()) h.append('Set-Cookie', c);
  return h;
}

/** GET /api/connections: the apps that can use this account. */
export async function connections(request: Request, env: Env, who: Account): Promise<Response> {
  const oauth = serverFor(new URL(request.url).origin).getOAuthApi(env);
  const { items } = await oauth.listUserGrants(who.id, { limit: 100 });
  return json({
    connections: items.map((g) => ({ id: g.id, app: hostOf(g.clientId), since: new Date(g.createdAt * 1000).toISOString() })),
  });
}

/** POST /api/connections/remove {id}. Takes effect on the app's next request. */
export async function removeConnection(request: Request, env: Env, who: Account): Promise<Response> {
  const { id } = await readJson(request);
  if (typeof id !== 'string' || !id || id.includes(':')) throw new HttpError(400, 'That request could not be read.');
  // Looked up under this account's id, so no one can end someone else's.
  await serverFor(new URL(request.url).origin).getOAuthApi(env).revokeGrant(id, who.id);
  return json({ ok: true });
}

const hostOf = (clientId: string) => {
  try {
    return new URL(clientId).hostname;
  } catch {
    return clientId;
  }
};

/** A 401 that tells Claude where to sign the person in. */
function signInFirst(origin: string, expired: boolean): Response {
  const why = expired ? `Sign in to ${SITE_NAME} again` : `Sign in to ${SITE_NAME} to use this tool`;
  return json({ error: 'invalid_token', error_description: why }, 401, {
    ...CORS,
    'WWW-Authenticate':
      `Bearer ${expired ? 'error="invalid_token", ' : ''}error_description="${why}", ` +
      `resource_metadata="${origin}${RESOURCE_METADATA}/mcp", scope="${SCOPE}"`,
  });
}

/**
 * What a connector request may do. Until plans start, anyone can use every
 * tool, as before. After that, the tools that need an account ask for a
 * sign-in, and the account's plan decides which of them answer.
 */
export async function connectorAccess(
  request: Request,
  env: Env,
  backend: Backend | null,
  needsAccount: boolean,
): Promise<ConnectorAccess | Response> {
  const { origin } = new URL(request.url);
  const token = request.headers.get('Authorization')?.match(/^Bearer\s+(\S+)$/i)?.[1];
  let userId: string | null = null;
  if (token) {
    const good = await serverFor(origin).validateToken<Props>(resourceOf(origin), token, env);
    if (!good) return signInFirst(origin, true);
    userId = good.props.userId;
  }
  if (!needsAccount || !backend || !(await sitePlansOn(backend))) return { can: () => true };
  if (!userId) return signInFirst(origin, false);
  try {
    const plan = await connectorPlan(backend, userId);
    return { can: (f) => planHas(plan, f), planName: planById(plan).name };
  } catch (e) {
    if (!(e instanceof BackendError)) throw e;
    console.error('plan lookup failed', e.message);
    return { can: () => false, unavailable: true };
  }
}
