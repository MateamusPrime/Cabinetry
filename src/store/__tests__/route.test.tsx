// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { useProject } from '../useProject';
import { applyRouteFromLocation, startRouteSync, useRoute } from '../route';
import {
  isAppPagePath,
  parseRoutePath,
  rememberSignInReturnPath,
  routePath,
  SETTINGS_SECTIONS,
  takeSignInReturnPath,
} from '../../routePaths';
import { SettingsView } from '../../components/SettingsView';
import { signInReturnAddress } from '../../sync/useSync';

/**
 * The page on screen lives in the web address, so a refresh, back / forward
 * and a copied link all open the page the person was on, not 3D Design.
 */

const view = () => useProject.getState().view;
let stop: (() => void) | null = null;

beforeEach(() => {
  localStorage.clear();
  history.replaceState(null, '', '/');
  useProject.getState().setView('design');
  useRoute.setState({ section: 'project', mode: '3d' });
});

afterEach(() => {
  stop?.();
  stop = null;
  cleanup();
  history.replaceState(null, '', '/');
});

describe('page addresses', () => {
  it('reads each page from its address and writes the same address back', () => {
    expect(parseRoutePath('/')).toEqual({ view: 'design', section: 'project', mode: '3d' });
    expect(parseRoutePath('/plan')).toMatchObject({ view: 'design', mode: 'plan' });
    expect(parseRoutePath('/cut-list').view).toBe('cutlist');
    expect(parseRoutePath('/cut-diagrams').view).toBe('nesting');
    expect(parseRoutePath('/estimate').view).toBe('estimate');
    expect(parseRoutePath('/jobs').view).toBe('jobs');
    expect(parseRoutePath('/settings')).toMatchObject({ view: 'settings', section: 'project' });
    expect(parseRoutePath('/settings/construction')).toMatchObject({ view: 'settings', section: 'construction' });
    for (const p of ['/', '/plan', '/cut-list', '/cut-diagrams', '/estimate', '/jobs', '/settings', '/settings/trim']) {
      expect(routePath(parseRoutePath(p))).toBe(p);
    }
    for (const section of SETTINGS_SECTIONS) {
      expect(parseRoutePath(routePath({ view: 'settings', section, mode: '3d' })).section).toBe(section);
    }
  });

  it('opens 3D Design for an address it does not know', () => {
    expect(parseRoutePath('/nope').view).toBe('design');
    expect(parseRoutePath('/cut-list/extra').view).toBe('design');
    expect(parseRoutePath('/auth/confirm').view).toBe('design');
    expect(parseRoutePath('/settings/nope')).toMatchObject({ view: 'settings', section: 'project' });
    expect(parseRoutePath('/Cut-List/').view).toBe('cutlist');
  });
});

describe('refresh, back and forward', () => {
  it('opens on the page in the address, as a refresh does', () => {
    history.replaceState(null, '', '/cut-list');
    applyRouteFromLocation();
    expect(view()).toBe('cutlist');

    history.replaceState(null, '', '/settings/materials');
    applyRouteFromLocation();
    expect(view()).toBe('settings');
    expect(useRoute.getState().section).toBe('materials');

    history.replaceState(null, '', '/plan');
    applyRouteFromLocation();
    expect(view()).toBe('design');
    expect(useRoute.getState().mode).toBe('plan');
  });

  it('tidies an unknown address to 3D Design', () => {
    history.replaceState(null, '', '/somewhere/odd?x=1');
    applyRouteFromLocation();
    expect(view()).toBe('design');
    expect(location.pathname).toBe('/');
    expect(location.search).toBe('?x=1');
  });

  it('writes the page into the address as it changes, one history step each', () => {
    stop = startRouteSync();
    const start = history.length;
    act(() => useProject.getState().setView('cutlist'));
    expect(location.pathname).toBe('/cut-list');
    act(() => useProject.getState().setView('settings'));
    act(() => useRoute.getState().setSection('hardware'));
    expect(location.pathname).toBe('/settings/hardware');
    act(() => useProject.getState().setView('design'));
    act(() => useRoute.getState().setMode('plan'));
    expect(location.pathname).toBe('/plan');
    expect(history.length).toBe(start + 5);
  });

  it('puts the page back on screen when the person goes back', () => {
    stop = startRouteSync();
    act(() => useProject.getState().setView('estimate'));
    history.replaceState(null, '', '/settings/labor');
    const before = history.length;
    act(() => {
      window.dispatchEvent(new PopStateEvent('popstate'));
    });
    expect(view()).toBe('settings');
    expect(useRoute.getState().section).toBe('labor');
    // Reading the address back must not add a history step of its own.
    expect(history.length).toBe(before);
    expect(location.pathname).toBe('/settings/labor');
  });

  it('keeps the Settings section in the address when one is picked', () => {
    stop = startRouteSync();
    act(() => useProject.getState().setView('settings'));
    render(<SettingsView />);
    fireEvent.click(screen.getByRole('button', { name: 'Construction' }));
    expect(location.pathname).toBe('/settings/construction');
  });
});

describe('sign-in links', () => {
  it('asks the server for the site itself from any page of the app', () => {
    for (const p of ['/cut-list', '/settings/data', '/plan']) {
      expect(isAppPagePath(p)).toBe(true);
      expect(signInReturnAddress({ origin: 'https://cab.example.test', pathname: p })).toBe('https://cab.example.test');
    }
  });

  it('goes back to the page the email was asked from, once, and only to a page of this app', () => {
    rememberSignInReturnPath('/settings/data');
    expect(takeSignInReturnPath()).toBe('/settings/data');
    expect(takeSignInReturnPath()).toBe('/');
    rememberSignInReturnPath('//elsewhere.test/x');
    expect(takeSignInReturnPath()).toBe('/');
    rememberSignInReturnPath('/odd-page');
    expect(takeSignInReturnPath()).toBe('/');
  });
});
