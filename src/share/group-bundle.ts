import {
  type ExpenseCorrectionRecord,
  type ExpensePostedRecord,
  expenseCorrectionErrors,
  expensePayerContributions,
  isLedgerRecord,
  type LedgerRecord,
  type SettlementPostedRecord,
  type SettlementReversedRecord,
  settlementReversalErrors,
  splitByRatio,
  splitEqual,
} from "../domain/expenses";
import type {
  GroupCreatedRecord,
  GroupRecord,
  GroupSummary,
  MemberAddedRecord,
  MemberStatusChangedRecord,
  Validation,
} from "../domain/groups";
import { validateMemberStatusHistory } from "../domain/groups";

export type GroupBundleRecord = GroupRecord | LedgerRecord;

export type GroupBundle = {
  format: "cashsplitter.group";
  version: 1;
  groupId: string;
  exportedAt: string;
  group: {
    name: string;
    currency: string;
    minorUnitDigits: number;
  };
  records: GroupBundleRecord[];
};

type JsonObject = Record<string, unknown>;

export function createGroupBundle(
  group: GroupSummary,
  records: readonly GroupBundleRecord[],
  exportedAt: string,
): Validation<GroupBundle> {
  return validateGroupBundle({
    format: "cashsplitter.group",
    version: 1,
    groupId: group.id,
    exportedAt,
    group: {
      name: group.name,
      currency: group.currency,
      minorUnitDigits: group.minorUnitDigits,
    },
    records: [...records],
  });
}

export function serializeGroupBundle(bundle: GroupBundle): string {
  return JSON.stringify(bundle, null, 2);
}

export function decodeGroupBundle(source: string): Validation<GroupBundle> {
  let value: unknown;
  try {
    value = JSON.parse(source);
  } catch {
    return invalid("The group bundle is not valid JSON.");
  }
  return validateGroupBundle(value);
}

export function validateGroupBundle(value: unknown): Validation<GroupBundle> {
  if (!isObject(value)) return invalid("The group bundle must be an object.");
  if (value.format !== "cashsplitter.group") {
    return invalid("This file is not a CashSplitter group bundle.");
  }
  if (value.version !== 1) {
    return invalid("This group bundle version is not supported.");
  }
  if (
    !isNonEmptyString(value.groupId) ||
    !isTimestamp(value.exportedAt) ||
    !isObject(value.group) ||
    !isNonEmptyString(value.group.name) ||
    !isValidCurrency(value.group.currency) ||
    !isMinorUnitDigits(value.group.minorUnitDigits) ||
    !hasStandardCurrencyPrecision(
      value.group.currency,
      value.group.minorUnitDigits,
    ) ||
    !Array.isArray(value.records)
  ) {
    return invalid("The group bundle metadata is incomplete or invalid.");
  }

  const group = value.group;
  const records = value.records;
  if (records.some((record) => !isGroupBundleRecord(record))) {
    return invalid("The bundle contains an unsupported or malformed record.");
  }
  const validRecords = records as GroupBundleRecord[];
  const recordIds = new Set<string>();
  const memberIds = new Set<string>();
  let groupCreated: GroupCreatedRecord | undefined;

  for (const record of validRecords) {
    if (record.groupId !== value.groupId) {
      return invalid("Every bundle record must belong to its group.");
    }
    if (recordIds.has(record.id)) {
      return invalid("The bundle contains duplicate record IDs.");
    }
    recordIds.add(record.id);

    if (record.type === "group-created") {
      if (groupCreated) {
        return invalid("The bundle must contain exactly one group record.");
      }
      if (
        record.name !== group.name ||
        record.currency !== group.currency ||
        record.minorUnitDigits !== group.minorUnitDigits
      ) {
        return invalid("The group metadata does not match its saved record.");
      }
      groupCreated = record;
    } else if (record.type === "member-added") {
      if (memberIds.has(record.member.id)) {
        return invalid("The bundle contains duplicate member IDs.");
      }
      memberIds.add(record.member.id);
    }
  }

  if (!groupCreated || memberIds.size === 0) {
    return invalid("The bundle must contain a group and at least one person.");
  }
  const groupRecords = validRecords.filter(
    (record): record is GroupRecord =>
      record.type === "group-created" ||
      record.type === "member-added" ||
      record.type === "member-status-changed",
  );
  const statusHistory = validateMemberStatusHistory(
    groupRecords,
    value.groupId,
  );
  if (!statusHistory.success) return statusHistory;

  for (const record of validRecords) {
    if (
      record.type === "expense-posted" &&
      !isValidExpense(record, group, memberIds)
    ) {
      return invalid(
        "The bundle contains an expense with invalid group references or ledger amounts.",
      );
    }
    if (
      record.type === "settlement-posted" &&
      !isValidSettlement(record, group, memberIds)
    ) {
      return invalid(
        "The bundle contains a settlement with invalid group references or ledger amounts.",
      );
    }
  }
  const correctionErrors = [
    ...expenseCorrectionErrors(
      validRecords.filter(isLedgerRecord),
      value.groupId,
    ),
    ...settlementReversalErrors(
      validRecords.filter(isLedgerRecord),
      value.groupId,
    ),
  ];
  if (correctionErrors.length > 0) {
    return invalid(correctionErrors.join(" "));
  }

  return { success: true, value: value as unknown as GroupBundle };
}

