import {
  type CustomExpenseInput,
  type EqualExpenseInput,
  type ExpenseAllocation,
  type ExpensePayerContribution,
  type ExpensePostedRecord,
  type ExpenseRatio,
  expensePayerContributions,
  formatMinorUnits,
  type MultiPayerExpenseInput,
  type RatioExpenseInput,
  type SelectedEqualExpenseInput,
  type SettlementInput,
  type SettlementPostedRecord,
} from "../domain/expenses";
import type {
  GroupInput,
  GroupSummary,
  RecordFactories,
} from "../domain/groups";
import type { ShareInbox } from "../pwa/share-inbox";
import type {
  UpdateCheckResult,
  UpdateToolActions,
} from "../pwa/update-actions";
import { serializeGroupBundle } from "../share/group-bundle";
import type { GroupRepository } from "../storage/groups";
import {
  postCustomSplitCommand,
  postEqualExpenseCommand,
  postExpenseCorrectionCommand,
  postMultiPayerExpenseCommand,
  postRatioSplitCommand,
  postSelectedEqualSplitCommand,
} from "./expenses";
import { exportGroupBundleCommand } from "./group-export";
import {
  confirmGroupImportCommand,
  confirmGroupMergeCommand,
  previewGroupImportCommand,
  previewGroupMergeCommand,
} from "./group-import";
import {
  addMemberCommand,
  changeMemberStatusCommand,
  createGroupCommand,
  deleteGroupCommand,
} from "./groups";
import { previewPendingImportCommand } from "./pending-import";
import {
  postSettlementCommand,
  postSettlementReversalCommand,
} from "./settlements";
import {
  confirmSplitwiseImportCommand,
  previewSplitwiseImportCommand,
} from "./splitwise-import";

type JsonSchema = Record<string, unknown>;
type ToolAnnotations = {
  readOnlyHint?: boolean;
  consequentialHint?: boolean;
  untrustedContentHint?: boolean;
};
type Tool = {
  name: string;
  title: string;
  description: string;
  inputSchema: JsonSchema;
  outputSchema: JsonSchema;
  annotations?: ToolAnnotations;
  execute: (
    input: Record<string, unknown>,
    options: { signal: AbortSignal },
  ) => Promise<unknown>;
};

export type ModelContextRegistrar = {
  registerTool: (
    tool: Tool,
    options?: { exposedTo?: string[]; signal?: AbortSignal },
  ) => Promise<void>;
  waitForToolsUntil?: (toolsReady: Promise<unknown>) => void;
};

type WebMcpDependencies = {
  repository: GroupRepository;
  shareInbox?: ShareInbox;
  factories: () => RecordFactories;
  confirm: (message: string) => boolean;
  navigateHome: () => void;
  updateActions: () => UpdateToolActions | null;
};

const emptyInput = {
  type: "object",
  properties: {},
  additionalProperties: false,
};
const emptyOutput = {
  type: "object",
  properties: { success: { type: "boolean", const: true } },
  required: ["success"],
  additionalProperties: false,
};
const createGroupOutput = {
  type: "object",
  properties: {
    status: { type: "string", enum: ["created", "cancelled"] },
    groupId: { type: "string" },
  },
  required: ["status"],
  additionalProperties: false,
};
const addMemberOutput = {
  type: "object",
  properties: {
    status: { type: "string", enum: ["added", "cancelled"] },
    groupId: { type: "string" },
    memberCount: { type: "integer", minimum: 0 },
  },
  required: ["status"],
  additionalProperties: false,
};
const groupMergePreviewOutput = {
  type: "object",
  properties: {
    groupId: { type: "string" },
    groupName: { type: "string" },
    currency: { type: "string" },
    additions: { type: "array", items: { $ref: "#/$defs/record" } },
    duplicates: { type: "array", items: { $ref: "#/$defs/record" } },
    conflicts: { type: "array", items: { $ref: "#/$defs/conflict" } },
  },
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
    record: {
      type: "object",
      properties: {
        id: { type: "string" },
        type: { type: "string" },
        summary: { type: "string" },
      },
      required: ["id", "type", "summary"],
      additionalProperties: false,
    },
    conflict: {
      type: "object",
      properties: {
        id: { type: "string" },
        type: { type: "string" },
        reason: {
          type: "string",
          enum: [
            "record-content",
            "group-identity",
            "member-identity",
            "duplicate-incoming-id",
          ],
        },
      },
      required: ["id", "type", "reason"],
      additionalProperties: false,
    },
  },
};
const { $defs: groupMergePreviewDefinitions, ...groupMergePreviewValueOutput } =
  groupMergePreviewOutput;
const groupImportPreviewOutput = {
  type: "object",
  properties: {
    groupId: { type: "string" },
    groupName: { type: "string" },
    currency: { type: "string" },
    people: {
      type: "array",
      items: {
        type: "object",
        properties: { id: { type: "string" }, name: { type: "string" } },
        required: ["id", "name"],
        additionalProperties: false,
      },
    },
    records: {
      type: "array",
      items: {
        type: "object",
        properties: {
          id: { type: "string" },
          type: { type: "string" },
          summary: { type: "string" },
        },
        required: ["id", "type", "summary"],
        additionalProperties: false,
      },
    },
  },
  required: ["groupId", "groupName", "currency", "people", "records"],
  additionalProperties: false,
};

const splitwiseImportPreviewOutput = {
  type: "object",
  properties: {
    groupId: { type: "string" },
    groupName: { type: "string" },
    currency: { type: "string" },
    members: {
      type: "array",
      items: {
        type: "object",
        properties: { id: { type: "string" }, name: { type: "string" } },
        required: ["id", "name"],
        additionalProperties: false,
      },
    },
    expenses: { type: "array", items: { $ref: "#/$defs/record" } },
    settlements: { type: "array", items: { $ref: "#/$defs/record" } },
    balances: {
      type: "array",
      items: {
        type: "object",
        properties: {
          memberId: { type: "string" },
          name: { type: "string" },
          label: { type: "string" },
        },
        required: ["memberId", "name", "label"],
        additionalProperties: false,
      },
    },
  },
  required: [
    "groupId",
    "groupName",
    "currency",
    "members",
    "expenses",
    "settlements",
    "balances",
  ],
  additionalProperties: false,
  $defs: {
    record: {
      type: "object",
      properties: {
        id: { type: "string" },
        summary: { type: "string" },
      },
      required: ["id", "summary"],
      additionalProperties: false,
    },
  },
};

