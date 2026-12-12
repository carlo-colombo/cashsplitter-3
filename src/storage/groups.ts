import {
  type ExpenseCorrectionRecord,
  type ExpensePostedRecord,
  expenseCorrectionErrors,
  expensePayerContributions,
  isLedgerRecord,
  type LedgerRecord,
  projectExpenseBalances,
  type SettlementPostedRecord,
  type SettlementReversedRecord,
  settlementReversalErrors,
  splitByRatio,
} from "../domain/expenses";
import { planGroupMerge } from "../domain/group-merge";
import {
  createGroupRecords,
  createMemberRecords,
  type GroupCreatedRecord,
  type GroupDetails,
  type GroupRecord,
  type GroupSummary,
  type MemberAddedRecord,
  type MemberStatusChangedRecord,
  projectGroups,
  type RecordFactories,
  validateMemberStatusAppend,
  validateMemberStatusHistory,
} from "../domain/groups";

const databaseName = "cashsplitter";
const databaseVersion = 2;
const recordStoreName = "records";

export type GroupStoredRecord = GroupRecord | LedgerRecord;
type StoredRecord = GroupStoredRecord;

export type GroupRepository = {
  listGroups: () => Promise<GroupSummary[]>;
  listAllRecords: () => Promise<GroupStoredRecord[]>;
  listGroupRecords: (groupId: string) => Promise<GroupRecord[]>;
  listExpenses: (groupId: string) => Promise<ExpensePostedRecord[]>;
  listLedgerRecords: (groupId: string) => Promise<LedgerRecord[]>;
  checkGroupImport: (
    groupId: string,
    records: readonly StoredRecord[],
  ) => Promise<void>;
  importGroupRecords: (records: readonly StoredRecord[]) => Promise<void>;
  mergeGroupRecords: (
    groupId: string,
    records: readonly StoredRecord[],
  ) => Promise<void>;
  postExpense: (record: ExpensePostedRecord) => Promise<void>;
  postExpenseCorrection: (
    correction: ExpenseCorrectionRecord,
    replacement?: ExpensePostedRecord,
  ) => Promise<void>;
  postSettlement: (record: SettlementPostedRecord) => Promise<void>;
  postSettlementReversal: (record: SettlementReversedRecord) => Promise<void>;
  createGroup: (
    details: GroupDetails,
    factories: RecordFactories,
  ) => Promise<string>;
  addMembers: (
    groupId: string,
    names: readonly string[],
    factories: RecordFactories,
  ) => Promise<void>;
  appendMemberStatus: (record: MemberStatusChangedRecord) => Promise<void>;
  deleteGroup: (groupId: string) => Promise<void>;
};

function assertGroupImportAvailable(
  existingRecords: readonly StoredRecord[],
  groupId: string,
  incomingRecords: readonly StoredRecord[],
): void {
  const incomingIds = new Set<string>();
  let groupCount = 0;
  let memberCount = 0;
  for (const record of incomingRecords) {
    if (record.groupId !== groupId) {
      throw new Error("Every imported record must belong to its group.");
    }
    if (incomingIds.has(record.id)) {
      throw new Error("The imported bundle contains duplicate record IDs.");
    }
    incomingIds.add(record.id);
    if (record.type === "group-created") groupCount += 1;
    if (record.type === "member-added") memberCount += 1;
  }
  if (groupCount !== 1 || memberCount === 0) {
    throw new Error("The imported bundle must contain a group and people.");
  }
  if (existingRecords.some((record) => record.groupId === groupId)) {
    throw new Error("A group with this ID already exists on this device.");
  }
  const statusHistory = validateMemberStatusHistory(
    incomingRecords.filter(
      (record): record is GroupRecord =>
        record.type === "group-created" ||
        record.type === "member-added" ||
        record.type === "member-status-changed",
    ),
    groupId,
  );
  if (!statusHistory.success) throw new Error(statusHistory.errors.join(" "));
  const existingIds = new Set(existingRecords.map(({ id }) => id));
  if (incomingRecords.some(({ id }) => existingIds.has(id))) {
    throw new Error(
      "A record ID in this bundle is already used on this device.",
    );
  }
}

