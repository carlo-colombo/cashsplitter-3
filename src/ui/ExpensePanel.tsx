import { useState } from "preact/hooks";
import {
  postRatioSplitCommand,
  postSelectedEqualSplitCommand,
} from "../application/expenses";
import {
  type ExpensePostedRecord,
  formatMinorUnits,
  parseMinorUnits,
  projectExpenseBalances,
  splitByRatio,
  splitEqual,
} from "../domain/expenses";
import type { GroupSummary, RecordFactories } from "../domain/groups";
import type { GroupRepository } from "../storage/groups";

export function ExpensePanel({
  group,
  expenses,
  repository,
  onPosted,
}: {
  group: GroupSummary;
  expenses: readonly ExpensePostedRecord[];
  repository: GroupRepository;
  onPosted: () => Promise<void>;
}) {
  const [amount, setAmount] = useState("");
  const [beneficiaryIds, setBeneficiaryIds] = useState<string[] | null>(null);
  const [splitMethod, setSplitMethod] = useState<"equal" | "ratio">("equal");
  const [ratioWeights, setRatioWeights] = useState<Record<string, string>>({});
  const [errors, setErrors] = useState<string[]>([]);
  const [saveError, setSaveError] = useState("");
  const [saving, setSaving] = useState(false);
  const names = new Map(group.members.map(({ id, name }) => [id, name]));
  const parsedAmount = amount.trim()
    ? parseMinorUnits(amount, group.minorUnitDigits)
    : null;
  const selectedBeneficiaryIds =
    beneficiaryIds ?? group.members.map(({ id }) => id);
  const preview =
    parsedAmount?.success === true
      ? splitMethod === "ratio"
        ? splitByRatio(
            parsedAmount.value,
            selectedBeneficiaryIds.map((memberId) => ({
              memberId,
              weight: Number(ratioWeights[memberId] ?? "1"),
            })),
          )
        : splitEqual(parsedAmount.value, selectedBeneficiaryIds)
      : null;
  const ratioByMember = new Map(
    selectedBeneficiaryIds.map((memberId) => [
      memberId,
      ratioWeights[memberId] ?? "1",
    ]),
  );
  const balances = projectExpenseBalances(expenses, group.id, group.members);

  async function handleSubmit(
    event: SubmitEvent & { currentTarget: HTMLFormElement },
  ) {
    event.preventDefault();
    setErrors([]);
    setSaveError("");
    const form = event.currentTarget;
    const formData = new FormData(form);
    setSaving(true);
    try {
      const expense = {
        description: String(formData.get("description") ?? ""),
        amount: String(formData.get("amount") ?? ""),
        date: String(formData.get("date") ?? ""),
        payerId: String(formData.get("payerId") ?? ""),
      };
      const selectedIds = formData.getAll("beneficiaryIds").map(String);
      const result =
        splitMethod === "ratio"
          ? await postRatioSplitCommand(
              repository,
              group.id,
              {
                ...expense,
                ratios: selectedIds.map((memberId) => ({
                  memberId,
                  weight: Number(formData.get(`ratioWeight-${memberId}`)),
                })),
              },
              newRecordFactories(),
            )
          : await postSelectedEqualSplitCommand(
              repository,
              group.id,
              { ...expense, beneficiaryIds: selectedIds },
              newRecordFactories(),
            );
      if (!result.success) {
        setErrors(result.errors);
        return;
      }
      if ("cancelled" in result) return;
      await onPosted();
      form.reset();
      setAmount("");
      setBeneficiaryIds(null);
      setSplitMethod("equal");
      setRatioWeights({});
    } catch (error) {
      setSaveError(errorMessage(error, "Could not save this expense."));
    } finally {
      setSaving(false);
    }
  }

  function updateRatioWeight(memberId: string, weight: string) {
    setRatioWeights((current) => ({ ...current, [memberId]: weight }));
  }

  function toggleBeneficiary(memberId: string, checked: boolean) {
    setBeneficiaryIds((current) => {
      const selected = current ?? group.members.map(({ id }) => id);
      if (checked) {
        return selected.includes(memberId) ? selected : [...selected, memberId];
      }
      return selected.filter((selectedId) => selectedId !== memberId);
    });
  }

  const sortedExpenses = [...expenses].sort(
    (left, right) =>
      (left.date < right.date ? 1 : left.date > right.date ? -1 : 0) ||
      (left.id < right.id ? -1 : left.id > right.id ? 1 : 0),
  );

  return (
    <>
      <section aria-labelledby="expense-entry-title">
        <h3 id="expense-entry-title">Add an expense</h3>
        <form class="group-form expense-form" onSubmit={handleSubmit}>
          <label for="expense-description">Description</label>
          <input
            id="expense-description"
            name="description"
            autoComplete="off"
            required
          />
          <label for="expense-date">Date</label>
          <input
            id="expense-date"
            name="date"
            type="date"
            defaultValue={today()}
            required
          />
          <label for="expense-amount">Amount ({group.currency})</label>
          <input
            id="expense-amount"
            name="amount"
            type="text"
            inputMode="decimal"
            autoComplete="off"
            maxLength={24}
            aria-describedby="expense-amount-help"
            required
            onInput={(event) => setAmount(event.currentTarget.value)}
          />
          <p id="expense-amount-help" class="form-help">
            Enter an amount with up to {group.minorUnitDigits} decimal places.
          </p>
          <label for="expense-split-method">Split method</label>
          <select
            id="expense-split-method"
            value={splitMethod}
            onChange={(event) =>
              setSplitMethod(event.currentTarget.value as "equal" | "ratio")
            }
          >
            <option value="equal">Equal shares</option>
            <option value="ratio">Ratio shares</option>
          </select>
          <label for="expense-payer">Paid by</label>
          <select
            id="expense-payer"
            name="payerId"
            defaultValue={group.members[0]?.id}
            required
          >
            {group.members.map((member) => (
              <option key={member.id} value={member.id}>
                {member.name}
              </option>
            ))}
          </select>
          <fieldset class="beneficiary-options">
            <legend>People sharing this expense</legend>
            {group.members.map((member) => (
              <label key={member.id}>
                <input
                  type="checkbox"
                  name="beneficiaryIds"
                  value={member.id}
                  checked={selectedBeneficiaryIds.includes(member.id)}
                  onChange={(event) =>
                    toggleBeneficiary(member.id, event.currentTarget.checked)
                  }
                />
                {member.name}
              </label>
            ))}
          </fieldset>
          {splitMethod === "ratio" && (
            <fieldset class="ratio-options">
              <legend>Ratio per person</legend>
              <p id="ratio-weight-help" class="form-help">
                Enter a positive whole number for each selected person, such as
                2, 1, 1.
              </p>
              {selectedBeneficiaryIds.map((memberId) => (
                <label key={memberId} for={`ratio-weight-${memberId}`}>
                  {names.get(memberId)} ratio parts
                  <input
                    id={`ratio-weight-${memberId}`}
                    name={`ratioWeight-${memberId}`}
                    type="number"
                    inputMode="numeric"
                    min="1"
                    step="1"
                    value={ratioWeights[memberId] ?? "1"}
                    aria-describedby="ratio-weight-help"
                    required
                    onInput={(event) =>
                      updateRatioWeight(memberId, event.currentTarget.value)
                    }
                  />
                </label>
              ))}
            </fieldset>
          )}
          <section
            class="share-preview"
            aria-labelledby="share-preview-title"
            aria-live="polite"
          >
            <h4 id="share-preview-title">
              {splitMethod === "ratio"
                ? "Ratio-share preview"
                : "Equal-share preview"}
            </h4>
            {preview?.success ? (
              <ul>
                {preview.value.map((share) => (
                  <li key={share.memberId}>
                    {names.get(share.memberId)}
                    {splitMethod === "ratio"
                      ? ` (${ratioByMember.get(share.memberId)} parts)`
                      : ""}
                    :{" "}
                    {formatMinorUnits(
                      share.amount,
                      group.minorUnitDigits,
                      group.currency,
                    )}
                  </li>
                ))}
              </ul>
            ) : (
              <p>
                {parsedAmount && !parsedAmount.success
                  ? parsedAmount.errors[0]
                  : preview && !preview.success
                    ? preview.errors[0]
                    : selectedBeneficiaryIds.length === 0
                      ? "Select at least one person to preview shares."
                      : "Enter an amount to preview each person's share."}
              </p>
            )}
          </section>
          <button type="submit" disabled={saving}>
            {saving ? "Saving…" : "Post expense"}
          </button>
          <ValidationMessages messages={errors} />
          {saveError && (
            <p class="error-message" role="alert">
              {saveError}
            </p>
          )}
        </form>
      </section>

      <section aria-labelledby="balances-title">
        <h3 id="balances-title">Balances</h3>
        {balances.success ? (
          <ul class="balance-list">
            {balances.value.map(({ memberId, balance }) => (
              <li key={memberId}>
                {balance > 0
                  ? `${names.get(memberId)} is owed ${formatMinorUnits(balance, group.minorUnitDigits, group.currency)}`
                  : balance < 0
                    ? `${names.get(memberId)} owes ${formatMinorUnits(-balance, group.minorUnitDigits, group.currency)}`
                    : `${names.get(memberId)} is settled`}
              </li>
            ))}
          </ul>
        ) : (
          <ValidationMessages messages={balances.errors} />
        )}
      </section>

      <section aria-labelledby="expense-history-title">
        <h3 id="expense-history-title">Expense history</h3>
        {sortedExpenses.length === 0 ? (
          <p class="empty-state">No expenses recorded yet.</p>
        ) : (
          <ul class="expense-history">
            {sortedExpenses.map((expense) => (
              <li key={expense.id}>
                <strong>{expense.description}</strong>
                <span>
                  {formatMinorUnits(
                    expense.total,
                    expense.minorUnitDigits,
                    expense.currency,
                  )}{" "}
                  · {expense.date} · Paid by {names.get(expense.payer.memberId)}
                </span>
                <span>
                  Shares:{" "}
                  {expense.allocations
                    .map(
                      ({ memberId, amount: share }) =>
                        `${names.get(memberId)} ${formatMinorUnits(share, expense.minorUnitDigits, expense.currency)}`,
                    )
                    .join(", ")}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </>
  );
}

function ValidationMessages({ messages }: { messages: string[] }) {
  if (messages.length === 0) return null;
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

function today(): string {
  const date = new Date();
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

function errorMessage(error: unknown, fallback: string): string {
  return error instanceof Error ? error.message : fallback;
}
