import type { GroupMember, GroupSummary, Validation } from "./groups";

export type ExpensePosting = {
  memberId: string;
  side: "debit" | "credit";
  amount: number;
};

export type ExpenseAllocation = {
  memberId: string;
  amount: number;
};

export type ExpensePayerContribution = {
  memberId: string;
  amount: number;
};

export type ExpenseRatio = {
  memberId: string;
  weight: number;
};

export type ExpensePostedRecord = {
  id: string;
  groupId: string;
  type: "expense-posted";
  schemaVersion: 1;
  recordedAt: string;
  date: string;
  description: string;
  total: number;
  currency: string;
  minorUnitDigits: number;
  payer?: ExpensePayerContribution;
  payers?: ExpensePayerContribution[];
  allocations: ExpenseAllocation[];
  allocationMethod: "equal" | "selected-equal" | "ratio" | "custom";
  ratios?: ExpenseRatio[];
  postings: ExpensePosting[];
};

export type SettlementPostedRecord = {
  id: string;
  groupId: string;
  type: "settlement-posted";
  schemaVersion: 1;
  recordedAt: string;
  debtorId: string;
  creditorId: string;
  amount: number;
  currency: string;
  minorUnitDigits: number;
  postings: ExpensePosting[];
};

export type ExpenseCorrectionRecord = {
  id: string;
  groupId: string;
  type: "expense-corrected";
  schemaVersion: 1;
  recordedAt: string;
  reversesExpenseId: string;
  replacementExpenseId?: string;
  postings: ExpensePosting[];
};

export type SettlementReversedRecord = {
  id: string;
  groupId: string;
  type: "settlement-reversed";
  schemaVersion: 1;
  recordedAt: string;
  reversesSettlementId: string;
  postings: ExpensePosting[];
};

export type LedgerRecord =
  | ExpensePostedRecord
  | SettlementPostedRecord
  | ExpenseCorrectionRecord
  | SettlementReversedRecord;

export type SettlementInput = {
  debtorId: string;
  creditorId: string;
  amount: string;
};

export type EqualExpenseInput = {
  description: string;
  amount: string;
  date: string;
  payerId: string;
};

export type SelectedEqualExpenseInput = EqualExpenseInput & {
  beneficiaryIds: readonly string[];
};

export type RatioExpenseInput = EqualExpenseInput & {
  ratios: readonly ExpenseRatio[];
};

export type CustomExpenseInput = EqualExpenseInput & {
  allocations: readonly ExpenseAllocation[];
};

export type MultiPayerExpenseInput = {
  description: string;
  amount: string;
  date: string;
  payers: readonly ExpensePayerContribution[];
  splitMethod: ExpensePostedRecord["allocationMethod"];
  beneficiaryIds?: readonly string[];
  ratios?: readonly ExpenseRatio[];
  allocations?: readonly ExpenseAllocation[];
};

export function expensePayerContributions(
  record: ExpensePostedRecord,
): ExpensePayerContribution[] {
  return record.payers ?? (record.payer ? [record.payer] : []);
}

export type ExpenseCorrectionInput = {
  expenseId: string;
  replacement?: SelectedEqualExpenseInput;
};

export type SettlementReversalInput = {
  settlementId: string;
};

export type ExpenseBalance = { memberId: string; balance: number };

export function isLedgerRecord(record: {
  type: string;
}): record is LedgerRecord {
  return (
    record.type === "expense-posted" ||
    record.type === "settlement-posted" ||
    record.type === "expense-corrected" ||
    record.type === "settlement-reversed"
  );
}

export function inversePostings(
  postings: readonly ExpensePosting[],
): ExpensePosting[] {
  return postings.map(({ memberId, side, amount }) => ({
    memberId,
    side: side === "debit" ? "credit" : "debit",
    amount,
  }));
}