function hasBalancedSettlement(record: SettlementPostedRecord): boolean {
  return (
    Boolean(record.id.trim()) &&
    Boolean(record.groupId.trim()) &&
    record.type === "settlement-posted" &&
    record.schemaVersion === 1 &&
    Number.isFinite(Date.parse(record.recordedAt)) &&
    Number.isSafeInteger(record.amount) &&
    record.amount > 0 &&
    record.debtorId.trim() !== "" &&
    record.creditorId.trim() !== "" &&
    record.debtorId !== record.creditorId &&
    Array.isArray(record.postings) &&
    record.postings.length === 2 &&
    record.postings.some(
      (posting) =>
        posting?.memberId === record.creditorId &&
        posting.side === "debit" &&
        posting.amount === record.amount,
    ) &&
    record.postings.some(
      (posting) =>
        posting?.memberId === record.debtorId &&
        posting.side === "credit" &&
        posting.amount === record.amount,
    )
  );
}

function hasBalancedExpense(record: ExpensePostedRecord): boolean {
  if (record.payer !== undefined && record.payers !== undefined) return false;
  const payers = expensePayerContributions(record);
  if (
    !Number.isSafeInteger(record.total) ||
    record.total <= 0 ||
    payers.length === 0 ||
    new Set(payers.map(({ memberId }) => memberId)).size !== payers.length ||
    payers.some(
      (payer) =>
        !payer?.memberId ||
        !Number.isSafeInteger(payer.amount) ||
        payer.amount <= 0,
    ) ||
    payers.reduce((sum, { amount }) => sum + BigInt(amount), 0n) !==
      BigInt(record.total) ||
    (record.allocationMethod !== "equal" &&
      record.allocationMethod !== "selected-equal" &&
      record.allocationMethod !== "ratio" &&
      record.allocationMethod !== "custom") ||
    !Array.isArray(record.allocations) ||
    !Array.isArray(record.postings)
  ) {
    return false;
  }

  if (record.allocationMethod === "ratio") {
    if (!Array.isArray(record.ratios)) return false;
    const expected = splitByRatio(record.total, record.ratios);
    if (
      !expected.success ||
      expected.value.length !== record.allocations.length ||
      expected.value.some(
        ({ memberId, amount }) =>
          !record.allocations.some(
            (allocation) =>
              allocation?.memberId === memberId &&
              allocation?.amount === amount,
          ),
      )
    ) {
      return false;
    }
  } else if (record.ratios !== undefined) return false;

  const allocationIds = new Set<string>();
  const expectedDebits = new Map<string, number>();
  let allocated = 0n;
  for (const allocation of record.allocations) {
    if (
      !allocation?.memberId ||
      allocationIds.has(allocation.memberId) ||
      !Number.isSafeInteger(allocation.amount) ||
      allocation.amount < 0 ||
      (record.allocationMethod === "custom" && allocation.amount === 0)
    ) {
      return false;
    }
    allocationIds.add(allocation.memberId);
    if (allocation.amount > 0) {
      expectedDebits.set(allocation.memberId, allocation.amount);
    }
    allocated += BigInt(allocation.amount);
  }
  if (allocated !== BigInt(record.total)) return false;

  const expectedCredits = new Map(
    payers.map(({ memberId, amount }) => [memberId, amount]),
  );
  let debits = 0n;
  let credits = 0n;
  for (const posting of record.postings) {
    if (
      !posting?.memberId ||
      !Number.isSafeInteger(posting.amount) ||
      posting.amount <= 0
    ) {
      return false;
    }
    if (posting.side === "debit") {
      if (expectedDebits.get(posting.memberId) !== posting.amount) return false;
      expectedDebits.delete(posting.memberId);
      debits += BigInt(posting.amount);
    } else if (posting.side === "credit") {
      if (expectedCredits.get(posting.memberId) !== posting.amount)
        return false;
      expectedCredits.delete(posting.memberId);
      credits += BigInt(posting.amount);
    } else return false;
  }
  return (
    expectedDebits.size === 0 &&
    expectedCredits.size === 0 &&
    debits === BigInt(record.total) &&
    credits === BigInt(record.total)
  );
}

