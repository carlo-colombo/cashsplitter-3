export const shareInboxDatabaseName = "cashsplitter-share-inbox";
export const shareInboxStoreName = "pending-imports";

export type PendingShareFile = {
  name: string;
  type: string;
  blob: Blob;
};

export type PendingShareImport = {
  id: string;
  files: PendingShareFile[];
};

export type ShareInbox = {
  get: (id: string) => Promise<PendingShareImport | undefined>;
  put: (entry: PendingShareImport) => Promise<void>;
  delete: (id: string) => Promise<void>;
};

export function createShareInbox(factory: IDBFactory): ShareInbox {
  async function transact<T>(
    mode: IDBTransactionMode,
    run: (store: IDBObjectStore) => IDBRequest<T>,
  ): Promise<T> {
    const database = await openDatabase(factory);
    try {
      return await new Promise<T>((resolve, reject) => {
        const transaction = database.transaction(shareInboxStoreName, mode);
        const request = run(transaction.objectStore(shareInboxStoreName));
        let result!: T;
        request.onsuccess = () => {
          result = request.result;
        };
        request.onerror = () => reject(request.error);
        transaction.oncomplete = () => resolve(result);
        transaction.onabort = () =>
          reject(
            transaction.error ?? new Error("Could not access the share inbox."),
          );
        transaction.onerror = () =>
          reject(
            transaction.error ?? new Error("Could not access the share inbox."),
          );
      });
    } finally {
      database.close();
    }
  }

  return {
    get: (id) => transact("readonly", (store) => store.get(id)),
    put: async (entry) => {
      await transact("readwrite", (store) => store.put(entry));
    },
    delete: async (id) => {
      await transact("readwrite", (store) => store.delete(id));
    },
  };
}

function openDatabase(factory: IDBFactory): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = factory.open(shareInboxDatabaseName, 1);
    request.onupgradeneeded = () => {
      request.result.createObjectStore(shareInboxStoreName, { keyPath: "id" });
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
    request.onblocked = () => reject(new Error("The share inbox is blocked."));
  });
}
