import { expect, test } from "@playwright/test";
import {
  createEqualExpenseRecord,
  createSelectedEqualExpenseRecord,
  formatMinorUnits,
  parseMinorUnits,
  projectExpenseBalances,
  splitEqual,
} from "../src/domain/expenses";
import type { GroupSummary } from "../src/domain/groups";

const group: GroupSummary = {
  id: "trip-1",
  name: "Weekend",
  currency: "USD",
  minorUnitDigits: 2,
  members: [
    { id: "member-c", name: "Casey" },
    { id: "member-a", name: "Alex" },
    { id: "member-b", name: "Blair" },
  ],
};

test("parses decimal strings exactly using the group's saved currency precision", () => {
  expect(parseMinorUnits("10.00", 2)).toEqual({ success: true, value: 1000 });
  expect(parseMinorUnits(" 0.5 ", 2)).toEqual({ success: true, value: 50 });
  expect(parseMinorUnits("1.234", 3)).toEqual({ success: true, value: 1234 });
  expect(parseMinorUnits("10", 0)).toEqual({ success: true, value: 10 });
  expect(parseMinorUnits("1.005", 2).success).toBe(false);
  expect(parseMinorUnits("1.5", 0).success).toBe(false);
  expect(parseMinorUnits("1e2", 2).success).toBe(false);
  expect(parseMinorUnits("-1.00", 2).success).toBe(false);
  expect(parseMinorUnits("0.00", 2).success).toBe(false);
  expect(parseMinorUnits("90071992547409.92", 2).success).toBe(false);
  expect(parseMinorUnits("1.00", -1).success).toBe(false);
});

test("splits a positive safe total by stable member ID and assigns remainders deterministically", () => {
  const allocation = splitEqual(1000, ["member-c", "member-a", "member-b"]);
  expect(allocation).toEqual({
    success: true,
    value: [
      { memberId: "member-a", amount: 334 },
      { memberId: "member-b", amount: 333 },
      { memberId: "member-c", amount: 333 },
    ],
  });
  expect(splitEqual(2, ["c", "a", "b"])).toEqual({
    success: true,
    value: [
      { memberId: "a", amount: 1 },
      { memberId: "b", amount: 1 },
      { memberId: "c", amount: 0 },
    ],
  });
  expect(splitEqual(0, ["a"]).success).toBe(false);
  expect(splitEqual(Number.MAX_SAFE_INTEGER + 1, ["a"]).success).toBe(false);
  expect(splitEqual(1, []).success).toBe(false);
  expect(splitEqual(1, ["a", "a"]).success).toBe(false);
});

test("builds one balanced, group-scoped immutable expense journal", () => {
  const expense = createEqualExpenseRecord(
    {
      description: "Dinner",
      amount: "10.00",
      date: "2026-03-22",
      payerId: "member-b",
    },
    group,
    { createId: () => "expense-1", now: () => "2026-03-22T12:00:00.000Z" },
  );
  expect(expense.success).toBe(true);
  if (!expense.success) return;

  expect(expense.value).toMatchObject({
    id: "expense-1",
    groupId: "trip-1",
    type: "expense-posted",
    total: 1000,
    payer: { memberId: "member-b", amount: 1000 },
    allocationMethod: "equal",
  });
  expect(
    expense.value.allocations.map(({ memberId, amount }) => [memberId, amount]),
  ).toEqual([
    ["member-a", 334],
    ["member-b", 333],
    ["member-c", 333],
  ]);
  expect(
    expense.value.postings
      .filter(({ side }) => side === "debit")
      .reduce((sum, { amount }) => sum + amount, 0),
  ).toBe(1000);
  expect(
    expense.value.postings
      .filter(({ side }) => side === "credit")
      .reduce((sum, { amount }) => sum + amount, 0),
  ).toBe(1000);

  expect(
    createEqualExpenseRecord(
      {
        description: "Outside payer",
        amount: "1.00",
        date: "2026-03-22",
        payerId: "another-group-member",
      },
      group,
      { createId: () => "unused", now: () => "unused" },
    ),
  ).toMatchObject({
    success: false,
    errors: ["Choose a payer from this group."],
  });
  expect(
    createEqualExpenseRecord(
      {
        description: "Invalid date",
        amount: "1.00",
        date: "2026-02-30",
        payerId: "member-a",
      },
      group,
      { createId: () => "unused", now: () => "unused" },
    ).success,
  ).toBe(false);
});

