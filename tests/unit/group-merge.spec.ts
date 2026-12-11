import { expect, test } from "vitest";
import { IDBFactory } from "fake-indexeddb";
import {
  confirmGroupMergeCommand,
  previewGroupMergeCommand,
} from "../../src/application/group-import";
import {
  createEqualExpenseRecord,
  createSettlementRecord,
  type ExpensePostedRecord,
} from "../../src/domain/expenses";
import { planGroupMerge } from "../../src/domain/group-merge";
import type { GroupRecord, GroupSummary } from "../../src/domain/groups";
import {
  createGroupBundle,
  type GroupBundleRecord,
  serializeGroupBundle,
} from "../../src/share/group-bundle";
import { createGroupRepository } from "../../src/storage/groups";

const databaseName = "cashsplitter";
const recordStoreName = "records";

test("classifies exact canonical duplicates, missing records, and ID/content conflicts", () => {
  const groupRecord: GroupRecord = {
    id: "group-record",
    groupId: "group-1",
    type: "group-created",
    schemaVersion: 1,
    recordedAt: "2026-03-22T00:00:00.000Z",
    name: "Weekend",
    currency: "EUR",
    minorUnitDigits: 2,
  };
  const memberRecord: GroupRecord = {
    id: "member-record",
    groupId: "group-1",
    type: "member-added",
    schemaVersion: 1,
    recordedAt: "2026-03-22T00:00:00.000Z",
    member: { id: "member-1", name: "Alex" },
  };
  const missingRecord: GroupRecord = {
    id: "new-member-record",
    groupId: "group-1",
    type: "member-added",
    schemaVersion: 1,
    recordedAt: "2026-03-23T00:00:00.000Z",
    member: { id: "member-2", name: "Sam" },
  };
  const contentConflict = {
    ...memberRecord,
    member: { id: "member-1", name: "Taylor" },
  };
  const reorderedDuplicate = Object.fromEntries(
    Object.entries(groupRecord).reverse(),
  ) as GroupRecord;

  expect(
    planGroupMerge(
      "group-1",
      [reorderedDuplicate, missingRecord, contentConflict],
      [groupRecord, memberRecord],
    ),
  ).toEqual({
    additions: [missingRecord],
    duplicates: [reorderedDuplicate],
    conflicts: [
      {
        id: "member-record",
        type: "member-added",
        reason: "record-content",
      },
    ],
  });
  expect(
    planGroupMerge("group-1", [memberRecord, memberRecord], [groupRecord]),
  ).toMatchObject({
    conflicts: [
      {
        id: "member-record",
        reason: "duplicate-incoming-id",
      },
    ],
  });
});

test("rejects replacement group and member identities under new record IDs", () => {
  const existing: GroupRecord[] = [
    {
      id: "group-record",
      groupId: "group-1",
      type: "group-created",
      schemaVersion: 1,
      recordedAt: "2026-03-22T00:00:00.000Z",
      name: "Weekend",
      currency: "EUR",
      minorUnitDigits: 2,
    },
    {
      id: "member-record",
      groupId: "group-1",
      type: "member-added",
      schemaVersion: 1,
      recordedAt: "2026-03-22T00:00:00.000Z",
      member: { id: "member-1", name: "Alex" },
    },
  ];
  const incoming: GroupRecord[] = [
    { ...existing[0], id: "replacement-group-record" },
    {
      ...existing[1],
      id: "replacement-member-record",
    },
  ];

  expect(planGroupMerge("group-1", incoming, existing)).toMatchObject({
    additions: [],
    duplicates: [],
    conflicts: [
      {
        id: "replacement-group-record",
        reason: "group-identity",
      },
      {
        id: "replacement-member-record",
        reason: "member-identity",
      },
    ],
  });
});

test("previews record-ID collisions with other local groups as conflicts", async () => {
  const repository = createGroupRepository(new IDBFactory());
  const { group, baseRecords, createExpense } =
    await makeStoredGroup(repository);
  const ids = ["other-group", "cross-group-record", "other-member"];
  await repository.createGroup(
    {
      name: "Other group",
      currency: "EUR",
      minorUnitDigits: 2,
      memberNames: ["Pat"],
    },
    {
      createId: () => ids.shift() ?? "unexpected-id",
      now: () => "2026-03-22T00:00:00.000Z",
    },
  );
  const incomingExpense = createExpense("cross-group-record", "Taxi", "5.00");
  const source = bundleSource(group, [...baseRecords, incomingExpense]);

  await expect(
    previewGroupMergeCommand(repository, source),
  ).resolves.toMatchObject({
    success: true,
    value: {
      additions: [],
      conflicts: [{ id: "cross-group-record", reason: "record-content" }],
    },
  });
  await expect(
    confirmGroupMergeCommand(repository, source),
  ).resolves.toMatchObject({
    success: false,
    errors: ["The merge is blocked by 1 record conflict."],
  });
  await expect(repository.listExpenses(group.id)).resolves.toEqual([]);
});

