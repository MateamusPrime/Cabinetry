import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import worker from '../../worker/index';
import { resetBackendForTests, type Env } from '../backend';
import { CLAUDE, CLAUDE_CALLBACK, fakeWorld, SITE } from './fakes';

/**
 * The connector's sign-in, start to finish, the way Claude does it: refused,
 * finds the sign-in, the person says yes, a token comes back, and the plan
 * decides which tools answer.
 */

const YESTERDAY = new Date(Date.now() - 86_400_000).toISOString();
const VERIFIER = 'a-code-verifier-that-is-long-enough-to-be-allowed-1234567890';

beforeEach(() => {
  resetBackendForTests();
  vi.stubGlobal('Cloudflare', { compatibilityFlags: { global_fetch_strictly_public: true } });
});
afterEach(() => vi.unstubAllGlobals());

const mcp = (env: Env, name: string, token?: string, args: Record<string, unknown> = { run: { wall_length: 120, base: [{ item: 'base-2door' }] } }) =>
  worker.fetch(
    new Request(`${SITE}/mcp`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }),
    }),
    env,
  );
const toolText = async (r: Response) => {
  const b = (await r.json()) as { result: { isError?: boolean; content: { text: string }[]; structuredContent?: Record<string, unknown> } };
  return b.result;
};

const api = (env: Env, method: string, path: string, body?: unknown, headers: Record<string, string> = {}) =>
  worker.fetch(
    new Request(`${SITE}${path}`, { method, headers: { 'Content-Type': 'application/json', ...headers }, ...(body ? { body: JSON.stringify(body) } : {}) }),
    env,
  );

