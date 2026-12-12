import { expect, test } from "@playwright/test";
import { IDBFactory } from "fake-indexeddb";
import {
  type ModelContextRegistrar,
  registerWebMcpTools,
} from "../src/application/webmcp";
import {
  createEqualExpenseRecord,
  createSettlementRecord,
  type ExpenseCorrectionRecord,
  type ExpensePostedRecord,
  type SettlementPostedRecord,
  type SettlementReversedRecord,
} from "../src/domain/expenses";
import { planGroupMerge } from "../src/domain/group-merge";
import type {
  GroupDetails,
  GroupRecord,
  GroupSummary,
} from "../src/domain/groups";
import { createShareInbox } from "../src/pwa/share-inbox";
import type { UpdateToolActions } from "../src/pwa/update-actions";
import {
  createGroupBundle,
  serializeGroupBundle,
} from "../src/share/group-bundle";
import type { GroupRepository } from "../src/storage/groups";
import { createGroupRepository } from "../src/storage/groups";

type RegisteredTool = Parameters<ModelContextRegistrar["registerTool"]>[0];
type RegistrationOptions = Parameters<ModelContextRegistrar["registerTool"]>[1];

test("registers scoped schemas and safety hints through the injected registrar", async () => {
  const registrations: Array<{
    tool: RegisteredTool;
    options: RegistrationOptions;
  }> = [];
  let finishRegistration!: () => void;
  const registrationGate = new Promise<void>((resolve) => {
    finishRegistration = resolve;
  });
  const registrar: ModelContextRegistrar = {
    registerTool: async (tool, options) => {
      await registrationGate;
      registrations.push({ tool, options });
    },
  };
  const readiness: Promise<unknown>[] = [];
  const signal = new AbortController().signal;
  const dependencies = makeDependencies();
  registrar.waitForToolsUntil = (toolsReady) => readiness.push(toolsReady);

  const registration = registerWebMcpTools(
    registrar,
    dependencies.dependencies,
    signal,
  );
  expect(readiness).toHaveLength(1);
  let settled = false;
  void registration.then(() => {
    settled = true;
  });
  await Promise.resolve();
  expect(settled).toBe(false);
  finishRegistration();
  expect(await registration).toBe(true);
  expect(await readiness[0]).toHaveLength(25);
  expect(registrations.map(({ tool }) => tool.name)).toEqual([
    "list_groups",
    "create_group",
    "add_member",
    "archive_group_member",
    "post_equal_expense",
    "post_selected_equal_split",
    "post_ratio_split",
    "post_custom_split",
    "post_multi_payer_expense",
    "correct_expense",
    "record_settlement",
    "reverse_settlement",
    "preview_group_import",
    "confirm_group_import",
    "preview_group_merge",
    "confirm_group_merge",
    "preview_splitwise_import",
    "confirm_splitwise_import",
    "export_group_bundle",
    "delete_group",
    "navigate_home",
    "check_updates",
    "apply_update",
    "preview_pending_import",
    "confirm_pending_import",
  ]);
  for (const { tool, options } of registrations) {
    expect(tool.inputSchema.type).toBe("object");
    expect(tool.outputSchema.type).toBe("object");
    expect(options?.signal).toBe(signal);
    expect(options?.exposedTo).toBeUndefined();
  }

  const tools = new Map(registrations.map(({ tool }) => [tool.name, tool]));
  expect(tools.get("list_groups")?.annotations).toEqual({
    readOnlyHint: true,
    untrustedContentHint: true,
  });
  expect(tools.get("check_updates")?.annotations).toEqual({
    readOnlyHint: true,
  });
  expect(tools.get("create_group")?.annotations).toEqual({
    consequentialHint: true,
  });
  expect(tools.get("add_member")?.annotations).toEqual({
    consequentialHint: true,
  });
  expect(tools.get("archive_group_member")?.annotations).toEqual({
    consequentialHint: true,
  });
  expect(tools.get("post_equal_expense")?.annotations).toEqual({
    consequentialHint: true,
  });
  expect(tools.get("post_selected_equal_split")?.annotations).toEqual({
    consequentialHint: true,
  });
  expect(tools.get("post_ratio_split")?.annotations).toEqual({
    consequentialHint: true,
  });
  expect(tools.get("post_custom_split")?.annotations).toEqual({
    consequentialHint: true,
  });
  expect(tools.get("post_multi_payer_expense")?.annotations).toEqual({
    consequentialHint: true,
  });
  expect(tools.get("correct_expense")?.annotations).toEqual({
    consequentialHint: true,
  });
  expect(tools.get("record_settlement")?.annotations).toEqual({
    consequentialHint: true,
  });
  expect(tools.get("reverse_settlement")?.annotations).toEqual({
    consequentialHint: true,
  });
  expect(tools.get("preview_group_import")?.annotations).toEqual({
    readOnlyHint: true,
    untrustedContentHint: true,
  });
  expect(tools.get("confirm_group_import")?.annotations).toEqual({
    consequentialHint: true,
    untrustedContentHint: true,
  });
  expect(tools.get("preview_group_merge")?.annotations).toEqual({
    readOnlyHint: true,
    untrustedContentHint: true,
  });
  expect(tools.get("confirm_group_merge")?.annotations).toEqual({
    consequentialHint: true,
    untrustedContentHint: true,
  });
  expect(tools.get("preview_splitwise_import")?.annotations).toEqual({
    readOnlyHint: true,
    untrustedContentHint: true,
  });
  expect(tools.get("confirm_splitwise_import")?.annotations).toEqual({
    consequentialHint: true,
    untrustedContentHint: true,
  });
  expect(tools.get("preview_pending_import")?.annotations).toEqual({
    readOnlyHint: true,
    untrustedContentHint: true,
  });
  expect(tools.get("confirm_pending_import")?.annotations).toEqual({
    consequentialHint: true,
    untrustedContentHint: true,
  });
  expect(tools.get("preview_pending_import")?.inputSchema).toMatchObject({
    required: ["pendingImportId"],
    additionalProperties: false,
  });
  expect(tools.get("confirm_pending_import")?.inputSchema).toMatchObject({
    required: ["pendingImportId"],
    additionalProperties: false,
  });
  expect(tools.get("preview_pending_import")?.outputSchema).toMatchObject({
    oneOf: [
      {
        properties: {
          kind: { const: "import" },
          value: {
            required: ["groupId", "groupName", "currency", "people", "records"],
          },
        },
      },
      {
        properties: {
          kind: { const: "merge" },
          value: {
            required: [
              "groupId",
              "groupName",
              "currency",
              "additions",
              "duplicates",
              "conflicts",
            ],
          },
        },
      },
    ],
    $defs: {
      record: { additionalProperties: false },
      conflict: { additionalProperties: false },
    },
  });
  expect(tools.get("preview_group_merge")?.inputSchema).toMatchObject({
    required: ["bundle"],
    additionalProperties: false,
  });
  expect(tools.get("confirm_group_merge")?.inputSchema).toMatchObject({
    required: ["bundle"],
    additionalProperties: false,
  });
  expect(tools.get("preview_group_merge")?.outputSchema).toMatchObject({
    required: [
      "groupId",
      "groupName",
      "currency",
      "additions",
      "duplicates",
      "conflicts",
    ],
    additionalProperties: false,
    $defs: {
      record: { additionalProperties: false },
      conflict: { additionalProperties: false },
    },
  });
  expect(tools.get("preview_group_import")?.inputSchema).toMatchObject({
    required: ["bundle"],
    additionalProperties: false,
  });
  expect(tools.get("confirm_group_import")?.inputSchema).toMatchObject({
    required: ["bundle"],
    additionalProperties: false,
  });
  expect(tools.get("preview_group_import")?.outputSchema).toMatchObject({
    required: ["groupId", "groupName", "currency", "people", "records"],
  });
  expect(tools.get("preview_splitwise_import")?.inputSchema).toMatchObject({
    required: ["csv"],
    additionalProperties: false,
  });
  expect(tools.get("preview_splitwise_import")?.outputSchema).toMatchObject({
    required: [
      "groupId",
      "groupName",
      "currency",
      "members",
      "expenses",
      "settlements",
      "balances",
    ],
  });
  expect(tools.get("confirm_splitwise_import")?.inputSchema).toMatchObject({
    required: ["csv"],
    additionalProperties: false,
  });
  expect(tools.get("export_group_bundle")?.annotations).toEqual({
    consequentialHint: true,
    untrustedContentHint: true,
  });
  expect(tools.get("delete_group")?.annotations).toEqual({
    consequentialHint: true,
  });
  expect(tools.get("apply_update")?.annotations).toEqual({
    consequentialHint: true,
  });
  expect(tools.get("create_group")?.inputSchema).toMatchObject({
    required: ["name", "currency", "memberNames"],
    additionalProperties: false,
  });
  expect(tools.get("add_member")?.inputSchema).toMatchObject({
    required: ["groupId", "name"],
    additionalProperties: false,
  });
  expect(tools.get("archive_group_member")?.inputSchema).toMatchObject({
    properties: {
      status: { type: "string", enum: ["archived", "active"] },
    },
    required: ["groupId", "memberId", "status"],
    additionalProperties: false,
  });
  expect(tools.get("post_equal_expense")?.inputSchema).toMatchObject({
    properties: {
      amount: { type: "string", pattern: "^[0-9]+([.][0-9]+)?$" },
    },
    required: ["groupId", "description", "amount", "date", "payerId"],
    additionalProperties: false,
  });
  expect(tools.get("post_selected_equal_split")?.inputSchema).toMatchObject({
    properties: {
      beneficiaryIds: {
        type: "array",
        minItems: 1,
        uniqueItems: true,
        items: { type: "string", minLength: 1 },
      },
    },
    required: [
      "groupId",
      "description",
      "amount",
      "date",
      "payerId",
      "beneficiaryIds",
    ],
    additionalProperties: false,
  });
  expect(tools.get("post_ratio_split")?.inputSchema).toMatchObject({
    properties: {
      ratios: {
        type: "array",
        minItems: 1,
        items: {
          type: "object",
          properties: {
            memberId: { type: "string", minLength: 1 },
            weight: { type: "integer", minimum: 1 },
          },
          required: ["memberId", "weight"],
          additionalProperties: false,
        },
      },
    },
    required: ["groupId", "description", "amount", "date", "payerId", "ratios"],
    additionalProperties: false,
  });
  expect(tools.get("post_custom_split")?.outputSchema).toMatchObject({
    properties: {
      status: { type: "string", enum: ["posted", "cancelled"] },
    },
    required: ["status"],
    additionalProperties: false,
  });
  expect(tools.get("post_custom_split")?.inputSchema).toMatchObject({
    properties: {
      allocations: {
        type: "array",
        minItems: 1,
        items: {
          type: "object",
          properties: {
            memberId: { type: "string", minLength: 1 },
            amount: { type: "integer", minimum: 1 },
          },
          required: ["memberId", "amount"],
          additionalProperties: false,
        },
      },
    },
    required: [
      "groupId",
      "description",
      "amount",
      "date",
      "payerId",
      "allocations",
    ],
    additionalProperties: false,
  });
  expect(tools.get("post_multi_payer_expense")?.inputSchema).toMatchObject({
    properties: {
      payers: {
        type: "array",
        minItems: 1,
        items: {
          type: "object",
          properties: {
            memberId: { type: "string", minLength: 1 },
            amount: { type: "integer", minimum: 1 },
          },
          required: ["memberId", "amount"],
          additionalProperties: false,
        },
      },
      splitMethod: {
        type: "string",
        enum: ["equal", "selected-equal", "ratio", "custom"],
      },
    },
    required: [
      "groupId",
      "description",
      "amount",
      "date",
      "payers",
      "splitMethod",
    ],
    additionalProperties: false,
  });
  expect(tools.get("record_settlement")?.inputSchema).toMatchObject({
    properties: {
      amount: { type: "string", pattern: "^[0-9]+([.][0-9]+)?$" },
    },
    required: ["groupId", "debtorId", "creditorId", "amount"],
    additionalProperties: false,
  });
  expect(tools.get("correct_expense")?.inputSchema).toMatchObject({
    properties: {
      expenseId: { type: "string", minLength: 1 },
    },
    required: ["groupId", "expenseId"],
    additionalProperties: false,
  });
  expect(tools.get("correct_expense")?.outputSchema).toMatchObject({
    properties: {
      status: { type: "string", enum: ["corrected", "cancelled"] },
    },
    required: ["status"],
    additionalProperties: false,
  });
  expect(tools.get("reverse_settlement")?.inputSchema).toMatchObject({
    properties: {
      settlementId: { type: "string", minLength: 1 },
    },
    required: ["groupId", "settlementId"],
    additionalProperties: false,
  });
  expect(tools.get("reverse_settlement")?.outputSchema).toMatchObject({
    properties: {
      status: { type: "string", enum: ["reversed", "cancelled"] },
    },
    required: ["status"],
    additionalProperties: false,
  });
  expect(tools.get("export_group_bundle")?.inputSchema).toMatchObject({
    required: ["groupId"],
    additionalProperties: false,
  });
  expect(tools.get("export_group_bundle")?.outputSchema).toMatchObject({
    properties: { bundle: { type: "string" } },
    required: ["status"],
  });
  expect(tools.get("delete_group")?.inputSchema).toMatchObject({
    required: ["groupId"],
    additionalProperties: false,
  });
  expect(tools.get("delete_group")?.outputSchema).toMatchObject({
    properties: {
      status: { type: "string", enum: ["deleted", "cancelled"] },
    },
    required: ["status"],
  });
  expect(tools.get("list_groups")?.outputSchema).toMatchObject({
    required: ["groups"],
  });
});

