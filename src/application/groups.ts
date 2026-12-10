import {
  type GroupDetails,
  type GroupInput,
  type RecordFactories,
  type Validation,
  validateGroupInput,
  validateMemberName,
} from "../domain/groups";
import type { GroupRepository } from "../storage/groups";

export type CommandResult<T> =
  | Validation<T>
  | { success: true; cancelled: true };

export async function createGroupCommand(
  repository: GroupRepository,
  input: GroupInput,
  factories: RecordFactories,
  confirm?: (details: GroupDetails) => boolean,
): Promise<CommandResult<string>> {
  const validation = validateGroupInput(input);
  if (!validation.success) return validation;
  if (confirm && !confirm(validation.value)) {
    return { success: true, cancelled: true };
  }
  return {
    success: true,
    value: await repository.createGroup(validation.value, factories),
  };
}

export async function addMemberCommand(
  repository: GroupRepository,
  groupId: string,
  name: string,
  factories: RecordFactories,
  confirm?: (name: string) => boolean,
): Promise<CommandResult<void>> {
  const validation = validateMemberName(name);
  if (!validation.success) return validation;
  if (confirm && !confirm(validation.value)) {
    return { success: true, cancelled: true };
  }
  await repository.addMembers(groupId, [validation.value], factories);
  return { success: true, value: undefined };
}