export function parseMinorUnits(
  amount: string,
  minorUnitDigits: number,
): Validation<number> {
  if (
    !Number.isSafeInteger(minorUnitDigits) ||
    minorUnitDigits < 0 ||
    minorUnitDigits > 20
  ) {
    return {
      success: false,
      errors: ["The group's currency precision is invalid."],
    };
  }

  const match = /^(\d+)(?:\.(\d+))?$/.exec(amount.trim());
  const fraction = match?.[2];
  if (
    !match ||
    (fraction !== undefined &&
      (minorUnitDigits === 0 || fraction.length > minorUnitDigits))
  ) {
    return {
      success: false,
      errors: [
        `Enter a positive amount with up to ${minorUnitDigits} decimal places.`,
      ],
    };
  }

  const whole = match[1].replace(/^0+(?=\d)/, "");
  const fractionUnits = BigInt(
    (fraction ?? "").padEnd(minorUnitDigits, "0") || "0",
  );
  const total = BigInt(whole) * 10n ** BigInt(minorUnitDigits) + fractionUnits;
  if (total <= 0n) {
    return { success: false, errors: ["Enter an amount greater than zero."] };
  }
  if (total > BigInt(Number.MAX_SAFE_INTEGER)) {
    return {
      success: false,
      errors: ["Enter an amount within the safe integer range."],
    };
  }
  return { success: true, value: Number(total) };
}

export function splitEqual(
  total: number,
  memberIds: readonly string[],
): Validation<ExpenseAllocation[]> {
  if (!Number.isSafeInteger(total) || total <= 0) {
    return {
      success: false,
      errors: ["Expense total must be a positive safe integer."],
    };
  }
  if (
    memberIds.length === 0 ||
    memberIds.some((memberId) => !memberId.trim()) ||
    new Set(memberIds).size !== memberIds.length
  ) {
    return {
      success: false,
      errors: ["Choose unique members to share the expense."],
    };
  }

  const sortedIds = [...memberIds].sort(compareIds);
  const base = Math.floor(total / sortedIds.length);
  const remainder = total % sortedIds.length;
  return {
    success: true,
    value: sortedIds.map((memberId, index) => ({
      memberId,
      amount: base + (index < remainder ? 1 : 0),
    })),
  };
}

export function createEqualExpenseRecord(
  input: EqualExpenseInput,
  group: GroupSummary,
  factories: { createId: () => string; now: () => string },
): Validation<ExpensePostedRecord> {
  return createExpenseRecord(
    input,
    group,
    factories,
    group.members.filter(({ archived }) => !archived).map(({ id }) => id),
    "equal",
    (total, memberIds) => splitEqual(total, memberIds),
  );
}

export function splitByRatio(
  total: number,
  ratios: readonly ExpenseRatio[],
): Validation<ExpenseAllocation[]> {
  if (!Number.isSafeInteger(total) || total <= 0) {
    return {
      success: false,
      errors: ["Expense total must be a positive safe integer."],
    };
  }
  if (
    ratios.length === 0 ||
    ratios.some(
      (ratio) =>
        !ratio ||
        typeof ratio.memberId !== "string" ||
        !ratio.memberId.trim() ||
        !Number.isSafeInteger(ratio.weight) ||
        ratio.weight <= 0,
    ) ||
    new Set(ratios.map(({ memberId }) => memberId)).size !== ratios.length
  ) {
    return {
      success: false,
      errors: ["Choose unique people with positive whole-number ratios."],
    };
  }

  const totalWeight = ratios.reduce(
    (sum, { weight }) => sum + BigInt(weight),
    0n,
  );
  const shares = ratios.map(({ memberId, weight }) => {
    const numerator = BigInt(total) * BigInt(weight);
    return {
      memberId,
      amount: numerator / totalWeight,
      remainder: numerator % totalWeight,
    };
  });
  const allocated = shares.reduce((sum, { amount }) => sum + amount, 0n);
  const leftover = Number(BigInt(total) - allocated);
  const remainderOrder = [...shares].sort(
    (left, right) =>
      (left.remainder > right.remainder ? -1 : 0) ||
      (left.remainder < right.remainder ? 1 : 0) ||
      compareIds(left.memberId, right.memberId),
  );
  for (let index = 0; index < leftover; index += 1) {
    remainderOrder[index].amount += 1n;
  }

  return {
    success: true,
    value: shares
      .map(({ memberId, amount }) => ({ memberId, amount: Number(amount) }))
      .sort((left, right) => compareIds(left.memberId, right.memberId)),
  };
}

