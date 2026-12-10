import { expect, test } from "@playwright/test";
import {
  createGroupRecords,
  createMemberStatusRecord,
  type GroupRecord,
  projectGroups,
  projectMemberStatus,
  validateGroupInput,
  validateMemberName,
  validateMemberStatusHistory,
} from "../src/domain/groups";

test("validates supported currencies and derives their standard precision", () => {
  for (const [currency, minorUnitDigits] of [
    ["usd", 2],
    ["JPY", 0],
    ["KWD", 3],
  ] as const) {
    const result = validateGroupInput({
      name: " Weekend trip ",
      currency,
      memberNames: [" Alex ", "", "Sam"],
    });

    expect(result).toEqual({
      success: true,
      value: {
        name: "Weekend trip",
        currency: currency.toUpperCase(),
        minorUnitDigits,
        memberNames: ["Alex", "Sam"],
      },
    });
  }
});

test("rejects missing group details and unsupported currency codes", () => {
  const result = validateGroupInput({
    name: "  ",
    currency: "ZZZ",
    memberNames: ["", "  "],
  });

  expect(result).toEqual({
    success: false,
    errors: [
      "Enter a group name.",
      "Choose a supported ISO 4217 currency code.",
      "Add at least one person.",
    ],
  });
});

test("validates a person's display name", () => {
  expect(validateMemberName(" Alex ")).toEqual({
    success: true,
    value: "Alex",
  });
  expect(validateMemberName("  ")).toEqual({
    success: false,
    errors: ["Enter a person's name."],
  });
});

test("archives and restores a member through append-only, group-scoped status records", () => {
  const records: GroupRecord[] = [
    {
      id: "group-record",
      groupId: "group-1",
      type: "group-created",
      schemaVersion: 1,
      recordedAt: "2026-03-22T00:00:00.000Z",
      name: "Weekend",
      currency: "EUR",
      minorUnitDigits: 2,
    },
    {
      id: "member-record",
      groupId: "group-1",
      type: "member-added",
      schemaVersion: 1,
      recordedAt: "2026-03-22T00:00:00.000Z",
      member: { id: "member-1", name: "Alex" },
    },
  ];
  let nextId = 0;
  let group = projectGroups(records)[0];
  const archived = createMemberStatusRecord(
    group,
    records,
    "member-1",
    "archived",
    { createId: () => `status-${++nextId}`, now: () => "time-1" },
  );
  expect(archived).toMatchObject({
    success: true,
    value: {
      type: "member-status-changed",
      memberId: "member-1",
      status: "archived",
      previousStatusRecordId: null,
    },
  });
  if (!archived.success) return;

  const archivedRecords = [...records, archived.value];
  group = projectGroups(archivedRecords)[0];
  expect(group.members).toEqual([
    { id: "member-1", name: "Alex", archived: true },
  ]);
  expect(
    createMemberStatusRecord(group, archivedRecords, "member-1", "archived", {
      createId: () => "unused",
      now: () => "time-2",
    }),
  ).toMatchObject({
    success: false,
    errors: ["This person is already archived."],
  });

  const restored = createMemberStatusRecord(
    group,
    archivedRecords,
    "member-1",
    "active",
    { createId: () => `status-${++nextId}`, now: () => "time-2" },
  );
  expect(restored).toMatchObject({
    success: true,
    value: {
      type: "member-status-changed",
      memberId: "member-1",
      status: "active",
      previousStatusRecordId: archived.value.id,
    },
  });
  if (!restored.success) return;

  const restoredRecords = [...archivedRecords, restored.value];
  expect(projectMemberStatus(restoredRecords, "group-1", "member-1")).toEqual({
    success: true,
    value: { status: "active", headRecordId: restored.value.id },
  });
  expect(projectGroups([...records, restored.value, archived.value])).toEqual(
    projectGroups(restoredRecords),
  );
  expect(projectGroups(restoredRecords)[0].members).toEqual([
    { id: "member-1", name: "Alex" },
  ]);
  expect(validateMemberStatusHistory(restoredRecords, "group-1")).toEqual({
    success: true,
    value: undefined,
  });
  expect(
    createMemberStatusRecord(
      group,
      archivedRecords,
      "outside-member",
      "active",
      { createId: () => "unused", now: () => "time-3" },
    ),
  ).toMatchObject({
    success: false,
    errors: ["Choose a person from this group."],
  });
});

test("group projection is independent of record order", () => {
  const records: GroupRecord[] = [
    {
      id: "record-group-b",
      groupId: "group-b",
      type: "group-created",
      schemaVersion: 1,
      recordedAt: "time-2",
      name: "Beta group",
      currency: "EUR",
      minorUnitDigits: 2,
    },
    {
      id: "record-member-z",
      groupId: "group-a",
      type: "member-added",
      schemaVersion: 1,
      recordedAt: "time-4",
      member: { id: "member-z", name: "Zoe" },
    },
    {
      id: "record-member-b",
      groupId: "group-b",
      type: "member-added",
      schemaVersion: 1,
      recordedAt: "time-3",
      member: { id: "member-b", name: "Bo" },
    },
    {
      id: "record-group-a",
      groupId: "group-a",
      type: "group-created",
      schemaVersion: 1,
      recordedAt: "time-1",
      name: "Alpha group",
      currency: "USD",
      minorUnitDigits: 2,
    },
    {
      id: "record-member-a",
      groupId: "group-a",
      type: "member-added",
      schemaVersion: 1,
      recordedAt: "time-5",
      member: { id: "member-a", name: "Ari" },
    },
  ];
  const expected = projectGroups(records);

  expect(expected.map(({ name }) => name)).toEqual([
    "Alpha group",
    "Beta group",
  ]);
  expect(projectGroups([...records].reverse())).toEqual(expected);
  expect(
    projectGroups([records[2], records[4], records[0], records[3], records[1]]),
  ).toEqual(expected);
});

test("group creation uses explicit ID and timestamp factories", () => {
  let nextId = 0;
  let nextTimestamp = 0;
  const result = validateGroupInput({
    name: "Kuwait trip",
    currency: "KWD",
    memberNames: ["Alex"],
  });
  if (!result.success) {
    throw new Error(result.errors.join(" "));
  }

  const created = createGroupRecords(result.value, {
    createId: () => `id-${++nextId}`,
    now: () => `time-${++nextTimestamp}`,
  });

  expect(created.groupId).toBe("id-1");
  expect(created.records).toEqual([
    {
      id: "id-2",
      groupId: "id-1",
      type: "group-created",
      schemaVersion: 1,
      recordedAt: "time-1",
      name: "Kuwait trip",
      currency: "KWD",
      minorUnitDigits: 3,
    },
    {
      id: "id-3",
      groupId: "id-1",
      type: "member-added",
      schemaVersion: 1,
      recordedAt: "time-2",
      member: { id: "id-4", name: "Alex" },
    },
  ]);
});
