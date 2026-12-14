import { describe, it, expect } from 'vitest';
import { extractNote } from '../extract';
import { extractMedicationNER, mergeGlinerSpans } from '../ner';
import { checkSafety } from '../safety';
import { buildFHIRMedicationAdministration, formatInterventionDisplay, formatRunSheetSummary } from '../fhir';
import { buildImistAmboData } from '../handoverReport';
import { matchIndianDrugDictionary } from '../../data/indianDrugDictionary';
import type { ConfirmedRecord } from '../types';

describe('Indian Brand Normaliser & Zero-Assumption Safety Layer', () => {
  const refTime = new Date('2026-12-14T11:00:00.000Z');

  it('Maps high-frequency Indian brands & EMS shorthand accurately to generic molecules', () => {
    const cases: Array<[string, string, string | undefined]> = [
      ['gave Combiflam', 'Ibuprofen + Paracetamol', 'Combiflam'],
      ['gave Voveran IM', 'Diclofenac', 'Voveran'],
      ['gave Tramazac IV', 'Tramadol', 'Tramazac'],
      ['gave Disprin oral', 'Aspirin', 'Disprin'],
      ['gave Sorbitrate 5 sublingual', 'Isosorbide Dinitrate', 'Sorbitrate 5'],
      ['gave Clopilet', 'Clopidogrel', 'Clopilet'],
      ['gave Lasix 40 mg IV', 'Furosemide', 'Lasix'],
      ['gave Cordarone 150 mg IV', 'Amiodarone', 'Cordarone'],
      ['gave Adrenaline 1 mg IV push', 'Epinephrine', 'Adrenaline'],
      ['gave Avil IM', 'Pheniramine', 'Avil'],
      ['gave Decdan 8 mg IV', 'Dexamethasone', 'Decdan'],
      ['gave Efcorlin 100 mg IV', 'Hydrocortisone', 'Efcorlin'],
      ['gave Deriphyllin IV', 'Etofylline + Theophylline', 'Deriphyllin'],
      ['gave Asthalin nebulised', 'Salbutamol', 'Asthalin'],
      ['gave Duolin neb', 'Ipratropium + Salbutamol', 'Duolin'],
      ['gave Mezolam 2 mg IV', 'Midazolam', 'Mezolam'],
      ['gave Levipil 500 mg IV', 'Levetiracetam', 'Levipil'],
      ['gave Epsolin 100 mg IV', 'Phenytoin', 'Epsolin'],
      ['gave Gardenal IM', 'Phenobarbitone', 'Gardenal'],
      ['gave Emeset 4 mg IV', 'Ondansetron', 'Emeset'],
      ['gave Perinorm 10 mg IV', 'Metoclopramide', 'Perinorm'],
      ['gave Buscopan 20 mg IV', 'Hyoscine Butylbromide', 'Buscopan'],
      ['gave Monocef 1 g IV', 'Ceftriaxone', 'Monocef'],
      ['gave Taxim 1 g IV', 'Cefotaxime', 'Taxim'],
      ['gave Metrogyl 500 mg IV', 'Metronidazole', 'Metrogyl'],
      ['gave Tranexa 1 g IV', 'Tranexamic Acid', 'Tranexa'],
      ['gave NS 500 ml IV', '0.9% Sodium Chloride', 'NS'],
      ['gave RL 500 ml IV', "Ringer's Lactate", 'RL'],
      ['gave DNS 500 ml IV', 'Dextrose Normal Saline', 'DNS'],
      ['gave D50 50 ml IV', 'Dextrose 50%', 'D50'],
      ['gave Electral oral', 'Oral Rehydration Salts', 'Electral'],
    ];

    for (const [text, expectedGeneric, expectedBrand] of cases) {
      const res = extractNote(text, refTime);
      expect(res.drug).toBe(expectedGeneric);
      expect(res.brandSpoken).toBe(expectedBrand);
      expect(res.drugCode).toBeTruthy();
    }
  });

  it('Handles offline fuzzy speech-to-text typos without false-matching common words like pain', () => {
    const fuzzy1 = extractNote('gave dollow 650 for fever', refTime);
    expect(fuzzy1.drug).toBe('Paracetamol');
    expect(fuzzy1.brandSpoken).toBe('Dolo 650');
    expect(fuzzy1.dose).toBe(650);
    expect(fuzzy1.unit).toBe('mg');
    expect(fuzzy1.doseFromBrand).toBe(true);

    const fuzzy2 = extractNote('gave eco sprint 75 for chest pain', refTime);
    expect(fuzzy2.drug).toBe('Aspirin');
    expect(fuzzy2.brandSpoken).toBe('Ecosprin 75');
    expect(fuzzy2.dose).toBe(75);
    expect(fuzzy2.unit).toBe('mg');
    expect(fuzzy2.doseFromBrand).toBe(true);

    const fuzzy3 = extractNote('gave pan forty IV', refTime);
    expect(fuzzy3.drug).toBe('Pantoprazole');
    expect(fuzzy3.brandSpoken).toBe('Pan 40');
    expect(fuzzy3.dose).toBe(40);
    expect(fuzzy3.unit).toBe('mg');
    expect(fuzzy3.route).toBe('IV');
    expect(fuzzy3.doseFromBrand).toBe(true);

    // Ensure "pain" never false-matches Pan / Pantoprazole
    expect(matchIndianDrugDictionary('patient has severe pain')).toBeNull();
  });

  it('Enforces zero-assumption rules: never assumes dose for Crocin/Paracetamol and never assumes Route', async () => {
    const pcm = await extractMedicationNER('gave paracetamol', refTime);
    expect(pcm.drug).toBe('Paracetamol');
    expect(pcm.dose).toBeNull();
    expect(pcm.unit).toBeNull();
    expect(pcm.route).toBeNull();
    expect(pcm.doseFromBrand).toBe(false);

    const crocin = await extractMedicationNER('gave Crocin', refTime);
    expect(crocin.drug).toBe('Paracetamol');
    expect(crocin.brandSpoken).toBe('Crocin');
    expect(crocin.dose).toBeNull();
    expect(crocin.unit).toBeNull();
    expect(crocin.route).toBeNull();
    expect(crocin.doseFromBrand).toBe(false);

    const ns500 = await extractMedicationNER('gave NS 500 ml IV', refTime);
    expect(ns500.drug).toBe('0.9% Sodium Chloride');
    expect(ns500.brandSpoken).toBe('NS');
    expect(ns500.dose).toBe(500);
    expect(ns500.unit).toBe('ml');
    expect(ns500.route).toBe('IV');
    expect(ns500.doseFromBrand).toBe(false);

    const aug625 = await extractMedicationNER('gave Augmentin 625', refTime);
    expect(aug625.drug).toBe('Amoxicillin + Clavulanic Acid');
    expect(aug625.brandSpoken).toBe('Augmentin 625');
    expect(aug625.dose).toBe(625);
    expect(aug625.unit).toBe('mg');
    expect(aug625.doseFromBrand).toBe(true);
    expect(aug625.route).toBeNull();
  });

  it('Quarantines allergies and negated drugs into Other Details instead of logging them as given', async () => {
    const allergy = await extractMedicationNER('patient is allergic to Augmentin', refTime);
    expect(allergy.drug).toBeNull();
    expect(allergy.isProcedure).toBe(false);
    expect(allergy.procedureName).toBeNull();
    expect(allergy.negatedAlerts?.length).toBeGreaterThan(0);
    expect(allergy.additionalDetails).toContain('Augmentin');

    const denied = await extractMedicationNER('denied taking Ecosprin', refTime);
    expect(denied.drug).toBeNull();
    expect(denied.isProcedure).toBe(false);
    expect(denied.negatedAlerts?.length).toBeGreaterThan(0);
    expect(denied.additionalDetails).toContain('Ecosprin');

    // Mixed note: allergic to Augmentin + administered Monocef 1 g IV
    const mixed = await extractMedicationNER('patient is allergic to Augmentin, gave Monocef 1 g IV', refTime);
    expect(mixed.drug).toBe('Ceftriaxone');
    expect(mixed.brandSpoken).toBe('Monocef');
    expect(mixed.dose).toBe(1);
    expect(mixed.unit).toBe('g');
    expect(mixed.route).toBe('IV');
    expect(mixed.negatedAlerts?.[0]).toContain('Augmentin');
    expect(mixed.additionalDetails).toContain('Allergy Alert');

    // Verify GLiNER span merger also protects negated-only notes
    const glinerGuarded = mergeGlinerSpans(
      'patient is allergic to Augmentin',
      [{ spanText: 'Augmentin', start: 23, end: 32, label: 'medication', score: 0.95 }],
      extractNote('patient is allergic to Augmentin', refTime)
    );
    expect(glinerGuarded.drug).toBeNull();
    expect(glinerGuarded.isProcedure).toBe(false);
  });

  it('Triggers High-Risk Emergency Dose alerts when doses exceed critical bounds', () => {
    const epiHigh = checkSafety('Epinephrine', 6, 'mg', []);
    expect(epiHigh.isWarning).toBe(true);
    expect(epiHigh.warnings.some((w) => w.includes('CRITICAL HIGH-RISK DOSE'))).toBe(true);

    const atropineHigh = checkSafety('Atropine', 6, 'mg', []);
    expect(atropineHigh.isWarning).toBe(true);
    expect(atropineHigh.warnings.some((w) => w.includes('CRITICAL HIGH-RISK DOSE'))).toBe(true);

    const midazHigh = checkSafety('Midazolam', 25, 'mg', []);
    expect(midazHigh.isWarning).toBe(true);
    expect(midazHigh.warnings.some((w) => w.includes('CRITICAL HIGH-RISK DOSE'))).toBe(true);

    const doloBrandHigh = checkSafety('Dolo 650', 5000, 'mg', []);
    expect(doloBrandHigh.isWarning).toBe(true);
    expect(doloBrandHigh.warnings.some((w) => w.includes('CRITICAL HIGH-RISK DOSE'))).toBe(true);
  });

  it('Displays Generic (Brand) cleanly across UI helpers, Run-Sheet, IMIST-AMBO PDF data, and FHIR R4', () => {
    const rec: ConfirmedRecord = {
      id: 'rec-dolo-1',
      eventId: 'evt-dolo-1',
      hlcTimestamp: '1797244000000:0001:MEDIC-04',
      patientId: 'PAT-001',
      encounterId: 'ENC-20261214-001',
      patientLabel: 'Patient 1',
      drug: 'Paracetamol',
      brandSpoken: 'Dolo 650',
      drugCode: '387517004',
      dose: 650,
      unit: 'mg',
      route: 'oral',
      reason: 'pain',
      administeredAt: '2026-12-14T11:00:00.000Z',
      capturedAt: '2026-12-14T11:00:05.000Z',
      rawText: 'Gave Dolo 650 oral for pain',
      previousHash: '0'.repeat(64),
      hash: 'h1',
      timestamp: 1797244000000,
      safetyWarnings: [],
      safetyAcknowledged: false,
      syncStatus: 'PENDING',
      edReconciled: false,
      isReconciled: false,
    };

    expect(formatInterventionDisplay(rec)).toBe('Paracetamol (Dolo 650)');
    expect(formatRunSheetSummary([rec])).toContain('Paracetamol (Dolo 650) 650 mg via oral');

    const pdfData = buildImistAmboData([rec]);
    expect(pdfData.interventions[0].intervention).toBe('Paracetamol (Dolo 650)');

    const fhir = buildFHIRMedicationAdministration(rec);
    expect(fhir.medicationCodeableConcept.text).toBe('Paracetamol (Dolo 650)');
    expect(fhir.medicationCodeableConcept.coding[0]).toEqual({
      system: 'http://snomed.info/sct',
      code: '387517004',
      display: 'Paracetamol',
    });
  });
});
