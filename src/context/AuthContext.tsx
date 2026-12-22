import React, { createContext, useContext, useEffect, useState, useCallback } from 'react';
import {
  onAuthStateChanged,
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  sendEmailVerification,
  signInWithPopup,
  signOut,
  type User,
} from 'firebase/auth';
import { auth, googleProvider, isFirebaseConfigured } from '../lib/firebase';

export type F2RUserRole = 'PARAMEDIC' | 'ED';

export interface DemoUserProfile {
  uid: string;
  email: string;
  displayName: string;
  role: F2RUserRole;
  isDemo: true;
}

const ROLE_STORAGE_KEY = 'f2r_selected_role';
const DEMO_STORAGE_KEY = 'f2r_demo_user';

function readStoredRole(): F2RUserRole {
  if (typeof window === 'undefined') return 'PARAMEDIC';
  const saved = window.localStorage.getItem(ROLE_STORAGE_KEY);
  return saved === 'ED' ? 'ED' : 'PARAMEDIC';
}

function readStoredDemoUser(): DemoUserProfile | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(DEMO_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as DemoUserProfile;
    if (parsed && parsed.isDemo && (parsed.role === 'PARAMEDIC' || parsed.role === 'ED')) {
      return parsed;
    }
    return null;
  } catch {
    return null;
  }
}

export interface AuthContextValue {
  user: User | null;
  demoUser: DemoUserProfile | null;
  role: F2RUserRole;
  setRole: (role: F2RUserRole) => void;
  isAuthenticated: boolean;
  loading: boolean;
  signInWithGoogle: (selectedRole?: F2RUserRole) => Promise<void>;
  signInWithEmail: (
    email: string,
    password: string,
    selectedRole?: F2RUserRole
  ) => Promise<void>;
  signUpWithEmail: (
    email: string,
    password: string,
    selectedRole?: F2RUserRole
  ) => Promise<void>;
  signInDemo: (selectedRole?: F2RUserRole) => void;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function mapAuthErrorMessage(err: unknown): string {
  const code =
    typeof err === 'object' && err !== null && 'code' in err
      ? String((err as { code?: unknown }).code || '')
      : '';

  switch (code) {
    case 'auth/invalid-email':
      return 'Invalid email format. Please check the email address.';
    case 'auth/user-not-found':
      return 'No account found with this email. Please create an account first.';
    case 'auth/wrong-password':
      return 'Incorrect password. Please try again.';
    case 'auth/invalid-credential':
      return 'No matching account found or incorrect password. Check your email or create an account first.';
    case 'auth/email-already-in-use':
      return 'This email already has an account. Switch to Log In instead.';
    case 'auth/weak-password':
      return 'Password must be at least 6 characters long.';
    case 'auth/unauthorized-domain':
      return 'This domain is not authorized in Firebase Console yet. Add it under Authentication -> Settings -> Authorized domains.';
    case 'auth/popup-closed-by-user':
    case 'auth/cancelled-popup-request':
      return 'Google sign-in was cancelled.';
    case 'auth/network-request-failed':
      return 'No internet connection right now. Please reconnect to sign in.';
    case 'auth/too-many-requests':
      return 'Too many attempts. Please wait a moment and try again.';
    default:
      return 'Unable to sign in right now. Please check your details and try again.';
  }
}

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<User | null>(null);
  const [demoUser, setDemoUser] = useState<DemoUserProfile | null>(() => readStoredDemoUser());
  const [role, setRoleState] = useState<F2RUserRole>(() => readStoredRole());
  const [loading, setLoading] = useState<boolean>(isFirebaseConfigured);

  const setRole = useCallback((nextRole: F2RUserRole) => {
    setRoleState(nextRole);
    try {
      window.localStorage.setItem(ROLE_STORAGE_KEY, nextRole);
    } catch {
      // ignore storage quota errors
    }
  }, []);

  useEffect(() => {
    if (!auth) {
      setLoading(false);
      return;
    }

    const unsubscribe = onAuthStateChanged(
      auth,
      (nextUser) => {
        setUser(nextUser);
        if (nextUser) {
          setDemoUser(null);
          try {
            window.localStorage.removeItem(DEMO_STORAGE_KEY);
          } catch {
            // ignore
          }
        }
        setLoading(false);
      },
      () => {
        setUser(null);
        setLoading(false);
      }
    );

    return () => unsubscribe();
  }, []);

  const signInWithGoogle = useCallback(
    async (selectedRole?: F2RUserRole) => {
      if (!auth) {
        throw new Error('Authentication is not configured for this environment yet.');
      }
      if (selectedRole) setRole(selectedRole);
      try {
        await signInWithPopup(auth, googleProvider);
      } catch (err) {
        throw new Error(mapAuthErrorMessage(err));
      }
    },
    [setRole]
  );

  const signInWithEmail = useCallback(
    async (email: string, password: string, selectedRole?: F2RUserRole) => {
      if (!auth) {
        throw new Error('Authentication is not configured for this environment yet.');
      }
      if (selectedRole) setRole(selectedRole);
      try {
        await signInWithEmailAndPassword(auth, email.trim(), password);
      } catch (err) {
        throw new Error(mapAuthErrorMessage(err));
      }
    },
    [setRole]
  );

  const signUpWithEmail = useCallback(
    async (email: string, password: string, selectedRole?: F2RUserRole) => {
      if (!auth) {
        throw new Error('Authentication is not configured for this environment yet.');
      }
      if (selectedRole) setRole(selectedRole);
      try {
        const cred = await createUserWithEmailAndPassword(auth, email.trim(), password);
        // Silently trigger email verification in the background without blocking login
        void sendEmailVerification(cred.user).catch(() => undefined);
      } catch (err) {
        throw new Error(mapAuthErrorMessage(err));
      }
    },
    [setRole]
  );

  const signInDemo = useCallback(
    (selectedRole?: F2RUserRole) => {
      const activeRole = selectedRole ?? role;
      setRole(activeRole);
      const profile: DemoUserProfile =
        activeRole === 'ED'
          ? {
              uid: 'demo-ed',
              email: 'demo.ed@f2r.local',
              displayName: 'Demo ED Physician',
              role: 'ED',
              isDemo: true,
            }
          : {
              uid: 'demo-paramedic',
              email: 'demo.paramedic@f2r.local',
              displayName: 'Demo Paramedic',
              role: 'PARAMEDIC',
              isDemo: true,
            };
      setDemoUser(profile);
      try {
        window.localStorage.setItem(DEMO_STORAGE_KEY, JSON.stringify(profile));
      } catch {
        // ignore
      }
    },
    [role, setRole]
  );

  const logout = useCallback(async () => {
    setDemoUser(null);
    try {
      window.localStorage.removeItem(DEMO_STORAGE_KEY);
    } catch {
      // ignore
    }
    if (!auth) return;
    // Intentionally do NOT wipe IndexedDB (f2r-paramedic-db) so offline clinical records remain safe
    await signOut(auth);
  }, []);

  return (
    <AuthContext.Provider
      value={{
        user,
        demoUser,
        role,
        setRole,
        isAuthenticated: Boolean(user || demoUser),
        loading,
        signInWithGoogle,
        signInWithEmail,
        signUpWithEmail,
        signInDemo,
        logout,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return ctx;
}
