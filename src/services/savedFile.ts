/**
 * One JSON value kept on the device, for when the network is gone: too large
 * for localStorage (the catalog of lessons takes 400 kB), and the Cache API
 * is missing from the iOS app. Everything here is best effort: without
 * IndexedDB, nothing is kept and nothing is found.
 */
const DATABASE = "pj-saved-files";
const STORE = "files";
/** Some WebViews never answer: a page must not wait for them. */
const TIMEOUT_MS = 2000;

function run<T>(
  mode: IDBTransactionMode,
  work: (store: IDBObjectStore) => IDBRequest<T>,
): Promise<T | null> {
  return new Promise((resolve) => {
    if (typeof indexedDB === "undefined") return resolve(null);
    const giveUp = setTimeout(() => resolve(null), TIMEOUT_MS);
    const end = (value: T | null) => {
      clearTimeout(giveUp);
      resolve(value);
    };
    try {
      const open = indexedDB.open(DATABASE, 1);
      open.onupgradeneeded = () => open.result.createObjectStore(STORE);
      open.onerror = () => end(null);
      open.onsuccess = () => {
        const database = open.result;
        try {
          const transaction = database.transaction(STORE, mode);
          const request = work(transaction.objectStore(STORE));
          transaction.oncomplete = () => {
            end(request.result ?? null);
            database.close();
          };
          transaction.onabort = () => {
            end(null);
            database.close();
          };
        } catch {
          end(null);
          database.close();
        }
      };
    } catch {
      end(null);
    }
  });
}

export async function saveFile(name: string, value: unknown): Promise<void> {
  await run("readwrite", (store) => store.put(value, name));
}

export function readSavedFile(name: string): Promise<unknown> {
  return run("readonly", (store) => store.get(name));
}