test("previews and confirms pending shared imports with visible confirmation and cleanup", async () => {
  const setup = makeDependencies();
  const registrar = collectTools();
  await registerWebMcpTools(registrar.registrar, setup.dependencies);
  const invoke = async (name: string, input: Record<string, unknown> = {}) =>
    registrar.tools.get(name)?.execute(input, {
      signal: new AbortController().signal,
    });
  const source = importBundleSource();

  await setup.shareInbox.put({
    id: "pending-cancelled-tool-import",
    files: [
      {
        name: "shared.json",
        type: "application/json",
        blob: new Blob([source]),
      },
    ],
  });
  await expect(
    invoke("preview_pending_import", {
      pendingImportId: "pending-cancelled-tool-import",
    }),
  ).resolves.toMatchObject({
    kind: "import",
    value: { groupName: "Tool import" },
  });
  expect(setup.writes).toEqual([]);
  setup.confirmAnswers.push(false);
  await expect(
    invoke("confirm_pending_import", {
      pendingImportId: "pending-cancelled-tool-import",
    }),
  ).resolves.toEqual({ status: "cancelled" });
  await expect(
    setup.shareInbox.get("pending-cancelled-tool-import"),
  ).resolves.toBeUndefined();
  expect(setup.writes).toEqual([]);

  await setup.shareInbox.put({
    id: "pending-confirmed-tool-import",
    files: [
      {
        name: "shared.json",
        type: "application/json",
        blob: new Blob([source]),
      },
    ],
  });
  setup.confirmAnswers.push(true);
  await expect(
    invoke("confirm_pending_import", {
      pendingImportId: "pending-confirmed-tool-import",
    }),
  ).resolves.toMatchObject({
    status: "imported",
    groupId: "tool-import-group",
  });
  await expect(
    setup.shareInbox.get("pending-confirmed-tool-import"),
  ).resolves.toBeUndefined();
  expect(setup.writes).toEqual(["import:tool-import-group"]);
  expect(setup.confirmations.at(-1)).toContain("Import untrusted group");
});

test("leaves WebMCP optional when the API is unavailable", async () => {
  const dependencies = makeDependencies();
  expect(await registerWebMcpTools(undefined, dependencies.dependencies)).toBe(
    false,
  );
});

test("catches asynchronous registration failures without rejecting", async () => {
  const dependencies = makeDependencies();
  const registrar: ModelContextRegistrar = {
    registerTool: async () => {
      throw new Error("WebMCP registration failed");
    },
  };

  await expect(
    registerWebMcpTools(registrar, dependencies.dependencies),
  ).resolves.toBe(false);
});

