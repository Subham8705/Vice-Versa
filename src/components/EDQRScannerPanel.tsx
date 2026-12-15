import React, { useEffect, useId, useRef, useState } from 'react';
import { Html5Qrcode } from 'html5-qrcode';
import jsQR from 'jsqr';
import {
  AlertTriangle,
  Camera,
  CameraOff,
  CheckCircle2,
  ClipboardCheck,
  FileText,
  HeartPulse,
  ImageUp,
  KeyRound,
  Pill,
  Printer,
  QrCode,
  ShieldCheck,
  Stethoscope,
  UserRound,
  X,
} from 'lucide-react';
import type {
  AuthenticatedClinician,
  UnifiedClinicalHandoverRecord,
} from '../lib/types';
import {
  getProvisionedQRKeySnapshot,
  provisionQRHandoverKey,
  provisionQRHandoverPassphrase,
  resolveEDScannedQR,
  type EDScannedQRResult,
} from '../lib/qrHandover';
import {
  displayOrUnknown,
  formatInterventionDisplay,
  formatTimeHHMM,
} from '../lib/fhir';

interface EDQRScannerPanelProps {
  actor: AuthenticatedClinician;
  onReconcileScannedHandover: (
    handover: UnifiedClinicalHandoverRecord
  ) => Promise<UnifiedClinicalHandoverRecord | null>;
}

async function decodeImageFileWithJsQR(file: File): Promise<string | null> {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return null;
  }

  return new Promise((resolve) => {
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        try {
          const canvas = document.createElement('canvas');
          canvas.width = img.width;
          canvas.height = img.height;
          const ctx = canvas.getContext('2d');
          if (!ctx) {
            resolve(null);
            return;
          }
          ctx.drawImage(img, 0, 0);
          const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
          const code = jsQR(imageData.data, imageData.width, imageData.height, {
            inversionAttempts: 'attemptBoth',
          });
          resolve(code?.data ?? null);
        } catch {
          resolve(null);
        }
      };
      img.onerror = () => resolve(null);
      img.src = typeof reader.result === 'string' ? reader.result : '';
    };
    reader.onerror = () => resolve(null);
    reader.readAsDataURL(file);
  });
}

