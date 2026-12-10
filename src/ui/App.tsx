import { useEffect, useRef, useState } from "preact/hooks";
import { addMemberCommand, createGroupCommand } from "../application/groups";
import {
  type ModelContextRegistrar,
  registerWebMcpTools,
} from "../application/webmcp";
import type { ExpensePostedRecord } from "../domain/expenses";
import type { GroupSummary, RecordFactories } from "../domain/groups";
import type { UpdateToolActions } from "../pwa/update-actions";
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

function errorMessage(error: unknown, fallback: string): string {
  return error instanceof Error ? error.message : fallback;
}
