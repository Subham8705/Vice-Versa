import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import type {
  ConfirmedRecord,
  PatientEncounter,
  UnifiedClinicalHandoverRecord,
} from './types';
import { formatInterventionDisplay, formatTimeHHMMSS } from './fhir';
import { sortRecordsByHLC } from './hlc';

export interface ImistAmboReportData {
  receivingUnit: string;
  emsUnit: string;
  patientLabel: string;
  patientId: string;
  encounterId: string;
  handoverDate: string;
  arrivalTime: string;
  identification: string;
  primaryComplaint: string;
  clinicalInformation: string;
  vitalObservations: string;
  allergiesAndHistory: string;
  otherDetails: string;
  interventions: Array<{
    time: string;
    intervention: string;
    dose: string;
    route: string;
    indication: string;
    crewNote: string;
    status: string;
  }>;
  paramedicConfirmedAt: string;
  reconciledCount: number;
  totalCount: number;
  edStatusLabel: string;
  edReconciledAt: string;
}

function formatDateTimeHuman(iso?: string): string {
  if (!iso) return 'Not Recorded';
  const d = new Date(iso);
  if (isNaN(d.getTime())) return 'Not Recorded';
  return `${d.toLocaleDateString([], { month: 'short', day: 'numeric', year: 'numeric' })} · ${d.toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  })}`;
}

function capitalizeText(value: string): string {
  const trimmed = value.trim();
  if (!trimmed) return '';
  return trimmed.charAt(0).toUpperCase() + trimmed.slice(1);
}

/**
 * Builds deterministic IMIST-AMBO clinical handover data strictly from captured records.
 * Explicitly marks uncaptured vitals, allergies, and medical history as "Not Recorded".
 */
export function buildImistAmboData(
  records: ConfirmedRecord[],
  patients: PatientEncounter[] = [],
  receivingUnit: string = 'Trauma Bay 1'
): ImistAmboReportData {
  const ordered = sortRecordsByHLC(records, 'asc');
  const primaryRecord = ordered[0];
  const latestRecord = ordered[ordered.length - 1];

  const matchedPatient =
    (primaryRecord?.patientId
      ? patients.find((p) => p.id === primaryRecord.patientId)
      : undefined) || patients[0];

  const patientId = primaryRecord?.patientId || matchedPatient?.id || 'PAT-001';
  const encounterId = primaryRecord?.encounterId || matchedPatient?.encounterId || `ENC-${patientId}`;
  const patientLabel = primaryRecord?.patientLabel || matchedPatient?.label || 'Patient 1';
  const emsUnit = primaryRecord?.unitInfo || matchedPatient?.unitInfo || 'MEDIC-04 · ALS Rescue';
  const bay = matchedPatient?.destination || receivingUnit;

  const uniqueReasons = Array.from(
    new Set(
      ordered
        .map((r) => capitalizeText(r.reason || ''))
        .filter((r) => r.length > 0)
    )
  );

  const otherNotesList = ordered
    .map((r) => r.additionalDetails?.trim())
    .filter((v): v is string => Boolean(v));

  const interventions = ordered.map((rec) => {
    const interventionName = formatInterventionDisplay(rec);
    const doseDisplay =
      rec.unit && rec.unit !== 'N/A' && rec.dose > 0 ? `${rec.dose} ${rec.unit}` : '—';
    const routeDisplay = rec.route && rec.route !== 'N/A' ? rec.route : '—';
    const indicationDisplay = rec.reason ? capitalizeText(rec.reason) : 'Not Recorded';
    const noteBase = rec.rawText?.trim() || 'Not Recorded';
    const crewNote = rec.additionalDetails?.trim()
      ? `${noteBase} (Note: ${rec.additionalDetails.trim()})`
      : noteBase;
    const reconciled = Boolean(rec.edReconciled ?? rec.isReconciled);

    return {
      time: formatTimeHHMMSS(rec.administeredAt),
      intervention: interventionName,
      dose: doseDisplay,
      route: routeDisplay,
      indication: indicationDisplay,
      crewNote,
      status: reconciled ? 'ED Reconciled' : 'Pending ED',
    };
  });

  const reconciledRecords = ordered.filter((r) => Boolean(r.edReconciled ?? r.isReconciled));
  const reconciledTimestamps = reconciledRecords
    .map((r) => r.reconciledAt)
    .filter((v): v is string => Boolean(v))
    .sort();
  const latestReconciledIso = reconciledTimestamps[reconciledTimestamps.length - 1];

  const now = new Date();
  const handoverDate = now.toLocaleDateString([], {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });
  const arrivalTime = now.toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit',
  });

  let edStatusLabel = 'Pending Receiving ED Reconciliation';
  if (ordered.length > 0 && reconciledRecords.length === ordered.length) {
    edStatusLabel = 'ED Reconciled (Complete)';
  } else if (reconciledRecords.length > 0) {
    edStatusLabel = `Partially ED Reconciled (${reconciledRecords.length}/${ordered.length})`;
  }

  return {
    receivingUnit: bay,
    emsUnit,
    patientLabel,
    patientId,
    encounterId,
    handoverDate,
    arrivalTime,
    identification: `${patientLabel} | Patient ID: ${patientId} | Encounter: ${encounterId} | Age/Sex: Not Recorded`,
    primaryComplaint: uniqueReasons.length > 0 ? uniqueReasons.join('; ') : 'Not Recorded',
    clinicalInformation:
      ordered.length > 0
        ? `${ordered.length} prehospital intervention(s) documented in chronological order`
        : 'Not Recorded',
    vitalObservations: 'Not Recorded (Vitals not captured on field log)',
    allergiesAndHistory: 'Allergies: Not Recorded | Regular Meds: Not Recorded | Past History: Not Recorded',
    otherDetails: otherNotesList.length > 0 ? otherNotesList.join('; ') : 'Not Recorded',
    interventions,
    paramedicConfirmedAt: latestRecord ? formatDateTimeHuman(latestRecord.capturedAt) : 'Not Recorded',
    reconciledCount: reconciledRecords.length,
    totalCount: ordered.length,
    edStatusLabel,
    edReconciledAt: latestReconciledIso ? formatDateTimeHuman(latestReconciledIso) : 'Pending ED Sign-Off',
  };
}

