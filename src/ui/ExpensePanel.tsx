import { Fragment } from "preact";
import { useState } from "preact/hooks";
import {
  postCustomSplitCommand,
  postMultiPayerExpenseCommand,
  postRatioSplitCommand,
  postSelectedEqualSplitCommand,
} from "../application/expenses";
import { postSettlementReversalCommand } from "../application/settlements";
import {
  type ExpenseAllocation,
  type ExpenseCorrectionRecord,
  type ExpensePostedRecord,
  expensePayerContributions,
  formatMinorUnits,
  type LedgerRecord,
  parseMinorUnits,
  type SettlementPostedRecord,
  type SettlementReversedRecord,
  splitByRatio,
  splitCustom,
  splitEqual,
} from "../domain/expenses";
import type {
  GroupSummary,
  RecordFactories,
  Validation,
} from "../domain/groups";
import type { GroupRepository } from "../storage/groups";
import { avatarDataUri } from "./avatars";
import { ConfirmPanel } from "./ConfirmPanel";

export function ExpensePanel({
  group,
  ledgerRecords,
  repository,
  onPosted,
  onCorrect,
}: {
  group: GroupSummary;
  ledgerRecords: readonly LedgerRecord[];
  repository: GroupRepository;
  onPosted: () => Promise<void>;
  onCorrect: (expenseId: string) => void;
}) {
  const [amount, setAmount] = useState("");
  const [splitPayment, setSplitPayment] = useState(false);
  const [payerAmounts, setPayerAmounts] = useState<Record<string, string>>({});
  const [beneficiaryIds, setBeneficiaryIds] = useState<string[] | null>(null);
  const [splitMethod, setSplitMethod] = useState<"equal" | "ratio" | "custom">(
    "equal",
  );
  const [ratioWeights, setRatioWeights] = useState<Record<string, string>>({});
  const [customAmounts, setCustomAmounts] = useState<Record<string, string>>(
    {},
  );
  const [errors, setErrors] = useState<string[]>([]);
  const [saveError, setSaveError] = useState("");
  const [saving, setSaving] = useState(false);
  const [reversalTarget, setReversalTarget] =
    useState<SettlementPostedRecord | null>(null);
  const [reversalErrors, setReversalErrors] = useState<string[]>([]);
  const [reversalSaving, setReversalSaving] = useState(false);
  const names = new Map(group.members.map(({ id, name }) => [id, name]));
  const activeMembers = group.members.filter(({ archived }) => !archived);
  const parsedAmount = amount.trim()
    ? parseMinorUnits(amount, group.minorUnitDigits)
    : null;
  const selectedBeneficiaryIds =
    beneficiaryIds ?? activeMembers.map(({ id }) => id);
  const customAllocations = customAllocationsFor(
    selectedBeneficiaryIds,
    customAmounts,
    group.minorUnitDigits,
  );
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
        : splitMethod === "custom"
          ? customAllocations.success
            ? splitCustom(parsedAmount.value, customAllocations.value)
            : customAllocations
          : splitEqual(parsedAmount.value, selectedBeneficiaryIds)
      : null;
  const ratioByMember = new Map(
    selectedBeneficiaryIds.map((memberId) => [
      memberId,
      ratioWeights[memberId] ?? "1",
    ]),
  );
  const corrections = ledgerRecords.filter(
    (record): record is ExpenseCorrectionRecord =>
      record.type === "expense-corrected",
  );

  async function confirmSettlementReversal() {
    if (!reversalTarget) return;
    setReversalErrors([]);
    setReversalSaving(true);
    try {
      const result = await postSettlementReversalCommand(
        repository,
        group.id,
        { settlementId: reversalTarget.id },
        newRecordFactories(),
      );
      if (!result.success) {
        setReversalErrors(result.errors);
        return;
      }
      if ("cancelled" in result) return;
      setReversalTarget(null);
      await onPosted();
    } catch (error) {
      setReversalErrors([
        errorMessage(error, "Could not save this settlement reversal."),
      ]);
    } finally {
      setReversalSaving(false);
    }
  }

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
      };
      const selectedIds = formData.getAll("beneficiaryIds").map(String);
      const customAllocations = selectedIds.map((memberId) => {
        const parsed = parseMinorUnits(
          String(formData.get(`customAmount-${memberId}`) ?? ""),
          group.minorUnitDigits,
        );
        return {
          memberId,
          amount: parsed.success ? parsed.value : Number.NaN,
        };
      });
      const ratioShares = selectedIds.map((memberId) => ({
        memberId,
        weight: Number(formData.get(`ratioWeight-${memberId}`)),
      }));
      const payers = activeMembers.flatMap(({ id }) => {
        const entered = String(formData.get(`payerAmount-${id}`) ?? "").trim();
        if (!entered) return [];
        const parsed = parseMinorUnits(entered, group.minorUnitDigits);
        return [
          { memberId: id, amount: parsed.success ? parsed.value : Number.NaN },
        ];
      });
      const result = splitPayment
        ? await postMultiPayerExpenseCommand(
            repository,
            group.id,
            {
              ...expense,
              payers,
              splitMethod:
                splitMethod === "equal" ? "selected-equal" : splitMethod,
              ...(splitMethod === "equal"
                ? { beneficiaryIds: selectedIds }
                : splitMethod === "ratio"
                  ? { ratios: ratioShares }
                  : { allocations: customAllocations }),
            },
            newRecordFactories(),
          )
        : splitMethod === "custom"
          ? await postCustomSplitCommand(
              repository,
              group.id,
              {
                ...expense,
                payerId: String(formData.get("payerId") ?? ""),
                allocations: customAllocations,
              },
              newRecordFactories(),
            )
          : splitMethod === "ratio"
            ? await postRatioSplitCommand(
                repository,
                group.id,
                {
                  ...expense,
                  payerId: String(formData.get("payerId") ?? ""),
                  ratios: ratioShares,
                },
                newRecordFactories(),
              )
            : await postSelectedEqualSplitCommand(
                repository,
                group.id,
                {
                  ...expense,
                  payerId: String(formData.get("payerId") ?? ""),
                  beneficiaryIds: selectedIds,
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
      setSplitPayment(false);
      setPayerAmounts({});
      setBeneficiaryIds(null);
      setSplitMethod("equal");
      setRatioWeights({});
      setCustomAmounts({});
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
      const selected = current ?? activeMembers.map(({ id }) => id);
      if (checked) {
        return selected.includes(memberId) ? selected : [...selected, memberId];
      }
      return selected.filter((selectedId) => selectedId !== memberId);
    });
  }

  const sortedRecords = [...ledgerRecords].sort(
    (left, right) =>
      right.recordedAt.localeCompare(left.recordedAt) ||
      (left.id < right.id ? -1 : left.id > right.id ? 1 : 0),
  );
  const correctionByExpenseId = new Map(
    corrections.map((correction) => [correction.reversesExpenseId, correction]),
  );
  const replacementExpenseIds = new Set(
    corrections.flatMap(({ replacementExpenseId }) =>
      replacementExpenseId ? [replacementExpenseId] : [],
    ),
  );
  const expenseById = new Map(
    ledgerRecords
      .filter(
        (record): record is ExpensePostedRecord =>
          record.type === "expense-posted",
      )
      .map((expense) => [expense.id, expense]),
  );
  const settlementById = new Map(
    ledgerRecords
      .filter(
        (record): record is SettlementPostedRecord =>
          record.type === "settlement-posted",
      )
      .map((settlement) => [settlement.id, settlement]),
  );
  const reversedSettlementIds = new Set(
    ledgerRecords
      .filter(
        (record): record is SettlementReversedRecord =>
          record.type === "settlement-reversed",
      )
      .map(({ reversesSettlementId }) => reversesSettlementId),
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
              setSplitMethod(
                event.currentTarget.value as "equal" | "ratio" | "custom",
              )
            }
          >
            <option value="equal">Equal shares</option>
            <option value="ratio">Ratio shares</option>
            <option value="custom">Custom amounts</option>
          </select>
          <label class="checkbox-label">
            <input
              type="checkbox"
              checked={splitPayment}
              onChange={(event) => setSplitPayment(event.currentTarget.checked)}
            />
            Split payment between people
          </label>
          {splitPayment ? (
            <fieldset class="allocation-options">
              <legend>Who paid and how much ({group.currency})</legend>
              <p id="payer-amount-help" class="form-help">
                Enter a positive amount for each person who paid with up to{" "}
                {group.minorUnitDigits} decimal places. Payments must total the
                expense amount exactly.
              </p>
              {activeMembers.map((member) => (
                <label key={member.id} for={`payer-amount-${member.id}`}>
                  {member.name} paid ({group.currency})
                  <input
                    id={`payer-amount-${member.id}`}
                    name={`payerAmount-${member.id}`}
                    type="text"
                    inputMode="decimal"
                    autoComplete="off"
                    maxLength={24}
                    aria-describedby="payer-amount-help"
                    value={payerAmounts[member.id] ?? ""}
                    onInput={(event) =>
                      setPayerAmounts((current) => ({
                        ...current,
                        [member.id]: event.currentTarget.value,
                      }))
                    }
                  />
                </label>
              ))}
            </fieldset>
          ) : (
            <>
              <label for="expense-payer">Paid by</label>
              <select
                id="expense-payer"
                name="payerId"
                defaultValue={activeMembers[0]?.id}
                required
              >
                {activeMembers.map((member) => (
                  <option key={member.id} value={member.id}>
                    {member.name}
                  </option>
                ))}
              </select>
            </>
          )}
          <fieldset class="beneficiary-options">
            <legend>People sharing this expense</legend>
            {activeMembers.map((member) => (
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
          {splitMethod === "custom" && (
            <fieldset class="allocation-options">
              <legend>Exact amount per person ({group.currency})</legend>
              <p id="custom-share-help" class="form-help">
                Enter a positive amount for each person with up to{" "}
                {group.minorUnitDigits} decimal places. Shares must total the
                expense amount exactly.
              </p>
              {selectedBeneficiaryIds.map((memberId) => (
                <label key={memberId} for={`custom-amount-${memberId}`}>
                  {names.get(memberId)} share ({group.currency})
                  <input
                    id={`custom-amount-${memberId}`}
                    name={`customAmount-${memberId}`}
                    type="text"
                    inputMode="decimal"
                    autoComplete="off"
                    maxLength={24}
                    aria-describedby="custom-share-help"
                    value={customAmounts[memberId] ?? ""}
                    required
                    onInput={(event) =>
                      setCustomAmounts((current) => ({
                        ...current,
                        [memberId]: event.currentTarget.value,
                      }))
                    }
                  />
                </label>
              ))}
            </fieldset>
          )}
          {splitMethod === "ratio" && (
            <fieldset class="allocation-options">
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
                : splitMethod === "custom"
                  ? "Custom-share preview"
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
          {activeMembers.length === 0 && (
            <p class="empty-state">
              Restore a person before adding a new expense.
            </p>
          )}
          <button type="submit" disabled={saving || activeMembers.length === 0}>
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

      <section aria-labelledby="ledger-history-title">
        <h3 id="ledger-history-title">Ledger history</h3>
        {sortedRecords.length === 0 ? (
          <p class="empty-state">No ledger history yet.</p>
        ) : (
          <ul class="expense-history">
            {sortedRecords.map((record) => {
              if (record.type === "expense-posted") {
                const payers = expensePayerContributions(record);
                return (
                  <li key={record.id}>
                    <time class="history-date" datetime={record.date}>
                      {record.date}
                    </time>
                    <div class="history-main">
                      <strong>
                        {record.description}
                        {correctionByExpenseId.has(record.id)
                          ? " (corrected)"
                          : replacementExpenseIds.has(record.id)
                            ? " (replacement)"
                            : ""}
                      </strong>
                      <span>
                        Paid by{" "}
                        {payers.map(({ memberId, amount }, index) => (
                          <Fragment key={memberId}>
                            {index > 0 ? ", " : ""}
                            <img
                              class="avatar"
                              src={avatarDataUri("person", memberId)}
                              alt=""
                              aria-hidden="true"
                            />
                            {names.get(memberId)}
                            {payers.length === 1
                              ? ""
                              : ` ${formatMinorUnits(amount, record.minorUnitDigits, record.currency)}`}
                          </Fragment>
                        ))}
                      </span>
                      <ul class="history-shares" aria-label="Shares">
                        {record.allocations.map(
                          ({ memberId, amount: share }) => (
                            <li key={memberId}>
                              <span>{names.get(memberId)} </span>
                              <span class="share-amount">
                                {formatMinorUnits(
                                  share,
                                  record.minorUnitDigits,
                                  record.currency,
                                )}
                              </span>
                            </li>
                          ),
                        )}
                      </ul>
                      {!correctionByExpenseId.has(record.id) &&
                        !replacementExpenseIds.has(record.id) && (
                          <button
                            class="secondary-button"
                            type="button"
                            aria-label={`Correct ${record.description}`}
                            onClick={() => onCorrect(record.id)}
                          >
                            Correct
                          </button>
                        )}
                    </div>
                    <span class="history-amount">
                      {formatMinorUnits(
                        record.total,
                        record.minorUnitDigits,
                        record.currency,
                      )}
                    </span>
                  </li>
                );
              }
              const date = record.recordedAt.slice(0, 10);
              if (record.type === "expense-corrected") {
                const reversed = expenseById.get(record.reversesExpenseId);
                return (
                  <li key={record.id}>
                    <time class="history-date" datetime={date}>
                      {date}
                    </time>
                    <div class="history-main">
                      <strong>Correction</strong>
                      <span>
                        Reversed{" "}
                        {reversed
                          ? `“${reversed.description}”`
                          : "a posted expense"}
                        {record.replacementExpenseId
                          ? " · replacement posted"
                          : ""}
                      </span>
                    </div>
                    <span class="history-amount">
                      {reversed
                        ? `−${formatMinorUnits(reversed.total, reversed.minorUnitDigits, reversed.currency)}`
                        : ""}
                    </span>
                  </li>
                );
              }
              if (record.type === "settlement-reversed") {
                const reversed = settlementById.get(
                  record.reversesSettlementId,
                );
                return (
                  <li key={record.id}>
                    <time class="history-date" datetime={date}>
                      {date}
                    </time>
                    <div class="history-main">
                      <strong>Settlement reversal</strong>
                      <span>
                        Reversed{" "}
                        {reversed
                          ? `${names.get(reversed.debtorId)} paid ${names.get(reversed.creditorId)}`
                          : "a posted settlement"}
                      </span>
                    </div>
                    <span class="history-amount">
                      {reversed
                        ? `−${formatMinorUnits(reversed.amount, reversed.minorUnitDigits, reversed.currency)}`
                        : ""}
                    </span>
                  </li>
                );
              }
              const reversed = reversedSettlementIds.has(record.id);
              return (
                <li key={record.id}>
                  <time class="history-date" datetime={date}>
                    {date}
                  </time>
                  <div class="history-main">
                    <strong>Settlement{reversed ? " (reversed)" : ""}</strong>
                    <span>
                      <img
                        class="avatar"
                        src={avatarDataUri("person", record.debtorId)}
                        alt=""
                        aria-hidden="true"
                      />
                      {names.get(record.debtorId)} paid{" "}
                      <img
                        class="avatar"
                        src={avatarDataUri("person", record.creditorId)}
                        alt=""
                        aria-hidden="true"
                      />
                      {names.get(record.creditorId)}{" "}
                    </span>
                    {!reversed && (
                      <button
                        class="secondary-button"
                        type="button"
                        aria-label={`Reverse ${names.get(record.debtorId)} paid ${names.get(record.creditorId)}`}
                        onClick={() => {
                          setReversalErrors([]);
                          setReversalTarget(record);
                        }}
                      >
                        Reverse
                      </button>
                    )}
                    {reversalTarget?.id === record.id && (
                      <ConfirmPanel
                        titleId="settlement-reversal-confirm-title"
                        title="Confirm settlement reversal"
                        confirmLabel="Reverse settlement"
                        busy={reversalSaving}
                        onConfirm={() => void confirmSettlementReversal()}
                        onCancel={() => setReversalTarget(null)}
                      >
                        <p>
                          Reverse{" "}
                          {formatMinorUnits(
                            record.amount,
                            record.minorUnitDigits,
                            record.currency,
                          )}{" "}
                          from “{names.get(record.debtorId)} paid{" "}
                          {names.get(record.creditorId)}”. The original
                          settlement stays in history.
                        </p>
                        {reversalErrors.length > 0 && (
                          <ul class="error-list" role="alert">
                            {reversalErrors.map((message) => (
                              <li key={message}>{message}</li>
                            ))}
                          </ul>
                        )}
                      </ConfirmPanel>
                    )}
                  </div>
                  <span class="history-amount">
                    {formatMinorUnits(
                      record.amount,
                      record.minorUnitDigits,
                      record.currency,
                    )}
                  </span>
                </li>
              );
            })}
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

function customAllocationsFor(
  memberIds: readonly string[],
  amounts: Readonly<Record<string, string>>,
  minorUnitDigits: number,
): Validation<ExpenseAllocation[]> {
  const allocations: ExpenseAllocation[] = [];
  for (const memberId of memberIds) {
    const parsed = parseMinorUnits(amounts[memberId] ?? "", minorUnitDigits);
    if (!parsed.success) return { success: false, errors: parsed.errors };
    allocations.push({ memberId, amount: parsed.value });
  }
  return { success: true, value: allocations };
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
