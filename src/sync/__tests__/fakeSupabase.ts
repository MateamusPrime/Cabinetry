import type { KeyValueStore } from '../../store/jobLibrary';
import type { OutgoingJob, RemoteJob } from '../engine';
import type { OutgoingStandards, RemoteStandards } from '../standards';
import type { OutgoingClient, RemoteClient } from '../clients';
import type { OutgoingLibraryCabinet, RemoteLibraryCabinet } from '../cabinetLibrary';

/**
 * A stand-in for a Supabase project: just enough Auth and REST to sign in
 * and sync, with the same newest-save-wins rule the real table's trigger
 * applies. Lets the tests run two "browsers" against one "server".
 */

interface Row extends RemoteJob {
  user_id: string;
}

export class MemoryStore implements KeyValueStore {
  private m = new Map<string, string>();
  getItem(k: string) {
    return this.m.has(k) ? this.m.get(k)! : null;
  }
  setItem(k: string, v: string) {
    this.m.set(k, v);
  }
  removeItem(k: string) {
    this.m.delete(k);
  }
}

/**
 * `captchaToken`: when set, the server has captcha protection on, as a
 * self-hosted GoTrue with Turnstile does, and only sends sign-in emails for
 * requests that carry that token.
 */
export function fakeSupabase(
  opts: { captchaToken?: string; noStandardsTable?: boolean; noClientsTable?: boolean; noLibraryTable?: boolean } = {},
) {
  const rows = new Map<string, Row>();
  const standards = new Map<string, RemoteStandards & { synced_at: string }>(); // user id -> row
  const clients = new Map<string, RemoteClient & { user_id: string }>(); // user|id -> row
  const library = new Map<string, RemoteLibraryCabinet & { user_id: string }>(); // user|id -> row
  const tokens = new Map<string, string>(); // access token -> user id
  const refreshTokens = new Map<string, string>();
  const users = new Map<string, string>(); // email -> id
  const tokenHashes = new Map<string, string>(); // emailed link token hash -> email
  let tick = Date.parse('2026-12-01T00:00:00Z');
  let n = 0;
  const calls: { method: string; path: string; body: unknown; headers: Record<string, string> }[] = [];
  let offline = false;

  const json = (status: number, body: unknown) =>
    new Response(body === undefined ? '' : JSON.stringify(body), { status });

  const issue = (userId: string, email: string) => {
    n += 1;
    const at = `at-${n}`;
    const rt = `rt-${n}`;
    tokens.set(at, userId);
    refreshTokens.set(rt, userId);
    return { access_token: at, refresh_token: rt, expires_in: 3600, user: { id: userId, email } };
  };

  const emailOf = (id: string) => [...users].find(([, v]) => v === id)?.[0] ?? '';

  const fetch = async (input: string, init: RequestInit = {}): Promise<Response> => {
    if (offline) throw new TypeError('Failed to fetch');
    const url = new URL(input);
    const method = init.method ?? 'GET';
    const headers = (init.headers ?? {}) as Record<string, string>;
    const body = init.body ? JSON.parse(init.body as string) : null;
    calls.push({ method, path: url.pathname + url.search, body, headers });

    const bearer = headers.Authorization?.replace(/^Bearer /, '') ?? '';
    const userId = tokens.get(bearer);

    switch (`${method} ${url.pathname}`) {
      case 'POST /auth/v1/otp': {
        const email = (body as { email: string }).email;
        if (opts.captchaToken) {
          const sent = (body as { gotrue_meta_security?: { captcha_token?: string } }).gotrue_meta_security?.captcha_token;
          if (!sent) return json(400, { code: 400, msg: 'captcha protection: request disallowed (no captcha_token found)' });
          if (sent !== opts.captchaToken) return json(400, { code: 400, msg: 'captcha protection: request disallowed (invalid-input-response)' });
        }
        if (!users.has(email)) users.set(email, `user-${users.size + 1}`);
        return json(200, {});
      }
      case 'POST /auth/v1/verify': {
        const { email, token, token_hash: hash } = body as { email: string; token: string; token_hash?: string };
        if (hash !== undefined) {
          // A link token hash works once, like the real thing.
          const owner = tokenHashes.get(hash);
          tokenHashes.delete(hash);
          if (!owner) return json(403, { msg: 'Email link is invalid or has expired' });
          return json(200, issue(users.get(owner)!, owner));
        }
        if (token !== '123456' || !users.has(email)) return json(403, { msg: 'Token has expired or is invalid' });
        return json(200, issue(users.get(email)!, email));
      }
      case 'POST /auth/v1/token': {
        const rt = (body as { refresh_token: string }).refresh_token;
        const uid = refreshTokens.get(rt);
        if (!uid) return json(400, { error_description: 'Invalid Refresh Token' });
        refreshTokens.delete(rt);
        return json(200, issue(uid, emailOf(uid)));
      }
      case 'GET /auth/v1/user':
        return userId ? json(200, { id: userId, email: emailOf(userId) }) : json(401, { msg: 'invalid JWT' });
      case 'POST /auth/v1/logout':
        if (userId) tokens.delete(bearer);
        return json(204, undefined);
      case 'GET /rest/v1/jobs': {
        if (headers['Accept-Profile'] !== 'cabinetry') return json(404, { message: 'relation public.jobs does not exist' });
        if (!userId) return json(401, { message: 'JWT expired' });
        const gt = url.searchParams.get('synced_at')?.replace(/^gt\./, '');
        const out = [...rows.values()]
          .filter((r) => r.user_id === userId)
          .filter((r) => !gt || Date.parse(r.synced_at) > Date.parse(gt))
          .sort((a, b) => Date.parse(a.synced_at) - Date.parse(b.synced_at))
          .map(({ user_id: _u, ...r }) => r);
        return json(200, out);
      }
      case 'POST /rest/v1/jobs': {
        if (headers['Content-Profile'] !== 'cabinetry') return json(404, { message: 'relation public.jobs does not exist' });
        if (!userId) return json(401, { message: 'JWT expired' });
        for (const r of body as OutgoingJob[]) {
          if (r.user_id !== userId) return json(403, { message: 'new row violates row-level security policy' });
          const key = `${r.user_id}|${r.id}`;
          const old = rows.get(key);
          if (old && Date.parse(r.updated_at) < Date.parse(old.updated_at)) continue;
          tick += 1000;
          rows.set(key, { ...r, synced_at: new Date(tick).toISOString() });
        }
        return json(201, undefined);
      }
      case 'GET /rest/v1/shop_standards': {
        if (opts.noStandardsTable)
          return json(404, { code: 'PGRST205', message: "Could not find the table 'cabinetry.shop_standards' in the schema cache" });
        if (headers['Accept-Profile'] !== 'cabinetry') return json(404, { message: 'relation public.shop_standards does not exist' });
        if (!userId) return json(401, { message: 'JWT expired' });
        const r = standards.get(userId);
        return json(200, r ? [{ data: r.data, updated_at: r.updated_at }] : []);
      }
      case 'POST /rest/v1/shop_standards': {
        if (opts.noStandardsTable)
          return json(404, { code: 'PGRST205', message: "Could not find the table 'cabinetry.shop_standards' in the schema cache" });
        if (headers['Content-Profile'] !== 'cabinetry') return json(404, { message: 'relation public.shop_standards does not exist' });
        if (!userId) return json(401, { message: 'JWT expired' });
        const r = body as OutgoingStandards;
        if (r.user_id !== userId) return json(403, { message: 'new row violates row-level security policy' });
        const old = standards.get(userId);
        if (!old || Date.parse(r.updated_at) >= Date.parse(old.updated_at)) {
          tick += 1000;
          standards.set(userId, { data: r.data, updated_at: r.updated_at, synced_at: new Date(tick).toISOString() });
        }
        return json(201, undefined);
      }
      case 'GET /rest/v1/clients': {
        if (opts.noClientsTable)
          return json(404, { code: 'PGRST205', message: "Could not find the table 'cabinetry.clients' in the schema cache" });
        if (headers['Accept-Profile'] !== 'cabinetry') return json(404, { message: 'relation public.clients does not exist' });
        if (!userId) return json(401, { message: 'JWT expired' });
        const gt = url.searchParams.get('synced_at')?.replace(/^gt\./, '');
        const out = [...clients.values()]
          .filter((r) => r.user_id === userId)
          .filter((r) => !gt || Date.parse(r.synced_at) > Date.parse(gt))
          .sort((a, b) => Date.parse(a.synced_at) - Date.parse(b.synced_at))
          .map(({ user_id: _u, ...r }) => r);
        return json(200, out);
      }
      case 'POST /rest/v1/clients': {
        if (opts.noClientsTable)
          return json(404, { code: 'PGRST205', message: "Could not find the table 'cabinetry.clients' in the schema cache" });
        if (headers['Content-Profile'] !== 'cabinetry') return json(404, { message: 'relation public.clients does not exist' });
        if (!userId) return json(401, { message: 'JWT expired' });
        for (const r of body as OutgoingClient[]) {
          if (r.user_id !== userId) return json(403, { message: 'new row violates row-level security policy' });
          const key = `${r.user_id}|${r.id}`;
          const old = clients.get(key);
          if (old && Date.parse(r.updated_at) < Date.parse(old.updated_at)) continue;
          tick += 1000;
          clients.set(key, { ...r, synced_at: new Date(tick).toISOString() });
        }
        return json(201, undefined);
      }
      case 'GET /rest/v1/cabinet_library': {
        if (opts.noLibraryTable)
          return json(404, { code: 'PGRST205', message: "Could not find the table 'cabinetry.cabinet_library' in the schema cache" });
        if (headers['Accept-Profile'] !== 'cabinetry') return json(404, { message: 'relation public.cabinet_library does not exist' });
        if (!userId) return json(401, { message: 'JWT expired' });
        const gt = url.searchParams.get('synced_at')?.replace(/^gt\./, '');
        const out = [...library.values()]
          .filter((r) => r.user_id === userId)
          .filter((r) => !gt || Date.parse(r.synced_at) > Date.parse(gt))
          .sort((a, b) => Date.parse(a.synced_at) - Date.parse(b.synced_at))
          .map(({ user_id: _u, ...r }) => r);
        return json(200, out);
      }
      case 'POST /rest/v1/cabinet_library': {
        if (opts.noLibraryTable)
          return json(404, { code: 'PGRST205', message: "Could not find the table 'cabinetry.cabinet_library' in the schema cache" });
        if (headers['Content-Profile'] !== 'cabinetry') return json(404, { message: 'relation public.cabinet_library does not exist' });
        if (!userId) return json(401, { message: 'JWT expired' });
        for (const r of body as OutgoingLibraryCabinet[]) {
          if (r.user_id !== userId) return json(403, { message: 'new row violates row-level security policy' });
          const key = `${r.user_id}|${r.id}`;
          const old = library.get(key);
          if (old && Date.parse(r.updated_at) < Date.parse(old.updated_at)) continue;
          tick += 1000;
          library.set(key, { ...r, synced_at: new Date(tick).toISOString() });
        }
        return json(201, undefined);
      }
      default:
        return json(404, { message: `no route ${method} ${url.pathname}` });
    }
  };

  return {
    fetch,
    rows,
    standards,
    clients,
    library,
    calls,
    setOffline: (v: boolean) => {
      offline = v;
    },
    /** The token hash a sign-in email to this address would carry. */
    linkTokenHash: (email: string) => {
      if (!users.has(email)) users.set(email, `user-${users.size + 1}`);
      const hash = `pkce_${tokenHashes.size + 1}_${email.length}`;
      tokenHashes.set(hash, email);
      return hash;
    },
    /** Make every access token stop working, as if they all expired. */
    expireAccessTokens: () => tokens.clear(),
    /** Make every refresh token stop working too. */
    revokeAll: () => {
      tokens.clear();
      refreshTokens.clear();
    },
    signUp: (email: string) => {
      if (!users.has(email)) users.set(email, `user-${users.size + 1}`);
      return users.get(email)!;
    },
    issue,
  };
}
