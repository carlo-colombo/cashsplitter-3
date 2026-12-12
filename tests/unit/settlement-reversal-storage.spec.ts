import { IDBFactory } from "fake-indexeddb";
import { expect, test } from "vitest";
import {
  createEqualExpenseRecord,
  createSettlementRecord,
  createSettlementReversal,
  projectExpenseBalances,
} from "../../src/domain/expenses";
import { createGroupRepository } from "../../src/storage/groups";

test("appends one settlement reversal and restores the pre-settlement balances", async () => {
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
      memberNames: ["Alex", "Blair"],
    },
    factories,
  );
  const group = (await repository.listGroups())[0];
  const [creditor, debtor] = group.members;
  const expense = createEqualExpenseRecord(
    {
      description: "Dinner",
      amount: "10.00",
      date: "2026-03-22",
      payerId: creditor.id,
    },
    group,
    { createId: () => "expense-event", now: factories.now },
  );
  expect(expense.success).toBe(true);
  if (!expense.success) return;
  await repository.postExpense(expense.value);
  const beforeSettlement = projectExpenseBalances(
    [expense.value],
    groupId,
    group.members,
  );

  const settlement = createSettlementRecord(
    { debtorId: debtor.id, creditorId: creditor.id, amount: "2.25" },
    group,
    await repository.listLedgerRecords(groupId),
    { createId: () => "settlement-event", now: factories.now },
  );
  expect(settlement.success).toBe(true);
  if (!settlement.success) return;
  await repository.postSettlement(settlement.value);

  const reversal = createSettlementReversal(
    { settlementId: settlement.value.id },
    group,
    await repository.listLedgerRecords(groupId),
    { createId: () => "reversal-event", now: factories.now },
  );
  expect(reversal.success).toBe(true);
  if (!reversal.success) return;
  await repository.postSettlementReversal(reversal.value.reversal);

  const reloadedRepository = createGroupRepository(databaseFactory);
  const history = await reloadedRepository.listLedgerRecords(groupId);
  expect(history).toHaveLength(3);
  expect(history).toEqual(
    expect.arrayContaining([
      expense.value,
      settlement.value,
      reversal.value.reversal,
    ]),
  );
  expect(projectExpenseBalances(history, groupId, group.members)).toEqual(
    beforeSettlement,
  );

  await expect(
    reloadedRepository.postSettlementReversal({
      ...reversal.value.reversal,
      id: "duplicate-reversal",
    }),
  ).rejects.toThrow("This settlement is already reversed.");
  await expect(reloadedRepository.listLedgerRecords(groupId)).resolves.toEqual(
    history,
  );
});

test("rejects a reversal that references another group's settlement", async () => {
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
      memberNames: ["Alex", "Blair"],
    },
    factories,
  );
  await repository.createGroup(
    {
      name: "Second",
      currency: "USD",
      minorUnitDigits: 2,
      memberNames: ["Casey", "Drew"],
    },
    factories,
  );
  const groups = await repository.listGroups();
  const firstGroup = groups.find(({ id }) => id === firstGroupId);
  const secondGroup = groups.find(({ id }) => id !== firstGroupId);
  if (!firstGroup || !secondGroup) throw new Error("Groups were not saved.");

  const [creditor, debtor] = secondGroup.members;
  const expense = createEqualExpenseRecord(
    {
      description: "Foreign dinner",
      amount: "5.00",
      date: "2026-03-22",
      payerId: creditor.id,
    },
    secondGroup,
    { createId: () => "foreign-expense", now: factories.now },
  );
  expect(expense.success).toBe(true);
  if (!expense.success) return;
  await repository.postExpense(expense.value);
  const settlement = createSettlementRecord(
    { debtorId: debtor.id, creditorId: creditor.id, amount: "1.25" },
    secondGroup,
    await repository.listLedgerRecords(secondGroup.id),
    { createId: () => "foreign-settlement", now: factories.now },
  );
  expect(settlement.success).toBe(true);
  if (!settlement.success) return;
  await repository.postSettlement(settlement.value);

  const reversal = createSettlementReversal(
    { settlementId: settlement.value.id },
    firstGroup,
    await repository.listLedgerRecords(firstGroupId),
    { createId: () => "foreign-reversal", now: factories.now },
  );
  expect(reversal.success).toBe(false);

  await expect(
    repository.postSettlementReversal({
      id: "manual-foreign-reversal",
      groupId: firstGroupId,
      type: "settlement-reversed",
      schemaVersion: 1,
      recordedAt: "2026-03-23T00:00:00.000Z",
      reversesSettlementId: settlement.value.id,
      postings: settlement.value.postings.map((posting) => ({
        ...posting,
        side: posting.side === "debit" ? "credit" : "debit",
      })),
    }),
  ).rejects.toThrow("Choose a posted settlement from this group.");
  await expect(repository.listLedgerRecords(firstGroupId)).resolves.toEqual([]);
});
