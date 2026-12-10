import { expect, test } from "@playwright/test";
import { IDBFactory } from "fake-indexeddb";
import {
  postCustomSplitCommand,
  postMultiPayerExpenseCommand,
} from "../src/application/expenses";
import {
  createCustomSplitExpenseRecord,
  createEqualExpenseRecord,
  createMultiPayerExpenseRecord,
  createRatioExpenseRecord,
  createSelectedEqualExpenseRecord,
} from "../src/domain/expenses";
import { createGroupRepository } from "../src/storage/groups";

const databaseName = "cashsplitter";
const recordStoreName = "records";

test("atomically appends a group-scoped expense and reloads the immutable event", async () => {
  const databaseFactory = new IDBFactory();
  const repository = createGroupRepository(databaseFactory);
  let nextId = 0;
  const factories = {
    createId: () => `record-${nextId++}`,
    now: () => "2026-03-22T12:00:00.000Z",
  };
  const groupId = await repository.createGroup(
    {
      name: "Weekend",
      currency: "USD",
      minorUnitDigits: 2,
      memberNames: ["Alex", "Blair", "Casey"],
    },
    factories,
  );
  const group = (await repository.listGroups()).find(
    (candidate) => candidate.id === groupId,
  );
  expect(group).toBeDefined();
  if (!group) return;

  const expense = createEqualExpenseRecord(
    {
      description: "Dinner",
      amount: "10.00",
      date: "2026-03-22",
      payerId: group.members[0].id,
    },
    group,
    { createId: () => "expense-1", now: factories.now },
  );
  expect(expense.success).toBe(true);
  if (!expense.success) return;

  const outsideMemberExpense = {
    ...expense.value,
    allocations: expense.value.allocations.map((allocation, index) =>
      index === 0
        ? { ...allocation, memberId: "outside-group-member" }
        : allocation,
    ),
    postings: expense.value.postings.map((posting, index) =>
      index === 0 ? { ...posting, memberId: "outside-group-member" } : posting,
    ),
  };
  await expect(repository.postExpense(outsideMemberExpense)).rejects.toThrow(
    "Expense people must belong to this group.",
  );
  await expect(repository.listExpenses(groupId)).resolves.toEqual([]);

  await repository.postExpense(expense.value);
  const reloadedRepository = createGroupRepository(databaseFactory);
  await expect(reloadedRepository.listExpenses(groupId)).resolves.toEqual([
    expense.value,
  ]);

  await expect(
    repository.postExpense({ ...expense.value, description: "Changed" }),
  ).rejects.toThrow();
  await expect(reloadedRepository.listExpenses(groupId)).resolves.toEqual([
    expense.value,
  ]);
});

test("stores only selected member postings and rejects an unbalanced expense", async () => {
  const databaseFactory = new IDBFactory();
  const repository = createGroupRepository(databaseFactory);
  let nextId = 0;
  const factories = {
    createId: () => `record-${nextId++}`,
    now: () => "2026-03-22T12:00:00.000Z",
  };
  const groupId = await repository.createGroup(
    {
      name: "Selected dinner",
      currency: "USD",
      minorUnitDigits: 2,
      memberNames: ["Alex", "Blair", "Casey"],
    },
    factories,
  );
  const group = (await repository.listGroups()).find(
    (candidate) => candidate.id === groupId,
  );
  expect(group).toBeDefined();
  if (!group) return;

  const selectedIds = group.members.slice(0, 2).map(({ id }) => id);
  const expense = createSelectedEqualExpenseRecord(
    {
      description: "Dinner",
      amount: "10.01",
      date: "2026-03-22",
      payerId: selectedIds[0],
      beneficiaryIds: selectedIds,
    },
    group,
    { createId: () => "selected-expense", now: factories.now },
  );
  expect(expense.success).toBe(true);
  if (!expense.success) return;

  const unbalancedExpense = {
    ...expense.value,
    postings: expense.value.postings.map((posting) =>
      posting.side === "debit"
        ? { ...posting, amount: posting.amount + 1 }
        : posting,
    ),
  };
  await expect(repository.postExpense(unbalancedExpense)).rejects.toThrow(
    "Expense allocations and postings must balance.",
  );
  const unselectedPostingExpense = {
    ...expense.value,
    postings: expense.value.postings.map((posting) =>
      posting.side === "debit"
        ? { ...posting, memberId: group.members[2].id }
        : posting,
    ),
  };
  await expect(
    repository.postExpense(unselectedPostingExpense),
  ).rejects.toThrow("Expense allocations and postings must balance.");
  await expect(repository.listExpenses(groupId)).resolves.toEqual([]);
  await repository.postExpense(expense.value);
  const [stored] = await repository.listExpenses(groupId);
  expect(stored.allocations.map(({ memberId }) => memberId)).toEqual(
    selectedIds.toSorted(),
  );
  expect(
    stored.postings
      .filter(({ side }) => side === "debit")
      .map(({ memberId }) => memberId),
  ).toEqual(selectedIds.toSorted());
  expect(stored.postings.map(({ memberId }) => memberId)).not.toContain(
    group.members[2].id,
  );
  expect(stored).toEqual(expense.value);
});