/**
 * Formats an IMIST-AMBO clinical handover note for hospital clipboard Copy actions.
 */
export function formatImistAmboHandoverText(
  records: ConfirmedRecord[],
  patients: PatientEncounter[] = [],
  receivingUnit: string = 'Trauma Bay 1'
): string {
  const data = buildImistAmboData(records, patients, receivingUnit);

  const interventionLines =
    data.interventions.length > 0
      ? data.interventions.map(
          (row, idx) =>
            `  ${idx + 1}. [${row.time}] ${row.intervention} | Dose: ${row.dose} | Route: ${row.route} | Indication: ${row.indication} | Status: ${row.status}\n     Crew Note: "${row.crewNote}"`
        )
      : ['  None recorded.'];

  return [
    `=== PREHOSPITAL ED HANDOVER SUMMARY (IMIST-AMBO) ===`,
    `Receiving Unit: ${data.receivingUnit} | EMS Unit: ${data.emsUnit}`,
    `Date & Time: ${data.handoverDate} ${data.arrivalTime}`,
    ``,
    `I - Identification: ${data.identification}`,
    `M - Primary Complaint / Mechanism: ${data.primaryComplaint}`,
    `I - Clinical Information: ${data.clinicalInformation}`,
    `S - Signs & Vitals: ${data.vitalObservations}`,
    `T - Treatment & Interventions:`,
    ...interventionLines,
    `A/M/B - Allergies, Meds, Background: ${data.allergiesAndHistory}`,
    `O - Other Details / Patient Response: ${data.otherDetails}`,
    ``,
    `--- Dual-Handover Sign-Off ---`,
    `Paramedic Confirmed: ${data.paramedicConfirmedAt}`,
    `Receiving ED Status: ${data.edStatusLabel} | Timestamp: ${data.edReconciledAt}`,
    `======================================================`,
  ].join('\n');
}

/**
 * Generates a clean white-background, 1-page printable A4 IMIST-AMBO PDF document offline.
 */