test("validates inputs, enforces group IDs, and cancels writes without changing storage", async () => {
  const setup = makeDependencies();
  setup.confirmAnswers.push(false, false, false, false, false, false);
  const registrar = collectTools();
  await registerWebMcpTools(registrar.registrar, setup.dependencies);
  const tools = registrar.tools;
  const before = structuredClone(setup.groups);

  await expect(
    tools
      .get("create_group")
      ?.execute(
        { name: "Invalid", currency: "US", memberNames: ["Alex"] },
        { signal: new AbortController().signal },
      ),
  ).rejects.toThrow("three-letter currency code");
  await expect(
    tools
      .get("add_member")
      ?.execute(
        { groupId: "outside-group", name: "Taylor" },
        { signal: new AbortController().signal },
      ),
  ).rejects.toThrow("Choose a saved group");
  await expect(
    tools
      .get("add_member")
      ?.execute(
        { groupId: "group-1", name: "   " },
        { signal: new AbortController().signal },
      ),
  ).rejects.toThrow("Enter a person's name");
  await expect(
    tools
      .get("archive_group_member")
      ?.execute(
        { groupId: "outside-group", memberId: "member-1", status: "archived" },
        { signal: new AbortController().signal },
      ),
  ).rejects.toThrow("Choose a saved group");
  await expect(
    tools
      .get("archive_group_member")
      ?.execute(
        { groupId: "group-1", memberId: "outside-member", status: "archived" },
        { signal: new AbortController().signal },
      ),
  ).rejects.toThrow("Choose a person from this group");
  expect(setup.confirmations).toEqual([]);

  await expect(
    tools
      .get("create_group")
      ?.execute(
        { name: "Cancelled", currency: "EUR", memberNames: ["Alex"] },
        { signal: new AbortController().signal },
      ),
  ).resolves.toEqual({ status: "cancelled" });
  await expect(
    tools
      .get("add_member")
      ?.execute(
        { groupId: "group-1", name: "Taylor" },
        { signal: new AbortController().signal },
      ),
  ).resolves.toEqual({ status: "cancelled" });
  await expect(
    tools
      .get("archive_group_member")
      ?.execute(
        { groupId: "group-1", memberId: "member-1", status: "archived" },
        { signal: new AbortController().signal },
      ),
  ).resolves.toEqual({ status: "cancelled" });
  await expect(
    tools.get("post_equal_expense")?.execute(
      {
        groupId: "group-1",
        description: "Dinner",
        amount: "10.00",
        date: "2026-03-22",
        payerId: "member-1",
      },
      { signal: new AbortController().signal },
    ),
  ).resolves.toEqual({ status: "cancelled" });
  await expect(
    tools.get("post_equal_expense")?.execute(
      {
        groupId: "group-1",
        description: "Dinner",
        amount: "10.00",
        date: "2026-03-22",
        payerId: "outside-group-member",
      },
      { signal: new AbortController().signal },
    ),
  ).rejects.toThrow("Choose an active payer from this group");
  await expect(
    tools.get("post_equal_expense")?.execute(
      {
        groupId: "outside-group",
        description: "Dinner",
        amount: "10.00",
        date: "2026-03-22",
        payerId: "member-1",
      },
      { signal: new AbortController().signal },
    ),
  ).rejects.toThrow("Choose a saved group");
  await expect(
    tools.get("post_selected_equal_split")?.execute(
      {
        groupId: "group-1",
        description: "Dinner",
        amount: "10.00",
        date: "2026-03-22",
        payerId: "member-1",
        beneficiaryIds: ["member-1"],
      },
      { signal: new AbortController().signal },
    ),
  ).resolves.toEqual({ status: "cancelled" });
  await expect(
    tools.get("post_selected_equal_split")?.execute(
      {
        groupId: "group-1",
        description: "Dinner",
        amount: "10.00",
        date: "2026-03-22",
        payerId: "member-1",
        beneficiaryIds: ["outside-group-member"],
      },
      { signal: new AbortController().signal },
    ),
  ).rejects.toThrow("this group");
  await expect(
    tools.get("post_selected_equal_split")?.execute(
      {
        groupId: "group-1",
        description: "Dinner",
        amount: "10.00",
        date: "2026-03-22",
        payerId: "member-1",
        beneficiaryIds: [],
      },
      { signal: new AbortController().signal },
    ),
  ).rejects.toThrow("one or more people");
  await expect(
    tools.get("post_ratio_split")?.execute(
      {
        groupId: "group-1",
        description: "Dinner",
        amount: "10.00",
        date: "2026-03-22",
        payerId: "member-1",
        ratios: [{ memberId: "member-1", weight: 2 }],
      },
      { signal: new AbortController().signal },
    ),
  ).resolves.toEqual({ status: "cancelled" });
  await expect(
    tools.get("post_ratio_split")?.execute(
      {
        groupId: "group-1",
        description: "Dinner",
        amount: "10.00",
        date: "2026-03-22",
        payerId: "member-1",
        ratios: [{ memberId: "outside-group-member", weight: 2 }],
      },
      { signal: new AbortController().signal },
    ),
  ).rejects.toThrow("this group");
  await expect(
    tools.get("post_ratio_split")?.execute(
      {
        groupId: "group-1",
        description: "Dinner",
        amount: "10.00",
        date: "2026-03-22",
        payerId: "member-1",
        ratios: [{ memberId: "member-1", weight: 0 }],
      },
      { signal: new AbortController().signal },
    ),
  ).rejects.toThrow("positive whole-number ratios");
  await expect(
    tools.get("record_settlement")?.execute(
      {
        groupId: "group-1",
        debtorId: "member-1",
        creditorId: "member-1",
        amount: "1.00",
      },
      { signal: new AbortController().signal },
    ),
  ).rejects.toThrow("two different people");
  await expect(
    tools.get("record_settlement")?.execute(
      {
        groupId: "outside-group",
        debtorId: "member-1",
        creditorId: "member-2",
        amount: "1.00",
      },
      { signal: new AbortController().signal },
    ),
  ).rejects.toThrow("Choose a saved group");
  expect(setup.groups).toEqual(before);
  expect(setup.expenses).toEqual([]);
  expect(setup.writes).toEqual([]);

  setup.updateActions.ready = true;
  await expect(
    tools
      .get("apply_update")
      ?.execute({}, { signal: new AbortController().signal }),
  ).resolves.toEqual({ status: "cancelled" });
  expect(setup.updateCalls).toEqual([]);
});

test("validates and confirms exact custom shares through the shared posting command", async () => {
  const setup = makeDependencies();
  setup.confirmAnswers.push(false, true);
  const registrar = collectTools();
  await registerWebMcpTools(registrar.registrar, setup.dependencies);
  const invoke = async (input: Record<string, unknown>) =>
    registrar.tools.get("post_custom_split")?.execute(input, {
      signal: new AbortController().signal,
    });
  const base = {
    groupId: "group-1",
    description: "Custom dinner",
    amount: "10.00",
    date: "2026-03-22",
    payerId: "member-1",
  };

  await expect(
    invoke({ ...base, allocations: [{ memberId: "member-1", amount: 999 }] }),
  ).rejects.toThrow("Custom shares must total exactly");
  await expect(
    invoke({
      ...base,
      groupId: "outside-group",
      allocations: [{ memberId: "member-1", amount: 1000 }],
    }),
  ).rejects.toThrow("Choose a saved group");
  await expect(
    invoke({
      ...base,
      allocations: [{ memberId: "outside-group-member", amount: 1000 }],
    }),
  ).rejects.toThrow("this group");
  await expect(
    invoke({
      ...base,
      allocations: [
        { memberId: "member-1", amount: 500 },
        { memberId: "member-1", amount: 500 },
      ],
    }),
  ).rejects.toThrow("only once");
  expect(setup.confirmations).toEqual([]);
  expect(setup.writes).toEqual([]);
  expect(setup.expenses).toEqual([]);

  const valid = {
    ...base,
    allocations: [{ memberId: "member-1", amount: 1000 }],
  };
  await expect(invoke(valid)).resolves.toEqual({ status: "cancelled" });
  expect(setup.confirmations).toEqual([
    "Post “Custom dinner” to “Weekend” on 2026-03-22 for €10.00. Paid by Alex. Custom shares: Alex: €10.00.",
  ]);
  expect(setup.writes).toEqual([]);
  expect(setup.expenses).toEqual([]);

  await expect(invoke(valid)).resolves.toMatchObject({ status: "posted" });
  expect(setup.expenses).toMatchObject([
    {
      allocationMethod: "custom",
      allocations: [{ memberId: "member-1", amount: 1000 }],
      postings: [
        { memberId: "member-1", side: "debit", amount: 1000 },
        { memberId: "member-1", side: "credit", amount: 1000 },
      ],
    },
  ]);
  expect(setup.writes).toEqual(["expense:group-1"]);
  expect(setup.confirmations).toHaveLength(2);
});

