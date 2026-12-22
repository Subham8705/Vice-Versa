import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

export type AuthRole = 'PARAMEDIC' | 'ED';
export type AccountStatus = 'Active' | 'Pending' | 'Suspended' | 'Disabled';

export interface ServerUserRecord {
  userId: string;
  fullName: string;
  email: string;
  passwordHash: string;
  role: AuthRole;
  organisationId: string;
  staffId: string;
  status: AccountStatus;
  createdAt: string;
  updatedAt: string;
}

export type PublicUserView = Omit<ServerUserRecord, 'passwordHash'>;

export interface ServerSessionRecord {
  sessionHash: string;
  sessionId: string;
  userId: string;
  role: AuthRole;
  organisationId: string;
  deviceLabel: string;
  createdAt: string;
  expiresAt: string;
  lastActivityAt: string;
  idleExpiresAt: string;
  revokedAt?: string;
}

export interface ServerResetTokenRecord {
  tokenHash: string;
  userId: string;
  expiresAt: string;
  usedAt?: string;
}

export type AuthAuditEventType =
  | 'LOGIN_SUCCESS'
  | 'LOGIN_FAILED'
  | 'LOGOUT'
  | 'PASSWORD_RESET'
  | 'ACCOUNT_CREATED'
  | 'ACCOUNT_STATUS_CHANGED'
  | 'DEVICE_ENROLLED'
  | 'DEVICE_REVOKED'
  | 'RECORD_ACCESS'
  | 'HANDOVER_SUBMITTED'
  | 'HANDOVER_ACKNOWLEDGED'
  | 'HANDOVER_RECONCILED'
  | 'PERMISSION_DENIED';

export interface ServerAuditEntry {
  id: string;
  at: string;
  event: AuthAuditEventType;
  userId?: string;
  role?: AuthRole | 'ADMIN' | 'ANONYMOUS';
  organisationId?: string;
  encounterId?: string;
  detail: string;
}

export interface StoredHandoverEnvelope {
  handoverId: string;
  patientId: string;
  encounterId: string;
  organisationId: string;
  submittedByUserId: string;
  encryptedEnvelope: string;
  payloadSha256: string;
  submittedAt: string;
  hlcTimestamp: string;
  receivedAt: string;
  acknowledgedAt?: string;
  acknowledgedBy?: string;
  reconciledAt?: string;
  reconciledBy?: string;
}

export interface StoredRadioAlert {
  messageId: string;
  encounterId: string;
  organisationId: string;
  submittedByUserId: string;
  alert: Record<string, unknown>;
  payloadBytes: number;
  receivedAt: string;
  acknowledgedAt?: string;
  acknowledgedBy?: string;
}

export const SESSION_COOKIE_NAME = 'f2r_session';
export const DEFAULT_SESSION_TTL_MS = 12 * 60 * 60 * 1000; // 12 hours
export const DEFAULT_IDLE_TIMEOUT_MS = 30 * 60 * 1000; // 30 minutes
export const RESET_TOKEN_TTL_MS = 15 * 60 * 1000; // 15 minutes
export const RATE_LIMIT_WINDOW_MS = 15 * 60 * 1000; // 15 minutes
export const MAX_FAILED_ATTEMPTS = 5;

export function hashPasswordScrypt(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64, { N: 16384, r: 8, p: 1 });
  return `scrypt$${salt}$${derived.toString('hex')}`;
}

export function verifyPasswordScrypt(password: string, storedHash: string): boolean {
  const parts = storedHash.split('$');
  if (parts.length !== 3 || parts[0] !== 'scrypt') return false;
  const [, salt, hexKey] = parts;
  if (!salt || !hexKey) return false;
  const expected = Buffer.from(hexKey, 'hex');
  const actual = crypto.scryptSync(password, salt, 64, { N: 16384, r: 8, p: 1 });
  if (expected.length !== actual.length) return false;
  return crypto.timingSafeEqual(expected, actual);
}

export function validatePasswordStrength(password: string): { valid: boolean; reason?: string } {
  if (password.length < 10) {
    return { valid: false, reason: 'Password must be at least 10 characters long.' };
  }
  if (!/[A-Z]/.test(password)) {
    return { valid: false, reason: 'Password must include an uppercase letter.' };
  }
  if (!/[a-z]/.test(password)) {
    return { valid: false, reason: 'Password must include a lowercase letter.' };
  }
  if (!/[0-9]/.test(password)) {
    return { valid: false, reason: 'Password must include a number.' };
  }
  if (!/[^A-Za-z0-9]/.test(password)) {
    return { valid: false, reason: 'Password must include a special character.' };
  }
  return { valid: true };
}

