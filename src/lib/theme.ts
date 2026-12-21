export type ThemePref = 'system' | 'light' | 'dark';

const KEY = 'oyal.theme';
const BG = { light: '#F1F2F8', dark: '#0B0C12' };
const media = typeof matchMedia === 'function' ? matchMedia('(prefers-color-scheme: dark)') : null;
const listeners = new Set<() => void>();

export function getThemePref(): ThemePref {
  try {
    const v = localStorage.getItem(KEY);
    return v === 'light' || v === 'dark' ? v : 'system';
  } catch {
    return 'system';
  }
}

export function resolvedTheme(pref = getThemePref()): 'light' | 'dark' {
  return pref === 'system' ? (media?.matches ? 'dark' : 'light') : pref;
}

/** Puts the resolved theme on <html> and keeps the status-bar colour in step (unless the splash owns it). */
export function applyTheme() {
  const t = resolvedTheme();
  document.documentElement.dataset.theme = t;
  if (!document.documentElement.classList.contains('splashing')) {
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', BG[t]);
  }
  listeners.forEach((l) => l());
}

export function setThemePref(p: ThemePref) {
  try {
    if (p === 'system') localStorage.removeItem(KEY);
    else localStorage.setItem(KEY, p);
  } catch {
    /* private mode — applies for this session only */
  }
  applyTheme();
}

export function onThemeChange(fn: () => void) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

// "System" follows the phone — including iOS's automatic sunset/sunrise switch.
media?.addEventListener('change', () => getThemePref() === 'system' && applyTheme());
