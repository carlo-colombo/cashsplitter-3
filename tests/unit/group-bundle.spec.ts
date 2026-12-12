import { IDBFactory } from "fake-indexeddb";
import { expect, test } from "vitest";
import { exportGroupBundleCommand } from "../../src/application/group-export";
import { confirmGroupImportCommand } from "../../src/application/group-import";
import {
  createCustomSplitExpenseRecord,
  createEqualExpenseRecord,
  createExpenseCorrection,
  createMultiPayerExpenseRecord,
  createRatioExpenseRecord,
  createSelectedEqualExpenseRecord,
  createSettlementRecord,
  createSettlementReversal,
  isLedgerRecord,
  type LedgerRecord,
} from "../../src/domain/expenses";
import type { GroupRecord, GroupSummary } from "../../src/domain/groups";
import {
  createGroupBundle,
  decodeGroupBundle,
  serializeGroupBundle,
} from "../../src/share/group-bundle";
import { createGroupRepository } from "../../src/storage/groups";

test("serializes and validates a versioned bundle without changing any records", () => {
  const { group, records } = fixture();
  const bundle = createGroupBundle(group, records, "2026-03-22T12:00:00.000Z");
  expect(bundle.success).toBe(true);
  if (!bundle.success) return;

  const serialized = serializeGroupBundle(bundle.value);
  const decoded = decodeGroupBundle(serialized);
  expect(decoded).toEqual(bundle);
  if (!decoded.success) return;
  expect(decoded.value.records).toEqual(records);
  expect(decoded.value.groupId).toBe(group.id);
  expect(JSON.parse(serialized)).toMatchObject({
    format: "cashsplitter.group",
    version: 1,
    groupId: group.id,
    group: { name: group.name, currency: group.currency },
  });
});

test("rejects unsupported, cross-group, duplicate, and unbalanced bundle data", () => {
  const { group, records } = fixture();
  const bundle = createGroupBundle(group, records, "2026-03-22T12:00:00.000Z");
  expect(bundle.success).toBe(true);
  if (!bundle.success) return;

  const source = JSON.parse(serializeGroupBundle(bundle.value)) as Record<
    string,
    unknown
  >;
  expect(decodeGroupBundle("{")).toMatchObject({
    success: false,
    errors: ["The group bundle is not valid JSON."],
  });
  expect(
    decodeGroupBundle(JSON.stringify({ ...source, version: 2 })),
  ).toMatchObject({
    success: false,
    errors: ["This group bundle version is not supported."],
  });

  const foreignGroup = structuredClone(source) as typeof source & {
    records: Array<Record<string, unknown>>;
  };
  foreignGroup.records[0].groupId = "other-group";
  expect(decodeGroupBundle(JSON.stringify(foreignGroup))).toMatchObject({
    success: false,
    errors: ["Every bundle record must belong to its group."],
  });

  const duplicate = structuredClone(source) as typeof source & {
    records: unknown[];
  };
  duplicate.records.push(duplicate.records[0]);
  expect(decodeGroupBundle(JSON.stringify(duplicate))).toMatchObject({
    success: false,
    errors: ["The bundle contains duplicate record IDs."],
  });

  const unbalanced = structuredClone(source) as typeof source & {
    records: Array<Record<string, unknown>>;
  };
  const expense = unbalanced.records.find(
    (record) => record.type === "expense-posted",
  );
  const postings = expense?.postings as Array<Record<string, unknown>>;
  postings[0].amount = 999;
  expect(decodeGroupBundle(JSON.stringify(unbalanced))).toMatchObject({
    success: false,
    errors: [
      "The bundle contains an expense with invalid group references or ledger amounts.",
    ],
  });

  const uneven = structuredClone(source) as typeof source & {
    records: Array<Record<string, unknown>>;
  };
  const unevenExpense = uneven.records.find(
    (record) => record.type === "expense-posted",
  );
  const allocations = unevenExpense?.allocations as Array<{
    memberId: string;
    amount: number;
  }>;
  allocations[0].amount += 1;
  allocations[1].amount -= 1;
  const balancedPostings = unevenExpense?.postings as Array<{
    memberId: string;
    side: string;
    amount: number;
  }>;
  for (const posting of balancedPostings) {
    const allocation = allocations.find(
      ({ memberId }) => memberId === posting.memberId,
    );
    if (posting.side === "debit" && allocation) {
      posting.amount = allocation.amount;
    }
  }
  expect(decodeGroupBundle(JSON.stringify(uneven))).toMatchObject({
    success: false,
    errors: [
      "The bundle contains an expense with invalid group references or ledger amounts.",
    ],
  });

  const invalidSettlement = structuredClone(source) as typeof source & {
    records: Array<Record<string, unknown>>;
  };
  const settlement = invalidSettlement.records.find(
    (record) => record.type === "settlement-posted",
  );
  if (!settlement) throw new Error("Settlement fixture is missing.");
  settlement.amount = 501;
  expect(decodeGroupBundle(JSON.stringify(invalidSettlement))).toMatchObject({
    success: false,
    errors: [
      "The bundle contains a settlement with invalid group references or ledger amounts.",
    ],
  });

  const outsideMember = structuredClone(source) as typeof source & {
    records: Array<Record<string, unknown>>;
  };
  const outsideExpense = outsideMember.records.find(
    (record) => record.type === "expense-posted",
  );
  const payers = outsideExpense?.payers as
    | Array<Record<string, unknown>>
    | undefined;
  if (!payers?.[0]) throw new Error("Expense payers fixture is missing.");
  payers[0].memberId = "person-from-another-group";
  expect(decodeGroupBundle(JSON.stringify(outsideMember))).toMatchObject({
    success: false,
    errors: [
      "The bundle contains an expense with invalid group references or ledger amounts.",
    ],
  });
});

