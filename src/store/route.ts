import { create } from 'zustand';
import { useProject } from './useProject';
import { parseRoutePath, routePath, type DesignMode, type Route, type SettingsSection } from '../routePaths';

/**
 * Keeps the page on screen and the web address in step (paths in
 * routePaths.ts). The page itself (`view`) lives in the project store, because
 * many actions switch to 3D Design; the Settings section and the 3D / Plan
 * choice live here.
 */
interface RouteState {
  section: SettingsSection;
  mode: DesignMode;
  setSection: (s: SettingsSection) => void;
  setMode: (m: DesignMode) => void;
}

export const useRoute = create<RouteState>()((set) => ({
  section: 'project',
  mode: '3d',
  setSection: (section) => set({ section }),
  setMode: (mode) => set({ mode }),
}));

function currentRoute(): Route {
  const { section, mode } = useRoute.getState();
  return { view: useProject.getState().view, section, mode };
}

// True while the address is being read onto the page, so that doing so does
// not write a history entry of its own.
let applying = false;

/** Put the page named in the address on screen. */
export function applyRouteFromLocation(): void {
  if (typeof location === 'undefined') return;
  const r = parseRoutePath(location.pathname);
  applying = true;
  try {
    useRoute.setState({ section: r.section, mode: r.mode });
    if (useProject.getState().view !== r.view) useProject.getState().setView(r.view);
  } finally {
    applying = false;
  }
  // Tidy an unknown or differently spelled path to the one the page uses.
  const path = routePath(r);
  if (path !== location.pathname) {
    history.replaceState(history.state, '', path + location.search + location.hash);
  }
}

/**
 * Keep the address and the page in step from now on: a page change adds a
 * history entry, and back / forward put that page back on screen.
 * Returns a function that stops it.
 */
export function startRouteSync(): () => void {
  if (typeof window === 'undefined') return () => {};
  applyRouteFromLocation();
  const write = () => {
    if (applying) return;
    const path = routePath(currentRoute());
    if (path !== location.pathname) history.pushState(null, '', path + location.search + location.hash);
  };
  const offProject = useProject.subscribe((s, prev) => {
    if (s.view !== prev.view) write();
  });
  const offRoute = useRoute.subscribe(write);
  const onPop = () => applyRouteFromLocation();
  window.addEventListener('popstate', onPop);
  return () => {
    offProject();
    offRoute();
    window.removeEventListener('popstate', onPop);
  };
}