test("previews without writes, appends only missing records, and is idempotent", async () => {
  const databaseFactory = new IDBFactory();
  const repository = createGroupRepository(databaseFactory);
  const { group, baseRecords, createExpense } =
    await makeStoredGroup(repository);
  const localExpense = createExpense("expense-existing", "Dinner", "10.00");
  await repository.postExpense(localExpense);
  const incomingExpense = createExpense("expense-new", "Taxi", "5.00");
  const source = bundleSource(group, [
    ...baseRecords,
    localExpense,
    incomingExpense,
  ]);

  const preview = await previewGroupMergeCommand(repository, source);
  expect(preview).toMatchObject({
    success: true,
    value: {
      groupId: group.id,
      additions: [{ id: "expense-new", summary: "Taxi · 2026-03-22 · €5.00" }],
      duplicates: [
        { id: "group-record", type: "group-created", summary: "Group created" },
        {
          id: "member-record",
          type: "member-added",
          summary: "Person added: Alex",
        },
        {
          id: "expense-existing",
          type: "expense-posted",
          summary: "Dinner · 2026-03-22 · €10.00",
        },
      ],
      conflicts: [],
    },
  });
  expect(await repository.listExpenses(group.id)).toEqual([localExpense]);

  await expect(
    confirmGroupMergeCommand(repository, source),
  ).resolves.toMatchObject({
    success: true,
    value: { groupId: group.id },
  });
  expect((await repository.listExpenses(group.id)).map(({ id }) => id)).toEqual(
    ["expense-existing", "expense-new"],
  );

  const repeated = await previewGroupMergeCommand(repository, source);
  expect(repeated).toMatchObject({
    success: true,
    value: { additions: [], conflicts: [] },
  });
  if (repeated.success) expect(repeated.value.duplicates).toHaveLength(4);
  await expect(
    confirmGroupMergeCommand(repository, source),
  ).resolves.toMatchObject({
    success: true,
  });
  expect((await repository.listExpenses(group.id)).map(({ id }) => id)).toEqual(
    ["expense-existing", "expense-new"],
  );
});

test("classifies and preserves existing settlement records during merge", async () => {
  const repository = createGroupRepository(new IDBFactory());
  let id = 0;
  const factories = {
    createId: () => `record-${id++}`,
    now: () => "2026-03-22T12:00:00.000Z",
  };
  const groupId = await repository.createGroup(
    {
      name: "Settlement merge",
      currency: "EUR",
      minorUnitDigits: 2,
      memberNames: ["Alex", "Sam"],
    },
    factories,
  );
  const group = (await repository.listGroups())[0];
  const existingExpense = createEqualExpenseRecord(
    {
      description: "Dinner",
      amount: "10.00",
      date: "2026-03-22",
      payerId: group.members[0].id,
    },
    group,
    { createId: () => "settled-expense", now: factories.now },
  );
  expect(existingExpense.success).toBe(true);
  if (!existingExpense.success) return;
  await repository.postExpense(existingExpense.value);
  const settlement = createSettlementRecord(
    {
      debtorId: group.members[1].id,
      creditorId: group.members[0].id,
      amount: "1.00",
    },
    group,
    await repository.listLedgerRecords(groupId),
    { createId: () => "existing-settlement", now: factories.now },
  );
  expect(settlement.success).toBe(true);
  if (!settlement.success) return;
  await repository.postSettlement(settlement.value);

  const incomingExpense = createEqualExpenseRecord(
    {
      description: "Taxi",
      amount: "5.00",
      date: "2026-03-22",
      payerId: group.members[1].id,
    },
    group,
    { createId: () => "incoming-expense", now: factories.now },
  );
  expect(incomingExpense.success).toBe(true);
  if (!incomingExpense.success) return;
  const source = bundleSource(group, [
    ...(await repository.listGroupRecords(groupId)),
    ...(await repository.listLedgerRecords(groupId)),
    incomingExpense.value,
  ]);

  const preview = await previewGroupMergeCommand(repository, source);
  expect(preview.success).toBe(true);
  if (!preview.success) return;
  expect(preview.value.additions.map(({ id }) => id)).toEqual([
    "incoming-expense",
  ]);
  expect(preview.value.duplicates.map(({ id }) => id)).toContain(
    "existing-settlement",
  );
  expect(preview.value.conflicts).toEqual([]);

  await expect(
    confirmGroupMergeCommand(repository, source),
  ).resolves.toMatchObject({ success: true });
  expect(
    (await repository.listLedgerRecords(groupId))
      .map(({ id }) => id)
      .toSorted(),
  ).toEqual(["existing-settlement", "incoming-expense", "settled-expense"]);
});