function expenseAppendError(
  record: ExpensePostedRecord,
  records: readonly StoredRecord[],
): string | undefined {
  const group = records.find(
    (candidate): candidate is GroupCreatedRecord =>
      candidate.type === "group-created" &&
      candidate.groupId === record.groupId,
  );
  const groupHistory = records.filter(
    (candidate): candidate is GroupRecord =>
      candidate.groupId === record.groupId &&
      (candidate.type === "group-created" ||
        candidate.type === "member-added" ||
        candidate.type === "member-status-changed"),
  );
  const statusHistory = validateMemberStatusHistory(
    groupHistory,
    record.groupId,
  );
  const projectedGroup = projectGroups(groupHistory).find(
    ({ id }) => id === record.groupId,
  );
  const members = new Set(
    projectedGroup?.members
      .filter(({ archived }) => !archived)
      .map(({ id }) => id),
  );

  if (!statusHistory.success) return statusHistory.errors.join(" ");
  if (
    !group ||
    !projectedGroup ||
    group.currency !== record.currency ||
    group.minorUnitDigits !== record.minorUnitDigits
  ) {
    return "Choose a saved group with matching currency precision.";
  }
  if (!hasBalancedExpense(record)) {
    return "Expense allocations and postings must balance.";
  }
  const references = [
    ...expensePayerContributions(record).map(({ memberId }) => memberId),
    ...record.allocations.map(({ memberId }) => memberId),
    ...record.postings.map(({ memberId }) => memberId),
  ];
  if (references.some((memberId) => !members.has(memberId))) {
    return "Expense people must belong to this group.";
  }
  return undefined;
}

