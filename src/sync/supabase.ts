import type { SyncConfig } from './config';
import type { OutgoingJob, RemoteJob } from './engine';
import type { OutgoingStandards, RemoteStandards } from './standards';
import { CLIENT_COLUMNS, type OutgoingClient, type RemoteClient } from './clients';
import type { PlanStatus } from '../plans/plans';
import { LIBRARY_COLUMNS, type OutgoingLibraryCabinet, type RemoteLibraryCabinet } from './cabinetLibrary';

/**
 * The handful of Supabase calls sync needs, over plain fetch.
 *
 * Going straight at the Auth and REST endpoints keeps the app free of a new
 * dependency and keeps every request visible here, where tests can check it.
 */

export interface Session {
  accessToken: string;
  refreshToken: string;
  /** Epoch milliseconds when the access token stops working. */
  expiresAt: number;
  user: { id: string; email: string };
}

/** A request the server answered with an error. */
export class SupabaseError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
    this.name = 'SupabaseError';
  }
}

/** No answer at all: offline, DNS, CORS, the server down. */
export class NetworkError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'NetworkError';
  }
}

type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

interface TokenResponse {
  access_token: string;
  refresh_token: string;
  expires_in?: number;
  expires_at?: number;
  user?: { id: string; email?: string };
}

/** Cabinetry's own schema, kept apart from anything else on the same server. */
export const SCHEMA = 'cabinetry';
export const JOBS_TABLE = 'jobs';
export const STANDARDS_TABLE = 'shop_standards';
export const CLIENTS_TABLE = 'clients';
export const LIBRARY_TABLE = 'cabinet_library';

