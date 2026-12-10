import {
  type CustomExpenseInput,
  createCustomSplitExpenseRecord,
  createEqualExpenseRecord,
  createExpenseCorrection,
  createMultiPayerExpenseRecord,
  createRatioExpenseRecord,
  createSelectedEqualExpenseRecord,
  type EqualExpenseInput,
  type ExpenseCorrectionInput,
  type ExpensePostedRecord,
  type MultiPayerExpenseInput,
  type RatioExpenseInput,
  type SelectedEqualExpenseInput,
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

export async function postRatioSplitCommand(
  repository: GroupRepository,
  groupId: string,
  input: RatioExpenseInput,
  factories: RecordFactories,
  confirm?: (record: ExpensePostedRecord, group: GroupSummary) => boolean,
): Promise<CommandResult<string>> {
  const group = (await repository.listGroups()).find(
    (candidate) => candidate.id === groupId,
  );
  if (!group) {
    return { success: false, errors: ["Choose a saved group."] };
  }

  const validation = createRatioExpenseRecord(input, group, factories);
  if (!validation.success) return validation;
  if (confirm && !confirm(validation.value, group)) {
    return { success: true, cancelled: true };
  }

  await repository.postExpense(validation.value);
  return { success: true, value: validation.value.id };
}

export async function postCustomSplitCommand(
  repository: GroupRepository,
  groupId: string,
  input: CustomExpenseInput,
  factories: RecordFactories,
  confirm?: (record: ExpensePostedRecord, group: GroupSummary) => boolean,
): Promise<CommandResult<string>> {
  const group = (await repository.listGroups()).find(
    (candidate) => candidate.id === groupId,
  );
  if (!group) {
    return { success: false, errors: ["Choose a saved group."] };
  }

  const validation = createCustomSplitExpenseRecord(input, group, factories);
  if (!validation.success) return validation;
  if (confirm && !confirm(validation.value, group)) {
    return { success: true, cancelled: true };
  }

  await repository.postExpense(validation.value);
  return { success: true, value: validation.value.id };
}

export async function postSelectedEqualSplitCommand(
  repository: GroupRepository,
  groupId: string,
  input: SelectedEqualExpenseInput,
  factories: RecordFactories,
  confirm?: (record: ExpensePostedRecord, group: GroupSummary) => boolean,
): Promise<CommandResult<string>> {
  const group = (await repository.listGroups()).find(
    (candidate) => candidate.id === groupId,
  );
  if (!group) {
    return { success: false, errors: ["Choose a saved group."] };
  }

  const validation = createSelectedEqualExpenseRecord(input, group, factories);
  if (!validation.success) return validation;
  if (confirm && !confirm(validation.value, group)) {
    return { success: true, cancelled: true };
  }

  await repository.postExpense(validation.value);
  return { success: true, value: validation.value.id };
}

export async function postMultiPayerExpenseCommand(
  repository: GroupRepository,
  groupId: string,
  input: MultiPayerExpenseInput,
  factories: RecordFactories,
  confirm?: (record: ExpensePostedRecord, group: GroupSummary) => boolean,
): Promise<CommandResult<string>> {
  const group = (await repository.listGroups()).find(
    (candidate) => candidate.id === groupId,
  );
  if (!group) {
    return { success: false, errors: ["Choose a saved group."] };
  }

  const validation = createMultiPayerExpenseRecord(input, group, factories);
  if (!validation.success) return validation;
  if (confirm && !confirm(validation.value, group)) {
    return { success: true, cancelled: true };
  }

  await repository.postExpense(validation.value);
  return { success: true, value: validation.value.id };
}

export async function postExpenseCorrectionCommand(
  repository: GroupRepository,
  groupId: string,
  input: ExpenseCorrectionInput,
  factories: RecordFactories,
  confirm?: (
    original: ExpensePostedRecord,
    replacement: ExpensePostedRecord | undefined,
    group: GroupSummary,
  ) => boolean,
): Promise<CommandResult<{ correctionId: string; replacementId?: string }>> {
  const group = (await repository.listGroups()).find(
    (candidate) => candidate.id === groupId,
  );
  if (!group) {
    return { success: false, errors: ["Choose a saved group."] };
  }

  const records = await repository.listLedgerRecords(groupId);
  const validation = createExpenseCorrection(input, group, records, factories);
  if (!validation.success) return validation;
  const { original, correction, replacement } = validation.value;
  if (confirm && !confirm(original, replacement, group)) {
    return { success: true, cancelled: true };
  }

  await repository.postExpenseCorrection(correction, replacement);
  return {
    success: true,
    value: {
      correctionId: correction.id,
      ...(replacement ? { replacementId: replacement.id } : {}),
    },
  };
}
