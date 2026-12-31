import { afterEach, describe, expect, it, vi } from 'vitest';
import { syncConfig } from '../config';
import { createSupabase, NetworkError, SupabaseError } from '../supabase';
import { fakeSupabase } from './fakeSupabase';

const cfg = { url: 'https://db.example.test', anonKey: 'anon-key' };

describe('Supabase client', () => {
  it('asks for a sign-in email that links back to the app', async () => {
    const server = fakeSupabase();
    await createSupabase(cfg, server.fetch).sendSignInEmail('matt@example.com', 'https://cab.example.test/');
    const call = server.calls[0];
    expect(call.method).toBe('POST');
    expect(call.path).toBe('/auth/v1/otp?redirect_to=https%3A%2F%2Fcab.example.test%2F');
    expect(call.body).toEqual({ email: 'matt@example.com', create_user: true });
    expect(call.headers.apikey).toBe('anon-key');
  });

  it('sends the captcha token the way GoTrue reads it', async () => {
    const server = fakeSupabase({ captchaToken: 'ts-token' });
    await createSupabase(cfg, server.fetch).sendSignInEmail('matt@example.com', 'https://cab.example.test/', 'ts-token');
    expect(server.calls[0].body).toEqual({
      email: 'matt@example.com',
      create_user: true,
      gotrue_meta_security: { captcha_token: 'ts-token' },
    });
  });

  it('signs in with the emailed code', async () => {
    const server = fakeSupabase();
    const api = createSupabase(cfg, server.fetch);
    server.signUp('matt@example.com');
    const before = Date.now();
    const s = await api.verifyEmailCode('matt@example.com', '123456');
    expect(s.user.email).toBe('matt@example.com');
    expect(s.accessToken).toMatch(/^at-/);
    expect(s.expiresAt).toBeGreaterThanOrEqual(before + 3600_000);
    expect(server.calls[0].body).toEqual({ type: 'email', email: 'matt@example.com', token: '123456' });
  });

  it('reports a wrong code in the server’s words', async () => {
    const server = fakeSupabase();
    server.signUp('matt@example.com');
    const err = await createSupabase(cfg, server.fetch)
      .verifyEmailCode('matt@example.com', '000000')
      .catch((e) => e);
    expect(err).toBeInstanceOf(SupabaseError);
    expect(err.status).toBe(403);
    expect(err.message).toBe('Token has expired or is invalid');
  });

  it('finishes a sign-in from the emailed link', async () => {
    const server = fakeSupabase();
    const uid = server.signUp('matt@example.com');
    const t = server.issue(uid, 'matt@example.com');
    const s = await createSupabase(cfg, server.fetch).sessionFromRedirect(
      `#access_token=${t.access_token}&expires_at=2000000000&expires_in=3600&refresh_token=${t.refresh_token}&token_type=bearer&type=magiclink`,
    );
    expect(s).toEqual({
      accessToken: t.access_token,
      refreshToken: t.refresh_token,
      expiresAt: 2000000000 * 1000,
      user: { id: uid, email: 'matt@example.com' },
    });
  });

  it('turns an expired link into a readable error and ignores unrelated hashes', async () => {
    const api = createSupabase(cfg, fakeSupabase().fetch);
    await expect(
      api.sessionFromRedirect('#error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid+or+has+expired'),
    ).rejects.toThrow('Email link is invalid or has expired');
    expect(await api.sessionFromRedirect('#plan')).toBeNull();
  });

  it('reads and writes the jobs table in the cabinetry schema only', async () => {
    const server = fakeSupabase();
    const api = createSupabase(cfg, server.fetch);
    const uid = server.signUp('matt@example.com');
    const { access_token } = server.issue(uid, 'matt@example.com');
    await api.pushJobs(access_token, []);
    await api.pullJobs(access_token, '2026-12-01T12:00:00+00:00');
    const [push, pull] = server.calls;
    expect(push.path).toBe('/rest/v1/jobs?on_conflict=user_id,id&select=id');
    expect(push.headers['Content-Profile']).toBe('cabinetry');
    expect(push.headers.Prefer).toBe('resolution=merge-duplicates,return=representation');
    expect(push.headers.Authorization).toBe(`Bearer ${access_token}`);
    expect(pull.headers['Accept-Profile']).toBe('cabinetry');
    expect(pull.path).toContain('synced_at=gt.2026-12-01T12%3A00%3A00%2B00%3A00');
  });

  it('tells a dropped connection apart from a server error', async () => {
    const server = fakeSupabase();
    server.setOffline(true);
    await expect(createSupabase(cfg, server.fetch).sendSignInEmail('a@b.co', 'x')).rejects.toBeInstanceOf(NetworkError);
  });
});

describe('a separate sign-in service', () => {
  afterEach(() => vi.unstubAllEnvs());

  it('is read from VITE_SUPABASE_AUTH_URL, else the project\'s own /auth/v1', () => {
    vi.stubEnv('VITE_SUPABASE_URL', 'https://api.example.test/');
    vi.stubEnv('VITE_SUPABASE_ANON_KEY', 'anon-key');
    vi.stubEnv('VITE_SUPABASE_AUTH_URL', '');
    expect(syncConfig()).toMatchObject({ authUrl: 'https://api.example.test/auth/v1', separateAuth: false });
    vi.stubEnv('VITE_SUPABASE_AUTH_URL', 'https://api.example.test/cabinetry-auth/v1/');
    expect(syncConfig()).toMatchObject({
      url: 'https://api.example.test',
      authUrl: 'https://api.example.test/cabinetry-auth/v1',
      separateAuth: true,
    });
  });

  it('gets sign-in calls directly, without the gateway key; data still goes to the project', async () => {
    const seen: { url: string; headers: Record<string, string> }[] = [];
    const fetch = async (url: string, init: RequestInit = {}) => {
      seen.push({ url, headers: init.headers as Record<string, string> });
      return new Response(url.includes('/rest/') ? '[]' : '{}', { status: 200 });
    };
    const api = createSupabase(
      { url: 'https://api.example.test', anonKey: 'anon-key', authUrl: 'https://api.example.test/cabinetry-auth/v1', separateAuth: true },
      fetch,
    );
    await api.sendSignInEmail('matt@example.com', 'https://cab.example.test', 'tok');
    await api.pullJobs('user-token', null);
    expect(seen[0].url).toBe('https://api.example.test/cabinetry-auth/v1/otp?redirect_to=https%3A%2F%2Fcab.example.test');
    expect(seen[0].headers.apikey).toBeUndefined();
    expect(seen[1].url.startsWith('https://api.example.test/rest/v1/jobs?')).toBe(true);
    expect(seen[1].headers.apikey).toBe('anon-key');
  });
});
