import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './index.css';
import App from './App.tsx';
import { applyTheme } from './lib/theme';

applyTheme();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);

// The splash lives in index.html so it paints before any JS; hold it ~1.8s, then fade it away.
const splash = document.getElementById('splash');
if (splash) {
  const hold = matchMedia('(prefers-reduced-motion: reduce)').matches ? 400 : 1800;
  setTimeout(() => {
    splash.classList.add('out');
    // Hand the status-bar area back to the app's own background.
    document.documentElement.classList.remove('splashing');
    applyTheme();
    setTimeout(() => splash.remove(), 340);
  }, Math.max(0, hold - performance.now()));
}

if ('serviceWorker' in navigator && import.meta.env.PROD) {
  // When an updated service worker takes over (a new deploy), the page may need a reload to pick up the new app.
  // Not during start-up: the shell is fetched network-first, so a fresh launch already runs the new version, and
  // reloading then flashed the app and replayed the splash. A long-open page reloads quietly once it's in the background.
  const hadController = !!navigator.serviceWorker.controller;
  let reloaded = false;
  const reload = () => {
    if (reloaded) return;
    reloaded = true;
    location.reload();
  };
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!hadController || reloaded || performance.now() < 15000) return;
    if (document.visibilityState === 'hidden') reload();
    else document.addEventListener('visibilitychange', () => document.visibilityState === 'hidden' && reload());
  });
  window.addEventListener('load', () => {
    navigator.serviceWorker
      .register('/sw.js', { updateViaCache: 'none' })
      .then((reg) => reg.update())
      .catch(() => {});
  });
}
