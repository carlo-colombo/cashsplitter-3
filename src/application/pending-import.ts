import type { Validation } from "../domain/groups";
import type { ShareInbox } from "../pwa/share-inbox";
import type { GroupRepository } from "../storage/groups";
import type { GroupBundlePreview } from "./group-import";
import { previewGroupBundleCommand } from "./group-import";
import {
  previewSplitwiseImportCommand,
  type SplitwiseImportPreview,
} from "./splitwise-import";

export type PendingSharePreview =
  | { kind: "bundle"; source: string; preview: GroupBundlePreview }
  | { kind: "splitwise"; source: string; preview: SplitwiseImportPreview };

export async function previewPendingShareCommand(
  repository: GroupRepository,
  shareInbox: ShareInbox,
  pendingImportId: string,
): Promise<Validation<PendingSharePreview>> {
  try {
    const pending = await shareInbox.get(pendingImportId);
    if (!pending) return invalid("This shared file is no longer available.");
    if (pending.files.length !== 1) {
      return invalid("Share one file at a time.");
    }

    const file = pending.files[0];
    const source = await file.blob.text();
    if (isSplitwiseCsv(file)) {
      const result = await previewSplitwiseImportCommand(repository, source);
      return result.success
        ? {
            success: true,
            value: { kind: "splitwise", source, preview: result.value },
          }
        : result;
    }

    const result = await previewGroupBundleCommand(repository, source);
    return result.success
      ? {
          success: true,
          value: { kind: "bundle", source, preview: result.value },
        }
      : result;
  } catch (error) {
    return invalid(
      error instanceof Error
        ? error.message
        : "Could not read the shared file.",
    );
  }
}

export async function previewPendingImportCommand(
  repository: GroupRepository,
  shareInbox: ShareInbox,
  pendingImportId: string,
): Promise<Validation<{ source: string; preview: GroupBundlePreview }>> {
  const result = await previewPendingShareCommand(
    repository,
    shareInbox,
    pendingImportId,
  );
  if (!result.success) return result;
  if (result.value.kind !== "bundle") {
    return invalid(
      "This shared file is a Splitwise CSV, not a CashSplitter bundle.",
    );
  }
  return {
    success: true,
    value: { source: result.value.source, preview: result.value.preview },
  };
}

export function isSplitwiseCsv(file: { name: string; type: string }): boolean {
  return file.type === "text/csv" || file.name.toLowerCase().endsWith(".csv");
}

function invalid(message: string): Validation<never> {
  return { success: false, errors: [message] };
}