test("atomically stores only ratio allocations that match safe integer weights", async () => {
  const databaseFactory = new IDBFactory();
  const repository = createGroupRepository(databaseFactory);
  let nextId = 0;
  const factories = {
    createId: () => `record-${nextId++}`,
    now: () => "2026-03-22T12:00:00.000Z",
  };
  const groupId = await repository.createGroup(
    {
      name: "Ratio dinner",
      currency: "USD",
      minorUnitDigits: 2,
      memberNames: ["Alex", "Blair", "Casey"],
    },
    factories,
  );
  const group = (await repository.listGroups())[0];
  const selectedIds = group.members.slice(0, 2).map(({ id }) => id);
  const expense = createRatioExpenseRecord(
    {
      description: "Dinner",
      amount: "10.01",
      date: "2026-03-22",
      payerId: selectedIds[0],
      ratios: [
        { memberId: selectedIds[0], weight: 2 },
        { memberId: selectedIds[1], weight: 1 },
      ],
    },
    group,
    { createId: () => "ratio-expense", now: factories.now },
  );
  expect(expense.success).toBe(true);
  if (!expense.success) return;

  await expect(
    repository.postExpense({
      ...expense.value,
      ratios: expense.value.ratios?.map(({ memberId }) => ({
        memberId,
        weight: 1,
      })),
    }),
  ).rejects.toThrow("Expense allocations and postings must balance.");
  await expect(repository.listExpenses(groupId)).resolves.toEqual([]);

  await repository.postExpense(expense.value);
  await expect(
    createGroupRepository(databaseFactory).listExpenses(groupId),
  ).resolves.toEqual([expense.value]);
  await expect(
    repository.postExpense({
      ...expense.value,
      ratios: [{ memberId: selectedIds[0], weight: 0 }],
    }),
  ).rejects.toThrow("Expense allocations and postings must balance.");
  await expect(repository.listExpenses(groupId)).resolves.toEqual([
    expense.value,
  ]);
});

test("rejects a one-cent custom mismatch without writing and stores exact custom shares", async () => {
  const databaseFactory = new IDBFactory();
  const repository = createGroupRepository(databaseFactory);
  let nextId = 0;
  const factories = {
    createId: () => `record-${nextId++}`,
    now: () => "2026-03-22T12:00:00.000Z",
  };
  const groupId = await repository.createGroup(
    {
      name: "Custom split",
      currency: "USD",
      minorUnitDigits: 2,
      memberNames: ["Alex", "Blair"],
    },
    factories,
  );
  const group = (await repository.listGroups())[0];
  const before = await repository.listAllRecords();
  const input = {
    description: "Custom dinner",
    amount: "10.00",
    date: "2026-03-22",
    payerId: group.members[0].id,
  };

  await expect(
    postCustomSplitCommand(
      repository,
      groupId,
      {
        ...input,
        allocations: [
          { memberId: group.members[0].id, amount: 500 },
          { memberId: group.members[1].id, amount: 499 },
        ],
      },
      factories,
    ),
  ).resolves.toMatchObject({
    success: false,
    errors: ["Custom shares must total exactly the expense amount."],
  });
  expect(await repository.listAllRecords()).toEqual(before);

  const expense = createCustomSplitExpenseRecord(
    {
      ...input,
      allocations: [
        { memberId: group.members[0].id, amount: 700 },
        { memberId: group.members[1].id, amount: 300 },
      ],
    },
    group,
    { createId: () => "custom-expense", now: factories.now },
  );
  expect(expense.success).toBe(true);
  if (!expense.success) return;
  await repository.postExpense(expense.value);
  await expect(
    createGroupRepository(databaseFactory).listExpenses(groupId),
  ).resolves.toEqual([expense.value]);

  const invalidCustom = {
    ...expense.value,
    allocations: expense.value.allocations.map((allocation) => ({
      ...allocation,
      amount: allocation.memberId === group.members[0].id ? 0 : 1000,
    })),
    postings: expense.value.postings
      .map((posting) =>
        posting.side === "debit"
          ? {
              ...posting,
              amount: posting.memberId === group.members[0].id ? 1000 : 0,
            }
          : posting,
      )
      .filter((posting) => posting.side !== "debit" || posting.amount > 0),
  };
  await expect(repository.postExpense(invalidCustom)).rejects.toThrow(
    "Expense allocations and postings must balance.",
  );
  await expect(repository.listExpenses(groupId)).resolves.toEqual([
    expense.value,
  ]);
});