export function createGroupRepository(
  databaseFactory: IDBFactory,
): GroupRepository {
  let databasePromise: Promise<IDBDatabase> | undefined;

  function listGroups(): Promise<GroupSummary[]> {
    return readRecords().then((records) =>
      projectGroups(
        records.filter(
          (record): record is GroupRecord =>
            record.type === "group-created" ||
            record.type === "member-added" ||
            record.type === "member-status-changed",
        ),
      ),
    );
  }

  function listAllRecords(): Promise<GroupStoredRecord[]> {
    return readRecords();
  }

  function listGroupRecords(groupId: string): Promise<GroupRecord[]> {
    return readRecords().then((records) =>
      records.filter(
        (record): record is GroupRecord =>
          (record.type === "group-created" ||
            record.type === "member-added" ||
            record.type === "member-status-changed") &&
          record.groupId === groupId,
      ),
    );
  }

  function listExpenses(groupId: string): Promise<ExpensePostedRecord[]> {
    return readRecords().then((records) =>
      records.filter(
        (record): record is ExpensePostedRecord =>
          record.type === "expense-posted" && record.groupId === groupId,
      ),
    );
  }

  function listLedgerRecords(groupId: string): Promise<LedgerRecord[]> {
    return readRecords().then((records) =>
      records.filter(
        (record): record is LedgerRecord =>
          isLedgerRecord(record) && record.groupId === groupId,
      ),
    );
  }

  async function checkGroupImport(
    groupId: string,
    records: readonly StoredRecord[],
  ): Promise<void> {
    assertGroupImportAvailable(await readRecords(), groupId, records);
  }

  async function mergeGroupRecords(
    groupId: string,
    records: readonly StoredRecord[],
  ): Promise<void> {
    const database = await openDatabase();
    await new Promise<void>((resolve, reject) => {
      const transaction = database.transaction(recordStoreName, "readwrite");
      const store = transaction.objectStore(recordStoreName);
      const existingRecords = store.getAll();
      let abortReason: Error | undefined;

      transaction.oncomplete = () => resolve();
      transaction.onabort = () =>
        reject(
          abortReason ??
            transaction.error ??
            new Error("Could not merge this group."),
        );
      transaction.onerror = () =>
        reject(
          abortReason ??
            transaction.error ??
            new Error("Could not merge this group."),
        );

      existingRecords.onsuccess = () => {
        try {
          const savedRecords = existingRecords.result as StoredRecord[];
          if (
            !savedRecords.some(
              (record) =>
                record.type === "group-created" && record.groupId === groupId,
            )
          ) {
            throw new Error("Choose a group saved on this device to merge.");
          }
          const plan = planGroupMerge(groupId, records, savedRecords);
          if (plan.conflicts.length > 0) {
            throw new Error(
              `The merge is blocked by ${plan.conflicts.length} record conflict${plan.conflicts.length === 1 ? "" : "s"}.`,
            );
          }
          const groupHistory = [...savedRecords, ...plan.additions].filter(
            (record): record is GroupRecord =>
              record.groupId === groupId &&
              (record.type === "group-created" ||
                record.type === "member-added" ||
                record.type === "member-status-changed"),
          );
          const statusHistory = validateMemberStatusHistory(
            groupHistory,
            groupId,
          );
          if (!statusHistory.success) {
            throw new Error(statusHistory.errors.join(" "));
          }
          const ledgerHistory = [...savedRecords, ...plan.additions].filter(
            (record): record is LedgerRecord =>
              isLedgerRecord(record) && record.groupId === groupId,
          );
          const ledgerErrors = [
            ...expenseCorrectionErrors(ledgerHistory, groupId),
            ...settlementReversalErrors(ledgerHistory, groupId),
          ];
          if (ledgerErrors.length > 0) {
            throw new Error(ledgerErrors.join(" "));
          }
          for (const record of plan.additions) store.add(record);
        } catch (error) {
          abortReason =
            error instanceof Error
              ? error
              : new Error("Could not merge this group.");
          transaction.abort();
        }
      };
      existingRecords.onerror = () => {
        abortReason =
          existingRecords.error ??
          new Error("Could not validate this group merge.");
        transaction.abort();
      };
    });
  }

  async function importGroupRecords(
    records: readonly StoredRecord[],
  ): Promise<void> {
    const groupId = records[0]?.groupId;
    if (!groupId) throw new Error("The imported group has no group ID.");
    const database = await openDatabase();
    await new Promise<void>((resolve, reject) => {
      const transaction = database.transaction(recordStoreName, "readwrite");
      const store = transaction.objectStore(recordStoreName);
      const existingRecords = store.getAll();
      let abortReason: Error | undefined;

      transaction.oncomplete = () => resolve();
      transaction.onabort = () =>
        reject(
          abortReason ??
            transaction.error ??
            new Error("Could not import this group."),
        );
      transaction.onerror = () =>
        reject(
          abortReason ??
            transaction.error ??
            new Error("Could not import this group."),
        );

      existingRecords.onsuccess = () => {
        try {
          assertGroupImportAvailable(
            existingRecords.result as StoredRecord[],
            groupId,
            records,
          );
          for (const record of records) store.add(record);
        } catch (error) {
          abortReason =
            error instanceof Error
              ? error
              : new Error("Could not import this group.");
          transaction.abort();
        }
      };
      existingRecords.onerror = () => {
        abortReason =
          existingRecords.error ??
          new Error("Could not validate this group import.");
        transaction.abort();
      };
    });
  }

  async function postExpense(record: ExpensePostedRecord): Promise<void> {
    const database = await openDatabase();
    await new Promise<void>((resolve, reject) => {
      const transaction = database.transaction(recordStoreName, "readwrite");
      const store = transaction.objectStore(recordStoreName);
      const existingRecords = store.getAll();
      let abortReason: Error | undefined;

      transaction.oncomplete = () => resolve();
      transaction.onabort = () =>
        reject(
          abortReason ??
            transaction.error ??
            new Error("Could not save this expense."),
        );
      transaction.onerror = () =>
        reject(
          abortReason ??
            transaction.error ??
            new Error("Could not save this expense."),
        );

      existingRecords.onsuccess = () => {
        const records = existingRecords.result as StoredRecord[];
        const error = expenseAppendError(record, records);
        if (error) {
          abortReason = new Error(error);
          transaction.abort();
          return;
        }
        store.add(record);
      };
      existingRecords.onerror = () => {
        abortReason =
          existingRecords.error ??
          new Error("Could not validate this expense.");
        transaction.abort();
      };
    });
  }

  async function postExpenseCorrection(
    correction: ExpenseCorrectionRecord,
    replacement?: ExpensePostedRecord,
  ): Promise<void> {
    const database = await openDatabase();
    await new Promise<void>((resolve, reject) => {
      const transaction = database.transaction(recordStoreName, "readwrite");
      const store = transaction.objectStore(recordStoreName);
      const existingRecords = store.getAll();
      let abortReason: Error | undefined;

      transaction.oncomplete = () => resolve();
      transaction.onabort = () =>
        reject(
          abortReason ??
            transaction.error ??
            new Error("Could not save this correction."),
        );
      transaction.onerror = () =>
        reject(
          abortReason ??
            transaction.error ??
            new Error("Could not save this correction."),
        );

      existingRecords.onsuccess = () => {
        const records = existingRecords.result as StoredRecord[];
        const abort = (message: string) => {
          abortReason = new Error(message);
          transaction.abort();
        };

        if (
          !records.some(
            (record) =>
              record.type === "group-created" &&
              record.groupId === correction.groupId,
          )
        ) {
          abort("Choose a saved group.");
          return;
        }
        if (
          records.some((record) => record.id === correction.id) ||
          (replacement &&
            records.some((record) => record.id === replacement.id))
        ) {
          abort("This correction is already saved.");
          return;
        }
        const original = records.find(
          (record) => record.id === correction.reversesExpenseId,
        );
        if (
          original?.type !== "expense-posted" ||
          original.groupId !== correction.groupId
        ) {
          abort("Choose a posted expense from this group.");
          return;
        }
        if (
          records.some(
            (record) =>
              record.type === "expense-corrected" &&
              record.reversesExpenseId === correction.reversesExpenseId,
          )
        ) {
          abort("This expense is already corrected.");
          return;
        }
        if (replacement) {
          if (correction.replacementExpenseId !== replacement.id) {
            abort("The replacement expense does not match the correction.");
            return;
          }
          const replacementError = expenseAppendError(replacement, records);
          if (replacementError) {
            abort(replacementError);
            return;
          }
        } else if (correction.replacementExpenseId !== undefined) {
          abort("The replacement expense is missing.");
          return;
        }

        const history = [
          ...records,
          correction,
          ...(replacement ? [replacement] : []),
        ].filter(
          (record): record is LedgerRecord =>
            isLedgerRecord(record) && record.groupId === correction.groupId,
        );
        const errors = expenseCorrectionErrors(history, correction.groupId);
        if (errors.length > 0) {
          abort(errors.join(" "));
          return;
        }
        const groupHistory = records.filter(
          (record): record is GroupRecord =>
            record.groupId === correction.groupId &&
            (record.type === "group-created" ||
              record.type === "member-added" ||
              record.type === "member-status-changed"),
        );
        const projectedGroup = projectGroups(groupHistory).find(
          ({ id }) => id === correction.groupId,
        );
        const balances = projectExpenseBalances(
          history,
          correction.groupId,
          projectedGroup?.members ?? [],
        );
        if (!balances.success) {
          abort(balances.errors.join(" "));
          return;
        }

        store.add(correction);
        if (replacement) store.add(replacement);
      };
      existingRecords.onerror = () => {
        abortReason =
          existingRecords.error ??
          new Error("Could not validate this correction.");
        transaction.abort();
      };
    });
  }

  async function postSettlement(record: SettlementPostedRecord): Promise<void> {
    const database = await openDatabase();
    await new Promise<void>((resolve, reject) => {
      const transaction = database.transaction(recordStoreName, "readwrite");
      const store = transaction.objectStore(recordStoreName);
      const existingRecords = store.getAll();
      let abortReason: Error | undefined;

      transaction.oncomplete = () => resolve();
      transaction.onabort = () =>
        reject(
          abortReason ??
            transaction.error ??
            new Error("Could not save this settlement."),
        );
      transaction.onerror = () =>
        reject(
          abortReason ??
            transaction.error ??
            new Error("Could not save this settlement."),
        );

      existingRecords.onsuccess = () => {
        const records = existingRecords.result as StoredRecord[];
        const group = records.find(
          (candidate): candidate is GroupCreatedRecord =>
            candidate.type === "group-created" &&
            candidate.groupId === record.groupId,
        );
        const groupMembers = records
          .filter(
            (candidate): candidate is MemberAddedRecord =>
              candidate.type === "member-added" &&
              candidate.groupId === record.groupId,
          )
          .map(({ member }) => member);
        const memberIds = new Set(groupMembers.map(({ id }) => id));

        if (
          !group ||
          group.currency !== record.currency ||
          group.minorUnitDigits !== record.minorUnitDigits
        ) {
          abortReason = new Error(
            "Choose a saved group with matching currency precision.",
          );
          transaction.abort();
          return;
        }
        if (!hasBalancedSettlement(record)) {
          abortReason = new Error(
            "Settlement postings must balance and match the event.",
          );
          transaction.abort();
          return;
        }
        if (
          !memberIds.has(record.debtorId) ||
          !memberIds.has(record.creditorId)
        ) {
          abortReason = new Error(
            "Settlement people must belong to this group.",
          );
          transaction.abort();
          return;
        }

        const history = records.filter(
          (candidate): candidate is LedgerRecord =>
            isLedgerRecord(candidate) && candidate.groupId === record.groupId,
        );
        const balances = projectExpenseBalances(
          history,
          record.groupId,
          groupMembers,
        );
        if (!balances.success) {
          abortReason = new Error(balances.errors.join(" "));
          transaction.abort();
          return;
        }
        const debtorBalance = balances.value.find(
          ({ memberId }) => memberId === record.debtorId,
        )?.balance;
        if (debtorBalance === undefined || debtorBalance >= 0) {
          abortReason = new Error(
            "The selected debtor has no outstanding balance.",
          );
          transaction.abort();
          return;
        }
        if (record.amount > -debtorBalance) {
          abortReason = new Error(
            "The settlement cannot exceed the debtor's outstanding balance.",
          );
          transaction.abort();
          return;
        }
        const creditorBalance = balances.value.find(
          ({ memberId }) => memberId === record.creditorId,
        )?.balance;
        if (creditorBalance === undefined || creditorBalance <= 0) {
          abortReason = new Error(
            "The selected creditor has no outstanding balance.",
          );
          transaction.abort();
          return;
        }
        if (record.amount > creditorBalance) {
          abortReason = new Error(
            "The settlement cannot exceed the creditor's outstanding balance.",
          );
          transaction.abort();
          return;
        }
        store.add(record);
      };
      existingRecords.onerror = () => {
        abortReason =
          existingRecords.error ??
          new Error("Could not validate this settlement.");
        transaction.abort();
      };
    });
  }

  async function postSettlementReversal(
    record: SettlementReversedRecord,
  ): Promise<void> {
    const database = await openDatabase();
    await new Promise<void>((resolve, reject) => {
      const transaction = database.transaction(recordStoreName, "readwrite");
      const store = transaction.objectStore(recordStoreName);
      const existingRecords = store.getAll();
      let abortReason: Error | undefined;

      transaction.oncomplete = () => resolve();
      transaction.onabort = () =>
        reject(
          abortReason ??
            transaction.error ??
            new Error("Could not save this settlement reversal."),
        );
      transaction.onerror = () =>
        reject(
          abortReason ??
            transaction.error ??
            new Error("Could not save this settlement reversal."),
        );

      existingRecords.onsuccess = () => {
        const records = existingRecords.result as StoredRecord[];
        const abort = (message: string) => {
          abortReason = new Error(message);
          transaction.abort();
        };

        if (
          !records.some(
            (candidate) =>
              candidate.type === "group-created" &&
              candidate.groupId === record.groupId,
          )
        ) {
          abort("Choose a saved group.");
          return;
        }
        if (records.some((candidate) => candidate.id === record.id)) {
          abort("This settlement reversal is already saved.");
          return;
        }
        const original = records.find(
          (candidate) => candidate.id === record.reversesSettlementId,
        );
        if (
          original?.type !== "settlement-posted" ||
          original.groupId !== record.groupId
        ) {
          abort("Choose a posted settlement from this group.");
          return;
        }
        if (
          records.some(
            (candidate) =>
              candidate.type === "settlement-reversed" &&
              candidate.reversesSettlementId === record.reversesSettlementId,
          )
        ) {
          abort("This settlement is already reversed.");
          return;
        }

        const history = [...records, record].filter(
          (candidate): candidate is LedgerRecord =>
            isLedgerRecord(candidate) && candidate.groupId === record.groupId,
        );
        const errors = [
          ...expenseCorrectionErrors(history, record.groupId),
          ...settlementReversalErrors(history, record.groupId),
        ];
        if (errors.length > 0) {
          abort(errors.join(" "));
          return;
        }
        const groupHistory = records.filter(
          (candidate): candidate is GroupRecord =>
            candidate.groupId === record.groupId &&
            (candidate.type === "group-created" ||
              candidate.type === "member-added" ||
              candidate.type === "member-status-changed"),
        );
        const projectedGroup = projectGroups(groupHistory).find(
          ({ id }) => id === record.groupId,
        );
        const balances = projectExpenseBalances(
          history,
          record.groupId,
          projectedGroup?.members ?? [],
        );
        if (!balances.success) {
          abort(balances.errors.join(" "));
          return;
        }

        store.add(record);
      };
      existingRecords.onerror = () => {
        abortReason =
          existingRecords.error ??
          new Error("Could not validate this settlement reversal.");
        transaction.abort();
      };
    });
  }

  async function createGroup(
    details: GroupDetails,
    factories: RecordFactories,
  ): Promise<string> {
    const { groupId, records } = createGroupRecords(details, factories);
    await appendRecords(records);
    return groupId;
  }

  async function addMembers(
    groupId: string,
    names: readonly string[],
    factories: RecordFactories,
  ): Promise<void> {
    if (names.length === 0) {
      return;
    }

    const records = createMemberRecords(groupId, names, factories);
    const database = await openDatabase();
    await new Promise<void>((resolve, reject) => {
      const transaction = database.transaction(recordStoreName, "readwrite");
      const store = transaction.objectStore(recordStoreName);
      const existingRecords = store.getAll();

      transaction.oncomplete = () => resolve();
      transaction.onabort = () =>
        reject(transaction.error ?? new Error("Could not save group members."));
      transaction.onerror = () =>
        reject(transaction.error ?? new Error("Could not save group members."));

      existingRecords.onsuccess = () => {
        const groupExists = (existingRecords.result as GroupRecord[]).some(
          (record) =>
            record.type === "group-created" && record.groupId === groupId,
        );
        if (!groupExists) {
          transaction.abort();
          return;
        }

        for (const record of records) {
          store.add(record);
        }
      };
    });
  }

  async function appendMemberStatus(
    record: MemberStatusChangedRecord,
  ): Promise<void> {
    const database = await openDatabase();
    await new Promise<void>((resolve, reject) => {
      const transaction = database.transaction(recordStoreName, "readwrite");
      const store = transaction.objectStore(recordStoreName);
      const existingRecords = store.getAll();
      let abortReason: Error | undefined;

      transaction.oncomplete = () => resolve();
      transaction.onabort = () =>
        reject(
          abortReason ??
            transaction.error ??
            new Error("Could not change this person's status."),
        );
      transaction.onerror = () =>
        reject(
          abortReason ??
            transaction.error ??
            new Error("Could not change this person's status."),
        );

      existingRecords.onsuccess = () => {
        const groupRecords = (existingRecords.result as StoredRecord[]).filter(
          (candidate): candidate is GroupRecord =>
            candidate.groupId === record.groupId &&
            (candidate.type === "group-created" ||
              candidate.type === "member-added" ||
              candidate.type === "member-status-changed"),
        );
        if (
          !groupRecords.some((candidate) => candidate.type === "group-created")
        ) {
          abortReason = new Error("Choose a saved group.");
          transaction.abort();
          return;
        }
        const validation = validateMemberStatusAppend(record, groupRecords);
        if (!validation.success) {
          abortReason = new Error(validation.errors.join(" "));
          transaction.abort();
          return;
        }
        store.add(record);
      };
      existingRecords.onerror = () => {
        abortReason =
          existingRecords.error ??
          new Error("Could not validate this person's status.");
        transaction.abort();
      };
    });
  }

  async function deleteGroup(groupId: string): Promise<void> {
    const database = await openDatabase();
    await new Promise<void>((resolve, reject) => {
      const transaction = database.transaction(recordStoreName, "readwrite");
      const store = transaction.objectStore(recordStoreName);
      const existingRecords = store.getAll();

      transaction.oncomplete = () => resolve();
      transaction.onabort = () =>
        reject(transaction.error ?? new Error("Could not delete this group."));
      transaction.onerror = () =>
        reject(transaction.error ?? new Error("Could not delete this group."));

      existingRecords.onsuccess = () => {
        for (const record of existingRecords.result as StoredRecord[]) {
          if (record.groupId === groupId) store.delete(record.id);
        }
      };
      existingRecords.onerror = () => transaction.abort();
    });
  }

  function appendRecords(records: readonly GroupRecord[]): Promise<void> {
    return openDatabase().then(
      (database) =>
        new Promise<void>((resolve, reject) => {
          const transaction = database.transaction(
            recordStoreName,
            "readwrite",
          );
          const store = transaction.objectStore(recordStoreName);

          transaction.oncomplete = () => resolve();
          transaction.onabort = () =>
            reject(
              transaction.error ?? new Error("Could not save group records."),
            );
          transaction.onerror = () =>
            reject(
              transaction.error ?? new Error("Could not save group records."),
            );

          for (const record of records) {
            store.add(record);
          }
        }),
    );
  }

  function readRecords(): Promise<StoredRecord[]> {
    return openDatabase().then(
      (database) =>
        new Promise<StoredRecord[]>((resolve, reject) => {
          const transaction = database.transaction(recordStoreName, "readonly");
          const request = transaction.objectStore(recordStoreName).getAll();

          request.onsuccess = () => resolve(request.result as StoredRecord[]);
          request.onerror = () =>
            reject(request.error ?? new Error("Could not read saved groups."));
        }),
    );
  }

  function openDatabase(): Promise<IDBDatabase> {
    if (!databasePromise) {
      databasePromise = new Promise<IDBDatabase>((resolve, reject) => {
        const request = databaseFactory.open(databaseName, databaseVersion);
        request.onupgradeneeded = () => {
          if (!request.result.objectStoreNames.contains(recordStoreName)) {
            request.result.createObjectStore(recordStoreName, {
              keyPath: "id",
            });
          }
        };
        request.onsuccess = () => {
          request.result.onversionchange = () => {
            request.result.close();
            databasePromise = undefined;
          };
          resolve(request.result);
        };
        request.onerror = () =>
          reject(request.error ?? new Error("Could not open browser storage."));
      });
      databasePromise.catch(() => {
        databasePromise = undefined;
      });
    }

    return databasePromise;
  }

  return {
    listGroups,
    listAllRecords,
    listGroupRecords,
    listExpenses,
    listLedgerRecords,
    checkGroupImport,
    importGroupRecords,
    mergeGroupRecords,
    postExpense,
    postExpenseCorrection,
    postSettlement,
    postSettlementReversal,
    createGroup,
    addMembers,
    appendMemberStatus,
    deleteGroup,
  };
}
