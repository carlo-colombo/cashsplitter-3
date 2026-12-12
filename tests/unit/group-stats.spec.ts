import { expect, test } from "vitest";
import {
  type ExpenseAllocation,
  type ExpenseCorrectionRecord,
  type ExpensePostedRecord,
  inversePostings,
  type SettlementPostedRecord,
} from "../../src/domain/expenses";
import { groupStats } from "../../src/ui/group-stats";

const members = [
  { id: "alex", name: "Alex" },
  { id: "blair", name: "Blair" },
  { id: "casey", name: "Casey", archived: true },
];

function expense(
  id: string,
  total: number,
  payerId: string,
  allocations: ExpenseAllocation[],
): ExpensePostedRecord {
  return {
    id,
    groupId: "group-1",
    type: "expense-posted",
    schemaVersion: 1,
    recordedAt: "2026-03-22T00:00:00.000Z",
    date: "2026-03-22",
    description: id,
    total,
    currency: "USD",
    minorUnitDigits: 2,
    payers: [{ memberId: payerId, amount: total }],
    allocations,
    allocationMethod: "custom",
    postings: [
      ...allocations
        .filter(({ amount }) => amount > 0)
        .map(({ memberId, amount }) => ({
          memberId,
          side: "debit" as const,
          amount,
        })),
      { memberId: payerId, side: "credit", amount: total },
    ],
  };
}

function correction(
  id: string,
  reversesExpenseId: string,
  postings: ExpenseCorrectionRecord["postings"],
  replacementExpenseId?: string,
): ExpenseCorrectionRecord {
  return {
    id,
    groupId: "group-1",
    type: "expense-corrected",
    schemaVersion: 1,
    recordedAt: "2026-03-23T00:00:00.000Z",
    reversesExpenseId,
    ...(replacementExpenseId ? { replacementExpenseId } : {}),
    postings,
  };
}

function settlement(
  id: string,
  debtorId: string,
  creditorId: string,
  amount: number,
): SettlementPostedRecord {
  return {
    id,
    groupId: "group-1",
    type: "settlement-posted",
    schemaVersion: 1,
    recordedAt: "2026-03-24T00:00:00.000Z",
    debtorId,
    creditorId,
    amount,
    currency: "USD",
    minorUnitDigits: 2,
    postings: [
      { memberId: creditorId, side: "debit", amount },
      { memberId: debtorId, side: "credit", amount },
    ],
  };
}

test("returns zeroed stats for an empty ledger", () => {
  expect(groupStats([], "group-1", members)).toEqual({
    success: true,
    value: {
      expenseTotal: 0,
      expenseCount: 0,
      settlementTotal: 0,
      settlementCount: 0,
      biggestPayer: null,
      smallestPayer: null,
      outstandingDebits: 0,
      outstandingCredits: 0,
      averageExpense: 0,
    },
  });
});

test("summarizes expenses, settlements, payers, outstanding balances and average", () => {
  const dinner = expense("dinner", 1000, "alex", [
    { memberId: "alex", amount: 400 },
    { memberId: "blair", amount: 600 },
  ]);
  const taxi = expense("taxi", 3000, "blair", [
    { memberId: "blair", amount: 1000 },
    { memberId: "casey", amount: 2000 },
  ]);
  const settle = settlement("settle", "casey", "alex", 600);

  expect(groupStats([dinner, taxi, settle], "group-1", members)).toEqual({
    success: true,
    value: {
      expenseTotal: 4000,
      expenseCount: 2,
      settlementTotal: 600,
      settlementCount: 1,
      biggestPayer: { name: "Blair", amount: 3000 },
      smallestPayer: { name: "Alex", amount: 1000 },
      outstandingDebits: 1400,
      outstandingCredits: 1400,
      averageExpense: 2000,
    },
  });
});

test("breaks payer ties by name, including archived people", () => {
  const first = expense("first", 1000, "blair", [
    { memberId: "blair", amount: 1000 },
  ]);
  const second = expense("second", 1000, "alex", [
    { memberId: "alex", amount: 1000 },
  ]);
  const third = expense("third", 500, "casey", [
    { memberId: "casey", amount: 500 },
  ]);

  const stats = groupStats([first, second, third], "group-1", members);
  expect(stats.success && stats.value.biggestPayer).toEqual({
    name: "Alex",
    amount: 1000,
  });
  expect(stats.success && stats.value.smallestPayer).toEqual({
    name: "Casey",
    amount: 500,
  });
});

test("nets out corrections and counts their replacement", () => {
  const dinner = expense("dinner", 1000, "alex", [
    { memberId: "alex", amount: 1000 },
  ]);
  const replacement = expense("dinner-fixed", 1200, "blair", [
    { memberId: "blair", amount: 1200 },
  ]);
  const reverse = correction(
    "reverse-dinner",
    dinner.id,
    inversePostings(dinner.postings),
    replacement.id,
  );

  expect(
    groupStats([dinner, reverse, replacement], "group-1", members),
  ).toEqual({
    success: true,
    value: {
      expenseTotal: 1200,
      expenseCount: 1,
      settlementTotal: 0,
      settlementCount: 0,
      biggestPayer: { name: "Blair", amount: 1200 },
      smallestPayer: { name: "Blair", amount: 1200 },
      outstandingDebits: 0,
      outstandingCredits: 0,
      averageExpense: 1200,
    },
  });
});

test("passes a projection failure through with its errors", () => {
  const foreign = {
    ...expense("foreign", 1000, "alex", [{ memberId: "alex", amount: 1000 }]),
    groupId: "other",
  };
  expect(groupStats([foreign], "group-1", members)).toEqual({
    success: false,
    errors: ["Ledger history contains a record outside this group."],
  });
});
