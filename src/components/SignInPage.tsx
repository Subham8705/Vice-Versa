import React, { useState } from 'react';
import {
  Activity,
  AlertCircle,
  Ambulance,
  ArrowLeft,
  CheckCircle2,
  Eye,
  EyeOff,
  Lock,
  MonitorDot,
  ShieldCheck,
  UserPlus,
} from 'lucide-react';
import {
  completePasswordReset,
  registerAccount,
  requestPasswordReset,
  signInWithCredentials,
  signInDemo,
  type AppAuthRole,
  type AuthenticatedUser,
  type AuthSessionMeta,
} from '../lib/authClient';

interface SignInPageProps {
  onSignedIn: (user: AuthenticatedUser, session: AuthSessionMeta, notice?: string) => void;
}

export const SignInPage: React.FC<SignInPageProps> = ({ onSignedIn }) => {
  const [selectedWorkspace, setSelectedWorkspace] = useState<AppAuthRole>('PARAMEDIC');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  // Account registration state
  const [registerMode, setRegisterMode] = useState(false);
  const [regName, setRegName] = useState('');
  const [regEmail, setRegEmail] = useState('');
  const [regRole, setRegRole] = useState<AppAuthRole>('PARAMEDIC');
  const [regOrg, setRegOrg] = useState('ORG-METRO-ED');
  const [regStaffId, setRegStaffId] = useState('');
  const [regPassword, setRegPassword] = useState('');

  // Forgot password state
  const [forgotMode, setForgotMode] = useState(false);
  const [resetEmail, setResetEmail] = useState('');
  const [resetToken, setResetToken] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [resetStep, setResetStep] = useState<'request' | 'confirm'>('request');
  const [resetFeedback, setResetFeedback] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  const handleSignIn = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    if (!email.trim() || !email.includes('@')) {
      setErrorMsg('Please enter a valid work email address.');
      return;
    }
    if (!password) {
      setErrorMsg('Please enter your password.');
      return;
    }

    setIsLoading(true);
    try {
      const result = await signInWithCredentials({ email, password });
      if (!result.ok) {
        setErrorMsg(result.error);
        return;
      }
      const mismatchNotice =
        result.user.role !== selectedWorkspace
          ? `Signed in with your assigned ${
              result.user.role === 'PARAMEDIC' ? 'Paramedic' : 'Emergency Department'
            } role.`
          : undefined;
      onSignedIn(result.user, result.session, mismatchNotice);
    } finally {
      setIsLoading(false);
    }
  };

  const handleRequestReset = async (e: React.FormEvent) => {
    e.preventDefault();
    setResetFeedback(null);
    if (!resetEmail.trim() || !resetEmail.includes('@')) {
      setResetFeedback({ type: 'error', text: 'Enter a valid email address.' });
      return;
    }
    setIsLoading(true);
    try {
      const res = await requestPasswordReset(resetEmail);
      setResetFeedback({
        type: res.ok ? 'success' : 'error',
        text: res.devResetToken
          ? `${res.message} (Dev Reset Token: ${res.devResetToken})`
          : res.message,
      });
      if (res.ok) {
        if (res.devResetToken) setResetToken(res.devResetToken);
        setResetStep('confirm');
      }
    } finally {
      setIsLoading(false);
    }
  };

  const handleConfirmReset = async (e: React.FormEvent) => {
    e.preventDefault();
    setResetFeedback(null);
    if (!resetToken.trim() || !newPassword) {
      setResetFeedback({ type: 'error', text: 'Enter reset token and new password.' });
      return;
    }
    setIsLoading(true);
    try {
      const res = await completePasswordReset({ token: resetToken, newPassword });
      setResetFeedback({ type: res.ok ? 'success' : 'error', text: res.message });
      if (res.ok) {
        setForgotMode(false);
        setResetStep('request');
        setPassword('');
      }
    } finally {
      setIsLoading(false);
    }
  };

  const handleRegisterAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSuccessMsg(null);
    if (!regName.trim() || !regEmail.trim() || !regPassword) {
      setErrorMsg('Full name, email, and password are required.');
      return;
    }
    setIsLoading(true);
    try {
      const res = await registerAccount({
        fullName: regName,
        email: regEmail,
        password: regPassword,
        role: regRole,
        organisationId: regOrg,
        staffId: regStaffId,
      });
      if (!res.ok) {
        setErrorMsg(res.message);
        return;
      }
      setSuccessMsg(res.message);
      setEmail(regEmail.trim());
      setSelectedWorkspace(regRole);
      setPassword('');
      setRegPassword('');
      setRegisterMode(false);
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-100 flex flex-col justify-center items-center p-4 sm:p-6">
      <div className="w-full max-w-md bg-white border border-slate-200 rounded-2xl shadow-sm overflow-hidden">
        {/* Hospital Branding Header */}
        <div className="bg-slate-900 text-white px-6 py-5 border-b border-slate-800">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-teal-600 flex items-center justify-center shrink-0">
              <Activity className="w-5 h-5 text-white stroke-[2.4]" />
            </div>
            <div>
              <h1 className="text-lg font-bold tracking-tight">F2R</h1>
              <p className="text-xs text-slate-300">Emergency Patient Handover System</p>
            </div>
          </div>
          <p className="text-xs text-slate-300 mt-3 leading-relaxed">
            Welcome. Sign in with your authorised clinical account to access your assigned workspace.
          </p>
        </div>

        <div className="p-6 space-y-5">
          {registerMode ? (
            <div className="space-y-4">
              <button
                type="button"
                onClick={() => {
                  setRegisterMode(false);
                  setErrorMsg(null);
                }}
                className="inline-flex items-center gap-1 text-xs font-semibold text-slate-600 hover:text-slate-900"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>Back to Sign In</span>
              </button>

              <div>
                <h2 className="text-sm font-bold text-slate-900">
                  Create Account
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Register a Paramedic or Emergency Department account. Role access is enforced on the server.
                </p>
              </div>

              {errorMsg && (
                <div
                  role="alert"
                  className="rounded-lg bg-rose-50 border border-rose-200 px-3.5 py-2.5 text-xs text-rose-800 flex items-start gap-2"
                >
                  <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                  <span>{errorMsg}</span>
                </div>
              )}

              <form onSubmit={(e) => void handleRegisterAccount(e)} className="space-y-3 text-xs">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">Full Name</label>
                    <input
                      id="register-fullname"
                      type="text"
                      required
                      value={regName}
                      onChange={(e) => setRegName(e.target.value)}
                      placeholder="e.g. Dr. Alan Reyes"
                      className="w-full h-9 rounded-lg border border-slate-300 px-3 text-xs"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">Staff / Employee ID</label>
                    <input
                      id="register-staffid"
                      type="text"
                      value={regStaffId}
                      onChange={(e) => setRegStaffId(e.target.value)}
                      placeholder="e.g. PM-401 or ED-101"
                      className="w-full h-9 rounded-lg border border-slate-300 px-3 text-xs font-mono"
                    />
                  </div>
                </div>

                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Work Email</label>
                  <input
                    id="register-email"
                    type="email"
                    required
                    value={regEmail}
                    onChange={(e) => setRegEmail(e.target.value)}
                    placeholder="clinician@hospital.org"
                    className="w-full h-9 rounded-lg border border-slate-300 px-3 text-xs"
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">Role</label>
                    <select
                      id="register-role"
                      value={regRole}
                      onChange={(e) => setRegRole(e.target.value as AppAuthRole)}
                      className="w-full h-9 rounded-lg border border-slate-300 px-2 text-xs bg-white"
                    >
                      <option value="PARAMEDIC">Paramedic</option>
                      <option value="ED">Emergency Dept</option>
                    </select>
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">Organisation</label>
                    <input
                      id="register-org"
                      type="text"
                      required
                      value={regOrg}
                      onChange={(e) => setRegOrg(e.target.value)}
                      className="w-full h-9 rounded-lg border border-slate-300 px-2.5 text-xs font-mono"
                    />
                  </div>
                </div>

                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    Initial Password (10+ chars, upper, lower, number, symbol)
                  </label>
                  <input
                    id="register-password"
                    type="password"
                    required
                    value={regPassword}
                    onChange={(e) => setRegPassword(e.target.value)}
                    placeholder="Strong password"
                    className="w-full h-9 rounded-lg border border-slate-300 px-3 text-xs"
                  />
                </div>

                <button
                  id="btn-register-submit"
                  type="submit"
                  disabled={isLoading}
                  className="w-full h-10 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold flex items-center justify-center gap-1.5 disabled:opacity-50"
                >
                  <UserPlus className="w-4 h-4" />
                  <span>{isLoading ? 'Creating Account...' : 'Create Authorised Account'}</span>
                </button>
              </form>
            </div>
          ) : !forgotMode ? (
            <>
              {/* Workspace Selection */}
              <div>
                <span className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-2">
                  Select Workspace
                </span>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    id="btn-select-paramedic-login"
                    type="button"
                    onClick={() => {
                      setSelectedWorkspace('PARAMEDIC');
                      setErrorMsg(null);
                    }}
                    className={`flex items-center justify-center gap-2 py-2.5 px-3 rounded-xl border text-xs font-bold transition-colors ${
                      selectedWorkspace === 'PARAMEDIC'
                        ? 'bg-teal-50 border-teal-600 text-teal-900'
                        : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'
                    }`}
                  >
                    <Ambulance className="w-4 h-4 text-teal-600" />
                    <span>Paramedic</span>
                  </button>
                  <button
                    id="btn-select-ed-login"
                    type="button"
                    onClick={() => {
                      setSelectedWorkspace('ED');
                      setErrorMsg(null);
                    }}
                    className={`flex items-center justify-center gap-2 py-2.5 px-3 rounded-xl border text-xs font-bold transition-colors ${
                      selectedWorkspace === 'ED'
                        ? 'bg-slate-900 border-slate-900 text-white'
                        : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'
                    }`}
                  >
                    <MonitorDot className="w-4 h-4 text-teal-400" />
                    <span>Emergency Dept</span>
                  </button>
                </div>
              </div>

              {successMsg && (
                <div
                  id="signin-success-banner"
                  className="rounded-lg bg-emerald-50 border border-emerald-200 px-3.5 py-2.5 text-xs text-emerald-800 flex items-start gap-2"
                >
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                  <span>{successMsg}</span>
                </div>
              )}

              {errorMsg && (
                <div
                  id="signin-error-banner"
                  role="alert"
                  className="rounded-lg bg-rose-50 border border-rose-200 px-3.5 py-2.5 text-xs text-rose-800 flex items-start gap-2"
                >
                  <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                  <span>{errorMsg}</span>
                </div>
              )}

              <form onSubmit={(e) => void handleSignIn(e)} className="space-y-4">
                <div>
                  <label
                    htmlFor="signin-email"
                    className="block text-xs font-semibold text-slate-700 mb-1"
                  >
                    Work Email Address
                  </label>
                  <input
                    id="signin-email"
                    type="email"
                    autoComplete="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder={
                      selectedWorkspace === 'PARAMEDIC'
                        ? 'paramedic@ems.hospital.org'
                        : 'physician@ed.hospital.org'
                    }
                    className="w-full h-10 rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-500"
                  />
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label
                      htmlFor="signin-password"
                      className="block text-xs font-semibold text-slate-700"
                    >
                      Password
                    </label>
                    <button
                      id="btn-forgot-password"
                      type="button"
                      onClick={() => {
                        setForgotMode(true);
                        setResetEmail(email);
                        setResetFeedback(null);
                      }}
                      className="text-xs font-semibold text-teal-700 hover:underline"
                    >
                      Forgot password?
                    </button>
                  </div>
                  <div className="relative">
                    <input
                      id="signin-password"
                      type={showPassword ? 'text' : 'password'}
                      autoComplete="current-password"
                      required
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="Enter your password"
                      className="w-full h-10 rounded-lg border border-slate-300 bg-white pl-3 pr-10 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-500"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((prev) => !prev)}
                      aria-label={showPassword ? 'Hide password' : 'Show password'}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-500 hover:text-slate-800 p-1"
                    >
                      {showPassword ? (
                        <EyeOff className="w-4 h-4" />
                      ) : (
                        <Eye className="w-4 h-4" />
                      )}
                    </button>
                  </div>
                </div>

                <button
                  id="btn-signin-submit"
                  type="submit"
                  disabled={isLoading}
                  className="w-full h-10 rounded-lg bg-teal-600 hover:bg-teal-700 text-white text-sm font-bold transition-colors flex items-center justify-center gap-2 disabled:opacity-50"
                >
                  <Lock className="w-4 h-4" />
                  <span>
                    {isLoading
                      ? 'Signing In...'
                      : `Sign In to ${
                          selectedWorkspace === 'PARAMEDIC' ? 'Paramedic' : 'Emergency Dept'
                        }`}
                  </span>
                </button>
              </form>

              <div className="pt-3 border-t border-slate-100 space-y-2">
                <button
                  id="btn-demo-login"
                  type="button"
                  onClick={() => {
                    const demo = signInDemo(selectedWorkspace);
                    onSignedIn(
                      demo.user,
                      demo.session,
                      `Signed in as ${demo.user.fullName} (Demo Mode).`
                    );
                  }}
                  className="w-full h-10 rounded-lg border border-teal-300 bg-teal-50 hover:bg-teal-100 text-teal-900 text-xs font-bold flex items-center justify-center gap-1.5 transition-colors"
                >
                  <ShieldCheck className="w-4 h-4 text-teal-600" />
                  <span>
                    Demo Log In ({selectedWorkspace === 'PARAMEDIC' ? 'Paramedic' : 'Emergency Dept'})
                  </span>
                </button>
                <button
                  id="btn-open-register"
                  type="button"
                  onClick={() => {
                    setRegisterMode(true);
                    setErrorMsg(null);
                    setSuccessMsg(null);
                  }}
                  className="w-full h-9 rounded-lg border border-slate-300 bg-slate-50 hover:bg-slate-100 text-slate-800 text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors"
                >
                  <UserPlus className="w-3.5 h-3.5 text-teal-600" />
                  <span>Create Account</span>
                </button>
                <div className="text-[11px] text-slate-500 flex items-start gap-2">
                  <ShieldCheck className="w-4 h-4 text-teal-600 shrink-0 mt-0.5" />
                  <span>
                    Role access and secure handover encryption are managed automatically after sign-in.
                  </span>
                </div>
              </div>
            </>
          ) : (
            <div className="space-y-4">
              <button
                type="button"
                onClick={() => {
                  setForgotMode(false);
                  setResetStep('request');
                  setResetFeedback(null);
                }}
                className="inline-flex items-center gap-1 text-xs font-semibold text-slate-600 hover:text-slate-900"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>Back to Sign In</span>
              </button>

              <div>
                <h2 className="text-sm font-bold text-slate-900">Reset Password</h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Request a password reset token or enter an administrator-issued reset token.
                </p>
              </div>

              {resetFeedback && (
                <div
                  className={`rounded-lg border px-3 py-2 text-xs flex items-start gap-2 ${
                    resetFeedback.type === 'success'
                      ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                      : 'bg-rose-50 border-rose-200 text-rose-800'
                  }`}
                >
                  {resetFeedback.type === 'success' ? (
                    <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                  ) : (
                    <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  )}
                  <span className="break-all">{resetFeedback.text}</span>
                </div>
              )}

              {resetStep === 'request' ? (
                <form onSubmit={(e) => void handleRequestReset(e)} className="space-y-3">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Account Email Address
                    </label>
                    <input
                      type="email"
                      required
                      value={resetEmail}
                      onChange={(e) => setResetEmail(e.target.value)}
                      className="w-full h-10 rounded-lg border border-slate-300 px-3 text-sm"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={isLoading}
                    className="w-full h-10 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold"
                  >
                    {isLoading ? 'Requesting...' : 'Request Reset Token'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setResetStep('confirm')}
                    className="w-full text-xs font-semibold text-teal-700 hover:underline"
                  >
                    I already have a reset token
                  </button>
                </form>
              ) : (
                <form onSubmit={(e) => void handleConfirmReset(e)} className="space-y-3">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Reset Token
                    </label>
                    <input
                      type="text"
                      required
                      value={resetToken}
                      onChange={(e) => setResetToken(e.target.value)}
                      placeholder="Paste reset token"
                      className="w-full h-10 rounded-lg border border-slate-300 px-3 text-xs font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      New Password (10+ chars, upper, lower, number, symbol)
                    </label>
                    <input
                      type="password"
                      required
                      value={newPassword}
                      onChange={(e) => setNewPassword(e.target.value)}
                      className="w-full h-10 rounded-lg border border-slate-300 px-3 text-sm"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={isLoading}
                    className="w-full h-10 rounded-lg bg-teal-600 hover:bg-teal-700 text-white text-xs font-bold"
                  >
                    {isLoading ? 'Updating...' : 'Update Password'}
                  </button>
                </form>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