export function createSelectedEqualExpenseRecord(
  input: SelectedEqualExpenseInput,
  group: GroupSummary,
  factories: { createId: () => string; now: () => string },
): Validation<ExpensePostedRecord> {
  if (
    input.beneficiaryIds.length === 0 ||
    input.beneficiaryIds.some(
      (memberId) =>
        !group.members.some(
          (member) => member.id === memberId && !member.archived,
        ),
    )
  ) {
    return {
      success: false,
      errors: [
        "Choose one or more people from this group to share the expense.",
      ],
    };
  }
  return createExpenseRecord(
    input,
    group,
    factories,
    input.beneficiaryIds,
    "selected-equal",
    (total, memberIds) => splitEqual(total, memberIds),
  );
}

export function splitCustom(
  total: number,
  allocations: readonly ExpenseAllocation[],
): Validation<ExpenseAllocation[]> {
  if (!Number.isSafeInteger(total) || total <= 0) {
    return {
      success: false,
      errors: ["Expense total must be a positive safe integer."],
    };
  }
  if (
    !Array.isArray(allocations) ||
    allocations.length === 0 ||
    allocations.some(
      (allocation) =>
        !allocation ||
        typeof allocation.memberId !== "string" ||
        !allocation.memberId.trim() ||
        !Number.isSafeInteger(allocation.amount) ||
        allocation.amount <= 0,
    )
  ) {
    return {
      success: false,
      errors: ["Enter a positive amount for each person sharing the expense."],
    };
  }
  if (
    new Set(allocations.map(({ memberId }) => memberId)).size !==
    allocations.length
  ) {
    return {
      success: false,
      errors: ["Choose each person sharing the expense only once."],
    };
  }
  const allocated = allocations.reduce(
    (sum, { amount }) => sum + BigInt(amount),
    0n,
  );
  if (allocated !== BigInt(total)) {
    return {
      success: false,
      errors: ["Custom shares must total exactly the expense amount."],
    };
  }
  return {
    success: true,
    value: [...allocations].sort((left, right) =>
      compareIds(left.memberId, right.memberId),
    ),
  };
}

export function createCustomSplitExpenseRecord(
  input: CustomExpenseInput,
  group: GroupSummary,
  factories: { createId: () => string; now: () => string },
): Validation<ExpensePostedRecord> {
  if (
    !Array.isArray(input.allocations) ||
    input.allocations.some(
      (allocation) => !allocation || typeof allocation.memberId !== "string",
    )
  ) {
    return {
      success: false,
      errors: ["Enter an amount for each person sharing the expense."],
    };
  }
  if (
    input.allocations.some(
      ({ memberId }) =>
        !group.members.some(
          (member) => member.id === memberId && !member.archived,
        ),
    )
  ) {
    return {
      success: false,
      errors: ["Choose people from this group to share the expense."],
    };
  }
  const allocations = input.allocations.map(({ memberId, amount }) => ({
    memberId,
    amount,
  }));
  return createExpenseRecord(
    input,
    group,
    factories,
    allocations.map(({ memberId }) => memberId),
    "custom",
    (total) => splitCustom(total, allocations),
  );
}

export function createRatioExpenseRecord(
  input: RatioExpenseInput,
  group: GroupSummary,
  factories: { createId: () => string; now: () => string },
): Validation<ExpensePostedRecord> {
  if (
    !Array.isArray(input.ratios) ||
    input.ratios.some(
      (ratio) =>
        !ratio ||
        typeof ratio.memberId !== "string" ||
        !group.members.some(
          (member) => member.id === ratio.memberId && !member.archived,
        ),
    )
  ) {
    return {
      success: false,
      errors: ["Choose people from this group to share the expense."],
    };
  }
  const ratios = [...input.ratios].sort((left, right) =>
    compareIds(left.memberId, right.memberId),
  );
  return createExpenseRecord(
    input,
    group,
    factories,
    ratios.map(({ memberId }) => memberId),
    "ratio",
    (total) => splitByRatio(total, ratios),
    ratios,
  );
}

