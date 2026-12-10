import type { LedgerRecord } from "./expenses";
import type { GroupRecord } from "./groups";

export type GroupMergeRecord = GroupRecord | LedgerRecord;

export type GroupMergeConflict = {
  id: string;
  type: string;
  reason:
    | "record-content"
    | "group-identity"
    | "member-identity"
    | "duplicate-incoming-id";
};

export type GroupMergePlan = {
  additions: GroupMergeRecord[];
  duplicates: GroupMergeRecord[];
  conflicts: GroupMergeConflict[];
};

export function planGroupMerge(
  groupId: string,
  incoming: readonly GroupMergeRecord[],
  existing: readonly GroupMergeRecord[],
): GroupMergePlan {
  const existingById = new Map(existing.map((record) => [record.id, record]));
  const existingGroupRecords = existing.filter(
    (record) => record.groupId === groupId,
  );
  const incomingIds = new Set<string>();
  const existingMemberIds = new Set(
    existingGroupRecords.flatMap((record) =>
      record.type === "member-added" ? [record.member.id] : [],
    ),
  );
  const existingGroupCreated = existingGroupRecords.some(
    (record) => record.type === "group-created",
  );
  const plan: GroupMergePlan = { additions: [], duplicates: [], conflicts: [] };

  for (const record of incoming) {
    if (incomingIds.has(record.id)) {
      plan.conflicts.push({
        id: record.id,
        type: record.type,
        reason: "duplicate-incoming-id",
      });
      continue;
    }
    incomingIds.add(record.id);

    if (record.groupId !== groupId) {
      plan.conflicts.push({
        id: record.id,
        type: record.type,
        reason: "group-identity",
      });
      continue;
    }

    const matchingId = existingById.get(record.id);
    if (matchingId) {
      if (sameRecordContent(record, matchingId)) {
        plan.duplicates.push(record);
      } else {
        plan.conflicts.push({
          id: record.id,
          type: record.type,
          reason: "record-content",
        });
      }
      continue;
    }

    if (record.type === "group-created" && existingGroupCreated) {
      plan.conflicts.push({
        id: record.id,
        type: record.type,
        reason: "group-identity",
      });
      continue;
    }

    if (
      record.type === "member-added" &&
      existingMemberIds.has(record.member.id)
    ) {
      plan.conflicts.push({
        id: record.id,
        type: record.type,
        reason: "member-identity",
      });
      continue;
    }

    plan.additions.push(record);
  }

  return plan;
}

export function sameRecordContent(
  left: GroupMergeRecord,
  right: GroupMergeRecord,
): boolean {
  return (
    JSON.stringify(canonicalize(left)) === JSON.stringify(canonicalize(right))
  );
}

function canonicalize(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonicalize);
  if (typeof value !== "object" || value === null) return value;
  return Object.fromEntries(
    Object.entries(value)
      .sort(([left], [right]) => left.localeCompare(right))
      .map(([key, child]) => [key, canonicalize(child)]),
  );
}
