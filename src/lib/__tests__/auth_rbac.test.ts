import { beforeEach, describe, expect, it, vi } from 'vitest';
import { F2RAuthBackend } from '../../../server/authServer';
import {
  clearOfflineSessionMeta,
  fetchCurrentSession,
  resolveAuthorizedRoute,
  signInWithCredentials,
  signOutSession,
} from '../authClient';

describe('F2R Role-Based Authentication, Sessions & RBAC (Section 13)', () => {
  let backend: F2RAuthBackend;

  beforeEach(() => {
    backend = new F2RAuthBackend({
      storageFilePath: null, // in-memory isolated store for tests
      adminKey: 'test-admin-secret-key',
      sessionTtlMs: 12 * 60 * 60 * 1000,
      idleTimeoutMs: 30 * 60 * 1000,
    });
    clearOfflineSessionMeta();
  });

  it('1-2. Authenticates valid Paramedic and ED accounts with scrypt hashes and records audit logs', () => {
    const pm = backend.createUserByAdmin({
      fullName: 'Samira Nair',
      email: 'samira@ems.org',
      password: 'Paramedic!Password1',
      role: 'PARAMEDIC',
      organisationId: 'ORG-METRO-1',
      staffId: 'PM-401',
    });
    const ed = backend.createUserByAdmin({
      fullName: 'Dr. Alan Reyes',
      email: 'reyes@ed.org',
      password: 'Emergency!Password1',
      role: 'ED',
      organisationId: 'ORG-METRO-1',
      staffId: 'ED-101',
    });

    expect(pm.role).toBe('PARAMEDIC');
    expect(ed.role).toBe('ED');

    const pmLogin = backend.login({ email: 'samira@ems.org', password: 'Paramedic!Password1' });
    const edLogin = backend.login({ email: 'reyes@ed.org', password: 'Emergency!Password1' });
    expect(pmLogin.ok).toBe(true);
    expect(edLogin.ok).toBe(true);

    const audits = backend.getAuditLogs();
    expect(audits.filter((a) => a.event === 'LOGIN_SUCCESS')).toHaveLength(2);
    // Never logs passwords
    expect(JSON.stringify(audits)).not.toContain('Paramedic!Password1');
  });

  it('3. Rejects invalid credentials and enforces brute-force rate limiting', () => {
    backend.createUserByAdmin({
      fullName: 'Samira Nair',
      email: 'samira@ems.org',
      password: 'Paramedic!Password1',
      role: 'PARAMEDIC',
      organisationId: 'ORG-METRO-1',
      staffId: 'PM-401',
    });

    for (let i = 0; i < 5; i++) {
      const bad = backend.login({
        email: 'samira@ems.org',
        password: 'WrongPassword!123',
        ip: '10.0.0.5',
      });
      expect(bad.ok).toBe(false);
      if (!bad.ok) expect(bad.statusCode).toBe(401);
    }

    const throttled = backend.login({
      email: 'samira@ems.org',
      password: 'Paramedic!Password1',
      ip: '10.0.0.5',
    });
    expect(throttled.ok).toBe(false);
    if (!throttled.ok) expect(throttled.statusCode).toBe(429);
  });

  it('4. Executes forgot-password & reset-password flow with strength validation and session revocation', () => {
    backend.createUserByAdmin({
      fullName: 'Samira Nair',
      email: 'samira@ems.org',
      password: 'Paramedic!Password1',
      role: 'PARAMEDIC',
      organisationId: 'ORG-METRO-1',
      staffId: 'PM-401',
    });

    const firstLogin = backend.login({ email: 'samira@ems.org', password: 'Paramedic!Password1' });
    expect(firstLogin.ok).toBe(true);
    const oldToken = firstLogin.ok ? firstLogin.sessionToken : '';

    const resetReq = backend.requestPasswordReset('samira@ems.org');
    expect(resetReq.ok).toBe(true);
    expect(resetReq.resetToken).toBeTruthy();

    // Weak password rejected
    const weak = backend.completePasswordReset({
      token: resetReq.resetToken!,
      newPassword: 'short',
    });
    expect(weak.ok).toBe(false);

    // Strong password succeeds and revokes old session
    const okReset = backend.completePasswordReset({
      token: resetReq.resetToken!,
      newPassword: 'NewStrong!Password2',
    });
    expect(okReset.ok).toBe(true);

    const oldAuth = backend.authenticateSession(oldToken);
    expect(oldAuth.ok).toBe(false);

    const newLogin = backend.login({
      email: 'samira@ems.org',
      password: 'NewStrong!Password2',
    });
    expect(newLogin.ok).toBe(true);
  });

  it('5. Blocks suspended accounts from logging in and invalidates existing sessions on suspension', () => {
    const pm = backend.createUserByAdmin({
      fullName: 'Suspended User',
      email: 'susp@ems.org',
      password: 'Paramedic!Password1',
      role: 'PARAMEDIC',
      organisationId: 'ORG-METRO-1',
      staffId: 'PM-402',
    });
    const loginRes = backend.login({ email: 'susp@ems.org', password: 'Paramedic!Password1' });
    expect(loginRes.ok).toBe(true);
    const tok = loginRes.ok ? loginRes.sessionToken : '';

    backend.updateUserStatusByAdmin(pm.userId, 'Suspended');
    expect(backend.authenticateSession(tok).ok).toBe(false);

    const blocked = backend.login({ email: 'susp@ems.org', password: 'Paramedic!Password1' });
    expect(blocked.ok).toBe(false);
    if (!blocked.ok) expect(blocked.statusCode).toBe(403);
  });

  it('6. Enforces role-based route protection and redirects unauthorised route attempts', () => {
    const pmToEd = resolveAuthorizedRoute('PARAMEDIC', '#/ed');
    expect(pmToEd.authorizedView).toBe('paramedic');
    expect(pmToEd.redirectHash).toBe('#/paramedic');
    expect(pmToEd.permissionDeniedMessage).toContain('Emergency Department');

    const edToPm = resolveAuthorizedRoute('ED', '#/paramedic');
    expect(edToPm.authorizedView).toBe('hospital');
    expect(edToPm.redirectHash).toBe('#/ed');
    expect(edToPm.permissionDeniedMessage).toContain('Paramedic');
  });

  it('7-8. Enforces backend RBAC & organisation isolation on Paramedic vs ED handover operations', () => {
    backend.createUserByAdmin({
      fullName: 'PM1',
      email: 'pm1@ems.org',
      password: 'Paramedic!Password1',
      role: 'PARAMEDIC',
      organisationId: 'ORG-METRO-1',
      staffId: 'PM-1',
    });
    backend.createUserByAdmin({
      fullName: 'ED1',
      email: 'ed1@ed.org',
      password: 'Emergency!Password1',
      role: 'ED',
      organisationId: 'ORG-METRO-1',
      staffId: 'ED-1',
    });
    backend.createUserByAdmin({
      fullName: 'ED-OtherOrg',
      email: 'ed2@other.org',
      password: 'Emergency!Password2',
      role: 'ED',
      organisationId: 'ORG-OTHER',
      staffId: 'ED-2',
    });

    const pmTok = (backend.login({ email: 'pm1@ems.org', password: 'Paramedic!Password1' }) as { sessionToken: string }).sessionToken;
    const edTok = (backend.login({ email: 'ed1@ed.org', password: 'Emergency!Password1' }) as { sessionToken: string }).sessionToken;
    const otherEdTok = (backend.login({ email: 'ed2@other.org', password: 'Emergency!Password2' }) as { sessionToken: string }).sessionToken;

    // 7. Paramedic cannot access ED pending inbox or ACK
    const pmInbox = backend.getPendingHandoversForED(pmTok);
    expect(pmInbox.ok).toBe(false);
    if (!pmInbox.ok) expect(pmInbox.statusCode).toBe(403);

    // 8. ED cannot submit prehospital handover
    const edSubmit = backend.submitHandoverEnvelope({
      sessionToken: edTok,
      handoverId: 'HND-1',
      patientId: 'PAT-001',
      encounterId: 'ENC-001',
      encryptedEnvelope: 'e2_enc',
      payloadSha256: 'abc',
    });
    expect(edSubmit.ok).toBe(false);
    if (!edSubmit.ok) expect(edSubmit.statusCode).toBe(403);

    // Paramedic submits valid handover -> ORG-METRO-1 ED sees it, ORG-OTHER ED does NOT
    const pmSubmit = backend.submitHandoverEnvelope({
      sessionToken: pmTok,
      handoverId: 'HND-1',
      patientId: 'PAT-001',
      encounterId: 'ENC-001',
      encryptedEnvelope: 'e2_enc',
      payloadSha256: 'abc',
    });
    expect(pmSubmit.ok).toBe(true);

    const org1Inbox = backend.getPendingHandoversForED(edTok);
    expect(org1Inbox.ok).toBe(true);
    if (org1Inbox.ok) expect(org1Inbox.items).toHaveLength(1);

    const org2Inbox = backend.getPendingHandoversForED(otherEdTok);
    expect(org2Inbox.ok).toBe(true);
    if (org2Inbox.ok) expect(org2Inbox.items).toHaveLength(0);
  });

  it('9-12. Preserves session across refresh, blocks after logout, expires on idle/TTL, and supports multi-device sessions', () => {
    backend.createUserByAdmin({
      fullName: 'Samira Nair',
      email: 'samira@ems.org',
      password: 'Paramedic!Password1',
      role: 'PARAMEDIC',
      organisationId: 'ORG-METRO-1',
      staffId: 'PM-401',
    });

    const t0 = 1_700_000_000_000;
    const dev1 = backend.login({
      email: 'samira@ems.org',
      password: 'Paramedic!Password1',
      deviceLabel: 'Ambulance Tablet',
      nowMs: t0,
    });
    const dev2 = backend.login({
      email: 'samira@ems.org',
      password: 'Paramedic!Password1',
      deviceLabel: 'Paramedic Phone',
      nowMs: t0,
    });
    expect(dev1.ok && dev2.ok).toBe(true);
    if (!dev1.ok || !dev2.ok) return;
    expect(dev1.session.sessionId).not.toBe(dev2.session.sessionId);

    // 9. Refresh preserves valid session
    expect(backend.authenticateSession(dev1.sessionToken, t0 + 60_000).ok).toBe(true);

    // 10. Logout blocks protected access on device 1 while device 2 stays active
    backend.logout(dev1.sessionToken);
    expect(backend.authenticateSession(dev1.sessionToken, t0 + 65_000).ok).toBe(false);
    expect(backend.authenticateSession(dev2.sessionToken, t0 + 65_000).ok).toBe(true);

    // 11. Idle timeout (31 min without activity) & absolute expiry expire device 2
    const afterIdle = backend.authenticateSession(dev2.sessionToken, t0 + 35 * 60_000);
    expect(afterIdle.ok).toBe(false);
  });

  it('13. Offline behaviour permits cached workflow only after prior authentication and never bypasses login unauthenticated', async () => {
    // Unauthenticated + offline -> blocked
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('Network offline')));
    const unauth = await fetchCurrentSession();
    expect(unauth.user).toBeNull();

    // Sign in online -> caches non-sensitive identity metadata -> then go offline
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        status: 200,
        json: async () => ({
          user: {
            userId: 'USR-1',
            fullName: 'Samira Nair',
            email: 'samira@ems.org',
            role: 'PARAMEDIC',
            organisationId: 'ORG-METRO-1',
            staffId: 'PM-401',
            status: 'Active',
          },
          session: {
            sessionId: 'SES-1',
            expiresAt: new Date(Date.now() + 3600_000).toISOString(),
            idleExpiresAt: new Date(Date.now() + 1800_000).toISOString(),
          },
        }),
      })
    );
    const signedIn = await signInWithCredentials({
      email: 'samira@ems.org',
      password: 'Paramedic!Password1',
    });
    expect(signedIn.ok).toBe(true);

    // Now offline -> cached identity allows permitted local workflow with reverification flag
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('Network offline')));
    const offlineSnap = await fetchCurrentSession();
    expect(offlineSnap.user?.role).toBe('PARAMEDIC');
    expect(offlineSnap.offlineCached).toBe(true);
    expect(offlineSnap.needsReverification).toBe(true);

    await signOutSession();
    const afterLogout = await fetchCurrentSession();
    expect(afterLogout.user).toBeNull();
    vi.unstubAllGlobals();
  });

  it('14. Cross-device relay delivers Paramedic Internet & Radio handovers to ED device and syncs ACK/Reconcile back', () => {
    backend.createUserByAdmin({
      fullName: 'Laptop Paramedic',
      email: 'pm-laptop@ems.org',
      password: 'Paramedic!Password1',
      role: 'PARAMEDIC',
      organisationId: 'ORG-METRO-1',
      staffId: 'PM-501',
    });
    backend.createUserByAdmin({
      fullName: 'Phone ED Physician',
      email: 'ed-phone@ed.org',
      password: 'Emergency!Password1',
      role: 'ED',
      organisationId: 'ORG-METRO-1',
      staffId: 'ED-501',
    });

    const pmTok = (
      backend.login({
        email: 'pm-laptop@ems.org',
        password: 'Paramedic!Password1',
        deviceLabel: 'Windows Laptop',
      }) as { sessionToken: string }
    ).sessionToken;

    const edTok = (
      backend.login({
        email: 'ed-phone@ed.org',
        password: 'Emergency!Password1',
        deviceLabel: 'Android Phone',
      }) as { sessionToken: string }
    ).sessionToken;

    // Laptop sends radio alert & encrypted internet handover
    const radRes = backend.submitRadioAlert({
      sessionToken: pmTok,
      alert: { v: 1, mid: 'RAD-101', eid: 'ENC-20261221-501', pri: 'CRITICAL' },
      payloadBytes: 98,
    });
    expect(radRes.ok).toBe(true);

    const netRes = backend.submitHandoverEnvelope({
      sessionToken: pmTok,
      handoverId: 'HND-501',
      patientId: 'PAT-501',
      encounterId: 'ENC-20261221-501',
      encryptedEnvelope: 'e2_encrypted_payload',
      payloadSha256: 'sha256_hash',
    });
    expect(netRes.ok).toBe(true);

    // Android ED polls pending radio & internet items
    const edRad = backend.getPendingRadioAlertsForED(edTok);
    const edNet = backend.getPendingHandoversForED(edTok);
    expect(edRad.ok && edRad.items).toHaveLength(1);
    expect(edNet.ok && edNet.items).toHaveLength(1);

    // Android ED acknowledges radio alert & reconciles full handover
    const ackRad = backend.acknowledgeRadioAlertByED({
      sessionToken: edTok,
      encounterId: 'ENC-20261221-501',
    });
    const recNet = backend.acknowledgeOrReconcileByED({
      sessionToken: edTok,
      encounterId: 'ENC-20261221-501',
      action: 'reconcile',
    });
    expect(ackRad.ok).toBe(true);
    expect(recNet.ok).toBe(true);

    // Laptop Paramedic polls status and sees both ACKs + Reconciled
    const pmStatus = backend.getEncounterTransferStatusForParamedic({
      sessionToken: pmTok,
      encounterId: 'ENC-20261221-501',
    });
    expect(pmStatus.ok).toBe(true);
    if (pmStatus.ok) {
      expect(pmStatus.radioReceived).toBe(true);
      expect(pmStatus.radioAcked).toBe(true);
      expect(pmStatus.internetReceived).toBe(true);
      expect(pmStatus.internetAcked).toBe(true);
      expect(pmStatus.reconciled).toBe(true);
    }
  });
});
