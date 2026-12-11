import { IDBFactory } from "fake-indexeddb";
import { expect, test } from "vitest";
import {
  confirmGroupImportCommand,
  previewGroupImportCommand,
} from "../../src/application/group-import";
import {
  createEqualExpenseRecord,
  createSettlementRecord,
} from "../../src/domain/expenses";
import type { GroupRecord, GroupSummary } from "../../src/domain/groups";
import {
  createGroupBundle,
  type GroupBundleRecord,
  serializeGroupBundle,
} from "../../src/share/group-bundle";
import { createGroupRepository } from "../../src/storage/groups";

test("previews an untrusted bundle without writes, then imports stable IDs on confirm", async () => {
  const repository = createGroupRepository(new IDBFactory());
  const source = bundleSource();

  const preview = await previewGroupImportCommand(repository, source);
  expect(preview).toMatchObject({
    success: true,
    value: {
      groupId: "remote-group",
      groupName: "Imported weekend",
      currency: "EUR",
      people: [
        { id: "remote-member-1", name: "Alex" },
        { id: "remote-member-2", name: "Sam" },
      ],
      records: [
        { id: "remote-group-event", summary: "Group created" },
        { id: "remote-member-event-1", summary: "Person added: Alex" },
        { id: "remote-member-event-2", summary: "Person added: Sam" },
        {
          id: "remote-expense-event",
          summary: "Dinner · 2026-03-21 · €12.34",
        },
        {
          id: "remote-settlement-event",
          summary: "Sam paid Alex · €1.00",
        },
      ],
    },
  });
  expect(await repository.listGroups()).toEqual([]);

  const confirmed = await confirmGroupImportCommand(repository, source);
  expect(confirmed).toMatchObject({
    success: true,
    value: { groupId: "remote-group" },
  });
  expect(await repository.listGroups()).toEqual([
    {
      id: "remote-group",
      name: "Imported weekend",
      currency: "EUR",
      minorUnitDigits: 2,
      members: [
        { id: "remote-member-1", name: "Alex" },
        { id: "remote-member-2", name: "Sam" },
      ],
    },
  ]);
  expect(
    (await repository.listGroupRecords("remote-group")).map(({ id }) => id),
  ).toEqual([
    "remote-group-event",
    "remote-member-event-1",
    "remote-member-event-2",
  ]);
  expect(
    (await repository.listExpenses("remote-group")).map(({ id }) => id),
  ).toEqual(["remote-expense-event"]);
  expect(
    (await repository.listLedgerRecords("remote-group")).map(({ id }) => id),
  ).toEqual(["remote-expense-event", "remote-settlement-event"]);
});