test("splits the selected group members and rejects empty, duplicate, or foreign beneficiaries", () => {
  const expense = createSelectedEqualExpenseRecord(
    {
      description: "Lunch",
      amount: "10.01",
      date: "2026-03-22",
      payerId: "member-b",
      beneficiaryIds: ["member-c", "member-a"],
    },
    group,
    {
      createId: () => "selected-expense",
      now: () => "2026-03-22T12:00:00.000Z",
    },
  );
  expect(expense).toMatchObject({
    success: true,
    value: {
      allocationMethod: "selected-equal",
      allocations: [
        { memberId: "member-a", amount: 501 },
        { memberId: "member-c", amount: 500 },
      ],
      postings: [
        { memberId: "member-a", side: "debit", amount: 501 },
        { memberId: "member-c", side: "debit", amount: 500 },
        { memberId: "member-b", side: "credit", amount: 1001 },
      ],
    },
  });
  if (expense.success) {
    expect(expense.value.allocations.map(({ memberId }) => memberId)).toEqual([
      "member-a",
      "member-c",
    ]);
    expect(
      expense.value.postings
        .filter(({ side }) => side === "debit")
        .reduce((sum, { amount }) => sum + amount, 0),
    ).toBe(expense.value.total);
    expect(
      expense.value.postings
        .filter(({ side }) => side === "credit")
        .reduce((sum, { amount }) => sum + amount, 0),
    ).toBe(expense.value.total);
  }

  const input = {
    description: "Lunch",
    amount: "10.01",
    date: "2026-03-22",
    payerId: "member-b",
  };
  const factories = { createId: () => "unused", now: () => "unused" };
  expect(
    createSelectedEqualExpenseRecord(
      { ...input, beneficiaryIds: [] },
      group,
      factories,
    ),
  ).toMatchObject({ success: false });
  expect(
    createSelectedEqualExpenseRecord(
      { ...input, beneficiaryIds: ["member-a", "member-a"] },
      group,
      factories,
    ).success,
  ).toBe(false);
  expect(
    createSelectedEqualExpenseRecord(
      { ...input, beneficiaryIds: ["outside-group-member"] },
      group,
      factories,
    ),
  ).toMatchObject({
    success: false,
    errors: [expect.stringContaining("this group")],
  });
});

test("projects credits minus debits and preserves the group zero-sum invariant", () => {
  const expense = createEqualExpenseRecord(
    {
      description: "Dinner",
      amount: "10.00",
      date: "2026-03-22",
      payerId: "member-b",
    },
    group,
    { createId: () => "expense-1", now: () => "2026-03-22T12:00:00.000Z" },
  );
  expect(expense.success).toBe(true);
  if (!expense.success) return;

  const projection = projectExpenseBalances(
    [expense.value],
    group.id,
    group.members,
  );
  expect(projection).toEqual({
    success: true,
    value: [
      { memberId: "member-a", balance: -334 },
      { memberId: "member-b", balance: 667 },
      { memberId: "member-c", balance: -333 },
    ],
  });
  if (projection.success) {
    expect(
      projection.value.reduce((sum, { balance }) => sum + balance, 0),
    ).toBe(0);
  }
  expect(formatMinorUnits(1000, 2, "USD")).toMatch(/\$10\.00$/);
  expect(
    projectExpenseBalances([expense.value], "another-group", group.members),
  ).toMatchObject({
    success: false,
  });
});
