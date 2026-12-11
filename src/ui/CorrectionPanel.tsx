import { useState } from "preact/hooks";
import { postExpenseCorrectionCommand } from "../application/expenses";
import {
  type ExpensePostedRecord,
  formatMinorUnits,
  type LedgerRecord,
} from "../domain/expenses";
import type { GroupSummary, RecordFactories } from "../domain/groups";
import type { GroupRepository } from "../storage/groups";
import { ConfirmPanel } from "./ConfirmPanel";

export function CorrectionPanel({
  group,
  expenseId,
  ledgerRecords,
  repository,
  onCorrected,
  onCancel,
}: {
  group: GroupSummary;
  expenseId: string;
  ledgerRecords: readonly LedgerRecord[];
  repository: GroupRepository;
  onCorrected: () => Promise<void>;
  onCancel: () => void;
}) {
  const [errors, setErrors] = useState<string[]>([]);
  const [saveError, setSaveError] = useState("");
  const [saving, setSaving] = useState(false);
  const expense = ledgerRecords.find(
    (record): record is ExpensePostedRecord =>
      record.type === "expense-posted" &&
      record.id === expenseId &&
      record.groupId === group.id,
  );
  const alreadyCorrected = ledgerRecords.some(
    (record) =>
      record.type === "expense-corrected" &&
      record.reversesExpenseId === expenseId,
  );
  const isReplacement = ledgerRecords.some(
    (record) =>
      record.type === "expense-corrected" &&
      record.replacementExpenseId === expenseId,
  );
  const problem = !expense
    ? "That expense is not available in this group."
    : alreadyCorrected
      ? "This expense is already corrected."
      : isReplacement
        ? "This entry was created as a replacement and cannot be corrected."
        : "";

  async function confirmCorrection() {
    if (!expense) return;
    setErrors([]);
    setSaveError("");
    setSaving(true);
    try {
      const result = await postExpenseCorrectionCommand(
        repository,
        group.id,
        { expenseId: expense.id },
        newRecordFactories(),
      );
      if (!result.success) {
        setErrors(result.errors);
        return;
      }
      if ("cancelled" in result) return;
      await onCorrected();
    } catch (error) {
      setSaveError(errorMessage(error, "Could not save this correction."));
    } finally {
      setSaving(false);
    }
  }

  if (problem) {
    return (
      <p class="error-message" role="alert">
        {problem}
      </p>
    );
  }
  if (!expense) return null;

  return (
    <section aria-labelledby="correction-expense-title">
      <h3 id="correction-expense-title">Expense to correct</h3>
      <p>
        <strong>{expense.description}</strong> ·{" "}
        {formatMinorUnits(
          expense.total,
          expense.minorUnitDigits,
          expense.currency,
        )}{" "}
        · {expense.date}
      </p>
      <p class="form-help">
        Corrections append an exact reversal of every allocation; the original
        expense stays in history.
      </p>
      <ConfirmPanel
        titleId="correction-confirm-title"
        title="Confirm correction"
        confirmLabel="Confirm correction"
        busy={saving}
        onConfirm={() => void confirmCorrection()}
        onCancel={onCancel}
      >
        <p>
          Reverse{" "}
          {formatMinorUnits(
            expense.total,
            expense.minorUnitDigits,
            expense.currency,
          )}{" "}
          of “{expense.description}”. The original stays in history.
        </p>
      </ConfirmPanel>
      {errors.length > 0 && (
        <ul class="error-list" role="alert">
          {errors.map((message) => (
            <li key={message}>{message}</li>
          ))}
        </ul>
      )}
      {saveError && (
        <p class="error-message" role="alert">
          {saveError}
        </p>
      )}
    </section>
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