function createExpenseRecord(
  input: EqualExpenseInput,
  group: GroupSummary,
  factories: { createId: () => string; now: () => string },
  beneficiaryIds: readonly string[],
  allocationMethod: ExpensePostedRecord["allocationMethod"],
  allocate: (
    total: number,
    memberIds: readonly string[],
  ) => Validation<ExpenseAllocation[]>,
  ratios?: ExpenseRatio[],
  payerContributions?: readonly ExpensePayerContribution[],
): Validation<ExpensePostedRecord> {
  const errors: string[] = [];
  const description = input.description.trim();
  if (!description) errors.push("Enter an expense description.");
  if (!isExpenseDate(input.date)) errors.push("Enter a valid expense date.");

  const total = parseMinorUnits(input.amount, group.minorUnitDigits);
  if (!total.success) errors.push(...total.errors);

  const payers = total.success
    ? validatePayerContributions(
        payerContributions ?? [
          { memberId: input.payerId, amount: total.value },
        ],
        total.value,
        group.members,
      )
    : null;
  if (payers && !payers.success) errors.push(...payers.errors);

  if (errors.length > 0 || !total.success || !payers?.success) {
    return { success: false, errors };
  }

  const allocations = allocate(total.value, beneficiaryIds);
  if (!allocations.success) return allocations;

  const record: ExpensePostedRecord = {
    id: factories.createId(),
    groupId: group.id,
    type: "expense-posted",
    schemaVersion: 1,
    recordedAt: factories.now(),
    date: input.date,
    description,
    total: total.value,
    currency: group.currency,
    minorUnitDigits: group.minorUnitDigits,
    payers: payers.value,
    allocations: allocations.value,
    allocationMethod,
    ...(ratios ? { ratios } : {}),
    postings: [
      ...allocations.value
        .filter((allocation) => allocation.amount > 0)
        .map((allocation) => ({
          memberId: allocation.memberId,
          side: "debit" as const,
          amount: allocation.amount,
        })),
      ...payers.value.map(({ memberId, amount }) => ({
        memberId,
        side: "credit" as const,
        amount,
      })),
    ],
  };
  return { success: true, value: record };
}

export function createMultiPayerExpenseRecord(
  input: MultiPayerExpenseInput,
  group: GroupSummary,
  factories: { createId: () => string; now: () => string },
): Validation<ExpensePostedRecord> {
  const payers = Array.isArray(input.payers) ? input.payers : [];
  const baseInput = {
    description: input.description,
    amount: input.amount,
    date: input.date,
    payerId: payers[0]?.memberId ?? "",
  };
  const base =
    input.splitMethod === "ratio"
      ? createRatioExpenseRecord(
          { ...baseInput, ratios: input.ratios ?? [] },
          group,
          factories,
        )
      : input.splitMethod === "custom"
        ? createCustomSplitExpenseRecord(
            { ...baseInput, allocations: input.allocations ?? [] },
            group,
            factories,
          )
        : input.splitMethod === "selected-equal"
          ? createSelectedEqualExpenseRecord(
              { ...baseInput, beneficiaryIds: input.beneficiaryIds ?? [] },
              group,
              factories,
            )
          : input.splitMethod === "equal"
            ? createEqualExpenseRecord(baseInput, group, factories)
            : ({
                success: false,
                errors: ["Choose a supported split method."],
              } as Validation<ExpensePostedRecord>);
  if (!base.success) return base;

  const contributions = validatePayerContributions(
    payers,
    base.value.total,
    group.members,
  );
  if (!contributions.success) return contributions;

  const { payers: _basePayers, ...baseRecord } = base.value;
  return {
    success: true,
    value: {
      ...baseRecord,
      payers: contributions.value,
      postings: [
        ...baseRecord.postings.filter(({ side }) => side === "debit"),
        ...contributions.value.map(({ memberId, amount }) => ({
          memberId,
          side: "credit" as const,
          amount,
        })),
      ],
    },
  };
}

function validatePayerContributions(
  payers: readonly ExpensePayerContribution[],
  total: number,
  members: readonly GroupMember[],
): Validation<ExpensePayerContribution[]> {
  if (!Array.isArray(payers) || payers.length === 0) {
    return { success: false, errors: ["Choose who paid for this expense."] };
  }
  if (
    payers.some(
      (payer) =>
        !payer ||
        typeof payer.memberId !== "string" ||
        !Number.isSafeInteger(payer.amount) ||
        payer.amount <= 0,
    )
  ) {
    return {
      success: false,
      errors: ["Enter a positive amount for each person who paid."],
    };
  }
  if (new Set(payers.map(({ memberId }) => memberId)).size !== payers.length) {
    return {
      success: false,
      errors: ["Choose each person who paid only once."],
    };
  }
  if (
    payers.some(
      ({ memberId }) =>
        !members.some((member) => member.id === memberId && !member.archived),
    )
  ) {
    return {
      success: false,
      errors: [
        payers.length === 1
          ? "Choose an active payer from this group."
          : "Choose active payers from this group.",
      ],
    };
  }
  if (
    payers.reduce((sum, { amount }) => sum + BigInt(amount), 0n) !==
    BigInt(total)
  ) {
    return {
      success: false,
      errors: ["Payer contributions must total exactly the expense amount."],
    };
  }
  return {
    success: true,
    value: [...payers].sort((left, right) =>
      compareIds(left.memberId, right.memberId),
    ),
  };
}