test("validates and confirms multi-payer contributions through the shared posting command", async () => {
  const setup = makeDependencies();
  setup.groups[0].members.push({ id: "member-2", name: "Sam" });
  setup.confirmAnswers.push(false, true);
  const registrar = collectTools();
  await registerWebMcpTools(registrar.registrar, setup.dependencies);
  const invoke = async (input: Record<string, unknown>) =>
    registrar.tools.get("post_multi_payer_expense")?.execute(input, {
      signal: new AbortController().signal,
    });
  const base = {
    groupId: "group-1",
    description: "Group dinner",
    amount: "10.00",
    date: "2026-03-22",
    payers: [
      { memberId: "member-1", amount: 600 },
      { memberId: "member-2", amount: 400 },
    ],
    splitMethod: "equal",
  };

  await expect(
    invoke({
      ...base,
      payers: [
        { memberId: "member-1", amount: 600 },
        { memberId: "member-2", amount: 399 },
      ],
    }),
  ).rejects.toThrow("Payer contributions must total exactly");
  await expect(
    invoke({
      ...base,
      payers: [
        { memberId: "member-1", amount: 500 },
        { memberId: "member-1", amount: 500 },
      ],
    }),
  ).rejects.toThrow("only once");
  await expect(
    invoke({
      ...base,
      payers: [{ memberId: "outside-group-member", amount: 1000 }],
    }),
  ).rejects.toThrow("Choose an active payer from this group");
  await expect(
    invoke({
      ...base,
      groupId: "outside-group",
    }),
  ).rejects.toThrow("Choose a saved group");
  expect(setup.confirmations).toEqual([]);
  expect(setup.writes).toEqual([]);
  expect(setup.expenses).toEqual([]);

  await expect(invoke(base)).resolves.toEqual({ status: "cancelled" });
  expect(setup.confirmations).toEqual([
    "Post “Group dinner” to “Weekend” on 2026-03-22 for €10.00. Paid by Alex €6.00, Sam €4.00. Equal shares: Alex: €5.00, Sam: €5.00.",
  ]);
  expect(setup.writes).toEqual([]);

  await expect(invoke(base)).resolves.toMatchObject({ status: "posted" });
  expect(setup.expenses).toMatchObject([
    {
      payers: [
        { memberId: "member-1", amount: 600 },
        { memberId: "member-2", amount: 400 },
      ],
      postings: [
        { memberId: "member-1", side: "debit", amount: 500 },
        { memberId: "member-2", side: "debit", amount: 500 },
        { memberId: "member-1", side: "credit", amount: 600 },
        { memberId: "member-2", side: "credit", amount: 400 },
      ],
    },
  ]);
  expect(setup.writes).toEqual(["expense:group-1"]);
});

test("reverses a posted expense once through the confirmed correction tool", async () => {
  const setup = makeDependencies();
  const group = setup.groups[0];
  group.members.push({ id: "member-2", name: "Sam" });
  const expense = createEqualExpenseRecord(
    {
      description: "Dinner",
      amount: "10.00",
      date: "2026-03-22",
      payerId: "member-1",
    },
    group,
    { createId: () => "seed-expense", now: () => "2026-03-22T00:00:00.000Z" },
  );
  expect(expense.success).toBe(true);
  if (!expense.success) return;
  setup.expenses.push(expense.value);
  setup.confirmAnswers.push(false, true);
  const registrar = collectTools();
  await registerWebMcpTools(registrar.registrar, setup.dependencies);
  const invoke = async (input: Record<string, unknown>) =>
    registrar.tools.get("correct_expense")?.execute(input, {
      signal: new AbortController().signal,
    });
  const input = {
    groupId: group.id,
    expenseId: expense.value.id,
  };

  await expect(
    invoke({ groupId: group.id, expenseId: "outside-expense" }),
  ).rejects.toThrow("Choose a posted expense from this group.");
  await expect(invoke(input)).resolves.toEqual({ status: "cancelled" });
  expect(setup.corrections).toEqual([]);
  await expect(invoke(input)).resolves.toMatchObject({
    status: "corrected",
    correctionId: expect.any(String),
  });
  expect(setup.corrections).toHaveLength(1);
  expect(setup.corrections[0].postings).toEqual(
    expense.value.postings.map((posting) => ({
      ...posting,
      side: posting.side === "debit" ? "credit" : "debit",
    })),
  );
  expect(setup.expenses).toHaveLength(1);
  expect(setup.writes).toEqual(["correction:group-1"]);
  expect(setup.confirmations).toEqual([
    expect.stringContaining("Correct “Dinner” in “Weekend”: reverse €10.00"),
    expect.stringContaining("Correct “Dinner” in “Weekend”: reverse €10.00"),
  ]);
  await expect(invoke(input)).rejects.toThrow("already corrected");
});

test("requires visible confirmation before posting a settlement tool write", async () => {
  const setup = makeDependencies();
  const group = setup.groups[0];
  group.members.push({ id: "member-2", name: "Sam" });
  const expense = createEqualExpenseRecord(
    {
      description: "Dinner",
      amount: "10.00",
      date: "2026-03-22",
      payerId: "member-1",
    },
    group,
    { createId: () => "seed-expense", now: () => "2026-03-22T00:00:00.000Z" },
  );
  expect(expense.success).toBe(true);
  if (!expense.success) return;
  setup.expenses.push(expense.value);
  setup.confirmAnswers.push(false);
  const registrar = collectTools();
  await registerWebMcpTools(registrar.registrar, setup.dependencies);

  await expect(
    registrar.tools.get("record_settlement")?.execute(
      {
        groupId: group.id,
        debtorId: "member-2",
        creditorId: "member-1",
        amount: "5.01",
      },
      { signal: new AbortController().signal },
    ),
  ).rejects.toThrow("cannot exceed the debtor's outstanding balance");
  expect(setup.confirmations).toEqual([]);
  expect(setup.settlements).toEqual([]);
  await expect(
    registrar.tools.get("record_settlement")?.execute(
      {
        groupId: group.id,
        debtorId: "member-2",
        creditorId: "member-1",
        amount: "1.00",
      },
      { signal: new AbortController().signal },
    ),
  ).resolves.toEqual({ status: "cancelled" });
  expect(setup.confirmations).toEqual([
    "Record Sam paying Alex €1.00 from the outstanding group balance?",
  ]);
  expect(setup.settlements).toEqual([]);
  expect(setup.writes).toEqual([]);
  expect(setup.expenses).toEqual([expense.value]);
});

test("reverses a posted settlement once through the confirmed reversal tool", async () => {
  const setup = makeDependencies();
  const group = setup.groups[0];
  group.members.push({ id: "member-2", name: "Sam" });
  const expense = createEqualExpenseRecord(
    {
      description: "Dinner",
      amount: "10.00",
      date: "2026-03-22",
      payerId: "member-1",
    },
    group,
    { createId: () => "seed-expense", now: () => "2026-03-22T00:00:00.000Z" },
  );
  expect(expense.success).toBe(true);
  if (!expense.success) return;
  setup.expenses.push(expense.value);
  const settlement = createSettlementRecord(
    { debtorId: "member-2", creditorId: "member-1", amount: "1.00" },
    group,
    [expense.value],
    {
      createId: () => "seed-settlement",
      now: () => "2026-03-22T01:00:00.000Z",
    },
  );
  expect(settlement.success).toBe(true);
  if (!settlement.success) return;
  setup.settlements.push(settlement.value);
  setup.confirmAnswers.push(false, true);
  const registrar = collectTools();
  await registerWebMcpTools(registrar.registrar, setup.dependencies);
  const invoke = async (input: Record<string, unknown>) =>
    registrar.tools.get("reverse_settlement")?.execute(input, {
      signal: new AbortController().signal,
    });
  const input = { groupId: group.id, settlementId: settlement.value.id };

  await expect(
    invoke({ groupId: group.id, settlementId: "outside-settlement" }),
  ).rejects.toThrow("Choose a posted settlement from this group.");
  await expect(invoke(input)).resolves.toEqual({ status: "cancelled" });
  expect(setup.reversals).toEqual([]);
  await expect(invoke(input)).resolves.toMatchObject({
    status: "reversed",
    reversalId: expect.any(String),
  });
  expect(setup.reversals).toHaveLength(1);
  expect(setup.reversals[0].postings).toEqual(
    settlement.value.postings.map((posting) => ({
      ...posting,
      side: posting.side === "debit" ? "credit" : "debit",
    })),
  );
  expect(setup.settlements).toEqual([settlement.value]);
  expect(setup.writes).toEqual(["settlement-reversal:group-1"]);
  expect(setup.confirmations).toEqual([
    "Reverse Sam paying Alex €1.00 in “Weekend”? The original settlement stays in history.",
    "Reverse Sam paying Alex €1.00 in “Weekend”? The original settlement stays in history.",
  ]);
  await expect(invoke(input)).rejects.toThrow("already reversed");
});

