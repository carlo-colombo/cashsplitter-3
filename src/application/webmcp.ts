import type { GroupInput, RecordFactories } from "../domain/groups";
import type {
  UpdateCheckResult,
  UpdateToolActions,
} from "../pwa/update-actions";
import type { GroupRepository } from "../storage/groups";
import { addMemberCommand, createGroupCommand } from "./groups";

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
    annotations: { readOnlyHint: true },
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
    annotations: { consequentialHint: true, untrustedContentHint: true },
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
    annotations: { consequentialHint: true, untrustedContentHint: true },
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

function parseMemberInput(input: Record<string, unknown>): {
  groupId: string;
  name: string;
} {
  if (typeof input.groupId !== "string" || typeof input.name !== "string") {
    throw new Error("Provide a saved group ID and a person's name.");
  }
  return { groupId: input.groupId, name: input.name };
}