const pendingImportPreviewOutput = {
  type: "object",
  oneOf: [
    {
      type: "object",
      properties: {
        kind: { type: "string", const: "import" },
        value: groupImportPreviewOutput,
      },
      required: ["kind", "value"],
      additionalProperties: false,
    },
    {
      type: "object",
      properties: {
        kind: { type: "string", const: "merge" },
        value: groupMergePreviewValueOutput,
      },
      required: ["kind", "value"],
      additionalProperties: false,
    },
  ],
  $defs: groupMergePreviewDefinitions,
};

export async function registerWebMcpTools(
  modelContext: ModelContextRegistrar | null | undefined,
  dependencies: WebMcpDependencies,
  signal?: AbortSignal,
): Promise<boolean> {
  if (!modelContext) return false;
  try {
    if (typeof modelContext.registerTool !== "function") return false;
    const registering = Promise.all(
      createWebMcpTools(dependencies).map((tool) =>
        modelContext.registerTool(tool, { signal }),
      ),
    );
    modelContext.waitForToolsUntil?.(registering);
    await registering;
    return true;
  } catch {
    return false;
  }
}

function createWebMcpTools(dependencies: WebMcpDependencies): Tool[] {
  const tools: Tool[] = [];
  const register = (tool: Tool) => tools.push(tool);

  register({
    name: "list_groups",
    title: "List groups",
    description: "List saved groups without member names or ledger details.",
    inputSchema: emptyInput,
    outputSchema: {
      type: "object",
      properties: {
        groups: {
          type: "array",
          items: {
            type: "object",
            properties: {
              id: { type: "string" },
              name: { type: "string" },
              currency: { type: "string" },
              memberCount: { type: "integer", minimum: 0 },
            },
            required: ["id", "name", "currency", "memberCount"],
            additionalProperties: false,
          },
        },
      },
      required: ["groups"],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: true, untrustedContentHint: true },
    execute: async () => ({
      groups: (await dependencies.repository.listGroups()).map(
        ({ id, name, currency, members }) => ({
          id,
          name,
          currency,
          memberCount: members.length,
        }),
      ),
    }),
  });

  register({
    name: "create_group",
    title: "Create a group",
    description: "Create a group after showing the details for confirmation.",
    inputSchema: {
      type: "object",
      properties: {
        name: { type: "string", minLength: 1 },
        currency: { type: "string", minLength: 3, maxLength: 3 },
        memberNames: {
          type: "array",
          items: { type: "string", minLength: 1 },
          minItems: 1,
        },
      },
      required: ["name", "currency", "memberNames"],
      additionalProperties: false,
    },
    outputSchema: createGroupOutput,
    annotations: { consequentialHint: true },
    execute: async (input) => {
      const details = parseGroupInput(input);
      const result = await createGroupCommand(
        dependencies.repository,
        details,
        dependencies.factories(),
        (validated) =>
          dependencies.confirm(
            `Create “${validated.name}” in ${validated.currency} with ${validated.memberNames.join(", ")}?`,
          ),
      );
      if (!result.success) throw new Error(result.errors.join(" "));
      if ("cancelled" in result) return { status: "cancelled" };
      return { status: "created", groupId: result.value };
    },
  });

  register({
    name: "add_member",
    title: "Add a person",
    description:
      "Add one person to the specified saved group after confirmation.",
    inputSchema: {
      type: "object",
      properties: {
        groupId: { type: "string", minLength: 1 },
        name: { type: "string", minLength: 1 },
      },
      required: ["groupId", "name"],
      additionalProperties: false,
    },
    outputSchema: addMemberOutput,
    annotations: { consequentialHint: true },
    execute: async (input) => {
      const { groupId, name } = parseMemberInput(input);
      const group = (await dependencies.repository.listGroups()).find(
        (candidate) => candidate.id === groupId,
      );
      if (!group) throw new Error("Choose a saved group.");

      const result = await addMemberCommand(
        dependencies.repository,
        groupId,
        name,
        dependencies.factories(),
        (validatedName) =>
          dependencies.confirm(
            `Add “${validatedName}” to “${group.name}” (${group.currency})?`,
          ),
      );
      if (!result.success) throw new Error(result.errors.join(" "));
      if ("cancelled" in result) return { status: "cancelled" };
      const updatedGroup = (await dependencies.repository.listGroups()).find(
        (candidate) => candidate.id === groupId,
      );
      if (!updatedGroup) throw new Error("The saved group could not be found.");
      return {
        status: "added",
        groupId,
        memberCount: updatedGroup.members.length,
      };
    },
  });

  register({
    name: "archive_group_member",
    title: "Archive or restore a group member",
    description:
      "Archive or restore one person in a saved group after explicit confirmation; restoring keeps the same member ID.",
    inputSchema: {
      type: "object",
      properties: {
        groupId: { type: "string", minLength: 1 },
        memberId: { type: "string", minLength: 1 },
        status: { type: "string", enum: ["archived", "active"] },
      },
      required: ["groupId", "memberId", "status"],
      additionalProperties: false,
    },
    outputSchema: {
      type: "object",
      properties: {
        status: { type: "string", enum: ["updated", "cancelled"] },
        groupId: { type: "string" },
        memberId: { type: "string" },
        memberStatus: { type: "string", enum: ["active", "archived"] },
      },
      required: ["status"],
      additionalProperties: false,
    },
    annotations: { consequentialHint: true },
    execute: async (input) => {
      const { groupId, memberId, status } = parseMemberStatusInput(input);
      const result = await changeMemberStatusCommand(
        dependencies.repository,
        groupId,
        memberId,
        status,
        dependencies.factories(),
        (member, nextStatus, group) =>
          dependencies.confirm(
            `${nextStatus === "archived" ? "Archive" : "Restore"} “${member.name}” in “${group.name}”?`,
          ),
      );
      if (!result.success) throw new Error(result.errors.join(" "));
      if ("cancelled" in result) return { status: "cancelled" };
      return { status: "updated", groupId, memberId, memberStatus: status };
    },
  });

  register({
    name: "post_equal_expense",
    title: "Post an equal-split expense",
    description:
      "Post a group-scoped equal-split expense after showing the exact shares for confirmation.",
    inputSchema: {
      type: "object",
      properties: {
        groupId: { type: "string", minLength: 1 },
        description: { type: "string", minLength: 1 },
        amount: { type: "string", pattern: "^[0-9]+([.][0-9]+)?$" },
        date: { type: "string", format: "date" },
        payerId: { type: "string", minLength: 1 },
      },
      required: ["groupId", "description", "amount", "date", "payerId"],
      additionalProperties: false,
    },
    outputSchema: {
      type: "object",
      properties: {
        status: { type: "string", enum: ["posted", "cancelled"] },
        recordId: { type: "string" },
      },
      required: ["status"],
      additionalProperties: false,
    },
    annotations: { consequentialHint: true },
    execute: async (input) => {
      const { groupId, ...expense } = parseExpenseInput(input);
      const result = await postEqualExpenseCommand(
        dependencies.repository,
        groupId,
        expense,
        dependencies.factories(),
        (record, group) =>
          dependencies.confirm(expenseConfirmation(record, group)),
      );
      if (!result.success) throw new Error(result.errors.join(" "));
      if ("cancelled" in result) return { status: "cancelled" };
      return { status: "posted", recordId: result.value };
    },
  });

  register({
    name: "post_selected_equal_split",
    title: "Post an expense shared by selected people",
    description:
      "Post an equal-split expense for selected active members of one saved group after showing the exact shares for confirmation.",
    inputSchema: {
      type: "object",
      properties: {
        groupId: { type: "string", minLength: 1 },
        description: { type: "string", minLength: 1 },
        amount: { type: "string", pattern: "^[0-9]+([.][0-9]+)?$" },
        date: { type: "string", format: "date" },
        payerId: { type: "string", minLength: 1 },
        beneficiaryIds: {
          type: "array",
          items: { type: "string", minLength: 1 },
          minItems: 1,
          uniqueItems: true,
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
    },
    outputSchema: {
      type: "object",
      properties: {
        status: { type: "string", enum: ["posted", "cancelled"] },
        recordId: { type: "string" },
      },
      required: ["status"],
      additionalProperties: false,
    },
    annotations: { consequentialHint: true },
    execute: async (input) => {
      const { groupId, ...expense } = parseSelectedExpenseInput(input);
      const result = await postSelectedEqualSplitCommand(
        dependencies.repository,
        groupId,
        expense,
        dependencies.factories(),
        (record, group) =>
          dependencies.confirm(expenseConfirmation(record, group)),
      );
      if (!result.success) throw new Error(result.errors.join(" "));
      if ("cancelled" in result) return { status: "cancelled" };
      return { status: "posted", recordId: result.value };
    },
  });

  register({
    name: "post_ratio_split",
    title: "Post a ratio-split expense",
    description:
      "Post an expense using positive whole-number member ratios after showing the exact shares for confirmation.",
    inputSchema: {
      type: "object",
      properties: {
        groupId: { type: "string", minLength: 1 },
        description: { type: "string", minLength: 1 },
        amount: { type: "string", pattern: "^[0-9]+([.][0-9]+)?$" },
        date: { type: "string", format: "date" },
        payerId: { type: "string", minLength: 1 },
        ratios: {
          type: "array",
          items: {
            type: "object",
            properties: {
              memberId: { type: "string", minLength: 1 },
              weight: { type: "integer", minimum: 1 },
            },
            required: ["memberId", "weight"],
            additionalProperties: false,
          },
          minItems: 1,
        },
      },
      required: [
        "groupId",
        "description",
        "amount",
        "date",
        "payerId",
        "ratios",
      ],
      additionalProperties: false,
    },
    outputSchema: {
      type: "object",
      properties: {
        status: { type: "string", enum: ["posted", "cancelled"] },
        recordId: { type: "string" },
      },
      required: ["status"],
      additionalProperties: false,
    },
    annotations: { consequentialHint: true },
    execute: async (input) => {
      const { groupId, ...expense } = parseRatioExpenseInput(input);
      const result = await postRatioSplitCommand(
        dependencies.repository,
        groupId,
        expense,
        dependencies.factories(),
        (record, group) =>
          dependencies.confirm(expenseConfirmation(record, group)),
      );
      if (!result.success) throw new Error(result.errors.join(" "));
      if ("cancelled" in result) return { status: "cancelled" };
      return { status: "posted", recordId: result.value };
    },
  });

  register({
    name: "post_custom_split",
    title: "Post a custom-split expense",
    description:
      "Post an expense using exact positive per-person amounts in minor currency units after showing the exact shares for confirmation.",
    inputSchema: {
      type: "object",
      properties: {
        groupId: { type: "string", minLength: 1 },
        description: { type: "string", minLength: 1 },
        amount: { type: "string", pattern: "^[0-9]+([.][0-9]+)?$" },
        date: { type: "string", format: "date" },
        payerId: { type: "string", minLength: 1 },
        allocations: {
          type: "array",
          items: {
            type: "object",
            properties: {
              memberId: { type: "string", minLength: 1 },
              amount: { type: "integer", minimum: 1 },
            },
            required: ["memberId", "amount"],
            additionalProperties: false,
          },
          minItems: 1,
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
    },
    outputSchema: {
      type: "object",
      properties: {
        status: { type: "string", enum: ["posted", "cancelled"] },
        recordId: { type: "string" },
      },
      required: ["status"],
      additionalProperties: false,
    },
    annotations: { consequentialHint: true },
    execute: async (input) => {
      const { groupId, ...expense } = parseCustomExpenseInput(input);
      const result = await postCustomSplitCommand(
        dependencies.repository,
        groupId,
        expense,
        dependencies.factories(),
        (record, group) =>
          dependencies.confirm(expenseConfirmation(record, group)),
      );
      if (!result.success) throw new Error(result.errors.join(" "));
      if ("cancelled" in result) return { status: "cancelled" };
      return { status: "posted", recordId: result.value };
    },
  });

  register({
    name: "post_multi_payer_expense",
    title: "Post an expense paid by multiple people",
    description:
      "Post a group-scoped expense with exact payer contributions and a supported split method after showing the shares and payments for confirmation.",
    inputSchema: {
      type: "object",
      properties: {
        groupId: { type: "string", minLength: 1 },
        description: { type: "string", minLength: 1 },
        amount: { type: "string", pattern: "^[0-9]+([.][0-9]+)?$" },
        date: { type: "string", format: "date" },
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
        beneficiaryIds: {
          type: "array",
          items: { type: "string", minLength: 1 },
          minItems: 1,
          uniqueItems: true,
        },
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
        "payers",
        "splitMethod",
      ],
      additionalProperties: false,
    },
    outputSchema: {
      type: "object",
      properties: {
        status: { type: "string", enum: ["posted", "cancelled"] },
        recordId: { type: "string" },
      },
      required: ["status"],
      additionalProperties: false,
    },
    annotations: { consequentialHint: true },
    execute: async (input) => {
      const { groupId, ...expense } = parseMultiPayerExpenseInput(input);
      const result = await postMultiPayerExpenseCommand(
        dependencies.repository,
        groupId,
        expense,
        dependencies.factories(),
        (record, group) =>
          dependencies.confirm(expenseConfirmation(record, group)),
      );
      if (!result.success) throw new Error(result.errors.join(" "));
      if ("cancelled" in result) return { status: "cancelled" };
      return { status: "posted", recordId: result.value };
    },
  });

  register({
    name: "correct_expense",
    title: "Correct an expense",
    description:
      "Append an exact reversal of a posted expense after showing the effect for confirmation; the original stays in history.",
    inputSchema: {
      type: "object",
      properties: {
        groupId: { type: "string", minLength: 1 },
        expenseId: { type: "string", minLength: 1 },
      },
      required: ["groupId", "expenseId"],
      additionalProperties: false,
    },
    outputSchema: {
      type: "object",
      properties: {
        status: { type: "string", enum: ["corrected", "cancelled"] },
        correctionId: { type: "string" },
      },
      required: ["status"],
      additionalProperties: false,
    },
    annotations: { consequentialHint: true },
    execute: async (input) => {
      const { groupId, expenseId } = parseExpenseCorrectionInput(input);
      const result = await postExpenseCorrectionCommand(
        dependencies.repository,
        groupId,
        { expenseId },
        dependencies.factories(),
        (original, _replacement, group) =>
          dependencies.confirm(correctionConfirmation(original, group)),
      );
      if (!result.success) throw new Error(result.errors.join(" "));
      if ("cancelled" in result) return { status: "cancelled" };
      return {
        status: "corrected",
        correctionId: result.value.correctionId,
      };
    },
  });

  register({
    name: "record_settlement",
    title: "Record a settlement",
    description:
      "Record a group-scoped repayment after showing the debtor, creditor, amount, and outstanding balance for confirmation.",
    inputSchema: {
      type: "object",
      properties: {
        groupId: { type: "string", minLength: 1 },
        debtorId: { type: "string", minLength: 1 },
        creditorId: { type: "string", minLength: 1 },
        amount: { type: "string", pattern: "^[0-9]+([.][0-9]+)?$" },
      },
      required: ["groupId", "debtorId", "creditorId", "amount"],
      additionalProperties: false,
    },
    outputSchema: {
      type: "object",
      properties: {
        status: { type: "string", enum: ["posted", "cancelled"] },
        recordId: { type: "string" },
      },
      required: ["status"],
      additionalProperties: false,
    },
    annotations: { consequentialHint: true },
    execute: async (input) => {
      const { groupId, ...settlement } = parseSettlementInput(input);
      const result = await postSettlementCommand(
        dependencies.repository,
        groupId,
        settlement,
        dependencies.factories(),
        (record, group) =>
          dependencies.confirm(settlementConfirmation(record, group)),
      );
      if (!result.success) throw new Error(result.errors.join(" "));
      if ("cancelled" in result) return { status: "cancelled" };
      return { status: "posted", recordId: result.value };
    },
  });

  register({
    name: "reverse_settlement",
    title: "Reverse a settlement",
    description:
      "Append an exact reversal of a posted settlement after showing the effect for confirmation; the original stays in history.",
    inputSchema: {
      type: "object",
      properties: {
        groupId: { type: "string", minLength: 1 },
        settlementId: { type: "string", minLength: 1 },
      },
      required: ["groupId", "settlementId"],
      additionalProperties: false,
    },
    outputSchema: {
      type: "object",
      properties: {
        status: { type: "string", enum: ["reversed", "cancelled"] },
        reversalId: { type: "string" },
      },
      required: ["status"],
      additionalProperties: false,
    },
    annotations: { consequentialHint: true },
    execute: async (input) => {
      const { groupId, settlementId } = parseSettlementReversalInput(input);
      const result = await postSettlementReversalCommand(
        dependencies.repository,
        groupId,
        { settlementId },
        dependencies.factories(),
        (original, group) =>
          dependencies.confirm(settlementReversalConfirmation(original, group)),
      );
      if (!result.success) throw new Error(result.errors.join(" "));
      if ("cancelled" in result) return { status: "cancelled" };
      return { status: "reversed", reversalId: result.value.reversalId };
    },
  });

  register({
    name: "preview_group_import",
    title: "Preview a group import",
    description:
      "Validate an untrusted group bundle and preview its people and records without changing saved data.",
    inputSchema: {
      type: "object",
      properties: { bundle: { type: "string", minLength: 1 } },
      required: ["bundle"],
      additionalProperties: false,
    },
    outputSchema: groupImportPreviewOutput,
    annotations: { readOnlyHint: true, untrustedContentHint: true },
    execute: async (input) => {
      const result = await previewGroupImportCommand(
        dependencies.repository,
        parseGroupBundleInput(input),
      );
      if (!result.success) throw new Error(result.errors.join(" "));
      return result.value;
    },
  });

  register({
    name: "confirm_group_import",
    title: "Confirm a group import",
    description:
      "Import a validated group bundle after showing its group, people, and record count for explicit confirmation.",
    inputSchema: {
      type: "object",
      properties: { bundle: { type: "string", minLength: 1 } },
      required: ["bundle"],
      additionalProperties: false,
    },
    outputSchema: {
      type: "object",
      properties: {
        status: { type: "string", enum: ["imported", "cancelled"] },
        groupId: { type: "string" },
      },
      required: ["status"],
      additionalProperties: false,
    },
    annotations: { consequentialHint: true, untrustedContentHint: true },
    execute: async (input) => {
      const source = parseGroupBundleInput(input);
      const preview = await previewGroupImportCommand(
        dependencies.repository,
        source,
      );
      if (!preview.success) throw new Error(preview.errors.join(" "));
      const { groupName, currency, people, records } = preview.value;
      if (
        !dependencies.confirm(
          `Import untrusted group “${groupName}” (${currency}) with ${people.length} ${people.length === 1 ? "person" : "people"} and ${records.length} records?`,
        )
      ) {
        return { status: "cancelled" };
      }
      const result = await confirmGroupImportCommand(
        dependencies.repository,
        source,
      );
      if (!result.success) throw new Error(result.errors.join(" "));
      return { status: "imported", groupId: result.value.groupId };
    },
  });

  register({
    name: "preview_group_merge",
    title: "Preview a group merge",
    description:
      "Validate a same-group bundle and classify missing, identical, and conflicting records without changing saved data.",
    inputSchema: {
      type: "object",
      properties: { bundle: { type: "string", minLength: 1 } },
      required: ["bundle"],
      additionalProperties: false,
    },
    outputSchema: groupMergePreviewOutput,
    annotations: { readOnlyHint: true, untrustedContentHint: true },
    execute: async (input) => {
      const result = await previewGroupMergeCommand(
        dependencies.repository,
        parseGroupBundleInput(input),
      );
      if (!result.success) throw new Error(result.errors.join(" "));
      return result.value;
    },
  });

  register({
    name: "confirm_group_merge",
    title: "Confirm a group merge",
    description:
      "Append only validated missing records after showing additions, duplicates, and conflicts for explicit confirmation.",
    inputSchema: {
      type: "object",
      properties: { bundle: { type: "string", minLength: 1 } },
      required: ["bundle"],
      additionalProperties: false,
    },
    outputSchema: {
      type: "object",
      properties: {
        status: { type: "string", enum: ["merged", "cancelled"] },
        groupId: { type: "string" },
      },
      required: ["status"],
      additionalProperties: false,
    },
    annotations: { consequentialHint: true, untrustedContentHint: true },
    execute: async (input) => {
      const source = parseGroupBundleInput(input);
      const preview = await previewGroupMergeCommand(
        dependencies.repository,
        source,
      );
      if (!preview.success) throw new Error(preview.errors.join(" "));
      if (preview.value.conflicts.length > 0) {
        throw new Error(
          `The merge is blocked by ${preview.value.conflicts.length} record conflict${preview.value.conflicts.length === 1 ? "" : "s"}.`,
        );
      }
      const { groupName, currency, additions, duplicates } = preview.value;
      if (
        !dependencies.confirm(
          `Merge into “${groupName}” (${currency}): add ${additions.length} record${additions.length === 1 ? "" : "s"} and skip ${duplicates.length} identical duplicate${duplicates.length === 1 ? "" : "s"}?`,
        )
      ) {
        return { status: "cancelled" };
      }
      const result = await confirmGroupMergeCommand(
        dependencies.repository,
        source,
      );
      if (!result.success) throw new Error(result.errors.join(" "));
      return { status: "merged", groupId: result.value.groupId };
    },
  });

  register({
    name: "preview_splitwise_import",
    title: "Preview a Splitwise import",
    description:
      "Validate an untrusted Splitwise CSV export and preview its people, expenses, settlements, and resulting balances without changing saved data.",
    inputSchema: {
      type: "object",
      properties: { csv: { type: "string", minLength: 1 } },
      required: ["csv"],
      additionalProperties: false,
    },
    outputSchema: splitwiseImportPreviewOutput,
    annotations: { readOnlyHint: true, untrustedContentHint: true },
    execute: async (input) => {
      const result = await previewSplitwiseImportCommand(
        dependencies.repository,
        parseSplitwiseCsvInput(input).csv,
      );
      if (!result.success) throw new Error(result.errors.join(" "));
      return result.value;
    },
  });

  register({
    name: "confirm_splitwise_import",
    title: "Confirm a Splitwise import",
    description:
      "Import a validated Splitwise CSV export as a new group after showing its group, people, and records for explicit confirmation.",
    inputSchema: {
      type: "object",
      properties: {
        csv: { type: "string", minLength: 1 },
        groupName: { type: "string", minLength: 1 },
      },
      required: ["csv"],
      additionalProperties: false,
    },
    outputSchema: {
      type: "object",
      properties: {
        status: { type: "string", enum: ["imported", "cancelled"] },
        groupId: { type: "string" },
      },
      required: ["status"],
      additionalProperties: false,
    },
    annotations: { consequentialHint: true, untrustedContentHint: true },
    execute: async (input) => {
      const { csv, groupName } = parseSplitwiseCsvInput(input);
      const preview = await previewSplitwiseImportCommand(
        dependencies.repository,
        csv,
      );
      if (!preview.success) throw new Error(preview.errors.join(" "));
      const name = groupName ?? preview.value.groupName;
      const people = preview.value.members.length;
      if (
        !dependencies.confirm(
          `Import untrusted Splitwise group “${name}” (${preview.value.currency}) with ${people} ${people === 1 ? "person" : "people"}, ${preview.value.expenses.length} expenses, and ${preview.value.settlements.length} settlements?`,
        )
      ) {
        return { status: "cancelled" };
      }
      const result = await confirmSplitwiseImportCommand(
        dependencies.repository,
        csv,
        name,
      );
      if (!result.success) throw new Error(result.errors.join(" "));
      return { status: "imported", groupId: result.value.groupId };
    },
  });

  register({
    name: "export_group_bundle",
    title: "Export a group bundle",
    description:
      "Export the specified group's private records after explicit confirmation.",
    inputSchema: {
      type: "object",
      properties: { groupId: { type: "string", minLength: 1 } },
      required: ["groupId"],
      additionalProperties: false,
    },
    outputSchema: {
      type: "object",
      properties: {
        status: { type: "string", enum: ["exported", "cancelled"] },
        bundle: { type: "string" },
      },
      required: ["status"],
      additionalProperties: false,
    },
    annotations: { consequentialHint: true, untrustedContentHint: true },
    execute: async (input) => {
      const groupId = parseGroupId(input);
      const result = await exportGroupBundleCommand(
        dependencies.repository,
        groupId,
        new Date().toISOString(),
      );
      if (!result.success) throw new Error(result.errors.join(" "));
      if (
        !dependencies.confirm(
          `Expose the private bundle for “${result.value.group.name}” with ${result.value.records.length} records?`,
        )
      ) {
        return { status: "cancelled" };
      }
      return { status: "exported", bundle: serializeGroupBundle(result.value) };
    },
  });

  register({
    name: "delete_group",
    title: "Delete a group",
    description:
      "Permanently delete a saved group, its people, and its whole ledger history from this device after explicit confirmation. There is no undo; export a bundle first if a copy is needed.",
    inputSchema: {
      type: "object",
      properties: { groupId: { type: "string", minLength: 1 } },
      required: ["groupId"],
      additionalProperties: false,
    },
    outputSchema: {
      type: "object",
      properties: {
        status: { type: "string", enum: ["deleted", "cancelled"] },
        groupId: { type: "string" },
      },
      required: ["status"],
      additionalProperties: false,
    },
    annotations: { consequentialHint: true },
    execute: async (input) => {
      const groupId = parseGroupId(input);
      const result = await deleteGroupCommand(
        dependencies.repository,
        groupId,
        (group) =>
          dependencies.confirm(
            `Delete “${group.name}” and its whole ledger history from this device? There is no undo; an exported bundle is the only copy afterwards.`,
          ),
      );
      if (!result.success) throw new Error(result.errors.join(" "));
      if ("cancelled" in result) return { status: "cancelled" };
      dependencies.navigateHome();
      return { status: "deleted", groupId };
    },
  });

  register({
    name: "navigate_home",
    title: "Go to groups",
    description: "Return to the saved-groups list without changing group data.",
    inputSchema: emptyInput,
    outputSchema: emptyOutput,
    execute: async () => {
      dependencies.navigateHome();
      return { success: true };
    },
  });

  register({
    name: "check_updates",
    title: "Check for app updates",
    description: "Check whether an application update is available.",
    inputSchema: emptyInput,
    outputSchema: {
      type: "object",
      properties: {
        status: {
          type: "string",
          enum: [
            "up-to-date",
            "update-ready",
            "offline",
            "error",
            "not-ready",
            "busy",
          ],
        },
      },
      required: ["status"],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: true },
    execute: async () => {
      const actions = dependencies.updateActions();
      if (!actions) return { status: "not-ready" satisfies UpdateCheckResult };
      return { status: await actions.checkForUpdates() };
    },
  });

  register({
    name: "apply_update",
    title: "Apply app update",
    description:
      "Apply a ready application update after confirmation; this reloads the app.",
    inputSchema: emptyInput,
    outputSchema: {
      type: "object",
      properties: {
        status: {
          type: "string",
          enum: ["applying", "cancelled", "not-ready"],
        },
      },
      required: ["status"],
      additionalProperties: false,
    },
    annotations: { consequentialHint: true },
    execute: async () => {
      const actions = dependencies.updateActions();
      if (!actions?.hasReadyUpdate()) return { status: "not-ready" };
      if (
        !dependencies.confirm("Apply the ready update and reload CashSplitter?")
      ) {
        return { status: "cancelled" };
      }
      return { status: actions.applyUpdate() ? "applying" : "not-ready" };
    },
  });

  if (dependencies.shareInbox) {
    const shareInbox = dependencies.shareInbox;
    register({
      name: "preview_pending_import",
      title: "Preview a pending shared bundle",
      description:
        "Validate an untrusted bundle received from the share sheet without changing saved data.",
      inputSchema: {
        type: "object",
        properties: { pendingImportId: { type: "string", minLength: 1 } },
        required: ["pendingImportId"],
        additionalProperties: false,
      },
      outputSchema: pendingImportPreviewOutput,
      annotations: { readOnlyHint: true, untrustedContentHint: true },
      execute: async (input) => {
        const result = await previewPendingImportCommand(
          dependencies.repository,
          shareInbox,
          parsePendingImportId(input),
        );
        if (!result.success) throw new Error(result.errors.join(" "));
        return result.value.preview;
      },
    });

    register({
      name: "confirm_pending_import",
      title: "Confirm a pending shared bundle",
      description:
        "Import or merge a validated shared bundle only after explicit visible confirmation.",
      inputSchema: {
        type: "object",
        properties: { pendingImportId: { type: "string", minLength: 1 } },
        required: ["pendingImportId"],
        additionalProperties: false,
      },
      outputSchema: {
        type: "object",
        properties: {
          status: { type: "string", enum: ["imported", "merged", "cancelled"] },
          groupId: { type: "string" },
        },
        required: ["status"],
        additionalProperties: false,
      },
      annotations: { consequentialHint: true, untrustedContentHint: true },
      execute: async (input) => {
        const pendingImportId = parsePendingImportId(input);
        const checked = await previewPendingImportCommand(
          dependencies.repository,
          shareInbox,
          pendingImportId,
        );
        if (!checked.success) throw new Error(checked.errors.join(" "));
        const { source, preview } = checked.value;
        if (preview.kind === "merge" && preview.value.conflicts.length > 0) {
          throw new Error(
            `The merge is blocked by ${preview.value.conflicts.length} record conflict${preview.value.conflicts.length === 1 ? "" : "s"}.`,
          );
        }

        const confirmed =
          preview.kind === "import"
            ? dependencies.confirm(
                `Import untrusted group “${preview.value.groupName}” (${preview.value.currency}) with ${preview.value.people.length} ${preview.value.people.length === 1 ? "person" : "people"} and ${preview.value.records.length} records?`,
              )
            : dependencies.confirm(
                `Merge into “${preview.value.groupName}” (${preview.value.currency}): add ${preview.value.additions.length} record${preview.value.additions.length === 1 ? "" : "s"} and skip ${preview.value.duplicates.length} identical duplicate${preview.value.duplicates.length === 1 ? "" : "s"}?`,
              );

        try {
          if (!confirmed) return { status: "cancelled" };
          const result =
            preview.kind === "import"
              ? await confirmGroupImportCommand(dependencies.repository, source)
              : await confirmGroupMergeCommand(dependencies.repository, source);
          if (!result.success) throw new Error(result.errors.join(" "));
          return {
            status: preview.kind === "import" ? "imported" : "merged",
            groupId: result.value.groupId,
          };
        } finally {
          await shareInbox.delete(pendingImportId);
        }
      },
    });
  }

  return tools;
}

declare global {
  interface Document {
    readonly modelContext?: ModelContextRegistrar;
  }
}

function parseGroupInput(input: Record<string, unknown>): GroupInput {
  if (
    typeof input.name !== "string" ||
    typeof input.currency !== "string" ||
    !Array.isArray(input.memberNames) ||
    !input.memberNames.every((name) => typeof name === "string")
  ) {
    throw new Error("Provide a group name, currency, and member names.");
  }
  return {
    name: input.name,
    currency: input.currency,
    memberNames: input.memberNames,
  };
}

function parseExpenseInput(
  input: Record<string, unknown>,
): EqualExpenseInput & { groupId: string } {
  if (
    typeof input.groupId !== "string" ||
    typeof input.description !== "string" ||
    typeof input.amount !== "string" ||
    typeof input.date !== "string" ||
    typeof input.payerId !== "string"
  ) {
    throw new Error("Provide a group, description, amount, date, and payer.");
  }
  return {
    groupId: input.groupId,
    description: input.description,
    amount: input.amount,
    date: input.date,
    payerId: input.payerId,
  };
}

function parseSelectedExpenseInput(
  input: Record<string, unknown>,
): SelectedEqualExpenseInput & { groupId: string } {
  const expense = parseExpenseInput(input);
  if (
    !Array.isArray(input.beneficiaryIds) ||
    !input.beneficiaryIds.every(
      (memberId): memberId is string => typeof memberId === "string",
    )
  ) {
    throw new Error("Provide one or more selected group member IDs.");
  }
  return { ...expense, beneficiaryIds: input.beneficiaryIds };
}

function parseCustomExpenseInput(
  input: Record<string, unknown>,
): CustomExpenseInput & { groupId: string } {
  const expense = parseExpenseInput(input);
  if (
    !Array.isArray(input.allocations) ||
    !input.allocations.every(isCustomAllocationInput)
  ) {
    throw new Error("Provide positive minor-unit amounts for group members.");
  }
  return { ...expense, allocations: input.allocations };
}

function isCustomAllocationInput(value: unknown): value is ExpenseAllocation {
  return (
    typeof value === "object" &&
    value !== null &&
    !Array.isArray(value) &&
    "memberId" in value &&
    typeof value.memberId === "string" &&
    "amount" in value &&
    typeof value.amount === "number"
  );
}

function parseMultiPayerExpenseInput(
  input: Record<string, unknown>,
): MultiPayerExpenseInput & { groupId: string } {
  if (
    typeof input.groupId !== "string" ||
    typeof input.description !== "string" ||
    typeof input.amount !== "string" ||
    typeof input.date !== "string" ||
    !Array.isArray(input.payers) ||
    !input.payers.every(isPayerInput) ||
    (input.splitMethod !== "equal" &&
      input.splitMethod !== "selected-equal" &&
      input.splitMethod !== "ratio" &&
      input.splitMethod !== "custom")
  ) {
    throw new Error(
      "Provide a group, description, amount, date, payers, and split method.",
    );
  }
  const expense: MultiPayerExpenseInput & { groupId: string } = {
    groupId: input.groupId,
    description: input.description,
    amount: input.amount,
    date: input.date,
    payers: input.payers,
    splitMethod: input.splitMethod,
  };
  if (input.beneficiaryIds !== undefined) {
    if (
      !Array.isArray(input.beneficiaryIds) ||
      !input.beneficiaryIds.every((memberId) => typeof memberId === "string")
    ) {
      throw new Error("Provide one or more selected group member IDs.");
    }
    expense.beneficiaryIds = input.beneficiaryIds;
  }
  if (input.ratios !== undefined) {
    if (!Array.isArray(input.ratios) || !input.ratios.every(isRatioInput)) {
      throw new Error(
        "Provide positive whole-number ratios for group members.",
      );
    }
    expense.ratios = input.ratios;
  }
  if (input.allocations !== undefined) {
    if (
      !Array.isArray(input.allocations) ||
      !input.allocations.every(isCustomAllocationInput)
    ) {
      throw new Error("Provide positive minor-unit amounts for group members.");
    }
    expense.allocations = input.allocations;
  }
  return expense;
}

function isPayerInput(value: unknown): value is ExpensePayerContribution {
  return (
    typeof value === "object" &&
    value !== null &&
    !Array.isArray(value) &&
    "memberId" in value &&
    typeof value.memberId === "string" &&
    "amount" in value &&
    typeof value.amount === "number"
  );
}

function parseExpenseCorrectionInput(input: Record<string, unknown>): {
  groupId: string;
  expenseId: string;
} {
  if (
    typeof input.groupId !== "string" ||
    !input.groupId.trim() ||
    typeof input.expenseId !== "string" ||
    !input.expenseId.trim()
  ) {
    throw new Error("Provide a saved group and a posted expense to correct.");
  }
  return { groupId: input.groupId, expenseId: input.expenseId };
}

function parseSettlementInput(
  input: Record<string, unknown>,
): SettlementInput & { groupId: string } {
  if (
    typeof input.groupId !== "string" ||
    typeof input.debtorId !== "string" ||
    typeof input.creditorId !== "string" ||
    typeof input.amount !== "string"
  ) {
    throw new Error("Provide a group, debtor, creditor, and amount.");
  }
  return {
    groupId: input.groupId,
    debtorId: input.debtorId,
    creditorId: input.creditorId,
    amount: input.amount,
  };
}

function parseSettlementReversalInput(input: Record<string, unknown>): {
  groupId: string;
  settlementId: string;
} {
  if (
    typeof input.groupId !== "string" ||
    !input.groupId.trim() ||
    typeof input.settlementId !== "string" ||
    !input.settlementId.trim()
  ) {
    throw new Error(
      "Provide a saved group and a posted settlement to reverse.",
    );
  }
  return { groupId: input.groupId, settlementId: input.settlementId };
}

function parseRatioExpenseInput(
  input: Record<string, unknown>,
): RatioExpenseInput & { groupId: string } {
  const expense = parseExpenseInput(input);
  if (!Array.isArray(input.ratios) || !input.ratios.every(isRatioInput)) {
    throw new Error("Provide positive whole-number ratios for group members.");
  }
  return { ...expense, ratios: input.ratios };
}

function isRatioInput(value: unknown): value is ExpenseRatio {
  return (
    typeof value === "object" &&
    value !== null &&
    !Array.isArray(value) &&
    "memberId" in value &&
    typeof value.memberId === "string" &&
    "weight" in value &&
    typeof value.weight === "number"
  );
}

function settlementConfirmation(
  record: SettlementPostedRecord,
  group: GroupSummary,
): string {
  const names = new Map(group.members.map(({ id, name }) => [id, name]));
  return `Record ${names.get(record.debtorId)} paying ${names.get(record.creditorId)} ${formatMinorUnits(record.amount, record.minorUnitDigits, record.currency)} from the outstanding group balance?`;
}

function settlementReversalConfirmation(
  record: SettlementPostedRecord,
  group: GroupSummary,
): string {
  const names = new Map(group.members.map(({ id, name }) => [id, name]));
  const amount = formatMinorUnits(
    record.amount,
    record.minorUnitDigits,
    record.currency,
  );
  return `Reverse ${names.get(record.debtorId)} paying ${names.get(record.creditorId)} ${amount} in “${group.name}”? The original settlement stays in history.`;
}

function expenseConfirmation(
  record: ExpensePostedRecord,
  group: GroupSummary,
): string {
  const names = new Map(group.members.map(({ id, name }) => [id, name]));
  const ratioByMember = new Map(
    record.ratios?.map(({ memberId, weight }) => [memberId, weight]),
  );
  const shares = record.allocations
    .map(
      ({ memberId, amount }) =>
        `${names.get(memberId)}${record.allocationMethod === "ratio" ? ` (${ratioByMember.get(memberId)} parts)` : ""}: ${formatMinorUnits(amount, record.minorUnitDigits, record.currency)}`,
    )
    .join(", ");
  const splitLabel =
    record.allocationMethod === "ratio"
      ? "Ratio shares"
      : record.allocationMethod === "custom"
        ? "Custom shares"
        : "Equal shares";
  const payers = expensePayerContributions(record);
  const paidBy =
    payers.length === 1
      ? names.get(payers[0].memberId)
      : payers
          .map(
            ({ memberId, amount }) =>
              `${names.get(memberId)} ${formatMinorUnits(amount, record.minorUnitDigits, record.currency)}`,
          )
          .join(", ");
  return `Post “${record.description}” to “${group.name}” on ${record.date} for ${formatMinorUnits(record.total, record.minorUnitDigits, record.currency)}. Paid by ${paidBy}. ${splitLabel}: ${shares}.`;
}

function correctionConfirmation(
  original: ExpensePostedRecord,
  group: GroupSummary,
): string {
  const reversed = formatMinorUnits(
    original.total,
    original.minorUnitDigits,
    original.currency,
  );
  return `Correct “${original.description}” in “${group.name}”: reverse ${reversed}? The original stays in history.`;
}

function parsePendingImportId(input: Record<string, unknown>): string {
  if (
    typeof input.pendingImportId !== "string" ||
    !input.pendingImportId.trim()
  ) {
    throw new Error("Provide a pending share inbox ID.");
  }
  return input.pendingImportId;
}

function parseGroupBundleInput(input: Record<string, unknown>): string {
  if (typeof input.bundle !== "string" || !input.bundle.trim()) {
    throw new Error("Provide a group bundle to preview or import.");
  }
  return input.bundle;
}

function parseSplitwiseCsvInput(input: Record<string, unknown>): {
  csv: string;
  groupName?: string;
} {
  if (typeof input.csv !== "string" || !input.csv.trim()) {
    throw new Error("Provide a Splitwise CSV export.");
  }
  return {
    csv: input.csv,
    groupName:
      typeof input.groupName === "string" && input.groupName.trim()
        ? input.groupName.trim()
        : undefined,
  };
}

function parseGroupId(input: Record<string, unknown>): string {
  if (typeof input.groupId !== "string" || !input.groupId.trim()) {
    throw new Error("Provide a saved group ID.");
  }
  return input.groupId;
}

function parseMemberInput(input: Record<string, unknown>): {
  groupId: string;
  name: string;
} {
  if (typeof input.groupId !== "string" || typeof input.name !== "string") {
    throw new Error("Provide a saved group ID and a person's name.");
  }
  return { groupId: input.groupId, name: input.name };
}

function parseMemberStatusInput(input: Record<string, unknown>): {
  groupId: string;
  memberId: string;
  status: "active" | "archived";
} {
  if (
    typeof input.groupId !== "string" ||
    !input.groupId.trim() ||
    typeof input.memberId !== "string" ||
    !input.memberId.trim() ||
    (input.status !== "active" && input.status !== "archived")
  ) {
    throw new Error("Provide a group ID, member ID, and valid member status.");
  }
  return {
    groupId: input.groupId,
    memberId: input.memberId,
    status: input.status,
  };
}