export function createSupabase(cfg: SyncConfig, fetchImpl?: FetchLike) {
  const doFetch: FetchLike = fetchImpl ?? ((input, init) => globalThis.fetch(input, init));

  // Defaults for configs built by hand (tests, older callers).
  const authUrl = cfg.authUrl ?? `${cfg.url}/auth/v1`;
  const separateAuth = cfg.separateAuth ?? false;

  async function call<T>(
    path: string,
    { token, ...init }: RequestInit & { token?: string } = {},
  ): Promise<T> {
    // A separate sign-in service is reached directly, not through the API
    // gateway: it has no use for the apikey header, and leaving it off keeps
    // the browser's CORS check simple.
    const isAuth = path.startsWith('/auth/v1/');
    const direct = isAuth && separateAuth;
    const headers: Record<string, string> = {
      ...(direct ? {} : { apikey: cfg.anonKey }),
      'Content-Type': 'application/json',
      ...(init.headers as Record<string, string> | undefined),
      Authorization: `Bearer ${token ?? cfg.anonKey}`,
    };
    const target = isAuth ? `${authUrl}${path.slice('/auth/v1'.length)}` : `${cfg.url}${path}`;

    let res: Response;
    try {
      res = await doFetch(target, { ...init, headers });
    } catch (e) {
      throw new NetworkError((e as Error).message || 'Network request failed');
    }

    const text = await res.text();
    let body: unknown = null;
    if (text) {
      try {
        body = JSON.parse(text);
      } catch {
        body = text;
      }
    }
    if (!res.ok) {
      const b = (body ?? {}) as Record<string, unknown>;
      const msg =
        (b.msg as string) ||
        (b.error_description as string) ||
        (b.message as string) ||
        (typeof body === 'string' && body) ||
        `Request failed (${res.status})`;
      throw new SupabaseError(msg, res.status);
    }
    return body as T;
  }

  const toSession = async (t: TokenResponse): Promise<Session> => {
    const expiresAt = t.expires_at ? t.expires_at * 1000 : Date.now() + (t.expires_in ?? 3600) * 1000;
    const user = t.user ?? (await getUser(t.access_token));
    return {
      accessToken: t.access_token,
      refreshToken: t.refresh_token,
      expiresAt,
      user: { id: user.id, email: user.email ?? '' },
    };
  };

  const getUser = (accessToken: string) =>
    call<{ id: string; email?: string }>('/auth/v1/user', { method: 'GET', token: accessToken });

  return {
    /**
     * Email a sign-in link (and code, if the email template includes one).
     * `captchaToken` is the Turnstile token, for servers with captcha on.
     */
    sendSignInEmail: (email: string, redirectTo: string, captchaToken?: string) =>
      call<unknown>(`/auth/v1/otp?redirect_to=${encodeURIComponent(redirectTo)}`, {
        method: 'POST',
        body: JSON.stringify({
          email,
          create_user: true,
          ...(captchaToken ? { gotrue_meta_security: { captcha_token: captchaToken } } : {}),
        }),
      }).then(() => undefined),

    /** Sign in with the six-digit code from the email. */
    verifyEmailCode: async (email: string, code: string) =>
      toSession(
        await call<TokenResponse>('/auth/v1/verify', {
          method: 'POST',
          body: JSON.stringify({ type: 'email', email, token: code }),
        }),
      ),

    /**
     * Sign in from a link that carries a token hash (`?token_hash=…&type=…`),
     * the form custom email templates use instead of the API's own link.
     */
    verifyTokenHash: async (tokenHash: string, type: string) =>
      toSession(
        await call<TokenResponse>('/auth/v1/verify', {
          method: 'POST',
          body: JSON.stringify({ type, token_hash: tokenHash }),
        }),
      ),

    refresh: async (refreshToken: string) =>
      toSession(
        await call<TokenResponse>('/auth/v1/token?grant_type=refresh_token', {
          method: 'POST',
          body: JSON.stringify({ refresh_token: refreshToken }),
        }),
      ),

    /**
     * Finish a sign-in when the page was opened from the emailed link.
     * Returns null when the page address carries no sign-in at all.
     */
    sessionFromRedirect: async (hash: string): Promise<Session | null> => {
      const params = new URLSearchParams(hash.replace(/^#/, ''));
      const err = params.get('error_description') || params.get('error');
      if (err) throw new SupabaseError(err.replace(/\+/g, ' '), 400);
      const access = params.get('access_token');
      const refreshToken = params.get('refresh_token');
      if (!access || !refreshToken) return null;
      const expiresAt = Number(params.get('expires_at'));
      const expiresIn = Number(params.get('expires_in'));
      return toSession({
        access_token: access,
        refresh_token: refreshToken,
        ...(expiresAt ? { expires_at: expiresAt } : {}),
        ...(expiresIn ? { expires_in: expiresIn } : {}),
      });
    },

    signOut: (accessToken: string) =>
      call<unknown>('/auth/v1/logout', { method: 'POST', token: accessToken }).then(() => undefined),

    pullJobs: (accessToken: string, since: string | null) => {
      const filter = since ? `&synced_at=gt.${encodeURIComponent(since)}` : '';
      return call<RemoteJob[]>(
        `/rest/v1/${JOBS_TABLE}?select=id,name,client,data,updated_at,deleted,synced_at${filter}&order=synced_at.asc`,
        { method: 'GET', token: accessToken, headers: { 'Accept-Profile': SCHEMA } },
      );
    },

    /** Asks for the ids back: a job over the plan's limit is skipped, not refused. */
    pushJobs: (accessToken: string, rows: OutgoingJob[]) =>
      call<{ id: string }[] | null>(`/rest/v1/${JOBS_TABLE}?on_conflict=user_id,id&select=id`, {
        method: 'POST',
        token: accessToken,
        headers: {
          'Accept-Profile': SCHEMA,
          'Content-Profile': SCHEMA,
          Prefer: 'resolution=merge-duplicates,return=representation',
        },
        body: JSON.stringify(rows),
      }).then((kept) => (Array.isArray(kept) ? kept.map((r) => r.id) : undefined)),

    /** The signed-in account's plan. */
    myPlan: (accessToken: string) =>
      call<PlanStatus>('/rest/v1/rpc/my_plan', {
        method: 'POST',
        token: accessToken,
        headers: { 'Content-Profile': SCHEMA },
        body: '{}',
      }),

    pullStandards: (accessToken: string) =>
      call<RemoteStandards[]>(`/rest/v1/${STANDARDS_TABLE}?select=data,updated_at`, {
        method: 'GET',
        token: accessToken,
        headers: { 'Accept-Profile': SCHEMA },
      }),

    pushStandards: (accessToken: string, row: OutgoingStandards) =>
      call<unknown>(`/rest/v1/${STANDARDS_TABLE}?on_conflict=user_id`, {
        method: 'POST',
        token: accessToken,
        headers: { 'Content-Profile': SCHEMA, Prefer: 'resolution=merge-duplicates,return=minimal' },
        body: JSON.stringify(row),
      }).then(() => undefined),

    pullClients: (accessToken: string, since: string | null) => {
      const filter = since ? `&synced_at=gt.${encodeURIComponent(since)}` : '';
      return call<RemoteClient[]>(`/rest/v1/${CLIENTS_TABLE}?select=${CLIENT_COLUMNS}${filter}&order=synced_at.asc`, {
        method: 'GET',
        token: accessToken,
        headers: { 'Accept-Profile': SCHEMA },
      });
    },

    pushClients: (accessToken: string, rows: OutgoingClient[]) =>
      call<unknown>(`/rest/v1/${CLIENTS_TABLE}?on_conflict=user_id,id`, {
        method: 'POST',
        token: accessToken,
        headers: { 'Content-Profile': SCHEMA, Prefer: 'resolution=merge-duplicates,return=minimal' },
        body: JSON.stringify(rows),
      }).then(() => undefined),

    pullLibrary: (accessToken: string, since: string | null) => {
      const filter = since ? `&synced_at=gt.${encodeURIComponent(since)}` : '';
      return call<RemoteLibraryCabinet[]>(`/rest/v1/${LIBRARY_TABLE}?select=${LIBRARY_COLUMNS}${filter}&order=synced_at.asc`, {
        method: 'GET',
        token: accessToken,
        headers: { 'Accept-Profile': SCHEMA },
      });
    },

    pushLibrary: (accessToken: string, rows: OutgoingLibraryCabinet[]) =>
      call<unknown>(`/rest/v1/${LIBRARY_TABLE}?on_conflict=user_id,id`, {
        method: 'POST',
        token: accessToken,
        headers: { 'Content-Profile': SCHEMA, Prefer: 'resolution=merge-duplicates,return=minimal' },
        body: JSON.stringify(rows),
      }).then(() => undefined),
  };
}

export type SupabaseApi = ReturnType<typeof createSupabase>;
