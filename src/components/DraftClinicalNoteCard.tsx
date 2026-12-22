<<<<<<< HEAD
import { sendTier1Packet } from "../codebook/bridge.ts";
import React from "react";
=======
import React, { useEffect, useRef } from 'react';
>>>>>>> 8867beeadd7ed09ee5e9091c5a59a4a0ecc4c462
import {
  CheckCircle2,
  Clock,
  ShieldAlert,
  ArrowRight,
  ShieldCheck,
  FilePlus2,
  Stethoscope,
  X,
  AlertTriangle,
<<<<<<< HEAD
} from "lucide-react";
=======
  Plus,
  Trash2,
  User,
  Mic,
} from 'lucide-react';
>>>>>>> 8867beeadd7ed09ee5e9091c5a59a4a0ecc4c462
import type {
  ExtractedNERResult,
  MedRoute,
  MedReason,
  MedUnit,
<<<<<<< HEAD
} from "../lib/types";
import { formatTimeHHMM } from "../lib/fhir";
=======
  PatientClinicalProfile,
  UnassignedQuantity,
} from '../lib/types';
import type { DraftReadbackField } from '../lib/localReadback';
import type {
  DraftPatientDetailsState,
  PatientDraftFieldKey,
} from '../lib/patientSectionParser';
import { formatTimeHHMM } from '../lib/fhir';
>>>>>>> 8867beeadd7ed09ee5e9091c5a59a4a0ecc4c462

const COMPACT_UNITS: MedUnit[] = ["mg", "mcg", "ml", "g", "L/min", "J"];
const QUICK_ROUTE_CHIPS: { value: MedRoute; label: string }[] = [
  { value: "IV", label: "IV" },
  { value: "IM", label: "IM" },
  { value: "oral", label: "Oral" },
  { value: "intranasal", label: "Intranasal" },
  { value: "inhaled", label: "Inhaled" },
];

export interface DraftInterventionItemState {
  id: string;
  treatment: string;
  brandSpoken?: string;
  drugCode?: string;
  dose: string;
  unit: MedUnit | null;
  doseFromBrand: boolean;
  route: MedRoute | null;
  reason: MedReason | null;
  administeredTime: string;
  additionalDetails: string;
  negatedAlerts: string[];
  safetyWarnings: string[];
  safetyAcknowledged: boolean;
  isProcedure?: boolean;
  procedureName?: string | null;
}

function formatHumanDate(iso: string): string {
  try {
    const d = new Date(iso);
    const today = new Date();
    const isToday =
      d.getFullYear() === today.getFullYear() &&
      d.getMonth() === today.getMonth() &&
      d.getDate() === today.getDate();
    return isToday
      ? "Today"
      : d.toLocaleDateString([], { month: "short", day: "numeric" });
  } catch {
    return "Today";
  }
}

function toTimeInputValue(iso: string): string {
  try {
    const d = new Date(iso);
    if (isNaN(d.getTime())) return "12:00";
    const hh = String(d.getHours()).padStart(2, "0");
    const mm = String(d.getMinutes()).padStart(2, "0");
    return `${hh}:${mm}`;
  } catch {
    return "12:00";
  }
}

const HIGHLIGHT_RING =
  'ring-2 ring-sky-500 ring-offset-2 border-sky-400 bg-sky-50/40';

interface InterventionItemFieldsProps {
  item: DraftInterventionItemState;
  index: number;
  totalItems: number;
  isSingleItem: boolean;
  activeFieldForItem: DraftReadbackField | null;
  isSealing: boolean;
  onUpdate: (patch: Partial<DraftInterventionItemState>) => void;
  onToggleSafetyAcknowledge: (val: boolean) => void;
  onRemove?: () => void;
}