function sha256Hex(input: string): string {
  return crypto.createHash('sha256').update(input, 'utf8').digest('hex');
}

function sanitizeUser(user: ServerUserRecord): PublicUserView {
  const { passwordHash: _omit, ...rest } = user;
  return rest;
}

export function parseCookies(cookieHeader?: string | string[]): Record<string, string> {
  const raw = Array.isArray(cookieHeader) ? cookieHeader.join('; ') : cookieHeader || '';
  const result: Record<string, string> = {};
  for (const part of raw.split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (key) {
      result[key] = decodeURIComponent(val);
    }
  }
  return result;
}

interface PersistedAuthState {
  users: ServerUserRecord[];
  sessions: ServerSessionRecord[];
  resetTokens: ServerResetTokenRecord[];
  auditLogs: ServerAuditEntry[];
  envelopes: StoredHandoverEnvelope[];
  radioAlerts: StoredRadioAlert[];
  organisationKeys?: Record<string, string>;
}

export class F2RAuthBackend {
  private users = new Map<string, ServerUserRecord>(); // key: userId
  private usersByEmail = new Map<string, string>(); // key: lowercased email -> userId
  private sessions = new Map<string, ServerSessionRecord>(); // key: sessionHash
  private resetTokens = new Map<string, ServerResetTokenRecord>(); // key: tokenHash
  private auditLogs: ServerAuditEntry[] = [];
  private envelopes = new Map<string, StoredHandoverEnvelope>(); // key: encounterId
  private radioAlerts = new Map<string, StoredRadioAlert>(); // key: encounterId
  private seenRadioMessageIds = new Set<string>();
  private agencyFingerprints = new Map<
    string,
    { fingerprint: string; keyVersion: number; updatedAt: string }
  >();
  private organisationKeys = new Map<string, string>(); // key: organisationId -> base64url 32-byte key
  private enrolledDevices = new Map<
    string,
    {
      deviceId: string;
      role: 'PARAMEDIC' | 'ED';
      organisationId: string;
      label: string;
      fingerprint: string;
      keyVersion: number;
      status: 'Active' | 'Revoked';
      enrolledAt: string;
      revokedAt?: string;
    }
  >();
  private failedAttempts = new Map<string, { count: number; windowStartMs: number }>();

  private readonly storageFilePath: string | null;
  private readonly adminKey: string;
  private readonly sessionTtlMs: number;
  private readonly idleTimeoutMs: number;

  constructor(options?: {
    storageFilePath?: string | null;
    adminKey?: string;
    sessionTtlMs?: number;
    idleTimeoutMs?: number;
  }) {
    this.storageFilePath =
      options?.storageFilePath === undefined
        ? path.resolve(process.cwd(), '.f2r-auth-store.json')
        : options.storageFilePath;
    this.adminKey =
      options?.adminKey ||
      process.env.F2R_ADMIN_KEY ||
      crypto.randomBytes(24).toString('hex');
    this.sessionTtlMs = options?.sessionTtlMs ?? DEFAULT_SESSION_TTL_MS;
    this.idleTimeoutMs = options?.idleTimeoutMs ?? DEFAULT_IDLE_TIMEOUT_MS;
    this.loadFromDisk();
  }

  getAdminKey(): string {
    return this.adminKey;
  }

  private loadFromDisk(): void {
    if (!this.storageFilePath) return;
    try {
      if (!fs.existsSync(this.storageFilePath)) return;
      const raw = fs.readFileSync(this.storageFilePath, 'utf8');
      const parsed = JSON.parse(raw) as Partial<PersistedAuthState>;
      for (const u of parsed.users ?? []) {
        this.users.set(u.userId, u);
        this.usersByEmail.set(u.email.toLowerCase(), u.userId);
      }
      for (const s of parsed.sessions ?? []) {
        this.sessions.set(s.sessionHash, s);
      }
      for (const rt of parsed.resetTokens ?? []) {
        this.resetTokens.set(rt.tokenHash, rt);
      }
      this.auditLogs = parsed.auditLogs ?? [];
      for (const env of parsed.envelopes ?? []) {
        this.envelopes.set(env.encounterId, env);
      }
      for (const ra of parsed.radioAlerts ?? []) {
        this.radioAlerts.set(ra.encounterId, ra);
        this.seenRadioMessageIds.add(ra.messageId);
      }
      if (parsed.organisationKeys) {
        for (const [orgId, keyB64] of Object.entries(parsed.organisationKeys)) {
          if (orgId && keyB64) this.organisationKeys.set(orgId, keyB64);
        }
      }
    } catch {
      // ignore corrupted or absent store on startup
    }
  }

