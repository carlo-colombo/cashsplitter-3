import { useState } from "preact/hooks";
import { postSettlementCommand } from "../application/settlements";
import {
  formatMinorUnits,
  type LedgerRecord,
  projectExpenseBalances,
} from "../domain/expenses";
import type { GroupSummary, RecordFactories } from "../domain/groups";
import type { GroupRepository } from "../storage/groups";

export function SettlementPanel({
  group,
  ledgerRecords,
  repository,
  onPosted,
}: {
  group: GroupSummary;
  ledgerRecords: readonly LedgerRecord[];
  repository: GroupRepository;
  onPosted: () => Promise<void>;
}) {
  const [debtorId, setDebtorId] = useState("");
  const [creditorId, setCreditorId] = useState("");
  const [settlementDraft, setSettlementDraft] = useState<{
    key: string;
    value: string;
  } | null>(null);
  const [settlementErrors, setSettlementErrors] = useState<string[]>([]);
  const [settlementSaveError, setSettlementSaveError] = useState("");
  const [settlementSaving, setSettlementSaving] = useState(false);
  const names = new Map(group.members.map(({ id, name }) => [id, name]));
  const balances = projectExpenseBalances(
    ledgerRecords,
    group.id,
    group.members,
  );
  const owingDebtors = balances.success
    ? balances.value.filter(({ balance }) => balance < 0)
    : [];
  const selectedDebtorId = owingDebtors.some(
    ({ memberId }) => memberId === debtorId,
  )
    ? debtorId
    : (owingDebtors[0]?.memberId ?? "");
  const eligibleCreditors = balances.success
    ? group.members.filter(
        ({ id }) =>
          id !== selectedDebtorId &&
          balances.value.some(
            ({ memberId, balance }) => memberId === id && balance > 0,
          ),
      )
    : [];
  const selectedCreditorId = eligibleCreditors.some(
    ({ id }) => id === creditorId,
  )
    ? creditorId
    : (eligibleCreditors[0]?.id ?? "");
  const debtorBalance = balances.success
    ? (balances.value.find(({ memberId }) => memberId === selectedDebtorId)
        ?.balance ?? 0)
    : 0;
  const creditorBalance = balances.success
    ? (balances.value.find(({ memberId }) => memberId === selectedCreditorId)
        ?.balance ?? 0)
    : 0;
  const suggestedSettlementAmount =
    debtorBalance < 0 && creditorBalance > 0
      ? toAmountInput(
          Math.min(-debtorBalance, creditorBalance),
          group.minorUnitDigits,
        )
      : "";
  const settlementSelectionKey = `${selectedDebtorId}:${selectedCreditorId}`;
  const settlementAmount =
    settlementDraft?.key === settlementSelectionKey
      ? settlementDraft.value
      : suggestedSettlementAmount;

  async function handleSettlementSubmit(
    event: SubmitEvent & { currentTarget: HTMLFormElement },
  ) {
    event.preventDefault();
    setSettlementErrors([]);
    setSettlementSaveError("");
    const formData = new FormData(event.currentTarget);
    setSettlementSaving(true);
    try {
      const result = await postSettlementCommand(
        repository,
        group.id,
        {
          debtorId: String(formData.get("debtorId") ?? ""),
          creditorId: String(formData.get("creditorId") ?? ""),
          amount: String(formData.get("settlementAmount") ?? ""),
        },
        newRecordFactories(),
      );
      if (!result.success) {
        setSettlementErrors(result.errors);
        return;
      }
      if ("cancelled" in result) return;
      await onPosted();
      setSettlementDraft(null);
    } catch (error) {
      setSettlementSaveError(
        errorMessage(error, "Could not save this settlement."),
      );
    } finally {
      setSettlementSaving(false);
    }
  }

  return (
    <section aria-labelledby="settlement-title">
      <h3 id="settlement-title">Record a settlement</h3>
      {owingDebtors.length === 0 ? (
        <p class="empty-state">No outstanding balances to settle.</p>
      ) : (
        <form class="group-form" onSubmit={handleSettlementSubmit}>
          <label for="settlement-debtor">Debtor</label>
          <select
            id="settlement-debtor"
            name="debtorId"
            value={selectedDebtorId}
            required
            onChange={(event) => setDebtorId(event.currentTarget.value)}
          >
            {owingDebtors.map(({ memberId, balance }) => (
              <option key={memberId} value={memberId}>
                {names.get(memberId)} owes{" "}
                {formatMinorUnits(
                  -balance,
                  group.minorUnitDigits,
                  group.currency,
                )}
              </option>
            ))}
          </select>
          <label for="settlement-creditor">Creditor</label>
          <select
            id="settlement-creditor"
            name="creditorId"
            value={selectedCreditorId}
            required
            onChange={(event) => setCreditorId(event.currentTarget.value)}
          >
            {eligibleCreditors.map((member) => (
              <option key={member.id} value={member.id}>
                {member.name}
              </option>
            ))}
          </select>
          <label for="settlement-amount">
            Settlement amount ({group.currency})
          </label>
          <input
            id="settlement-amount"
            name="settlementAmount"
            type="text"
            inputMode="decimal"
            autoComplete="off"
            maxLength={24}
            value={settlementAmount}
            required
            onInput={(event) =>
              setSettlementDraft({
                key: settlementSelectionKey,
                value: event.currentTarget.value,
              })
            }
          />
          <p class="form-help">
            Enter an amount with up to {group.minorUnitDigits} decimal places.
          </p>
          <button
            type="submit"
            disabled={settlementSaving || eligibleCreditors.length === 0}
          >
            {settlementSaving ? "Saving…" : "Post settlement"}
          </button>
          <ValidationMessages messages={settlementErrors} />
          {settlementSaveError && (
            <p class="error-message" role="alert">
              {settlementSaveError}
            </p>
          )}
        </form>
      )}
    </section>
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

function toAmountInput(minor: number, digits: number): string {
  const sign = minor < 0 ? "-" : "";
  const absolute = Math.abs(minor);
  const divisor = 10 ** digits;
  const whole = Math.floor(absolute / divisor);
  if (digits === 0) return `${sign}${whole}`;
  const fraction = String(absolute % divisor).padStart(digits, "0");
  return `${sign}${whole}.${fraction}`;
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
