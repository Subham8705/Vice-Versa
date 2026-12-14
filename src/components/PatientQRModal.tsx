import React, { useState, useEffect } from 'react';
import {
  QrCode,
  Download,
  Printer,
  ShieldOff,
  X,
  CheckCircle2,
  AlertTriangle,
  ExternalLink,
  Copy,
  Check,
  Smartphone,
  Globe,
} from 'lucide-react';
import type {
  QRTokenStatus,
  UnifiedClinicalHandoverRecord,
} from '../lib/types';
import {
  buildWebHandoverQRUrl,
  computeEffectiveTokenStatus,
  DEFAULT_HOSPITAL_NAME,
  renderQRGraphics,
  type GeneratedQRResult,
} from '../lib/qrHandover';

interface PatientQRModalProps {
  isOpen: boolean;
  handover: UnifiedClinicalHandoverRecord;
  qrResult: GeneratedQRResult;
  onClose: () => void;
  onRevoke: (tokenId: string) => Promise<void>;
  onOpenScannedHandover: (webHandoverUrl: string) => void;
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
  onOpenScannedHandover,
}) => {
  const runningLocalhost = isLocalhostHost();
  const [qrFormat, setQrFormat] = useState<'text' | 'web'>(() =>
    runningLocalhost ? 'text' : 'web'
  );
  const [customOrigin, setCustomOrigin] = useState<string>(() =>
    typeof window !== 'undefined' ? window.location.origin : 'https://localhost'
  );
  const [renderedSvg, setRenderedSvg] = useState<string>(qrResult.qrSvg);
  const [renderedDataUrl, setRenderedDataUrl] = useState<string>(qrResult.qrDataUrl);

  const [isRevoking, setIsRevoking] = useState(false);
  const [copiedRef, setCopiedRef] = useState(false);

  const webUrl = buildWebHandoverQRUrl(handover, {
    tokenId: qrResult.tokenRecord.tokenId,
    hospitalName: qrResult.tokenRecord.hospitalName,
    expiresAt: qrResult.tokenRecord.expiresAt,
    origin: customOrigin.trim() || undefined,
  });

  const activePayload = qrFormat === 'text' ? qrResult.qrTextPayload : webUrl;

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

  const handleCopyPayload = async () => {
    try {
      await navigator.clipboard.writeText(activePayload);
      setCopiedRef(true);
      setTimeout(() => setCopiedRef(false), 2000);
    } catch {
      // ignore clipboard errors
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

        {/* Body */}
        <div className="p-5 sm:p-6 space-y-4">
          {/* QR Format Selector for Phone Scanning */}
          <div className="bg-black/40 border border-white/[0.1] rounded-2xl p-3 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-[11px] font-bold uppercase tracking-wider text-slate-300">
                QR Scan Mode
              </span>
              <div className="flex rounded-xl bg-[#06090F] p-1 border border-white/[0.1]">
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
                  <span>Phone Text QR (Offline)</span>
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
                  <span>Web Record Link QR</span>
                </button>
              </div>
            </div>

            {qrFormat === 'text' ? (
              <p className="text-[11px] text-emerald-300/90 leading-relaxed">
                <strong>Ready for any phone camera:</strong> Scanning displays the patient&apos;s Name, Age, Sex, Chief Complaint, Allergies, Vitals, History, Assessment, Medications, Procedures, and Paramedic Notes directly on the phone with zero internet or localhost connection needed.
              </p>
            ) : (
              <div className="space-y-2">
                {runningLocalhost && customOrigin.includes('localhost') && (
                  <div className="text-[11px] text-amber-200 flex items-start gap-1.5">
                    <AlertTriangle className="w-3.5 h-3.5 text-amber-400 flex-shrink-0 mt-0.5" />
                    <span>
                      Phones cannot open <code>localhost</code>. To open the web page on a phone over Wi-Fi, run <code>npm run dev -- --host</code> and set your PC&apos;s LAN IP below (e.g. <code>http://192.168.1.10:5173</code>), or switch to <strong>Phone Text QR</strong>.
                    </span>
                  </div>
                )}
                <div className="flex items-center gap-2">
                  <label className="text-[11px] text-slate-400 whitespace-nowrap">App Origin:</label>
                  <input
                    type="text"
                    value={customOrigin}
                    onChange={(e) => setCustomOrigin(e.target.value)}
                    placeholder="https://your-app-url or http://192.168.x.x:5173"
                    className="flex-1 bg-[#06090F] border border-white/[0.14] rounded-lg px-2.5 py-1.5 text-xs font-mono text-slate-100"
                  />
                </div>
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 md:grid-cols-12 gap-5 items-center">
            {/* QR Code Box */}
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
                  className="w-52 h-52 sm:w-56 sm:h-56 object-contain"
                />
              </div>
              <span className="mt-2 font-mono text-[11px] text-slate-400">
                Ref ID: {qrResult.tokenRecord.tokenId}
              </span>
            </div>

            {/* Metadata Grid */}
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
                    Incident ID
                  </span>
                  <span className="font-mono font-bold text-sm text-teal-300">
                    {handover.incidentId}
                  </span>
                </div>

                <div className="col-span-2 bg-white/[0.04] border border-white/[0.08] rounded-xl p-3">
                  <span className="text-[10px] uppercase tracking-wider text-slate-400 block">
                    Hospital Name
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
                    QR Validity Status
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
                    <span className="text-slate-400">Generated Timestamp:</span>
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
                onClick={handleCopyPayload}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white/[0.06] hover:bg-white/[0.12] border border-white/[0.1] text-xs font-semibold text-slate-200 min-h-[40px]"
              >
                {copiedRef ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5 text-slate-400" />}
                <span>{copiedRef ? 'Copied!' : qrFormat === 'text' ? 'Copy Text' : 'Copy Link'}</span>
              </button>

              <button
                id="btn-preview-scanned-record"
                type="button"
                onClick={() => onOpenScannedHandover(webUrl)}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-gradient-to-r from-teal-400 to-emerald-400 hover:from-teal-300 hover:to-emerald-300 text-slate-950 text-xs font-black uppercase tracking-wide min-h-[40px]"
              >
                <span>Preview Scanned Record</span>
                <ExternalLink className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
