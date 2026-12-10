import { useState } from "preact/hooks";
import { postSelectedEqualSplitCommand } from "../application/expenses";
import {
  type ExpensePostedRecord,
  formatMinorUnits,
  parseMinorUnits,
  projectExpenseBalances,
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
      ? splitEqual(parsedAmount.value, selectedBeneficiaryIds)
      : null;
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
      const result = await postSelectedEqualSplitCommand(
        repository,
        group.id,
        {
          description: String(formData.get("description") ?? ""),
          amount: String(formData.get("amount") ?? ""),
          date: String(formData.get("date") ?? ""),
          payerId: String(formData.get("payerId") ?? ""),
          beneficiaryIds: formData.getAll("beneficiaryIds").map(String),
        },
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
    } catch (error) {
      setSaveError(errorMessage(error, "Could not save this expense."));
    } finally {
      setSaving(false);
    }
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
          <section
            class="share-preview"
            aria-labelledby="share-preview-title"
            aria-live="polite"
          >
            <h4 id="share-preview-title">Equal-share preview</h4>
            {preview?.success ? (
              <ul>
                {preview.value.map((share) => (
                  <li key={share.memberId}>
                    {names.get(share.memberId)}:{" "}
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
