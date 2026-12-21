import React from 'react';
import { ShieldAlert } from 'lucide-react';
import { isAgencyKeyProvisioned } from '../lib/qrHandover';

interface DeviceAuthorizationNoticeProps {
  theme?: 'light' | 'dark';
  hasCredentialMismatch?: boolean;
}

/**
 * Displays NOTHING during normal clinical workflows once authenticated (login
 * automatically provisions the organisation's AES-256-GCM key).
 * Only renders a simple notice if local key material is missing or invalid.
 */
export const DeviceAuthorizationNotice: React.FC<DeviceAuthorizationNoticeProps> = ({
  theme = 'light',
  hasCredentialMismatch = false,
}) => {
  const authorized = isAgencyKeyProvisioned();

  if (authorized && !hasCredentialMismatch) {
    return null;
  }

  const dark = theme === 'dark';
  return (
    <div
      role="alert"
      className={`rounded-xl border px-3.5 py-2.5 text-xs flex items-center gap-2 ${
        dark
          ? 'bg-rose-950/40 border-rose-500/40 text-rose-200'
          : 'bg-rose-50 border-rose-200 text-rose-800'
      }`}
    >
      <ShieldAlert className="w-4 h-4 shrink-0 text-rose-500" />
      <span className="font-medium">
        Session security setup incomplete. Please sign out and sign in again.
      </span>
    </div>
  );
};