test("previews imports without writes and requires confirmation before importing", async () => {
  const setup = makeDependencies();
  setup.confirmAnswers.push(false, true);
  const registrar = collectTools();
  await registerWebMcpTools(registrar.registrar, setup.dependencies);
  const source = importBundleSource();
  const invoke = async (name: string) =>
    registrar.tools
      .get(name)
      ?.execute({ bundle: source }, { signal: new AbortController().signal });
  const initialGroups = structuredClone(setup.groups);

  await expect(invoke("preview_group_import")).resolves.toMatchObject({
    groupId: "tool-import-group",
    groupName: "Tool import",
    currency: "EUR",
    people: [{ id: "tool-import-member", name: "Alex" }],
    records: [
      { id: "tool-import-group-event", type: "group-created" },
      { id: "tool-import-member-event", type: "member-added" },
    ],
  });
  expect(setup.groups).toEqual(initialGroups);
  expect(setup.writes).toEqual([]);

  await expect(invoke("confirm_group_import")).resolves.toEqual({
    status: "cancelled",
  });
  expect(setup.groups).toEqual(initialGroups);
  expect(setup.writes).toEqual([]);
  await expect(invoke("confirm_group_import")).resolves.toEqual({
    status: "imported",
    groupId: "tool-import-group",
  });
  expect(setup.groups).toContainEqual({
    id: "tool-import-group",
    name: "Tool import",
    currency: "EUR",
    minorUnitDigits: 2,
    members: [{ id: "tool-import-member", name: "Alex" }],
  });
  expect(setup.writes).toEqual(["import:tool-import-group"]);
  expect(setup.confirmations).toEqual([
    "Import untrusted group “Tool import” (EUR) with 1 person and 2 records?",
    "Import untrusted group “Tool import” (EUR) with 1 person and 2 records?",
  ]);
});

test("previews and confirms a Splitwise CSV import with confirmation", async () => {
  const setup = makeDependencies();
  setup.confirmAnswers.push(false, true);
  const registrar = collectTools();
  await registerWebMcpTools(registrar.registrar, setup.dependencies);
  const csv = `Date,Description,Category,Cost,Currency,Alex,Sam
2026-03-01,Dinner,General,30.00,EUR,15.00,-15.00`;
  const invoke = async (name: string, input: Record<string, unknown>) =>
    registrar.tools
      .get(name)
      ?.execute(input, { signal: new AbortController().signal });

  await expect(
    invoke("preview_splitwise_import", { csv }),
  ).resolves.toMatchObject({
    groupName: "Imported from Splitwise",
    currency: "EUR",
    members: [{ name: "Alex" }, { name: "Sam" }],
    expenses: [{ summary: "Dinner · 2026-03-01 · €30.00" }],
  });
  expect(setup.writes).toEqual([]);

  await expect(
    invoke("confirm_splitwise_import", { csv, groupName: "WebMCP Splitwise" }),
  ).resolves.toEqual({ status: "cancelled" });
  expect(setup.writes).toEqual([]);
  await expect(
    invoke("confirm_splitwise_import", { csv, groupName: "WebMCP Splitwise" }),
  ).resolves.toMatchObject({ status: "imported" });
  expect(setup.groups).toContainEqual(
    expect.objectContaining({ name: "WebMCP Splitwise", currency: "EUR" }),
  );
  expect(setup.confirmations).toEqual([
    "Import untrusted Splitwise group “WebMCP Splitwise” (EUR) with 2 people, 1 expenses, and 0 settlements?",
    "Import untrusted Splitwise group “WebMCP Splitwise” (EUR) with 2 people, 1 expenses, and 0 settlements?",
  ]);
});

test("previews same-group merges, requires confirmation, and blocks conflicts", async () => {
  const setup = makeDependencies();
  setup.confirmAnswers.push(false, true);
  const registrar = collectTools();
  await registerWebMcpTools(registrar.registrar, setup.dependencies);
  const invoke = async (name: string, bundle: string) =>
    registrar.tools.get(name)?.execute(
      { bundle },
      {
        signal: new AbortController().signal,
      },
    );
  const source = mergeBundleSource();
  const initialGroups = structuredClone(setup.groups);

  await expect(
    invoke("preview_group_merge", importBundleSource()),
  ).rejects.toThrow("Choose a bundle for a group saved on this device.");
  await expect(invoke("preview_group_merge", source)).resolves.toMatchObject({
    groupId: "group-1",
    additions: [{ id: "merge-expense" }],
    duplicates: [
      { id: "group-created-1", type: "group-created" },
      { id: "member-added-1", type: "member-added" },
    ],
    conflicts: [],
  });
  expect(setup.groups).toEqual(initialGroups);
  expect(setup.writes).toEqual([]);

  await expect(invoke("confirm_group_merge", source)).resolves.toEqual({
    status: "cancelled",
  });
  expect(setup.groups).toEqual(initialGroups);
  expect(setup.writes).toEqual([]);
  await expect(invoke("confirm_group_merge", source)).resolves.toEqual({
    status: "merged",
    groupId: "group-1",
  });
  expect(setup.writes).toEqual(["merge:group-1"]);
  expect(setup.confirmations).toEqual([
    "Merge into “Weekend” (EUR): add 1 record and skip 2 identical duplicates?",
    "Merge into “Weekend” (EUR): add 1 record and skip 2 identical duplicates?",
  ]);

  const conflictSource = mergeBundleSource(true, "merge-expense-conflict");
  const confirmationCount = setup.confirmations.length;
  await expect(
    invoke("preview_group_merge", conflictSource),
  ).resolves.toMatchObject({
    additions: [{ id: "merge-expense-conflict" }],
    conflicts: [{ id: "member-added-1", reason: "record-content" }],
  });
  await expect(invoke("confirm_group_merge", conflictSource)).rejects.toThrow(
    "The merge is blocked by 1 record conflict.",
  );
  expect(setup.confirmations).toHaveLength(confirmationCount);
  expect(setup.writes).toEqual(["merge:group-1"]);
});

test("confirms group-scoped bundle exposure and returns only the selected group's data", async () => {
  const setup = makeDependencies();
  setup.confirmAnswers.push(false, true);
  const registrar = collectTools();
  await registerWebMcpTools(registrar.registrar, setup.dependencies);
  const invoke = async (input: Record<string, unknown>) =>
    registrar.tools.get("export_group_bundle")?.execute(input, {
      signal: new AbortController().signal,
    });
  const before = structuredClone(setup.groups);

  await expect(invoke({ groupId: "outside-group" })).rejects.toThrow(
    "Choose a saved group",
  );
  await expect(invoke({ groupId: "group-1" })).resolves.toEqual({
    status: "cancelled",
  });
  expect(setup.groups).toEqual(before);
  expect(setup.writes).toEqual([]);

  const exported = await invoke({ groupId: "group-1" });
  expect(exported).toMatchObject({ status: "exported" });
  const bundle = JSON.parse((exported as { bundle: string }).bundle) as {
    groupId: string;
    records: GroupRecord[];
  };
  expect(bundle.groupId).toBe("group-1");
  expect(bundle.records.map(({ type }) => type)).toEqual([
    "group-created",
    "member-added",
  ]);
  expect(bundle.records.every(({ groupId }) => groupId === "group-1")).toBe(
    true,
  );
  expect(setup.confirmations).toHaveLength(2);
  expect(setup.confirmations[0]).toContain("private bundle");
  expect(setup.writes).toEqual([]);
});

