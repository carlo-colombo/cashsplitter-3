import { expect, test } from "vitest";
import {
  type ExpenseCorrectionRecord,
  type ExpensePostedRecord,
  projectExpenseTotal,
  type SettlementPostedRecord,
} from "../../src/domain/expenses";

function expense(
  id: string,
  total: number,
  groupId = "group-1",
): ExpensePostedRecord {
  return {
    id,
    groupId,
    type: "expense-posted",
    schemaVersion: 1,
    recordedAt: "2026-03-22T00:00:00.000Z",
    date: "2026-03-22",
    description: id,
    total,
    currency: "USD",
    minorUnitDigits: 2,
    payers: [{ memberId: "member-a", amount: total }],
    allocations: [{ memberId: "member-a", amount: total }],
    allocationMethod: "equal",
    postings: [
      { memberId: "member-a", side: "debit", amount: total },
      { memberId: "member-a", side: "credit", amount: total },
    ],
  };
}

function correction(
  id: string,
  reversesExpenseId: string,
  postings: ExpenseCorrectionRecord["postings"],
  groupId = "group-1",
): ExpenseCorrectionRecord {
  return {
    id,
    groupId,
    type: "expense-corrected",
    schemaVersion: 1,
    recordedAt: "2026-03-23T00:00:00.000Z",
    reversesExpenseId,
    postings,
  };
}

function settlement(id: string, amount: number): SettlementPostedRecord {
  return {
    id,
    groupId: "group-1",
    type: "settlement-posted",
    schemaVersion: 1,
    recordedAt: "2026-03-24T00:00:00.000Z",
    debtorId: "member-b",
    creditorId: "member-a",
    amount,
    currency: "USD",
    minorUnitDigits: 2,
    postings: [
      { memberId: "member-a", side: "debit", amount },
      { memberId: "member-b", side: "credit", amount },
    ],
  };
}

test("totals posted expenses, nets out corrections, and ignores settlements", () => {
  expect(projectExpenseTotal([], "group-1")).toEqual({
    success: true,
    value: 0,
  });

  const dinner = expense("dinner", 1000);
  const taxi = expense("taxi", 2500);
  expect(projectExpenseTotal([dinner, taxi], "group-1")).toEqual({
    success: true,
    value: 3500,
  });

  const reversal = correction(
    "reverse-dinner",
    dinner.id,
    dinner.postings.map((posting) => ({
      ...posting,
      side: posting.side === "debit" ? "credit" : "debit",
    })),
  );
  expect(projectExpenseTotal([dinner, taxi, reversal], "group-1")).toEqual({
    success: true,
    value: 2500,
  });

  expect(
    projectExpenseTotal([dinner, taxi, settlement("settle", 500)], "group-1"),
  ).toEqual({ success: true, value: 3500 });

  const replacement = expense("dinner-fixed", 1200);
  const withReplacement = correction(
    "reverse-dinner",
    dinner.id,
    dinner.postings.map((posting) => ({
      ...posting,
      side: posting.side === "debit" ? "credit" : "debit",
    })),
  );
  withReplacement.replacementExpenseId = replacement.id;
  expect(
    projectExpenseTotal(
      [dinner, taxi, withReplacement, replacement],
      "group-1",
    ),
  ).toEqual({ success: true, value: 3700 });
});

test("rejects records from another group and unreadable corrections", () => {
  expect(
    projectExpenseTotal([expense("other", 500, "group-2")], "group-1"),
  ).toEqual({
    success: false,
    errors: ["Ledger history contains a record outside this group."],
  });

  expect(
    projectExpenseTotal([correction("orphan", "missing", [])], "group-1"),
  ).toEqual({
    success: false,
    errors: ["A correction must reference a posted expense in this group."],
  });
});
