// src/codebook/codebook.test.ts
import { describe, it, expect } from "vitest";
import { encodeToEncryptedPacket } from "./encoder";
import { hydrateFromEncryptedPacket } from "./hydrator";

describe("F2R Clinical Codebook Round-Trip", () => {
  it("shrinks, encrypts (AES-256-GCM), decrypts, and hydrates back to FHIR R4", async () => {
    // 1. Simulated Paramedic Input (with 1 implied brand dose + 1 missing dose + Red Allergy)
    const sampleInput = {
      patientId: "P01",
      alertId: 91, // 91 = RED ALERT: Anaphylaxis / Drug Allergy
      medications: [
        { spokenDrugName: "Dolo 650", spokenRoute: "Oral" }, // Should map to Paracetamol 650 mg
        { spokenDrugName: "Ceftriaxone", spokenRoute: "IV" }, // Missing dose -> MUST flag VERIFY
      ],
      vitals: { spo2: 88, gcs: 13 },
    };

    // 2. Encode & Encrypt (Paramedic Side)
    const encoded = await encodeToEncryptedPacket(sampleInput);

    // 3. Decrypt & Hydrate (Hospital ER Side)
    const hydrated = await hydrateFromEncryptedPacket(encoded.encryptedBase64);

    // Print visual proof to terminal
    console.log("\n--- 1. COMPACT NUMERIC ARRAY ---");
    console.log(JSON.stringify(encoded.compactArray));

    console.log("\n--- 2. ENCRYPTED PAYLOAD (Over SMS / QR / Blip) ---");
    console.log(`Length: ${encoded.byteLength} bytes`);
    console.log(`Base64: ${encoded.encryptedBase64}`);

    console.log("\n--- 3. HYDRATED HOSPITAL ER OUTPUT ---");
    console.log("Alert:", hydrated.alert.label);
    console.log("Allergy Lock:", hydrated.allergyLockTriggered);
    console.log("Medications:", hydrated.medications);
    console.log("Vitals:", hydrated.vitals);

    // 4. Automated Assertions (Pass/Fail Checks)
    expect(encoded.byteLength).toBeLessThan(120);
    expect(hydrated.allergyLockTriggered).toBe(true);
    expect(hydrated.medications[0].genericName).toBe(
      "Paracetamol (Acetaminophen)",
    );
    expect(hydrated.medications[0].doseDisplay).toBe("650 mg");
    expect(hydrated.medications[1].doseDisplay).toBe("UNSPECIFIED — VERIFY");
    expect(hydrated.medications[1].needsVerify).toBe(true);
    expect(hydrated.fhirBundle.resourceType).toBe("Bundle");
  });
});