function isGroupBundleRecord(value: unknown): value is GroupBundleRecord {
  return (
    isGroupCreatedRecord(value) ||
    isMemberAddedRecord(value) ||
    isMemberStatusChangedRecord(value) ||
    isExpensePostedRecord(value) ||
    isSettlementPostedRecord(value) ||
    isExpenseCorrectionRecord(value) ||
    isSettlementReversedRecord(value)
  );
}

function isGroupCreatedRecord(value: unknown): value is GroupCreatedRecord {
  return (
    hasRecordMetadata(value, "group-created") &&
    isNonEmptyString(value.name) &&
    isValidCurrency(value.currency) &&
    isMinorUnitDigits(value.minorUnitDigits)
  );
}

function isMemberAddedRecord(value: unknown): value is MemberAddedRecord {
  return (
    hasRecordMetadata(value, "member-added") &&
    isObject(value.member) &&
    isNonEmptyString(value.member.id) &&
    isNonEmptyString(value.member.name)
  );
}

function isMemberStatusChangedRecord(
  value: unknown,
): value is MemberStatusChangedRecord {
  return (
    hasRecordMetadata(value, "member-status-changed") &&
    isNonEmptyString(value.memberId) &&
    (value.status === "active" || value.status === "archived") &&
    (value.previousStatusRecordId === null ||
      isNonEmptyString(value.previousStatusRecordId))
  );
}

function isExpensePostedRecord(value: unknown): value is ExpensePostedRecord {
  return (
    hasRecordMetadata(value, "expense-posted") &&
    isNonEmptyString(value.date) &&
    isNonEmptyString(value.description) &&
    Number.isSafeInteger(value.total) &&
    (value.total as number) > 0 &&
    isValidCurrency(value.currency) &&
    isMinorUnitDigits(value.minorUnitDigits) &&
    (value.payer === undefined) !== (value.payers === undefined) &&
    (isObject(value.payer)
      ? isNonEmptyString(value.payer.memberId) &&
        Number.isSafeInteger(value.payer.amount)
      : Array.isArray(value.payers) &&
        value.payers.length > 0 &&
        value.payers.every(
          (payer) =>
            isObject(payer) &&
            isNonEmptyString(payer.memberId) &&
            Number.isSafeInteger(payer.amount),
        )) &&
    Array.isArray(value.allocations) &&
    value.allocations.every(
      (allocation) =>
        isObject(allocation) &&
        isNonEmptyString(allocation.memberId) &&
        Number.isSafeInteger(allocation.amount) &&
        (allocation.amount as number) >= 0,
    ) &&
    (((value.allocationMethod === "equal" ||
      value.allocationMethod === "selected-equal" ||
      value.allocationMethod === "custom") &&
      value.ratios === undefined) ||
      (value.allocationMethod === "ratio" &&
        Array.isArray(value.ratios) &&
        value.ratios.every(
          (ratio) =>
            isObject(ratio) &&
            isNonEmptyString(ratio.memberId) &&
            Number.isSafeInteger(ratio.weight) &&
            (ratio.weight as number) > 0,
        ))) &&
    Array.isArray(value.postings) &&
    value.postings.every(
      (posting) =>
        isObject(posting) &&
        isNonEmptyString(posting.memberId) &&
        (posting.side === "debit" || posting.side === "credit") &&
        Number.isSafeInteger(posting.amount) &&
        (posting.amount as number) > 0,
    )
  );
}

