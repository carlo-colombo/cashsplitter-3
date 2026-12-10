import { useEffect, useRef, useState } from "preact/hooks";
import { exportGroupBundleCommand } from "../application/group-export";
import {
  confirmGroupImportCommand,
  type GroupImportPreview,
  previewGroupImportCommand,
} from "../application/group-import";
import { addMemberCommand, createGroupCommand } from "../application/groups";
import {
  type ModelContextRegistrar,
  registerWebMcpTools,
} from "../application/webmcp";
import type { ExpensePostedRecord } from "../domain/expenses";
import type { GroupSummary, RecordFactories } from "../domain/groups";
import type { UpdateToolActions } from "../pwa/update-actions";
import { serializeGroupBundle } from "../share/group-bundle";
import type { GroupRepository } from "../storage/groups";
import { ExpensePanel } from "./ExpensePanel";
import { UpdatePanel } from "./UpdatePanel";

export function App({
  repository,
  modelContext,
}: {
  repository: GroupRepository;
  modelContext?: ModelContextRegistrar;
}) {
  const [groups, setGroups] = useState<GroupSummary[]>([]);
  const [selectedGroupId, setSelectedGroupId] = useState<string | null>(null);
  const [expenseRecords, setExpenseRecords] = useState<ExpensePostedRecord[]>(
    [],
  );
  const [expenseGroupId, setExpenseGroupId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [saveError, setSaveError] = useState("");
  const [createErrors, setCreateErrors] = useState<string[]>([]);
  const [memberErrors, setMemberErrors] = useState<string[]>([]);
  const [importPreview, setImportPreview] = useState<{
    source: string;
    value: GroupImportPreview;
  } | null>(null);
  const [importError, setImportError] = useState("");
  const [importSaving, setImportSaving] = useState(false);
  const [compactWelcome, setCompactWelcome] = useState(false);
  const selectedGroup = groups.find((group) => group.id === selectedGroupId);
  const updateActions = useRef<UpdateToolActions | null>(null);

  useEffect(() => {
    let wasCompact = false;
    const updateWelcome = () => {
      const isCompact = window.scrollY > 32;
      if (isCompact !== wasCompact) {
        wasCompact = isCompact;
        setCompactWelcome(isCompact);
      }
    };
    updateWelcome();
    window.addEventListener("scroll", updateWelcome, { passive: true });
    return () => window.removeEventListener("scroll", updateWelcome);
  }, []);

  useEffect(() => {
    if (!selectedGroupId) {
      setExpenseRecords([]);
      setExpenseGroupId(null);
      return;
    }
    let cancelled = false;
    repository
      .listExpenses(selectedGroupId)
      .then((savedExpenses) => {
        if (!cancelled) {
          setExpenseRecords(savedExpenses);
          setExpenseGroupId(selectedGroupId);
        }
      })
      .catch((error: unknown) => {
        if (!cancelled) {
          setSaveError(errorMessage(error, "Could not load expenses."));
        }
      });
    return () => {
      cancelled = true;
    };
  }, [repository, selectedGroupId]);

  useEffect(() => {
    let cancelled = false;
    repository
      .listGroups()
      .then((savedGroups) => {
        if (!cancelled) {
          setGroups(savedGroups);
        }
      })
      .catch((error: unknown) => {
        if (!cancelled) {
          setLoadError(errorMessage(error, "Could not load saved groups."));
        }
      })
      .finally(() => {
        if (!cancelled) {
          setLoading(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [repository]);

  useEffect(() => {
    if (!modelContext) return;
    const controller = new AbortController();
    void registerWebMcpTools(
      modelContext,
      {
        repository,
        factories: newRecordFactories,
        confirm: (message) => window.confirm(message),
        navigateHome,
        updateActions: () => updateActions.current,
      },
      controller.signal,
    );
    return () => controller.abort();
  }, [repository, modelContext]);

  function navigateHome() {
    setSelectedGroupId(null);
    setSaveError("");
  }

  async function handleCreateGroup(
    event: SubmitEvent & { currentTarget: HTMLFormElement },
  ) {
    event.preventDefault();
    setSaveError("");
    const form = event.currentTarget;
    const formData = new FormData(form);
    try {
      const result = await createGroupCommand(
        repository,
        {
          name: String(formData.get("name") ?? ""),
          currency: String(formData.get("currency") ?? ""),
          memberNames: String(formData.get("members") ?? "").split(/\r?\n/),
        },
        newRecordFactories(),
      );
      if (!result.success) {
        setCreateErrors(result.errors);
        return;
      }
      if ("cancelled" in result) return;

      setCreateErrors([]);
      setGroups(await repository.listGroups());
      setSelectedGroupId(result.value);
      form.reset();
    } catch (error) {
      setSaveError(errorMessage(error, "Could not save this group."));
    }
  }

  async function handleExportGroup(mode: "download" | "share") {
    if (!selectedGroup) return;
    setSaveError("");
    try {
      const result = await exportGroupBundleCommand(
        repository,
        selectedGroup.id,
        new Date().toISOString(),
      );
      if (!result.success) {
        setSaveError(result.errors.join(" "));
        return;
      }
      if (
        !window.confirm(
          `This bundle contains private names and financial records for “${result.value.group.name}”. Continue to ${mode === "share" ? "share" : "save"} it?`,
        )
      ) {
        return;
      }
      const contents = serializeGroupBundle(result.value);
      if (mode === "share") {
        await shareBundle(contents, result.value.group.name);
      } else {
        downloadBundle(contents, result.value.group.name);
      }
    } catch (error) {
      setSaveError(
        mode === "share" &&
          error instanceof Error &&
          error.name === "AbortError"
          ? "Sharing was cancelled."
          : errorMessage(
              error,
              mode === "share"
                ? "Could not share this group bundle."
                : "Could not save this group bundle.",
            ),
      );
    }
  }

  async function handleImportFile(
    event: Event & { currentTarget: HTMLInputElement },
  ) {
    const input = event.currentTarget;
    const file = input.files?.[0];
    if (!file) return;

    setImportPreview(null);
    setImportError("");
    try {
      const source = await file.text();
      const result = await previewGroupImportCommand(repository, source);
      if (!result.success) {
        setImportError(result.errors.join(" "));
        return;
      }
      setImportPreview({ source, value: result.value });
    } catch (error) {
      setImportError(errorMessage(error, "Could not read the selected file."));
    } finally {
      input.value = "";
    }
  }

  async function handleConfirmGroupImport() {
    if (!importPreview || importSaving) return;
    setImportSaving(true);
    setImportError("");
    try {
      const result = await confirmGroupImportCommand(
        repository,
        importPreview.source,
      );
      if (!result.success) {
        setImportPreview(null);
        setImportError(result.errors.join(" "));
        return;
      }
      setGroups(await repository.listGroups());
      setSelectedGroupId(result.value.groupId);
      setImportPreview(null);
    } catch (error) {
      setImportPreview(null);
      setImportError(errorMessage(error, "Could not import this group."));
    } finally {
      setImportSaving(false);
    }
  }

  function handleCancelGroupImport() {
    setImportPreview(null);
    setImportError("");
  }

  async function handleAddMember(
    event: SubmitEvent & { currentTarget: HTMLFormElement },
  ) {
    event.preventDefault();
    if (!selectedGroup) {
      return;
    }

    setSaveError("");
    const form = event.currentTarget;
    const formData = new FormData(form);
    try {
      const result = await addMemberCommand(
        repository,
        selectedGroup.id,
        String(formData.get("name") ?? ""),
        newRecordFactories(),
      );
      if (!result.success) {
        setMemberErrors(result.errors);
        return;
      }
      if ("cancelled" in result) return;

      setMemberErrors([]);
      setGroups(await repository.listGroups());
      form.reset();
    } catch (error) {
      setSaveError(errorMessage(error, "Could not save this person."));
    }
  }

  return (
    <div class="app-shell">
      <header class="site-header">
        <button
          class="wordmark"
          type="button"
          aria-label="CashSplitter home"
          onClick={navigateHome}
        >
          CashSplitter
        </button>
      </header>
      <main class="main-content">
        <section
          class={`welcome${compactWelcome ? " welcome--compact" : ""}`}
          aria-labelledby="welcome-title"
        >
          <p class="eyebrow">PRIVATE · OFFLINE-FIRST</p>
          <h1 id="welcome-title">Shared expenses, clearly accounted for.</h1>
          <p class="welcome-copy">
            A private, offline-first ledger for trusted groups.
          </p>
        </section>

        <section
          class="workspace"
          aria-labelledby={selectedGroup ? "group-title" : "groups-title"}
        >
          {selectedGroup ? (
            <>
              <button
                class="secondary-button back-button"
                type="button"
                onClick={navigateHome}
              >
                Back to groups
              </button>
              <h2 id="group-title">{selectedGroup.name}</h2>
              <p class="group-currency">Currency: {selectedGroup.currency}</p>
              <section class="group-form" aria-labelledby="group-export-title">
                <h3 id="group-export-title">Save or share this group</h3>
                <p class="form-help">
                  The bundle contains private member names and financial
                  records.
                </p>
                <button
                  type="button"
                  onClick={() => void handleExportGroup("download")}
                >
                  Save / Download bundle
                </button>
                {supportsFileSharing() && (
                  <button
                    class="secondary-button"
                    type="button"
                    onClick={() => void handleExportGroup("share")}
                  >
                    Share bundle
                  </button>
                )}
              </section>
              <section aria-labelledby="people-title">
                <h3 id="people-title">People</h3>
                <ul class="member-list">
                  {selectedGroup.members.map((member) => (
                    <li key={member.id}>{member.name}</li>
                  ))}
                </ul>
                <form class="group-form" onSubmit={handleAddMember}>
                  <label for="new-member-name">Add a person</label>
                  <input
                    id="new-member-name"
                    name="name"
                    autoComplete="off"
                    required
                  />
                  <button type="submit">Add person</button>
                  <ValidationMessages messages={memberErrors} />
                </form>
              </section>
              <ExpensePanel
                key={selectedGroup.id}
                group={selectedGroup}
                expenses={
                  expenseGroupId === selectedGroup.id ? expenseRecords : []
                }
                repository={repository}
                onPosted={async () => {
                  const savedExpenses = await repository.listExpenses(
                    selectedGroup.id,
                  );
                  setExpenseRecords(savedExpenses);
                  setExpenseGroupId(selectedGroup.id);
                }}
              />
            </>
          ) : (
            <>
              <h2 id="groups-title">Your groups</h2>
              {loading && <p role="status">Loading saved groups…</p>}
              {loadError && (
                <p class="error-message" role="alert">
                  {loadError}
                </p>
              )}
              {saveError && (
                <p class="error-message" role="alert">
                  {saveError}
                </p>
              )}
              {!loading && groups.length === 0 && (
                <p class="empty-state">
                  No groups saved yet. Create one below.
                </p>
              )}
              {groups.length > 0 && (
                <ul class="group-list">
                  {groups.map((group) => (
                    <li key={group.id}>
                      <button
                        class="group-button"
                        type="button"
                        aria-label={`Open ${group.name}`}
                        onClick={() => {
                          setSelectedGroupId(group.id);
                          setSaveError("");
                        }}
                      >
                        <strong>{group.name}</strong>
                        <span>
                          {group.currency} · {group.members.length}{" "}
                          {group.members.length === 1 ? "person" : "people"}
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
              <form class="group-form" onSubmit={handleCreateGroup}>
                <h3>Create a group</h3>
                <label for="group-name">Group name</label>
                <input
                  id="group-name"
                  name="name"
                  autoComplete="off"
                  required
                />
                <label for="group-currency">Currency code (ISO 4217)</label>
                <input
                  id="group-currency"
                  name="currency"
                  type="text"
                  inputMode="text"
                  autoCapitalize="characters"
                  maxLength={3}
                  defaultValue="EUR"
                  required
                />
                <label for="group-members">People, one name per line</label>
                <textarea id="group-members" name="members" rows={4} required />
                <button type="submit">Create group</button>
                <ValidationMessages messages={createErrors} />
              </form>
            </>
          )}
          <section class="group-form" aria-labelledby="group-import-title">
            <h3 id="group-import-title">Import a group</h3>
            <p class="form-help">
              Choose a CashSplitter bundle. It is untrusted; review the preview
              before importing.
            </p>
            <label for="group-import-file">Group bundle file</label>
            <input
              id="group-import-file"
              type="file"
              accept="application/json,.json"
              onChange={handleImportFile}
            />
            {importError && (
              <p class="error-message" role="alert">
                {importError}
              </p>
            )}
            {importPreview && (
              <section
                class="share-preview"
                aria-labelledby="group-import-preview-title"
              >
                <h4 id="group-import-preview-title">Import preview</h4>
                <p>
                  {importPreview.value.groupName} ·{" "}
                  {importPreview.value.currency}
                </p>
                <p>
                  {importPreview.value.people.length} people ·{" "}
                  {importPreview.value.records.length} records
                </p>
                <strong>People</strong>
                <ul>
                  {importPreview.value.people.map((person) => (
                    <li key={person.id}>{person.name}</li>
                  ))}
                </ul>
                <strong>Records</strong>
                <ul>
                  {importPreview.value.records.map((record) => (
                    <li key={record.id}>{record.summary}</li>
                  ))}
                </ul>
                <p class="form-help">
                  Confirm only if you trust this group file. Importing writes
                  these records to this device.
                </p>
                <button
                  type="button"
                  disabled={importSaving}
                  onClick={() => void handleConfirmGroupImport()}
                >
                  {importSaving ? "Importing…" : "Confirm import"}
                </button>
                <button
                  class="secondary-button"
                  type="button"
                  disabled={importSaving}
                  onClick={handleCancelGroupImport}
                >
                  Cancel import
                </button>
              </section>
            )}
          </section>
          {selectedGroup && saveError && (
            <p class="error-message" role="alert">
              {saveError}
            </p>
          )}
        </section>
      </main>
      <footer class="site-footer">
        <UpdatePanel actionsRef={updateActions} />
        <p>No account or cloud sync.</p>
      </footer>
    </div>
  );
}

function ValidationMessages({ messages }: { messages: string[] }) {
  if (messages.length === 0) {
    return null;
  }

  return (
    <ul class="error-list" role="alert">
      {messages.map((message) => (
        <li key={message}>{message}</li>
      ))}
    </ul>
  );
}

function newRecordFactories(): RecordFactories {
  return {
    createId: () => crypto.randomUUID(),
    now: () => new Date().toISOString(),
  };
}

function supportsFileSharing(): boolean {
  if (
    typeof navigator.share !== "function" ||
    typeof navigator.canShare !== "function"
  ) {
    return false;
  }
  try {
    const file = new File([], "cashsplitter.json", {
      type: "application/json",
    });
    return navigator.canShare({ files: [file] });
  } catch {
    return false;
  }
}

function downloadBundle(contents: string, groupName: string): void {
  const file = new Blob([contents], { type: "application/json" });
  const url = URL.createObjectURL(file);
  const link = document.createElement("a");
  link.href = url;
  link.download = `cashsplitter-${fileNamePart(groupName)}.json`;
  document.body.append(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

async function shareBundle(contents: string, groupName: string): Promise<void> {
  if (
    typeof navigator.share !== "function" ||
    typeof navigator.canShare !== "function"
  ) {
    throw new Error("File sharing is not available in this browser.");
  }
  const file = new File(
    [contents],
    `cashsplitter-${fileNamePart(groupName)}.json`,
    {
      type: "application/json",
    },
  );
  if (!navigator.canShare({ files: [file] })) {
    throw new Error("This browser cannot share a group bundle file.");
  }
  await navigator.share({ files: [file], title: `${groupName} bundle` });
}

function fileNamePart(groupName: string): string {
  return (
    groupName
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "") || "group"
  );
}

function errorMessage(error: unknown, fallback: string): string {
  return error instanceof Error ? error.message : fallback;
}