async function challenge() {
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(VERIFIER));
  return btoa(String.fromCharCode(...new Uint8Array(d))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

async function openConnectPage(env: Env, over: Record<string, string> = {}) {
  const q = new URLSearchParams({
    response_type: 'code',
    client_id: CLAUDE,
    redirect_uri: CLAUDE_CALLBACK,
    state: 'st4te',
    scope: 'runs',
    code_challenge: await challenge(),
    code_challenge_method: 'S256',
    resource: `${SITE}/mcp`,
    ...over,
  });
  return worker.fetch(new Request(`${SITE}/oauth/authorize?${q}`), env);
}

async function handleAndCookie(page: Response) {
  const html = await page.text();
  const data = JSON.parse(html.match(/id="connect-request">(.*?)<\/script>/)![1]) as Record<string, string>;
  return { html, data, cookie: page.headers.getSetCookie()[0].split(';')[0] };
}

async function tokenRequest(env: Env, form: Record<string, string>) {
  const r = await worker.fetch(
    new Request(`${SITE}/oauth/token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ client_id: CLAUDE, resource: `${SITE}/mcp`, ...form }).toString(),
    }),
    env,
    { waitUntil() {}, passThroughOnException() {} },
  );
  return { status: r.status, body: (await r.json()) as Record<string, string> };
}

async function signIn(env: Env, user: string) {
  const { data, cookie } = await handleAndCookie(await openConnectPage(env));
  const said = await api(env, 'POST', '/api/connect', { handle: data.handle, allow: true }, { Authorization: `Bearer token-${user}`, Cookie: cookie });
  expect(said.status).toBe(200);
  const back = new URL(((await said.json()) as { redirectTo: string }).redirectTo);
  expect(back.origin + back.pathname).toBe(CLAUDE_CALLBACK);
  expect(back.searchParams.get('state')).toBe('st4te');
  const t = await tokenRequest(env, {
    grant_type: 'authorization_code',
    code: back.searchParams.get('code')!,
    redirect_uri: CLAUDE_CALLBACK,
    code_verifier: VERIFIER,
  });
  expect(t.status).toBe(200);
  return t.body;
}

describe('while plans are off', () => {
  it('answers every tool with no sign-in, as before', async () => {
    const { env } = fakeWorld();
    for (const t of ['cabinetry_plan_run', 'cabinetry_cut_list', 'cabinetry_sheet_layouts', 'cabinetry_estimate', 'cabinetry_export_job']) {
      const r = await mcp(env, t);
      expect(r.status).toBe(200);
      expect((await toolText(r)).isError).toBeUndefined();
    }
  });

  it('stays open when the database cannot be reached, or plans start later', async () => {
    const { env, w } = fakeWorld({ startsAt: new Date(Date.now() + 86_400_000).toISOString() });
    expect((await mcp(env, 'cabinetry_estimate')).status).toBe(200);
    resetBackendForTests();
    w.dbDown = true;
    expect((await mcp(env, 'cabinetry_estimate')).status).toBe(200);
  });
});

describe('once plans are on', () => {
  it('still lists tools and the catalog to anyone, and asks for a sign-in for the rest', async () => {
    const { env } = fakeWorld({ startsAt: YESTERDAY });
    expect((await mcp(env, 'cabinetry_catalog', undefined, {})).status).toBe(200);
    const r = await mcp(env, 'cabinetry_estimate');
    expect(r.status).toBe(401);
    const h = r.headers.get('WWW-Authenticate')!;
    const metaUrl = h.match(/resource_metadata="([^"]+)"/)![1];
    expect(metaUrl).toBe(`${SITE}/.well-known/oauth-protected-resource/mcp`);

    const meta = (await (await worker.fetch(new Request(metaUrl), env)).json()) as { resource: string; authorization_servers: string[] };
    expect(meta.resource).toBe(`${SITE}/mcp`);
    const as = (await (
      await worker.fetch(new Request(`${meta.authorization_servers[0]}/.well-known/oauth-authorization-server`), env)
    ).json()) as Record<string, unknown>;
    // Both are needed before Claude identifies itself by its own document.
    expect(as.client_id_metadata_document_supported).toBe(true);
    expect(as.token_endpoint_auth_methods_supported).toContain('none');
    expect(as.code_challenge_methods_supported).toEqual(['S256']);
    expect(as.authorization_endpoint).toBe(`${SITE}/oauth/authorize`);
    expect(as.token_endpoint).toBe(`${SITE}/oauth/token`);
    expect(as.registration_endpoint).toBeUndefined();
  });

  it('signs in and lets each plan use its own tools', async () => {
    const { env, w } = fakeWorld({ startsAt: YESTERDAY, plans: { ed: 'estimator', sue: 'shop' } });
    const ed = (await signIn(env, 'ed')).access_token;
    const sue = (await signIn(env, 'sue')).access_token;
    const fred = (await signIn(env, 'fred')).access_token;

    const est = await toolText(await mcp(env, 'cabinetry_estimate', ed));
    expect(est.isError).toBeUndefined();
    // An estimate, not a shopping list.
    expect(typeof (est.structuredContent!.materials as Record<string, unknown>).hardware).toBe('number');
    const plan = await toolText(await mcp(env, 'cabinetry_plan_run', ed));
    expect(plan.structuredContent).not.toHaveProperty('sheet_goods');
    expect(plan.structuredContent).not.toHaveProperty('parts');
    const cut = await toolText(await mcp(env, 'cabinetry_cut_list', ed));
    expect(cut.isError).toBe(true);
    expect(cut.content[0].text).toMatch(/Shop plan \(\$79 a month\).*on Estimator/);

    expect((await toolText(await mcp(env, 'cabinetry_cut_list', sue))).isError).toBeUndefined();
    expect(Array.isArray(((await toolText(await mcp(env, 'cabinetry_estimate', sue))).structuredContent!.materials as { hardware: unknown }).hardware)).toBe(true);

    const free = await toolText(await mcp(env, 'cabinetry_plan_run', fred));
    expect(free.isError).toBe(true);
    expect(free.content[0].text).toMatch(/Estimator plan/);
    expect(new Set(w.rpcAuth)).toEqual(new Set(['Bearer server-key']));
  });

  it('refuses a paid tool politely when the plan cannot be checked', async () => {
    const { env, w } = fakeWorld({ startsAt: YESTERDAY, plans: { ed: 'estimator' } });
    const { access_token } = await signIn(env, 'ed');
    await mcp(env, 'cabinetry_catalog', undefined, {});
    await mcp(env, 'cabinetry_estimate'); // learns that plans are on
    w.dbDown = true;
    const r = await toolText(await mcp(env, 'cabinetry_estimate', access_token));
    expect(r.isError).toBe(true);
    expect(r.content[0].text).toMatch(/Try again in a minute/);
  });

  it('answers a made-up or ended token with a 401, so Claude signs in again', async () => {
    const { env } = fakeWorld({ startsAt: YESTERDAY, plans: { ed: 'estimator' } });
    expect((await mcp(env, 'cabinetry_catalog', 'nope', {})).status).toBe(401);
    const { access_token, refresh_token } = await signIn(env, 'ed');
    const auth = { Authorization: 'Bearer token-ed' };

    const again = await tokenRequest(env, { grant_type: 'refresh_token', refresh_token });
    expect(again.status).toBe(200);
    expect(again.body.refresh_token).not.toBe(refresh_token);

    const list = (await (await api(env, 'GET', '/api/connections', undefined, auth)).json()) as { connections: { id: string; app: string }[] };
    expect(list.connections.map((c) => c.app)).toEqual(['claude.example']);
    // Someone else can't end it, and can't see it.
    const other = { Authorization: 'Bearer token-mallory' };
    expect(((await (await api(env, 'GET', '/api/connections', undefined, other)).json()) as { connections: unknown[] }).connections).toEqual([]);
    await api(env, 'POST', '/api/connections/remove', { id: list.connections[0].id }, other);
    expect((await mcp(env, 'cabinetry_estimate', access_token)).status).toBe(200);

    expect((await api(env, 'POST', '/api/connections/remove', { id: list.connections[0].id }, auth)).status).toBe(200);
    expect((await mcp(env, 'cabinetry_estimate', access_token)).status).toBe(401);
    const dead = await tokenRequest(env, { grant_type: 'refresh_token', refresh_token: again.body.refresh_token });
    expect(dead.body.error).toBe('invalid_grant');
  });
});

describe('the Connect page', () => {
  it('writes the checked request into the page, safely, and forbids framing', async () => {
    const { env } = fakeWorld();
    const page = await openConnectPage(env);
    expect(page.headers.get('X-Frame-Options')).toBe('DENY');
    const { html, data } = await handleAndCookie(page);
    expect(html).not.toContain('<script>alert(1)');
    expect(data.clientName).toContain('</script>');
    expect(data).toMatchObject({ clientDomain: 'claude.example', redirectHost: 'claude.example', local: false });
  });

  it('never sends anyone to an address the app did not publish', async () => {
    const { env } = fakeWorld();
    const r = await openConnectPage(env, { redirect_uri: 'https://evil.example/cb' });
    expect(r.status).toBe(400);
    expect(r.headers.get('Location')).toBeNull();
  });

  it('needs this browser, a sign-in, and an unused page', async () => {
    const { env } = fakeWorld();
    const { data, cookie } = await handleAndCookie(await openConnectPage(env));
    const yes = { handle: data.handle, allow: true };
    const auth = { Authorization: 'Bearer token-ed' };
    expect((await api(env, 'POST', '/api/connect', yes, { Cookie: cookie })).status).toBe(401);
    expect((await api(env, 'POST', '/api/connect', yes, { ...auth })).status).toBe(400); // another browser
    expect((await api(env, 'POST', '/api/connect', yes, { ...auth, Cookie: cookie })).status).toBe(200);
    expect((await api(env, 'POST', '/api/connect', yes, { ...auth, Cookie: cookie })).status).toBe(400); // used
  });

  it('tells the app when the answer is no', async () => {
    const { env } = fakeWorld();
    const { data, cookie } = await handleAndCookie(await openConnectPage(env));
    const r = await api(env, 'POST', '/api/connect', { handle: data.handle, allow: false }, { Authorization: 'Bearer token-ed', Cookie: cookie });
    const to = new URL(((await r.json()) as { redirectTo: string }).redirectTo);
    expect(to.origin).toBe('https://claude.example');
    expect(to.searchParams.get('error')).toBe('access_denied');
  });
});
