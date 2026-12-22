# Field-to-Record (F2R) — Offline-First Clinical Documentation & Verifiable Emergency Handover System

[![React 19](https://img.shields.io/badge/React-19.3-61DAFB?logo=react&logoColor=000)](https://react.dev/)
[![TypeScript](https://img.shields.io/badge/TypeScript-6.0-3178C6?logo=typescript&logoColor=fff)](https://www.typescriptlang.org/)
[![Vite](https://img.shields.io/badge/Vite-8.3-646CFF?logo=vite&logoColor=fff)](https://vite.dev/)
[![Offline-First PWA](https://img.shields.io/badge/PWA-Offline--First-5A0FC8?logo=pwa&logoColor=fff)](https://developer.mozilla.org/en-US/docs/Web/Progressive_web_apps)
[![ONNX Runtime / WASM](https://img.shields.io/badge/AI-ONNX%20Runtime%20%2F%20WASM-005CED)](https://onnxruntime.ai/)
[![HL7 FHIR R4 / ABDM](https://img.shields.io/badge/Standard-HL7%20FHIR%20R4%20%2F%20ABDM-E31837)](https://hl7.org/fhir/R4/)
[![AES-256-GCM](https://img.shields.io/badge/Security-AES--256--GCM-0F766E)](https://developer.mozilla.org/en-US/docs/Web/API/SubtleCrypto)
[![Firebase Auth](https://img.shields.io/badge/Auth-Firebase%20Auth-FFCA28?logo=firebase&logoColor=000)](https://firebase.google.com/docs/auth)

**Live Demo:** https://vice-versa.pages.dev/  
**Event:** Virtusa Jatayu Season-6  
**Team Vice Versa:** Penumetcha Rishika · Sivapuram Laxmi Sahya · Venkata Yashaswini CH · Jayadeep Varma · Sriram Raj P

> Inside moving ambulances, paramedics battle **85 dB sirens, gloved hands, and rural cellular dead zones**—conditions linked to a **34.7% pediatric EMS dosing deviation (≥20%)** and only **34% ED verbal handover recall**. **Field-to-Record (F2R)** turns noisy bedside speech into structured, safety-checked, ABDM-ready clinical records and transfers them to the Hospital ED over a 3-channel zero-failure handover ladder using **100% on-device AI, ₹0 cloud AI fees, and ₹0 new hospital hardware**.

---

## 2-Minute Evaluator Walkthrough (How to Test Live Right Now)

You can test the full Paramedic → Hospital ED pipeline immediately on the deployed app (**https://vice-versa.pages.dev/**) or locally (`npm run dev`):

1. **Sign In (Zero-Setup Demo Available)**
   - Authenticate via **Google** or **Email & Password** (Firebase Auth), **OR** click **Demo Login** (`Demo Paramedic` / `Demo ED Physician`) for instant offline-ready testing with zero account setup.

2. **Paramedic View (3-Step Daylight Workflow)**
   - **Step 1 — Patient Details (+ Optional Vitals):** Enter or dictate demographics, allergies, chief complaint, and optional vitals.
   - **Step 2 — Clinical Documentation:** Say **`"Hey Meddy"`** (hands-free wake-word), tap the mic, or type a clinical note. On-device **MedASR + GLiNER + NRCeS Codebook** extract structured drugs, doses, routes, and vitals, trigger readback with field highlighting, and require mandatory **Closed-Loop Confirmation** before saving.
   - **Step 3 — Unified 3-Channel Patient Handover Hub:** Prepare and dispatch the encrypted handover record.

3. **Test All 3 Handover Channels → Hospital ED View (3-Zone Dark Monitor)**
   - **Channel 1 — Encrypted Network Sync:** Inspect the ~196-byte `AES-256-GCM` ciphertext in the Paramedic View, then click **Decrypt & Load Record** in the Hospital ED View.
   - **Channel 2 — Acoustic / VHF Radio Simulation:** Click **Start Listening** inside the ED's *Acoustic Radio Receiver (RX Only)* panel, then click **Transmit via VHF Radio** in the Paramedic View to transfer the payload live over speaker-to-mic sound waves (`ggwave-js`).
   - **Channel 3 — Encrypted Offline QR:** Generate or download the privacy-locked Patient QR (scans as unreadable ciphertext on random phone cameras). In the ED View, decrypt it locally via **Scan with Camera** or **Upload QR Image**.

4. **Reconcile & Export**
   - Click **Accept & Reconcile** on the unified patient handover card in the ED monitor.
   - Export **Handover Report (IMIST-AMBO PDF)**, **HL7 FHIR R4 / ABDM Bundle**, or **Copy Summary**.

---

## System Architecture

```mermaid
flowchart TD
    A["Paramedic Input\n('Hey Meddy' / Mic / Text)"] --> B["DeepFilterNet3 AudioWorklet\n+ MedASR (INT8 ONNX, sherpa-onnx WASM)"]
    B --> C["GLiNER INT8 Web Worker\n+ 10,429 NRCeS CDCI Codebook\n+ 91 NFI Safety Rules"]
    C --> D["Closed-Loop Human Confirmation\n(Readback + Highlighting + Allergy Lock)"]
    D --> E["IndexedDB (Dexie.js)\nf2r-paramedic-db + f2r_nrces_db\nHLC + captureGroupId"]
    E --> F1["Channel 1: Encrypted Network Sync\n(~196 B AES-256-GCM Codebook Payload)"]
    E --> F2["Channel 2: Acoustic / VHF Simulation\n(ggwave-js Live Audio Wave Transfer)"]
    E --> F3["Channel 3: Encrypted Offline QR\n(DEFLATE + AES-256-GCM)"]
    F1 --> G["Hospital ED Hydrator\n(Decrypt & Load / RX Listen / Scan or Upload QR)"]
    F2 --> G
    F3 --> G
    G --> H["Accept & Reconcile\n+ IMIST-AMBO PDF / HL7 FHIR R4 Bundle"]
```

---

## Core Engineering Highlights

| Pillar | What Is Built |
| :--- | :--- |
| **Hands-Free Voice & Noise Pipeline** | `"Hey Meddy"` keyword spotting (`@sherpaw/kws`), on-device **MedASR (INT8 ONNX WASM)** in a Web Worker (~158 MB hash-checked offline cache), **DeepFilterNet3** neural denoising (`AudioWorklet` with raw-mic fallback), local readback with field highlighting, spoken commands (`Confirm entry`, `Cancel entry`, `Repeat details`), single-pass patient + multi-intervention parsing, and atomic `captureGroupId` batching. |
| **Core Clinical Codebook & Indian Standard Compliance** | **10,429** NRCeS `GenericMaster` Indian generic formulations + **5.96 MB** pre-compiled `BrandMaster` index (`public/data/brandIndex.json`) seeded once into IndexedDB (`f2r_nrces_db`) for zero bundle bloat. Uses a 3-Tier Drug Resolution Funnel (e.g., *Dolo 650* → Paracetamol 650 mg) plus **Escape ID `0`** (`MANUAL ENTRY` + `needsVerify`), mapping cleanly to ABDM `ndhm-drug-code` and `LOINC` vitals. |
| **Clinical Safety & Zero-Assumption Guardrails** | Never auto-saves unconfirmed AI output; leaves unstated dose/route blank (`Not Recorded`); enforces **91 verified National Formulary of India (NFI) dose-safety rules** requiring explicit clinician acknowledgement (not bypassable by voice); triggers **Allergy Lock** (`allergyLockTriggered`) on detected conflicts. |
| **Tamper-Evident Security & Offline Persistence** | Firebase Auth (`browserLocalPersistence`) with offline Demo fail-safe; positional tuple packing (~196 B) encrypted with **AES-256-GCM** (12-byte random IV + 16-byte GCM authentication tag); privacy-locked Encrypted QR; Dexie.js IndexedDB with **Hybrid Logical Clocks (HLC)** and deterministic `eventId` deduplication. |

---

## The 3-Channel Zero-Failure Handover Ladder

| Channel | Connectivity Scenario | How It Works | Status |
| :--- | :--- | :--- | :--- |
| **1. Encrypted Network Sync (Clinical Codebook)** | En route, weak 2G or 4G | Packs record into ~196 B codebook tuples sealed with `AES-256-GCM`; ED clicks **Decrypt & Load Record** to hydrate into full clinical + FHIR R4 views. | `Implemented` |
| **2. Acoustic / VHF Radio Simulation** | En route, 0% cellular dead zones | Live speaker-to-mic `ggwave-js` audio wave transfer from Paramedic TX to ED *Acoustic Radio Receiver (RX Only)*; physical ambulance Bell 202 AFSK / Direwolf bridge planned for Phase-2. | `Implemented (Acoustic Simulation) / Phase-2 (VHF Bridge)` |
| **3. Encrypted Offline QR** | At ED arrival, 100% Airplane Mode / concrete basements | `pako` DEFLATE + `AES-256-GCM` QR code (unreadable ciphertext on random phone cameras); decoded locally in ED via camera scan or image upload. | `Implemented` |

---

## Mentor Requirements & Evaluation Readiness Matrix

| Requirement | How F2R Addresses It |
| :--- | :--- |
| **Lightweight Edge / Mobile App** | React 19 + TypeScript + Vite offline-first PWA with Workbox runtime caching and Capacitor `.apk`-ready architecture. |
| **Harsh-Noise Voice Capture** | `"Hey Meddy"` wake-word + DeepFilterNet3 `AudioWorklet` denoising + on-device MedASR INT8 WASM inference. |
| **Zero-Assumption Records & Indian Brands** | Blank-by-default unstated fields (`Not Recorded`), closed-loop confirmation, 10,429 NRCeS generics, `BrandMaster` index, Escape ID `0`, and 91 NFI dose-safety rules. |
| **Industrial-Grade Security & Encryption** | Firebase Auth, `AES-256-GCM` (12-byte IV + 16-byte auth tag), privacy-locked Encrypted QR, HLC ordering, and deterministic `eventId` deduplication. |
| **Historical Meds & Continuity** | Explicit `Not Recorded` baseline for unavailable history today; ABDM/ABHA hospital history pull mapped for Phase-2. |
| **₹0-Hardware Hospital Handover** | Runs in any standard desktop/mobile browser—no proprietary receivers, dongles, or cloud AI subscriptions. |

**Evaluation Alignment:** Built for high **Novelty** (3-channel zero-failure handover ladder + on-device Indian clinical codebook), **Functionality** (end-to-end live voice → safety check → 3-channel transfer → FHIR R4/PDF), **Feasibility** (runs in standard browsers with offline caching), **Scalability** (stateless client-side AI with zero per-call API cost), and **Viability** (designed for GVK EMRI / 108 ambulance fleets at **₹0 recurring cloud AI cost**).

---

## Repository Structure

```text
Vice Versa/
├── public/
│   ├── data/brandIndex.json          # Pre-compiled NRCeS BrandMaster lookup index (5.96 MB)
│   ├── favicon.svg
│   ├── pwa-192x192.png
│   ├── pwa-512x512.png
│   └── pwa-icon.svg
├── src/
│   ├── codebook/                     # NRCeS encoder, hydrator, bridge, dictionary, brandDb, tests
│   ├── components/
│   │   ├── AcousticHandoverPanel.tsx
│   │   ├── AcousticRxPanel.tsx
│   │   ├── AcousticTxPanel.tsx
│   │   ├── AuthScreen.tsx
│   │   ├── CaptureTab.tsx
│   │   ├── DraftClinicalNoteCard.tsx
│   │   ├── EDQRScannerPanel.tsx
│   │   ├── HandoverDocumentView.tsx
│   │   ├── HospitalDashboard.tsx
│   │   ├── ParamedicPatientSections.tsx
│   │   ├── PatientClinicalInfoTab.tsx
│   │   ├── PatientQRModal.tsx
│   │   ├── RunSheetTab.tsx
│   │   ├── ScannedHandoverPage.tsx
│   │   ├── SignInPage.tsx
│   │   └── ThreeChannelTransferPanel.tsx
│   ├── context/AuthContext.tsx
│   ├── data/
│   │   ├── indianDrugDictionary.ts
│   │   └── nfiSafetyRules.ts         # 91 verified NFI dose-safety rules
│   ├── lib/
│   │   ├── acoustic/
│   │   ├── __tests__/
│   │   ├── acousticModem.ts          # ggwave-js acoustic modem wrapper
│   │   ├── aesGcmFallback.ts         # AES-256-GCM encryption helpers
│   │   ├── audioPipeline.ts
│   │   ├── chain.ts
│   │   ├── commandMatcher.ts         # Spoken confirm/cancel/repeat commands
│   │   ├── db.ts                     # Dexie.js IndexedDB (f2r-paramedic-db)
│   │   ├── extract.ts
│   │   ├── fhir.ts                   # HL7 FHIR R4 / ABDM bundle builder
│   │   ├── firebase.ts               # Firebase Auth initialization
│   │   ├── handoverManager.ts
│   │   ├── handoverReport.ts         # IMIST-AMBO PDF generator
│   │   ├── hlc.ts                    # Hybrid Logical Clock
│   │   ├── internetTransfer.ts
│   │   ├── kwsWakeWord.ts            # "Hey Meddy" wake-word controller
│   │   ├── localReadback.ts
│   │   ├── medasrStt.ts              # On-device MedASR INT8 ONNX controller
│   │   ├── ner.ts                    # GLiNER INT8 NER controller
│   │   ├── noiseSuppression.ts       # DeepFilterNet3 AudioWorklet integration
│   │   ├── patientSectionParser.ts
│   │   ├── qrHandover.ts             # DEFLATE + AES-256-GCM QR encoder/decoder
│   │   └── safety.ts                 # NFI dose & allergy-lock verification
│   ├── workers/
│   │   ├── kwsWorker.ts              # Wake-word Web Worker
│   │   ├── medasrWorker.ts           # MedASR ONNX Web Worker
│   │   └── nerWorker.ts              # GLiNER ONNX Web Worker
│   ├── App.tsx
│   └── main.tsx
├── scripts/generate-icons.js
├── .env.example                      # Required VITE_FIREBASE_* placeholder variables
├── package.json
├── tailwind.config.js
├── tsconfig.json
└── vite.config.ts
```

---

## Local Setup, Build & Testing

### Prerequisites
- Node.js 20+ and npm

### Commands

```bash
# 1. Clone the repository
git clone <repository-url>
cd "Vice Versa"

# 2. Install dependencies
npm install

# 3. Configure environment variables (placeholder values shown in .env.example)
cp .env.example .env.local
# Fill in VITE_FIREBASE_API_KEY, VITE_FIREBASE_AUTH_DOMAIN,
# VITE_FIREBASE_PROJECT_ID, VITE_FIREBASE_STORAGE_BUCKET,
# VITE_FIREBASE_MESSAGING_SENDER_ID, VITE_FIREBASE_APP_ID

# 4. Run development server (or use `npm run dev:https` for LAN mic/camera testing)
npm run dev

# 5. Run unit tests (Vitest)
npm test

# 6. Lint & type-checked production build
npm run lint
npm run build
```

### Deployment (Cloudflare Pages)
- **Build command:** `npm run build`
- **Output directory:** `dist`
- **Asset limit note:** Static bundles in `dist/` are kept under Cloudflare Pages' **25 MiB** per-file limit. Large on-device AI model assets (such as the ~158 MB MedASR INT8 archive) are fetched once at runtime and persisted locally via **Workbox `CacheFirst` runtime caching** for full offline use thereafter.

---

## Honest Engineering Boundaries & Phase-2 Roadmap

<details>
<summary><strong>Implemented Today vs. Phase-2 Roadmap & Prototype Notes</strong></summary>

- **Phase-2 Roadmap (Not Yet Shipped in Prototype):**
  - Capacitor Android `.apk` native packaging for dedicated ambulance tablets.
  - Physical ambulance VHF radio bridge (**Bell 202 AFSK / Direwolf** dispatch gateway).
  - Per-vehicle **HKDF / asymmetric key rotation** and **IndexedDB at-rest encryption**.
  - Live **ABDM / ABHA** hospital medication history pull.
- **Honest Prototype Notes:**
  - **One-time model download:** On-device MedASR requires an initial ~158 MB hash-checked download (cached offline in browser storage thereafter).
  - **Denoising scope:** DeepFilterNet3 suppresses sirens, engine hum, and background music more effectively than overlapping nearby human speech.
  - **Safety rule coverage:** The **91 NFI dose-safety rules** cover a verified high-priority subset, not the entire Indian Pharmacopoeia.
  - **Evaluation targets:** WER (`<15%`), clinical entity F1 (`>0.90`), and extraction latency (`<500 ms`) are defined engineering evaluation targets rather than claimed field-trial outcomes.

</details>