  private persistToDisk(): void {
    if (!this.storageFilePath) return;
    try {
      const payload: PersistedAuthState = {
        users: Array.from(this.users.values()),
        sessions: Array.from(this.sessions.values()),
        resetTokens: Array.from(this.resetTokens.values()),
        auditLogs: this.auditLogs.slice(-1000),
        envelopes: Array.from(this.envelopes.values()),
        radioAlerts: Array.from(this.radioAlerts.values()),
        organisationKeys: Object.fromEntries(this.organisationKeys.entries()),
      };
      fs.writeFileSync(this.storageFilePath, JSON.stringify(payload, null, 2), 'utf8');
    } catch {
      // ignore write errors in read-only environments
    }
  }

  private recordAudit(entry: Omit<ServerAuditEntry, 'id' | 'at'>): void {
    this.auditLogs.push({
      id: `AUD-${crypto.randomBytes(6).toString('hex')}`,
      at: new Date().toISOString(),
      ...entry,
    });
    this.persistToDisk();
  }

  getAuditLogs(): ServerAuditEntry[] {
    return [...this.auditLogs];
  }

  verifyAdminKey(providedKey?: string | string[]): boolean {
    const k = Array.isArray(providedKey) ? providedKey[0] : providedKey;
    if (!k) return false;
    const a = Buffer.from(k, 'utf8');
    const b = Buffer.from(this.adminKey, 'utf8');
    if (a.length !== b.length) return false;
    return crypto.timingSafeEqual(a, b);
  }