export function createSettlementRecord(
  input: SettlementInput,
  group: GroupSummary,
  records: readonly LedgerRecord[],
  factories: { createId: () => string; now: () => string },
): Validation<SettlementPostedRecord> {
  const errors: string[] = [];
  const debtor = group.members.find(({ id }) => id === input.debtorId);
  const creditor = group.members.find(({ id }) => id === input.creditorId);
  if (!debtor) errors.push("Choose a debtor from this group.");
  if (!creditor) errors.push("Choose a creditor from this group.");
  if (input.debtorId === input.creditorId) {
    errors.push("Choose two different people for the settlement.");
  }

  const amount = parseMinorUnits(input.amount, group.minorUnitDigits);
  if (!amount.success) errors.push(...amount.errors);
  if (errors.length > 0 || !debtor || !creditor || !amount.success) {
    return { success: false, errors };
  }

  const balances = projectExpenseBalances(records, group.id, group.members);
  if (!balances.success) return balances;
  const outstanding = balances.value.find(
    ({ memberId }) => memberId === debtor.id,
  )?.balance;
  if (outstanding === undefined || outstanding >= 0) {
    return {
      success: false,
      errors: ["The selected debtor has no outstanding balance."],
    };
  }
  if (amount.value > -outstanding) {
    return {
      success: false,
      errors: [
        "The settlement cannot exceed the debtor's outstanding balance.",
      ],
    };
  }
  const creditorBalance = balances.value.find(
    ({ memberId }) => memberId === creditor.id,
  )?.balance;
  if (creditorBalance === undefined || creditorBalance <= 0) {
    return {
      success: false,
      errors: ["The selected creditor has no outstanding balance."],
    };
  }
  if (amount.value > creditorBalance) {
    return {
      success: false,
      errors: [
        "The settlement cannot exceed the creditor's outstanding balance.",
      ],
    };
  }

  return {
    success: true,
    value: {
      id: factories.createId(),
      groupId: group.id,
      type: "settlement-posted",
      schemaVersion: 1,
      recordedAt: factories.now(),
      debtorId: debtor.id,
      creditorId: creditor.id,
      amount: amount.value,
      currency: group.currency,
      minorUnitDigits: group.minorUnitDigits,
      postings: [
        { memberId: creditor.id, side: "debit", amount: amount.value },
        { memberId: debtor.id, side: "credit", amount: amount.value },
      ],
    },
  };
}

export function createExpenseCorrection(
  input: ExpenseCorrectionInput,
  group: GroupSummary,
  records: readonly LedgerRecord[],
  factories: { createId: () => string; now: () => string },
): Validation<{
  original: ExpensePostedRecord;
  correction: ExpenseCorrectionRecord;
  replacement?: ExpensePostedRecord;
}> {
  const original = records.find(
    (record): record is ExpensePostedRecord =>
      record.type === "expense-posted" &&
      record.id === input.expenseId &&
      record.groupId === group.id,
  );
  if (!original) {
    return {
      success: false,
      errors: ["Choose a posted expense from this group."],
    };
  }
  if (
    records.some(
      (record) =>
        record.type === "expense-corrected" &&
        record.reversesExpenseId === original.id,
    )
  ) {
    return { success: false, errors: ["This expense is already corrected."] };
  }
  const historyErrors = expenseCorrectionErrors(records, group.id);
  if (historyErrors.length > 0) {
    return { success: false, errors: historyErrors };
  }

  let replacement: ExpensePostedRecord | undefined;
  if (input.replacement) {
    const created = createSelectedEqualExpenseRecord(
      input.replacement,
      group,
      factories,
    );
    if (!created.success) return created;
    replacement = created.value;
  }

  const correction: ExpenseCorrectionRecord = {
    id: factories.createId(),
    groupId: group.id,
    type: "expense-corrected",
    schemaVersion: 1,
    recordedAt: factories.now(),
    reversesExpenseId: original.id,
    ...(replacement ? { replacementExpenseId: replacement.id } : {}),
    postings: inversePostings(original.postings),
  };
  const errors = expenseCorrectionErrors(
    [...records, correction, ...(replacement ? [replacement] : [])],
    group.id,
  );
  if (errors.length > 0) return { success: false, errors };
  return {
    success: true,
    value: { original, correction, ...(replacement ? { replacement } : {}) },
  };
}