test("requires explicit confirmation before deleting a group", async () => {
  const setup = makeDependencies();
  setup.groups.push({
    id: "group-2",
    name: "Kept group",
    currency: "USD",
    minorUnitDigits: 2,
    members: [{ id: "member-2", name: "Sam" }],
  });
  setup.confirmAnswers.push(false, true);
  const registrar = collectTools();
  await registerWebMcpTools(registrar.registrar, setup.dependencies);
  const invoke = (groupId: string) =>
    registrar.tools
      .get("delete_group")
      ?.execute({ groupId }, { signal: new AbortController().signal });

  await expect(invoke("missing-group")).rejects.toThrow(
    "Choose a saved group.",
  );
  await expect(invoke("group-1")).resolves.toEqual({ status: "cancelled" });
  expect(setup.groups.map(({ id }) => id)).toEqual(["group-1", "group-2"]);
  expect(setup.writes).toEqual([]);
  expect(setup.homeNavigations).toBe(0);

  await expect(invoke("group-1")).resolves.toEqual({
    status: "deleted",
    groupId: "group-1",
  });
  expect(setup.groups.map(({ id }) => id)).toEqual(["group-2"]);
  expect(setup.writes).toEqual(["delete:group-1"]);
  expect(setup.homeNavigations).toBe(1);
  expect(setup.confirmations).toHaveLength(2);
  expect(setup.confirmations[0]).toContain("whole ledger history");
  expect(setup.confirmations[0]).toContain("no undo");
});

test("returns minimal group data and routes accepted operations through shared commands", async () => {
  const setup = makeDependencies();
  setup.confirmAnswers.push(true, true, true, true, true, true);
  setup.updateActions.ready = true;
  const registrar = collectTools();
  await registerWebMcpTools(registrar.registrar, setup.dependencies);
  const invoke = async (name: string, input: Record<string, unknown> = {}) =>
    registrar.tools.get(name)?.execute(input, {
      signal: new AbortController().signal,
    });

  await expect(invoke("list_groups")).resolves.toEqual({
    groups: [
      {
        id: "group-1",
        name: "Weekend",
        currency: "EUR",
        memberCount: 1,
      },
    ],
  });
  const created = await invoke("create_group", {
    name: "Work trip",
    currency: "USD",
    memberNames: ["Sam"],
  });
  expect(created).toMatchObject({ status: "created", groupId: "group-2" });
  await expect(
    invoke("add_member", { groupId: "group-1", name: "Taylor" }),
  ).resolves.toEqual({ status: "added", groupId: "group-1", memberCount: 2 });
  await expect(
    invoke("post_equal_expense", {
      groupId: "group-1",
      description: "Dinner",
      amount: "10.00",
      date: "2026-03-22",
      payerId: "member-1",
    }),
  ).resolves.toMatchObject({ status: "posted" });
  await expect(
    invoke("post_selected_equal_split", {
      groupId: "group-1",
      description: "Selected dinner",
      amount: "10.00",
      date: "2026-03-22",
      payerId: "member-1",
      beneficiaryIds: ["member-1"],
    }),
  ).resolves.toMatchObject({ status: "posted" });
  await expect(
    invoke("post_ratio_split", {
      groupId: "group-1",
      description: "Ratio dinner",
      amount: "10.01",
      date: "2026-03-22",
      payerId: "member-1",
      ratios: [{ memberId: "member-1", weight: 2 }],
    }),
  ).resolves.toMatchObject({ status: "posted" });
  await expect(invoke("navigate_home")).resolves.toEqual({ success: true });
  await expect(invoke("check_updates")).resolves.toEqual({
    status: "up-to-date",
  });
  await expect(invoke("apply_update")).resolves.toEqual({ status: "applying" });

  expect(setup.groups.map(({ id, members }) => [id, members.length])).toEqual([
    ["group-1", 2],
    ["group-2", 1],
  ]);
  expect(setup.writes).toEqual([
    "create:group-2",
    "add:group-1",
    "expense:group-1",
    "expense:group-1",
    "expense:group-1",
  ]);
  expect(setup.homeNavigations).toBe(1);
  expect(setup.updateCalls).toEqual(["check", "apply"]);
  expect(setup.confirmations).toHaveLength(6);
  expect(setup.confirmations).toEqual([
    "Create “Work trip” in USD with Sam?",
    "Add “Taylor” to “Weekend” (EUR)?",
    expect.stringContaining("Post “Dinner” to “Weekend”"),
    expect.stringContaining("Post “Selected dinner” to “Weekend”"),
    expect.stringContaining("Ratio shares:"),
    "Apply the ready update and reload CashSplitter?",
  ]);
});

test("uses the IndexedDB repository for validated, group-scoped tools", async () => {
  const repository = createGroupRepository(new IDBFactory());
  const registrar = collectTools();
  const confirmations: string[] = [];
  let id = 0;
  await registerWebMcpTools(registrar.registrar, {
    repository,
    factories: () => ({
      createId: () => `record-${id++}`,
      now: () => "2026-03-22T00:00:00.000Z",
    }),
    confirm: (message) => {
      confirmations.push(message);
      return true;
    },
    navigateHome: () => undefined,
    updateActions: () => null,
  });
  const invoke = async (name: string, input: Record<string, unknown> = {}) =>
    registrar.tools.get(name)?.execute(input, {
      signal: new AbortController().signal,
    });

  const created = await invoke("create_group", {
    name: "Scoped trip",
    currency: "EUR",
    memberNames: ["Alex", "Blair", "Casey"],
  });
  expect(created).toMatchObject({ status: "created", groupId: "record-0" });
  await expect(
    invoke("add_member", { groupId: "another-group", name: "Sam" }),
  ).rejects.toThrow("Choose a saved group");
  await expect(
    invoke("add_member", { groupId: "record-0", name: "Sam" }),
  ).resolves.toMatchObject({ status: "added", memberCount: 4 });
  const savedGroup = (await repository.listGroups())[0];
  await expect(
    invoke("post_equal_expense", {
      groupId: savedGroup.id,
      description: "Lunch",
      amount: "10.00",
      date: "2026-03-22",
      payerId: savedGroup.members[0].id,
    }),
  ).resolves.toMatchObject({ status: "posted" });
  const selectedIds = savedGroup.members.slice(0, 2).map(({ id }) => id);
  await expect(
    invoke("post_selected_equal_split", {
      groupId: savedGroup.id,
      description: "Selected lunch",
      amount: "10.01",
      date: "2026-03-22",
      payerId: selectedIds[0],
      beneficiaryIds: selectedIds,
    }),
  ).resolves.toMatchObject({ status: "posted" });
  await expect(
    invoke("post_ratio_split", {
      groupId: savedGroup.id,
      description: "Ratio lunch",
      amount: "10.01",
      date: "2026-03-22",
      payerId: selectedIds[0],
      ratios: [
        { memberId: selectedIds[0], weight: 2 },
        { memberId: selectedIds[1], weight: 1 },
      ],
    }),
  ).resolves.toMatchObject({ status: "posted" });
  await expect(
    invoke("post_ratio_split", {
      groupId: savedGroup.id,
      description: "Outside person",
      amount: "10.00",
      date: "2026-03-22",
      payerId: selectedIds[0],
      ratios: [{ memberId: "outside-group-member", weight: 1 }],
    }),
  ).rejects.toThrow("this group");
  const postedExpenses = await repository.listExpenses(savedGroup.id);
  expect(postedExpenses).toHaveLength(3);
  expect(postedExpenses[1].allocations.map(({ memberId }) => memberId)).toEqual(
    selectedIds.toSorted(),
  );
  expect(postedExpenses[1].allocations).not.toContainEqual({
    memberId: savedGroup.members[2].id,
    amount: expect.any(Number),
  });
  expect(postedExpenses[2]).toMatchObject({
    allocationMethod: "ratio",
    ratios: expect.arrayContaining([
      { memberId: selectedIds[0], weight: 2 },
      { memberId: selectedIds[1], weight: 1 },
    ]),
  });
  expect(postedExpenses[2].allocations).not.toContainEqual({
    memberId: savedGroup.members[2].id,
    amount: expect.any(Number),
  });
  const immutableExpenses = structuredClone(postedExpenses);
  const settlement = await invoke("record_settlement", {
    groupId: savedGroup.id,
    debtorId: selectedIds[1],
    creditorId: selectedIds[0],
    amount: "1.00",
  });
  expect(settlement).toMatchObject({ status: "posted" });
  expect(confirmations.at(-1)).toContain(
    `paying ${savedGroup.members[0].name} €1.00`,
  );
  expect(await repository.listExpenses(savedGroup.id)).toEqual(
    immutableExpenses,
  );
  expect(await repository.listLedgerRecords(savedGroup.id)).toHaveLength(4);
  await expect(repository.listGroups()).resolves.toMatchObject([
    {
      id: "record-0",
      name: "Scoped trip",
      members: [
        { name: "Alex" },
        { name: "Blair" },
        { name: "Casey" },
        { name: "Sam" },
      ],
    },
  ]);
});

