// src/codebook/brandDb.ts
const DB_NAME = "f2r_nrces_db";
const STORE_NAME = "brands";
const DB_VERSION = 1;

let dbPromise: Promise<IDBDatabase> | null = null;

function openBrandDb(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => {
      dbPromise = null;
      reject(req.error);
    };
  });
  return dbPromise;
}

export async function ensureBrandDbSeeded(
  jsonUrl = "/data/brandIndex.json",
): Promise<void> {
  if (typeof indexedDB === "undefined") return;

  const db = await openBrandDb();

  // Skip seeding if already populated
  const count = await new Promise<number>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, "readonly");
    const req = tx.objectStore(STORE_NAME).count();
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  if (count > 0) return;

  const res = await fetch(jsonUrl);
  if (!res.ok) {
    throw new Error(`Failed to fetch ${jsonUrl}: HTTP ${res.status}`);
  }
  const data: Record<string, number> = await res.json();

  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, "readwrite");
    const store = tx.objectStore(STORE_NAME);
    for (const [brand, wireId] of Object.entries(data)) {
      const key = brand.trim().toLowerCase().replace(/\s+/g, " ");
      store.put(wireId, key);
    }
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function lookupBrandWireId(
  spokenName: string,
): Promise<number | null> {
  if (typeof indexedDB === "undefined") return null;

  const key = spokenName.trim().toLowerCase().replace(/\s+/g, " ");
  if (!key) return null;

  const db = await openBrandDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, "readonly");
    const req = tx.objectStore(STORE_NAME).get(key);
    req.onsuccess = () =>
      resolve(typeof req.result === "number" ? req.result : null);
    req.onerror = () => reject(req.error);
  });
}
