import {
  type ExpensePostedRecord,
  formatMinorUnits,
  type SettlementPostedRecord,
} from "../domain/expenses";
import type { Validation } from "../domain/groups";
import type { GroupBundle, GroupBundleRecord } from "../share/group-bundle";
import { decodeGroupBundle } from "../share/group-bundle";
import type { GroupRepository } from "../storage/groups";

export type GroupImportPreview = {
  groupId: string;
  groupName: string;
  currency: string;
  people: Array<{ id: string; name: string }>;
  records: Array<{ id: string; type: string; summary: string }>;
};

type CheckedImport = { bundle: GroupBundle; preview: GroupImportPreview };

export async function previewGroupImportCommand(
  repository: GroupRepository,
  source: string,
): Promise<Validation<GroupImportPreview>> {
  const checked = await checkImport(repository, source);
  return checked.success
    ? { success: true, value: checked.value.preview }
    : checked;
}

export async function confirmGroupImportCommand(
  repository: GroupRepository,
  source: string,
): Promise<Validation<GroupImportPreview>> {
  const checked = await checkImport(repository, source);
  if (!checked.success) return checked;
  try {
    await repository.importGroupRecords(checked.value.bundle.records);
    return { success: true, value: checked.value.preview };
  } catch (error) {
    return invalid(errorMessage(error, "Could not import this group."));
  }
}

async function checkImport(
  repository: GroupRepository,
  source: string,
): Promise<Validation<CheckedImport>> {
  const decoded = decodeGroupBundle(source);
  if (!decoded.success) return decoded;
  try {
    await repository.checkGroupImport(
      decoded.value.groupId,
      decoded.value.records,
    );
  } catch (error) {
    return invalid(errorMessage(error, "This group cannot be imported."));
  }
  return {
    success: true,
    value: {
      bundle: decoded.value,
      preview: makePreview(decoded.value),
    },
  };
}

function makePreview(bundle: GroupBundle): GroupImportPreview {
  const members = bundle.records
    .filter((record) => record.type === "member-added")
    .map(({ member }) => member);
  const names = new Map(members.map(({ id, name }) => [id, name]));
  return {
    groupId: bundle.groupId,
    groupName: bundle.group.name,
    currency: bundle.group.currency,
    people: members,
    records: bundle.records.map((record) => ({
      id: record.id,
      type: record.type,
      summary: summarizeRecord(record, bundle.group.minorUnitDigits, names),
    })),
  };
}

function summarizeRecord(
  record: GroupBundleRecord,
  minorUnitDigits: number,
  names: ReadonlyMap<string, string>,
): string {
  if (record.type === "group-created") return "Group created";
  if (record.type === "member-added")
    return `Person added: ${record.member.name}`;
  if (record.type === "settlement-posted")
    return summarizeSettlement(record, minorUnitDigits, names);
  return summarizeExpense(record, minorUnitDigits);
}

function summarizeSettlement(
  record: SettlementPostedRecord,
  minorUnitDigits: number,
  names: ReadonlyMap<string, string>,
): string {
  return `${names.get(record.debtorId)} paid ${names.get(record.creditorId)} · ${formatMinorUnits(record.amount, minorUnitDigits, record.currency)}`;
}

function summarizeExpense(
  record: ExpensePostedRecord,
  minorUnitDigits: number,
): string {
  return `${record.description} · ${record.date} · ${formatMinorUnits(record.total, minorUnitDigits, record.currency)}`;
}

function errorMessage(error: unknown, fallback: string): string {
  return error instanceof Error ? error.message : fallback;
}

function invalid(message: string): Validation<never> {
  return { success: false, errors: [message] };
}
