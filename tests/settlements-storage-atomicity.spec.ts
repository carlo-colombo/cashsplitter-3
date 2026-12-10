import { expect, test } from "@playwright/test";
import { IDBFactory } from "fake-indexeddb";
import {
  createEqualExpenseRecord,
  createSettlementRecord,
  type SettlementPostedRecord,
} from "../src/domain/expenses";
import { createGroupRepository } from "../src/storage/groups";

test("atomically appends a balanced settlement and preserves the expense record", async () => {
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

  const settlement = createSettlementRecord(
    { debtorId: debtor.id, creditorId: creditor.id, amount: "2.25" },
    group,
    await repository.listLedgerRecords(groupId),
    { createId: () => "settlement-event", now: factories.now },
  );
  expect(settlement.success).toBe(true);
  if (!settlement.success) return;

  const overpaidSettlement = {
    ...settlement.value,
    amount: 501,
    postings: settlement.value.postings.map((posting) => ({
      ...posting,
      amount: 501,
    })),
  };
  await expect(repository.postSettlement(overpaidSettlement)).rejects.toThrow(
    "The settlement cannot exceed the debtor's outstanding balance.",
  );
  await expect(repository.listLedgerRecords(groupId)).resolves.toEqual([
    expense.value,
  ]);

  const foreignMemberSettlement = {
    ...settlement.value,
    creditorId: "outside-group-member",
    postings: settlement.value.postings.map((posting) =>
      posting.memberId === creditor.id
        ? { ...posting, memberId: "outside-group-member" }
        : posting,
    ),
  };
  await expect(
    repository.postSettlement(foreignMemberSettlement),
  ).rejects.toThrow("Settlement people must belong to this group.");
  await expect(
    repository.postSettlement({
      ...settlement.value,
      postings: settlement.value.postings.map((posting) =>
        posting.side === "debit"
          ? { ...posting, amount: posting.amount + 1 }
          : posting,
      ),
    }),
  ).rejects.toThrow("Settlement postings must balance and match the event.");
  await expect(repository.listLedgerRecords(groupId)).resolves.toEqual([
    expense.value,
  ]);

  await repository.postSettlement(settlement.value);
  const reloadedRepository = createGroupRepository(databaseFactory);
  const history = await reloadedRepository.listLedgerRecords(groupId);
  expect(history).toEqual([expense.value, settlement.value]);
  expect(await reloadedRepository.listExpenses(groupId)).toEqual([
    expense.value,
  ]);
  await expect(
    reloadedRepository.postSettlement(settlement.value),
  ).rejects.toThrow();
  await expect(reloadedRepository.listLedgerRecords(groupId)).resolves.toEqual(
    history,
  );
});

test("rejects settlement amounts above the creditor's outstanding balance", async () => {
  const repository = createGroupRepository(new IDBFactory());
  let id = 0;
  const factories = {
    createId: () => `record-${id++}`,
    now: () => "2026-03-22T12:00:00.000Z",
  };
  const groupId = await repository.createGroup(
    {
      name: "Weekend",
      currency: "EUR",
      minorUnitDigits: 2,
      memberNames: ["Alex", "Blair", "Casey"],
    },
    factories,
  );
  const group = (await repository.listGroups())[0];
  const alex = group.members.find(({ name }) => name === "Alex");
  const blair = group.members.find(({ name }) => name === "Blair");
  const casey = group.members.find(({ name }) => name === "Casey");
  if (!alex || !blair || !casey) throw new Error("Group members are missing.");

  for (const [description, payerId] of [
    ["Taxi", casey.id],
    ["Snacks", alex.id],
  ]) {
    const expense = createEqualExpenseRecord(
      {
        description,
        amount: "10.00",
        date: "2026-03-22",
        payerId,
      },
      group,
      factories,
    );
    expect(expense.success).toBe(true);
    if (!expense.success) return;
    await repository.postExpense(expense.value);
  }

  const overpaidCreditor: SettlementPostedRecord = {
    id: "overpaid-creditor-settlement",
    groupId,
    type: "settlement-posted",
    schemaVersion: 1,
    recordedAt: factories.now(),
    debtorId: blair.id,
    creditorId: casey.id,
    amount: 400,
    currency: group.currency,
    minorUnitDigits: group.minorUnitDigits,
    postings: [
      { memberId: casey.id, side: "debit", amount: 400 },
      { memberId: blair.id, side: "credit", amount: 400 },
    ],
  };
  await expect(repository.postSettlement(overpaidCreditor)).rejects.toThrow(
    "The settlement cannot exceed the creditor's outstanding balance.",
  );
  await expect(repository.listLedgerRecords(groupId)).resolves.toHaveLength(2);
});