test("archives and restores the same member through the confirmed WebMCP command", async () => {
  const repository = createGroupRepository(new IDBFactory());
  let nextId = 0;
  const factories = () => ({
    createId: () => `archive-tool-${nextId++}`,
    now: () => "2026-03-22T00:00:00.000Z",
  });
  const groupId = await repository.createGroup(
    {
      name: "Member status",
      currency: "EUR",
      minorUnitDigits: 2,
      memberNames: ["Alex"],
    },
    factories(),
  );
  const memberId = (await repository.listGroups())[0].members[0].id;
  const confirmations: string[] = [];
  const registrar = collectTools();
  await registerWebMcpTools(registrar.registrar, {
    repository,
    factories,
    confirm: (message) => {
      confirmations.push(message);
      return true;
    },
    navigateHome: () => undefined,
    updateActions: () => null,
  });
  const tool = registrar.tools.get("archive_group_member");
  const invokeStatus = (status: "active" | "archived") =>
    tool?.execute(
      { groupId, memberId, status },
      { signal: new AbortController().signal },
    );

  await expect(invokeStatus("archived")).resolves.toEqual({
    status: "updated",
    groupId,
    memberId,
    memberStatus: "archived",
  });
  await expect(invokeStatus("active")).resolves.toEqual({
    status: "updated",
    groupId,
    memberId,
    memberStatus: "active",
  });
  await expect(repository.listGroups()).resolves.toMatchObject([
    { members: [{ id: memberId, name: "Alex" }] },
  ]);
  expect(
    (await repository.listGroupRecords(groupId)).filter(
      (record) => record.type === "member-status-changed",
    ),
  ).toMatchObject([
    { memberId, status: "archived", previousStatusRecordId: null },
    { memberId, status: "active" },
  ]);
  expect(confirmations).toEqual([
    "Archive “Alex” in “Member status”?",
    "Restore “Alex” in “Member status”?",
  ]);
});