test("exports an IndexedDB group's exact records and expenses for a round trip", async () => {
  const repository = createGroupRepository(new IDBFactory());
  let id = 0;
  const factories = {
    createId: () => `record-${id++}`,
    now: () => "2026-03-22T12:00:00.000Z",
  };
  const groupId = await repository.createGroup(
    {
      name: "Storage trip",
      currency: "EUR",
      minorUnitDigits: 2,
      memberNames: ["Alex"],
    },
    factories,
  );
  await repository.addMembers(groupId, ["Sam"], factories);
  const group = (await repository.listGroups())[0];
  const expense = createEqualExpenseRecord(
    {
      description: "Lunch",
      amount: "12.34",
      date: "2026-03-21",
      payerId: group.members[0].id,
    },
    group,
    factories,
  );
  expect(expense.success).toBe(true);
  if (!expense.success) return;
  await repository.postExpense(expense.value);
  const selectedExpense = createSelectedEqualExpenseRecord(
    {
      description: "Shared by Alex only",
      amount: "4.50",
      date: "2026-03-22",
      payerId: group.members[0].id,
      beneficiaryIds: [group.members[0].id],
    },
    group,
    factories,
  );
  expect(selectedExpense.success).toBe(true);
  if (!selectedExpense.success) return;
  await repository.postExpense(selectedExpense.value);

  const ratioExpense = createRatioExpenseRecord(
    {
      description: "Ratio lunch",
      amount: "10.01",
      date: "2026-03-22",
      payerId: group.members[0].id,
      ratios: [
        { memberId: group.members[0].id, weight: 2 },
        { memberId: group.members[1].id, weight: 1 },
      ],
    },
    group,
    factories,
  );
  expect(ratioExpense.success).toBe(true);
  if (!ratioExpense.success) return;
  await repository.postExpense(ratioExpense.value);

  const customExpense = createCustomSplitExpenseRecord(
    {
      description: "Custom lunch",
      amount: "4.50",
      date: "2026-03-22",
      payerId: group.members[0].id,
      allocations: [
        { memberId: group.members[0].id, amount: 200 },
        { memberId: group.members[1].id, amount: 250 },
      ],
    },
    group,
    factories,
  );
  expect(customExpense.success).toBe(true);
  if (!customExpense.success) return;
  await repository.postExpense(customExpense.value);

  const history = await repository.listLedgerRecords(groupId);
  const settlement = createSettlementRecord(
    {
      debtorId: group.members[1].id,
      creditorId: group.members[0].id,
      amount: "1.00",
    },
    group,
    history,
    factories,
  );
  expect(settlement.success).toBe(true);
  if (!settlement.success) return;
  await repository.postSettlement(settlement.value);

  const expectedRecords = [
    ...(await repository.listGroupRecords(groupId)),
    ...(await repository.listLedgerRecords(groupId)),
  ];
  const exported = await exportGroupBundleCommand(
    repository,
    groupId,
    "2026-03-22T12:30:00.000Z",
  );
  expect(exported.success).toBe(true);
  if (!exported.success) return;

  const decoded = decodeGroupBundle(serializeGroupBundle(exported.value));
  expect(decoded).toMatchObject({
    success: true,
    value: {
      groupId,
      group: { name: "Storage trip", currency: "EUR" },
      records: expectedRecords,
    },
  });
  if (!decoded.success) return;
  expect(
    decoded.value.records.find(
      (record) =>
        record.type === "expense-posted" && record.allocationMethod === "ratio",
    ),
  ).toMatchObject({
    ratios: expect.arrayContaining([
      { memberId: group.members[0].id, weight: 2 },
      { memberId: group.members[1].id, weight: 1 },
    ]),
  });
  expect(
    decoded.value.records.find(
      (record) =>
        record.type === "expense-posted" &&
        record.allocationMethod === "custom",
    ),
  ).toMatchObject({
    allocations: [
      { memberId: group.members[0].id, amount: 200 },
      { memberId: group.members[1].id, amount: 250 },
    ],
  });
  const importedRepository = createGroupRepository(new IDBFactory());
  await expect(
    confirmGroupImportCommand(
      importedRepository,
      serializeGroupBundle(exported.value),
    ),
  ).resolves.toMatchObject({ success: true });
  await expect(
    importedRepository.listExpenses(groupId),
  ).resolves.toContainEqual(customExpense.value);

  const tampered = JSON.parse(serializeGroupBundle(exported.value)) as {
    records: Array<Record<string, unknown>>;
  };
  const ratioRecord = tampered.records.find(
    (record) => record.allocationMethod === "ratio",
  );
  const ratios = ratioRecord?.ratios as Array<{
    memberId: string;
    weight: number;
  }>;
  ratios[0].weight += 1;
  expect(decodeGroupBundle(JSON.stringify(tampered))).toMatchObject({
    success: false,
    errors: [
      "The bundle contains an expense with invalid group references or ledger amounts.",
    ],
  });

  const zeroCustomShare = JSON.parse(serializeGroupBundle(exported.value)) as {
    records: Array<Record<string, unknown>>;
  };
  const customRecord = zeroCustomShare.records.find(
    (record) => record.allocationMethod === "custom",
  );
  if (!customRecord) throw new Error("Custom expense fixture is missing.");
  const customAllocations = customRecord.allocations as Array<{
    memberId: string;
    amount: number;
  }>;
  customAllocations[0].amount = 0;
  customAllocations[1].amount = customRecord.total as number;
  customRecord.postings = (
    customRecord.postings as Array<{
      memberId: string;
      side: string;
      amount: number;
    }>
  ).filter((posting) => posting.side !== "debit");
  (
    customRecord.postings as Array<{
      memberId: string;
      side: string;
      amount: number;
    }>
  ).push({
    memberId: customAllocations[1].memberId,
    side: "debit",
    amount: customRecord.total as number,
  });
  expect(decodeGroupBundle(JSON.stringify(zeroCustomShare))).toMatchObject({
    success: false,
    errors: [
      "The bundle contains an expense with invalid group references or ledger amounts.",
    ],
  });
  expect(await repository.listGroupRecords("another-group")).toEqual([]);
});

