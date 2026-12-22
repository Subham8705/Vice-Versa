import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './index.css';
import App from './App.tsx';

const RELOAD_COOLDOWN_KEY = 'f2r_pwa_reload_ts';
const RELOAD_COOLDOWN_MS = 10000;

function reloadWithCooldown(): void {
  try {
    const last = Number(sessionStorage.getItem(RELOAD_COOLDOWN_KEY) || '0');
    const now = Date.now();
    if (now - last < RELOAD_COOLDOWN_MS) return;
    sessionStorage.setItem(RELOAD_COOLDOWN_KEY, String(now));
    window.location.reload();
  } catch {
    window.location.reload();
  }
}

if (typeof window !== 'undefined') {
  window.addEventListener('vite:preloadError', (event) => {
    event.preventDefault();
    reloadWithCooldown();
  });

  if ('serviceWorker' in navigator) {
    let hadController = Boolean(navigator.serviceWorker.controller);
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (!hadController) {
        hadController = true;
        return;
      }
      reloadWithCooldown();
    });
  }
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>
);
