// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { AccountMenu } from '../AccountMenu';
import { resetSyncForTests, useSync } from '../../sync/useSync';

/** The account control in the top bar: a door to the sync panel, nothing more. */

beforeEach(() => resetSyncForTests());
afterEach(() => {
  cleanup();
  resetSyncForTests();
});

describe('AccountMenu', () => {
  it('shows nothing when no sync server is configured', () => {
    const { container } = render(<AccountMenu />);
    expect(container.textContent).toBe('');
  });

  it('offers Sign in when signed out and opens the sign-in form under it', () => {
    useSync.setState({ status: 'signedOut', email: null });
    render(<AccountMenu />);
    expect(screen.queryByTestId('sync-section')).toBeNull();
    fireEvent.click(screen.getByTestId('account-sign-in'));
    expect(screen.getByTestId('sync-section').textContent).toContain('Sign in to keep your jobs in the cloud');
  });

  it('shows the account initial when signed in, and closes on Escape', () => {
    useSync.setState({ status: 'idle', email: 'matt@example.com' });
    render(<AccountMenu />);
    const bubble = screen.getByTestId('account-bubble');
    expect(bubble.textContent).toBe('M');
    fireEvent.click(bubble);
    expect(screen.getByTestId('sync-section').textContent).toContain('Signed in as matt@example.com');
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByTestId('sync-section')).toBeNull();
  });

  it('shows the last sync time to the minute, outside the status chip', () => {
    useSync.setState({ status: 'idle', email: 'matt@example.com', lastSyncedAt: '2026-12-21T04:25:34.000Z' });
    render(<AccountMenu defaultOpen />);
    expect(screen.getByTestId('sync-status').textContent).toBe('Synced');
    const last = screen.getByTestId('sync-last').textContent ?? '';
    expect(last).toMatch(/^at \d{1,2}:25/);
    expect(last).not.toMatch(/:34/);
  });
});
