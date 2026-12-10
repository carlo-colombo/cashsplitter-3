import { expect, test } from "@playwright/test";
import {
  createGroupRecords,
  validateGroupInput,
  validateMemberName,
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
