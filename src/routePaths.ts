import type { ViewMode } from './store/useProject';

/**
 * Which page is on screen, kept in the web address so a refresh, the back and
 * forward buttons and a copied link all open the same page:
 *
 *   /                          3D Design (3D view)
 *   /plan                      3D Design (Plan view)
 *   /cut-list                  Cut list
 *   /cut-diagrams              Cut diagrams
 *   /estimate                  Estimate
 *   /jobs                      Jobs and clients
 *   /designer                  Designer for the selected cabinet
 *   /pricing                   Plans and prices
 *   /settings                  Settings, Project section
 *   /settings/<section>        Settings, that section
 *
 * Anything else opens 3D Design. Kept free of the stores so the sign-in code
 * can use it too; store/route.ts keeps the address and the page in step.
 */

export const SETTINGS_SECTIONS = [
  'project',
  'standards',
  'construction',
  'trim',
  'appearance',
  'materials',
  'hardware',
  'labor',
  'room',
  'data',
] as const;
export type SettingsSection = (typeof SETTINGS_SECTIONS)[number];
export type DesignMode = '3d' | 'plan';

export interface Route {
  view: ViewMode;
  section: SettingsSection;
  mode: DesignMode;
}

const VIEW_PATHS: Record<Exclude<ViewMode, 'design' | 'settings'>, string> = {
  cutlist: '/cut-list',
  nesting: '/cut-diagrams',
  estimate: '/estimate',
  jobs: '/jobs',
  designer: '/designer',
  pricing: '/pricing',
};

/** Read a route out of an address path. Unknown paths open 3D Design. */
export function parseRoutePath(pathname: string): Route {
  const parts = pathname.toLowerCase().split('/').filter(Boolean);
  const base: Route = { view: 'design', section: 'project', mode: '3d' };
  if (parts.length === 0) return base;
  const [first, second] = parts;
  if (first === 'plan' && parts.length === 1) return { ...base, mode: 'plan' };
  if (first === 'settings') {
    if (parts.length === 1) return { ...base, view: 'settings' };
    if (parts.length === 2 && (SETTINGS_SECTIONS as readonly string[]).includes(second)) {
      return { ...base, view: 'settings', section: second as SettingsSection };
    }
    return { ...base, view: 'settings' };
  }
  if (parts.length === 1) {
    for (const [view, path] of Object.entries(VIEW_PATHS)) {
      if (path === `/${first}`) return { ...base, view: view as ViewMode };
    }
  }
  return base;
}

/** The address path for a route. */
export function routePath(r: Route): string {
  if (r.view === 'design') return r.mode === 'plan' ? '/plan' : '/';
  if (r.view === 'settings') return r.section === 'project' ? '/settings' : `/settings/${r.section}`;
  return VIEW_PATHS[r.view];
}

/** True when the path is exactly one of the app's own page addresses. */
export function isAppPagePath(pathname: string): boolean {
  return pathname !== '/' && routePath(parseRoutePath(pathname)) === pathname.toLowerCase();
}

const RETURN_KEY = 'cabinetry.signInReturnPath';

/** Remember the page a sign-in email was asked from, for when its link opens. */
export function rememberSignInReturnPath(path: string): void {
  try {
    localStorage.setItem(RETURN_KEY, path);
  } catch {
    /* storage off: the link opens 3D Design */
  }
}

/** The page a sign-in email was asked from, once; '/' if none was kept. */
export function takeSignInReturnPath(): string {
  try {
    const p = localStorage.getItem(RETURN_KEY);
    localStorage.removeItem(RETURN_KEY);
    // Only a page of this app, never another site or an odd address.
    if (p && p.startsWith('/') && !p.startsWith('//')) return routePath(parseRoutePath(p));
  } catch {
    /* storage off */
  }
  return '/';
}
