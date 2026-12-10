import type { ExpensePostedRecord } from "../domain/expenses";
import {
  createGroupRecords,
  createMemberRecords,
  type GroupCreatedRecord,
  type GroupDetails,
  type GroupRecord,
  type GroupSummary,
  type MemberAddedRecord,
  projectGroups,
  type RecordFactories,
} from "../domain/groups";

const databaseName = "cashsplitter";
const databaseVersion = 2;
const recordStoreName = "records";

type StoredRecord = GroupRecord | ExpensePostedRecord;

export type GroupRepository = {
  listGroups: () => Promise<GroupSummary[]>;
  listExpenses: (groupId: string) => Promise<ExpensePostedRecord[]>;
  postExpense: (record: ExpensePostedRecord) => Promise<void>;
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
    return readRecords().then((records) =>
      projectGroups(
        records.filter(
          (record): record is GroupRecord =>
            record.type === "group-created" || record.type === "member-added",
        ),
      ),
    );
  }

  function listExpenses(groupId: string): Promise<ExpensePostedRecord[]> {
    return readRecords().then((records) =>
      records.filter(
        (record): record is ExpensePostedRecord =>
          record.type === "expense-posted" && record.groupId === groupId,
      ),
    );
  }

  async function postExpense(record: ExpensePostedRecord): Promise<void> {
    const database = await openDatabase();
    await new Promise<void>((resolve, reject) => {
      const transaction = database.transaction(recordStoreName, "readwrite");
      const store = transaction.objectStore(recordStoreName);
      const existingRecords = store.getAll();
      let abortReason: Error | undefined;

      transaction.oncomplete = () => resolve();
      transaction.onabort = () =>
        reject(
          abortReason ??
            transaction.error ??
            new Error("Could not save this expense."),
        );
      transaction.onerror = () =>
        reject(
          abortReason ??
            transaction.error ??
            new Error("Could not save this expense."),
        );

      existingRecords.onsuccess = () => {
        const records = existingRecords.result as StoredRecord[];
        const group = records.find(
          (candidate): candidate is GroupCreatedRecord =>
            candidate.type === "group-created" &&
            candidate.groupId === record.groupId,
        );
        const members = new Set(
          records
            .filter(
              (candidate): candidate is MemberAddedRecord =>
                candidate.type === "member-added" &&
                candidate.groupId === record.groupId,
            )
            .map((candidate) => candidate.member.id),
        );
        const references = [
          record.payer.memberId,
          ...record.allocations.map(({ memberId }) => memberId),
          ...record.postings.map(({ memberId }) => memberId),
        ];

        if (
          !group ||
          group.currency !== record.currency ||
          group.minorUnitDigits !== record.minorUnitDigits
        ) {
          abortReason = new Error(
            "Choose a saved group with matching currency precision.",
          );
          transaction.abort();
          return;
        }
        if (references.some((memberId) => !members.has(memberId))) {
          abortReason = new Error("Expense people must belong to this group.");
          transaction.abort();
          return;
        }
        store.add(record);
      };
      existingRecords.onerror = () => {
        abortReason =
          existingRecords.error ??
          new Error("Could not validate this expense.");
        transaction.abort();
      };
    });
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

  function readRecords(): Promise<StoredRecord[]> {
    return openDatabase().then(
      (database) =>
        new Promise<StoredRecord[]>((resolve, reject) => {
          const transaction = database.transaction(recordStoreName, "readonly");
          const request = transaction.objectStore(recordStoreName).getAll();

          request.onsuccess = () => resolve(request.result as StoredRecord[]);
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

  return { listGroups, listExpenses, postExpense, createGroup, addMembers };
}