test("round-trips a correction and rejects non-inverse, duplicate, and orphaned reversals", () => {
  const { group, records } = fixture();
  const ledgerRecords = records.filter(isLedgerRecord);
  const expense = ledgerRecords.find(
    (record) => record.type === "expense-posted",
  );
  if (!expense) throw new Error("The fixture has no expense.");
  const correction = createExpenseCorrection(
    {
      expenseId: expense.id,
      replacement: {
        description: "Dinner corrected",
        amount: "12.00",
        date: "2026-03-21",
        payerId: "member-1",
        beneficiaryIds: ["member-1", "member-2"],
      },
    },
    group,
    ledgerRecords,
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

  const correctedRecords = [
    ...records,
    correction.value.correction,
    correction.value.replacement,
  ];
  const bundle = createGroupBundle(
    group,
    correctedRecords,
    "2026-03-24T00:00:00.000Z",
  );
  expect(bundle.success).toBe(true);
  if (!bundle.success) return;
  expect(decodeGroupBundle(serializeGroupBundle(bundle.value))).toEqual(bundle);

  const tampered = {
    ...correction.value.correction,
    postings: correction.value.correction.postings.map((posting, index) =>
      index === 0 ? { ...posting, amount: posting.amount + 1 } : posting,
    ),
  };
  expect(
    decodeGroupBundle(
      JSON.stringify({
        ...bundle.value,
        records: [...records, tampered, correction.value.replacement],
      }),
    ),
  ).toMatchObject({
    success: false,
    errors: ["Correction postings must exactly reverse the original expense."],
  });

  expect(
    decodeGroupBundle(
      JSON.stringify({
        ...bundle.value,
        records: [
          ...correctedRecords,
          { ...correction.value.correction, id: "correction-2" },
        ],
      }),
    ),
  ).toMatchObject({
    success: false,
    errors: ["An expense can be corrected only once."],
  });

  expect(
    decodeGroupBundle(
      JSON.stringify({
        ...bundle.value,
        records: [
          ...records.filter((record) => record.id !== expense.id),
          correction.value.correction,
          correction.value.replacement,
        ],
      }),
    ),
  ).toMatchObject({
    success: false,
    errors: ["A correction must reference a posted expense in this group."],
  });
});

test("round-trips a settlement reversal and rejects non-inverse, duplicate, and orphaned reversals", () => {
  const { group, records } = fixture();
  const ledgerRecords = records.filter(isLedgerRecord);
  const settlement = ledgerRecords.find(
    (record) => record.type === "settlement-posted",
  );
  if (!settlement) throw new Error("The fixture has no settlement.");
  const reversal = createSettlementReversal(
    { settlementId: settlement.id },
    group,
    ledgerRecords,
    {
      createId: () => "settlement-reversal-1",
      now: () => "2026-03-24T00:00:00.000Z",
    },
  );
  expect(reversal.success).toBe(true);
  if (!reversal.success) return;

  const bundle = createGroupBundle(
    group,
    [...records, reversal.value.reversal],
    "2026-03-25T00:00:00.000Z",
  );
  expect(bundle.success).toBe(true);
  if (!bundle.success) return;
  expect(decodeGroupBundle(serializeGroupBundle(bundle.value))).toEqual(bundle);

  const tampered = {
    ...reversal.value.reversal,
    postings: reversal.value.reversal.postings.map((posting, index) =>
      index === 0 ? { ...posting, amount: posting.amount + 1 } : posting,
    ),
  };
  expect(
    decodeGroupBundle(
      JSON.stringify({
        ...bundle.value,
        records: [...records, tampered],
      }),
    ),
  ).toMatchObject({
    success: false,
    errors: [
      "Settlement reversal postings must exactly reverse the original settlement.",
    ],
  });

  expect(
    decodeGroupBundle(
      JSON.stringify({
        ...bundle.value,
        records: [
          ...records,
          reversal.value.reversal,
          { ...reversal.value.reversal, id: "settlement-reversal-2" },
        ],
      }),
    ),
  ).toMatchObject({
    success: false,
    errors: ["A settlement can be reversed only once."],
  });

  expect(
    decodeGroupBundle(
      JSON.stringify({
        ...bundle.value,
        records: [
          ...records.filter((record) => record.id !== settlement.id),
          reversal.value.reversal,
        ],
      }),
    ),
  ).toMatchObject({
    success: false,
    errors: [
      "A settlement reversal must reference a posted settlement in this group.",
    ],
  });
});

function fixture(): {
  group: GroupSummary;
  records: (GroupRecord | LedgerRecord)[];
} {
  const group: GroupSummary = {
    id: "group-1",
    name: "Weekend",
    currency: "EUR",
    minorUnitDigits: 2,
    members: [
      { id: "member-1", name: "Alex" },
      { id: "member-2", name: "Sam" },
    ],
  };
  const groupRecords: GroupRecord[] = [
    {
      id: "record-group",
      groupId: group.id,
      type: "group-created",
      schemaVersion: 1,
      recordedAt: "2026-03-22T00:00:00.000Z",
      name: group.name,
      currency: group.currency,
      minorUnitDigits: group.minorUnitDigits,
    },
    ...group.members.map((member, index) => ({
      id: `record-member-${index}`,
      groupId: group.id,
      type: "member-added" as const,
      schemaVersion: 1 as const,
      recordedAt: "2026-03-22T00:00:00.000Z",
      member,
    })),
  ];
  const expense = createEqualExpenseRecord(
    {
      description: "Dinner",
      amount: "10.00",
      date: "2026-03-21",
      payerId: "member-1",
    },
    group,
    { createId: () => "expense-1", now: () => "2026-03-22T00:00:00.000Z" },
  );
  if (!expense.success) throw new Error(expense.errors.join(" "));
  const settlement = createSettlementRecord(
    { debtorId: "member-2", creditorId: "member-1", amount: "2.00" },
    group,
    [expense.value],
    { createId: () => "settlement-1", now: () => "2026-03-22T01:00:00.000Z" },
  );
  if (!settlement.success) throw new Error(settlement.errors.join(" "));
  return {
    group,
    records: [...groupRecords, expense.value, settlement.value],
  };
}

test("round-trips multi-payer expenses and rejects tampered payer totals", async () => {
  const repository = createGroupRepository(new IDBFactory());
  let id = 0;
  const factories = {
    createId: () => `record-${id++}`,
    now: () => "2026-03-22T12:00:00.000Z",
  };
  const groupId = await repository.createGroup(
    {
      name: "Shared weekend",
      currency: "EUR",
      minorUnitDigits: 2,
      memberNames: ["Alex", "Sam", "Taylor"],
    },
    factories,
  );
  const group = (await repository.listGroups())[0];
  const expense = createMultiPayerExpenseRecord(
    {
      description: "Shared dinner",
      amount: "100.00",
      date: "2026-03-22",
      payers: [
        { memberId: group.members[0].id, amount: 6000 },
        { memberId: group.members[1].id, amount: 4000 },
      ],
      splitMethod: "ratio",
      ratios: [
        { memberId: group.members[0].id, weight: 1 },
        { memberId: group.members[2].id, weight: 3 },
      ],
    },
    group,
    factories,
  );
  expect(expense.success).toBe(true);
  if (!expense.success) return;
  await repository.postExpense(expense.value);
  const exported = await exportGroupBundleCommand(
    repository,
    groupId,
    "2026-03-22T13:00:00.000Z",
  );
  expect(exported.success).toBe(true);
  if (!exported.success) return;
  const serialized = serializeGroupBundle(exported.value);
  expect(decodeGroupBundle(serialized)).toMatchObject({ success: true });

  const source = JSON.parse(serialized) as {
    records: Array<Record<string, unknown>>;
  };
  const tampered = structuredClone(source);
  const bundledExpense = tampered.records.find(
    (record) => record.type === "expense-posted",
  );
  const payers = bundledExpense?.payers as Array<{ amount: number }>;
  payers[0].amount -= 1;
  expect(decodeGroupBundle(JSON.stringify(tampered))).toMatchObject({
    success: false,
    errors: [
      "The bundle contains an expense with invalid group references or ledger amounts.",
    ],
  });
});
