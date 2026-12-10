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

export type GroupRecord = GroupCreatedRecord | MemberAddedRecord;

export type GroupMember = { id: string; name: string };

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
      groups.get(record.groupId)?.members.push(record.member);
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
