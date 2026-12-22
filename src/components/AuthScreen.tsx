import React, { useState } from 'react';
import {
  Activity,
  AlertCircle,
  Ambulance,
  Hospital,
  Loader2,
  Sparkles,
} from 'lucide-react';
import { useAuth, type F2RUserRole } from '../context/AuthContext';

type AuthMode = 'login' | 'signup';

export const AuthScreen: React.FC = () => {
  const {
    role: storedRole,
    setRole,
    signInWithEmail,
    signUpWithEmail,
    signInWithGoogle,
    signInDemo,
  } = useAuth();

  const [mode, setMode] = useState<AuthMode>('login');
  const [selectedRole, setSelectedRole] = useState<F2RUserRole>(storedRole);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [googleSubmitting, setGoogleSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const handleSelectRole = (nextRole: F2RUserRole) => {
    setSelectedRole(nextRole);
    setRole(nextRole);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccessMsg(null);

    const trimmedEmail = email.trim();
    const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailPattern.test(trimmedEmail)) {
      setError('Please enter a valid email address.');
      return;
    }
    if (password.length < 6) {
      setError('Password must be at least 6 characters long.');
      return;
    }

    setSubmitting(true);
    try {
      if (mode === 'login') {
        await signInWithEmail(trimmedEmail, password, selectedRole);
      } else {
        setSuccessMsg('Account created successfully! Entering F2R...');
        await signUpWithEmail(trimmedEmail, password, selectedRole);
      }
    } catch (err) {
      setSuccessMsg(null);
      setError(err instanceof Error ? err.message : 'Unable to continue. Please try again.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleGoogleSignIn = async () => {
    setError(null);
    setGoogleSubmitting(true);
    try {
      await signInWithGoogle(selectedRole);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to sign in with Google.');
    } finally {
      setGoogleSubmitting(false);
    }
  };

  const handleDemoLogin = () => {
    setError(null);
    signInDemo(selectedRole);
  };

  const isBusy = submitting || googleSubmitting;

  return (
    <div className="min-h-screen bg-[#F8FAFC] flex items-center justify-center px-4 py-8 text-slate-900">
      <div className="w-full max-w-md bg-white border border-[#E2E8F0] rounded-2xl shadow-[0_10px_30px_rgba(15,23,42,0.06)] p-6 sm:p-8 space-y-5">
        {/* Brand Header */}
        <div className="flex flex-col items-center text-center space-y-2">
          <div className="w-12 h-12 rounded-2xl bg-[#0F766E] flex items-center justify-center shadow-md shadow-teal-900/15">
            <Activity className="w-6 h-6 text-white stroke-[2.3]" />
          </div>
          <div>
            <h1 className="text-xl font-extrabold tracking-tight text-slate-900">
              F2R · Field-to-Record
            </h1>
            <p className="text-xs text-slate-500 mt-0.5">
              Secure access to prehospital care documentation
            </p>
          </div>
        </div>

        {/* Mode Toggle Tabs: Log In | Create Account */}
        <div
          role="tablist"
          aria-label="Authentication mode"
          className="grid grid-cols-2 p-1 rounded-xl bg-slate-100 border border-[#E2E8F0]"
        >
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'login'}
            onClick={() => {
              setMode('login');
              setError(null);
            }}
            className={`py-2 text-xs font-semibold rounded-lg transition-all ${
              mode === 'login'
                ? 'bg-white text-slate-900 shadow-sm'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Log In
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'signup'}
            onClick={() => {
              setMode('signup');
              setError(null);
            }}
            className={`py-2 text-xs font-semibold rounded-lg transition-all ${
              mode === 'signup'
                ? 'bg-white text-slate-900 shadow-sm'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Create Account
          </button>
        </div>

        {/* Role Selector (Available in BOTH Log In and Create Account) */}
        <div className="space-y-1.5">
          <span className="block text-[11px] font-semibold uppercase tracking-wider text-slate-500">
            Select Role
          </span>
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => handleSelectRole('PARAMEDIC')}
              className={`flex items-center justify-center gap-2 py-2.5 px-3 rounded-xl border text-xs font-semibold transition-all ${
                selectedRole === 'PARAMEDIC'
                  ? 'border-[#0F766E] bg-teal-50 text-[#0F766E] ring-1 ring-[#0F766E]/25'
                  : 'border-[#E2E8F0] bg-white text-slate-600 hover:bg-slate-50'
              }`}
            >
              <Ambulance className="w-4 h-4 shrink-0" />
              <span>Paramedic</span>
            </button>
            <button
              type="button"
              onClick={() => handleSelectRole('ED')}
              className={`flex items-center justify-center gap-2 py-2.5 px-3 rounded-xl border text-xs font-semibold transition-all ${
                selectedRole === 'ED'
                  ? 'border-[#0F766E] bg-teal-50 text-[#0F766E] ring-1 ring-[#0F766E]/25'
                  : 'border-[#E2E8F0] bg-white text-slate-600 hover:bg-slate-50'
              }`}
            >
              <Hospital className="w-4 h-4 shrink-0" />
              <span>Emergency Dept</span>
            </button>
          </div>
        </div>

        {/* Success Banner */}
        {successMsg && (
          <div
            role="status"
            className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs font-semibold text-emerald-800"
          >
            <span>{successMsg}</span>
          </div>
        )}

        {/* Error Banner */}
        {error && (
          <div
            role="alert"
            className="flex items-start gap-2.5 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-800"
          >
            <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
        )}

        {/* Email & Password Form */}
        <form onSubmit={handleSubmit} className="space-y-3.5">
          <div className="space-y-1">
            <label htmlFor="auth-email" className="block text-xs font-semibold text-slate-700">
              Email Address
            </label>
            <input
              id="auth-email"
              type="email"
              autoComplete="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="name@hospital.org"
              disabled={isBusy}
              className="w-full rounded-xl border border-[#E2E8F0] bg-white px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#0F766E]/25 focus:border-[#0F766E] transition-colors disabled:bg-slate-50"
            />
          </div>

          <div className="space-y-1">
            <label htmlFor="auth-password" className="block text-xs font-semibold text-slate-700">
              Password
            </label>
            <input
              id="auth-password"
              type="password"
              autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
              required
              minLength={6}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="••••••••"
              disabled={isBusy}
              className="w-full rounded-xl border border-[#E2E8F0] bg-white px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#0F766E]/25 focus:border-[#0F766E] transition-colors disabled:bg-slate-50"
            />
          </div>

          <button
            type="submit"
            disabled={isBusy}
            className="w-full py-2.5 px-4 rounded-xl bg-[#0F766E] hover:bg-[#0D625C] text-white text-sm font-semibold shadow-sm transition-colors flex items-center justify-center gap-2 disabled:opacity-60 disabled:cursor-not-allowed"
          >
            {submitting && <Loader2 className="w-4 h-4 animate-spin" />}
            <span>
              {mode === 'login'
                ? `Log In as ${selectedRole === 'ED' ? 'Emergency Dept' : 'Paramedic'}`
                : `Create Account as ${selectedRole === 'ED' ? 'Emergency Dept' : 'Paramedic'}`}
            </span>
          </button>
        </form>

        {/* Divider */}
        <div className="relative flex items-center">
          <div className="flex-grow border-t border-[#E2E8F0]" />
          <span className="mx-3 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
            OR
          </span>
          <div className="flex-grow border-t border-[#E2E8F0]" />
        </div>

        {/* Google Sign-In */}
        <button
          type="button"
          onClick={handleGoogleSignIn}
          disabled={isBusy}
          className="w-full py-2.5 px-4 rounded-xl bg-white hover:bg-slate-50 border border-[#E2E8F0] text-slate-800 text-sm font-semibold shadow-xs transition-colors flex items-center justify-center gap-2.5 disabled:opacity-60 disabled:cursor-not-allowed"
        >
          {googleSubmitting ? (
            <Loader2 className="w-4 h-4 animate-spin text-slate-600" />
          ) : (
            <svg className="w-4 h-4" viewBox="0 0 24 24" aria-hidden="true">
              <path
                fill="#4285F4"
                d="M23.745 12.27c0-.79-.07-1.54-.19-2.27h-11.3v4.51h6.47c-.29 1.48-1.14 2.73-2.4 3.58v3h3.86c2.26-2.09 3.56-5.17 3.56-8.82Z"
              />
              <path
                fill="#34A853"
                d="M12.255 24c3.24 0 5.95-1.08 7.93-2.91l-3.86-3c-1.08.72-2.45 1.16-4.07 1.16-3.13 0-5.78-2.11-6.73-4.96h-3.98v3.09C3.515 21.3 7.565 24 12.255 24Z"
              />
              <path
                fill="#FBBC05"
                d="M5.525 14.29c-.25-.72-.38-1.49-.38-2.29s.14-1.57.38-2.29V6.62h-3.98a11.86 11.86 0 0 0 0 10.76l3.98-3.09Z"
              />
              <path
                fill="#EA4335"
                d="M12.255 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C18.205 1.19 15.495 0 12.255 0c-4.69 0-8.74 2.7-10.71 6.62l3.98 3.09c.95-2.85 3.6-4.96 6.73-4.96Z"
              />
            </svg>
          )}
          <span>Continue with Google</span>
        </button>

        {/* Demo Log In (Proof-of-Concept Exception) */}
        <button
          type="button"
          onClick={handleDemoLogin}
          disabled={isBusy}
          className="w-full py-2 px-4 rounded-xl bg-slate-50 hover:bg-slate-100 border border-dashed border-slate-300 text-slate-700 text-xs font-semibold transition-colors flex items-center justify-center gap-1.5 disabled:opacity-60"
        >
          <Sparkles className="w-3.5 h-3.5 text-[#0F766E]" />
          <span>
            Demo Log In ({selectedRole === 'ED' ? 'Emergency Dept' : 'Paramedic'})
          </span>
        </button>

        <p className="text-[11px] text-center text-slate-400">
          Your signed-in session stays available offline on this device.
        </p>
      </div>
    </div>
  );
};
