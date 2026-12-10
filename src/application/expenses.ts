import {
  createEqualExpenseRecord,
  type EqualExpenseInput,
  type ExpensePostedRecord,
} from "../domain/expenses";
import type {
  GroupSummary,
  RecordFactories,
  Validation,
} from "../domain/groups";
import type { GroupRepository } from "../storage/groups";
import type { CommandResult } from "./groups";

export async function postEqualExpenseCommand(
  repository: GroupRepository,
  groupId: string,
  input: EqualExpenseInput,
  factories: RecordFactories,
  confirm?: (record: ExpensePostedRecord, group: GroupSummary) => boolean,
): Promise<CommandResult<string>> {
  const group = (await repository.listGroups()).find(
    (candidate) => candidate.id === groupId,
  );
  if (!group) {
    return { success: false, errors: ["Choose a saved group."] };
  }

  const validation: Validation<ExpensePostedRecord> = createEqualExpenseRecord(
    input,
    group,
    factories,
  );
  if (!validation.success) return validation;
  if (confirm && !confirm(validation.value, group)) {
    return { success: true, cancelled: true };
  }

  await repository.postExpense(validation.value);
  return { success: true, value: validation.value.id };
}
