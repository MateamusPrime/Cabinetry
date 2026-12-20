/**
 * Light or dark chrome. The choice lives on this device only; the 3D scene
 * keeps its own colours from the job's Look settings either way.
 */
export type Theme = 'light' | 'dark';

const KEY = 'cabinetry.theme';

export function storedTheme(): Theme {
  try {
    return localStorage.getItem(KEY) === 'dark' ? 'dark' : 'light';
  } catch {
    return 'light';
  }
}

export function applyTheme(theme: Theme) {
  document.documentElement.dataset.theme = theme;
  try {
    localStorage.setItem(KEY, theme);
  } catch {
    // Private windows can refuse storage; the theme still applies for now.
  }
}