const InterventionItemFields: React.FC<InterventionItemFieldsProps> = ({
  item,
  index,
  totalItems,
  isSingleItem,
  activeFieldForItem,
  isSealing,
  onUpdate,
  onToggleSafetyAcknowledge,
  onRemove,
}) => {
<<<<<<< HEAD
  const missingTreatment = !selectedTreatment.trim();
  const isMedicationMissingDose =
    !extracted.isProcedure && !missingTreatment && !selectedDose.trim();
  const hasCriticalSafetyWarning = safetyWarnings.some((w) =>
    w.includes("CRITICAL HIGH-RISK"),
  );
  const hasUnacknowledgedWarning =
    safetyWarnings.length > 0 && !safetyAcknowledged;
  const canConfirm =
    !missingTreatment && !hasUnacknowledgedWarning && !isSealing;
=======
  const idSuffix = index === 0 ? '' : `-${item.id}`;
  const missingTreatment = !item.treatment.trim();
  const isMedicationMissingDose =
    !item.isProcedure && !missingTreatment && !item.dose.trim();
  const hasCriticalSafetyWarning = item.safetyWarnings.some((w) =>
    w.includes('CRITICAL HIGH-RISK')
  );
>>>>>>> 8867beeadd7ed09ee5e9091c5a59a4a0ecc4c462
  const normalizedBrandDisplay =
    !missingTreatment &&
    item.brandSpoken &&
    !item.treatment.toLowerCase().includes(item.brandSpoken.toLowerCase())
      ? `${item.treatment.trim()} (${item.brandSpoken})`
      : null;

  const handleConfirmAndSend = async () => {
    // 1. Encrypt & send Tier 1 packet via bridge.ts
    try {
      const parsedDose = selectedDose.trim() ? parseFloat(selectedDose) : null;
      const givenAtSec = administeredTime
        ? Math.floor(new Date(administeredTime).getTime() / 1000)
        : null;

      const sent = await sendTier1Packet({
        unitId: "MEDIC-04 · ALS",
        patientId: "P01",
        priority: hasCriticalSafetyWarning ? "CRITICAL" : "URGENT",
        medName: selectedTreatment.trim(),
        doseVal: parsedDose && !isNaN(parsedDose) ? parsedDose : null,
        unit: selectedUnit ?? "",
        route: selectedRoute && selectedRoute !== "N/A" ? selectedRoute : "",
        indication: selectedReason ?? "",
        givenAtSec: givenAtSec && !isNaN(givenAtSec) ? givenAtSec : null,
      });

      console.log(
        "Encrypted Tier 1 Packet:",
        sent.base64,
        `(${sent.bytes} bytes)`,
      );
    } catch (err) {
      console.error("Tier 1 encryption failed:", err);
    }

    // 2. Keep the original UI logging flow running
    onConfirmEntry();
  };

  const handleTimeInputChange = (timeStr: string) => {
    const parts = timeStr.split(":");
    if (parts.length !== 2) return;
    const hours = parseInt(parts[0], 10);
    const minutes = parseInt(parts[1], 10);
    if (isNaN(hours) || isNaN(minutes)) return;
    const base = item.administeredTime ? new Date(item.administeredTime) : new Date();
    const updated = isNaN(base.getTime()) ? new Date() : new Date(base);
    updated.setHours(hours, minutes, 0, 0);
    onUpdate({ administeredTime: updated.toISOString() });
  };

  const fieldsContent = (
    <div className="space-y-3.5 select-text">
      {/* 1. UNIFIED MEDICATION / PROCEDURE FIELD */}
      <div
        id={`draft-entity-treatment${idSuffix}`}
        data-readback-key={`${item.id}:treatment`}
        className={`p-3.5 sm:p-4 rounded-2xl border transition-all ${
          activeFieldForItem === 'treatment'
            ? HIGHLIGHT_RING
            : missingTreatment
            ? 'bg-amber-50/70 border-amber-300 border-l-4 border-l-amber-500'
            : 'bg-white border-slate-200/90 shadow-sm'
        }`}
      >
        <div className="flex items-center justify-between gap-2 mb-2">
          <label
            htmlFor={`input-treatment-field${idSuffix}`}
            className="text-xs font-bold uppercase tracking-wider text-slate-800 flex items-center gap-1.5"
          >
            <Stethoscope className="w-3.5 h-3.5 text-teal-600" />
            <span>1. Medication / Procedure</span>
          </label>
          <span
            className={`text-[10px] font-bold px-2 py-0.5 rounded-full border ${
              missingTreatment
                ? 'bg-amber-100 text-amber-900 border-amber-300'
                : 'bg-teal-50 text-teal-800 border-teal-200'
            }`}
          >
            {missingTreatment ? 'Required' : 'Confirmed ✓'}
          </span>
        </div>

        <div className="relative flex items-center">
          <input
            id={`input-treatment-field${idSuffix}`}
            type="text"
            value={item.treatment}
            onChange={(e) => {
              const val = e.target.value;
              onUpdate(
                val.trim()
                  ? { treatment: val }
                  : { treatment: val, brandSpoken: undefined, drugCode: undefined }
              );
            }}
            placeholder="e.g. Midazolam, Epinephrine, CPR, Tourniquet, Oxygen"
            className="w-full text-base sm:text-sm font-semibold text-slate-900 bg-slate-50/80 border border-slate-200 focus:bg-white focus:border-teal-500 rounded-xl px-3.5 py-2.5 pr-9 focus:ring-4 focus:ring-teal-500/15 focus:outline-none transition-all select-text min-h-[44px]"
          />
          {item.treatment && (
            <button
              type="button"
              onClick={() =>
                onUpdate({ treatment: '', brandSpoken: undefined, drugCode: undefined })
              }
              aria-label="Clear medication or procedure"
              className="absolute right-2.5 p-1 rounded-full text-slate-400 hover:text-slate-700 hover:bg-slate-200/60 transition-colors"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>

        {normalizedBrandDisplay && (
          <div className="mt-2 flex items-center gap-2 flex-wrap text-xs">
            <span className="inline-flex items-center gap-1.5 bg-teal-50 text-teal-900 border border-teal-200 px-2.5 py-0.5 rounded-full font-semibold">
              <span>Recorded as:</span>
              <strong className="font-bold">{normalizedBrandDisplay}</strong>
            </span>
          </div>
        )}
      </div>

      {/* ROW: 2. DOSE + 3. ROUTE */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
        {/* 2. DOSE */}
        <div
          id={`draft-entity-dose${idSuffix}`}
          data-readback-key={`${item.id}:dose`}
          className={`p-3.5 sm:p-4 rounded-2xl border shadow-sm space-y-2 transition-all ${
            activeFieldForItem === 'dose'
              ? HIGHLIGHT_RING
              : isMedicationMissingDose
              ? 'bg-amber-50/60 border-amber-300 border-l-4 border-l-amber-500'
              : 'border-slate-200/90 bg-white'
          }`}
        >
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <label
              htmlFor={`input-dose-field${idSuffix}`}
              className="text-xs font-bold uppercase tracking-wider text-slate-800 flex items-center gap-1.5"
            >
              <span
                className={`w-2 h-2 rounded-full ${
                  isMedicationMissingDose ? 'bg-amber-500' : 'bg-sky-600'
                }`}
              />
              <span>2. Dose</span>
            </label>
            {item.doseFromBrand && item.dose ? (
              <span
                id={`badge-dose-from-brand${idSuffix}`}
                className="text-[10px] font-bold text-teal-900 bg-teal-50 border border-teal-300 px-2 py-0.5 rounded-full"
              >
                from brand — verify
              </span>
            ) : isMedicationMissingDose ? (
              <span
                id={`badge-dose-missing-amber${idSuffix}`}
                className="text-[10px] font-bold text-amber-900 bg-amber-100 border border-amber-300 px-2 py-0.5 rounded-full"
              >
                Dose needed — verify
              </span>
            ) : (
              <span className="text-[10px] font-semibold text-slate-500 bg-slate-100 border border-slate-200 px-2 py-0.5 rounded-full">
                Optional
              </span>
            )}
          </div>

          <div className="flex items-center gap-2">
            <input
              id={`input-dose-field${idSuffix}`}
              type="number"
              step="any"
              min="0"
              value={item.dose}
              onChange={(e) => onUpdate({ dose: e.target.value, doseFromBrand: false })}
              placeholder="Amount"
              className="w-24 sm:w-28 text-base sm:text-sm font-bold tabular-nums px-3 py-2 bg-slate-50/80 border border-slate-200 focus:bg-white focus:border-sky-500 rounded-xl focus:ring-4 focus:ring-sky-500/15 focus:outline-none transition-all select-text min-h-[42px]"
            />
            <div className="flex-1 flex flex-wrap gap-1">
              {COMPACT_UNITS.map((u) => {
                const active = item.unit === u;
                return (
                  <button
                    key={u}
                    id={`unit-button-${u.replace('/', '-')}${idSuffix}`}
                    type="button"
                    onClick={() => onUpdate({ unit: active ? null : u, doseFromBrand: false })}
                    className={`px-2 py-1.5 text-xs font-bold rounded-lg border transition-all min-h-[38px] active:scale-95 ${
                      active
                        ? 'bg-sky-600 text-white border-sky-600 shadow-sm'
                        : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-sky-50 hover:border-sky-300'
                    }`}
                  >
                    {u}
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* 3. ROUTE */}
        <div
          id={`draft-entity-route${idSuffix}`}
          data-readback-key={`${item.id}:route`}
          className={`p-3.5 sm:p-4 rounded-2xl border shadow-sm space-y-2 transition-all ${
            activeFieldForItem === 'route'
              ? HIGHLIGHT_RING
              : 'border-slate-200/90 bg-white'
          }`}
        >
          <div className="flex items-center justify-between gap-2">
            <label
              htmlFor={`input-route-field${idSuffix}`}
              className="text-xs font-bold uppercase tracking-wider text-slate-800 flex items-center gap-1.5"
            >
              <span className="w-2 h-2 rounded-full bg-violet-600" />
              <span>3. Route</span>
            </label>
            <span className="text-[10px] font-semibold text-slate-500 bg-slate-100 border border-slate-200 px-2 py-0.5 rounded-full">
              Optional
            </span>
          </div>

          <input
            id={`input-route-field${idSuffix}`}
            type="text"
            value={item.route && item.route !== 'N/A' ? item.route : ''}
            onChange={(e) => onUpdate({ route: e.target.value ? e.target.value : null })}
            placeholder="e.g. IV push, IM, Oral, or leave blank"
            className="w-full text-base sm:text-sm font-medium text-slate-900 bg-slate-50/80 border border-slate-200 focus:bg-white focus:border-violet-500 rounded-xl px-3 py-2 focus:ring-4 focus:ring-violet-500/15 focus:outline-none transition-all select-text min-h-[42px]"
          />

          <div className="flex flex-wrap gap-1">
            {QUICK_ROUTE_CHIPS.map((chip) => {
              const active = item.route?.toLowerCase() === chip.value.toLowerCase();
              return (
                <button
                  key={chip.value}
                  id={`route-chip-${chip.value.toLowerCase().replace(/[^a-z0-9]+/g, '-')}${idSuffix}`}
                  type="button"
                  onClick={() => onUpdate({ route: active ? null : chip.value })}
                  className={`px-2.5 py-1 text-[11px] font-semibold rounded-lg border transition-all min-h-[30px] active:scale-95 ${
                    active
                      ? 'bg-violet-600 text-white border-violet-600 shadow-sm'
                      : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-violet-50 hover:border-violet-300'
                  }`}
                >
                  {chip.label}
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* ROW: 4. INDICATION + 5. TIME GIVEN */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
        <div
          id={`draft-entity-reason${idSuffix}`}
          data-readback-key={`${item.id}:reason`}
          className={`p-3.5 sm:p-4 rounded-2xl border shadow-sm space-y-2 flex flex-col justify-between transition-all ${
            activeFieldForItem === 'reason'
              ? HIGHLIGHT_RING
              : 'border-slate-200/90 bg-white'
          }`}
        >
          <div className="flex items-center justify-between gap-2">
            <label
              htmlFor={`input-reason-field${idSuffix}`}
              className="text-xs font-bold uppercase tracking-wider text-slate-700 flex items-center gap-1.5"
            >
              <span className="w-2 h-2 rounded-full bg-indigo-500" />
              <span>4. Clinical Indication</span>
            </label>
            <span className="text-[10px] font-semibold text-slate-500 bg-slate-100 border border-slate-200 px-2 py-0.5 rounded-full">
              Optional
            </span>
          </div>

          <input
            id={`input-reason-field${idSuffix}`}
            type="text"
            value={item.reason || ''}
            onChange={(e) => onUpdate({ reason: e.target.value ? e.target.value : null })}
            placeholder="e.g. Seizure, Anaphylaxis, Chest pain, Trauma"
            className="w-full text-base sm:text-sm font-medium capitalize text-slate-900 bg-slate-50/80 border border-slate-200 focus:bg-white focus:border-teal-500 rounded-xl px-3.5 py-2.5 focus:ring-4 focus:ring-teal-500/15 focus:outline-none transition-all select-text min-h-[44px]"
          />
        </div>

        <div
          id={`draft-entity-time${idSuffix}`}
          data-readback-key={`${item.id}:time`}
          className={`p-3.5 sm:p-4 rounded-2xl border shadow-sm space-y-2 select-text transition-all ${
            activeFieldForItem === 'time'
              ? HIGHLIGHT_RING
              : 'border-slate-200/90 bg-white'
          }`}
        >
          <div className="flex items-center justify-between gap-2">
            <label
              htmlFor={`input-admin-time${idSuffix}`}
              className="text-xs font-bold uppercase tracking-wider text-slate-700 flex items-center gap-1.5"
            >
              <Clock className="w-3.5 h-3.5 text-teal-600" />
              <span>5. Time Given</span>
            </label>
            <span className="text-[11px] font-semibold text-slate-500">
              {formatHumanDate(item.administeredTime)}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <input
              id={`input-admin-time${idSuffix}`}
              type="time"
              value={toTimeInputValue(item.administeredTime)}
              onChange={(e) => handleTimeInputChange(e.target.value)}
              className="font-display text-base font-bold text-slate-900 tabular-nums bg-slate-50/80 border border-slate-200 focus:bg-white focus:border-teal-500 rounded-xl px-3 py-2 focus:ring-4 focus:ring-teal-500/15 focus:outline-none min-h-[42px]"
            />

            <div className="flex items-center gap-1 flex-wrap">
              <button
                type="button"
                onClick={() => onUpdate({ administeredTime: new Date().toISOString() })}
                className="px-2.5 py-1.5 text-xs bg-slate-50 hover:bg-teal-50 text-slate-700 hover:text-teal-800 rounded-lg border border-slate-200 font-semibold min-h-[36px] active:scale-95 transition-all"
              >
                Now
              </button>
              {[5, 10, 15].map((mins) => (
                <button
                  key={mins}
                  type="button"
                  onClick={() => {
                    const d = new Date(Date.now() - mins * 60000);
                    onUpdate({ administeredTime: d.toISOString() });
                  }}
                  className="px-2.5 py-1.5 text-xs bg-slate-50 hover:bg-teal-50 text-slate-700 hover:text-teal-800 rounded-lg border border-slate-200 font-semibold min-h-[36px] active:scale-95 transition-all"
                >
                  -{mins}m
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* NEGATION / ALLERGY GUARDRAIL BANNER */}
      {item.negatedAlerts.length > 0 && (
        <div
          id={`negation-allergy-alert${idSuffix}`}
          className={`bg-amber-50/90 border border-amber-300 border-l-4 border-l-amber-500 rounded-2xl p-3.5 sm:p-4 space-y-1.5 animate-in fade-in select-text transition-all ${
            activeFieldForItem === 'additionalDetails' ? 'ring-2 ring-sky-500 ring-offset-2' : ''
          }`}
        >
          <div className="flex items-start gap-2.5">
            <AlertTriangle className="w-5 h-5 text-amber-600 flex-shrink-0 mt-0.5" />
            <div className="flex-1 text-xs text-amber-950">
              <h4 className="font-bold uppercase tracking-wide">
                Not Administered / Allergy Flagged (Not Logged as Medication)
              </h4>
              <div className="space-y-1 mt-1">
                {item.negatedAlerts.map((alertText, i) => (
                  <p key={i} className="font-semibold select-text">
                    • {alertText}
                  </p>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* 6. OTHER DETAILS */}
      <div
        id={`draft-entity-other-details${idSuffix}`}
        data-readback-key={`${item.id}:additionalDetails`}
        className={`p-3.5 sm:p-4 rounded-2xl border shadow-sm space-y-2 select-text transition-all ${
          activeFieldForItem === 'additionalDetails'
            ? HIGHLIGHT_RING
            : 'border-slate-200/90 bg-white'
        }`}
      >
        <div className="flex items-center justify-between gap-2">
          <label
            htmlFor={`input-other-details${idSuffix}`}
            className="text-xs font-bold uppercase tracking-wider text-slate-700 flex items-center gap-1.5"
          >
            <FilePlus2 className="w-3.5 h-3.5 text-teal-600" />
            <span>6. Other Details</span>
          </label>
          <span className="text-[10px] font-semibold text-slate-500 bg-slate-100 border border-slate-200 px-2 py-0.5 rounded-full">
            Optional
          </span>
        </div>

        <textarea
          id={`input-other-details${idSuffix}`}
          rows={isSingleItem ? 2 : 1}
          value={item.additionalDetails}
          onChange={(e) => onUpdate({ additionalDetails: e.target.value })}
          placeholder="Patient reaction, vitals, follow-up procedure done later, or additional context..."
          className="w-full text-base sm:text-sm text-slate-900 bg-slate-50/80 border border-slate-200 rounded-xl p-3 focus:bg-white focus:outline-none focus:ring-4 focus:ring-teal-500/15 focus:border-teal-500 transition-all placeholder:text-slate-400 select-text resize-y"
        />
      </div>

      {/* CLINICAL SAFETY WARNINGS */}
      {item.safetyWarnings.length > 0 && (
        <div
          id={
            hasCriticalSafetyWarning
              ? `high-risk-dose-banner${idSuffix}`
              : `clinical-safety-banner${idSuffix}`
          }
          data-readback-key={`${item.id}:safetyWarnings`}
          className={`rounded-2xl p-3.5 sm:p-4 space-y-2.5 animate-in fade-in select-text border border-l-4 transition-all ${
            hasCriticalSafetyWarning
              ? 'bg-red-50 border-red-400 border-l-red-600 shadow-sm'
              : 'bg-rose-50/90 border-rose-200 border-l-rose-600'
          } ${
            activeFieldForItem === 'safetyWarnings' ? 'ring-2 ring-sky-500 ring-offset-2' : ''
          }`}
        >
          <div className="flex items-start gap-2.5">
            <ShieldAlert className="w-5 h-5 text-red-600 flex-shrink-0 mt-0.5" />
            <div className="flex-1">
              <h4 className="text-xs font-bold text-red-950 uppercase tracking-wide">
                {hasCriticalSafetyWarning
                  ? 'High-Risk Emergency Dose Warning'
                  : 'Dose Limit Exceeded — Clinical Review Required'}
              </h4>
              <div className="space-y-1 mt-1 text-xs text-red-900">
                {item.safetyWarnings.map((warn, i) => (
                  <p key={i} className="font-semibold select-text line-clamp-2">
                    • {warn}
                  </p>
                ))}
              </div>
            </div>
          </div>

          <div className="pt-2 border-t border-rose-200/80">
            <label className="flex items-center gap-2.5 cursor-pointer">
              <input
                id={`checkbox-safety-acknowledge${idSuffix}`}
                type="checkbox"
                checked={item.safetyAcknowledged}
                onChange={(e) => onToggleSafetyAcknowledge(e.target.checked)}
                className="w-5 h-5 text-teal-600 rounded border-slate-300 focus:ring-teal-500"
              />
              <span className="text-xs font-bold text-rose-950">
                I acknowledge this alert and confirm entry.
              </span>
            </label>
          </div>
        </div>
      )}
    </div>
  );

  if (isSingleItem) {
    return fieldsContent;
  }

  return (
    <div
      id={`draft-item-card-${item.id}`}
      className="rounded-2xl border border-slate-200/90 bg-slate-50/60 p-3.5 sm:p-4 space-y-3"
    >
      <div className="flex items-center justify-between gap-2 pb-2 border-b border-slate-200/80">
        <div className="flex items-center gap-2 flex-wrap">
          <span className="text-[11px] font-bold uppercase tracking-wider px-2.5 py-0.5 rounded-full bg-teal-100 text-teal-900 border border-teal-200">
            Intervention {index + 1} of {totalItems}
          </span>
          <span className="text-xs font-bold text-slate-800">
            {normalizedBrandDisplay || item.treatment.trim() || 'Needs treatment name'}
            {item.dose && item.unit ? ` · ${item.dose} ${item.unit}` : ''}
            {item.route && item.route !== 'N/A' ? ` · ${item.route}` : ''}
          </span>
        </div>

        {onRemove && (
          <button
            type="button"
            onClick={onRemove}
            disabled={isSealing}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-semibold text-rose-700 hover:bg-rose-50 border border-rose-200 bg-white transition-colors min-h-[30px] disabled:opacity-50"
          >
            <Trash2 className="w-3 h-3" />
            <span>Remove</span>
          </button>
        )}
      </div>

      {fieldsContent}
    </div>
  );
};

interface DraftClinicalNoteCardProps {
  extracted: ExtractedNERResult;
  items: DraftInterventionItemState[];
  unassignedQuantities: UnassignedQuantity[];
  patientDraft?: DraftPatientDetailsState | null;
  sectionUnclearReason?: string | null;
  isListeningForSpelling?: boolean;
  isVoiceCaptureBusy?: boolean;
  isSealing: boolean;
  activeReadbackField?: DraftReadbackField | null;
  activeReadbackItemId?: string | null;
  onUpdatePatientDraft?: (
    patch: Partial<DraftPatientDetailsState>,
    touchField?: PatientDraftFieldKey
  ) => void;
  onMarkPatientUnidentified?: () => void;
  onStartSpellNameByVoice?: () => void;
  onUpdateItem: (itemId: string, patch: Partial<DraftInterventionItemState>) => void;
  onRemoveItem?: (itemId: string) => void;
  onAddItem?: () => void;
  onPromoteUnassignedQuantity?: (unassignedId: string) => void;
  onAssignQuantityToItem?: (unassignedId: string, itemId: string) => void;
  onDismissUnassignedQuantity?: (unassignedId: string) => void;
  onToggleItemSafetyAcknowledge: (itemId: string, val: boolean) => void;
  onCancelDraft?: () => void;
  onConfirmEntry: () => void;
}

const GENDER_OPTIONS: PatientClinicalProfile['identification']['gender'][] = [
  'Male',
  'Female',
  'Other',
  'Unknown',
];

const AVPU_OPTIONS: PatientClinicalProfile['clinicalAssessment']['consciousnessLevel'][] = [
  'Alert',
  'Voice',
  'Pain',
  'Unresponsive',
  'Confused',
  'Unknown',
];

export const DraftClinicalNoteCard: React.FC<DraftClinicalNoteCardProps> = ({
  extracted,
  items,
  unassignedQuantities,
  patientDraft = null,
  sectionUnclearReason = null,
  isListeningForSpelling = false,
  isVoiceCaptureBusy = false,
  isSealing,
  activeReadbackField = null,
  activeReadbackItemId = null,
  onUpdatePatientDraft,
  onMarkPatientUnidentified,
  onStartSpellNameByVoice,
  onUpdateItem,
  onRemoveItem,
  onAddItem,
  onPromoteUnassignedQuantity,
  onAssignQuantityToItem,
  onDismissUnassignedQuantity,
  onToggleItemSafetyAcknowledge,
  onCancelDraft,
  onConfirmEntry,
}) => {
  const isSingleItem = items.length === 1;
  const hasMedItems = items.length > 0;
  const hasPatientDraft = Boolean(patientDraft?.active);
  const unresolvedQuantities = unassignedQuantities.filter((q) => !q.resolved);
  const missingTreatment = hasMedItems
    ? items.some((i) => !i.treatment.trim())
    : !hasPatientDraft;
  const hasUnclearSection = Boolean(sectionUnclearReason || patientDraft?.unclearReason);
  const hasUnclearSpelling = Boolean(hasPatientDraft && patientDraft?.spellingUnclear);
  const hasUncertainName = Boolean(hasPatientDraft && patientDraft?.nameUncertain);
  const hasUnresolvedQuantities = unresolvedQuantities.length > 0;
  const hasUnacknowledgedWarning = items.some(
    (i) => i.safetyWarnings.length > 0 && !i.safetyAcknowledged
  );
  // Only block routine confirmation on missing treatments, unassigned drug quantities, or real dose safety warnings.
  const needsAttention = missingTreatment || hasUnresolvedQuantities;
  const canConfirm =
    (hasMedItems || hasPatientDraft) &&
    !missingTreatment &&
    !hasUnresolvedQuantities &&
    !hasUnacknowledgedWarning &&
    !isSealing;

  const cardRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (!activeReadbackField || !cardRef.current) return;
    if (activeReadbackField === 'transcript') {
      cardRef.current
        .querySelector('#draft-entity-transcript')
        ?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      return;
    }
    if (activeReadbackField === 'patientDetails') {
      cardRef.current
        .querySelector('#draft-entity-patient-details')
        ?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      return;
    }
    if (activeReadbackField === 'unassignedQuantities') {
      cardRef.current
        .querySelector('#unassigned-quantities-banner')
        ?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      return;
    }
    const targetItemId = activeReadbackItemId || items[0]?.id;
    if (!targetItemId) return;
    const target = cardRef.current.querySelector(
      `[data-readback-key="${targetItemId}:${activeReadbackField}"]`
    );
    target?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }, [activeReadbackField, activeReadbackItemId, items]);

  return (
    <section
      ref={cardRef}
      id="draft-clinical-note-card"
      className="clinical-card rounded-3xl overflow-hidden animate-in fade-in slide-in-from-bottom-3 duration-300 transition-all select-text"
    >
      {/* Top Status Hairline */}
      <div
        className={`h-1 w-full ${
<<<<<<< HEAD
          missingTreatment
            ? "bg-gradient-to-r from-amber-500 to-orange-400"
            : "bg-gradient-to-r from-teal-500 to-emerald-500"
=======
          needsAttention
            ? 'bg-gradient-to-r from-amber-500 to-orange-400'
            : 'bg-gradient-to-r from-teal-500 to-emerald-500'
>>>>>>> 8867beeadd7ed09ee5e9091c5a59a4a0ecc4c462
        }`}
      />

      {/* COMPACT CARD HEADER */}
      <div className="bg-slate-50/75 px-4 sm:px-6 py-3.5 border-b border-slate-200/80 flex items-center justify-between gap-3 flex-wrap">
        <div>
          <div className="flex items-center gap-2 flex-wrap">
            <h2 className="font-display text-base sm:text-lg font-bold text-slate-900 tracking-tight">
              Draft Clinical Note
            </h2>
            {hasPatientDraft && (
              <span className="text-[11px] font-bold px-2.5 py-0.5 rounded-full border bg-sky-50 text-sky-900 border-sky-200">
                Patient Update
              </span>
            )}
            {items.length > 1 && (
              <span className="text-[11px] font-bold px-2.5 py-0.5 rounded-full border bg-teal-50 text-teal-900 border-teal-200">
                {items.length} Interventions
              </span>
            )}
            <span
              className={`text-[11px] font-bold px-2.5 py-0.5 rounded-full border ${
<<<<<<< HEAD
                missingTreatment
                  ? "bg-amber-50 text-amber-800 border-amber-200"
                  : "bg-emerald-50 text-emerald-800 border-emerald-200"
              }`}
            >
              {missingTreatment ? "Add Entry" : "Ready to Sign"}
            </span>
          </div>
          <p className="text-xs text-slate-500 mt-0.5">
            Review or edit extracted details below. Dose, route, and extra
            context are optional.
=======
                needsAttention
                  ? 'bg-amber-50 text-amber-800 border-amber-200'
                  : hasUnacknowledgedWarning
                  ? 'bg-rose-50 text-rose-800 border-rose-200'
                  : 'bg-emerald-50 text-emerald-800 border-emerald-200'
              }`}
            >
              {hasUnresolvedQuantities
                ? 'Review Unassigned Dose'
                : missingTreatment
                ? 'Add Entry'
                : hasUnacknowledgedWarning
                ? 'Acknowledge Alert'
                : hasUncertainName || hasUnclearSpelling
                ? 'Ready (Optional Name Review)'
                : hasMedItems
                ? 'Ready to Sign'
                : 'Patient Details Ready'}
            </span>
          </div>
          <p className="text-xs text-slate-500 mt-0.5">
            {!hasMedItems && hasPatientDraft
              ? 'Review spoken patient fields before saving to the active patient chart. No medication row will be created.'
              : items.length > 1
              ? 'Review or edit patient details and each extracted intervention separately before confirming.'
              : 'Review or edit extracted details below. Dose, route, and extra context are optional.'}
>>>>>>> 8867beeadd7ed09ee5e9091c5a59a4a0ecc4c462
          </p>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          {!isSingleItem && onAddItem && (
            <button
              id="btn-add-draft-item"
              type="button"
              onClick={onAddItem}
              disabled={isSealing}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-teal-50 hover:bg-teal-100 text-teal-800 border border-teal-200 text-xs font-semibold transition-all active:scale-95 min-h-[34px] disabled:opacity-50"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Add Item</span>
            </button>
          )}
          {onCancelDraft && (
            <button
              id="btn-cancel-draft"
              type="button"
              onClick={onCancelDraft}
              disabled={isSealing}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white hover:bg-slate-100 text-slate-700 border border-slate-200 text-xs font-semibold transition-all active:scale-95 min-h-[34px] disabled:opacity-50"
            >
              <X className="w-3.5 h-3.5 text-slate-500" />
              <span>Cancel Draft</span>
            </button>
          )}
        </div>
      </div>

      <div className="p-4 sm:p-6 space-y-3.5 select-text">
        {/* COMPACT HIGHLIGHTED DICTATION PREVIEW */}
        <div
          id="draft-entity-transcript"
          className={`rounded-2xl p-3 sm:p-3.5 border space-y-2 select-text transition-all ${
            activeReadbackField === 'transcript'
              ? HIGHLIGHT_RING
              : 'bg-slate-50/80 border-slate-200/80'
          }`}
        >
          <div className="flex items-center justify-between text-[10px] font-bold text-slate-500 uppercase tracking-wider">
            <span>Dictated Note</span>
            <span className="font-mono font-medium text-slate-500 tabular-nums">
              {formatTimeHHMM(extracted.capturedAt)}
            </span>
          </div>

          <div className="text-sm leading-relaxed font-sans text-slate-900 bg-white px-3.5 py-2.5 rounded-xl border border-slate-200/80 shadow-sm select-text">
<<<<<<< HEAD
            {extracted.tokens.map((token, idx) => {
              if (token.tag === "PROCEDURE") {
=======
            {(extracted.displayTokens ?? extracted.tokens).map((token, idx) => {
              if (token.tag === 'PATIENT_NAME') {
                return (
                  <mark
                    key={idx}
                    className="bg-amber-100/80 text-amber-950 font-bold px-1.5 py-0.5 rounded-md border border-amber-300/80 mx-0.5 inline-block select-text"
                  >
                    {token.text}
                  </mark>
                );
              }
              if (token.tag === 'PATIENT_AGE') {
                return (
                  <mark
                    key={idx}
                    className="bg-blue-100/80 text-blue-950 font-bold px-1.5 py-0.5 rounded-md border border-blue-300/80 mx-0.5 inline-block select-text"
                  >
                    {token.text}
                  </mark>
                );
              }
              if (token.tag === 'PATIENT_WEIGHT') {
                return (
                  <mark
                    key={idx}
                    className="bg-emerald-100/80 text-emerald-950 font-bold px-1.5 py-0.5 rounded-md border border-emerald-300/80 mx-0.5 inline-block select-text"
                  >
                    {token.text}
                  </mark>
                );
              }
              if (token.tag === 'PATIENT_GENDER') {
                return (
                  <mark
                    key={idx}
                    className="bg-fuchsia-100/80 text-fuchsia-950 font-bold px-1.5 py-0.5 rounded-md border border-fuchsia-300/80 mx-0.5 inline-block select-text"
                  >
                    {token.text}
                  </mark>
                );
              }
              if (token.tag === 'PATIENT_COMPLAINT') {
                return (
                  <mark
                    key={idx}
                    className="bg-orange-100/80 text-orange-950 font-bold px-1.5 py-0.5 rounded-md border border-orange-300/80 mx-0.5 inline-block select-text"
                  >
                    {token.text}
                  </mark>
                );
              }
              if (token.tag === 'PROCEDURE') {
>>>>>>> 8867beeadd7ed09ee5e9091c5a59a4a0ecc4c462
                return (
                  <mark
                    key={idx}
                    className="bg-cyan-100/80 text-cyan-950 font-bold px-1.5 py-0.5 rounded-md border border-cyan-300/80 mx-0.5 inline-block select-text"
                  >
                    {token.text}
                  </mark>
                );
              }
              if (token.tag === "DRUG") {
                return (
                  <mark
                    key={idx}
                    className="bg-teal-100/80 text-teal-950 font-bold px-1.5 py-0.5 rounded-md border border-teal-300/80 mx-0.5 inline-block select-text"
                  >
                    {token.text}
                  </mark>
                );
              }
              if (token.tag === "DOSE") {
                return (
                  <mark
                    key={idx}
                    className="bg-sky-100/80 text-sky-950 font-bold px-1.5 py-0.5 rounded-md border border-sky-300/80 mx-0.5 inline-block select-text"
                  >
                    {token.text}
                  </mark>
                );
              }
              if (token.tag === "ROUTE") {
                return (
                  <mark
                    key={idx}
                    className="bg-violet-100/80 text-violet-950 font-bold px-1.5 py-0.5 rounded-md border border-violet-300/80 mx-0.5 inline-block select-text"
                  >
                    {token.text}
                  </mark>
                );
              }
              if (token.tag === "REASON") {
                return (
                  <mark
                    key={idx}
                    className="bg-indigo-50 text-indigo-950 font-semibold px-1.5 py-0.5 rounded-md border border-indigo-200 mx-0.5 inline-block select-text"
                  >
                    {token.text}
                  </mark>
                );
              }
              if (token.tag === "TIME") {
                return (
                  <mark
                    key={idx}
                    className="bg-slate-100 text-slate-700 font-medium px-1.5 py-0.5 rounded-md border border-slate-200 mx-0.5 inline-block select-text"
                  >
                    {token.text}
                  </mark>
                );
              }
              return (
                <span key={idx} className="select-text">
                  {token.text}
                </span>
              );
            })}
          </div>

<<<<<<< HEAD
        {/* 1. UNIFIED MEDICATION / PROCEDURE FIELD */}
        <div
          id="draft-entity-treatment"
          className={`p-3.5 sm:p-4 rounded-2xl border transition-all ${
            missingTreatment
              ? "bg-amber-50/70 border-amber-300 border-l-4 border-l-amber-500"
              : "bg-white border-slate-200/90 shadow-sm"
          }`}
        >
          <div className="flex items-center justify-between gap-2 mb-2">
            <label
              htmlFor="input-treatment-field"
              className="text-xs font-bold uppercase tracking-wider text-slate-800 flex items-center gap-1.5"
            >
              <Stethoscope className="w-3.5 h-3.5 text-teal-600" />
              <span>1. Medication / Procedure</span>
            </label>
            <span
              className={`text-[10px] font-bold px-2 py-0.5 rounded-full border ${
                missingTreatment
                  ? "bg-amber-100 text-amber-900 border-amber-300"
                  : "bg-teal-50 text-teal-800 border-teal-200"
              }`}
            >
              {missingTreatment ? "Required" : "Confirmed ✓"}
            </span>
          </div>

          <div className="relative flex items-center">
            <input
              id="input-treatment-field"
              type="text"
              value={selectedTreatment}
              onChange={(e) => onChangeTreatment(e.target.value)}
              placeholder="e.g. Midazolam, Epinephrine, CPR, Tourniquet, Oxygen"
              className="w-full text-base sm:text-sm font-semibold text-slate-900 bg-slate-50/80 border border-slate-200 focus:bg-white focus:border-teal-500 rounded-xl px-3.5 py-2.5 pr-9 focus:ring-4 focus:ring-teal-500/15 focus:outline-none transition-all select-text min-h-[44px]"
            />
            {selectedTreatment && (
              <button
                type="button"
                onClick={() => onChangeTreatment("")}
                aria-label="Clear medication or procedure"
                className="absolute right-2.5 p-1 rounded-full text-slate-400 hover:text-slate-700 hover:bg-slate-200/60 transition-colors"
=======
          {extracted.normalizedNoteText &&
            extracted.rawText &&
            extracted.normalizedNoteText !== extracted.rawText && (
              <details
                id="draft-raw-asr-disclosure"
                className="text-[11px] text-slate-500 px-1 leading-snug select-text"
>>>>>>> 8867beeadd7ed09ee5e9091c5a59a4a0ecc4c462
              >
                <summary className="cursor-pointer font-semibold uppercase tracking-wide text-[10px] hover:text-slate-700 inline-flex items-center gap-1">
                  Raw ASR (Original Transcript)
                </summary>
                <p className="mt-1 pl-2 border-l-2 border-slate-200 text-slate-600 break-words">
                  {extracted.rawText}
                </p>
              </details>
            )}
        </div>

        {/* NON-BLOCKING SECTION / SPELLING REVIEW HINT */}
        {(hasUnclearSection || hasUnclearSpelling) && (
          <div
<<<<<<< HEAD
            id="draft-entity-dose"
            className={`p-3.5 sm:p-4 rounded-2xl border shadow-sm space-y-2 transition-all ${
              isMedicationMissingDose
                ? "bg-amber-50/60 border-amber-300 border-l-4 border-l-amber-500"
                : "border-slate-200/90 bg-white"
            }`}
          >
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <label
                htmlFor="input-dose-field"
                className="text-xs font-bold uppercase tracking-wider text-slate-800 flex items-center gap-1.5"
              >
                <span
                  className={`w-2 h-2 rounded-full ${isMedicationMissingDose ? "bg-amber-500" : "bg-sky-600"}`}
                />
                <span>2. Dose</span>
              </label>
              {doseFromBrand && selectedDose ? (
                <span
                  id="badge-dose-from-brand"
                  className="text-[10px] font-bold text-teal-900 bg-teal-50 border border-teal-300 px-2 py-0.5 rounded-full"
                >
                  from brand — verify
=======
            id="draft-section-unclear-banner"
            className="rounded-2xl p-3 sm:p-3.5 bg-amber-50/80 border border-amber-200 border-l-4 border-l-amber-500 flex items-start gap-2.5 text-xs text-amber-950"
          >
            <AlertTriangle className="w-4 h-4 text-amber-600 flex-shrink-0 mt-0.5" />
            <div className="space-y-0.5">
              <h4 className="font-bold uppercase tracking-wide">
                {hasUnclearSection
                  ? 'Optional Section Review'
                  : 'Optional Name Spelling Review'}
              </h4>
              <p className="text-amber-900">
                {sectionUnclearReason ||
                  patientDraft?.unclearReason ||
                  'Spelling was not decoded clearly — edit below or tap "Spell the Name" if needed; recognized fields can still be confirmed.'}
              </p>
            </div>
          </div>
        )}

        {/* PATIENT DETAILS DRAFT SECTION */}
        {hasPatientDraft && patientDraft && (
          <div
            id="draft-entity-patient-details"
            className={`rounded-2xl p-3.5 sm:p-4 border space-y-3 transition-all ${
              activeReadbackField === 'patientDetails'
                ? HIGHLIGHT_RING
                : 'bg-sky-50/40 border-sky-200/90'
            }`}
          >
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <div className="flex items-center gap-2">
                <User className="w-4 h-4 text-sky-700" />
                <span className="text-xs font-bold text-sky-950 uppercase tracking-wider">
                  Patient Details Draft
>>>>>>> 8867beeadd7ed09ee5e9091c5a59a4a0ecc4c462
                </span>
                <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-white text-sky-800 border border-sky-200">
                  {patientDraft.touchedFields.length} field
                  {patientDraft.touchedFields.length === 1 ? '' : 's'} to update
                </span>
              </div>
              <span className="text-[11px] text-slate-600">
                Unmentioned fields keep their existing chart values.
              </span>
            </div>

            {patientDraft.unmatchedHighlightFields &&
              patientDraft.unmatchedHighlightFields.length > 0 && (
                <p className="text-[11px] text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-2.5 py-1.5">
                  Transcript highlight span not matched for:{' '}
                  <span className="font-semibold">
                    {patientDraft.unmatchedHighlightFields.join(', ')}
                  </span>
                  . Verify values below.
                </p>
              )}

            {/* Patient Name & Verbatim Verification */}
            <div className="rounded-xl bg-white border border-slate-200/90 p-3 space-y-2.5">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <label
                  htmlFor="input-draft-patient-name"
                  className="text-[11px] font-bold text-slate-700 uppercase tracking-wider"
                >
                  Patient Name (Verbatim ASR — No Autocorrect)
                </label>
                <div className="flex items-center gap-1.5 flex-wrap">
                  {onStartSpellNameByVoice && (
                    <button
<<<<<<< HEAD
                      key={u}
                      id={`unit-button-${u.replace("/", "-")}`}
                      type="button"
                      onClick={() => onSelectUnit(active ? null : u)}
                      className={`px-2 py-1.5 text-xs font-bold rounded-lg border transition-all min-h-[38px] active:scale-95 ${
                        active
                          ? "bg-sky-600 text-white border-sky-600 shadow-sm"
                          : "bg-slate-50 text-slate-700 border-slate-200 hover:bg-sky-50 hover:border-sky-300"
=======
                      id="btn-spell-patient-name"
                      type="button"
                      onClick={onStartSpellNameByVoice}
                      disabled={isSealing || isVoiceCaptureBusy || isListeningForSpelling}
                      className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-bold border transition-all min-h-[32px] disabled:opacity-50 ${
                        isListeningForSpelling
                          ? 'bg-rose-50 text-rose-800 border-rose-300 animate-pulse'
                          : 'bg-sky-50 hover:bg-sky-100 text-sky-900 border-sky-200'
>>>>>>> 8867beeadd7ed09ee5e9091c5a59a4a0ecc4c462
                      }`}
                    >
                      <Mic className="w-3.5 h-3.5" />
                      <span>{isListeningForSpelling ? 'Listening Spelling...' : 'Spell the Name'}</span>
                    </button>
                  )}
                  {onMarkPatientUnidentified && (
                    <button
                      id="btn-mark-patient-unidentified"
                      type="button"
                      onClick={onMarkPatientUnidentified}
                      disabled={isSealing}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-semibold bg-slate-50 hover:bg-slate-100 text-slate-700 border border-slate-200 min-h-[32px] disabled:opacity-50"
                    >
                      <span>
                        {patientDraft.identificationStatus === 'Unidentified'
                          ? 'Unidentified Selected'
                          : 'Mark Unidentified'}
                      </span>
                    </button>
                  )}
                </div>
              </div>

<<<<<<< HEAD
          {/* 3. ROUTE (OPTIONAL) */}
          <div
            id="draft-entity-route"
            className="p-3.5 sm:p-4 rounded-2xl border border-slate-200/90 bg-white shadow-sm space-y-2"
          >
            <div className="flex items-center justify-between gap-2">
              <label
                htmlFor="input-route-field"
                className="text-xs font-bold uppercase tracking-wider text-slate-800 flex items-center gap-1.5"
              >
                <span className="w-2 h-2 rounded-full bg-violet-600" />
                <span>3. Route</span>
              </label>
              <span className="text-[10px] font-semibold text-slate-500 bg-slate-100 border border-slate-200 px-2 py-0.5 rounded-full">
                Optional
              </span>
            </div>

            <input
              id="input-route-field"
              type="text"
              value={
                selectedRoute && selectedRoute !== "N/A" ? selectedRoute : ""
              }
              onChange={(e) =>
                onSelectRoute(e.target.value ? e.target.value : null)
              }
              placeholder="e.g. IV push, IM, Oral, or leave blank"
              className="w-full text-base sm:text-sm font-medium text-slate-900 bg-slate-50/80 border border-slate-200 focus:bg-white focus:border-violet-500 rounded-xl px-3 py-2 focus:ring-4 focus:ring-violet-500/15 focus:outline-none transition-all select-text min-h-[42px]"
            />

            <div className="flex flex-wrap gap-1">
              {QUICK_ROUTE_CHIPS.map((item) => {
                const active =
                  selectedRoute?.toLowerCase() === item.value.toLowerCase();
                return (
                  <button
                    key={item.value}
                    id={`route-chip-${item.value.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`}
                    type="button"
                    onClick={() => onSelectRoute(active ? null : item.value)}
                    className={`px-2.5 py-1 text-[11px] font-semibold rounded-lg border transition-all min-h-[30px] active:scale-95 ${
                      active
                        ? "bg-violet-600 text-white border-violet-600 shadow-sm"
                        : "bg-slate-50 text-slate-700 border-slate-200 hover:bg-violet-50 hover:border-violet-300"
                    }`}
                  >
                    {item.label}
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* ROW: 4. INDICATION + 5. EDITABLE TIME */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
          {/* 4. INDICATION (FREE INPUT - ZERO BUTTON CLUTTER) */}
          <div className="p-3.5 sm:p-4 rounded-2xl border border-slate-200/90 bg-white shadow-sm space-y-2 flex flex-col justify-between">
            <div className="flex items-center justify-between gap-2">
              <label
                htmlFor="input-reason-field"
                className="text-xs font-bold uppercase tracking-wider text-slate-700 flex items-center gap-1.5"
              >
                <span className="w-2 h-2 rounded-full bg-indigo-500" />
                <span>4. Clinical Indication</span>
              </label>
              <span className="text-[10px] font-semibold text-slate-500 bg-slate-100 border border-slate-200 px-2 py-0.5 rounded-full">
                Optional
              </span>
            </div>

            <input
              id="input-reason-field"
              type="text"
              value={selectedReason || ""}
              onChange={(e) =>
                onSelectReason(e.target.value ? e.target.value : null)
              }
              placeholder="e.g. Seizure, Anaphylaxis, Chest pain, Trauma"
              className="w-full text-base sm:text-sm font-medium capitalize text-slate-900 bg-slate-50/80 border border-slate-200 focus:bg-white focus:border-teal-500 rounded-xl px-3.5 py-2.5 focus:ring-4 focus:ring-teal-500/15 focus:outline-none transition-all select-text min-h-[44px]"
            />
          </div>

          {/* 5. TIME GIVEN (MANUAL TYPEABLE TIME + QUICK PILLS) */}
          <div className="p-3.5 sm:p-4 rounded-2xl border border-slate-200/90 bg-white shadow-sm space-y-2 select-text">
            <div className="flex items-center justify-between gap-2">
              <label
                htmlFor="input-admin-time"
                className="text-xs font-bold uppercase tracking-wider text-slate-700 flex items-center gap-1.5"
              >
                <Clock className="w-3.5 h-3.5 text-teal-600" />
                <span>5. Time Given</span>
              </label>
              <span className="text-[11px] font-semibold text-slate-500">
                {formatHumanDate(administeredTime)}
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <input
                id="input-admin-time"
                type="time"
                value={toTimeInputValue(administeredTime)}
                onChange={(e) => handleTimeInputChange(e.target.value)}
                className="font-display text-base font-bold text-slate-900 tabular-nums bg-slate-50/80 border border-slate-200 focus:bg-white focus:border-teal-500 rounded-xl px-3 py-2 focus:ring-4 focus:ring-teal-500/15 focus:outline-none min-h-[42px]"
              />

              <div className="flex items-center gap-1 flex-wrap">
                <button
                  type="button"
                  onClick={() =>
                    onSetAdministeredTime(new Date().toISOString())
                  }
                  className="px-2.5 py-1.5 text-xs bg-slate-50 hover:bg-teal-50 text-slate-700 hover:text-teal-800 rounded-lg border border-slate-200 font-semibold min-h-[36px] active:scale-95 transition-all"
                >
                  Now
                </button>
                {[5, 10, 15].map((mins) => (
                  <button
                    key={mins}
                    type="button"
                    onClick={() => {
                      const d = new Date(Date.now() - mins * 60000);
                      onSetAdministeredTime(d.toISOString());
                    }}
                    className="px-2.5 py-1.5 text-xs bg-slate-50 hover:bg-teal-50 text-slate-700 hover:text-teal-800 rounded-lg border border-slate-200 font-semibold min-h-[36px] active:scale-95 transition-all"
                  >
                    -{mins}m
                  </button>
                ))}
=======
              <div className="flex flex-col sm:flex-row sm:items-center gap-2">
                <input
                  id="input-draft-patient-name"
                  type="text"
                  value={patientDraft.fullName}
                  disabled={isSealing}
                  placeholder={
                    patientDraft.identificationStatus === 'Unidentified'
                      ? 'Unidentified patient (name not saved)'
                      : 'Not dictated (or type exact name)'
                  }
                  onChange={(e) => {
                    const nextVal = e.target.value;
                    onUpdatePatientDraft?.(
                      {
                        fullName: nextVal,
                        identificationStatus: nextVal.trim() ? 'Identified' : patientDraft.identificationStatus,
                        nameWasSpelled: false,
                        nameLetters: [],
                        spellingUnclear: false,
                        nameCorrected: false,
                        nameUncertain: false,
                        nameUncertaintyReason: null,
                        nameVerified: true,
                      },
                      'fullName'
                    );
                  }}
                  className={`flex-1 min-h-[42px] px-3 py-2 rounded-xl border text-sm font-semibold text-slate-900 focus:outline-none focus:ring-2 focus:ring-sky-500 ${
                    patientDraft.touchedFields.includes('fullName')
                      ? 'border-sky-300 bg-sky-50/30'
                      : 'border-slate-200 bg-white'
                  }`}
                />
>>>>>>> 8867beeadd7ed09ee5e9091c5a59a4a0ecc4c462
              </div>

              {patientDraft.nameCorrected && patientDraft.recognizedName && (
                <div className="flex items-center justify-between gap-2 flex-wrap px-2.5 py-1.5 rounded-lg bg-sky-50 border border-sky-200 text-xs text-sky-950">
                  <span>
                    Recognized <strong className="font-mono">“{patientDraft.recognizedName}”</strong> → Proposed{' '}
                    <strong>“{patientDraft.fullName}”</strong>
                  </span>
                  <button
                    type="button"
                    disabled={isSealing}
                    onClick={() =>
                      onUpdatePatientDraft?.(
                        {
                          fullName: patientDraft.recognizedName || '',
                          nameCorrected: false,
                          nameUncertain: false,
                          nameUncertaintyReason: null,
                          nameVerified: true,
                        },
                        'fullName'
                      )
                    }
                    className="text-[11px] font-semibold text-sky-800 hover:text-sky-950 underline"
                  >
                    Keep “{patientDraft.recognizedName}”
                  </button>
                </div>
              )}

              {patientDraft.nameWasSpelled && patientDraft.nameLetters.length > 0 && (
                <div className="flex items-center gap-1.5 flex-wrap pt-0.5">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500 mr-1">
                    Spelled letters:
                  </span>
                  {patientDraft.nameLetters.map((ch, idx) => (
                    <span
                      key={idx}
                      className="px-2 py-0.5 rounded-md bg-slate-100 border border-slate-300 font-mono text-xs font-bold text-slate-900"
                    >
                      {ch}
                    </span>
                  ))}
                </div>
              )}

              {patientDraft.identificationStatus === 'Unidentified' && !patientDraft.fullName.trim() ? (
                <p className="text-[11px] font-semibold text-slate-700 bg-slate-50 px-2.5 py-1.5 rounded-lg border border-slate-200">
                  Saving via existing Unidentified patient workflow — no guessed name will be stored.
                </p>
              ) : patientDraft.nameUncertain ? (
                <p className="text-xs font-semibold text-amber-950 bg-amber-50 px-2.5 py-2 rounded-xl border border-amber-300">
                  {patientDraft.nameUncertaintyReason ||
                    `Recognized name "${patientDraft.fullName.trim()}" is uncertain — edit the name field, tap Spell the Name, or mark Unidentified before saving.`}
                </p>
              ) : null}
            </div>

            {/* Structured Existing Patient Fields */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
              <div>
                <label
                  htmlFor="input-draft-patient-age"
                  className="block text-[10px] font-bold text-slate-600 uppercase mb-1"
                >
                  Age
                </label>
                <div className="flex gap-1">
                  <input
                    id="input-draft-patient-age"
                    type="number"
                    min="0"
                    max="120"
                    disabled={isSealing}
                    value={patientDraft.age ?? ''}
                    placeholder="—"
                    onChange={(e) => {
                      const raw = e.target.value;
                      onUpdatePatientDraft?.(
                        { age: raw === '' ? null : Number(raw) },
                        'age'
                      );
                    }}
                    className={`w-full min-h-[38px] px-2.5 py-1.5 rounded-xl border text-xs font-bold text-slate-900 bg-white ${
                      patientDraft.touchedFields.includes('age')
                        ? 'border-sky-300'
                        : 'border-slate-200'
                    }`}
                  />
                  <select
                    aria-label="Draft patient age unit"
                    disabled={isSealing}
                    value={patientDraft.ageUnit}
                    onChange={(e) =>
                      onUpdatePatientDraft?.(
                        { ageUnit: e.target.value === 'months' ? 'months' : 'years' },
                        'age'
                      )
                    }
                    className="min-h-[38px] px-1.5 rounded-xl border border-slate-200 text-xs font-semibold bg-white text-slate-800"
                  >
                    <option value="years">yrs</option>
                    <option value="months">mo</option>
                  </select>
                </div>
              </div>

              <div>
                <label
                  htmlFor="input-draft-patient-weight"
                  className="block text-[10px] font-bold text-slate-600 uppercase mb-1"
                >
                  Weight (kg)
                </label>
                <input
                  id="input-draft-patient-weight"
                  type="number"
                  min="0"
                  step="0.5"
                  max="500"
                  disabled={isSealing}
                  value={patientDraft.weightKg ?? ''}
                  placeholder="—"
                  onChange={(e) => {
                    const raw = e.target.value;
                    onUpdatePatientDraft?.(
                      { weightKg: raw === '' ? null : Number(raw) },
                      'weightKg'
                    );
                  }}
                  className={`w-full min-h-[38px] px-2.5 py-1.5 rounded-xl border text-xs font-bold text-slate-900 bg-white ${
                    patientDraft.touchedFields.includes('weightKg')
                      ? 'border-sky-300'
                      : 'border-slate-200'
                  }`}
                />
              </div>

              <div>
                <label
                  htmlFor="input-draft-patient-gender"
                  className="block text-[10px] font-bold text-slate-600 uppercase mb-1"
                >
                  Sex / Gender
                </label>
                <select
                  id="input-draft-patient-gender"
                  disabled={isSealing}
                  value={patientDraft.gender}
                  onChange={(e) =>
                    onUpdatePatientDraft?.(
                      {
                        gender: e.target.value as PatientClinicalProfile['identification']['gender'],
                      },
                      'gender'
                    )
                  }
                  className={`w-full min-h-[38px] px-2.5 py-1.5 rounded-xl border text-xs font-semibold text-slate-900 bg-white ${
                    patientDraft.touchedFields.includes('gender')
                      ? 'border-sky-300'
                      : 'border-slate-200'
                  }`}
                >
                  <option value="">Unchanged</option>
                  {GENDER_OPTIONS.map((g) => (
                    <option key={g} value={g}>
                      {g}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label
                  htmlFor="input-draft-patient-avpu"
                  className="block text-[10px] font-bold text-slate-600 uppercase mb-1"
                >
                  AVPU
                </label>
                <select
                  id="input-draft-patient-avpu"
                  disabled={isSealing}
                  value={
                    patientDraft.touchedFields.includes('consciousnessLevel')
                      ? patientDraft.consciousnessLevel
                      : ''
                  }
                  onChange={(e) => {
                    if (!e.target.value) return;
                    onUpdatePatientDraft?.(
                      {
                        consciousnessLevel: e.target
                          .value as PatientClinicalProfile['clinicalAssessment']['consciousnessLevel'],
                      },
                      'consciousnessLevel'
                    );
                  }}
                  className={`w-full min-h-[38px] px-2.5 py-1.5 rounded-xl border text-xs font-semibold text-slate-900 bg-white ${
                    patientDraft.touchedFields.includes('consciousnessLevel')
                      ? 'border-sky-300'
                      : 'border-slate-200'
                  }`}
                >
                  <option value="">Unchanged</option>
                  {AVPU_OPTIONS.map((a) => (
                    <option key={a} value={a}>
                      {a}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <div>
                <label
                  htmlFor="input-draft-patient-complaint"
                  className="block text-[10px] font-bold text-slate-600 uppercase mb-1"
                >
                  Chief Complaint
                </label>
                <input
                  id="input-draft-patient-complaint"
                  type="text"
                  disabled={isSealing}
                  value={patientDraft.chiefComplaint}
                  placeholder="Unchanged"
                  onChange={(e) =>
                    onUpdatePatientDraft?.({ chiefComplaint: e.target.value }, 'chiefComplaint')
                  }
                  className={`w-full min-h-[38px] px-2.5 py-1.5 rounded-xl border text-xs font-medium text-slate-900 bg-white ${
                    patientDraft.touchedFields.includes('chiefComplaint')
                      ? 'border-sky-300'
                      : 'border-slate-200'
                  }`}
                />
              </div>

              <div>
                <label
                  htmlFor="input-draft-patient-allergies"
                  className="block text-[10px] font-bold text-slate-600 uppercase mb-1"
                >
                  Known Allergies
                </label>
                <input
                  id="input-draft-patient-allergies"
                  type="text"
                  disabled={isSealing}
                  value={patientDraft.knownAllergies}
                  placeholder="Unchanged (Unknown stays Unknown)"
                  onChange={(e) =>
                    onUpdatePatientDraft?.({ knownAllergies: e.target.value }, 'knownAllergies')
                  }
                  className={`w-full min-h-[38px] px-2.5 py-1.5 rounded-xl border text-xs font-medium text-slate-900 bg-white ${
                    patientDraft.touchedFields.includes('knownAllergies')
                      ? 'border-sky-300'
                      : 'border-slate-200'
                  }`}
                />
              </div>
            </div>
          </div>
        )}

        {/* UNASSIGNED QUANTITIES MANUAL REVIEW BANNER */}
        {unresolvedQuantities.length > 0 && (
          <div
<<<<<<< HEAD
            id={
              hasCriticalSafetyWarning
                ? "high-risk-dose-banner"
                : "clinical-safety-banner"
            }
            className={`rounded-2xl p-3.5 sm:p-4 space-y-2.5 animate-in fade-in select-text border border-l-4 ${
              hasCriticalSafetyWarning
                ? "bg-red-50 border-red-400 border-l-red-600 shadow-sm"
                : "bg-rose-50/90 border-rose-200 border-l-rose-600"
            }`}
          >
            <div className="flex items-start gap-2.5">
              <ShieldAlert className="w-5 h-5 text-red-600 flex-shrink-0 mt-0.5" />
              <div className="flex-1">
                <h4 className="text-xs font-bold text-red-950 uppercase tracking-wide">
                  {hasCriticalSafetyWarning
                    ? "High-Risk Emergency Dose Warning"
                    : "Clinical Safety Alert"}
                </h4>
                <div className="space-y-1 mt-1 text-xs text-red-900">
                  {safetyWarnings.map((warn, i) => (
                    <p key={i} className="font-semibold select-text">
                      • {warn}
                    </p>
=======
            id="unassigned-quantities-banner"
            className={`rounded-2xl p-3.5 sm:p-4 space-y-2.5 bg-amber-50 border border-amber-300 border-l-4 border-l-amber-600 animate-in fade-in select-text transition-all ${
              activeReadbackField === 'unassignedQuantities' ? HIGHLIGHT_RING : ''
            }`}
          >
            <div className="flex items-start gap-2.5">
              <AlertTriangle className="w-5 h-5 text-amber-600 flex-shrink-0 mt-0.5" />
              <div className="flex-1 text-xs text-amber-950 space-y-2">
                <div>
                  <h4 className="font-bold uppercase tracking-wide">
                    Unassigned Quantity Detected — Manual Review Required
                  </h4>
                  <p className="text-amber-900 mt-0.5">
                    The amount below could not be safely linked to a medication or procedure. Assign it, add it as a new item, or dismiss it if unrelated before confirming.
                  </p>
                </div>

                <div className="space-y-2">
                  {unresolvedQuantities.map((q) => (
                    <div
                      key={q.id}
                      className="rounded-xl bg-white border border-amber-200 p-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2"
                    >
                      <div>
                        <span className="font-bold text-slate-900 text-sm">
                          {q.rawText} ({q.value} {q.unit})
                        </span>
                        <p className="text-[11px] text-amber-900">{q.reason}</p>
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5">
                        {items.map((it, idx) => (
                          <button
                            key={it.id}
                            type="button"
                            onClick={() => onAssignQuantityToItem?.(q.id, it.id)}
                            disabled={isSealing}
                            className="px-2.5 py-1.5 rounded-lg bg-sky-50 hover:bg-sky-100 text-sky-900 border border-sky-200 text-[11px] font-semibold min-h-[34px]"
                          >
                            Use for {items.length === 1 ? 'Draft' : `Item ${idx + 1}`}
                          </button>
                        ))}
                        {onPromoteUnassignedQuantity && (
                          <button
                            type="button"
                            onClick={() => onPromoteUnassignedQuantity(q.id)}
                            disabled={isSealing}
                            className="px-2.5 py-1.5 rounded-lg bg-teal-50 hover:bg-teal-100 text-teal-900 border border-teal-200 text-[11px] font-semibold min-h-[34px]"
                          >
                            New Entry
                          </button>
                        )}
                        {onDismissUnassignedQuantity && (
                          <button
                            type="button"
                            onClick={() => onDismissUnassignedQuantity(q.id)}
                            disabled={isSealing}
                            className="px-2.5 py-1.5 rounded-lg bg-slate-50 hover:bg-slate-100 text-slate-700 border border-slate-200 text-[11px] font-semibold min-h-[34px]"
                          >
                            Ignore / Not a Dose
                          </button>
                        )}
                      </div>
                    </div>
>>>>>>> 8867beeadd7ed09ee5e9091c5a59a4a0ecc4c462
                  ))}
                </div>
              </div>
            </div>
          </div>
        )}

        {/* INTERVENTION ITEM CARD(S) */}
        <div className="space-y-4">
          {items.map((item, idx) => {
            const matchesReadbackItem =
              activeReadbackItemId !== null && activeReadbackItemId !== undefined
                ? activeReadbackItemId === item.id
                : idx === 0;
            const activeFieldForItem =
              matchesReadbackItem &&
              activeReadbackField &&
              activeReadbackField !== 'transcript' &&
              activeReadbackField !== 'patientDetails' &&
              activeReadbackField !== 'unassignedQuantities'
                ? activeReadbackField
                : null;

            return (
              <InterventionItemFields
                key={item.id}
                item={item}
                index={idx}
                totalItems={items.length}
                isSingleItem={isSingleItem}
                activeFieldForItem={activeFieldForItem}
                isSealing={isSealing}
                onUpdate={(patch) => onUpdateItem(item.id, patch)}
                onToggleSafetyAcknowledge={(checked) =>
                  onToggleItemSafetyAcknowledge(item.id, checked)
                }
                onRemove={
                  !isSingleItem && onRemoveItem ? () => onRemoveItem(item.id) : undefined
                }
              />
            );
          })}
        </div>
      </div>

      {/* UNIFIED CONFIRMATION FOOTER */}
      <div className="bg-slate-50/90 px-4 sm:px-6 py-3.5 border-t border-slate-200/80 flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
        <div className="space-y-0.5">
          {!needsAttention && !hasUnacknowledgedWarning ? (
            <p className="text-xs font-bold text-emerald-800 flex items-center gap-1.5">
              <CheckCircle2 className="w-4 h-4 text-emerald-600" />
              <span>
                {!hasMedItems && hasPatientDraft
                  ? 'Ready to save patient details to Trauma Bay 1 chart.'
                  : items.length > 1
                  ? `Ready to log ${items.length} entries & send to Trauma Bay 1.`
                  : hasPatientDraft
                  ? 'Ready to save patient details, log entry & send to Trauma Bay 1.'
                  : 'Ready to log & send to Trauma Bay 1.'}
              </span>
            </p>
          ) : hasUnresolvedQuantities ? (
            <p className="text-xs font-bold text-amber-800">
              Resolve unassigned dose/quantity alert above before signing.
            </p>
          ) : hasUnacknowledgedWarning ? (
            <p className="text-xs font-bold text-rose-800">
              Acknowledge safety alert{items.length > 1 ? 's' : ''} above before signing.
            </p>
          ) : (
            <p className="text-xs font-bold text-amber-800">
              {items.length > 1
                ? 'Enter a medication or procedure name for every item above.'
                : 'Enter a medication or procedure name above.'}
            </p>
          )}
        </div>

        <button
          id="btn-confirm-medication"
          onClick={handleConfirmAndSend}
          disabled={!canConfirm}
          className={`min-h-[50px] px-6 py-3 rounded-2xl font-bold text-sm uppercase tracking-wider transition-all duration-200 flex items-center justify-center gap-2 w-full sm:w-auto ${
            canConfirm
              ? "bg-gradient-to-r from-teal-700 to-teal-600 hover:from-teal-600 hover:to-emerald-600 text-white shadow-lg shadow-teal-900/20 ring-4 ring-teal-500/15 cursor-pointer active:scale-[0.98]"
              : "bg-slate-200/80 text-slate-400 cursor-not-allowed border border-slate-300/70 shadow-none"
          }`}
        >
          <ShieldCheck className="w-5 h-5" />
<<<<<<< HEAD
          <span>{isSealing ? "Saving Entry..." : "Confirm & Log Entry"}</span>
=======
          <span>
            {isSealing
              ? !hasMedItems
                ? 'Saving Patient Details...'
                : items.length > 1
                ? 'Saving Entries...'
                : 'Saving Entry...'
              : !hasMedItems && hasPatientDraft
              ? 'Confirm & Save Patient Details'
              : items.length > 1
              ? `Confirm & Log ${items.length} Entries`
              : 'Confirm & Log Entry'}
          </span>
>>>>>>> 8867beeadd7ed09ee5e9091c5a59a4a0ecc4c462
          {canConfirm && <ArrowRight className="w-4 h-4" />}
        </button>
      </div>
    </section>
  );
};
