import { provisionQRHandoverKey } from './qrHandover';

export type AppAuthRole = 'PARAMEDIC' | 'ED';

export interface AuthenticatedUser {
  userId: string;
  fullName: string;
  email: string;
  role: AppAuthRole;
  organisationId: string;
  staffId: string;
  status: 'Active' | 'Pending' | 'Suspended' | 'Disabled';
}

export interface AuthSessionMeta {
  sessionId: string;
  expiresAt: string;
  idleExpiresAt: string;
}

export interface AuthStateSnapshot {
  user: AuthenticatedUser | null;
  session: AuthSessionMeta | null;
  offlineCached: boolean;
  needsReverification: boolean;
}

const OFFLINE_SESSION_META_KEY = 'f2r_offline_auth_meta_v1';

interface CachedOfflineMeta {
  user: AuthenticatedUser;
  session: AuthSessionMeta;
}

let memoryOfflineMeta: CachedOfflineMeta | null = null;

function saveOfflineSessionMeta(user: AuthenticatedUser, session: AuthSessionMeta): void {
  const payload: CachedOfflineMeta = { user, session };
  memoryOfflineMeta = payload;
  if (typeof sessionStorage === 'undefined') return;
  try {
    // Store non-sensitive identity metadata only (never passwords or session cookies)
    sessionStorage.setItem(OFFLINE_SESSION_META_KEY, JSON.stringify(payload));
  } catch {
    // ignore storage quota errors
  }
}

function loadOfflineSessionMeta(): CachedOfflineMeta | null {
  let parsed: CachedOfflineMeta | null = memoryOfflineMeta;
  if (typeof sessionStorage !== 'undefined') {
    try {
      const raw = sessionStorage.getItem(OFFLINE_SESSION_META_KEY);
      if (raw) {
        parsed = JSON.parse(raw) as CachedOfflineMeta;
      }
    } catch {
      parsed = null;
    }
  }
  if (!parsed?.user?.userId || !parsed?.session?.expiresAt) return null;
  if (new Date(parsed.session.expiresAt).getTime() <= Date.now()) {
    clearOfflineSessionMeta();
    return null;
  }
  return parsed;
}

export function clearOfflineSessionMeta(): void {
  memoryOfflineMeta = null;
  if (typeof sessionStorage === 'undefined') return;
  try {
    sessionStorage.removeItem(OFFLINE_SESSION_META_KEY);
  } catch {
    // ignore
  }
}

/**
 * Instant one-click Demo Log In for evaluators/visitors without requiring backend credentials.
 */
export function signInDemo(role: AppAuthRole = 'PARAMEDIC'): {
  ok: true;
  user: AuthenticatedUser;
  session: AuthSessionMeta;
} {
  const now = Date.now();
  const isED = role === 'ED';
  const user: AuthenticatedUser = {
    userId: isED ? 'demo-ed-01' : 'demo-medic-01',
    fullName: isED ? 'Demo ED Clinician' : 'Demo Paramedic',
    email: isED ? 'demo.ed@f2r.local' : 'demo.medic@f2r.local',
    role,
    organisationId: isED ? 'ED-TRAUMA-1' : 'MEDIC-04',
    staffId: isED ? 'ED-DEMO-01' : 'EMS-DEMO-04',
    status: 'Active',
  };
  const session: AuthSessionMeta = {
    sessionId: `demo-session-${now}`,
    expiresAt: new Date(now + 8 * 60 * 60 * 1000).toISOString(),
    idleExpiresAt: new Date(now + 2 * 60 * 60 * 1000).toISOString(),
  };
  saveOfflineSessionMeta(user, session);
  return { ok: true, user, session };
}

