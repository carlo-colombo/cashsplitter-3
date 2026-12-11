import { formatMinorUnits } from "../domain/expenses";
import { type Validation, validateGroupInput } from "../domain/groups";
import {
  parseSplitwiseCsv,
  type SplitwiseImport,
  splitwiseGroupBundle,
} from "../share/splitwise-csv";
import type { GroupRepository, GroupStoredRecord } from "../storage/groups";

export type SplitwisePreviewRecord = { id: string; summary: string };

export type SplitwiseImportPreview = {
  groupId: string;
  groupName: string;
  currency: string;
  members: Array<{ id: string; name: string }>;
  expenses: SplitwisePreviewRecord[];
  settlements: SplitwisePreviewRecord[];
  balances: Array<{ memberId: string; name: string; label: string }>;
};

export async function previewSplitwiseImportCommand(
  repository: GroupRepository,
  source: string,
): Promise<Validation<SplitwiseImportPreview>> {
  const parsed = await parseSplitwiseCsv(source);
  if (!parsed.success) return parsed;
  const bundle = splitwiseGroupBundle(parsed.value, parsed.value.groupName);
  if (!bundle.success) return bundle;
  const unavailable = await checkImportable(
    repository,
    bundle.value.groupId,
    bundle.value.records,
  );
  if (unavailable) return unavailable;
  return { success: true, value: makePreview(parsed.value) };
}

export async function confirmSplitwiseImportCommand(
  repository: GroupRepository,
  source: string,
  groupName: string,
): Promise<Validation<{ groupId: string; groupName: string }>> {
  const parsed = await parseSplitwiseCsv(source);
  if (!parsed.success) return parsed;
  const details = validateGroupInput({
    name: groupName,
    currency: parsed.value.currency,
    memberNames: parsed.value.members.map(({ name }) => name),
  });
  if (!details.success) return details;
  if (details.value.minorUnitDigits !== parsed.value.minorUnitDigits) {
    return invalid(
      "The group currency precision does not match the Splitwise CSV.",
    );
  }
  const bundle = splitwiseGroupBundle(parsed.value, details.value.name);
  if (!bundle.success) return bundle;
  const unavailable = await checkImportable(
    repository,
    bundle.value.groupId,
    bundle.value.records,
  );
  if (unavailable) return unavailable;
  try {
    await repository.importGroupRecords(bundle.value.records);
  } catch (error) {
    return invalid(
      error instanceof Error
        ? error.message
        : "Could not import this Splitwise group.",
    );
  }
  return {
    success: true,
    value: { groupId: parsed.value.groupId, groupName: details.value.name },
  };
}

async function checkImportable(
  repository: GroupRepository,
  groupId: string,
  records: readonly GroupStoredRecord[],
): Promise<Validation<never> | null> {
  try {
    await repository.checkGroupImport(groupId, records);
    return null;
  } catch (error) {
    const message =
      error instanceof Error
        ? error.message
        : "Could not validate this Splitwise import.";
    return invalid(
      message.includes("already exists")
        ? "This Splitwise file was already imported on this device."
        : message,
    );
  }
}

function makePreview(imported: SplitwiseImport): SplitwiseImportPreview {
  const names = new Map(
    imported.members.map(({ id, name }) => [id, name] as const),
  );
  return {
    groupId: imported.groupId,
    groupName: imported.groupName,
    currency: imported.currency,
    members: imported.members,
    expenses: imported.entries.flatMap((entry) =>
      entry.kind === "expense"
        ? [
            {
              id: entry.id,
              summary: `${entry.description} · ${entry.date} · ${formatMinorUnits(entry.total, imported.minorUnitDigits, imported.currency)}`,
            },
          ]
        : [],
    ),
    settlements: imported.entries.flatMap((entry) =>
      entry.kind === "settlement"
        ? [
            {
              id: entry.id,
              summary: `${names.get(entry.debtorId)} paid ${names.get(entry.creditorId)} · ${formatMinorUnits(entry.amount, imported.minorUnitDigits, imported.currency)}`,
            },
          ]
        : [],
    ),
    balances: imported.balances.map(({ memberId, name, balance }) => ({
      memberId,
      name,
      label:
        balance > 0
          ? `is owed ${formatMinorUnits(balance, imported.minorUnitDigits, imported.currency)}`
          : balance < 0
            ? `owes ${formatMinorUnits(-balance, imported.minorUnitDigits, imported.currency)}`
            : "settled",
    })),
  };
}

function invalid(message: string): Validation<never> {
  return { success: false, errors: [message] };
}
