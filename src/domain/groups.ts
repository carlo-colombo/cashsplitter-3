export type GroupInput = {
  name: string;
  currency: string;
  memberNames: readonly string[];
};

export type GroupDetails = {
  name: string;
  currency: string;
  minorUnitDigits: number;
  memberNames: string[];
};

export type Validation<T> =
  | { success: true; value: T }
  | { success: false; errors: string[] };

export type GroupCreatedRecord = {
  id: string;
  groupId: string;
  type: "group-created";
  schemaVersion: 1;
  recordedAt: string;
  name: string;
  currency: string;
  minorUnitDigits: number;
};

export type MemberAddedRecord = {
  id: string;
  groupId: string;
  type: "member-added";
  schemaVersion: 1;
  recordedAt: string;
  member: { id: string; name: string };
};

export type MemberStatusChangedRecord = {
  id: string;
  groupId: string;
  type: "member-status-changed";
  schemaVersion: 1;
  recordedAt: string;
  memberId: string;
  status: "active" | "archived";
  previousStatusRecordId: string | null;
};

export type GroupRecord =
  | GroupCreatedRecord
  | MemberAddedRecord
  | MemberStatusChangedRecord;

export type GroupMember = { id: string; name: string; archived?: boolean };

export type GroupSummary = {
  id: string;
  name: string;
  currency: string;
  minorUnitDigits: number;
  members: GroupMember[];
};

export type RecordFactories = {
  createId: () => string;
  now: () => string;
};

export function validateGroupInput(
  input: GroupInput,
): Validation<GroupDetails> {
  const name = input.name.trim();
  const currency = input.currency.trim().toUpperCase();
  const memberNames = input.memberNames
    .map((memberName) => memberName.trim())
    .filter(Boolean);
  const errors: string[] = [];
  let minorUnitDigits = 0;

  if (!name) {
    errors.push("Enter a group name.");
  }
  if (!/^[A-Z]{3}$/.test(currency)) {
    errors.push("Enter a three-letter currency code, such as USD.");
  } else if (!Intl.supportedValuesOf("currency").includes(currency)) {
    errors.push("Choose a supported ISO 4217 currency code.");
  } else {
    const fractionDigits = new Intl.NumberFormat("en", {
      style: "currency",
      currency,
    }).resolvedOptions().maximumFractionDigits;
    if (fractionDigits === undefined) {
      errors.push("Could not determine this currency's standard precision.");
    } else {
      minorUnitDigits = fractionDigits;
    }
  }
  if (memberNames.length === 0) {
    errors.push("Add at least one person.");
  }

  return errors.length > 0
    ? { success: false, errors }
    : {
        success: true,
        value: { name, currency, minorUnitDigits, memberNames },
      };
}

export function validateMemberName(name: string): Validation<string> {
  const trimmedName = name.trim();
  return trimmedName
    ? { success: true, value: trimmedName }
    : { success: false, errors: ["Enter a person's name."] };
}

export function createGroupRecords(
  details: GroupDetails,
  factories: RecordFactories,
): { groupId: string; records: GroupRecord[] } {
  const groupId = factories.createId();
  const records: GroupRecord[] = [
    {
      id: factories.createId(),
      groupId,
      type: "group-created",
      schemaVersion: 1,
      recordedAt: factories.now(),
      name: details.name,
      currency: details.currency,
      minorUnitDigits: details.minorUnitDigits,
    },
    ...createMemberRecords(groupId, details.memberNames, factories),
  ];
  return { groupId, records };
}

export function createMemberRecords(
  groupId: string,
  names: readonly string[],
  factories: RecordFactories,
): MemberAddedRecord[] {
  return names.map((name) => ({
    id: factories.createId(),
    groupId,
    type: "member-added",
    schemaVersion: 1,
    recordedAt: factories.now(),
    member: { id: factories.createId(), name },
  }));
}

export function projectMemberStatus(
  records: readonly GroupRecord[],
  groupId: string,
  memberId: string,
): Validation<{ status: "active" | "archived"; headRecordId: string | null }> {
  const events = records.filter(
    (record): record is MemberStatusChangedRecord =>
      record.type === "member-status-changed" &&
      record.groupId === groupId &&
      record.memberId === memberId,
  );
  if (events.length === 0) {
    return { success: true, value: { status: "active", headRecordId: null } };
  }

  const byId = new Map(events.map((event) => [event.id, event]));
  const children = new Map<string, MemberStatusChangedRecord[]>();
  const roots = events.filter((event) => event.previousStatusRecordId === null);
  for (const event of events) {
    if (event.previousStatusRecordId === null) continue;
    const parent = byId.get(event.previousStatusRecordId);
    if (!parent || parent.status === event.status) {
      return {
        success: false,
        errors: ["Member status history contains an invalid transition."],
      };
    }
    const siblings = children.get(parent.id) ?? [];
    siblings.push(event);
    children.set(parent.id, siblings);
  }
  if (roots.length !== 1 || roots[0].status !== "archived") {
    return {
      success: false,
      errors: ["Member status history contains an invalid starting state."],
    };
  }

  let current = roots[0];
  const visited = new Set<string>();
  while (true) {
    if (visited.has(current.id)) {
      return {
        success: false,
        errors: ["Member status history contains a cycle."],
      };
    }
    visited.add(current.id);
    const next = children.get(current.id) ?? [];
    if (next.length > 1) {
      return {
        success: false,
        errors: ["Member status history contains conflicting transitions."],
      };
    }
    if (next.length === 0) break;
    current = next[0];
  }
  if (visited.size !== events.length) {
    return {
      success: false,
      errors: ["Member status history contains an unlinked transition."],
    };
  }
  return {
    success: true,
    value: { status: current.status, headRecordId: current.id },
  };
}

