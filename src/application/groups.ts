import {
  createMemberStatusRecord,
  type GroupDetails,
  type GroupInput,
  type GroupMember,
  type GroupSummary,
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

export async function changeMemberStatusCommand(
  repository: GroupRepository,
  groupId: string,
  memberId: string,
  status: "active" | "archived",
  factories: RecordFactories,
  confirm?: (
    member: GroupMember,
    status: "active" | "archived",
    group: GroupSummary,
  ) => boolean,
): Promise<CommandResult<void>> {
  const group = (await repository.listGroups()).find(
    (candidate) => candidate.id === groupId,
  );
  if (!group) {
    return { success: false, errors: ["Choose a saved group."] };
  }
  const member = group.members.find((candidate) => candidate.id === memberId);
  if (!member) {
    return { success: false, errors: ["Choose a person from this group."] };
  }
  const validation = createMemberStatusRecord(
    group,
    await repository.listGroupRecords(groupId),
    memberId,
    status,
    factories,
  );
  if (!validation.success) return validation;
  if (confirm && !confirm(member, status, group)) {
    return { success: true, cancelled: true };
  }
  await repository.appendMemberStatus(validation.value);
  return { success: true, value: undefined };
}

export async function deleteGroupCommand(
  repository: GroupRepository,
  groupId: string,
  confirm?: (group: GroupSummary) => boolean,
): Promise<CommandResult<void>> {
  const group = (await repository.listGroups()).find(
    (candidate) => candidate.id === groupId,
  );
  if (!group) {
    return { success: false, errors: ["Choose a saved group."] };
  }
  if (confirm && !confirm(group)) {
    return { success: true, cancelled: true };
  }
  await repository.deleteGroup(groupId);
  return { success: true, value: undefined };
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
