import { expect, test } from "@playwright/test";
import { IDBFactory } from "fake-indexeddb";
import type { GroupCreatedRecord, GroupRecord } from "../src/domain/groups";
import { createGroupRepository } from "../src/storage/groups";

const databaseName = "cashsplitter";
const recordStoreName = "records";

test("group creation rolls back earlier adds when a later record ID conflicts", async () => {
  const databaseFactory = new IDBFactory();
  const existingRecord: GroupCreatedRecord = {
    id: "conflicting-record-id",
    groupId: "existing-group",
    type: "group-created",
    schemaVersion: 1,
    recordedAt: "2026-12-10T00:00:00.000Z",
    name: "Existing group",
    currency: "USD",
    minorUnitDigits: 2,
  };
  await seedRecord(databaseFactory, existingRecord);

  const repository = createGroupRepository(databaseFactory);
  const generatedIds = [
    "new-group-id",
    "new-group-record-id",
    "conflicting-record-id",
    "new-member-id",
  ];
  let nextId = 0;

  await expect(
    repository.createGroup(
      {
        name: "New group",
        currency: "USD",
        minorUnitDigits: 2,
        memberNames: ["Alex"],
      },
      {
        createId: () => {
          const generatedId = generatedIds[nextId++];
          if (!generatedId) {
            throw new Error("Test ID factory ran out of IDs.");
          }
          return generatedId;
        },
        now: () => "2026-12-10T00:01:00.000Z",
      },
    ),
  ).rejects.toThrow();

  expect(await readRecords(databaseFactory)).toEqual([existingRecord]);
  expect(await repository.listGroups()).toEqual([
    {
      id: "existing-group",
      name: "Existing group",
      currency: "USD",
      minorUnitDigits: 2,
      members: [],
    },
  ]);
});

async function seedRecord(
  databaseFactory: IDBFactory,
  record: GroupRecord,
): Promise<void> {
  const database = await openDatabase(databaseFactory);
  await new Promise<void>((resolve, reject) => {
    const transaction = database.transaction(recordStoreName, "readwrite");
    transaction.oncomplete = () => resolve();
    transaction.onabort = () => reject(transaction.error);
    transaction.onerror = () => reject(transaction.error);
    transaction.objectStore(recordStoreName).add(record);
  });
  database.close();
}

async function readRecords(
  databaseFactory: IDBFactory,
): Promise<GroupRecord[]> {
  const database = await openDatabase(databaseFactory);
  const records = await new Promise<GroupRecord[]>((resolve, reject) => {
    const request = database
      .transaction(recordStoreName, "readonly")
      .objectStore(recordStoreName)
      .getAll();
    request.onsuccess = () => resolve(request.result as GroupRecord[]);
    request.onerror = () => reject(request.error);
  });
  database.close();
  return records;
}

function openDatabase(databaseFactory: IDBFactory): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = databaseFactory.open(databaseName, 1);
    request.onupgradeneeded = () => {
      if (!request.result.objectStoreNames.contains(recordStoreName)) {
        request.result.createObjectStore(recordStoreName, { keyPath: "id" });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}
