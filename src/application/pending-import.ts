import type { Validation } from "../domain/groups";
import type { ShareInbox } from "../pwa/share-inbox";
import type { GroupRepository } from "../storage/groups";
import type { GroupBundlePreview } from "./group-import";
import { previewGroupBundleCommand } from "./group-import";

export async function previewPendingImportCommand(
  repository: GroupRepository,
  shareInbox: ShareInbox,
  pendingImportId: string,
): Promise<Validation<{ source: string; preview: GroupBundlePreview }>> {
  try {
    const pending = await shareInbox.get(pendingImportId);
    if (!pending) return invalid("This shared bundle is no longer available.");
    if (pending.files.length !== 1) {
      return invalid("Share one CashSplitter bundle at a time.");
    }

    const source = await pending.files[0].blob.text();
    const result = await previewGroupBundleCommand(repository, source);
    return result.success
      ? { success: true, value: { source, preview: result.value } }
      : result;
  } catch (error) {
    return invalid(
      error instanceof Error
        ? error.message
        : "Could not read the shared bundle.",
    );
  }
}

function invalid(message: string): Validation<never> {
  return { success: false, errors: [message] };
}