test("rejects an expense whose group currency precision no longer matches storage", async () => {
  const databaseFactory = new IDBFactory();
  const repository = createGroupRepository(databaseFactory);
  let nextId = 0;
  const groupId = await repository.createGroup(
    {
      name: "Zero-decimal currency",
      currency: "JPY",
      minorUnitDigits: 0,
      memberNames: ["Alex"],
    },
    {
      createId: () => `record-${nextId++}`,
      now: () => "2026-03-22T12:00:00.000Z",
    },
  );
  const group = (await repository.listGroups()).find(
    (candidate) => candidate.id === groupId,
  );
  expect(group).toBeDefined();
  if (!group) return;
  const expense = createEqualExpenseRecord(
    {
      description: "Lunch",
      amount: "100",
      date: "2026-03-22",
      payerId: group.members[0].id,
    },
    { ...group, minorUnitDigits: 2 },
    {
      createId: () => "bad-precision-expense",
      now: () => "2026-03-22T12:00:00.000Z",
    },
  );
  expect(expense.success).toBe(true);
  if (!expense.success) return;

  await expect(repository.postExpense(expense.value)).rejects.toThrow(
    "Choose a saved group with matching currency precision.",
  );
  await expect(repository.listExpenses(groupId)).resolves.toEqual([]);
});

test("the expense store remains the existing append-only records store", async () => {
  const databaseFactory = new IDBFactory();
  const repository = createGroupRepository(databaseFactory);
  await repository.listGroups();
  const database = await openDatabase(databaseFactory);
  expect([...database.objectStoreNames]).toEqual([recordStoreName]);
  database.close();
});

function openDatabase(databaseFactory: IDBFactory): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = databaseFactory.open(databaseName, 2);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

test("atomically posts one multi-payer expense and rejects an invalid payer sum", async () => {
  const databaseFactory = new IDBFactory();
  const repository = createGroupRepository(databaseFactory);
  let nextId = 0;
  const factories = {
    createId: () => `record-${nextId++}`,
    now: () => "2026-03-22T12:00:00.000Z",
  };
  const groupId = await repository.createGroup(
    {
      name: "Multi-payer weekend",
      currency: "USD",
      minorUnitDigits: 2,
      memberNames: ["Alex", "Blair", "Casey"],
    },
    factories,
  );
  const group = (await repository.listGroups()).find(
    (candidate) => candidate.id === groupId,
  );
  expect(group).toBeDefined();
  if (!group) return;
  const [alex, blair] = group.members;
  const input = {
    description: "Group dinner",
    amount: "100.00",
    date: "2026-03-22",
    payers: [
      { memberId: alex.id, amount: 6000 },
      { memberId: blair.id, amount: 4000 },
    ],
    splitMethod: "equal" as const,
  };
  const before = await repository.listAllRecords();

  await expect(
    postMultiPayerExpenseCommand(
      repository,
      groupId,
      {
        ...input,
        payers: [
          { memberId: alex.id, amount: 6000 },
          { memberId: blair.id, amount: 3999 },
        ],
      },
      factories,
    ),
  ).resolves.toMatchObject({
    success: false,
    errors: ["Payer contributions must total exactly the expense amount."],
  });
  expect(await repository.listAllRecords()).toEqual(before);

  const expense = createMultiPayerExpenseRecord(input, group, {
    createId: () => "multi-expense",
    now: factories.now,
  });
  expect(expense.success).toBe(true);
  if (!expense.success) return;
  await repository.postExpense(expense.value);
  await expect(
    createGroupRepository(databaseFactory).listExpenses(groupId),
  ).resolves.toEqual([expense.value]);

  const mismatchedPayers = {
    ...expense.value,
    payers: expense.value.payers?.map((payer, index) =>
      index === 0 ? { ...payer, amount: payer.amount - 1 } : payer,
    ),
  };
  await expect(repository.postExpense(mismatchedPayers)).rejects.toThrow(
    "Expense allocations and postings must balance.",
  );
  await expect(repository.listExpenses(groupId)).resolves.toEqual([
    expense.value,
  ]);
});
