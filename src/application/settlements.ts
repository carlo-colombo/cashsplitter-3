import {
  createSettlementRecord,
  type LedgerRecord,
  type SettlementInput,
  type SettlementPostedRecord,
} from "../domain/expenses";
import type { GroupSummary, RecordFactories } from "../domain/groups";
import type { GroupRepository } from "../storage/groups";
import type { CommandResult } from "./groups";

export async function postSettlementCommand(
  repository: GroupRepository,
  groupId: string,
  input: SettlementInput,
  factories: RecordFactories,
  confirm?: (record: SettlementPostedRecord, group: GroupSummary) => boolean,
): Promise<CommandResult<string>> {
  const group = (await repository.listGroups()).find(
    (candidate) => candidate.id === groupId,
  );
  if (!group) {
    return { success: false, errors: ["Choose a saved group."] };
  }

  const history: LedgerRecord[] = await repository.listLedgerRecords(groupId);
  const validation = createSettlementRecord(input, group, history, factories);
  if (!validation.success) return validation;
  if (confirm && !confirm(validation.value, group)) {
    return { success: true, cancelled: true };
  }

  await repository.postSettlement(validation.value);
  return { success: true, value: validation.value.id };
}
