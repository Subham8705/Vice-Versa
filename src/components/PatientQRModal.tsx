import React, { useState, useEffect } from 'react';
import {
  QrCode,
  Download,
  Printer,
  ShieldOff,
  X,
  CheckCircle2,
  AlertTriangle,
  Copy,
  Check,
  Smartphone,
  Globe,
  Lock,
  KeyRound,
  FileText,
  ChevronDown,
  ChevronUp,
} from 'lucide-react';
import { HandoverDocumentView } from './HandoverDocumentView';
import type {
  QRTokenStatus,
  UnifiedClinicalHandoverRecord,
} from '../lib/types';
import {
  computeEffectiveTokenStatus,
  DEFAULT_HOSPITAL_NAME,
  getProvisionedQRKeySnapshot,
  renderQRGraphics,
  type GeneratedQRResult,
} from '../lib/qrHandover';

interface PatientQRModalProps {
  isOpen: boolean;
  handover: UnifiedClinicalHandoverRecord;
  qrResult: GeneratedQRResult;
  onClose: () => void;
  onRevoke: (tokenId: string) => Promise<void>;
}

function isLocalhostHost(): boolean {
  if (typeof window === 'undefined') return false;
  const h = window.location.hostname;
  return h === 'localhost' || h === '127.0.0.1' || h === '[::1]';
}

