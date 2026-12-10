import type { Validation } from "../domain/groups";
import type { GroupBundle } from "../share/group-bundle";
import { createGroupBundle } from "../share/group-bundle";
import type { GroupRepository } from "../storage/groups";

export async function exportGroupBundleCommand(
  repository: GroupRepository,
  groupId: string,
  exportedAt: string,
): Promise<Validation<GroupBundle>> {
  const group = (await repository.listGroups()).find(
    (candidate) => candidate.id === groupId,
  );
  if (!group) {
    return { success: false, errors: ["Choose a saved group."] };
  }

  const [groupRecords, ledgerRecords] = await Promise.all([
    repository.listGroupRecords(groupId),
    repository.listLedgerRecords(groupId),
  ]);
  return createGroupBundle(
    group,
    [...groupRecords, ...ledgerRecords],
    exportedAt,
  );
}
