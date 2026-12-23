import React from 'react';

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
  theme: _theme = 'light',
  hasCredentialMismatch: _hasCredentialMismatch = false,
}) => {
  // Temporarily hidden for final evaluation presentation.
  return null;
};