export async function fetchCurrentSession(): Promise<AuthStateSnapshot> {
  try {
    const resp = await fetch('/api/auth/me', {
      method: 'GET',
      credentials: 'include',
    });
    if (resp.status === 401 || resp.status === 403) {
      clearOfflineSessionMeta();
      return { user: null, session: null, offlineCached: false, needsReverification: false };
    }
    if (!resp.ok) {
      throw new Error('Server unavailable');
    }
    const data = (await resp.json()) as {
      user: AuthenticatedUser;
      session: AuthSessionMeta;
      agencyKeyBase64Url?: string;
    };
    if (data.agencyKeyBase64Url) {
      provisionQRHandoverKey(data.agencyKeyBase64Url, { source: 'admin-provisioned' });
    }
    saveOfflineSessionMeta(data.user, data.session);
    return {
      user: data.user,
      session: data.session,
      offlineCached: false,
      needsReverification: false,
    };
  } catch {
    // Offline fallback ONLY if user was already authenticated in this session
    const cached = loadOfflineSessionMeta();
    if (cached) {
      return {
        user: cached.user,
        session: cached.session,
        offlineCached: true,
        needsReverification: true,
      };
    }
    return { user: null, session: null, offlineCached: false, needsReverification: false };
  }
}

export async function signInWithCredentials(params: {
  email: string;
  password: string;
  deviceLabel?: string;
}): Promise<
  | { ok: true; user: AuthenticatedUser; session: AuthSessionMeta }
  | { ok: false; error: string }
> {
  try {
    const resp = await fetch('/api/auth/login', {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: params.email.trim(),
        password: params.password,
        deviceLabel:
          params.deviceLabel ||
          (typeof navigator !== 'undefined' ? navigator.userAgent.slice(0, 60) : 'Browser'),
      }),
    });
    const data = (await resp.json().catch(() => ({}))) as {
      user?: AuthenticatedUser;
      session?: AuthSessionMeta;
      agencyKeyBase64Url?: string;
      error?: string;
    };
    if (!resp.ok || !data.user || !data.session) {
      return { ok: false, error: data.error || 'Sign-in failed. Check your credentials.' };
    }
    if (data.agencyKeyBase64Url) {
      provisionQRHandoverKey(data.agencyKeyBase64Url, { source: 'admin-provisioned' });
    }
    saveOfflineSessionMeta(data.user, data.session);
    return { ok: true, user: data.user, session: data.session };
  } catch {
    return {
      ok: false,
      error: 'Unable to reach authentication server. Internet connection is required to sign in.',
    };
  }
}

export async function signOutSession(): Promise<void> {
  clearOfflineSessionMeta();
  try {
    await fetch('/api/auth/logout', {
      method: 'POST',
      credentials: 'include',
    });
  } catch {
    // ignore network failure on logout after clearing client state
  }
}

export async function refreshActiveSession(): Promise<AuthStateSnapshot> {
  try {
    const resp = await fetch('/api/auth/refresh', {
      method: 'POST',
      credentials: 'include',
    });
    if (resp.status === 401 || resp.status === 403) {
      clearOfflineSessionMeta();
      return { user: null, session: null, offlineCached: false, needsReverification: false };
    }
    if (!resp.ok) throw new Error('Refresh failed');
    const data = (await resp.json()) as {
      user: AuthenticatedUser;
      session: AuthSessionMeta;
      agencyKeyBase64Url?: string;
    };
    if (data.agencyKeyBase64Url) {
      provisionQRHandoverKey(data.agencyKeyBase64Url, { source: 'admin-provisioned' });
    }
    saveOfflineSessionMeta(data.user, data.session);
    return {
      user: data.user,
      session: data.session,
      offlineCached: false,
      needsReverification: false,
    };
  } catch {
    const cached = loadOfflineSessionMeta();
    return cached
      ? {
          user: cached.user,
          session: cached.session,
          offlineCached: true,
          needsReverification: true,
        }
      : { user: null, session: null, offlineCached: false, needsReverification: false };
  }
}

export async function registerAccount(params: {
  fullName: string;
  email: string;
  password: string;
  role: AppAuthRole;
  organisationId: string;
  staffId: string;
}): Promise<{ ok: boolean; message: string }> {
  try {
    const resp = await fetch('/api/auth/register', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(params),
    });
    const data = (await resp.json().catch(() => ({}))) as {
      user?: AuthenticatedUser;
      error?: string;
    };
    if (!resp.ok || !data.user) {
      return { ok: false, message: data.error || 'Unable to register account.' };
    }
    return {
      ok: true,
      message: `Account registered for ${data.user.email} (${data.user.role}). You may now sign in.`,
    };
  } catch {
    return { ok: false, message: 'Unable to reach authentication server.' };
  }
}

