"use client";

import { isOfflineItemExpired } from "@/lib/offline-report-rules";

// Reports saved on this phone while there is no connection (IndexedDB, browser only). Each item
// belongs to the account that made it, so a shared phone never sends someone else's report, and
// items older than one day are removed (the server refuses them after 24 hours anyway).

export type QueuedFields = {
  lat: string;
  lng: string;
  accuracy: string;
  capturedAt: string;
  locationSource: "gps" | "demo" | "pin";
  gpsLat?: string;
  gpsLng?: string;
  gpsAccuracy?: string;
};

export type QueuedReport = {
  clientReportId: string;
  accountId: string;
  queuedAt: string;
  photo: Blob;
  fields: QueuedFields;
  attempts: number;
  lastError: string | null;
};

const DB_NAME = "civictrust-offline";
const STORE = "reports";
/** Other parts of the page listen for this to refresh the queue list. */
export const QUEUE_CHANGED_EVENT = "civictrust:offline-queue-changed";

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      if (!req.result.objectStoreNames.contains(STORE)) req.result.createObjectStore(STORE, { keyPath: "clientReportId" });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function withStore<T>(mode: IDBTransactionMode, fn: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await openDb();
  try {
    return await new Promise<T>((resolve, reject) => {
      const tx = db.transaction(STORE, mode);
      const req = fn(tx.objectStore(STORE));
      tx.oncomplete = () => resolve(req.result);
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error);
    });
  } finally {
    db.close();
  }
}

const changed = () => window.dispatchEvent(new Event(QUEUE_CHANGED_EVENT));

export function offlineQueueSupported(): boolean {
  return typeof indexedDB !== "undefined";
}

export async function queueReport(item: Omit<QueuedReport, "attempts" | "lastError">): Promise<void> {
  await withStore("readwrite", (s) => s.put({ ...item, attempts: 0, lastError: null }));
  changed();
}

/** This account's queued reports, oldest first. */
export async function listQueued(accountId: string): Promise<QueuedReport[]> {
  const all = (await withStore("readonly", (s) => s.getAll())) as QueuedReport[];
  return all.filter((i) => i.accountId === accountId).sort((a, b) => a.queuedAt.localeCompare(b.queuedAt));
}

export async function removeQueued(clientReportId: string): Promise<void> {
  await withStore("readwrite", (s) => s.delete(clientReportId));
  changed();
}

export async function markAttempt(item: QueuedReport, error: string | null): Promise<void> {
  await withStore("readwrite", (s) => s.put({ ...item, attempts: item.attempts + 1, lastError: error }));
  changed();
}

/** Remove every item older than one day, for any account. Returns how many were removed. */
export async function pruneExpired(nowMs = Date.now()): Promise<number> {
  const all = (await withStore("readonly", (s) => s.getAll())) as QueuedReport[];
  const expired = all.filter((i) => isOfflineItemExpired(i.queuedAt, nowMs));
  for (const i of expired) await withStore("readwrite", (s) => s.delete(i.clientReportId));
  if (expired.length) changed();
  return expired.length;
}

/** The form a queued report is sent with, matching a normal report plus its queue ID and time. */
export function syncFormData(item: QueuedReport): FormData {
  const fd = new FormData();
  fd.set("photo", new File([item.photo], "report.jpg", { type: item.photo.type || "image/jpeg" }));
  for (const [k, v] of Object.entries(item.fields)) if (v !== undefined) fd.set(k, v);
  fd.set("clientReportId", item.clientReportId);
  fd.set("queuedAt", item.queuedAt);
  return fd;
}