export function createImistAmboPdfDocument(
  records: ConfirmedRecord[],
  patients: PatientEncounter[] = [],
  receivingUnit: string = 'Trauma Bay 1'
): jsPDF {
  const data = buildImistAmboData(records, patients, receivingUnit);
  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
    compress: true,
  });

  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const marginX = 12;
  const contentWidth = pageWidth - marginX * 2;

  // Crisp pure white background for hospital print clarity
  doc.setFillColor(255, 255, 255);
  doc.rect(0, 0, pageWidth, pageHeight, 'F');

  // Top clinical accent bar
  doc.setFillColor(13, 148, 136); // Medical Teal
  doc.rect(marginX, 10, contentWidth, 1.5, 'F');

  // Header block
  doc.setTextColor(15, 23, 42);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(13);
  doc.text('PREHOSPITAL CLINICAL HANDOVER REPORT (IMIST-AMBO)', marginX, 17.5);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(71, 85, 105);
  doc.text(
    `Receiving Hospital Emergency Department Form  |  Responding Crew: ${data.emsUnit}`,
    marginX,
    22.5
  );

  // Header Meta Strip Box
  doc.setFillColor(248, 250, 252);
  doc.setDrawColor(203, 213, 225);
  doc.roundedRect(marginX, 25.5, contentWidth, 13, 1.5, 1.5, 'FD');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8);
  doc.setTextColor(15, 23, 42);
  doc.text(`Receiving Unit: ${data.receivingUnit}`, marginX + 3, 30.5);
  doc.text(`Patient ID: ${data.patientId} (${data.patientLabel})`, marginX + 66, 30.5);
  doc.text(`Encounter ID: ${data.encounterId}`, marginX + 130, 30.5);

  doc.setFont('helvetica', 'normal');
  doc.setTextColor(51, 65, 85);
  doc.text(`Handover Date: ${data.handoverDate}`, marginX + 3, 35.8);
  doc.text(`Arrival / Report Time: ${data.arrivalTime}`, marginX + 66, 35.8);
  doc.text(`Interventions Logged: ${data.totalCount}`, marginX + 130, 35.8);

  // IMIST-AMBO Patient & Clinical Summary Grid
  let cursorY = 42.5;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.setTextColor(13, 148, 136);
  doc.text('IMIST-AMBO CLINICAL SUMMARY', marginX, cursorY);
  cursorY += 2.5;

  const summaryRows = [
    ['I  Identification', data.identification],
    ['M  Primary Complaint', data.primaryComplaint],
    ['I  Clinical Information', data.clinicalInformation],
    ['S  Vital Signs / Obs', data.vitalObservations],
    ['A / M / B  History', data.allergiesAndHistory],
    ['O  Other Details', data.otherDetails],
  ];

  autoTable(doc, {
    startY: cursorY,
    margin: { left: marginX, right: marginX },
    theme: 'grid',
    showHead: 'never',
    body: summaryRows,
    styles: {
      fontSize: 8,
      cellPadding: { top: 2, right: 2.8, bottom: 2, left: 2.8 },
      textColor: [15, 23, 42],
      lineColor: [203, 213, 225],
      lineWidth: 0.2,
      fillColor: [255, 255, 255],
    },
    columnStyles: {
      0: {
        cellWidth: 44,
        fontStyle: 'bold',
        fillColor: [248, 250, 252],
        textColor: [30, 41, 59],
      },
      1: {
        cellWidth: contentWidth - 44,
      },
    },
  });

  const lastSummaryY =
    (doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? cursorY + 42;
  cursorY = lastSummaryY + 6;

  // T - Chronological Interventions Table
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.setTextColor(13, 148, 136);
  doc.text('T  PREHOSPITAL INTERVENTIONS & TREATMENT LOG', marginX, cursorY);
  cursorY += 2.5;

  const tableBody =
    data.interventions.length > 0
      ? data.interventions.map((item) => [
          item.time,
          item.intervention,
          item.dose,
          item.route,
          item.indication,
          item.crewNote,
          item.status,
        ])
      : [['—', 'No prehospital interventions logged', '—', '—', 'Not Recorded', 'Not Recorded', 'Pending']];

  autoTable(doc, {
    startY: cursorY,
    margin: { left: marginX, right: marginX, bottom: 38 },
    theme: 'grid',
    head: [['Time', 'Intervention', 'Dose', 'Route', 'Indication', 'Crew Note', 'Status']],
    body: tableBody,
    headStyles: {
      fillColor: [241, 245, 249],
      textColor: [15, 23, 42],
      fontStyle: 'bold',
      fontSize: 7.8,
      lineColor: [203, 213, 225],
      lineWidth: 0.25,
    },
    bodyStyles: {
      fontSize: 7.5,
      textColor: [30, 41, 59],
      cellPadding: { top: 2, right: 2, bottom: 2, left: 2 },
      lineColor: [203, 213, 225],
      lineWidth: 0.2,
      fillColor: [255, 255, 255],
    },
    alternateRowStyles: {
      fillColor: [248, 250, 252],
    },
    columnStyles: {
      0: { cellWidth: 16 },
      1: { cellWidth: 32, fontStyle: 'bold' },
      2: { cellWidth: 16 },
      3: { cellWidth: 18 },
      4: { cellWidth: 25 },
      5: { cellWidth: 55 },
      6: { cellWidth: 24, fontStyle: 'bold' },
    },
  });

  const afterTableY =
    (doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? cursorY + 30;

  // Dual-Handover Sign-Off Footer positioned cleanly on Page 1 when space permits
  const footerHeight = 25;
  let footerY = Math.max(afterTableY + 6, pageHeight - footerHeight - 12);
  if (afterTableY + footerHeight + 12 > pageHeight) {
    doc.addPage();
    doc.setFillColor(255, 255, 255);
    doc.rect(0, 0, pageWidth, pageHeight, 'F');
    footerY = 16;
  }

  const halfGap = 4;
  const boxW = (contentWidth - halfGap) / 2;

  // Left: Paramedic Sign-Off Box
  doc.setFillColor(248, 250, 252);
  doc.setDrawColor(203, 213, 225);
  doc.roundedRect(marginX, footerY, boxW, footerHeight, 1.5, 1.5, 'FD');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.2);
  doc.setTextColor(15, 23, 42);
  doc.text('EMS PARAMEDIC SIGN-OFF', marginX + 3, footerY + 5.5);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.6);
  doc.setTextColor(51, 65, 85);
  doc.text(`Unit: ${data.emsUnit}`, marginX + 3, footerY + 11);
  doc.text(`Confirmed At: ${data.paramedicConfirmedAt}`, marginX + 3, footerY + 16);
  doc.text(`Entries Verified: ${data.totalCount} intervention(s)`, marginX + 3, footerY + 21);

  // Right: Receiving ED Sign-Off Box
  const rightX = marginX + boxW + halfGap;
  doc.setFillColor(240, 253, 250);
  doc.setDrawColor(153, 246, 228);
  doc.roundedRect(rightX, footerY, boxW, footerHeight, 1.5, 1.5, 'FD');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.2);
  doc.setTextColor(15, 118, 110);
  doc.text('RECEIVING ED DUAL-HANDOVER SIGN-OFF', rightX + 3, footerY + 5.5);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.6);
  doc.setTextColor(30, 41, 59);
  doc.text(`Status: ${data.edStatusLabel}`, rightX + 3, footerY + 11);
  doc.text(`ED Reconciled At: ${data.edReconciledAt}`, rightX + 3, footerY + 16);
  doc.text(`Receiving Location: ${data.receivingUnit}`, rightX + 3, footerY + 21);

  // Subtle page footer line
  doc.setFontSize(7);
  doc.setTextColor(148, 163, 184);
  doc.text(
    `F2R Prehospital Handover Record  ·  Generated ${data.handoverDate} ${data.arrivalTime}`,
    marginX,
    pageHeight - 6
  );

  return doc;
}

