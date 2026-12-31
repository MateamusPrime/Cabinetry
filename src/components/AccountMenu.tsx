import { useEffect, useRef, useState } from 'react';
import { useSync } from '../sync/useSync';
import { PlanSection } from './PlanSection';
import { SyncSection } from './SyncSection';

const STATUS_LABEL: Record<string, string> = {
  idle: 'Synced',
  syncing: 'Syncing',
  offline: 'Offline',
  error: 'Sync problem',
};

/**
 * The account control at the right of the top bar: a Sign in button when
 * signed out, a round initial when signed in. Either opens the cloud sync
 * panel (sign-in form, or status and sign-out) underneath it. Nothing shows
 * when this copy of the app has no sync server configured.
 */
export function AccountMenu({ defaultOpen = false }: { defaultOpen?: boolean }) {
  const status = useSync((s) => s.status);
  const email = useSync((s) => s.email);
  const [open, setOpen] = useState(defaultOpen);
  const root = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      if (root.current && !root.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('pointerdown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  if (status === 'off') return null;

  const signedIn = status !== 'signedOut' && !!email;
  const initial = (email ?? '?').trim().charAt(0).toUpperCase();
  const state = STATUS_LABEL[status] ?? status;

  return (
    <div className="account" ref={root}>
      {signedIn ? (
        <button
          className="account-bubble"
          aria-haspopup="dialog"
          aria-expanded={open}
          aria-label={`Account: ${email}, ${state}`}
          title={`${email} · ${state}`}
          data-testid="account-bubble"
          onClick={() => setOpen(!open)}
        >
          {initial}
          <span className={`account-dot ${status}`} aria-hidden="true" />
        </button>
      ) : (
        <button
          className="sm"
          aria-haspopup="dialog"
          aria-expanded={open}
          data-testid="account-sign-in"
          onClick={() => setOpen(!open)}
        >
          Sign in
        </button>
      )}
      {open && (
        <div className="account-pop" role="dialog" aria-label="Account and cloud sync">
          <SyncSection />
          <PlanSection onLeave={() => setOpen(false)} />
        </div>
      )}
    </div>
  );
}
