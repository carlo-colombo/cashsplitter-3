import { expect, test } from "vitest";
import {
  createCustomSplitExpenseRecord,
  createEqualExpenseRecord,
  createExpenseCorrection,
  createMultiPayerExpenseRecord,
  createRatioExpenseRecord,
  createSelectedEqualExpenseRecord,
  createSettlementRecord,
  createSettlementReversal,
  expenseCorrectionErrors,
  formatMinorUnits,
  parseMinorUnits,
  projectExpenseBalances,
  settlementReversalErrors,
  splitByRatio,
  splitCustom,
  splitEqual,
} from "../../src/domain/expenses";
import type { GroupSummary } from "../../src/domain/groups";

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

test("allocates positive integer ratios exactly with deterministic safe remainders", () => {
  expect(
    splitByRatio(1001, [
      { memberId: "member-c", weight: 1 },
      { memberId: "member-a", weight: 2 },
      { memberId: "member-b", weight: 1 },
    ]),
  ).toEqual({
    success: true,
    value: [
      { memberId: "member-a", amount: 501 },
      { memberId: "member-b", amount: 250 },
      { memberId: "member-c", amount: 250 },
    ],
  });
  expect(
    splitByRatio(5, [
      { memberId: "member-c", weight: 1 },
      { memberId: "member-a", weight: 1 },
      { memberId: "member-b", weight: 1 },
    ]),
  ).toMatchObject({
    value: [
      { memberId: "member-a", amount: 2 },
      { memberId: "member-b", amount: 2 },
      { memberId: "member-c", amount: 1 },
    ],
  });
  expect(
    splitByRatio(1, [
      { memberId: "a", weight: 1 },
      { memberId: "b", weight: 1 },
      { memberId: "c", weight: 1 },
    ]),
  ).toMatchObject({
    value: [
      { memberId: "a", amount: 1 },
      { memberId: "b", amount: 0 },
      { memberId: "c", amount: 0 },
    ],
  });

  const maxAmount = splitByRatio(Number.MAX_SAFE_INTEGER, [
    { memberId: "a", weight: Number.MAX_SAFE_INTEGER },
    { memberId: "b", weight: Number.MAX_SAFE_INTEGER - 1 },
  ]);
  expect(maxAmount.success).toBe(true);
  if (maxAmount.success) {
    expect(
      maxAmount.value.every(({ amount }) => Number.isSafeInteger(amount)),
    ).toBe(true);
    expect(
      maxAmount.value.reduce((sum, { amount }) => sum + BigInt(amount), 0n),
    ).toBe(BigInt(Number.MAX_SAFE_INTEGER));
  }

  expect(splitByRatio(0, [{ memberId: "a", weight: 1 }]).success).toBe(false);
  expect(
    splitByRatio(Number.MAX_SAFE_INTEGER + 1, [{ memberId: "a", weight: 1 }])
      .success,
  ).toBe(false);
  expect(splitByRatio(10, []).success).toBe(false);
  expect(splitByRatio(10, [{ memberId: "a", weight: 0 }]).success).toBe(false);
  expect(splitByRatio(10, [{ memberId: "a", weight: -1 }]).success).toBe(false);
  expect(splitByRatio(10, [{ memberId: "a", weight: 1.5 }]).success).toBe(
    false,
  );
  expect(
    splitByRatio(10, [{ memberId: "a", weight: Number.MAX_SAFE_INTEGER + 1 }])
      .success,
  ).toBe(false);
  expect(
    splitByRatio(10, [
      { memberId: "a", weight: 1 },
      { memberId: "a", weight: 2 },
    ]).success,
  ).toBe(false);
});