export const PatientQRModal: React.FC<PatientQRModalProps> = ({
  isOpen,
  handover,
  qrResult,
  onClose,
  onRevoke,
}) => {
  const runningLocalhost = isLocalhostHost();
  const [qrFormat, setQrFormat] = useState<'encrypted' | 'web' | 'text'>('encrypted');
  const [customOrigin, setCustomOrigin] = useState<string>(() =>
    typeof window !== 'undefined' ? window.location.origin : 'https://localhost'
  );
  const [renderedSvg, setRenderedSvg] = useState<string>(qrResult.qrSvg);
  const [renderedDataUrl, setRenderedDataUrl] = useState<string>(qrResult.qrDataUrl);

  const [isRevoking, setIsRevoking] = useState(false);
  const [copiedRef, setCopiedRef] = useState(false);
  const [copiedKey, setCopiedKey] = useState(false);
  const [keyFingerprint, setKeyFingerprint] = useState<string>('');
  const [showDocPreview, setShowDocPreview] = useState(false);
  const [showTechnicalDetails, setShowTechnicalDetails] = useState(false);

  const cleanOrigin = (customOrigin.trim() || 'https://localhost').replace(/\/+$/, '');
  const encryptedWebUrl = `${cleanOrigin}/#/handover/${qrResult.qrEncryptedPayload}`;

  const activePayload =
    qrFormat === 'encrypted'
      ? qrResult.qrEncryptedPayload
      : qrFormat === 'web'
      ? encryptedWebUrl
      : qrResult.qrTextPayload;

  useEffect(() => {
    let active = true;
    renderQRGraphics(activePayload, 'L')
      .then(({ qrSvg, qrDataUrl }) => {
        if (!active) return;
        setRenderedSvg(qrSvg);
        setRenderedDataUrl(qrDataUrl);
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [activePayload]);

  useEffect(() => {
    if (!isOpen) return;
    let active = true;
    getProvisionedQRKeySnapshot()
      .then((snap) => {
        if (active) setKeyFingerprint(snap.fingerprint);
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [isOpen]);

  if (!isOpen) return null;

  const effectiveStatus: QRTokenStatus = computeEffectiveTokenStatus(qrResult.tokenRecord);

  const statusBadgeClass =
    effectiveStatus === 'ACTIVE'
      ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/40'
      : effectiveStatus === 'REVOKED'
      ? 'bg-rose-500/15 text-rose-300 border-rose-500/40'
      : 'bg-amber-500/15 text-amber-300 border-amber-500/40';

  const handleDownloadQR = () => {
    const link = document.createElement('a');
    link.href = renderedDataUrl;
    link.download = `f2r-patient-qr-${handover.patientId}-${qrResult.tokenRecord.tokenId}.png`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const handlePrintQR = () => {
    const printWindow = window.open('', '_blank', 'width=540,height=720');
    if (!printWindow) {
      window.print();
      return;
    }
    const html = `<!doctype html>
<html>
<head>
  <title>F2R Patient Handover QR - ${handover.patientId}</title>
  <style>
    body { font-family: system-ui, sans-serif; padding: 28px; color: #0f172a; max-width: 480px; margin: 0 auto; }
    .card { border: 2px solid #0f172a; border-radius: 16px; padding: 24px; text-align: center; }
    h1 { font-size: 16px; margin: 0 0 6px; text-transform: uppercase; letter-spacing: 0.05em; }
    .sub { font-size: 12px; color: #475569; margin-bottom: 16px; }
    .qr { margin: 16px auto; width: 260px; height: 260px; }
    .meta { text-align: left; font-size: 12px; border-top: 1px solid #cbd5e1; padding-top: 12px; margin-top: 12px; line-height: 1.7; }
  </style>
</head>
<body>
  <div class="card">
    <h1>Emergency Patient Handover QR</h1>
    <div class="sub">${qrResult.tokenRecord.hospitalName || DEFAULT_HOSPITAL_NAME}</div>
    <div class="qr">${renderedSvg}</div>
    <div class="meta">
      <div><strong>Patient ID:</strong> ${handover.patientId}</div>
      <div><strong>Incident ID:</strong> ${handover.incidentId}</div>
      <div><strong>Token ID:</strong> ${qrResult.tokenRecord.tokenId}</div>
      <div><strong>Handover Status:</strong> ${handover.status}</div>
      <div><strong>Generated:</strong> ${new Date(qrResult.tokenRecord.createdAt).toLocaleString()}</div>
      <div><strong>Validity:</strong> ${effectiveStatus}</div>
    </div>
  </div>
  <script>window.onload = function(){ window.print(); };</script>
</body>
</html>`;
    printWindow.document.open();
    printWindow.document.write(html);
    printWindow.document.close();
  };

  const handleRevokeClick = async () => {
    setIsRevoking(true);
    try {
      await onRevoke(qrResult.tokenRecord.tokenId);
    } finally {
      setIsRevoking(false);
    }
  };

  const writeClipboardWithFallback = async (text: string): Promise<boolean> => {
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
        return true;
      }
    } catch {
      // fallback below
    }
    try {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.focus();
      ta.select();
      const ok = document.execCommand('copy');
      document.body.removeChild(ta);
      return ok;
    } catch {
      return false;
    }
  };

  const handleCopyPayload = async () => {
    const ok = await writeClipboardWithFallback(activePayload);
    if (ok) {
      setCopiedRef(true);
      setTimeout(() => setCopiedRef(false), 2000);
    }
  };

  const handleCopyAgencyKey = async () => {
    try {
      const snap = await getProvisionedQRKeySnapshot();
      setKeyFingerprint(snap.fingerprint);
      const ok = await writeClipboardWithFallback(snap.rawKeyBase64Url);
      if (ok) {
        setCopiedKey(true);
        setTimeout(() => setCopiedKey(false), 2200);
      }
    } catch {
      // ignore if crypto key is unavailable
    }
  };

  return (
    <div
      id="patient-qr-modal"
      role="dialog"
      aria-modal="true"
      aria-labelledby="qr-modal-title"
      className="fixed inset-0 z-50 bg-slate-950/80 backdrop-blur-md flex items-center justify-center p-3 sm:p-4 overflow-y-auto"
    >
      <div className="bg-[#0B1120] border border-white/[0.14] text-slate-100 rounded-3xl max-w-2xl w-full shadow-2xl overflow-hidden my-4">
        {/* Header */}
        <div className="px-5 sm:px-6 py-4 bg-[#070B13] border-b border-white/[0.08] flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-teal-500/15 border border-teal-400/35 flex items-center justify-center text-teal-300">
              <QrCode className="w-5 h-5" />
            </div>
            <div>
              <h3 id="qr-modal-title" className="font-display text-base font-bold text-white">
                Patient Handover QR Code
              </h3>
              <p className="text-xs text-slate-400">
                Single QR containing full paramedic-entered patient details
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close QR modal"
            className="w-9 h-9 rounded-xl bg-white/[0.06] hover:bg-white/[0.12] text-slate-300 flex items-center justify-center transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body — Prioritizes Scannable QR Code & Core Clinical Metadata */}
        <div className="p-5 sm:p-6 space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-12 gap-5 items-center">
            {/* Large, Clear, Scannable QR Code */}
            <div className="md:col-span-5 flex flex-col items-center">
              <div
                className={`bg-white p-3.5 rounded-2xl shadow-lg border-4 transition-opacity ${
                  effectiveStatus === 'ACTIVE'
                    ? 'border-teal-400'
                    : 'border-rose-500 opacity-60'
                }`}
              >
                <img
                  src={renderedDataUrl}
                  alt={`Patient QR Code for ${handover.patientId}`}
                  className="w-56 h-56 sm:w-64 sm:h-64 object-contain"
                />
              </div>
              <span className="mt-2 font-mono text-[11px] text-slate-400">
                QR Ref: {qrResult.tokenRecord.tokenId}
              </span>
            </div>

            {/* Core Clinical Metadata */}
            <div className="md:col-span-7 space-y-2.5 text-xs">
              <div className="grid grid-cols-2 gap-2.5">
                <div className="bg-white/[0.04] border border-white/[0.08] rounded-xl p-3">
                  <span className="text-[10px] uppercase tracking-wider text-slate-400 block">
                    Patient ID
                  </span>
                  <span className="font-mono font-bold text-sm text-white">
                    {handover.patientId}
                  </span>
                </div>

                <div className="bg-white/[0.04] border border-white/[0.08] rounded-xl p-3">
                  <span className="text-[10px] uppercase tracking-wider text-slate-400 block">
                    Encounter ID
                  </span>
                  <span className="font-mono font-bold text-sm text-teal-300">
                    {handover.encounterId}
                  </span>
                </div>

                <div className="col-span-2 bg-white/[0.04] border border-white/[0.08] rounded-xl p-3">
                  <span className="text-[10px] uppercase tracking-wider text-slate-400 block">
                    Hospital
                  </span>
                  <span className="font-semibold text-sm text-slate-100">
                    {qrResult.tokenRecord.hospitalName}
                  </span>
                </div>

                <div className="bg-white/[0.04] border border-white/[0.08] rounded-xl p-3">
                  <span className="text-[10px] uppercase tracking-wider text-slate-400 block">
                    Handover Status
                  </span>
                  <span className="inline-flex items-center gap-1 font-bold text-emerald-300 mt-0.5">
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    {handover.status}
                  </span>
                </div>

                <div className="bg-white/[0.04] border border-white/[0.08] rounded-xl p-3">
                  <span className="text-[10px] uppercase tracking-wider text-slate-400 block">
                    QR Validity
                  </span>
                  <span
                    id="qr-modal-validity-status"
                    className={`inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-bold border mt-0.5 ${statusBadgeClass}`}
                  >
                    {effectiveStatus}
                  </span>
                </div>

                <div className="col-span-2 bg-white/[0.04] border border-white/[0.08] rounded-xl p-3 space-y-1">
                  <div className="flex justify-between">
                    <span className="text-slate-400">Generated Time:</span>
                    <span className="font-mono text-slate-200 tabular-nums">
                      {new Date(qrResult.tokenRecord.createdAt).toLocaleString()}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-400">Patient:</span>
                    <span className="font-bold text-slate-100">
                      {handover.clinicalProfile.identification.fullName || 'Unknown'}
                      {handover.clinicalProfile.identification.age !== null
                        ? ` (${handover.clinicalProfile.identification.age} ${handover.clinicalProfile.identification.ageUnit})`
                        : ''}
                    </span>
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* Optional Expandable Technical Details */}
          <div className="border border-white/[0.1] rounded-xl bg-black/30 overflow-hidden">
            <button
              id="btn-toggle-qr-technical-details"
              type="button"
              onClick={() => setShowTechnicalDetails((prev) => !prev)}
              className="w-full px-3.5 py-2.5 flex items-center justify-between text-xs font-semibold text-slate-300 hover:text-white hover:bg-white/[0.04] transition-colors"
            >
              <span className="flex items-center gap-1.5">
                <Lock className="w-3.5 h-3.5 text-emerald-400" />
                <span>Technical Details (Format, Payload Size &amp; Encryption Key)</span>
              </span>
              {showTechnicalDetails ? (
                <ChevronUp className="w-4 h-4 text-slate-400" />
              ) : (
                <ChevronDown className="w-4 h-4 text-slate-400" />
              )}
            </button>

            {showTechnicalDetails && (
              <div className="p-3.5 border-t border-white/[0.08] space-y-3">
                <div className="flex flex-wrap rounded-xl bg-[#06090F] p-1 border border-white/[0.1] gap-1">
                  <button
                    id="btn-qr-mode-encrypted"
                    type="button"
                    onClick={() => setQrFormat('encrypted')}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition-all ${
                      qrFormat === 'encrypted'
                        ? 'bg-emerald-400 text-slate-950'
                        : 'text-slate-300 hover:text-white'
                    }`}
                  >
                    <Lock className="w-3.5 h-3.5" />
                    <span>Encrypted Offline QR (AES-256-GCM)</span>
                  </button>
                  <button
                    id="btn-qr-mode-web"
                    type="button"
                    onClick={() => setQrFormat('web')}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition-all ${
                      qrFormat === 'web'
                        ? 'bg-teal-500 text-slate-950'
                        : 'text-slate-300 hover:text-white'
                    }`}
                  >
                    <Globe className="w-3.5 h-3.5" />
                    <span>Encrypted Web Link</span>
                  </button>
                  <button
                    id="btn-qr-mode-text"
                    type="button"
                    onClick={() => setQrFormat('text')}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition-all ${
                      qrFormat === 'text'
                        ? 'bg-teal-500 text-slate-950'
                        : 'text-slate-300 hover:text-white'
                    }`}
                  >
                    <Smartphone className="w-3.5 h-3.5" />
                    <span>Text Card</span>
                  </button>
                </div>

                <div
                  id="qr-payload-size-metrics"
                  className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[11px] bg-white/[0.03] border border-white/[0.06] rounded-xl p-2.5"
                >
                  <div>
                    <span className="text-slate-400 block">Unoptimized JSON</span>
                    <strong className="font-mono text-slate-200">
                      {qrResult.payloadMetrics.unoptimizedJsonBytes} B
                    </strong>
                  </div>
                  <div>
                    <span className="text-slate-400 block">Compact + DEFLATE</span>
                    <strong className="font-mono text-teal-300">
                      {qrResult.payloadMetrics.compressedBytes} B
                      {qrResult.payloadMetrics.compressionApplied ? ' (pako)' : ' (raw)'}
                    </strong>
                  </div>
                  <div>
                    <span className="text-slate-400 block">AES-256-GCM Final</span>
                    <strong className="font-mono text-emerald-300">
                      {qrResult.payloadMetrics.encryptedPayloadBytes} B
                    </strong>
                  </div>
                  <div>
                    <span className="text-slate-400 block">Size Reduction</span>
                    <strong className="font-mono text-emerald-300">
                      -{qrResult.payloadMetrics.savingsVsUnoptimizedPct}%
                    </strong>
                  </div>
                </div>

                {qrFormat === 'web' && (
                  <div className="space-y-2">
                    {runningLocalhost && customOrigin.includes('localhost') && (
                      <div className="text-[11px] text-amber-200 flex items-start gap-1.5">
                        <AlertTriangle className="w-3.5 h-3.5 text-amber-400 flex-shrink-0 mt-0.5" />
                        <span>
                          Phones cannot open <code>localhost</code>. Set your LAN IP or hosted URL below.
                        </span>
                      </div>
                    )}
                    <div className="flex items-center gap-2">
                      <label className="text-[11px] text-slate-400 whitespace-nowrap">App Origin:</label>
                      <input
                        type="text"
                        value={customOrigin}
                        onChange={(e) => setCustomOrigin(e.target.value)}
                        placeholder="https://your-app-url"
                        className="flex-1 bg-[#06090F] border border-white/[0.14] rounded-lg px-2.5 py-1.5 text-xs font-mono text-slate-100"
                      />
                    </div>
                  </div>
                )}

                <div className="space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                    <span className="text-slate-400">Encrypted Payload &amp; Out-of-Band Key:</span>
                    {keyFingerprint && (
                      <button
                        id="btn-copy-agency-key"
                        type="button"
                        onClick={handleCopyAgencyKey}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] border border-white/[0.1] text-[11px] font-mono text-teal-200"
                      >
                        <KeyRound className="w-3 h-3 text-teal-300" />
                        <span>
                          {copiedKey ? 'Agency Key Copied!' : `Copy AES Key (${keyFingerprint})`}
                        </span>
                      </button>
                    )}
                  </div>
                  <input
                    id="qr-active-payload-preview"
                    type="text"
                    readOnly
                    value={activePayload}
                    onFocus={(e) => e.currentTarget.select()}
                    aria-label="Generated QR payload preview"
                    className="w-full bg-[#06090F] border border-white/[0.12] rounded-lg px-2.5 py-1.5 text-[11px] font-mono text-slate-200 select-all"
                  />
                </div>
              </div>
            )}
          </div>

          {/* Modal Actions */}
          <div className="flex flex-wrap items-center justify-between gap-2.5 pt-2 border-t border-white/[0.08]">
            <div className="flex flex-wrap items-center gap-2">
              <button
                id="btn-download-qr"
                type="button"
                onClick={handleDownloadQR}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white/[0.08] hover:bg-white/[0.14] border border-white/[0.12] text-xs font-semibold text-slate-100 min-h-[40px]"
              >
                <Download className="w-3.5 h-3.5 text-teal-300" />
                <span>Download QR</span>
              </button>

              <button
                id="btn-print-qr"
                type="button"
                onClick={handlePrintQR}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white/[0.08] hover:bg-white/[0.14] border border-white/[0.12] text-xs font-semibold text-slate-100 min-h-[40px]"
              >
                <Printer className="w-3.5 h-3.5 text-teal-300" />
                <span>Print QR</span>
              </button>

              <button
                id="btn-revoke-qr"
                type="button"
                disabled={effectiveStatus === 'REVOKED' || isRevoking}
                onClick={handleRevokeClick}
                className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border text-xs font-semibold min-h-[40px] ${
                  effectiveStatus === 'REVOKED'
                    ? 'bg-rose-500/10 border-rose-500/20 text-rose-400/60 cursor-not-allowed'
                    : 'bg-rose-500/15 hover:bg-rose-500/25 border-rose-500/40 text-rose-200'
                }`}
              >
                <ShieldOff className="w-3.5 h-3.5" />
                <span>{effectiveStatus === 'REVOKED' ? 'Revoked' : 'Revoke QR'}</span>
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setShowDocPreview((prev) => !prev)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white/[0.08] hover:bg-white/[0.14] border border-white/[0.12] text-xs font-semibold text-slate-100 min-h-[40px]"
              >
                <FileText className="w-3.5 h-3.5 text-cyan-300" />
                <span>{showDocPreview ? 'Hide Form' : 'Handover Form'}</span>
              </button>

              <button
                type="button"
                onClick={handleCopyPayload}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-teal-500/20 hover:bg-teal-500/30 border border-teal-400/40 text-xs font-semibold text-teal-200 min-h-[40px]"
              >
                {copiedRef ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5 text-teal-300" />}
                <span>
                  {copiedRef
                    ? 'Copied!'
                    : qrFormat === 'encrypted'
                    ? 'Copy Encrypted QR'
                    : qrFormat === 'text'
                    ? 'Copy Text'
                    : 'Copy Link'}
                </span>
              </button>
            </div>
          </div>

          {showDocPreview && (
            <div className="pt-2">
              <HandoverDocumentView
                handover={handover}
                tokenId={qrResult.tokenRecord.tokenId}
                hospitalName={qrResult.tokenRecord.hospitalName}
              />
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
