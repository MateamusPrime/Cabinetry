import { useState } from 'react';
import { turnstileSiteKey } from '../sync/config';
import { useSync } from '../sync/useSync';
import { Turnstile } from './Turnstile';

const STATUS_TEXT: Record<string, string> = {
  idle: 'Synced',
  syncing: 'Syncing…',
  offline: 'Offline',
  error: 'Sync problem',
};

/**
 * Sign-in and status for cloud sync, shown at the top of the Jobs panel.
 * Renders nothing when this copy of the app has no sync server configured.
 */
export function SyncSection() {
  const status = useSync((s) => s.status);
  const email = useSync((s) => s.email);
  const lastSyncedAt = useSync((s) => s.lastSyncedAt);
  const message = useSync((s) => s.message);
  const codeSentTo = useSync((s) => s.codeSentTo);
  const sendLink = useSync((s) => s.sendLink);
  const verifyCode = useSync((s) => s.verifyCode);
  const cancelSignIn = useSync((s) => s.cancelSignIn);
  const signOut = useSync((s) => s.signOut);
  const syncNow = useSync((s) => s.syncNow);

  const [addr, setAddr] = useState('');
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [siteKey] = useState(turnstileSiteKey);
  const [captcha, setCaptcha] = useState<string | null>(null);
  const [captchaRound, setCaptchaRound] = useState(0);

  if (status === 'off') return null;

  const run = async (fn: () => Promise<string | null>) => {
    setBusy(true);
    setError(await fn());
    setBusy(false);
  };

  if (status === 'signedOut') {
    return (
      <div className="card" style={{ background: 'var(--bg-3)', marginBottom: 16 }} data-testid="sync-section">
        <div className="section-title">Cloud Sync</div>
        {message && <div className="alert warn">{message}</div>}
        {error && <div className="alert bad">{error}</div>}
        {codeSentTo ? (
          <>
            <div className="field-hint" style={{ marginBottom: 8 }}>
              Sent a sign-in email to <strong>{codeSentTo}</strong>. Open the link in it on this device, or
              type the code from it here.
            </div>
            <div className="row" style={{ alignItems: 'flex-end' }}>
              <label className="field">
                <span>Code</span>
                <input
                  value={code}
                  onChange={(e) => setCode(e.target.value)}
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  placeholder="123456"
                />
              </label>
              <div style={{ flex: '0 0 auto', paddingBottom: 9 }}>
                <button className="primary" disabled={busy || !code.trim()} onClick={() => run(() => verifyCode(code))}>
                  Sign in
                </button>{' '}
                <button className="ghost" disabled={busy} onClick={() => { setCode(''); setError(null); cancelSignIn(); }}>
                  Use another email
                </button>
              </div>
            </div>
          </>
        ) : (
          <>
            <div className="field-hint" style={{ marginBottom: 8 }}>
              Sign in to keep your jobs in the cloud and open them on any browser or device. Without signing
              in, jobs stay in this browser only.
            </div>
            <div className="row" style={{ alignItems: 'flex-end' }}>
              <label className="field">
                <span>Email</span>
                <input
                  type="email"
                  value={addr}
                  onChange={(e) => setAddr(e.target.value)}
                  autoComplete="email"
                  placeholder="you@yourshop.com"
                />
              </label>
              <div style={{ flex: '0 0 auto', paddingBottom: 9 }}>
                <button
                  disabled={busy || !addr.trim() || (!!siteKey && !captcha)}
                  onClick={() =>
                    run(async () => {
                      const result = await sendLink(addr, captcha ?? undefined);
                      // A Turnstile token works once, so get a fresh one for the next try.
                      if (siteKey) setCaptchaRound((n) => n + 1);
                      return result;
                    })
                  }
                >
                  Email me a sign-in link
                </button>
              </div>
            </div>
            {siteKey && (
              <Turnstile siteKey={siteKey} onToken={setCaptcha} onError={setError} resetKey={captchaRound} />
            )}
          </>
        )}
      </div>
    );
  }

  return (
    <div className="card sync-signed-in" style={{ background: 'var(--bg-3)', marginBottom: 16 }} data-testid="sync-section">
      <div className="section-title" style={{ marginBottom: 2 }}>Cloud Sync</div>
      <div className="field-hint" style={{ marginTop: 0 }}>
        Signed in as <strong>{email}</strong>. The open job and your library sync automatically.
      </div>
      <div className="sync-state">
        <span className="chip" data-testid="sync-status">
          {STATUS_TEXT[status] ?? status}
        </span>
        {status === 'idle' && lastSyncedAt && (
          <span className="dim-text" data-testid="sync-last">
            at {new Date(lastSyncedAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}
          </span>
        )}
      </div>
      <div className="sync-actions">
        <button className="sm" disabled={status === 'syncing'} onClick={() => void syncNow()}>
          Sync now
        </button>
        <button className="sm ghost" onClick={() => void signOut()}>
          Sign out
        </button>
      </div>
      {message && <div className={`alert ${status === 'offline' ? 'info' : 'bad'}`} style={{ marginTop: 8 }}>{message}</div>}
    </div>
  );
}

/** A small badge for the top bar. Nothing when sync is off or signed out. */
export function SyncBadge() {
  const status = useSync((s) => s.status);
  if (status === 'off' || status === 'signedOut') return null;
  return (
    <span className="chip" title="Cloud sync" data-testid="sync-badge">
      {STATUS_TEXT[status] ?? status}
    </span>
  );
}