function isSettlementPostedRecord(
  value: unknown,
): value is SettlementPostedRecord {
  return (
    hasRecordMetadata(value, "settlement-posted") &&
    isNonEmptyString(value.debtorId) &&
    isNonEmptyString(value.creditorId) &&
    Number.isSafeInteger(value.amount) &&
    isValidCurrency(value.currency) &&
    isMinorUnitDigits(value.minorUnitDigits) &&
    Array.isArray(value.postings) &&
    value.postings.every(
      (posting) =>
        isObject(posting) &&
        isNonEmptyString(posting.memberId) &&
        (posting.side === "debit" || posting.side === "credit") &&
        Number.isSafeInteger(posting.amount) &&
        (posting.amount as number) > 0,
    )
  );
}

function isExpenseCorrectionRecord(
  value: unknown,
): value is ExpenseCorrectionRecord {
  return (
    hasRecordMetadata(value, "expense-corrected") &&
    isNonEmptyString(value.reversesExpenseId) &&
    (value.replacementExpenseId === undefined ||
      isNonEmptyString(value.replacementExpenseId)) &&
    Array.isArray(value.postings) &&
    value.postings.every(
      (posting) =>
        isObject(posting) &&
        isNonEmptyString(posting.memberId) &&
        (posting.side === "debit" || posting.side === "credit") &&
        Number.isSafeInteger(posting.amount) &&
        (posting.amount as number) > 0,
    )
  );
}

function isSettlementReversedRecord(
  value: unknown,
): value is SettlementReversedRecord {
  return (
    hasRecordMetadata(value, "settlement-reversed") &&
    isNonEmptyString(value.reversesSettlementId) &&
    Array.isArray(value.postings) &&
    value.postings.every(
      (posting) =>
        isObject(posting) &&
        isNonEmptyString(posting.memberId) &&
        (posting.side === "debit" || posting.side === "credit") &&
        Number.isSafeInteger(posting.amount) &&
        (posting.amount as number) > 0,
    )
  );
}

function hasRecordMetadata(value: unknown, type: string): value is JsonObject {
  return (
    isObject(value) &&
    isNonEmptyString(value.id) &&
    isNonEmptyString(value.groupId) &&
    value.type === type &&
    value.schemaVersion === 1 &&
    isTimestamp(value.recordedAt)
  );
}

function isValidSettlement(
  record: SettlementPostedRecord,
  group: JsonObject,
  memberIds: ReadonlySet<string>,
): boolean {
  return (
    record.amount > 0 &&
    record.currency === group.currency &&
    record.minorUnitDigits === group.minorUnitDigits &&
    record.debtorId !== record.creditorId &&
    memberIds.has(record.debtorId) &&
    memberIds.has(record.creditorId) &&
    record.postings.length === 2 &&
    record.postings.some(
      ({ memberId, side, amount }) =>
        memberId === record.creditorId &&
        side === "debit" &&
        amount === record.amount,
    ) &&
    record.postings.some(
      ({ memberId, side, amount }) =>
        memberId === record.debtorId &&
        side === "credit" &&
        amount === record.amount,
    )
  );
}

