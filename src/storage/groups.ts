import {
  createGroupRecords,
  createMemberRecords,
  type GroupDetails,
  type GroupRecord,
  type GroupSummary,
  projectGroups,
  type RecordFactories,
} from "../domain/groups";

const databaseName = "cashsplitter";
const databaseVersion = 2;
const recordStoreName = "records";

export type GroupRepository = {
  listGroups: () => Promise<GroupSummary[]>;
  createGroup: (
    details: GroupDetails,
    factories: RecordFactories,
  ) => Promise<string>;
  addMembers: (
    groupId: string,
    names: readonly string[],
    factories: RecordFactories,
  ) => Promise<void>;
};

export function createGroupRepository(
  databaseFactory: IDBFactory,
): GroupRepository {
  let databasePromise: Promise<IDBDatabase> | undefined;

  function listGroups(): Promise<GroupSummary[]> {
    return readRecords().then(projectGroups);
  }

  async function createGroup(
    details: GroupDetails,
    factories: RecordFactories,
  ): Promise<string> {
    const { groupId, records } = createGroupRecords(details, factories);
    await appendRecords(records);
    return groupId;
  }

  async function addMembers(
    groupId: string,
    names: readonly string[],
    factories: RecordFactories,
  ): Promise<void> {
    if (names.length === 0) {
      return;
    }

    const records = createMemberRecords(groupId, names, factories);
    const database = await openDatabase();
    await new Promise<void>((resolve, reject) => {
      const transaction = database.transaction(recordStoreName, "readwrite");
      const store = transaction.objectStore(recordStoreName);
      const existingRecords = store.getAll();

      transaction.oncomplete = () => resolve();
      transaction.onabort = () =>
        reject(transaction.error ?? new Error("Could not save group members."));
      transaction.onerror = () =>
        reject(transaction.error ?? new Error("Could not save group members."));

      existingRecords.onsuccess = () => {
        const groupExists = (existingRecords.result as GroupRecord[]).some(
          (record) =>
            record.type === "group-created" && record.groupId === groupId,
        );
        if (!groupExists) {
          transaction.abort();
          return;
        }

        for (const record of records) {
          store.add(record);
        }
      };
    });
  }

  function appendRecords(records: readonly GroupRecord[]): Promise<void> {
    return openDatabase().then(
      (database) =>
        new Promise<void>((resolve, reject) => {
          const transaction = database.transaction(
            recordStoreName,
            "readwrite",
          );
          const store = transaction.objectStore(recordStoreName);

          transaction.oncomplete = () => resolve();
          transaction.onabort = () =>
            reject(
              transaction.error ?? new Error("Could not save group records."),
            );
          transaction.onerror = () =>
            reject(
              transaction.error ?? new Error("Could not save group records."),
            );

          for (const record of records) {
            store.add(record);
          }
        }),
    );
  }

  function readRecords(): Promise<GroupRecord[]> {
    return openDatabase().then(
      (database) =>
        new Promise<GroupRecord[]>((resolve, reject) => {
          const transaction = database.transaction(recordStoreName, "readonly");
          const request = transaction.objectStore(recordStoreName).getAll();

          request.onsuccess = () => resolve(request.result as GroupRecord[]);
          request.onerror = () =>
            reject(request.error ?? new Error("Could not read saved groups."));
        }),
    );
  }

  function openDatabase(): Promise<IDBDatabase> {
    if (!databasePromise) {
      databasePromise = new Promise<IDBDatabase>((resolve, reject) => {
        const request = databaseFactory.open(databaseName, databaseVersion);
        request.onupgradeneeded = () => {
          if (!request.result.objectStoreNames.contains(recordStoreName)) {
            request.result.createObjectStore(recordStoreName, {
              keyPath: "id",
            });
          }
        };
        request.onsuccess = () => {
          request.result.onversionchange = () => {
            request.result.close();
            databasePromise = undefined;
          };
          resolve(request.result);
        };
        request.onerror = () =>
          reject(request.error ?? new Error("Could not open browser storage."));
      });
      databasePromise.catch(() => {
        databasePromise = undefined;
      });
    }

    return databasePromise;
  }

  return { listGroups, createGroup, addMembers };
}
