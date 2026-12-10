import { expect, test } from "@playwright/test";
import { IDBFactory } from "fake-indexeddb";
import {
  type GroupCreatedRecord,
  validateGroupInput,
} from "../src/domain/groups";
import { createGroupRepository } from "../src/storage/groups";

const databaseName = "cashsplitter";
const recordStoreName = "records";

test("upgrades a version-1 database without the records store", async () => {
  const databaseFactory = new IDBFactory();
  const legacyDatabase = await openLegacyDatabase(databaseFactory, false);
  legacyDatabase.close();

  const repository = createGroupRepository(databaseFactory);
  await expect(repository.listGroups()).resolves.toEqual([]);

  const validation = validateGroupInput({
    name: "Recovered group",
    currency: "USD",
    memberNames: ["Alex"],
  });
  if (!validation.success) {
    throw new Error(validation.errors.join(" "));
  }

  await expect(
    repository.createGroup(validation.value, {
      createId: (() => {
        let nextId = 0;
        return () => `id-${++nextId}`;
      })(),
      now: () => "2026-12-10T00:00:00.000Z",
    }),
  ).resolves.toBe("id-1");
  await expect(repository.listGroups()).resolves.toMatchObject([
    {
      id: "id-1",
      name: "Recovered group",
      currency: "USD",
      minorUnitDigits: 2,
      members: [{ name: "Alex" }],
    },
  ]);
});

test("preserves existing group records while upgrading the database", async () => {
  const databaseFactory = new IDBFactory();
  const groupRecord: GroupCreatedRecord = {
    id: "existing-event",
    groupId: "existing-group",
    type: "group-created",
    schemaVersion: 1,
    recordedAt: "2026-12-10T00:00:00.000Z",
    name: "Saved group",
    currency: "JPY",
    minorUnitDigits: 0,
  };
  const legacyDatabase = await openLegacyDatabase(databaseFactory, true);

  await new Promise<void>((resolve, reject) => {
    const transaction = legacyDatabase.transaction(
      recordStoreName,
      "readwrite",
    );
    transaction.oncomplete = () => resolve();
    transaction.onabort = () => reject(transaction.error);
    transaction.onerror = () => reject(transaction.error);
    transaction.objectStore(recordStoreName).add(groupRecord);
  });
  legacyDatabase.close();

  const repository = createGroupRepository(databaseFactory);
  await expect(repository.listGroups()).resolves.toEqual([
    {
      id: "existing-group",
      name: "Saved group",
      currency: "JPY",
      minorUnitDigits: 0,
      members: [],
    },
  ]);
});

function openLegacyDatabase(
  databaseFactory: IDBFactory,
  createRecordsStore: boolean,
): Promise<IDBDatabase> {
  return new Promise<IDBDatabase>((resolve, reject) => {
    const request = databaseFactory.open(databaseName, 1);
    request.onupgradeneeded = () => {
      if (createRecordsStore) {
        request.result.createObjectStore(recordStoreName, { keyPath: "id" });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () =>
      reject(request.error ?? new Error("Could not create legacy database."));
  });
}
