import { expect, test } from "@playwright/test";
import { IDBFactory } from "fake-indexeddb";
import {
  createEqualExpenseRecord,
  createExpenseCorrection,
  type ExpenseCorrectionRecord,
  projectExpenseBalances,
} from "../src/domain/expenses";
import { createGroupRepository } from "../src/storage/groups";

test("atomically appends one reversal and replacement, then rejects a duplicate reversal", async () => {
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
  const group = (await repository.listGroups())[0];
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
  await repository.postExpense(expense.value);

  const correction = createExpenseCorrection(
    {
      expenseId: expense.value.id,
      replacement: {
        description: "Dinner corrected",
        amount: "12.00",
        date: "2026-03-22",
        payerId: group.members[0].id,
        beneficiaryIds: group.members.map(({ id }) => id),
      },
    },
    group,
    await repository.listLedgerRecords(groupId),
    {
      createId: (() => {
        let correctionId = 0;
        return () => `correction-${correctionId++}`;
      })(),
      now: () => "2026-03-23T00:00:00.000Z",
    },
  );
  expect(correction.success).toBe(true);
  if (!correction.success || !correction.value.replacement) return;

  await expect(
    repository.postExpenseCorrection(
      {
        ...correction.value.correction,
        id: "tampered-correction",
        postings: correction.value.correction.postings.map((posting, index) =>
          index === 0 ? { ...posting, amount: posting.amount + 1 } : posting,
        ),
      },
      correction.value.replacement,
    ),
  ).rejects.toThrow("exactly reverse the original expense");
  await expect(repository.listLedgerRecords(groupId)).resolves.toEqual([
    expense.value,
  ]);

  await expect(
    repository.postExpenseCorrection(
      { ...correction.value.correction, id: "foreign-correction" },
      {
        ...correction.value.replacement,
        groupId: "another-group",
      },
    ),
  ).rejects.toThrow();
  await expect(repository.listLedgerRecords(groupId)).resolves.toEqual([
    expense.value,
  ]);

  await repository.postExpenseCorrection(
    correction.value.correction,
    correction.value.replacement,
  );
  const reloadedRepository = createGroupRepository(databaseFactory);
  const history = await reloadedRepository.listLedgerRecords(groupId);
  expect(history).toHaveLength(3);
  expect(history).toEqual(
    expect.arrayContaining([
      expense.value,
      correction.value.correction,
      correction.value.replacement,
    ]),
  );
  expect(await reloadedRepository.listExpenses(groupId)).toEqual(
    expect.arrayContaining([expense.value, correction.value.replacement]),
  );

  const balances = projectExpenseBalances(
    await reloadedRepository.listLedgerRecords(groupId),
    groupId,
    group.members,
  );
  const replacementOnly = projectExpenseBalances(
    [correction.value.replacement],
    groupId,
    group.members,
  );
  expect(balances).toEqual(replacementOnly);

  const duplicate: ExpenseCorrectionRecord = {
    ...correction.value.correction,
    id: "duplicate-correction",
  };
  await expect(repository.postExpenseCorrection(duplicate)).rejects.toThrow(
    "This expense is already corrected.",
  );
  await expect(reloadedRepository.listLedgerRecords(groupId)).resolves.toEqual(
    expect.arrayContaining(history),
  );
});

test("rejects a correction that references another group's expense", async () => {
  const repository = createGroupRepository(new IDBFactory());
  let nextId = 0;
  const factories = {
    createId: () => `record-${nextId++}`,
    now: () => "2026-03-22T12:00:00.000Z",
  };
  const firstGroupId = await repository.createGroup(
    {
      name: "First",
      currency: "USD",
      minorUnitDigits: 2,
      memberNames: ["Alex"],
    },
    factories,
  );
  await repository.createGroup(
    {
      name: "Second",
      currency: "USD",
      minorUnitDigits: 2,
      memberNames: ["Blair"],
    },
    factories,
  );
  const groups = await repository.listGroups();
  const firstGroup = groups.find(({ id }) => id === firstGroupId);
  const secondGroup = groups.find(({ id }) => id !== firstGroupId);
  if (!firstGroup || !secondGroup) throw new Error("Groups were not saved.");

  const foreignExpense = createEqualExpenseRecord(
    {
      description: "Foreign dinner",
      amount: "5.00",
      date: "2026-03-22",
      payerId: secondGroup.members[0].id,
    },
    secondGroup,
    { createId: () => "foreign-expense", now: factories.now },
  );
  expect(foreignExpense.success).toBe(true);
  if (!foreignExpense.success) return;
  await repository.postExpense(foreignExpense.value);

  const correction = createExpenseCorrection(
    { expenseId: foreignExpense.value.id },
    firstGroup,
    await repository.listLedgerRecords(firstGroupId),
    { createId: () => "foreign-correction", now: factories.now },
  );
  expect(correction.success).toBe(false);

  const manual: ExpenseCorrectionRecord = {
    id: "manual-foreign-correction",
    groupId: firstGroupId,
    type: "expense-corrected",
    schemaVersion: 1,
    recordedAt: "2026-03-23T00:00:00.000Z",
    reversesExpenseId: foreignExpense.value.id,
    postings: foreignExpense.value.postings.map((posting) => ({
      ...posting,
      side: posting.side === "debit" ? "credit" : "debit",
    })),
  };
  await expect(repository.postExpenseCorrection(manual)).rejects.toThrow(
    "Choose a posted expense from this group.",
  );
  await expect(repository.listLedgerRecords(firstGroupId)).resolves.toEqual([]);
});
