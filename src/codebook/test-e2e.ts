import { encodeToEncryptedPacket } from "./encoder";
import { hydrateFromEncryptedPacket } from "./hydrator";

async function runLiveTest() {
  console.log("=== 1. PARAMEDIC INPUT (SPOKEN INDIAN BRANDS) ===");
  const input = {
    patientId: "P01",
    alertId: 91, // Red Allergy Alert
    medications: [
      { spokenDrugName: "Dolo 650", spokenRoute: "PO" },
      {
        spokenDrugName: "Amoxicillin",
        doseValue: 500,
        spokenUnit: "mg",
        spokenRoute: "IV",
      },
      {
        spokenDrugName: "NewTrialDrugX",
        doseValue: 100,
        spokenUnit: "mg",
        spokenRoute: "IV",
      },
    ],

    vitals: { spo2: 96, hr: 104, sbp: 118, dbp: 76, gcs: 15 },
  };

  console.log("=== 2. ENCODE & ENCRYPT ===");
  const packet = await encodeToEncryptedPacket(input);
  console.log("Compact Array:", JSON.stringify(packet.compactArray));
  console.log("Encrypted Size:", packet.byteLength, "bytes");
  console.log("Safety Warnings:", packet.safetyWarnings);

  console.log("\n=== 3. DECRYPT & HYDRATE (ER HOSPITAL SIDE) ===");
  const hydrated = await hydrateFromEncryptedPacket(packet.encryptedBase64);
  console.log("Patient ID:", hydrated.patientId);
  console.log(
    "Alert:",
    hydrated.alert.label,
    "| Allergy Lock:",
    hydrated.allergyLockTriggered,
  );
  console.log("Hydrated Indian Medications:");
  console.table(hydrated.medications);
  console.log(
    "FHIR Bundle Sample:",
    JSON.stringify(hydrated.fhirBundle, null, 2),
  );
}

runLiveTest().catch(console.error);