/**
 * Generates and triggers an offline download of the 1-page printable IMIST-AMBO PDF.
 */
export function exportImistAmboPdf(
  records: ConfirmedRecord[],
  patients: PatientEncounter[] = [],
  receivingUnit: string = 'Trauma Bay 1'
): void {
  const doc = createImistAmboPdfDocument(records, patients, receivingUnit);
  const data = buildImistAmboData(records, patients, receivingUnit);
  const safePatient = data.patientId.replace(/[^a-zA-Z0-9_-]/g, '');
  const datePart = new Date().toISOString().slice(0, 10);
  doc.save(`F2R-IMIST-AMBO-Handover-${safePatient}-${datePart}.pdf`);
}

function formatDocDateTime(iso?: string | null): string {
  if (!iso || !iso.trim()) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso.trim();
  return d.toLocaleString([], {
    year: 'numeric',
    month: 'short',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
}

/**
 * Creates a clean official hospital-style A4 PDF document for a QR handover record,
 * containing strictly the fields present in the record (no fabricated values).
 */
export function createHandoverFormPdfDocument(
  handover: UnifiedClinicalHandoverRecord,
  tokenId?: string
): jsPDF {
  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
  });

  const p = handover.clinicalProfile;
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const marginX = 12;
  const contentWidth = pageWidth - marginX * 2;
  let y = 12;

  // Header
  doc.setFillColor(15, 23, 42);
  doc.rect(marginX, y, contentWidth, 16, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(13);
  doc.text('F2R · EMERGENCY PATIENT HANDOVER RECORD', marginX + 4, y + 6.8);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.8);
  const subParts = [
    `Patient ID: ${handover.patientId}`,
    `Encounter: ${handover.encounterId}`,
    tokenId ? `QR Token: ${tokenId}` : '',
  ].filter(Boolean);
  doc.text(subParts.join('  |  '), marginX + 4, y + 12.6);
  y += 20;

  const renderSection = (title: string, rows: Array<[string, string]>) => {
    const filtered = rows.filter(([, val]) => val && val.trim().length > 0);
    if (filtered.length === 0) return;

    if (y > pageHeight - 30) {
      doc.addPage();
      y = 12;
    }

    // Pair fields into 4-column rows across the full A4 printable width (186mm)
    const labelW = 34;
    const valueW = (contentWidth - labelW * 2) / 2;
    const pairedBody: Array<Array<{ content: string; colSpan?: number; styles?: Record<string, unknown> }>> = [];
    for (let i = 0; i < filtered.length; i += 2) {
      const [l1, v1] = filtered[i];
      const pair2 = filtered[i + 1];
      if (pair2) {
        pairedBody.push([
          { content: l1, styles: { fillColor: [248, 250, 252], fontStyle: 'bold', textColor: [71, 85, 105] } },
          { content: v1 },
          { content: pair2[0], styles: { fillColor: [248, 250, 252], fontStyle: 'bold', textColor: [71, 85, 105] } },
          { content: pair2[1] },
        ]);
      } else {
        pairedBody.push([
          { content: l1, styles: { fillColor: [248, 250, 252], fontStyle: 'bold', textColor: [71, 85, 105] } },
          { content: v1, colSpan: 3 },
        ]);
      }
    }

    autoTable(doc, {
      startY: y,
      tableWidth: contentWidth,
      head: [[{ content: title, colSpan: 4, styles: { fillColor: [241, 245, 249], textColor: [15, 23, 42], fontStyle: 'bold', fontSize: 9.5 } }]],
      body: pairedBody,
      theme: 'grid',
      margin: { left: marginX, right: marginX },
      rowPageBreak: 'avoid',
      showHead: 'everyPage',
      styles: {
        fontSize: 9.2,
        cellPadding: 2.6,
        textColor: [30, 41, 59],
        lineColor: [203, 213, 225],
        lineWidth: 0.25,
        overflow: 'linebreak',
      },
      columnStyles: {
        0: { cellWidth: labelW },
        1: { cellWidth: valueW },
        2: { cellWidth: labelW },
        3: { cellWidth: valueW },
      },
    });
    const finalY = (doc as jsPDF & { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY;
    y = (finalY ?? y + 24) + 4.5;
  };

  // A. PATIENT AND ENCOUNTER INFORMATION
  const agePart =
    p.identification.age !== null
      ? `${p.identification.age} ${p.identification.ageUnit}`
      : '';
  const sexPart =
    p.identification.gender && p.identification.gender !== 'Unknown'
      ? p.identification.gender
      : '';
  const ageSex = [agePart, sexPart].filter(Boolean).join(' / ');

  renderSection('A. PATIENT AND ENCOUNTER INFORMATION', [
    ['Patient ID', handover.patientId],
    ['Encounter ID', handover.encounterId],
    ['Patient Name', p.identification.fullName || ''],
    ['Age / Sex', ageSex],
    ['Date of Birth', p.identification.dateOfBirth || ''],
    ['Date & Time', formatDocDateTime(p.paramedicDetails.handoverTime || handover.submittedAt || handover.createdAt)],
    ['Referring Paramedic', p.paramedicDetails.paramedicId || ''],
    ['Ambulance / Unit ID', p.paramedicDetails.ambulanceId || ''],
  ]);

  // B. INCIDENT DETAILS
  const clinicalObs = [
    p.clinicalAssessment.injuryObservations,
    p.clinicalAssessment.symptoms,
    p.clinicalAssessment.paramedicAssessmentNotes,
  ]
    .map((s) => (s || '').trim())
    .filter(Boolean)
    .join('; ');

  renderSection('B. INCIDENT DETAILS', [
    ['Incident ID', handover.incidentId || p.emergency.incidentId || ''],
    ['Chief Complaint', p.emergency.chiefComplaint || ''],
    ['Injury / Illness Details', p.emergency.mechanismOfInjury || ''],
    ['Presenting Condition', p.emergency.emergencyType || ''],
    ['Incident Date / Time', formatDocDateTime(p.emergency.incidentDateTime)],
    ['Clinical Observations', clinicalObs],
  ]);

  // C. VITAL SIGNS AND ASSESSMENT
  const latestVitals = p.vitals[0];
  const vitalRows: Array<[string, string]> = [];
  if (latestVitals) {
    if (latestVitals.bloodPressureSystolic !== null || latestVitals.bloodPressureDiastolic !== null) {
      vitalRows.push([
        'Blood Pressure',
        `${latestVitals.bloodPressureSystolic ?? '--'}/${latestVitals.bloodPressureDiastolic ?? '--'} mmHg`,
      ]);
    }
    if (latestVitals.heartRate !== null) vitalRows.push(['Heart Rate', `${latestVitals.heartRate} bpm`]);
    if (latestVitals.respiratoryRate !== null) vitalRows.push(['Respiratory Rate', `${latestVitals.respiratoryRate} /min`]);
    if (latestVitals.spo2 !== null) vitalRows.push(['SpO2', `${latestVitals.spo2}%`]);
    if (latestVitals.temperature !== null) {
      vitalRows.push(['Temperature', `${latestVitals.temperature}°${latestVitals.temperatureUnit}`]);
    }
    if (latestVitals.gcs !== null) vitalRows.push(['GCS', `${latestVitals.gcs}/15`]);
  }
  if (p.clinicalAssessment.consciousnessLevel) {
    vitalRows.push(['Consciousness / AVPU', p.clinicalAssessment.consciousnessLevel]);
  }
  const airwayBreathingCirc = [
    p.clinicalAssessment.airwayCondition ? `Airway: ${p.clinicalAssessment.airwayCondition}` : '',
    p.clinicalAssessment.breathingCondition ? `Breathing: ${p.clinicalAssessment.breathingCondition}` : '',
    p.clinicalAssessment.circulation ? `Circulation: ${p.clinicalAssessment.circulation}` : '',
  ]
    .filter(Boolean)
    .join(' | ');
  if (airwayBreathingCirc) {
    vitalRows.push(['Primary Assessment (ABC)', airwayBreathingCirc]);
  }
  if (p.medicalHistory.knownAllergies) {
    vitalRows.push(['Known Allergies', p.medicalHistory.knownAllergies]);
  }
  if (p.medicalHistory.existingConditions) {
    vitalRows.push(['Existing Conditions', p.medicalHistory.existingConditions]);
  }
  renderSection('C. VITALS AND CLINICAL ASSESSMENT', vitalRows);

  // D. VERIFIED MEDICATIONS AND TREATMENTS
  const meds = handover.verifiedRecords.filter((r) => !r.isProcedure);
  const procs = handover.verifiedRecords.filter((r) => r.isProcedure);
  if (meds.length > 0 || p.paramedicDetails.additionalHandoverNotes) {
    if (y > pageHeight - 32) {
      doc.addPage();
      y = 12;
    }
    if (meds.length > 0) {
      const medBody = meds.map((m) => [
        m.drug,
        m.unit !== 'N/A' || m.dose !== 0 ? `${m.dose} ${m.unit !== 'N/A' ? m.unit : ''}`.trim() : 'Recorded',
        m.route !== 'N/A' ? m.route : '-',
        formatTimeHHMMSS(m.administeredAt),
      ]);
      autoTable(doc, {
        startY: y,
        tableWidth: contentWidth,
        head: [
          [{ content: 'D. VERIFIED MEDICATIONS AND TREATMENTS', colSpan: 4, styles: { fillColor: [241, 245, 249], textColor: [15, 23, 42], fontStyle: 'bold', fontSize: 9.5 } }],
          ['Medication / Treatment', 'Dose / Strength', 'Route', 'Time'],
        ],
        body: medBody,
        theme: 'grid',
        margin: { left: marginX, right: marginX },
        rowPageBreak: 'avoid',
        showHead: 'everyPage',
        styles: {
          fontSize: 9,
          cellPadding: 2.5,
          textColor: [30, 41, 59],
          lineColor: [203, 213, 225],
          lineWidth: 0.25,
          overflow: 'linebreak',
        },
        columnStyles: {
          0: { cellWidth: 74, fontStyle: 'bold' },
          1: { cellWidth: 42 },
          2: { cellWidth: 36 },
          3: { cellWidth: contentWidth - 152 },
        },
        headStyles: {
          fillColor: [248, 250, 252],
          textColor: [51, 65, 85],
          fontStyle: 'bold',
        },
      });
      const finalY = (doc as jsPDF & { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY;
      y = (finalY ?? y + 24) + 4.5;
    }

    if (p.paramedicDetails.additionalHandoverNotes) {
      renderSection('D. TREATMENT NOTES', [
        ['Treatment / Handover Notes', p.paramedicDetails.additionalHandoverNotes],
      ]);
    }
  }

  // E. PROCEDURES
  if (procs.length > 0) {
    if (y > pageHeight - 32) {
      doc.addPage();
      y = 12;
    }
    const procBody = procs.map((pr) => [
      pr.procedureName || pr.drug,
      pr.verifiedByParamedic ? 'Verified' : 'Recorded',
      formatTimeHHMMSS(pr.administeredAt),
    ]);
    autoTable(doc, {
      startY: y,
      tableWidth: contentWidth,
      head: [
        [{ content: 'E. PROCEDURES', colSpan: 3, styles: { fillColor: [241, 245, 249], textColor: [15, 23, 42], fontStyle: 'bold', fontSize: 9.5 } }],
        ['Procedure Performed', 'Verification', 'Time'],
      ],
      body: procBody,
      theme: 'grid',
      margin: { left: marginX, right: marginX },
      rowPageBreak: 'avoid',
      showHead: 'everyPage',
      styles: {
        fontSize: 9,
        cellPadding: 2.5,
        textColor: [30, 41, 59],
        lineColor: [203, 213, 225],
        lineWidth: 0.25,
        overflow: 'linebreak',
      },
      columnStyles: {
        0: { cellWidth: 112, fontStyle: 'bold' },
        1: { cellWidth: 40 },
        2: { cellWidth: contentWidth - 152 },
      },
      headStyles: {
        fillColor: [248, 250, 252],
        textColor: [51, 65, 85],
        fontStyle: 'bold',
      },
    });
    const finalY = (doc as jsPDF & { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY;
    y = (finalY ?? y + 24) + 4.5;
  }

  // F. HANDOVER AND ACCEPTANCE INFORMATION
  renderSection('F. HANDOVER AND ACCEPTANCE INFORMATION', [
    ['Handover Date & Time', formatDocDateTime(p.paramedicDetails.handoverTime || handover.submittedAt || handover.updatedAt)],
    ['Receiving Hospital / Dept', p.paramedicDetails.hospitalDestination || ''],
    ['Handover Status', handover.status],
    ['Paramedic Verification', p.verifiedByParamedic ? 'Verified by Paramedic' : 'Pending Verification'],
    [
      'ED Acceptance & Reconciliation',
      handover.edReconciled
        ? `Accepted & Reconciled${handover.reconciledBy ? ` (${handover.reconciledBy})` : ''}`
        : 'Pending ED Acceptance',
    ],
  ]);

  doc.setFontSize(7);
  doc.setTextColor(148, 163, 184);
  doc.text(
    `F2R Official Clinical Handover Form  ·  ${handover.patientId} (${handover.encounterId})`,
    marginX,
    pageHeight - 6
  );

  return doc;
}

export function exportHandoverFormPdf(
  handover: UnifiedClinicalHandoverRecord,
  tokenId?: string
): void {
  const doc = createHandoverFormPdfDocument(handover, tokenId);
  const safePatient = handover.patientId.replace(/[^a-zA-Z0-9_-]/g, '');
  const safeEnc = handover.encounterId.replace(/[^a-zA-Z0-9_-]/g, '');
  doc.save(`F2R-Handover-${safePatient}-${safeEnc}.pdf`);
}