export function expenseCorrectionErrors(
  records: readonly LedgerRecord[],
  groupId: string,
): string[] {
  const errors: string[] = [];
  const byId = new Map(records.map((record) => [record.id, record]));
  const correctedExpenseIds = new Set<string>();

  for (const record of records) {
    if (record.type !== "expense-corrected") continue;
    if (
      record.schemaVersion !== 1 ||
      record.groupId !== groupId ||
      !record.id.trim() ||
      !record.reversesExpenseId.trim() ||
      !Number.isFinite(Date.parse(record.recordedAt)) ||
      !Array.isArray(record.postings)
    ) {
      errors.push("Ledger history contains an invalid correction.");
      continue;
    }

    const original = byId.get(record.reversesExpenseId);
    if (original?.type !== "expense-posted" || original.groupId !== groupId) {
      errors.push(
        "A correction must reference a posted expense in this group.",
      );
      continue;
    }
    if (correctedExpenseIds.has(original.id)) {
      errors.push("An expense can be corrected only once.");
      continue;
    }
    correctedExpenseIds.add(original.id);

    if (record.replacementExpenseId !== undefined) {
      const replacement = byId.get(record.replacementExpenseId);
      if (
        replacement?.type !== "expense-posted" ||
        replacement.groupId !== groupId ||
        replacement.id === original.id
      ) {
        errors.push(
          "A correction replacement must be a posted expense in this group.",
        );
      }
    }

    if (!postingsAreInverse(record.postings, original.postings)) {
      errors.push(
        "Correction postings must exactly reverse the original expense.",
      );
    }
  }

  return errors;
}

export function createSettlementReversal(
  input: SettlementReversalInput,
  group: GroupSummary,
  records: readonly LedgerRecord[],
  factories: { createId: () => string; now: () => string },
): Validation<{
  original: SettlementPostedRecord;
  reversal: SettlementReversedRecord;
}> {
  const original = records.find(
    (record): record is SettlementPostedRecord =>
      record.type === "settlement-posted" &&
      record.id === input.settlementId &&
      record.groupId === group.id,
  );
  if (!original) {
    return {
      success: false,
      errors: ["Choose a posted settlement from this group."],
    };
  }
  if (
    records.some(
      (record) =>
        record.type === "settlement-reversed" &&
        record.reversesSettlementId === original.id,
    )
  ) {
    return { success: false, errors: ["This settlement is already reversed."] };
  }
  const historyErrors = settlementReversalErrors(records, group.id);
  if (historyErrors.length > 0) {
    return { success: false, errors: historyErrors };
  }

  const reversal: SettlementReversedRecord = {
    id: factories.createId(),
    groupId: group.id,
    type: "settlement-reversed",
    schemaVersion: 1,
    recordedAt: factories.now(),
    reversesSettlementId: original.id,
    postings: inversePostings(original.postings),
  };
  const errors = settlementReversalErrors([...records, reversal], group.id);
  if (errors.length > 0) return { success: false, errors };
  return { success: true, value: { original, reversal } };
}