test("rejects imports when orphaned local records already use the group ID", async () => {
  const databaseFactory = new IDBFactory();
  const repository = createGroupRepository(databaseFactory);
  const request = databaseFactory.open("cashsplitter", 2);
  request.onupgradeneeded = () => {
    if (!request.result.objectStoreNames.contains("records")) {
      request.result.createObjectStore("records", { keyPath: "id" });
    }
  };
  const database = await new Promise<IDBDatabase>((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  await new Promise<void>((resolve, reject) => {
    const transaction = database.transaction("records", "readwrite");
    transaction.oncomplete = () => {
      database.close();
      resolve();
    };
    transaction.onabort = () => reject(transaction.error);
    transaction.onerror = () => reject(transaction.error);
    transaction.objectStore("records").add({
      id: "orphan-member-record",
      groupId: "remote-group",
      type: "member-added",
      schemaVersion: 1,
      recordedAt: "2026-03-22T00:00:00.000Z",
      member: { id: "orphan-member", name: "Orphan" },
    });
  });

  await expect(
    previewGroupImportCommand(repository, bundleSource()),
  ).resolves.toMatchObject({
    success: false,
    errors: ["A group with this ID already exists on this device."],
  });
  await expect(
    repository.importGroupRecords(decodeSourceRecords(bundleSource())),
  ).rejects.toThrow("A group with this ID already exists on this device.");
  await expect(repository.listGroups()).resolves.toEqual([]);
  await expect(
    repository.listGroupRecords("remote-group"),
  ).resolves.toMatchObject([
    { id: "orphan-member-record", member: { name: "Orphan" } },
  ]);
  await expect(repository.listExpenses("remote-group")).resolves.toEqual([]);
});

test("rejects group and record ID conflicts without partial writes", async () => {
  const repository = createGroupRepository(new IDBFactory());
  const ids = [
    "local-group",
    "remote-expense-event",
    "local-group-event",
    "local-member",
  ];
  let nextId = 0;
  await repository.createGroup(
    {
      name: "Local group",
      currency: "EUR",
      minorUnitDigits: 2,
      memberNames: ["Taylor"],
    },
    {
      createId: () => ids[nextId++] ?? "unexpected-id",
      now: () => "2026-03-22T00:00:00.000Z",
    },
  );
  const initialGroups = await repository.listGroups();

  const preview = await previewGroupImportCommand(repository, bundleSource());
  expect(preview).toMatchObject({
    success: false,
    errors: ["A record ID in this bundle is already used on this device."],
  });
  const bundleRecords = decodeSourceRecords(bundleSource());
  await expect(repository.importGroupRecords(bundleRecords)).rejects.toThrow(
    "A record ID in this bundle is already used on this device.",
  );
  expect(await repository.listGroups()).toEqual(initialGroups);
  expect(await repository.listGroupRecords("remote-group")).toEqual([]);
  expect(await repository.listExpenses("remote-group")).toEqual([]);

  const duplicateGroup = await previewGroupImportCommand(
    repository,
    bundleSource("local-group"),
  );
  expect(duplicateGroup).toMatchObject({
    success: false,
    errors: ["A group with this ID already exists on this device."],
  });
  expect(await repository.listGroups()).toEqual(initialGroups);
});

function bundleSource(groupId = "remote-group"): string {
  const group: GroupSummary = {
    id: groupId,
    name: "Imported weekend",
    currency: "EUR",
    minorUnitDigits: 2,
    members: [
      { id: "remote-member-1", name: "Alex" },
      { id: "remote-member-2", name: "Sam" },
    ],
  };
  const groupRecords: GroupRecord[] = [
    {
      id: "remote-group-event",
      groupId,
      type: "group-created",
      schemaVersion: 1,
      recordedAt: "2026-03-22T00:00:00.000Z",
      name: group.name,
      currency: group.currency,
      minorUnitDigits: group.minorUnitDigits,
    },
    ...group.members.map((member, index) => ({
      id: `remote-member-event-${index + 1}`,
      groupId,
      type: "member-added" as const,
      schemaVersion: 1 as const,
      recordedAt: "2026-03-22T00:00:00.000Z",
      member,
    })),
  ];
  const expense = createEqualExpenseRecord(
    {
      description: "Dinner",
      amount: "12.34",
      date: "2026-03-21",
      payerId: "remote-member-1",
    },
    group,
    {
      createId: () => "remote-expense-event",
      now: () => "2026-03-22T00:00:00.000Z",
    },
  );
  if (!expense.success) throw new Error(expense.errors.join(" "));
  const settlement = createSettlementRecord(
    {
      debtorId: "remote-member-2",
      creditorId: "remote-member-1",
      amount: "1.00",
    },
    group,
    [expense.value],
    {
      createId: () => "remote-settlement-event",
      now: () => "2026-03-22T01:00:00.000Z",
    },
  );
  if (!settlement.success) throw new Error(settlement.errors.join(" "));
  const bundle = createGroupBundle(
    group,
    [...groupRecords, expense.value, settlement.value],
    "2026-03-22T12:00:00.000Z",
  );
  if (!bundle.success) throw new Error(bundle.errors.join(" "));
  return serializeGroupBundle(bundle.value);
}

function decodeSourceRecords(source: string): GroupBundleRecord[] {
  const decoded = JSON.parse(source) as { records: GroupBundleRecord[] };
  return decoded.records;
}
