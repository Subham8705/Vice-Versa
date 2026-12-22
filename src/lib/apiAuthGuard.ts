import { auth } from './firebase';

const DEMO_STORAGE_KEY = 'f2r_demo_user';
let apiUnauthorizedTripped = false;

export function isDemoModeActive(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return Boolean(window.localStorage.getItem(DEMO_STORAGE_KEY));
  } catch {
    return false;
  }
}

export function isFirebaseSessionActive(): boolean {
  return Boolean(auth?.currentUser);
}

/**
 * Circuit breaker: when in Demo Mode, offline, or after the backend rejects
 * requests with 401, stop polling legacy cookie-based endpoints so DevTools
 * stays completely clean and the app falls back to IndexedDB / LocalStorage.
 */
export function shouldSkipLegacyApiPolling(): boolean {
  if (typeof navigator !== 'undefined' && !navigator.onLine) return true;
  if (isDemoModeActive()) return true;
  if (apiUnauthorizedTripped) return true;
  return false;
}

export function markLegacyApiUnauthorized(): void {
  apiUnauthorizedTripped = true;
}

export function resetLegacyApiAuthGuard(): void {
  apiUnauthorizedTripped = false;
}

export async function buildApiHeaders(
  extra: Record<string, string> = {}
): Promise<Record<string, string>> {
  const headers: Record<string, string> = { ...extra };
  try {
    if (auth?.currentUser) {
      const idToken = await auth.currentUser.getIdToken();
      if (idToken) {
        headers.Authorization = `Bearer ${idToken}`;
      }
    }
  } catch {
    // Best-effort token retrieval; never block offline/local operation
  }
  return headers;
}