export function validateMemberStatusHistory(
  records: readonly GroupRecord[],
  groupId: string,
): Validation<void> {
  const groupRecords = records.filter((record) => record.groupId === groupId);
  const memberIds = groupRecords
    .filter(
      (record): record is MemberAddedRecord => record.type === "member-added",
    )
    .map(({ member }) => member.id);
  if (new Set(memberIds).size !== memberIds.length) {
    return { success: false, errors: ["Group member IDs must be unique."] };
  }
  for (const record of groupRecords) {
    if (
      record.type === "member-status-changed" &&
      !memberIds.includes(record.memberId)
    ) {
      return {
        success: false,
        errors: [
          "Member status records must reference a person in their group.",
        ],
      };
    }
  }
  for (const memberId of memberIds) {
    const status = projectMemberStatus(groupRecords, groupId, memberId);
    if (!status.success) return status;
  }
  return { success: true, value: undefined };
}

export function createMemberStatusRecord(
  group: GroupSummary,
  records: readonly GroupRecord[],
  memberId: string,
  status: "active" | "archived",
  factories: RecordFactories,
): Validation<MemberStatusChangedRecord> {
  if (records.some((record) => record.groupId !== group.id)) {
    return {
      success: false,
      errors: ["Member status history must belong to this group."],
    };
  }
  const member = group.members.find(({ id }) => id === memberId);
  if (!member) {
    return {
      success: false,
      errors: ["Choose a person from this group."],
    };
  }
  const history = validateMemberStatusHistory(records, group.id);
  if (!history.success) return history;
  const current = projectMemberStatus(records, group.id, memberId);
  if (!current.success) return current;
  const expectedStatus = member.archived ? "archived" : "active";
  if (current.value.status !== expectedStatus) {
    return {
      success: false,
      errors: ["Member status does not match the saved status history."],
    };
  }
  if (current.value.status === status) {
    return {
      success: false,
      errors: [
        status === "archived"
          ? "This person is already archived."
          : "This person is already active.",
      ],
    };
  }
  return {
    success: true,
    value: {
      id: factories.createId(),
      groupId: group.id,
      type: "member-status-changed",
      schemaVersion: 1,
      recordedAt: factories.now(),
      memberId,
      status,
      previousStatusRecordId: current.value.headRecordId,
    },
  };
}

export function validateMemberStatusAppend(
  record: MemberStatusChangedRecord,
  existingRecords: readonly GroupRecord[],
): Validation<void> {
  if (
    !record.id.trim() ||
    !record.groupId.trim() ||
    !record.memberId.trim() ||
    record.schemaVersion !== 1 ||
    !Number.isFinite(Date.parse(record.recordedAt)) ||
    (record.status !== "active" && record.status !== "archived") ||
    (record.previousStatusRecordId !== null &&
      !record.previousStatusRecordId.trim())
  ) {
    return { success: false, errors: ["Member status record is invalid."] };
  }
  if (existingRecords.some((existing) => existing.groupId !== record.groupId)) {
    return {
      success: false,
      errors: ["Member status history must belong to this group."],
    };
  }
  const history = validateMemberStatusHistory(existingRecords, record.groupId);
  if (!history.success) return history;
  const member = projectGroups(existingRecords)
    .find(({ id }) => id === record.groupId)
    ?.members.find(({ id }) => id === record.memberId);
  if (!member) {
    return {
      success: false,
      errors: ["Choose a person from this group."],
    };
  }
  const current = projectMemberStatus(
    existingRecords,
    record.groupId,
    record.memberId,
  );
  if (!current.success) return current;
  if (
    record.previousStatusRecordId !== current.value.headRecordId ||
    current.value.status === record.status
  ) {
    return {
      success: false,
      errors: ["Member status has changed; reload the group and try again."],
    };
  }
  return { success: true, value: undefined };
}

export function projectGroups(records: readonly GroupRecord[]): GroupSummary[] {
  const groups = new Map<string, GroupSummary>();

  for (const record of records) {
    if (record.type === "group-created" && !groups.has(record.groupId)) {
      groups.set(record.groupId, {
        id: record.groupId,
        name: record.name,
        currency: record.currency,
        minorUnitDigits: record.minorUnitDigits,
        members: [],
      });
    }
  }

  for (const record of records) {
    if (record.type === "member-added") {
      groups.get(record.groupId)?.members.push({ ...record.member });
    }
  }

  for (const group of groups.values()) {
    for (const member of group.members) {
      const status = projectMemberStatus(records, group.id, member.id);
      if (!status.success || status.value.status === "archived") {
        member.archived = true;
      }
    }
  }

  return [...groups.values()]
    .map((group) => ({
      ...group,
      members: group.members.sort((left, right) =>
        left.id.localeCompare(right.id),
      ),
    }))
    .sort(
      (left, right) =>
        left.name.localeCompare(right.name) || left.id.localeCompare(right.id),
    );
}