test("builds one balanced, group-scoped ratio expense journal", () => {
  const expense = createRatioExpenseRecord(
    {
      description: "Shared dinner",
      amount: "10.01",
      date: "2026-03-22",
      payerId: "member-a",
      ratios: [
        { memberId: "member-c", weight: 1 },
        { memberId: "member-a", weight: 2 },
        { memberId: "member-b", weight: 1 },
      ],
    },
    group,
    { createId: () => "ratio-expense", now: () => "2026-03-22T12:00:00.000Z" },
  );
  expect(expense).toMatchObject({
    success: true,
    value: {
      allocationMethod: "ratio",
      ratios: [
        { memberId: "member-a", weight: 2 },
        { memberId: "member-b", weight: 1 },
        { memberId: "member-c", weight: 1 },
      ],
      allocations: [
        { memberId: "member-a", amount: 501 },
        { memberId: "member-b", amount: 250 },
        { memberId: "member-c", amount: 250 },
      ],
      postings: [
        { memberId: "member-a", side: "debit", amount: 501 },
        { memberId: "member-b", side: "debit", amount: 250 },
        { memberId: "member-c", side: "debit", amount: 250 },
        { memberId: "member-a", side: "credit", amount: 1001 },
      ],
    },
  });
  if (expense.success) {
    const debits = expense.value.postings
      .filter(({ side }) => side === "debit")
      .reduce((sum, { amount }) => sum + amount, 0);
    const credits = expense.value.postings
      .filter(({ side }) => side === "credit")
      .reduce((sum, { amount }) => sum + amount, 0);
    expect(debits).toBe(expense.value.total);
    expect(credits).toBe(expense.value.total);
  }

  const input = {
    description: "Shared dinner",
    amount: "10.01",
    date: "2026-03-22",
    payerId: "member-a",
  };
  const factories = { createId: () => "unused", now: () => "unused" };
  expect(
    createRatioExpenseRecord(
      { ...input, ratios: [{ memberId: "foreign-member", weight: 1 }] },
      group,
      factories,
    ),
  ).toMatchObject({
    success: false,
    errors: [expect.stringContaining("this group")],
  });
  expect(
    createRatioExpenseRecord(
      { ...input, ratios: [{ memberId: "member-a", weight: 0 }] },
      group,
      factories,
    ).success,
  ).toBe(false);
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
    payers: [{ memberId: "member-b", amount: 1000 }],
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
    errors: ["Choose an active payer from this group."],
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

test("excludes archived members from new expense payers and splits", () => {
  const archivedGroup: GroupSummary = {
    ...group,
    members: group.members.map((member) =>
      member.id === "member-b" ? { ...member, archived: true } : member,
    ),
  };
  const factories = { createId: () => "archived-expense", now: () => "time" };
  const input = {
    description: "Dinner",
    amount: "10.00",
    date: "2026-03-22",
    payerId: "member-a",
  };
  const equal = createEqualExpenseRecord(input, archivedGroup, factories);
  expect(equal).toMatchObject({
    success: true,
    value: {
      allocations: [
        { memberId: "member-a", amount: 500 },
        { memberId: "member-c", amount: 500 },
      ],
    },
  });
  expect(
    createEqualExpenseRecord(
      { ...input, payerId: "member-b" },
      archivedGroup,
      factories,
    ),
  ).toMatchObject({
    success: false,
    errors: ["Choose an active payer from this group."],
  });
  expect(
    createSelectedEqualExpenseRecord(
      { ...input, beneficiaryIds: ["member-b"] },
      archivedGroup,
      factories,
    ).success,
  ).toBe(false);
  expect(
    createRatioExpenseRecord(
      { ...input, ratios: [{ memberId: "member-b", weight: 1 }] },
      archivedGroup,
      factories,
    ).success,
  ).toBe(false);
  expect(
    createCustomSplitExpenseRecord(
      {
        ...input,
        allocations: [{ memberId: "member-b", amount: 1000 }],
      },
      archivedGroup,
      factories,
    ),
  ).toMatchObject({
    success: false,
    errors: [expect.stringContaining("this group")],
  });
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

test("accepts exact custom minor-unit shares and rejects invalid allocations", () => {
  const input = {
    description: "Custom dinner",
    amount: "10.00",
    date: "2026-03-22",
    payerId: "member-a",
  };
  const factories = {
    createId: () => "custom-expense",
    now: () => "2026-03-22T12:00:00.000Z",
  };
  const allocations = [
    { memberId: "member-c", amount: 200 },
    { memberId: "member-a", amount: 500 },
    { memberId: "member-b", amount: 300 },
  ];
  const expense = createCustomSplitExpenseRecord(
    { ...input, allocations },
    group,
    factories,
  );
  expect(expense).toMatchObject({
    success: true,
    value: {
      allocationMethod: "custom",
      allocations: [
        { memberId: "member-a", amount: 500 },
        { memberId: "member-b", amount: 300 },
        { memberId: "member-c", amount: 200 },
      ],
      postings: [
        { memberId: "member-a", side: "debit", amount: 500 },
        { memberId: "member-b", side: "debit", amount: 300 },
        { memberId: "member-c", side: "debit", amount: 200 },
        { memberId: "member-a", side: "credit", amount: 1000 },
      ],
    },
  });
  if (expense.success) {
    expect(
      projectExpenseBalances([expense.value], group.id, group.members),
    ).toMatchObject({
      success: true,
      value: [
        { memberId: "member-a", balance: 500 },
        { memberId: "member-b", balance: -300 },
        { memberId: "member-c", balance: -200 },
      ],
    });
  }

  expect(
    createCustomSplitExpenseRecord(
      {
        ...input,
        allocations: [
          { memberId: "member-a", amount: 500 },
          { memberId: "member-b", amount: 499 },
        ],
      },
      group,
      factories,
    ),
  ).toMatchObject({
    success: false,
    errors: ["Custom shares must total exactly the expense amount."],
  });
  for (const invalidAmount of [0, -1, Number.NaN]) {
    expect(
      splitCustom(1000, [{ memberId: "member-a", amount: invalidAmount }])
        .success,
    ).toBe(false);
  }
  expect(splitCustom(1000, []).success).toBe(false);
  expect(
    splitCustom(1000, [
      { memberId: "member-a", amount: 500 },
      { memberId: "member-a", amount: 500 },
    ]),
  ).toMatchObject({
    success: false,
    errors: [expect.stringContaining("once")],
  });
  expect(
    createCustomSplitExpenseRecord(
      {
        ...input,
        allocations: [{ memberId: "foreign-member", amount: 1000 }],
      },
      group,
      factories,
    ),
  ).toMatchObject({
    success: false,
    errors: [expect.stringContaining("this group")],
  });
  expect(
    createCustomSplitExpenseRecord(
      { ...input, allocations: [] },
      group,
      factories,
    ).success,
  ).toBe(false);
});

test("posts partial and full settlements without changing expense events", () => {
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

  const firstSettlement = createSettlementRecord(
    { debtorId: "member-a", creditorId: "member-b", amount: "1.25" },
    group,
    [expense.value],
    { createId: () => "settlement-1", now: () => "2026-03-22T13:00:00.000Z" },
  );
  expect(firstSettlement).toMatchObject({
    success: true,
    value: {
      id: "settlement-1",
      type: "settlement-posted",
      debtorId: "member-a",
      creditorId: "member-b",
      amount: 125,
      postings: [
        { memberId: "member-b", side: "debit", amount: 125 },
        { memberId: "member-a", side: "credit", amount: 125 },
      ],
    },
  });
  if (!firstSettlement.success) return;
  expect(
    projectExpenseBalances(
      [expense.value, firstSettlement.value],
      group.id,
      group.members,
    ),
  ).toMatchObject({
    success: true,
    value: [
      { memberId: "member-a", balance: -209 },
      { memberId: "member-b", balance: 542 },
      { memberId: "member-c", balance: -333 },
    ],
  });

  const secondSettlement = createSettlementRecord(
    { debtorId: "member-a", creditorId: "member-b", amount: "2.09" },
    group,
    [expense.value, firstSettlement.value],
    { createId: () => "settlement-2", now: () => "2026-03-22T14:00:00.000Z" },
  );
  expect(secondSettlement.success).toBe(true);
  if (!secondSettlement.success) return;
  expect(
    projectExpenseBalances(
      [expense.value, firstSettlement.value, secondSettlement.value],
      group.id,
      group.members,
    ),
  ).toMatchObject({
    success: true,
    value: [
      { memberId: "member-a", balance: 0 },
      { memberId: "member-b", balance: 333 },
      { memberId: "member-c", balance: -333 },
    ],
  });
  expect(expense.value.total).toBe(1000);
  expect(expense.value.postings).toHaveLength(4);

  expect(
    createSettlementRecord(
      { debtorId: "member-c", creditorId: "member-b", amount: "3.34" },
      group,
      [expense.value, firstSettlement.value],
      { createId: () => "unused", now: () => "unused" },
    ),
  ).toMatchObject({
    success: false,
    errors: [expect.stringContaining("cannot exceed")],
  });
  expect(
    createSettlementRecord(
      { debtorId: "member-a", creditorId: "member-a", amount: "1.00" },
      group,
      [expense.value],
      { createId: () => "unused", now: () => "unused" },
    ),
  ).toMatchObject({
    success: false,
    errors: [expect.stringContaining("different people")],
  });
  expect(
    createSettlementRecord(
      { debtorId: "outside-group", creditorId: "member-b", amount: "1.00" },
      group,
      [expense.value],
      { createId: () => "unused", now: () => "unused" },
    ),
  ).toMatchObject({
    success: false,
    errors: [expect.stringContaining("debtor from this group")],
  });
  expect(
    createSettlementRecord(
      { debtorId: "member-b", creditorId: "member-a", amount: "1.00" },
      group,
      [expense.value],
      { createId: () => "unused", now: () => "unused" },
    ),
  ).toMatchObject({
    success: false,
    errors: [expect.stringContaining("no outstanding balance")],
  });
  expect(
    createSettlementRecord(
      { debtorId: "member-a", creditorId: "member-c", amount: "1.00" },
      group,
      [expense.value],
      { createId: () => "unused", now: () => "unused" },
    ),
  ).toMatchObject({
    success: false,
    errors: [expect.stringContaining("creditor has no outstanding balance")],
  });

  const expensePaidByCasey = createEqualExpenseRecord(
    {
      description: "Taxi",
      amount: "10.00",
      date: "2026-03-22",
      payerId: "member-c",
    },
    group,
    { createId: () => "expense-casey", now: () => "2026-03-22T13:00:00.000Z" },
  );
  const expensePaidByAlex = createEqualExpenseRecord(
    {
      description: "Snacks",
      amount: "10.00",
      date: "2026-03-22",
      payerId: "member-a",
    },
    group,
    { createId: () => "expense-alex", now: () => "2026-03-22T14:00:00.000Z" },
  );
  expect(expensePaidByCasey.success && expensePaidByAlex.success).toBe(true);
  if (!expensePaidByCasey.success || !expensePaidByAlex.success) return;
  expect(
    createSettlementRecord(
      { debtorId: "member-b", creditorId: "member-c", amount: "4.00" },
      group,
      [expensePaidByCasey.value, expensePaidByAlex.value],
      { createId: () => "unused", now: () => "unused" },
    ),
  ).toMatchObject({
    success: false,
    errors: [
      expect.stringContaining(
        "cannot exceed the creditor's outstanding balance",
      ),
    ],
  });
  expect(
    createSettlementRecord(
      { debtorId: "member-a", creditorId: "member-b", amount: "0.001" },
      group,
      [expense.value],
      { createId: () => "unused", now: () => "unused" },
    ).success,
  ).toBe(false);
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

test("posts one balanced journal for multiple payers across every split method", () => {
  const input = {
    description: "Shared trip",
    amount: "100.00",
    date: "2026-03-22",
    payers: [
      { memberId: "member-c", amount: 4000 },
      { memberId: "member-a", amount: 6000 },
    ],
  };
  const factories = {
    createId: () => "multi-expense",
    now: () => "2026-03-22T12:00:00.000Z",
  };
  const cases = [
    {
      splitMethod: "equal" as const,
      expected: [
        { memberId: "member-a", amount: 3334 },
        { memberId: "member-b", amount: 3333 },
        { memberId: "member-c", amount: 3333 },
      ],
    },
    {
      splitMethod: "selected-equal" as const,
      beneficiaryIds: ["member-c", "member-a"],
      expected: [
        { memberId: "member-a", amount: 5000 },
        { memberId: "member-c", amount: 5000 },
      ],
    },
    {
      splitMethod: "ratio" as const,
      ratios: [
        { memberId: "member-a", weight: 2 },
        { memberId: "member-b", weight: 1 },
      ],
      expected: [
        { memberId: "member-a", amount: 6667 },
        { memberId: "member-b", amount: 3333 },
      ],
    },
    {
      splitMethod: "custom" as const,
      allocations: [
        { memberId: "member-a", amount: 2500 },
        { memberId: "member-b", amount: 7500 },
      ],
      expected: [
        { memberId: "member-a", amount: 2500 },
        { memberId: "member-b", amount: 7500 },
      ],
    },
  ];

  for (const entry of cases) {
    const expense = createMultiPayerExpenseRecord(
      { ...input, ...entry },
      group,
      factories,
    );
    expect(expense.success).toBe(true);
    if (!expense.success) continue;
    expect(expense.value.payers).toEqual([
      { memberId: "member-a", amount: 6000 },
      { memberId: "member-c", amount: 4000 },
    ]);
    expect(expense.value.allocations).toEqual(entry.expected);
    expect(expense.value.allocationMethod).toBe(entry.splitMethod);
    const debits = expense.value.postings
      .filter(({ side }) => side === "debit")
      .reduce((sum, { amount }) => sum + BigInt(amount), 0n);
    const credits = expense.value.postings
      .filter(({ side }) => side === "credit")
      .reduce((sum, { amount }) => sum + BigInt(amount), 0n);
    expect(debits).toBe(BigInt(expense.value.total));
    expect(credits).toBe(BigInt(expense.value.total));
    expect(
      expense.value.postings.filter(({ side }) => side === "credit"),
    ).toHaveLength(2);
    expect(
      projectExpenseBalances([expense.value], group.id, group.members),
    ).toMatchObject({ success: true });
  }
});

test("rejects invalid payer contributions without creating a record", () => {
  const input = {
    description: "Shared trip",
    amount: "100.00",
    date: "2026-03-22",
    payers: [
      { memberId: "member-a", amount: 6000 },
      { memberId: "member-b", amount: 4000 },
    ],
    splitMethod: "equal" as const,
  };
  const factories = { createId: () => "unused", now: () => "unused" };

  expect(
    createMultiPayerExpenseRecord(
      {
        ...input,
        payers: [
          { memberId: "member-a", amount: 6000 },
          { memberId: "member-b", amount: 3999 },
        ],
      },
      group,
      factories,
    ),
  ).toMatchObject({
    success: false,
    errors: ["Payer contributions must total exactly the expense amount."],
  });
  for (const payers of [
    [],
    [
      { memberId: "member-a", amount: 10000 },
      { memberId: "member-a", amount: 10000 },
    ],
    [{ memberId: "member-a", amount: 0 }],
    [{ memberId: "member-a", amount: -1 }],
    [{ memberId: "member-a", amount: Number.NaN }],
    [{ memberId: "member-a", amount: Number.MAX_SAFE_INTEGER + 1 }],
    [{ memberId: "outside-group", amount: 10000 }],
  ]) {
    expect(
      createMultiPayerExpenseRecord({ ...input, payers }, group, factories)
        .success,
    ).toBe(false);
  }
  expect(
    createMultiPayerExpenseRecord(
      { ...input, splitMethod: "selected-equal", beneficiaryIds: ["member-b"] },
      {
        ...group,
        members: group.members.map((member) =>
          member.id === "member-b" ? { ...member, archived: true } : member,
        ),
      },
      factories,
    ).success,
  ).toBe(false);
});

test("reverses a settlement exactly once with mirrored postings", () => {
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
  const settlement = createSettlementRecord(
    { debtorId: "member-a", creditorId: "member-b", amount: "1.25" },
    group,
    [expense.value],
    { createId: () => "settlement-1", now: () => "2026-03-22T13:00:00.000Z" },
  );
  expect(settlement.success).toBe(true);
  if (!settlement.success) return;
  const beforeSettlement = projectExpenseBalances(
    [expense.value],
    group.id,
    group.members,
  );

  const reversal = createSettlementReversal(
    { settlementId: settlement.value.id },
    group,
    [expense.value, settlement.value],
    { createId: () => "reversal-1", now: () => "2026-03-23T00:00:00.000Z" },
  );
  expect(reversal.success).toBe(true);
  if (!reversal.success) return;
  expect(reversal.value.reversal).toMatchObject({
    type: "settlement-reversed",
    groupId: group.id,
    reversesSettlementId: settlement.value.id,
  });
  expect(reversal.value.reversal.postings).toEqual(
    settlement.value.postings.map((posting) => ({
      ...posting,
      side: posting.side === "debit" ? "credit" : "debit",
    })),
  );
  expect(
    settlementReversalErrors(
      [expense.value, settlement.value, reversal.value.reversal],
      group.id,
    ),
  ).toEqual([]);
  expect(
    projectExpenseBalances(
      [expense.value, settlement.value, reversal.value.reversal],
      group.id,
      group.members,
    ),
  ).toEqual(beforeSettlement);

  expect(
    createSettlementReversal(
      { settlementId: settlement.value.id },
      group,
      [expense.value, settlement.value, reversal.value.reversal],
      { createId: () => "reversal-2", now: () => "2026-03-24T00:00:00.000Z" },
    ),
  ).toMatchObject({
    success: false,
    errors: ["This settlement is already reversed."],
  });

  const foreignSettlement = {
    ...settlement.value,
    id: "foreign-settlement",
    groupId: "another-group",
  };
  expect(
    createSettlementReversal(
      { settlementId: foreignSettlement.id },
      group,
      [foreignSettlement],
      { createId: () => "reversal-3", now: () => "2026-03-24T00:00:00.000Z" },
    ),
  ).toMatchObject({
    success: false,
    errors: ["Choose a posted settlement from this group."],
  });
  expect(
    settlementReversalErrors(
      [foreignSettlement, reversal.value.reversal],
      group.id,
    ),
  ).toContain(
    "A settlement reversal must reference a posted settlement in this group.",
  );

  const tampered = {
    ...reversal.value.reversal,
    postings: reversal.value.reversal.postings.map((posting, index) =>
      index === 0 ? { ...posting, amount: posting.amount + 1 } : posting,
    ),
  };
  expect(
    settlementReversalErrors(
      [expense.value, settlement.value, tampered],
      group.id,
    ),
  ).toEqual([
    "Settlement reversal postings must exactly reverse the original settlement.",
  ]);
});

test("appends one exact expense reversal with an optional replacement", () => {
  const expense = createEqualExpenseRecord(
    {
      description: "Dinner",
      amount: "10.00",
      date: "2026-03-22",
      payerId: "member-a",
    },
    group,
    { createId: () => "expense-1", now: () => "2026-03-22T00:00:00.000Z" },
  );
  expect(expense.success).toBe(true);
  if (!expense.success) return;

  const correction = createExpenseCorrection(
    { expenseId: expense.value.id },
    group,
    [expense.value],
    { createId: () => "correction-1", now: () => "2026-03-23T00:00:00.000Z" },
  );
  expect(correction.success).toBe(true);
  if (!correction.success) return;
  expect(correction.value.correction).toMatchObject({
    type: "expense-corrected",
    groupId: group.id,
    reversesExpenseId: expense.value.id,
  });
  expect(correction.value.correction.replacementExpenseId).toBeUndefined();
  expect(correction.value.correction.postings).toEqual(
    expense.value.postings.map((posting) => ({
      ...posting,
      side: posting.side === "debit" ? "credit" : "debit",
    })),
  );
  expect(
    expenseCorrectionErrors(
      [expense.value, correction.value.correction],
      group.id,
    ),
  ).toEqual([]);

  const duplicate = createExpenseCorrection(
    { expenseId: expense.value.id },
    group,
    [expense.value, correction.value.correction],
    { createId: () => "correction-2", now: () => "2026-03-24T00:00:00.000Z" },
  );
  expect(duplicate).toMatchObject({
    success: false,
    errors: ["This expense is already corrected."],
  });
  expect(
    expenseCorrectionErrors(
      [
        expense.value,
        correction.value.correction,
        { ...correction.value.correction, id: "correction-2" },
      ],
      group.id,
    ),
  ).toContain("An expense can be corrected only once.");
});

test("rejects unknown, out-of-group, non-inverse, and missing-replacement corrections", () => {
  const expense = createEqualExpenseRecord(
    {
      description: "Taxi",
      amount: "9.00",
      date: "2026-03-22",
      payerId: "member-a",
    },
    group,
    { createId: () => "expense-1", now: () => "2026-03-22T00:00:00.000Z" },
  );
  expect(expense.success).toBe(true);
  if (!expense.success) return;

  expect(
    createExpenseCorrection(
      { expenseId: "outside-expense" },
      group,
      [expense.value],
      { createId: () => "correction-x", now: () => "2026-03-23T00:00:00.000Z" },
    ),
  ).toMatchObject({
    success: false,
    errors: ["Choose a posted expense from this group."],
  });

  const correction = createExpenseCorrection(
    { expenseId: expense.value.id },
    group,
    [expense.value],
    { createId: () => "correction-1", now: () => "2026-03-23T00:00:00.000Z" },
  );
  expect(correction.success).toBe(true);
  if (!correction.success) return;

  const tampered = {
    ...correction.value.correction,
    postings: correction.value.correction.postings.map((posting, index) =>
      index === 0 ? { ...posting, amount: posting.amount + 1 } : posting,
    ),
  };
  expect(expenseCorrectionErrors([expense.value, tampered], group.id)).toEqual([
    "Correction postings must exactly reverse the original expense.",
  ]);

  const missingReplacement = {
    ...correction.value.correction,
    replacementExpenseId: "missing-replacement",
  };
  expect(
    expenseCorrectionErrors([expense.value, missingReplacement], group.id),
  ).toEqual([
    "A correction replacement must be a posted expense in this group.",
  ]);

  const foreignOriginal = {
    ...expense.value,
    groupId: "another-group",
  };
  expect(
    expenseCorrectionErrors(
      [foreignOriginal, correction.value.correction],
      group.id,
    ),
  ).toContain("A correction must reference a posted expense in this group.");
});

test("projects balances through a reversal and replacement exactly like the replacement alone", () => {
  const expense = createEqualExpenseRecord(
    {
      description: "Groceries",
      amount: "10.00",
      date: "2026-03-22",
      payerId: "member-b",
    },
    group,
    { createId: () => "expense-1", now: () => "2026-03-22T00:00:00.000Z" },
  );
  expect(expense.success).toBe(true);
  if (!expense.success) return;

  const correction = createExpenseCorrection(
    {
      expenseId: expense.value.id,
      replacement: {
        description: "Groceries corrected",
        amount: "12.00",
        date: "2026-03-22",
        payerId: "member-b",
        beneficiaryIds: ["member-a", "member-b"],
      },
    },
    group,
    [expense.value],
    { createId: () => "correction-1", now: () => "2026-03-23T00:00:00.000Z" },
  );
  expect(correction.success).toBe(true);
  if (!correction.success || !correction.value.replacement) return;
  expect(correction.value.correction.replacementExpenseId).toBe(
    correction.value.replacement.id,
  );

  const corrected = projectExpenseBalances(
    [expense.value, correction.value.correction, correction.value.replacement],
    group.id,
    group.members,
  );
  const replacementOnly = projectExpenseBalances(
    [correction.value.replacement],
    group.id,
    group.members,
  );
  expect(corrected).toEqual(replacementOnly);
  expect(corrected.success).toBe(true);
  if (corrected.success) {
    expect(corrected.value.reduce((sum, { balance }) => sum + balance, 0)).toBe(
      0,
    );
  }
});
