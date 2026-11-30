/** Antrean jawaban offline memakai IndexedDB agar tidak hilang saat koneksi putus. */

const DB_NAME = 'ais-exam-offline';
const STORE = 'answers';
const VERSION = 1;

export interface QueuedAnswer {
  key: string;
  sessionId: string;
  questionId: string;
  answer: unknown;
  flagged: boolean;
  timeSpentSeconds: number;
  clientTimestamp: string;
}

function available(): boolean {
  return typeof indexedDB !== 'undefined';
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE, { keyPath: 'key' });
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function withStore<T>(
  mode: IDBTransactionMode,
  run: (store: IDBObjectStore) => IDBRequest<T>,
): Promise<T | null> {
  if (!available()) return null;
  const db = await openDb();
  try {
    return await new Promise<T>((resolve, reject) => {
      const transaction = db.transaction(STORE, mode);
      const request = run(transaction.objectStore(STORE));
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
      transaction.oncomplete = () => undefined;
    });
  } finally {
    db.close();
  }
}

export function answerKey(sessionId: string, questionId: string): string {
  return `${sessionId}:${questionId}`;
}

export async function queueAnswer(entry: QueuedAnswer): Promise<void> {
  await withStore('readwrite', (store) => store.put(entry));
}

export async function queuedAnswers(sessionId: string): Promise<QueuedAnswer[]> {
  const result = await withStore<QueuedAnswer[]>('readonly', (store) => store.getAll());
  return (result ?? []).filter((item) => item.sessionId === sessionId);
}

export async function removeQueuedAnswer(key: string): Promise<void> {
  await withStore('readwrite', (store) => store.delete(key));
}

export async function clearQueuedAnswers(sessionId: string): Promise<void> {
  for (const item of await queuedAnswers(sessionId)) await removeQueuedAnswer(item.key);
}
