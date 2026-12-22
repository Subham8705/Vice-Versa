<<<<<<< HEAD
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { Loader2 } from 'lucide-react';
import './index.css';
import App from './App.tsx';
import { AuthProvider, useAuth } from './context/AuthContext';
import { AuthScreen } from './components/AuthScreen';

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

function AuthGate() {
  const { isAuthenticated, loading } = useAuth();

  if (loading) {
    return (
      <div className="min-h-screen bg-[#F8FAFC] flex flex-col items-center justify-center gap-3 text-slate-600">
        <Loader2 className="w-7 h-7 animate-spin text-[#0F766E]" />
        <p className="text-xs font-semibold">Loading F2R...</p>
      </div>
    );
  }

  if (!isAuthenticated) {
    return <AuthScreen />;
  }

  return <App />;
}
=======
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "./index.css";
import App from "./App.tsx";
import { ensureBrandDbSeeded } from "./codebook/brandDb";
>>>>>>> origin/codebook

ensureBrandDbSeeded().catch((err) => {
  console.error("Failed to seed offline brand index:", err);
});

createRoot(document.getElementById("root")!).render(
  <StrictMode>
<<<<<<< HEAD
    <AuthProvider>
      <AuthGate />
    </AuthProvider>
  </StrictMode>
=======
    <App />
  </StrictMode>,
>>>>>>> origin/codebook
);