export async function requestPasswordReset(
  email: string
): Promise<{ ok: boolean; message: string; devResetToken?: string }> {
  try {
    const resp = await fetch('/api/auth/forgot-password', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: email.trim() }),
    });
    const data = (await resp.json().catch(() => ({}))) as {
      ok?: boolean;
      message?: string;
      error?: string;
      devResetToken?: string;
    };
    if (!resp.ok) {
      return { ok: false, message: data.error || 'Unable to process reset request.' };
    }
    return {
      ok: true,
      message:
        data.message ||
        'If an active account matches that email, a password reset token has been issued.',
      devResetToken: data.devResetToken,
    };
  } catch {
    return { ok: false, message: 'Network unavailable. Connect to reset password.' };
  }
}

export async function completePasswordReset(params: {
  token: string;
  newPassword: string;
}): Promise<{ ok: boolean; message: string }> {
  try {
    const resp = await fetch('/api/auth/reset-password', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(params),
    });
    const data = (await resp.json().catch(() => ({}))) as {
      ok?: boolean;
      message?: string;
      error?: string;
    };
    if (!resp.ok) {
      return { ok: false, message: data.error || 'Password reset failed.' };
    }
    return { ok: true, message: data.message || 'Password updated. You may now sign in.' };
  } catch {
    return { ok: false, message: 'Network unavailable. Connect to reset password.' };
  }
}

export async function provisionAccountByAdmin(params: {
  adminKey: string;
  fullName: string;
  email: string;
  password: string;
  role: AppAuthRole;
  organisationId: string;
  staffId: string;
  status: 'Active' | 'Pending' | 'Suspended' | 'Disabled';
}): Promise<{ ok: boolean; user?: AuthenticatedUser; message: string }> {
  try {
    const resp = await fetch('/api/admin/users', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-F2R-Admin-Key': params.adminKey.trim(),
      },
      body: JSON.stringify({
        fullName: params.fullName.trim(),
        email: params.email.trim(),
        password: params.password,
        role: params.role,
        organisationId: params.organisationId.trim(),
        staffId: params.staffId.trim(),
        status: params.status,
      }),
    });
    const data = (await resp.json().catch(() => ({}))) as {
      user?: AuthenticatedUser;
      error?: string;
    };
    if (!resp.ok || !data.user) {
      return {
        ok: false,
        message: data.error || 'Unable to provision account. Check administrator key.',
      };
    }
    return {
      ok: true,
      user: data.user,
      message: `Account created for ${data.user.fullName} (${data.user.role} · ${data.user.status}). You can now sign in.`,
    };
  } catch {
    return {
      ok: false,
      message: 'Unable to reach server. Connect to register an account.',
    };
  }
}

export function resolveAuthorizedRoute(
  role: AppAuthRole,
  hash: string
): {
  authorizedView: 'paramedic' | 'hospital';
  redirectHash: string;
  permissionDeniedMessage: string | null;
} {
  const clean = hash.trim().toLowerCase();
  if (role === 'PARAMEDIC') {
    if (clean.startsWith('#/ed') || clean.startsWith('#/hospital')) {
      return {
        authorizedView: 'paramedic',
        redirectHash: '#/paramedic',
        permissionDeniedMessage:
          'Access denied: Emergency Department workspace requires an ED account.',
      };
    }
    return {
      authorizedView: 'paramedic',
      redirectHash: '#/paramedic',
      permissionDeniedMessage: null,
    };
  }

  // role === 'ED'
  if (clean.startsWith('#/paramedic')) {
    return {
      authorizedView: 'hospital',
      redirectHash: '#/ed',
      permissionDeniedMessage:
        'Access denied: Paramedic workspace requires a Paramedic account.',
    };
  }
  return {
    authorizedView: 'hospital',
    redirectHash: '#/ed',
    permissionDeniedMessage: null,
  };
}