test("blocks the whole batch when any matching ID has different content", async () => {
  const repository = createGroupRepository(new IDBFactory());
  const { group, baseRecords, createExpense } =
    await makeStoredGroup(repository);
  const originalExpense = createExpense("expense-existing", "Dinner", "10.00");
  await repository.postExpense(originalExpense);
  const conflictingExpense = {
    ...originalExpense,
    description: "Changed dinner",
  };
  const missingExpense = createExpense("expense-new", "Taxi", "5.00");
  const source = bundleSource(group, [
    ...baseRecords,
    conflictingExpense,
    missingExpense,
  ]);

  const preview = await previewGroupMergeCommand(repository, source);
  expect(preview).toMatchObject({
    success: true,
    value: {
      additions: [{ id: "expense-new" }],
      conflicts: [
        {
          id: "expense-existing",
          type: "expense-posted",
          reason: "record-content",
        },
      ],
    },
  });
  await expect(
    confirmGroupMergeCommand(repository, source),
  ).resolves.toMatchObject({
    success: false,
    errors: ["The merge is blocked by 1 record conflict."],
  });
  expect(await repository.listExpenses(group.id)).toEqual([originalExpense]);
});

test("rechecks IDs inside the IndexedDB write transaction and rolls back all additions", async () => {
  const databaseFactory = new IDBFactory();
  const repository = createGroupRepository(databaseFactory);
  const { group, baseRecords } = await makeStoredGroup(repository);
  const newMemberRecords: GroupRecord[] = [
    {
      id: "new-member-event-1",
      groupId: group.id,
      type: "member-added",
      schemaVersion: 1,
      recordedAt: "2026-03-23T00:00:00.000Z",
      member: { id: "new-member-1", name: "Sam" },
    },
    {
      id: "new-member-event-2",
      groupId: group.id,
      type: "member-added",
      schemaVersion: 1,
      recordedAt: "2026-03-23T00:01:00.000Z",
      member: { id: "new-member-2", name: "Taylor" },
    },
  ];
  const source = bundleSource(group, [...baseRecords, ...newMemberRecords]);
  await expect(
    previewGroupMergeCommand(repository, source),
  ).resolves.toMatchObject({
    success: true,
    value: {
      additions: [{ id: "new-member-event-1" }, { id: "new-member-event-2" }],
    },
  });

  await addRawRecord(databaseFactory, {
    id: "new-member-event-2",
    groupId: group.id,
    type: "member-added",
    schemaVersion: 1,
    recordedAt: "2026-03-23T00:01:00.000Z",
    member: { id: "new-member-2", name: "Different name" },
  });
  const before = await readStoredRecords(databaseFactory);
  const groupsBefore = await repository.listGroups();
  const bundleRecords = JSON.parse(source) as { records: GroupBundleRecord[] };
  await expect(
    repository.mergeGroupRecords(group.id, bundleRecords.records),
  ).rejects.toThrow("The merge is blocked by 1 record conflict.");
  expect(await readStoredRecords(databaseFactory)).toEqual(before);
  expect(await repository.listGroups()).toEqual(groupsBefore);
});

async function makeStoredGroup(
  repository: ReturnType<typeof createGroupRepository>,
) {
  const ids = ["group-1", "group-record", "member-record", "member-1"];
  let nextId = 0;
  await repository.createGroup(
    {
      name: "Weekend",
      currency: "EUR",
      minorUnitDigits: 2,
      memberNames: ["Alex"],
    },
    {
      createId: () => ids[nextId++] ?? "unexpected-id",
      now: () => "2026-03-22T00:00:00.000Z",
    },
  );
  const group = (await repository.listGroups())[0];
  const baseRecords = await repository.listGroupRecords(group.id);
  const createExpense = (
    id: string,
    description: string,
    amount: string,
  ): ExpensePostedRecord => {
    const result = createEqualExpenseRecord(
      {
        description,
        amount,
        date: "2026-03-22",
        payerId: group.members[0].id,
      },
      group,
      { createId: () => id, now: () => "2026-03-22T00:00:00.000Z" },
    );
    if (!result.success) throw new Error(result.errors.join(" "));
    return result.value;
  };
  return { group, baseRecords, createExpense };
}

function bundleSource(
  group: GroupSummary,
  records: readonly GroupBundleRecord[],
): string {
  const bundle = createGroupBundle(group, records, "2026-03-23T00:00:00.000Z");
  if (!bundle.success) throw new Error(bundle.errors.join(" "));
  return serializeGroupBundle(bundle.value);
}

async function addRawRecord(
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

async function readStoredRecords(
  databaseFactory: IDBFactory,
): Promise<Array<GroupRecord | ExpensePostedRecord>> {
  const database = await openDatabase(databaseFactory);
  const records = await new Promise<Array<GroupRecord | ExpensePostedRecord>>(
    (resolve, reject) => {
      const request = database
        .transaction(recordStoreName, "readonly")
        .objectStore(recordStoreName)
        .getAll();
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    },
  );
  database.close();
  return records;
}

function openDatabase(databaseFactory: IDBFactory): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = databaseFactory.open(databaseName, 2);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}
