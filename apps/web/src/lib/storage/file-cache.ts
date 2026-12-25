// ---- Path: apps/web/src/lib/storage/file-cache.ts ----
// Dependency-free IndexedDB cache for parsed study documents ONLY.
// Security rule: NEVER store auth tokens, cookies, or API keys in IndexedDB.

export type CachedStudyChunk = {
  index: number;
  page: number;
  text: string;
};

export type CachedStudyDocument = {
  id: string; // SHA-256 hex digest of raw file bytes
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  pageCount: number;
  extractedText: string;
  chunks: CachedStudyChunk[];
  needsServerOcr?: boolean;
  createdAt: number;
};

const DB_NAME = "mymentora_study_files";
const DB_VERSION = 1;
const STORE_NAME = "documents";
const MAX_CACHED_DOCS = 10;

function hasIndexedDb(): boolean {
  return typeof window !== "undefined" && typeof window.indexedDB !== "undefined";
}

function openDb(): Promise<IDBDatabase | null> {
  if (!hasIndexedDb()) return Promise.resolve(null);
  return new Promise((resolve) => {
    try {
      const req = window.indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          const store = db.createObjectStore(STORE_NAME, { keyPath: "id" });
          store.createIndex("createdAt", "createdAt", { unique: false });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

function evictOldest(db: IDBDatabase): Promise<void> {
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, "readwrite");
      const store = tx.objectStore(STORE_NAME);
      const req = store.getAll();
      req.onsuccess = () => {
        const docs = (req.result as CachedStudyDocument[]).sort((a, b) => b.createdAt - a.createdAt);
        for (const stale of docs.slice(MAX_CACHED_DOCS)) {
          store.delete(stale.id);
        }
      };
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

export async function saveCachedStudyDocument(doc: CachedStudyDocument): Promise<void> {
  const db = await openDb();
  if (!db) return;
  try {
    await new Promise<void>((resolve) => {
      const tx = db.transaction(STORE_NAME, "readwrite");
      tx.objectStore(STORE_NAME).put(doc);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
    await evictOldest(db);
  } finally {
    db.close();
  }
}

export async function getCachedStudyDocument(id: string): Promise<CachedStudyDocument | null> {
  const db = await openDb();
  if (!db) return null;
  try {
    return await new Promise<CachedStudyDocument | null>((resolve) => {
      const tx = db.transaction(STORE_NAME, "readonly");
      const req = tx.objectStore(STORE_NAME).get(id);
      req.onsuccess = () => resolve((req.result as CachedStudyDocument | undefined) ?? null);
      req.onerror = () => resolve(null);
    });
  } finally {
    db.close();
  }
}

export async function listCachedStudyDocuments(limit = 5): Promise<CachedStudyDocument[]> {
  const db = await openDb();
  if (!db) return [];
  try {
    return await new Promise<CachedStudyDocument[]>((resolve) => {
      const tx = db.transaction(STORE_NAME, "readonly");
      const req = tx.objectStore(STORE_NAME).getAll();
      req.onsuccess = () => {
        const rows = (req.result as CachedStudyDocument[]) ?? [];
        resolve(rows.sort((a, b) => b.createdAt - a.createdAt).slice(0, limit));
      };
      req.onerror = () => resolve([]);
    });
  } finally {
    db.close();
  }
}

export async function deleteCachedStudyDocument(id: string): Promise<void> {
  const db = await openDb();
  if (!db) return;
  try {
    await new Promise<void>((resolve) => {
      const tx = db.transaction(STORE_NAME, "readwrite");
      tx.objectStore(STORE_NAME).delete(id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  } finally {
    db.close();
  }
}