export function settlementReversalErrors(
  records: readonly LedgerRecord[],
  groupId: string,
): string[] {
  const errors: string[] = [];
  const byId = new Map(records.map((record) => [record.id, record]));
  const reversedSettlementIds = new Set<string>();

  for (const record of records) {
    if (record.type !== "settlement-reversed") continue;
    if (
      record.schemaVersion !== 1 ||
      record.groupId !== groupId ||
      !record.id.trim() ||
      !record.reversesSettlementId.trim() ||
      !Number.isFinite(Date.parse(record.recordedAt)) ||
      !Array.isArray(record.postings)
    ) {
      errors.push("Ledger history contains an invalid settlement reversal.");
      continue;
    }

    const original = byId.get(record.reversesSettlementId);
    if (
      original?.type !== "settlement-posted" ||
      original.groupId !== groupId
    ) {
      errors.push(
        "A settlement reversal must reference a posted settlement in this group.",
      );
      continue;
    }
    if (reversedSettlementIds.has(original.id)) {
      errors.push("A settlement can be reversed only once.");
      continue;
    }
    reversedSettlementIds.add(original.id);

    if (!postingsAreInverse(record.postings, original.postings)) {
      errors.push(
        "Settlement reversal postings must exactly reverse the original settlement.",
      );
    }
  }

  return errors;
}

function postingsAreInverse(
  correction: readonly ExpensePosting[],
  original: readonly ExpensePosting[],
): boolean {
  if (correction.length !== original.length) return false;
  const expected = new Map<string, number>();
  for (const { memberId, side, amount } of original) {
    const key = `${memberId}\u0000${side === "debit" ? "credit" : "debit"}\u0000${amount}`;
    expected.set(key, (expected.get(key) ?? 0) + 1);
  }
  for (const { memberId, side, amount } of correction) {
    const key = `${memberId}\u0000${side}\u0000${amount}`;
    const count = expected.get(key);
    if (!count) return false;
    expected.set(key, count - 1);
  }
  return [...expected.values()].every((count) => count === 0);
}

export function projectExpenseBalances(
  records: readonly LedgerRecord[],
  groupId: string,
  members: readonly GroupMember[],
): Validation<ExpenseBalance[]> {
  const memberIds = new Set(members.map((member) => member.id));
  if (
    memberIds.size !== members.length ||
    members.some(({ id }) => !id.trim())
  ) {
    return { success: false, errors: ["Group member IDs must be unique."] };
  }

  const balances = new Map(members.map(({ id }) => [id, 0]));
  const errors: string[] = [
    ...expenseCorrectionErrors(records, groupId),
    ...settlementReversalErrors(records, groupId),
  ];
  for (const record of records) {
    if (
      (record.type !== "expense-posted" &&
        record.type !== "settlement-posted" &&
        record.type !== "expense-corrected" &&
        record.type !== "settlement-reversed") ||
      record.schemaVersion !== 1 ||
      record.groupId !== groupId
    ) {
      errors.push("Ledger history contains a record outside this group.");
      continue;
    }
    if (
      record.type === "settlement-posted" &&
      !isBalancedSettlementRecord(record)
    ) {
      errors.push("Ledger history contains an invalid settlement.");
      continue;
    }
    if (
      record.type === "expense-posted" &&
      !hasValidExpensePayerLedger(record)
    ) {
      errors.push("Ledger history contains an invalid expense.");
      continue;
    }

    let debits = 0n;
    let credits = 0n;
    for (const posting of record.postings) {
      if (!memberIds.has(posting.memberId)) {
        errors.push("Expense history references a person outside this group.");
        continue;
      }
      if (!Number.isSafeInteger(posting.amount) || posting.amount <= 0) {
        errors.push("Expense history contains an invalid posting amount.");
        continue;
      }
      if (posting.side === "debit") debits += BigInt(posting.amount);
      else if (posting.side === "credit") credits += BigInt(posting.amount);
      else errors.push("Expense history contains an invalid posting side.");

      const previous = balances.get(posting.memberId);
      const next =
        previous === undefined
          ? undefined
          : previous +
            (posting.side === "credit" ? posting.amount : -posting.amount);
      if (next === undefined || !Number.isSafeInteger(next)) {
        errors.push("Projected member balance exceeds the safe integer range.");
      } else {
        balances.set(posting.memberId, next);
      }
    }
    if (debits !== credits) {
      errors.push("Expense history contains an unbalanced journal entry.");
    }
  }

  if (
    [...balances.values()].reduce(
      (sum, balance) => sum + BigInt(balance),
      0n,
    ) !== 0n
  ) {
    errors.push("Group balances do not sum to zero.");
  }
  return errors.length > 0
    ? { success: false, errors }
    : {
        success: true,
        value: [...balances]
          .map(([memberId, balance]) => ({ memberId, balance }))
          .sort((left, right) => compareIds(left.memberId, right.memberId)),
      };
}

