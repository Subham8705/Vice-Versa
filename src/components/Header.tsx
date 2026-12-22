import React from 'react';
import { Wifi, WifiOff, Activity, LogOut, Menu, X, ShieldCheck, AlertTriangle } from 'lucide-react';
import { useNetworkStatus } from '../lib/useNetworkStatus';
import { useAuth } from '../context/AuthContext';
import type { AuthenticatedUser } from '../lib/authClient';
import type { ViewMode } from '../lib/types';

interface HeaderProps {
  viewMode: ViewMode;
  authenticatedUser?: AuthenticatedUser | null;
  needsReverification?: boolean;
  onLogout?: () => void;
  isSidebarOpen?: boolean;
  onToggleSidebar?: () => void;
}

export const Header: React.FC<HeaderProps> = ({
  viewMode,
  authenticatedUser,
  needsReverification = false,
  onLogout,
  isSidebarOpen = false,
  onToggleSidebar,
}) => {
  const { isOnline } = useNetworkStatus();
  const { user: firebaseUser, logout: firebaseLogout } = useAuth();
  const isHospital = viewMode === 'hospital';

  const handleSignOut = async () => {
    if (onLogout) {
      onLogout();
    }
    if (firebaseUser) {
      await firebaseLogout();
    }
  };

  const userInitial = (firebaseUser?.displayName || firebaseUser?.email || 'U')
    .charAt(0)
    .toUpperCase();

  return (
    <header
      className={`h-14 sm:h-16 border-b sticky top-0 z-30 transition-colors duration-300 backdrop-blur-xl print:hidden ${
        isHospital
          ? 'bg-[#070B13]/90 border-white/[0.08] text-slate-100 shadow-[0_4px_24px_rgba(0,0,0,0.45)]'
          : 'bg-white/90 border-slate-200/80 text-slate-900 shadow-[0_1px_12px_rgba(15,23,42,0.04)]'
      }`}
    >
      <div className="max-w-[1480px] h-full mx-auto px-3 sm:px-6 lg:px-8 flex items-center justify-between gap-2 sm:gap-3">
        {/* Top-Left Sidebar Toggle + Clinical Brand Crest */}
        <div className="flex items-center gap-2 sm:gap-2.5 min-w-0">
          {!isHospital && onToggleSidebar && (
            <button
              id="btn-toggle-sidebar"
              type="button"
              onClick={onToggleSidebar}
              aria-expanded={isSidebarOpen}
              aria-controls="paramedic-sidebar-drawer"
              aria-label={isSidebarOpen ? 'Close navigation menu' : 'Open navigation menu'}
              title={isSidebarOpen ? 'Close menu' : 'Open menu'}
              className={`w-9 h-9 sm:w-10 sm:h-10 rounded-xl flex items-center justify-center flex-shrink-0 border transition-all duration-200 active:scale-95 ${
                isSidebarOpen
                  ? 'bg-teal-50 border-teal-300 text-teal-700 shadow-sm'
                  : 'bg-slate-50/90 hover:bg-slate-100 border-slate-200/90 text-slate-600 hover:text-slate-900'
              }`}
            >
              {isSidebarOpen ? (
                <X className="w-4 h-4 sm:w-[18px] sm:h-[18px] stroke-[2.2]" />
              ) : (
                <Menu className="w-4 h-4 sm:w-[18px] sm:h-[18px] stroke-[2.2]" />
              )}
            </button>
          )}

          <div
            className={`w-9 h-9 sm:w-10 sm:h-10 rounded-xl flex items-center justify-center flex-shrink-0 transition-all ${
              isHospital
                ? 'bg-gradient-to-br from-teal-500/20 to-cyan-500/10 border border-teal-400/30 shadow-[0_0_20px_rgba(20,184,166,0.18)]'
                : 'bg-gradient-to-br from-teal-600 to-cyan-700 shadow-md shadow-teal-700/20 ring-1 ring-teal-500/20'
            }`}
          >
            <Activity className={`w-4 h-4 sm:w-5 sm:h-5 stroke-[2.4] ${isHospital ? 'text-teal-300' : 'text-white'}`} />
          </div>

          <div className="min-w-0">
            <div className="flex items-center gap-1.5 sm:gap-2">
              <span
                className={`font-display text-base sm:text-xl font-extrabold tracking-tight ${
                  isHospital ? 'text-white' : 'text-slate-900'
                }`}
              >
                F2R
              </span>
              <span
                className={`hidden xs:inline-block text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full border ${
                  isHospital
                    ? 'bg-teal-500/10 text-teal-300 border-teal-500/30'
                    : 'bg-teal-50 text-teal-700 border-teal-200/80'
                }`}
              >
                {isHospital ? 'ED Receiving' : 'EMS Care'}
              </span>
            </div>
            <p
              className={`text-[11px] font-medium hidden lg:block tracking-tight truncate ${
                isHospital ? 'text-slate-400' : 'text-slate-500'
              }`}
            >
              {isHospital
                ? 'Emergency Department Inbound Handover Board'
                : 'Rapid voice-to-chart prehospital documentation'}
            </p>
          </div>
        </div>

        {/* Authenticated User & Role Identity */}
        <div className="flex items-center gap-2 flex-shrink-0">
          {authenticatedUser && (
            <div
              id="header-user-identity"
              className={`hidden sm:flex items-center gap-2 px-3 py-1.5 rounded-xl border text-xs ${
                isHospital
                  ? 'bg-white/[0.04] border-white/[0.1] text-slate-200'
                  : 'bg-slate-50 border-slate-200 text-slate-800'
              }`}
            >
              <ShieldCheck className="w-3.5 h-3.5 text-teal-500 shrink-0" />
              <span className="font-semibold truncate max-w-[140px]">
                {authenticatedUser.fullName}
              </span>
              <span
                className={`text-[10px] font-bold uppercase px-2 py-0.5 rounded-full ${
                  authenticatedUser.role === 'ED'
                    ? 'bg-teal-500/20 text-teal-300 border border-teal-500/30'
                    : 'bg-teal-100 text-teal-800 border border-teal-200'
                }`}
              >
                {authenticatedUser.role === 'ED' ? 'Emergency Dept' : 'Paramedic'}
              </span>
              <span className="hidden lg:inline font-mono text-[10px] text-slate-400">
                {authenticatedUser.organisationId}
              </span>
            </div>
          )}

          {needsReverification && (
            <div
              title="Offline cached session — reconnect to verify account and sync with hospital"
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-semibold bg-amber-500/15 text-amber-500 border border-amber-500/30"
            >
              <AlertTriangle className="w-3.5 h-3.5" />
              <span className="hidden md:inline">Re-verify online</span>
            </div>
          )}

          <div
            id="status-pill"
            className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-full text-[11px] font-semibold border transition-all ${
              isHospital
                ? isOnline
                  ? 'bg-emerald-500/10 text-emerald-300 border-emerald-500/25'
                  : 'bg-amber-500/10 text-amber-300 border-amber-500/30'
                : isOnline
                ? 'bg-emerald-50/90 text-emerald-800 border-emerald-200/80'
                : 'bg-amber-50 text-amber-800 border-amber-200'
            }`}
            title={isOnline ? 'Connected' : 'Offline — local capture preserved'}
          >
            <span
              className={`w-1.5 h-1.5 rounded-full ${
                isOnline ? 'bg-emerald-500 animate-pulse' : 'bg-amber-500'
              }`}
            />
            {isOnline ? (
              <span className="flex items-center gap-1">
                <Wifi className="w-3.5 h-3.5 text-emerald-500" />
                <span className="hidden sm:inline">Connected</span>
              </span>
            ) : (
              <span className="flex items-center gap-1">
                <WifiOff className="w-3.5 h-3.5 text-amber-500" />
                <span className="hidden sm:inline">Offline</span>
              </span>
            )}
          </div>

          {firebaseUser && (
            <div
              id="header-firebase-user"
              className={`hidden md:flex items-center gap-2 px-2.5 py-1 rounded-xl border text-xs ${
                isHospital
                  ? 'bg-white/[0.04] border-white/[0.1] text-slate-200'
                  : 'bg-slate-50 border-slate-200 text-slate-700'
              }`}
              title={firebaseUser.email || undefined}
            >
              {firebaseUser.photoURL ? (
                <img
                  src={firebaseUser.photoURL}
                  alt=""
                  className="w-5 h-5 rounded-full object-cover shrink-0"
                />
              ) : (
                <span className="w-5 h-5 rounded-full bg-[#0F766E] text-white text-[10px] font-bold flex items-center justify-center shrink-0">
                  {userInitial}
                </span>
              )}
              <span className="font-medium truncate max-w-[150px]">
                {firebaseUser.email}
              </span>
            </div>
          )}

          {(onLogout || firebaseUser) && (
            <button
              id="btn-logout"
              type="button"
              onClick={() => void handleSignOut()}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold border transition-colors ${
                isHospital
                  ? 'bg-white/[0.06] hover:bg-rose-500/20 text-slate-200 hover:text-rose-200 border-white/[0.12]'
                  : 'bg-white hover:bg-rose-50 text-slate-700 hover:text-rose-700 border-slate-200'
              }`}
            >
              <LogOut className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Sign Out</span>
            </button>
          )}
        </div>
      </div>
    </header>
  );
};