  createUserByAdmin(params: {
    fullName: string;
    email: string;
    password: string;
    role: AuthRole;
    organisationId: string;
    staffId: string;
    status?: AccountStatus;
  }): PublicUserView {
    const emailNorm = params.email.trim().toLowerCase();
    if (!emailNorm || !emailNorm.includes('@')) {
      throw new Error('Valid email address is required.');
    }
    if (this.usersByEmail.has(emailNorm)) {
      throw new Error('An account with this email already exists.');
    }
    const strength = validatePasswordStrength(params.password);
    if (!strength.valid) {
      throw new Error(strength.reason || 'Password does not meet security requirements.');
    }
    const nowIso = new Date().toISOString();
    const userId = `USR-${crypto.randomBytes(6).toString('hex').toUpperCase()}`;
    const user: ServerUserRecord = {
      userId,
      fullName: params.fullName.trim(),
      email: emailNorm,
      passwordHash: hashPasswordScrypt(params.password),
      role: params.role,
      organisationId: params.organisationId.trim() || 'ORG-DEFAULT',
      staffId: params.staffId.trim() || '',
      status: params.status ?? 'Active',
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    this.users.set(user.userId, user);
    this.usersByEmail.set(emailNorm, user.userId);
    this.recordAudit({
      event: 'ACCOUNT_CREATED',
      userId: user.userId,
      role: 'ADMIN',
      organisationId: user.organisationId,
      detail: `Admin provisioned ${user.role} account (${user.status}).`,
    });
    return sanitizeUser(user);
  }

  updateUserStatusByAdmin(userId: string, status: AccountStatus): PublicUserView {
    const user = this.users.get(userId);
    if (!user) throw new Error('User not found.');
    const updated: ServerUserRecord = {
      ...user,
      status,
      updatedAt: new Date().toISOString(),
    };
    this.users.set(userId, updated);
    if (status !== 'Active') {
      this.revokeAllSessionsForUser(userId);
    }
    this.recordAudit({
      event: 'ACCOUNT_STATUS_CHANGED',
      userId,
      role: 'ADMIN',
      organisationId: user.organisationId,
      detail: `Account status changed to ${status}.`,
    });
    return sanitizeUser(updated);
  }

  revokeAllSessionsForUser(userId: string): void {
    const nowIso = new Date().toISOString();
    for (const [hash, s] of this.sessions.entries()) {
      if (s.userId === userId && !s.revokedAt) {
        this.sessions.set(hash, { ...s, revokedAt: nowIso });
      }
    }
    this.persistToDisk();
  }

  login(params: {
    email: string;
    password: string;
    ip?: string;
    deviceLabel?: string;
    nowMs?: number;
  }):
    | { ok: true; user: PublicUserView; sessionToken: string; session: ServerSessionRecord }
    | { ok: false; statusCode: number; error: string } {
    const nowMs = params.nowMs ?? Date.now();
    const emailNorm = params.email.trim().toLowerCase();
    const rateKey = `${emailNorm}:${params.ip || 'local'}`;

    const rate = this.failedAttempts.get(rateKey);
    if (rate) {
      if (nowMs - rate.windowStartMs > RATE_LIMIT_WINDOW_MS) {
        this.failedAttempts.delete(rateKey);
      } else if (rate.count >= MAX_FAILED_ATTEMPTS) {
        this.recordAudit({
          event: 'LOGIN_FAILED',
          role: 'ANONYMOUS',
          detail: `Rate limit exceeded for ${emailNorm}.`,
        });
        return {
          ok: false,
          statusCode: 429,
          error: 'Too many failed sign-in attempts. Please wait 15 minutes and try again.',
        };
      }
    }

    const userId = this.usersByEmail.get(emailNorm);
    const user = userId ? this.users.get(userId) : undefined;
    const validPass = user ? verifyPasswordScrypt(params.password, user.passwordHash) : false;

    if (!user || !validPass) {
      const prev = this.failedAttempts.get(rateKey);
      this.failedAttempts.set(rateKey, {
        count: (prev ? prev.count : 0) + 1,
        windowStartMs: prev ? prev.windowStartMs : nowMs,
      });
      this.recordAudit({
        event: 'LOGIN_FAILED',
        userId: user?.userId,
        role: user?.role ?? 'ANONYMOUS',
        detail: 'Invalid credentials.',
      });
      return { ok: false, statusCode: 401, error: 'Invalid email address or password.' };
    }

    if (user.status !== 'Active') {
      this.recordAudit({
        event: 'LOGIN_FAILED',
        userId: user.userId,
        role: user.role,
        organisationId: user.organisationId,
        detail: `Sign-in blocked because account status is ${user.status}.`,
      });
      return {
        ok: false,
        statusCode: 403,
        error: `Account is ${user.status.toLowerCase()}. Contact your system administrator.`,
      };
    }

    this.failedAttempts.delete(rateKey);

    const sessionToken = crypto.randomBytes(32).toString('base64url');
    const sessionHash = sha256Hex(sessionToken);
    const nowIso = new Date(nowMs).toISOString();
    const session: ServerSessionRecord = {
      sessionHash,
      sessionId: `SES-${crypto.randomBytes(6).toString('hex').toUpperCase()}`,
      userId: user.userId,
      role: user.role,
      organisationId: user.organisationId,
      deviceLabel: params.deviceLabel || 'Web Browser',
      createdAt: nowIso,
      expiresAt: new Date(nowMs + this.sessionTtlMs).toISOString(),
      lastActivityAt: nowIso,
      idleExpiresAt: new Date(nowMs + this.idleTimeoutMs).toISOString(),
    };
    this.sessions.set(sessionHash, session);
    this.recordAudit({
      event: 'LOGIN_SUCCESS',
      userId: user.userId,
      role: user.role,
      organisationId: user.organisationId,
      detail: `Authenticated ${user.role} session ${session.sessionId} (${session.deviceLabel}).`,
    });

    return { ok: true, user: sanitizeUser(user), sessionToken, session };
  }

  authenticateSession(
    sessionToken?: string,
    nowMs: number = Date.now()
  ):
    | { ok: true; user: PublicUserView; session: ServerSessionRecord }
    | { ok: false; statusCode: number; error: string } {
    if (!sessionToken) {
      return { ok: false, statusCode: 401, error: 'Authentication required.' };
    }
    const sessionHash = sha256Hex(sessionToken);
    const session = this.sessions.get(sessionHash);
    if (!session || session.revokedAt) {
      return { ok: false, statusCode: 401, error: 'Session is invalid or has been signed out.' };
    }
    if (new Date(session.expiresAt).getTime() <= nowMs) {
      return { ok: false, statusCode: 401, error: 'Session expired. Please sign in again.' };
    }
    if (new Date(session.idleExpiresAt).getTime() <= nowMs) {
      return {
        ok: false,
        statusCode: 401,
        error: 'Session timed out due to inactivity. Please sign in again.',
      };
    }

    const user = this.users.get(session.userId);
    if (!user || user.status !== 'Active') {
      return {
        ok: false,
        statusCode: 403,
        error: 'Account is no longer active. Contact your administrator.',
      };
    }

    // Sliding idle timeout renewal
    const refreshed: ServerSessionRecord = {
      ...session,
      lastActivityAt: new Date(nowMs).toISOString(),
      idleExpiresAt: new Date(nowMs + this.idleTimeoutMs).toISOString(),
    };
    this.sessions.set(sessionHash, refreshed);
    this.persistToDisk();

    return { ok: true, user: sanitizeUser(user), session: refreshed };
  }

  logout(sessionToken?: string): void {
    if (!sessionToken) return;
    const sessionHash = sha256Hex(sessionToken);
    const session = this.sessions.get(sessionHash);
    if (!session) return;
    this.sessions.set(sessionHash, {
      ...session,
      revokedAt: new Date().toISOString(),
    });
    this.recordAudit({
      event: 'LOGOUT',
      userId: session.userId,
      role: session.role,
      organisationId: session.organisationId,
      detail: `Signed out session ${session.sessionId}.`,
    });
  }

  requestPasswordReset(
    email: string,
    nowMs: number = Date.now()
  ): { ok: true; resetToken?: string } {
    const emailNorm = email.trim().toLowerCase();
    const userId = this.usersByEmail.get(emailNorm);
    if (!userId) {
      return { ok: true }; // Non-enumerating response
    }
    const rawToken = crypto.randomBytes(24).toString('base64url');
    const tokenHash = sha256Hex(rawToken);
    this.resetTokens.set(tokenHash, {
      tokenHash,
      userId,
      expiresAt: new Date(nowMs + RESET_TOKEN_TTL_MS).toISOString(),
    });
    this.persistToDisk();
    return {
      ok: true,
      resetToken: process.env.NODE_ENV === 'production' ? undefined : rawToken,
    };
  }

  issuePasswordResetByAdmin(userId: string, nowMs: number = Date.now()): string {
    const user = this.users.get(userId);
    if (!user) throw new Error('User not found.');
    const rawToken = crypto.randomBytes(24).toString('base64url');
    const tokenHash = sha256Hex(rawToken);
    this.resetTokens.set(tokenHash, {
      tokenHash,
      userId,
      expiresAt: new Date(nowMs + RESET_TOKEN_TTL_MS).toISOString(),
    });
    this.persistToDisk();
    return rawToken;
  }

  completePasswordReset(params: {
    token: string;
    newPassword: string;
    nowMs?: number;
  }): { ok: true } | { ok: false; statusCode: number; error: string } {
    const nowMs = params.nowMs ?? Date.now();
    const strength = validatePasswordStrength(params.newPassword);
    if (!strength.valid) {
      return { ok: false, statusCode: 400, error: strength.reason || 'Weak password.' };
    }
    const tokenHash = sha256Hex(params.token.trim());
    const rec = this.resetTokens.get(tokenHash);
    if (!rec || rec.usedAt || new Date(rec.expiresAt).getTime() <= nowMs) {
      return { ok: false, statusCode: 400, error: 'Invalid or expired password reset token.' };
    }
    const user = this.users.get(rec.userId);
    if (!user) {
      return { ok: false, statusCode: 404, error: 'Account not found.' };
    }
    this.users.set(user.userId, {
      ...user,
      passwordHash: hashPasswordScrypt(params.newPassword),
      updatedAt: new Date(nowMs).toISOString(),
    });
    this.resetTokens.set(tokenHash, { ...rec, usedAt: new Date(nowMs).toISOString() });
    this.revokeAllSessionsForUser(user.userId);
    this.recordAudit({
      event: 'PASSWORD_RESET',
      userId: user.userId,
      role: user.role,
      organisationId: user.organisationId,
      detail: 'Password reset completed and active sessions invalidated.',
    });
    return { ok: true };
  }

  // Protected Role-Based Handover Operations
  submitHandoverEnvelope(params: {
    sessionToken?: string;
    handoverId: string;
    patientId: string;
    encounterId: string;
    encryptedEnvelope: string;
    payloadSha256: string;
    submittedAt?: string;
    hlcTimestamp?: string;
  }): { ok: true; envelope: StoredHandoverEnvelope } | { ok: false; statusCode: number; error: string } {
    const auth = this.authenticateSession(params.sessionToken);
    if (!auth.ok) return auth;
    if (auth.user.role !== 'PARAMEDIC') {
      this.recordAudit({
        event: 'PERMISSION_DENIED',
        userId: auth.user.userId,
        role: auth.user.role,
        organisationId: auth.user.organisationId,
        encounterId: params.encounterId,
        detail: 'ED account attempted Paramedic-only handover submission.',
      });
      return {
        ok: false,
        statusCode: 403,
        error: 'Forbidden: only Paramedic accounts may submit prehospital handovers.',
      };
    }

    const nowIso = new Date().toISOString();
    const stored: StoredHandoverEnvelope = {
      handoverId: params.handoverId,
      patientId: params.patientId,
      encounterId: params.encounterId,
      organisationId: auth.user.organisationId,
      submittedByUserId: auth.user.userId,
      encryptedEnvelope: params.encryptedEnvelope,
      payloadSha256: params.payloadSha256,
      submittedAt: params.submittedAt || nowIso,
      hlcTimestamp: params.hlcTimestamp || '',
      receivedAt: nowIso,
    };
    this.envelopes.set(stored.encounterId, stored);
    this.recordAudit({
      event: 'HANDOVER_SUBMITTED',
      userId: auth.user.userId,
      role: auth.user.role,
      organisationId: auth.user.organisationId,
      encounterId: stored.encounterId,
      detail: `Stored encrypted handover envelope ${stored.handoverId}.`,
    });
    return { ok: true, envelope: stored };
  }

  getPendingHandoversForED(sessionToken?: string):
    | { ok: true; items: StoredHandoverEnvelope[] }
    | { ok: false; statusCode: number; error: string } {
    const auth = this.authenticateSession(sessionToken);
    if (!auth.ok) return auth;
    if (auth.user.role !== 'ED') {
      this.recordAudit({
        event: 'PERMISSION_DENIED',
        userId: auth.user.userId,
        role: auth.user.role,
        organisationId: auth.user.organisationId,
        detail: 'Paramedic account attempted ED-only pending handover repository access.',
      });
      return {
        ok: false,
        statusCode: 403,
        error: 'Forbidden: Emergency Department role required to view hospital inbox.',
      };
    }

    const items = Array.from(this.envelopes.values()).filter(
      (e) => e.organisationId === auth.user.organisationId
    );
    this.recordAudit({
      event: 'RECORD_ACCESS',
      userId: auth.user.userId,
      role: auth.user.role,
      organisationId: auth.user.organisationId,
      detail: `ED accessed ${items.length} incoming handover envelope(s).`,
    });
    return { ok: true, items };
  }

  acknowledgeOrReconcileByED(params: {
    sessionToken?: string;
    encounterId: string;
    action: 'ack' | 'reconcile';
  }):
    | { ok: true; envelope: StoredHandoverEnvelope }
    | { ok: false; statusCode: number; error: string } {
    const auth = this.authenticateSession(params.sessionToken);
    if (!auth.ok) return auth;
    if (auth.user.role !== 'ED') {
      this.recordAudit({
        event: 'PERMISSION_DENIED',
        userId: auth.user.userId,
        role: auth.user.role,
        organisationId: auth.user.organisationId,
        encounterId: params.encounterId,
        detail: `Paramedic account attempted ED-only ${params.action}.`,
      });
      return {
        ok: false,
        statusCode: 403,
        error: 'Forbidden: Emergency Department role required.',
      };
    }

    const env = this.envelopes.get(params.encounterId);
    if (!env || env.organisationId !== auth.user.organisationId) {
      return { ok: false, statusCode: 404, error: 'Encounter not found for your organisation.' };
    }

    const nowIso = new Date().toISOString();
    const updated: StoredHandoverEnvelope =
      params.action === 'ack'
        ? { ...env, acknowledgedAt: env.acknowledgedAt || nowIso, acknowledgedBy: auth.user.fullName }
        : {
            ...env,
            acknowledgedAt: env.acknowledgedAt || nowIso,
            acknowledgedBy: env.acknowledgedBy || auth.user.fullName,
            reconciledAt: nowIso,
            reconciledBy: auth.user.fullName,
          };
    this.envelopes.set(params.encounterId, updated);
    this.recordAudit({
      event: params.action === 'ack' ? 'HANDOVER_ACKNOWLEDGED' : 'HANDOVER_RECONCILED',
      userId: auth.user.userId,
      role: auth.user.role,
      organisationId: auth.user.organisationId,
      encounterId: params.encounterId,
      detail: `${params.action.toUpperCase()} completed by ${auth.user.fullName}.`,
    });
    return { ok: true, envelope: updated };
  }

  submitRadioAlert(params: {
    sessionToken?: string;
    alert: Record<string, unknown>;
    payloadBytes: number;
  }):
    | { ok: true; alertRecord: StoredRadioAlert; duplicate?: boolean }
    | { ok: false; statusCode: number; error: string } {
    const auth = this.authenticateSession(params.sessionToken);
    if (!auth.ok) return auth;
    if (auth.user.role !== 'PARAMEDIC') {
      this.recordAudit({
        event: 'PERMISSION_DENIED',
        userId: auth.user.userId,
        role: auth.user.role,
        organisationId: auth.user.organisationId,
        detail: 'ED account attempted Paramedic-only simulated radio relay.',
      });
      return { ok: false, statusCode: 403, error: 'Forbidden: Paramedic role required.' };
    }

    const mid = String(params.alert.mid || '');
    const eid = String(params.alert.eid || '');
    if (!mid || !eid) {
      return { ok: false, statusCode: 400, error: 'Malformed radio alert (missing mid or eid).' };
    }
    if (this.seenRadioMessageIds.has(mid)) {
      const existing = this.radioAlerts.get(eid);
      if (existing) return { ok: true, alertRecord: existing, duplicate: true };
    }
    this.seenRadioMessageIds.add(mid);

    const record: StoredRadioAlert = {
      messageId: mid,
      encounterId: eid,
      organisationId: auth.user.organisationId,
      submittedByUserId: auth.user.userId,
      alert: params.alert,
      payloadBytes: params.payloadBytes,
      receivedAt: new Date().toISOString(),
    };
    this.radioAlerts.set(eid, record);
    this.recordAudit({
      event: 'HANDOVER_SUBMITTED',
      userId: auth.user.userId,
      role: auth.user.role,
      organisationId: auth.user.organisationId,
      encounterId: eid,
      detail: `Relayed simulated radio alert ${mid} (${params.payloadBytes} B).`,
    });
    return { ok: true, alertRecord: record };
  }

  getPendingRadioAlertsForED(sessionToken?: string):
    | { ok: true; items: StoredRadioAlert[] }
    | { ok: false; statusCode: number; error: string } {
    const auth = this.authenticateSession(sessionToken);
    if (!auth.ok) return auth;
    if (auth.user.role !== 'ED') {
      return { ok: false, statusCode: 403, error: 'Forbidden: ED role required.' };
    }
    const items = Array.from(this.radioAlerts.values()).filter(
      (r) => r.organisationId === auth.user.organisationId
    );
    return { ok: true, items };
  }

  acknowledgeRadioAlertByED(params: {
    sessionToken?: string;
    encounterId: string;
  }):
    | { ok: true; alertRecord: StoredRadioAlert }
    | { ok: false; statusCode: number; error: string } {
    const auth = this.authenticateSession(params.sessionToken);
    if (!auth.ok) return auth;
    if (auth.user.role !== 'ED') {
      return { ok: false, statusCode: 403, error: 'Forbidden: ED role required.' };
    }
    const rec = this.radioAlerts.get(params.encounterId);
    if (!rec || rec.organisationId !== auth.user.organisationId) {
      return { ok: false, statusCode: 404, error: 'Radio alert not found for your organisation.' };
    }
    const updated: StoredRadioAlert = {
      ...rec,
      acknowledgedAt: rec.acknowledgedAt || new Date().toISOString(),
      acknowledgedBy: rec.acknowledgedBy || auth.user.fullName,
    };
    this.radioAlerts.set(params.encounterId, updated);
    this.recordAudit({
      event: 'HANDOVER_ACKNOWLEDGED',
      userId: auth.user.userId,
      role: auth.user.role,
      organisationId: auth.user.organisationId,
      encounterId: params.encounterId,
      detail: `Simulated radio alert acknowledged by ${auth.user.fullName}.`,
    });
    return { ok: true, alertRecord: updated };
  }

  getEncounterTransferStatusForParamedic(params: {
    sessionToken?: string;
    encounterId: string;
  }):
    | {
        ok: true;
        encounterId: string;
        internetReceived: boolean;
        internetAcked: boolean;
        internetAcknowledgedBy?: string;
        reconciled: boolean;
        reconciledBy?: string;
        radioReceived: boolean;
        radioAcked: boolean;
        radioAcknowledgedBy?: string;
      }
    | { ok: false; statusCode: number; error: string } {
    const auth = this.authenticateSession(params.sessionToken);
    if (!auth.ok) return auth;
    const env = this.envelopes.get(params.encounterId);
    const rad = this.radioAlerts.get(params.encounterId);
    return {
      ok: true,
      encounterId: params.encounterId,
      internetReceived: Boolean(env && env.organisationId === auth.user.organisationId),
      internetAcked: Boolean(env?.acknowledgedAt),
      internetAcknowledgedBy: env?.acknowledgedBy,
      reconciled: Boolean(env?.reconciledAt),
      reconciledBy: env?.reconciledBy,
      radioReceived: Boolean(rad && rad.organisationId === auth.user.organisationId),
      radioAcked: Boolean(rad?.acknowledgedAt),
      radioAcknowledgedBy: rad?.acknowledgedBy,
    };
  }

  setAgencyKeyFingerprint(params: {
    organisationId: string;
    fingerprint: string;
    keyVersion?: number;
  }): { fingerprint: string; keyVersion: number; updatedAt: string } {
    const entry = {
      fingerprint: params.fingerprint.trim().toUpperCase().slice(0, 16),
      keyVersion: params.keyVersion ?? 1,
      updatedAt: new Date().toISOString(),
    };
    this.agencyFingerprints.set(params.organisationId || 'ORG-METRO-ED', entry);
    return entry;
  }

  getAgencyKeyStatus(sessionToken?: string):
    | {
        ok: true;
        organisationId: string;
        fingerprint: string | null;
        keyVersion: number | null;
      }
    | { ok: false; statusCode: number; error: string } {
    const auth = this.authenticateSession(sessionToken);
    if (!auth.ok) return auth;
    const entry = this.agencyFingerprints.get(auth.user.organisationId);
    return {
      ok: true,
      organisationId: auth.user.organisationId,
      fingerprint: entry?.fingerprint ?? null,
      keyVersion: entry?.keyVersion ?? null,
    };
  }

  enrollDeviceByAdmin(params: {
    deviceId: string;
    role: 'PARAMEDIC' | 'ED';
    organisationId: string;
    label?: string;
    fingerprint: string;
    keyVersion?: number;
  }) {
    const entry = {
      deviceId: params.deviceId.trim(),
      role: params.role,
      organisationId: params.organisationId || 'ORG-METRO-ED',
      label: params.label?.trim() || params.deviceId.trim(),
      fingerprint: params.fingerprint.trim().toUpperCase().slice(0, 16),
      keyVersion: params.keyVersion ?? 1,
      status: 'Active' as const,
      enrolledAt: new Date().toISOString(),
    };
    this.enrolledDevices.set(entry.deviceId, entry);
    this.setAgencyKeyFingerprint({
      organisationId: entry.organisationId,
      fingerprint: entry.fingerprint,
      keyVersion: entry.keyVersion,
    });
    this.recordAudit({
      event: 'DEVICE_ENROLLED',
      userId: 'ADMIN',
      detail: `Enrolled device ${entry.deviceId} (${entry.role}) for ${entry.organisationId}.`,
    });
    return entry;
  }

  revokeDeviceByAdmin(deviceId: string) {
    const existing = this.enrolledDevices.get(deviceId);
    if (!existing) return null;
    const updated = {
      ...existing,
      status: 'Revoked' as const,
      revokedAt: new Date().toISOString(),
    };
    this.enrolledDevices.set(deviceId, updated);
    this.recordAudit({
      event: 'DEVICE_REVOKED',
      userId: 'ADMIN',
      detail: `Revoked enrolled device ${deviceId}.`,
    });
    return updated;
  }

  listEnrolledDevices() {
    return Array.from(this.enrolledDevices.values());
  }

  getDeviceEnrollmentStatus(deviceId: string): { enrolled: boolean; revoked: boolean } {
    const rec = this.enrolledDevices.get(deviceId);
    if (!rec) return { enrolled: false, revoked: false };
    return { enrolled: rec.status === 'Active', revoked: rec.status === 'Revoked' };
  }

  /**
   * Returns (or generates once using CSPRNG) the 256-bit AES-GCM agency key
   * for `organisationId`, persisted in `.f2r-auth-store.json`.
   * Only delivered to authenticated active sessions over `/api/auth/*`.
   */
  getOrCreateOrganisationKeyBase64Url(organisationId: string): string {
    const org = (organisationId || 'ORG-METRO-ED').trim();
    const existing = this.organisationKeys.get(org);
    if (existing) return existing;
    const generated = crypto.randomBytes(32).toString('base64url');
    this.organisationKeys.set(org, generated);
    this.persistToDisk();
    return generated;
  }

  getAgencyKeyForSession(sessionToken?: string):
    | { ok: true; organisationId: string; agencyKeyBase64Url: string }
    | { ok: false; statusCode: number; error: string } {
    const auth = this.authenticateSession(sessionToken);
    if (!auth.ok) return auth;
    return {
      ok: true,
      organisationId: auth.user.organisationId,
      agencyKeyBase64Url: this.getOrCreateOrganisationKeyBase64Url(auth.user.organisationId),
    };
  }

  registerAccount(params: {
    fullName: string;
    email: string;
    password: string;
    role: AuthRole;
    organisationId: string;
    staffId: string;
  }): PublicUserView {
    return this.createUserByAdmin({
      ...params,
      status: 'Active',
    });
  }
}
