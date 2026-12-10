import { useState } from "preact/hooks";
import {
  postCustomSplitCommand,
  postExpenseCorrectionCommand,
  postMultiPayerExpenseCommand,
  postRatioSplitCommand,
  postSelectedEqualSplitCommand,
} from "../application/expenses";
import { postSettlementCommand } from "../application/settlements";
import {
  type ExpenseAllocation,
  type ExpenseCorrectionRecord,
  type ExpensePostedRecord,
  expensePayerContributions,
  formatMinorUnits,
  type LedgerRecord,
  parseMinorUnits,
  projectExpenseBalances,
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

export function ExpensePanel({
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
  const [debtorId, setDebtorId] = useState("");
  const [creditorId, setCreditorId] = useState("");
  const [settlementAmount, setSettlementAmount] = useState("");
  const [settlementErrors, setSettlementErrors] = useState<string[]>([]);
  const [settlementSaveError, setSettlementSaveError] = useState("");
  const [settlementSaving, setSettlementSaving] = useState(false);
  const [correctionExpenseId, setCorrectionExpenseId] = useState("");
  const [replacementAmount, setReplacementAmount] = useState("");
  const [correctionErrors, setCorrectionErrors] = useState<string[]>([]);
  const [correctionSaveError, setCorrectionSaveError] = useState("");
  const [correctionSaving, setCorrectionSaving] = useState(false);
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
  const balances = projectExpenseBalances(
    ledgerRecords,
    group.id,
    group.members,
  );
  const corrections = ledgerRecords.filter(
    (record): record is ExpenseCorrectionRecord =>
      record.type === "expense-corrected",
  );
  const correctedExpenseIds = new Set(
    corrections.map(({ reversesExpenseId }) => reversesExpenseId),
  );
  const correctableExpenses = ledgerRecords.filter(
    (record): record is ExpensePostedRecord =>
      record.type === "expense-posted" && !correctedExpenseIds.has(record.id),
  );
  const selectedCorrectionExpense =
    correctableExpenses.find(({ id }) => id === correctionExpenseId) ??
    correctableExpenses[0];
  const parsedReplacementAmount = replacementAmount.trim()
    ? parseMinorUnits(replacementAmount, group.minorUnitDigits)
    : null;
  const replacementPreview =
    selectedCorrectionExpense && parsedReplacementAmount?.success
      ? splitEqual(
          parsedReplacementAmount.value,
          selectedCorrectionExpense.allocations.map(({ memberId }) => memberId),
        )
      : null;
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
      setSettlementAmount("");
    } catch (error) {
      setSettlementSaveError(
        errorMessage(error, "Could not save this settlement."),
      );
    } finally {
      setSettlementSaving(false);
    }
  }

  async function handleCorrectionSubmit(
    event: SubmitEvent & { currentTarget: HTMLFormElement },
  ) {
    event.preventDefault();
    if (!selectedCorrectionExpense) return;
    setCorrectionErrors([]);
    setCorrectionSaveError("");
    const replacement = replacementAmount.trim()
      ? {
          description: selectedCorrectionExpense.description,
          amount: replacementAmount,
          date: selectedCorrectionExpense.date,
          payerId:
            expensePayerContributions(selectedCorrectionExpense)[0]?.memberId ??
            "",
          beneficiaryIds: selectedCorrectionExpense.allocations.map(
            ({ memberId }) => memberId,
          ),
        }
      : undefined;
    const reversed = formatMinorUnits(
      selectedCorrectionExpense.total,
      selectedCorrectionExpense.minorUnitDigits,
      selectedCorrectionExpense.currency,
    );
    if (
      !window.confirm(
        replacement
          ? `Correct “${selectedCorrectionExpense.description}”: reverse ${reversed} and post a replacement? The original stays in history.`
          : `Correct “${selectedCorrectionExpense.description}” by reversing ${reversed}? The original stays in history.`,
      )
    ) {
      return;
    }

    setCorrectionSaving(true);
    try {
      const result = await postExpenseCorrectionCommand(
        repository,
        group.id,
        { expenseId: selectedCorrectionExpense.id, replacement },
        newRecordFactories(),
      );
      if (!result.success) {
        setCorrectionErrors(result.errors);
        return;
      }
      if ("cancelled" in result) return;
      await onPosted();
      setReplacementAmount("");
      setCorrectionExpenseId("");
    } catch (error) {
      setCorrectionSaveError(
        errorMessage(error, "Could not save this correction."),
      );
    } finally {
      setCorrectionSaving(false);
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

      <section aria-labelledby="correction-title">
        <h3 id="correction-title">Correct an expense</h3>
        <p class="form-help">
          Corrections append an exact reversal; the original expense stays in
          history. A replacement is split equally among the original
          participants and paid by the original's first payer.
        </p>
        {correctableExpenses.length === 0 ? (
          <p class="empty-state">No uncorrected expense to reverse.</p>
        ) : (
          <form class="group-form" onSubmit={handleCorrectionSubmit}>
            <label for="correction-expense">Expense to reverse</label>
            <select
              id="correction-expense"
              name="expenseId"
              value={selectedCorrectionExpense?.id ?? ""}
              required
              onChange={(event) =>
                setCorrectionExpenseId(event.currentTarget.value)
              }
            >
              {correctableExpenses.map((expense) => (
                <option key={expense.id} value={expense.id}>
                  {expense.description} · {expense.date} ·{" "}
                  {formatMinorUnits(
                    expense.total,
                    expense.minorUnitDigits,
                    expense.currency,
                  )}
                </option>
              ))}
            </select>
            <label for="correction-replacement-amount">
              Replacement amount ({group.currency}), optional
            </label>
            <input
              id="correction-replacement-amount"
              name="replacementAmount"
              type="text"
              inputMode="decimal"
              autoComplete="off"
              maxLength={24}
              value={replacementAmount}
              aria-describedby="correction-replacement-help"
              onInput={(event) =>
                setReplacementAmount(event.currentTarget.value)
              }
            />
            <p id="correction-replacement-help" class="form-help">
              Leave empty to only reverse the expense.
            </p>
            {parsedReplacementAmount && !parsedReplacementAmount.success && (
              <p class="form-help" role="alert">
                {parsedReplacementAmount.errors[0]}
              </p>
            )}
            {replacementPreview?.success && (
              <section
                class="share-preview"
                aria-labelledby="correction-preview-title"
              >
                <h4 id="correction-preview-title">Replacement preview</h4>
                <ul>
                  {replacementPreview.value.map((share) => (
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
              </section>
            )}
            <button type="submit" disabled={correctionSaving}>
              {correctionSaving ? "Saving…" : "Post correction"}
            </button>
            <ValidationMessages messages={correctionErrors} />
            {correctionSaveError && (
              <p class="error-message" role="alert">
                {correctionSaveError}
              </p>
            )}
          </form>
        )}
      </section>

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
                setSettlementAmount(event.currentTarget.value)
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

      <section aria-labelledby="ledger-history-title">
        <h3 id="ledger-history-title">Ledger history</h3>
        {sortedRecords.length === 0 ? (
          <p class="empty-state">No ledger history yet.</p>
        ) : (
          <ul class="expense-history">
            {sortedRecords.map((record) =>
              record.type === "expense-posted" ? (
                <li key={record.id}>
                  <strong>
                    {record.description}
                    {correctionByExpenseId.has(record.id)
                      ? " (corrected)"
                      : replacementExpenseIds.has(record.id)
                        ? " (replacement)"
                        : ""}
                  </strong>
                  <span>
                    {formatMinorUnits(
                      record.total,
                      record.minorUnitDigits,
                      record.currency,
                    )}{" "}
                    · {record.date} · Paid by{" "}
                    {expensePayerContributions(record)
                      .map(({ memberId, amount }) =>
                        expensePayerContributions(record).length === 1
                          ? names.get(memberId)
                          : `${names.get(memberId)} ${formatMinorUnits(amount, record.minorUnitDigits, record.currency)}`,
                      )
                      .join(", ")}
                  </span>
                  <span>
                    Shares:{" "}
                    {record.allocations
                      .map(
                        ({ memberId, amount: share }) =>
                          `${names.get(memberId)} ${formatMinorUnits(share, record.minorUnitDigits, record.currency)}`,
                      )
                      .join(", ")}
                  </span>
                </li>
              ) : record.type === "expense-corrected" ? (
                <li key={record.id}>
                  <strong>Correction · reversal</strong>
                  <span>
                    Reversed{" "}
                    {expenseById.get(record.reversesExpenseId)
                      ? `“${expenseById.get(record.reversesExpenseId)?.description}” for ${formatMinorUnits(
                          expenseById.get(record.reversesExpenseId)?.total ?? 0,
                          expenseById.get(record.reversesExpenseId)
                            ?.minorUnitDigits ?? group.minorUnitDigits,
                          expenseById.get(record.reversesExpenseId)?.currency ??
                            group.currency,
                        )}`
                      : "a posted expense"}
                    {record.replacementExpenseId ? " · replacement posted" : ""}{" "}
                    · {record.recordedAt.slice(0, 10)}
                  </span>
                </li>
              ) : (
                <li key={record.id}>
                  <strong>Settlement</strong>
                  <span>
                    {names.get(record.debtorId)} paid{" "}
                    {names.get(record.creditorId)}{" "}
                    {formatMinorUnits(
                      record.amount,
                      record.minorUnitDigits,
                      record.currency,
                    )}{" "}
                    · {record.recordedAt.slice(0, 10)}
                  </span>
                </li>
              ),
            )}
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
