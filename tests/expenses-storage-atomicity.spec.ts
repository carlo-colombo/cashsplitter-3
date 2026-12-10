import { expect, test } from "@playwright/test";
import { IDBFactory } from "fake-indexeddb";
import { createEqualExpenseRecord } from "../src/domain/expenses";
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