export function projectExpenseTotal(
  records: readonly LedgerRecord[],
  groupId: string,
): Validation<number> {
  if (records.some((record) => record.groupId !== groupId)) {
    return {
      success: false,
      errors: ["Ledger history contains a record outside this group."],
    };
  }
  const errors = expenseCorrectionErrors(records, groupId);
  if (errors.length > 0) return { success: false, errors };

  const corrected = new Set(
    records
      .filter((record) => record.type === "expense-corrected")
      .map(({ reversesExpenseId }) => reversesExpenseId),
  );
  let total = 0n;
  for (const record of records) {
    if (record.type !== "expense-posted" || corrected.has(record.id)) continue;
    if (!Number.isSafeInteger(record.total) || record.total <= 0) {
      return {
        success: false,
        errors: ["Ledger history contains an invalid expense."],
      };
    }
    total += BigInt(record.total);
  }
  if (total > BigInt(Number.MAX_SAFE_INTEGER)) {
    return {
      success: false,
      errors: ["The group total exceeds the safe integer range."],
    };
  }
  return { success: true, value: Number(total) };
}

export function formatMinorUnits(
  amount: number,
  minorUnitDigits: number,
  currency: string,
): string {
  const divisor = 10n ** BigInt(minorUnitDigits);
  const minor = BigInt(amount);
  const whole = minor / divisor;
  const fraction = (minor % divisor).toString().padStart(minorUnitDigits, "0");
  const currencyParts = new Intl.NumberFormat(undefined, {
    style: "currency",
    currency,
    minimumFractionDigits: minorUnitDigits,
    maximumFractionDigits: minorUnitDigits,
  }).formatToParts(0);
  const formattedWhole = new Intl.NumberFormat(undefined, {
    maximumFractionDigits: 0,
  }).format(whole);
  let replacedInteger = false;
  return currencyParts
    .map((part) => {
      if (part.type === "integer") {
        if (replacedInteger) return "";
        replacedInteger = true;
        return formattedWhole;
      }
      if (part.type === "group") return "";
      if (part.type === "fraction") return fraction;
      return part.value;
    })
    .join("");
}

function hasValidExpensePayerLedger(record: ExpensePostedRecord): boolean {
  if (record.payer !== undefined && record.payers !== undefined) return false;
  const payers = expensePayerContributions(record);
  if (
    payers.length === 0 ||
    new Set(payers.map(({ memberId }) => memberId)).size !== payers.length ||
    payers.some(
      (payer) =>
        !payer.memberId.trim() ||
        !Number.isSafeInteger(payer.amount) ||
        payer.amount <= 0,
    ) ||
    payers.reduce((sum, { amount }) => sum + BigInt(amount), 0n) !==
      BigInt(record.total)
  ) {
    return false;
  }
  const credits = record.postings.filter(({ side }) => side === "credit");
  return (
    credits.length === payers.length &&
    payers.every(({ memberId, amount }) =>
      credits.some(
        (credit) => credit.memberId === memberId && credit.amount === amount,
      ),
    )
  );
}

function isBalancedSettlementRecord(record: SettlementPostedRecord): boolean {
  return (
    Number.isSafeInteger(record.amount) &&
    record.amount > 0 &&
    Boolean(record.debtorId.trim()) &&
    Boolean(record.creditorId.trim()) &&
    record.debtorId !== record.creditorId &&
    record.postings.length === 2 &&
    record.postings.some(
      (posting) =>
        posting.memberId === record.creditorId &&
        posting.side === "debit" &&
        posting.amount === record.amount,
    ) &&
    record.postings.some(
      (posting) =>
        posting.memberId === record.debtorId &&
        posting.side === "credit" &&
        posting.amount === record.amount,
    )
  );
}

function isExpenseDate(date: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return false;
  const timestamp = Date.parse(`${date}T00:00:00.000Z`);
  return (
    Number.isFinite(timestamp) &&
    new Date(timestamp).toISOString().slice(0, 10) === date
  );
}

function compareIds(left: string, right: string): number {
  return left < right ? -1 : left > right ? 1 : 0;
}