export const EDQRScannerPanel: React.FC<EDQRScannerPanelProps> = ({
  actor,
  onReconcileScannedHandover,
}) => {
  const reactId = useId().replace(/:/g, '');
  const readerElementId = `f2r-ed-qr-reader-${reactId}`;

  const scannerRef = useRef<Html5Qrcode | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [scannerOpen, setScannerOpen] = useState(false);
  const [cameraActive, setCameraActive] = useState(false);
  const [cameraStarting, setCameraStarting] = useState(false);
  const [scanError, setScanError] = useState<string | null>(null);
  const [manualTextInput, setManualTextInput] = useState('');
  const [showManualFallback, setShowManualFallback] = useState(false);
  const [scannedResult, setScannedResult] = useState<EDScannedQRResult | null>(null);
  const [isReconcilingScan, setIsReconcilingScan] = useState(false);
  const [lastAttemptedPayload, setLastAttemptedPayload] = useState('');
  const [showKeyProvisionBox, setShowKeyProvisionBox] = useState(false);
  const [keyOrPassphraseInput, setKeyOrPassphraseInput] = useState('');
  const [keyFingerprint, setKeyFingerprint] = useState('');
  const [keyProvisionFeedback, setKeyProvisionFeedback] = useState<string | null>(null);

  const stopCameraSafely = async () => {
    const inst = scannerRef.current;
    scannerRef.current = null;
    if (inst) {
      try {
        if (inst.isScanning) {
          await inst.stop();
        }
      } catch {
        // ignore stop errors when camera was already closed
      }
      try {
        inst.clear();
      } catch {
        // ignore DOM cleanup errors
      }
    }
    setCameraActive(false);
    setCameraStarting(false);
  };

  useEffect(() => {
    getProvisionedQRKeySnapshot()
      .then((snap) => setKeyFingerprint(snap.fingerprint))
      .catch(() => undefined);
    return () => {
      void stopCameraSafely();
    };
  }, []);

  const handleDecodedPayload = async (rawPayload: string) => {
    setScanError(null);
    setKeyProvisionFeedback(null);
    setLastAttemptedPayload(rawPayload);
    try {
      const resolved = await resolveEDScannedQR({
        scanInput: rawPayload,
        actor,
      });
      setScannedResult(resolved);
      setManualTextInput('');
      setLastAttemptedPayload('');
      await stopCameraSafely();
      setScannerOpen(false);
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : 'Invalid or unreadable QR code: unable to decode patient handover.';
      setScannedResult(null);
      setScanError(msg);
      if (msg.includes('AES-256-GCM') || msg.includes('not provisioned')) {
        setShowKeyProvisionBox(true);
      }
    }
  };

  const handleProvisionAgencyKey = async () => {
    const val = keyOrPassphraseInput.trim();
    if (!val) return;
    setKeyProvisionFeedback(null);
    try {
      if (/^[A-Za-z0-9_-]{43,44}=*$/.test(val) || /^[0-9a-fA-F]{64}$/.test(val)) {
        provisionQRHandoverKey(val);
      } else {
        await provisionQRHandoverPassphrase(val);
      }
      const snap = await getProvisionedQRKeySnapshot();
      setKeyFingerprint(snap.fingerprint);
      setKeyProvisionFeedback(`Provisioned Key ${snap.fingerprint} active.`);
      setKeyOrPassphraseInput('');
      if (lastAttemptedPayload) {
        await handleDecodedPayload(lastAttemptedPayload);
      }
    } catch (err) {
      setKeyProvisionFeedback(
        err instanceof Error ? err.message : 'Unable to provision key.'
      );
    }
  };

  const handleWorkspacePaste = async (e: React.ClipboardEvent<HTMLElement>) => {
    const items = e.clipboardData?.items;
    if (!items) return;
    for (let i = 0; i < items.length; i++) {
      const item = items[i];
      if (item.type.startsWith('image/')) {
        const file = item.getAsFile();
        if (file) {
          e.preventDefault();
          const decoded = await decodeImageFileWithJsQR(file);
          if (decoded) {
            await handleDecodedPayload(decoded);
          } else {
            setScanError('Could not read a valid QR from pasted clipboard image.');
          }
          return;
        }
      }
    }
  };

  const handleStartCamera = async () => {
    setScanError(null);
    setScannerOpen(true);
    setCameraStarting(true);

    // Give React one frame to mount the reader element before attaching Html5Qrcode
    await new Promise((resolve) => setTimeout(resolve, 60));

    try {
      await stopCameraSafely();
      const html5Qr = new Html5Qrcode(readerElementId, { verbose: false });
      scannerRef.current = html5Qr;

      const scanConfig = {
        fps: 10,
        qrbox: { width: 240, height: 240 },
        aspectRatio: 1,
      };

      const onScanSuccess = (decodedText: string) => {
        void handleDecodedPayload(decodedText);
      };
      const onScanFailure = () => {
        // Expected on video frames that do not contain a QR code
      };

      try {
        await html5Qr.start(
          { facingMode: 'environment' },
          scanConfig,
          onScanSuccess,
          onScanFailure
        );
      } catch {
        const cameras = await Html5Qrcode.getCameras();
        if (!cameras || cameras.length === 0) {
          throw new Error(
            'No camera device found or camera permission denied. Use "Upload QR Image" as fallback.'
          );
        }
        await html5Qr.start(cameras[0].id, scanConfig, onScanSuccess, onScanFailure);
      }

      setCameraActive(true);
    } catch (err) {
      await stopCameraSafely();
      setScanError(
        err instanceof Error
          ? err.message
          : 'Unable to start built-in camera scanner. Use Upload QR Image instead.'
      );
    } finally {
      setCameraStarting(false);
    }
  };

  const handleImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setScanError(null);
    setScannerOpen(true);

    let decoded: string | null = null;
    try {
      const fileScanner = new Html5Qrcode(`${readerElementId}-file`, { verbose: false });
      try {
        decoded = await fileScanner.scanFile(file, false);
      } finally {
        try {
          fileScanner.clear();
        } catch {
          // ignore
        }
      }
    } catch {
      decoded = await decodeImageFileWithJsQR(file);
    }

    if (!decoded) {
      setScannedResult(null);
      setScanError(
        'No valid QR code found in uploaded image. Ensure the Patient QR PNG/photo is clear and unobstructed.'
      );
      return;
    }

    await handleDecodedPayload(decoded);
  };

  const handleReconcileScanned = async () => {
    if (!scannedResult) return;
    setIsReconcilingScan(true);
    try {
      const reconciled = await onReconcileScannedHandover(scannedResult.handover);
      if (reconciled) {
        setScannedResult({
          ...scannedResult,
          handover: reconciled,
        });
      }
    } finally {
      setIsReconcilingScan(false);
    }
  };

  const p = scannedResult?.handover.clinicalProfile;
  const scannedMeds =
    scannedResult?.handover.verifiedRecords.filter((r) => !r.isProcedure) ?? [];
  const scannedProcs =
    scannedResult?.handover.verifiedRecords.filter((r) => r.isProcedure) ?? [];

  return (
    <section
      id="scan-patient-qr-section"
      onPaste={handleWorkspacePaste}
      className="ed-panel rounded-3xl p-4 sm:p-7 space-y-5 select-text border border-teal-500/25"
    >
      {/* Header + Scan Actions (SCAN ONLY — NO QR GENERATOR IN ED) */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 border-b border-white/[0.08] pb-4">
        <div>
          <div className="flex items-center gap-2.5 flex-wrap">
            <h2 className="font-display text-base sm:text-lg font-bold text-white flex items-center gap-2 uppercase tracking-wide">
              <QrCode className="w-5 h-5 text-teal-400" />
              <span>SCAN PATIENT QR</span>
            </h2>
            <span className="text-[11px] font-bold px-2.5 py-0.5 rounded-full bg-teal-500/15 text-teal-300 border border-teal-500/30">
              Offline Local Decoder · html5-qrcode
            </span>
          </div>
          <p className="text-xs sm:text-sm text-slate-400 mt-1">
            Scan the paramedic&apos;s generated Patient QR via live camera or image upload to open and reconcile the clinical handover locally without Google Lens or external APIs.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            id="btn-ed-scan-patient-qr"
            type="button"
            onClick={() => {
              if (cameraActive) {
                void stopCameraSafely();
              } else {
                void handleStartCamera();
              }
            }}
            disabled={cameraStarting}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-gradient-to-r from-teal-400 to-emerald-400 hover:from-teal-300 hover:to-emerald-300 text-slate-950 text-xs font-black uppercase tracking-wider shadow-lg shadow-teal-950/40 min-h-[42px] active:scale-95 transition-all"
          >
            {cameraActive ? <CameraOff className="w-4 h-4" /> : <Camera className="w-4 h-4" />}
            <span>
              {cameraStarting
                ? 'Starting Camera...'
                : cameraActive
                ? 'Stop Camera Scanner'
                : 'Scan with Camera'}
            </span>
          </button>

          <button
            id="btn-ed-upload-qr-image"
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl bg-white/[0.06] hover:bg-white/[0.12] border border-white/[0.12] text-xs font-bold text-slate-100 min-h-[42px] active:scale-95 transition-all"
          >
            <ImageUp className="w-4 h-4 text-teal-300" />
            <span>Upload QR Image</span>
          </button>

          <button
            id="btn-ed-toggle-manual-qr"
            type="button"
            onClick={() => {
              setScannerOpen(true);
              setShowManualFallback((prev) => !prev);
            }}
            className="inline-flex items-center gap-1.5 px-3 py-2.5 rounded-xl bg-white/[0.04] hover:bg-white/[0.08] border border-white/[0.08] text-xs font-semibold text-slate-300 min-h-[42px]"
          >
            <FileText className="w-3.5 h-3.5 text-slate-400" />
            <span>Paste Payload / Image</span>
          </button>

          <button
            id="btn-ed-toggle-key-provision"
            type="button"
            onClick={() => setShowKeyProvisionBox((prev) => !prev)}
            className="inline-flex items-center gap-1.5 px-3 py-2.5 rounded-xl bg-white/[0.04] hover:bg-white/[0.08] border border-white/[0.08] text-xs font-mono text-teal-300 min-h-[42px]"
            title="Pair EMS/ED AES-256-GCM encryption key out-of-band"
          >
            <KeyRound className="w-3.5 h-3.5" />
            <span>{keyFingerprint ? `Key ${keyFingerprint}` : 'Pair AES Key'}</span>
          </button>

          <input
            ref={fileInputRef}
            id="input-ed-qr-image-file"
            type="file"
            accept="image/*"
            onChange={handleImageUpload}
            className="hidden"
          />
        </div>
      </div>

      {/* Scanner Viewport + Hidden File Container */}
      <div id={`${readerElementId}-file`} className="hidden" />

      {scannerOpen && (
        <div className="rounded-2xl bg-slate-950/80 border border-white/[0.1] p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-bold text-teal-300 uppercase tracking-wider">
              {cameraActive
                ? 'Live Camera QR Scanner Active — Point at Paramedic Patient QR'
                : 'ED QR Scanner Workspace'}
            </span>
            <button
              type="button"
              onClick={() => {
                void stopCameraSafely();
                setScannerOpen(false);
              }}
              className="p-1.5 rounded-lg bg-white/[0.06] text-slate-300 hover:text-white"
              aria-label="Close scanner workspace"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div
            id={readerElementId}
            className={`mx-auto max-w-sm rounded-2xl overflow-hidden bg-slate-900 border border-white/[0.08] ${
              cameraActive || cameraStarting ? 'min-h-[260px]' : 'hidden'
            }`}
          />

          {showManualFallback && (
            <div className="space-y-2 pt-1">
              <label
                htmlFor="input-ed-qr-payload"
                className="text-[11px] font-bold uppercase tracking-wider text-slate-400 block"
              >
                Manual / Offline QR Text or Link Fallback
              </label>
              <textarea
                id="input-ed-qr-payload"
                rows={3}
                value={manualTextInput}
                onChange={(e) => setManualTextInput(e.target.value)}
                placeholder="Paste Encrypted Offline QR (e2_...), Encrypted Web Link (#/handover/e2_...), Text Card (F2R EMERGENCY HANDOVER...), or press Ctrl+V with a copied QR image..."
                className="w-full rounded-xl bg-slate-900 border border-white/[0.12] px-3 py-2 text-xs text-slate-100 placeholder:text-slate-500 font-mono focus:outline-none focus:border-teal-400"
              />
              <div className="flex justify-end gap-2">
                <button
                  id="btn-ed-decode-qr-payload"
                  type="button"
                  onClick={() => void handleDecodedPayload(manualTextInput)}
                  className="px-4 py-2 rounded-xl bg-teal-500 hover:bg-teal-400 text-slate-950 text-xs font-black uppercase tracking-wider min-h-[38px]"
                >
                  Decode Handover QR
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Out-of-band Agency Key Provisioning Box */}
      {showKeyProvisionBox && (
        <div className="rounded-2xl bg-slate-950/90 border border-teal-500/30 p-4 space-y-2.5 text-xs">
          <div className="flex items-center justify-between gap-2">
            <span className="font-bold text-teal-200 flex items-center gap-1.5">
              <KeyRound className="w-3.5 h-3.5" />
              <span>Out-of-Band AES-256-GCM Key Pairing</span>
            </span>
            {keyFingerprint && (
              <span className="font-mono text-[11px] text-slate-400">
                Current Key ID: {keyFingerprint}
              </span>
            )}
          </div>
          <p className="text-slate-400 text-[11px]">
            If this QR was encrypted on a different browser or device, paste the EMS Agency Key copied from Paramedic QR Modal (never embedded inside the QR) to decrypt locally.
          </p>
          <div className="flex flex-wrap gap-2">
            <input
              id="input-ed-agency-key"
              type="text"
              value={keyOrPassphraseInput}
              onChange={(e) => setKeyOrPassphraseInput(e.target.value)}
              placeholder="Paste AES-256 Key from Paramedic modal or agency passphrase..."
              className="flex-1 min-w-[220px] rounded-xl bg-slate-900 border border-white/[0.12] px-3 py-2 text-xs font-mono text-slate-100 focus:outline-none focus:border-teal-400"
            />
            <button
              id="btn-ed-provision-key"
              type="button"
              onClick={() => void handleProvisionAgencyKey()}
              className="px-4 py-2 rounded-xl bg-teal-500 hover:bg-teal-400 text-slate-950 text-xs font-black uppercase tracking-wider min-h-[38px]"
            >
              Provision &amp; Unlock
            </button>
          </div>
          {keyProvisionFeedback && (
            <div className="text-[11px] text-teal-300 font-semibold">{keyProvisionFeedback}</div>
          )}
        </div>
      )}

      {/* Error State for Invalid / Malformed / Expired / Revoked QRs */}
      {scanError && (
        <div
          id="ed-qr-scan-error"
          role="alert"
          className="rounded-2xl bg-rose-500/15 border border-rose-500/40 px-4 py-3 flex items-start gap-3 text-xs text-rose-200"
        >
          <AlertTriangle className="w-4 h-4 text-rose-400 flex-shrink-0 mt-0.5" />
          <div className="flex-1">
            <div className="font-bold text-rose-100">QR Validation Failed</div>
            <p className="mt-0.5 text-rose-200/90">{scanError}</p>
          </div>
          <button
            type="button"
            onClick={() => setScanError(null)}
            className="text-rose-300 hover:text-white"
            aria-label="Dismiss QR error"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Decoded Patient Clinical Record Inside ED View */}
      {scannedResult && p && (
        <div
          id="ed-scanned-patient-record"
          className="rounded-2xl bg-slate-950/75 border border-emerald-500/35 p-4 sm:p-6 space-y-5 animate-in fade-in"
        >
          {/* Record Header & Actions */}
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 border-b border-white/[0.08] pb-4">
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center gap-1.5 text-[11px] font-bold px-2.5 py-0.5 rounded-full bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">
                  <ShieldCheck className="w-3.5 h-3.5" />
                  Verified F2R Handover Decoded
                </span>
                <span className="text-[11px] font-mono font-bold px-2.5 py-0.5 rounded-full bg-white/[0.06] text-slate-300 border border-white/[0.1]">
                  {scannedResult.tokenId} · {scannedResult.sourceType}
                </span>
                {scannedResult.handover.edReconciled ? (
                  <span className="inline-flex items-center gap-1 text-[11px] font-bold px-2.5 py-0.5 rounded-full bg-teal-500/20 text-teal-200 border border-teal-400/40">
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    ED Reconciled
                  </span>
                ) : (
                  <span className="text-[11px] font-bold px-2.5 py-0.5 rounded-full bg-amber-500/20 text-amber-200 border border-amber-400/40">
                    Awaiting ED Reconciliation
                  </span>
                )}
              </div>

              <h3 className="font-display text-lg sm:text-xl font-bold text-white flex flex-wrap items-center gap-2">
                <UserRound className="w-5 h-5 text-teal-400" />
                <span>
                  {displayOrUnknown(
                    p.identification.fullName,
                    p.identification.identificationStatus === 'Unidentified'
                      ? 'Unknown (Unidentified Patient)'
                      : 'Unknown'
                  )}
                </span>
                <span className="text-sm font-semibold text-teal-300">
                  ·{' '}
                  {p.identification.age !== null
                    ? `${p.identification.age} ${p.identification.ageUnit}`
                    : 'Age Unknown'}{' '}
                  · {displayOrUnknown(p.identification.gender, 'Sex Unknown')}
                </span>
              </h3>
              <p className="text-xs text-slate-400">{scannedResult.verificationNote}</p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {!scannedResult.handover.edReconciled && (
                <button
                  id="btn-reconcile-scanned-qr"
                  type="button"
                  disabled={isReconcilingScan}
                  onClick={handleReconcileScanned}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-gradient-to-r from-emerald-400 to-teal-400 hover:from-emerald-300 hover:to-teal-300 text-slate-950 text-xs font-black uppercase tracking-wider min-h-[40px]"
                >
                  <ClipboardCheck className="w-4 h-4" />
                  <span>
                    {isReconcilingScan ? 'Reconciling...' : 'Accept & Reconcile Record'}
                  </span>
                </button>
              )}

              <button
                type="button"
                onClick={() => window.print()}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white/[0.06] hover:bg-white/[0.12] border border-white/[0.1] text-xs font-bold text-slate-200 min-h-[40px]"
              >
                <Printer className="w-3.5 h-3.5 text-teal-300" />
                <span>Print Record</span>
              </button>

              <button
                type="button"
                onClick={() => setScannedResult(null)}
                className="inline-flex items-center gap-1 px-3 py-2 rounded-xl bg-white/[0.04] hover:bg-white/[0.08] border border-white/[0.08] text-xs font-semibold text-slate-400 min-h-[40px]"
              >
                <X className="w-3.5 h-3.5" />
                <span>Clear</span>
              </button>
            </div>
          </div>

          {/* Patient & Emergency Summary Cards */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
            <div className="rounded-xl bg-white/[0.03] border border-white/[0.08] p-3.5 space-y-1.5">
              <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                Patient &amp; Incident
              </div>
              <div className="text-slate-200">
                Patient ID: <strong className="font-mono text-white">{p.patientId}</strong>
              </div>
              <div className="text-slate-200">
                Incident ID:{' '}
                <strong className="font-mono text-teal-300">
                  {displayOrUnknown(p.emergency.incidentId)}
                </strong>
              </div>
              <span className="text-slate-200">
                Presenting Condition:{' '}
                <strong className="text-white">
                  {displayOrUnknown(p.emergency.emergencyType, 'Unknown / Not Recorded')}
                </strong>
              </span>
              <div className="text-slate-200">
                Chief Complaint:{' '}
                <strong className="text-amber-200">
                  {displayOrUnknown(p.emergency.chiefComplaint, 'Unknown / Not Recorded')}
                </strong>
              </div>
              {p.emergency.mechanismOfInjury && (
                <div className="text-slate-300">MOI: {p.emergency.mechanismOfInjury}</div>
              )}
            </div>

            <div className="rounded-xl bg-rose-500/10 border border-rose-500/30 p-3.5 space-y-1.5">
              <div className="text-[10px] font-bold uppercase tracking-wider text-rose-300 flex items-center gap-1">
                <AlertTriangle className="w-3.5 h-3.5" />
                <span>Handover &amp; Pre-Known Alert Status</span>
              </div>
              <div className="text-rose-100">
                Allergy Status:{' '}
                <strong className="text-rose-200">
                  {displayOrUnknown(p.medicalHistory.knownAllergies, 'Unknown / Not Recorded')}
                </strong>
              </div>
              <div className="text-slate-200">
                Critical Condition Status:{' '}
                <strong>
                  {displayOrUnknown(p.medicalHistory.existingConditions, 'Unknown / Not Recorded')}
                </strong>
              </div>
              <div className="text-slate-300">
                Paramedic / Unit:{' '}
                <strong>
                  {displayOrUnknown(p.paramedicDetails.paramedicId, 'Unknown')} ·{' '}
                  {displayOrUnknown(p.paramedicDetails.ambulanceId, 'Unknown')}
                </strong>
              </div>
              <div className="text-slate-300">
                Destination:{' '}
                {displayOrUnknown(p.paramedicDetails.hospitalDestination || scannedResult.hospitalName)}
              </div>
            </div>

            <div className="rounded-xl bg-white/[0.03] border border-white/[0.08] p-3.5 space-y-1.5">
              <div className="text-[10px] font-bold uppercase tracking-wider text-teal-300 flex items-center gap-1">
                <Stethoscope className="w-3.5 h-3.5" />
                <span>Clinical Assessment &amp; Notes</span>
              </div>
              <div className="grid grid-cols-2 gap-1 text-slate-200">
                <div>
                  AVPU:{' '}
                  <strong>{displayOrUnknown(p.clinicalAssessment.consciousnessLevel, 'Unknown')}</strong>
                </div>
                <div>
                  Airway: <strong>{displayOrUnknown(p.clinicalAssessment.airwayCondition)}</strong>
                </div>
                <div>
                  Breathing:{' '}
                  <strong>{displayOrUnknown(p.clinicalAssessment.breathingCondition)}</strong>
                </div>
                <div>
                  Circulation: <strong>{displayOrUnknown(p.clinicalAssessment.circulation)}</strong>
                </div>
              </div>
              <div className="text-slate-300 pt-1 border-t border-white/[0.06]">
                Notes:{' '}
                <span className="text-slate-100">
                  {displayOrUnknown(
                    p.clinicalAssessment.paramedicAssessmentNotes ||
                      scannedResult.handover.paramedicNarrative
                  )}
                </span>
              </div>
            </div>
          </div>

          {/* Vital Signs Table */}
          <div className="rounded-xl bg-white/[0.02] border border-white/[0.08] overflow-hidden">
            <div className="px-3.5 py-2.5 border-b border-white/[0.08] flex items-center gap-2 text-xs font-bold text-slate-200 uppercase tracking-wider">
              <HeartPulse className="w-4 h-4 text-rose-400" />
              <span>Vital Signs ({p.vitals.length})</span>
            </div>
            {p.vitals.length === 0 ? (
              <div className="p-3.5 text-xs text-slate-400">No vital signs recorded.</div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs text-slate-200">
                  <thead className="bg-white/[0.03] text-[10px] uppercase tracking-wider text-slate-400">
                    <tr>
                      <th className="py-2 px-3">Time</th>
                      <th className="py-2 px-3">BP (mmHg)</th>
                      <th className="py-2 px-3">HR</th>
                      <th className="py-2 px-3">RR</th>
                      <th className="py-2 px-3">SpO2</th>
                      <th className="py-2 px-3">Temp</th>
                      <th className="py-2 px-3">GCS</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/[0.05] font-mono">
                    {p.vitals.map((v) => (
                      <tr key={v.id}>
                        <td className="py-2 px-3">{formatTimeHHMM(v.recordedAt)}</td>
                        <td className="py-2 px-3">
                          {v.bloodPressureSystolic !== null || v.bloodPressureDiastolic !== null
                            ? `${v.bloodPressureSystolic ?? '--'}/${v.bloodPressureDiastolic ?? '--'}`
                            : 'Not recorded'}
                        </td>
                        <td className="py-2 px-3">{v.heartRate ?? '--'}</td>
                        <td className="py-2 px-3">{v.respiratoryRate ?? '--'}</td>
                        <td className="py-2 px-3">{v.spo2 !== null ? `${v.spo2}%` : '--'}</td>
                        <td className="py-2 px-3">
                          {v.temperature !== null ? `${v.temperature}°${v.temperatureUnit}` : '--'}
                        </td>
                        <td className="py-2 px-3">{v.gcs ?? '--'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {/* Medications & Procedures */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
            <div className="rounded-xl bg-white/[0.02] border border-white/[0.08] p-3.5 space-y-2">
              <div className="text-[10px] font-bold uppercase tracking-wider text-teal-300 flex items-center gap-1.5">
                <Pill className="w-3.5 h-3.5" />
                <span>Medications Administered ({scannedMeds.length})</span>
              </div>
              {scannedMeds.length === 0 ? (
                <div className="text-slate-400">No medications recorded.</div>
              ) : (
                <ul className="space-y-1.5">
                  {scannedMeds.map((m) => (
                    <li
                      key={m.id}
                      className="rounded-lg bg-white/[0.03] border border-white/[0.06] px-3 py-2 flex items-center justify-between gap-2"
                    >
                      <span className="font-semibold text-white">
                        {formatInterventionDisplay(m)}
                        {m.unit !== 'N/A' ? ` ${m.dose} ${m.unit}` : ''}
                        {m.route !== 'N/A' ? ` (${m.route})` : ''}
                      </span>
                      <span className="font-mono text-[11px] text-slate-400">
                        {formatTimeHHMM(m.administeredAt)}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            <div className="rounded-xl bg-white/[0.02] border border-white/[0.08] p-3.5 space-y-2">
              <div className="text-[10px] font-bold uppercase tracking-wider text-cyan-300 flex items-center gap-1.5">
                <ClipboardCheck className="w-3.5 h-3.5" />
                <span>Procedures Performed ({scannedProcs.length})</span>
              </div>
              {scannedProcs.length === 0 ? (
                <div className="text-slate-400">No procedures recorded.</div>
              ) : (
                <ul className="space-y-1.5">
                  {scannedProcs.map((proc) => (
                    <li
                      key={proc.id}
                      className="rounded-lg bg-white/[0.03] border border-white/[0.06] px-3 py-2 flex items-center justify-between gap-2"
                    >
                      <span className="font-semibold text-white">
                        {formatInterventionDisplay(proc)}
                      </span>
                      <span className="font-mono text-[11px] text-slate-400">
                        {formatTimeHHMM(proc.administeredAt)}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        </div>
      )}
    </section>
  );
};
