import { type ExpensePostedRecord, formatMinorUnits } from "../domain/expenses";
import { type GroupMergeConflict, planGroupMerge } from "../domain/group-merge";
import {
  type GroupRecord,
  type Validation,
  validateMemberStatusHistory,
} from "../domain/groups";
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

export type GroupMergePreview = {
  groupId: string;
  groupName: string;
  currency: string;
  additions: GroupMergeRecordSummary[];
  duplicates: GroupMergeRecordSummary[];
  conflicts: GroupMergeConflict[];
};

export type GroupMergeRecordSummary = {
  id: string;
  type: string;
  summary: string;
};

export type GroupBundlePreview =
  | { kind: "import"; value: GroupImportPreview }
  | { kind: "merge"; value: GroupMergePreview };

type CheckedImport = { bundle: GroupBundle; preview: GroupImportPreview };
type CheckedMerge = { bundle: GroupBundle; preview: GroupMergePreview };

export async function previewGroupImportCommand(
  repository: GroupRepository,
  source: string,
): Promise<Validation<GroupImportPreview>> {
  const decoded = decodeGroupBundle(source);
  if (!decoded.success) return decoded;
  const checked = await checkImport(repository, decoded.value);
  return checked.success
    ? { success: true, value: checked.value.preview }
    : checked;
}

export async function previewGroupMergeCommand(
  repository: GroupRepository,
  source: string,
): Promise<Validation<GroupMergePreview>> {
  const decoded = decodeGroupBundle(source);
  if (!decoded.success) return decoded;
  const checked = await checkMerge(repository, decoded.value);
  return checked.success
    ? { success: true, value: checked.value.preview }
    : checked;
}

export async function previewGroupBundleCommand(
  repository: GroupRepository,
  source: string,
): Promise<Validation<GroupBundlePreview>> {
  const decoded = decodeGroupBundle(source);
  if (!decoded.success) return decoded;
  const existingGroup = (await repository.listGroups()).some(
    ({ id }) => id === decoded.value.groupId,
  );
  if (existingGroup) {
    const checked = await checkMerge(repository, decoded.value);
    return checked.success
      ? {
          success: true,
          value: { kind: "merge", value: checked.value.preview },
        }
      : checked;
  }
  const checked = await checkImport(repository, decoded.value);
  return checked.success
    ? { success: true, value: { kind: "import", value: checked.value.preview } }
    : checked;
}

export async function confirmGroupImportCommand(
  repository: GroupRepository,
  source: string,
): Promise<Validation<GroupImportPreview>> {
  const decoded = decodeGroupBundle(source);
  if (!decoded.success) return decoded;
  const checked = await checkImport(repository, decoded.value);
  if (!checked.success) return checked;
  try {
    await repository.importGroupRecords(checked.value.bundle.records);
    return { success: true, value: checked.value.preview };
  } catch (error) {
    return invalid(errorMessage(error, "Could not import this group."));
  }
}

export async function confirmGroupMergeCommand(
  repository: GroupRepository,
  source: string,
): Promise<Validation<GroupMergePreview>> {
  const decoded = decodeGroupBundle(source);
  if (!decoded.success) return decoded;
  const checked = await checkMerge(repository, decoded.value);
  if (!checked.success) return checked;
  if (checked.value.preview.conflicts.length > 0) {
    return invalid(formatMergeConflicts(checked.value.preview.conflicts));
  }
  try {
    await repository.mergeGroupRecords(
      checked.value.bundle.groupId,
      checked.value.bundle.records,
    );
    return { success: true, value: checked.value.preview };
  } catch (error) {
    return invalid(errorMessage(error, "Could not merge this group."));
  }
}

async function checkImport(
  repository: GroupRepository,
  bundle: GroupBundle,
): Promise<Validation<CheckedImport>> {
  try {
    await repository.checkGroupImport(bundle.groupId, bundle.records);
  } catch (error) {
    return invalid(errorMessage(error, "This group cannot be imported."));
  }
  return {
    success: true,
    value: { bundle, preview: makeImportPreview(bundle) },
  };
}

async function checkMerge(
  repository: GroupRepository,
  bundle: GroupBundle,
): Promise<Validation<CheckedMerge>> {
  const group = (await repository.listGroups()).find(
    (candidate) => candidate.id === bundle.groupId,
  );
  if (!group)
    return invalid("Choose a bundle for a group saved on this device.");

  try {
    const existingRecords = await repository.listAllRecords();
    const names = new Map(group.members.map(({ id, name }) => [id, name]));
    for (const record of bundle.records) {
      if (record.type === "member-added") {
        names.set(record.member.id, record.member.name);
      }
    }
    const plan = planGroupMerge(
      bundle.groupId,
      bundle.records,
      existingRecords,
    );
    const groupHistory = [...existingRecords, ...plan.additions].filter(
      (record): record is GroupRecord =>
        record.groupId === bundle.groupId &&
        (record.type === "group-created" ||
          record.type === "member-added" ||
          record.type === "member-status-changed"),
    );
    const statusHistory = validateMemberStatusHistory(
      groupHistory,
      bundle.groupId,
    );
    if (!statusHistory.success) {
      return { success: false, errors: statusHistory.errors };
    }
    return {
      success: true,
      value: {
        bundle,
        preview: {
          groupId: group.id,
          groupName: group.name,
          currency: group.currency,
          additions: plan.additions.map((record) =>
            summarizeMergeRecord(record, group.minorUnitDigits, names),
          ),
          duplicates: plan.duplicates.map((record) =>
            summarizeMergeRecord(record, group.minorUnitDigits, names),
          ),
          conflicts: plan.conflicts,
        },
      },
    };
  } catch (error) {
    return invalid(errorMessage(error, "Could not preview this group merge."));
  }
}

function makeImportPreview(bundle: GroupBundle): GroupImportPreview {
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

function summarizeMergeRecord(
  record: GroupBundleRecord,
  minorUnitDigits: number,
  names: ReadonlyMap<string, string>,
): GroupMergeRecordSummary {
  return {
    id: record.id,
    type: record.type,
    summary: summarizeRecord(record, minorUnitDigits, names),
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
  if (record.type === "member-status-changed") {
    return `Person ${record.status === "archived" ? "archived" : "restored"}: ${names.get(record.memberId)}`;
  }
  if (record.type === "settlement-posted") {
    return `${names.get(record.debtorId)} paid ${names.get(record.creditorId)} · ${formatMinorUnits(record.amount, minorUnitDigits, record.currency)}`;
  }
  if (record.type === "settlement-reversed") {
    return "Settlement reversal";
  }
  if (record.type === "expense-corrected") {
    return record.replacementExpenseId
      ? "Expense correction · reversal and replacement"
      : "Expense correction · reversal";
  }
  return summarizeExpense(record, minorUnitDigits);
}

function summarizeExpense(
  record: ExpensePostedRecord,
  minorUnitDigits: number,
): string {
  return `${record.description} · ${record.date} · ${formatMinorUnits(record.total, minorUnitDigits, record.currency)}`;
}

function formatMergeConflicts(
  conflicts: readonly GroupMergeConflict[],
): string {
  return `The merge is blocked by ${conflicts.length} record conflict${conflicts.length === 1 ? "" : "s"}.`;
}

function errorMessage(error: unknown, fallback: string): string {
  return error instanceof Error ? error.message : fallback;
}

function invalid(message: string): Validation<never> {
  return { success: false, errors: [message] };
}