test("keeps the manual group flow usable when document.modelContext is absent", async ({
  page,
}) => {
  await page.goto("./");
  const webmcpAvailable = await page.evaluate(
    () => "modelContext" in document && Boolean(document.modelContext),
  );
  test.skip(webmcpAvailable, "This browser exposes WebMCP.");
  page.on("dialog", (dialog) => dialog.accept());

  await page.getByLabel("Group name").fill("Manual fallback");
  await page.getByLabel("People, one name per line").fill("Alex");
  await page.getByRole("button", { name: "Create group" }).click();
  await expect(
    page.getByRole("heading", { name: "Manual fallback" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Menu" }).click();
  await page
    .getByRole("navigation", { name: "App menu" })
    .getByRole("button", { name: "Manage group" })
    .click();
  await page.getByLabel("Add a person").fill("Sam");
  await page.getByRole("button", { name: "Add person" }).click();
  await expect(
    page.getByRole("region", { name: "People" }).getByRole("listitem"),
  ).toHaveCount(2);
  await page.getByRole("button", { name: "Archive Sam" }).click();
  await page.getByRole("button", { name: "Archive person" }).click();
  await expect(page.getByText("Sam (archived)")).toBeVisible();
  await page.getByRole("button", { name: "Restore Sam" }).click();
  await page.getByRole("button", { name: "Restore person" }).click();
  await expect(page.getByText("Sam (archived)")).toHaveCount(0);
  await page.getByRole("button", { name: "Back to group" }).click();

  await page.getByLabel("Description").fill("Custom dinner");
  await page.getByLabel("Amount (EUR)").fill("10.00");
  await page.getByLabel("Split method").selectOption("custom");
  await page.getByLabel("Paid by").selectOption({ label: "Alex" });
  await page.getByLabel("Alex share (EUR)").fill("7.00");
  await page.getByLabel("Sam share (EUR)").fill("3.00");
  await page.getByRole("button", { name: "Post expense" }).click();
  await expect(
    page
      .getByRole("region", { name: "Ledger history" })
      .getByText("Custom dinner"),
  ).toBeVisible();
  await page.getByRole("button", { name: "Settle up" }).click();
  await page.getByLabel("Creditor").selectOption({ label: "Alex" });
  await page.getByLabel("Settlement amount (EUR)").fill("1.00");
  await page.getByRole("button", { name: "Post settlement" }).click();
  await expect(
    page
      .getByRole("region", { name: "Ledger history" })
      .getByText("Sam paid Alex"),
  ).toBeVisible();
});

test("smoke-tests tool registration when the browser supports WebMCP", async ({
  page,
}) => {
  await page.goto("./");
  const supported = await page.evaluate(() => {
    const modelContext = (
      document as Document & {
        modelContext?: { getTools?: () => Promise<Array<{ name: string }>> };
      }
    ).modelContext;
    return Boolean(modelContext?.getTools);
  });
  test.skip(!supported, "This browser does not support WebMCP.");

  await expect
    .poll(() =>
      page.evaluate(async () => {
        const modelContext = (
          document as Document & {
            modelContext?: {
              getTools?: () => Promise<Array<{ name: string }>>;
            };
          }
        ).modelContext;
        return (
          (await modelContext?.getTools?.())?.map(({ name }) => name) ?? []
        );
      }),
    )
    .toEqual(
      expect.arrayContaining([
        "list_groups",
        "create_group",
        "add_member",
        "archive_group_member",
        "post_equal_expense",
        "post_selected_equal_split",
        "post_ratio_split",
        "post_custom_split",
        "post_multi_payer_expense",
        "correct_expense",
        "record_settlement",
        "preview_group_import",
        "confirm_group_import",
        "preview_group_merge",
        "confirm_group_merge",
        "preview_splitwise_import",
        "confirm_splitwise_import",
        "export_group_bundle",
        "delete_group",
        "navigate_home",
        "check_updates",
        "apply_update",
        "preview_pending_import",
        "confirm_pending_import",
      ]),
    );
});

function importBundleSource(): string {
  const group: GroupSummary = {
    id: "tool-import-group",
    name: "Tool import",
    currency: "EUR",
    minorUnitDigits: 2,
    members: [{ id: "tool-import-member", name: "Alex" }],
  };
  const records: GroupRecord[] = [
    {
      id: "tool-import-group-event",
      groupId: group.id,
      type: "group-created",
      schemaVersion: 1,
      recordedAt: "2026-03-22T00:00:00.000Z",
      name: group.name,
      currency: group.currency,
      minorUnitDigits: group.minorUnitDigits,
    },
    {
      id: "tool-import-member-event",
      groupId: group.id,
      type: "member-added",
      schemaVersion: 1,
      recordedAt: "2026-03-22T00:00:00.000Z",
      member: group.members[0],
    },
  ];
  const bundle = createGroupBundle(group, records, "2026-03-22T12:00:00.000Z");
  if (!bundle.success) throw new Error(bundle.errors.join(" "));
  return serializeGroupBundle(bundle.value);
}

function mergeBundleSource(
  conflict = false,
  expenseId = "merge-expense",
): string {
  const group: GroupSummary = {
    id: "group-1",
    name: "Weekend",
    currency: "EUR",
    minorUnitDigits: 2,
    members: [{ id: "member-1", name: "Alex" }],
  };
  const groupRecord: GroupRecord = {
    id: "group-created-1",
    groupId: group.id,
    type: "group-created",
    schemaVersion: 1,
    recordedAt: "2026-03-22T00:00:00.000Z",
    name: group.name,
    currency: group.currency,
    minorUnitDigits: group.minorUnitDigits,
  };
  const memberRecord: GroupRecord = {
    id: "member-added-1",
    groupId: group.id,
    type: "member-added",
    schemaVersion: 1,
    recordedAt: "2026-03-22T00:00:00.000Z",
    member: {
      id: "member-1",
      name: conflict ? "Changed name" : "Alex",
    },
  };
  const expense = createEqualExpenseRecord(
    {
      description: "Dinner",
      amount: "10.00",
      date: "2026-03-22",
      payerId: "member-1",
    },
    group,
    {
      createId: () => expenseId,
      now: () => "2026-03-22T00:00:00.000Z",
    },
  );
  if (!expense.success) throw new Error(expense.errors.join(" "));
  const bundle = createGroupBundle(
    group,
    [groupRecord, memberRecord, expense.value],
    "2026-03-23T00:00:00.000Z",
  );
  if (!bundle.success) throw new Error(bundle.errors.join(" "));
  return serializeGroupBundle(bundle.value);
}

function makeDependencies() {
  const groups: GroupSummary[] = [
    {
      id: "group-1",
      name: "Weekend",
      currency: "EUR",
      minorUnitDigits: 2,
      members: [{ id: "member-1", name: "Alex" }],
    },
  ];
  const writes: string[] = [];
  const expenses: ExpensePostedRecord[] = [];
  const settlements: SettlementPostedRecord[] = [];
  const corrections: ExpenseCorrectionRecord[] = [];
  const reversals: SettlementReversedRecord[] = [];
  const groupRecords: GroupRecord[] = [
    {
      id: "group-created-1",
      groupId: "group-1",
      type: "group-created",
      schemaVersion: 1,
      recordedAt: "2026-03-22T00:00:00.000Z",
      name: "Weekend",
      currency: "EUR",
      minorUnitDigits: 2,
    },
    {
      id: "member-added-1",
      groupId: "group-1",
      type: "member-added",
      schemaVersion: 1,
      recordedAt: "2026-03-22T00:00:00.000Z",
      member: { id: "member-1", name: "Alex" },
    },
  ];
  const confirmations: string[] = [];
  const confirmAnswers: boolean[] = [];
  const updateCalls: string[] = [];
  let nextGroup = 2;
  let nextMember = 2;
  let homeNavigations = 0;
  const updateActions: UpdateToolActions & { ready: boolean } = {
    ready: false,
    checkForUpdates: async () => {
      updateCalls.push("check");
      return "up-to-date";
    },
    hasReadyUpdate: () => updateActions.ready,
    applyUpdate: () => {
      updateCalls.push("apply");
      return true;
    },
  };
  let factoryId = 0;
  const shareInbox = createShareInbox(new IDBFactory());
  const repository: GroupRepository = {
    listGroups: async () => structuredClone(groups),
    listAllRecords: async () =>
      structuredClone([
        ...groupRecords,
        ...expenses,
        ...settlements,
        ...corrections,
        ...reversals,
      ]),
    listGroupRecords: async (groupId) =>
      structuredClone(
        groupRecords.filter((record) => record.groupId === groupId),
      ),
    listExpenses: async (groupId) =>
      structuredClone(
        expenses.filter((expense) => expense.groupId === groupId),
      ),
    listLedgerRecords: async (groupId) =>
      structuredClone(
        [...expenses, ...settlements, ...corrections, ...reversals].filter(
          (record) => record.groupId === groupId,
        ),
      ),
    checkGroupImport: async (groupId, records) => {
      if (groups.some((group) => group.id === groupId)) {
        throw new Error("A group with this ID already exists on this device.");
      }
      const existingIds = new Set(
        [...groupRecords, ...expenses, ...settlements].map(({ id }) => id),
      );
      if (records.some((record) => record.groupId !== groupId)) {
        throw new Error("Every imported record must belong to its group.");
      }
      if (records.some(({ id }) => existingIds.has(id))) {
        throw new Error(
          "A record ID in this bundle is already used on this device.",
        );
      }
    },
    importGroupRecords: async (records) => {
      const group = records.find((record) => record.type === "group-created");
      if (group?.type !== "group-created") {
        throw new Error("The imported group record is missing.");
      }
      await repository.checkGroupImport(group.groupId, records);
      groups.push({
        id: group.groupId,
        name: group.name,
        currency: group.currency,
        minorUnitDigits: group.minorUnitDigits,
        members: records
          .filter((record) => record.type === "member-added")
          .map(({ member }) => member),
      });
      groupRecords.push(
        ...records.filter(
          (record): record is GroupRecord =>
            record.type === "group-created" ||
            record.type === "member-added" ||
            record.type === "member-status-changed",
        ),
      );
      settlements.push(
        ...records.filter(
          (record): record is SettlementPostedRecord =>
            record.type === "settlement-posted",
        ),
      );
      expenses.push(
        ...records.filter(
          (record): record is ExpensePostedRecord =>
            record.type === "expense-posted",
        ),
      );
      writes.push(`import:${group.groupId}`);
    },
    mergeGroupRecords: async (groupId, records) => {
      const existing = [...groupRecords, ...expenses, ...settlements];
      const plan = planGroupMerge(groupId, records, existing);
      if (plan.conflicts.length > 0) {
        throw new Error(
          `The merge is blocked by ${plan.conflicts.length} record conflict${plan.conflicts.length === 1 ? "" : "s"}.`,
        );
      }
      groupRecords.push(
        ...plan.additions.filter(
          (record): record is GroupRecord =>
            record.type === "group-created" ||
            record.type === "member-added" ||
            record.type === "member-status-changed",
        ),
      );
      expenses.push(
        ...plan.additions.filter(
          (record): record is ExpensePostedRecord =>
            record.type === "expense-posted",
        ),
      );
      settlements.push(
        ...plan.additions.filter(
          (record): record is SettlementPostedRecord =>
            record.type === "settlement-posted",
        ),
      );
      writes.push(`merge:${groupId}`);
    },
    postExpense: async (record) => {
      expenses.push(structuredClone(record));
      writes.push(`expense:${record.groupId}`);
    },
    postExpenseCorrection: async (correction, replacement) => {
      if (
        corrections.some(
          (saved) => saved.reversesExpenseId === correction.reversesExpenseId,
        )
      ) {
        throw new Error("This expense is already corrected.");
      }
      if (replacement) expenses.push(structuredClone(replacement));
      corrections.push(structuredClone(correction));
      writes.push(`correction:${correction.groupId}`);
    },
    postSettlement: async (record) => {
      settlements.push(structuredClone(record));
      writes.push(`settlement:${record.groupId}`);
    },
    postSettlementReversal: async (record) => {
      if (
        reversals.some(
          (saved) => saved.reversesSettlementId === record.reversesSettlementId,
        )
      ) {
        throw new Error("This settlement is already reversed.");
      }
      reversals.push(structuredClone(record));
      writes.push(`settlement-reversal:${record.groupId}`);
    },
    createGroup: async (details: GroupDetails) => {
      const id = `group-${nextGroup++}`;
      groups.push({
        id,
        name: details.name,
        currency: details.currency,
        minorUnitDigits: details.minorUnitDigits,
        members: details.memberNames.map((name) => ({
          id: `member-${nextMember++}`,
          name,
        })),
      });
      writes.push(`create:${id}`);
      return id;
    },
    addMembers: async (groupId, names) => {
      const group = groups.find((candidate) => candidate.id === groupId);
      if (!group) throw new Error("Group not found");
      group.members.push(
        ...names.map((name) => ({ id: `member-${nextMember++}`, name })),
      );
      writes.push(`add:${groupId}`);
    },
    appendMemberStatus: async (record) => {
      const group = groups.find((candidate) => candidate.id === record.groupId);
      const member = group?.members.find(({ id }) => id === record.memberId);
      if (!member) throw new Error("Choose a person from this group.");
      if (record.status === "archived") member.archived = true;
      else delete member.archived;
      groupRecords.push(structuredClone(record));
      writes.push(`status:${record.groupId}:${record.status}`);
    },
    deleteGroup: async (groupId) => {
      const index = groups.findIndex((group) => group.id === groupId);
      if (index < 0) throw new Error("Choose a saved group.");
      groups.splice(index, 1);
      for (const records of [
        groupRecords,
        expenses,
        settlements,
        corrections,
        reversals,
      ]) {
        for (
          let recordIndex = records.length - 1;
          recordIndex >= 0;
          recordIndex -= 1
        ) {
          if (records[recordIndex].groupId === groupId)
            records.splice(recordIndex, 1);
        }
      }
      writes.push(`delete:${groupId}`);
    },
  };

  return {
    groups,
    writes,
    expenses,
    settlements,
    corrections,
    reversals,
    confirmations,
    confirmAnswers,
    shareInbox,
    updateActions,
    updateCalls,
    get homeNavigations() {
      return homeNavigations;
    },
    dependencies: {
      repository,
      shareInbox,
      factories: () => ({
        createId: () => `generated-${factoryId++}`,
        now: () => "2026-03-22T00:00:00.000Z",
      }),
      confirm: (message: string) => {
        confirmations.push(message);
        return confirmAnswers.shift() ?? false;
      },
      navigateHome: () => {
        homeNavigations += 1;
      },
      updateActions: () => updateActions,
    },
  };
}

function collectTools() {
  const tools = new Map<string, RegisteredTool>();
  const registrar: ModelContextRegistrar = {
    registerTool: async (tool) => {
      tools.set(tool.name, tool);
    },
  };
  return { tools, registrar };
}