function isValidExpense(
  record: ExpensePostedRecord,
  group: JsonObject,
  memberIds: ReadonlySet<string>,
): boolean {
  if (record.payer !== undefined && record.payers !== undefined) return false;
  const payers = expensePayerContributions(record);
  if (
    record.currency !== group.currency ||
    record.minorUnitDigits !== group.minorUnitDigits ||
    !isValidDate(record.date) ||
    payers.length === 0 ||
    new Set(payers.map(({ memberId }) => memberId)).size !== payers.length ||
    payers.some(
      (payer) =>
        !Number.isSafeInteger(payer.amount) ||
        payer.amount <= 0 ||
        !memberIds.has(payer.memberId),
    ) ||
    payers.reduce((sum, { amount }) => sum + BigInt(amount), 0n) !==
      BigInt(record.total)
  ) {
    return false;
  }

  const allocations = new Map<string, number>();
  let allocationTotal = 0n;
  for (const allocation of record.allocations) {
    if (
      !memberIds.has(allocation.memberId) ||
      allocations.has(allocation.memberId) ||
      (record.allocationMethod === "custom" && allocation.amount <= 0)
    ) {
      return false;
    }
    allocations.set(allocation.memberId, allocation.amount);
    allocationTotal += BigInt(allocation.amount);
  }
  if (allocationTotal !== BigInt(record.total)) return false;
  if (record.allocationMethod !== "custom") {
    const expectedAllocations =
      record.allocationMethod === "ratio" && record.ratios
        ? splitByRatio(record.total, record.ratios)
        : splitEqual(record.total, [...allocations.keys()]);
    if (
      !expectedAllocations.success ||
      expectedAllocations.value.some(
        ({ memberId, amount }) => allocations.get(memberId) !== amount,
      )
    ) {
      return false;
    }
  }

  const debitTotals = new Map<string, number>();
  const expectedCredits = new Map(
    payers.map(({ memberId, amount }) => [memberId, amount]),
  );
  let debits = 0n;
  let creditsTotal = 0n;
  for (const posting of record.postings) {
    if (!memberIds.has(posting.memberId)) return false;
    if (posting.side === "debit") {
      debits += BigInt(posting.amount);
      debitTotals.set(
        posting.memberId,
        (debitTotals.get(posting.memberId) ?? 0) + posting.amount,
      );
    } else {
      if (expectedCredits.get(posting.memberId) !== posting.amount)
        return false;
      expectedCredits.delete(posting.memberId);
      creditsTotal += BigInt(posting.amount);
    }
  }
  if (
    debits !== BigInt(record.total) ||
    creditsTotal !== BigInt(record.total) ||
    expectedCredits.size > 0
  ) {
    return false;
  }

  for (const [memberId, amount] of allocations) {
    if ((debitTotals.get(memberId) ?? 0) !== amount) return false;
  }
  return [...debitTotals.keys()].every((memberId) => allocations.has(memberId));
}

function isObject(value: unknown): value is JsonObject {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

function isValidCurrency(value: unknown): value is string {
  return (
    typeof value === "string" &&
    /^[A-Z]{3}$/.test(value) &&
    Intl.supportedValuesOf("currency").includes(value)
  );
}

function isMinorUnitDigits(value: unknown): value is number {
  return (
    Number.isSafeInteger(value) &&
    (value as number) >= 0 &&
    (value as number) <= 20
  );
}

function hasStandardCurrencyPrecision(
  currency: string,
  digits: number,
): boolean {
  return (
    new Intl.NumberFormat("en", {
      style: "currency",
      currency,
    }).resolvedOptions().maximumFractionDigits === digits
  );
}

function isTimestamp(value: unknown): value is string {
  return typeof value === "string" && Number.isFinite(Date.parse(value));
}

function isValidDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const timestamp = Date.parse(`${value}T00:00:00.000Z`);
  return (
    Number.isFinite(timestamp) &&
    new Date(timestamp).toISOString().slice(0, 10) === value
  );
}

function invalid(message: string): Validation<never> {
  return { success: false, errors: [message] };
}
