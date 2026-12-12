import {
  expensePayerContributions,
  type LedgerRecord,
  projectExpenseBalances,
  projectExpenseTotal,
} from "../domain/expenses";
import type { GroupMember, Validation } from "../domain/groups";

export type PayerStat = {
  name: string;
  amount: number;
};

export type GroupStats = {
  expenseTotal: number;
  expenseCount: number;
  settlementTotal: number;
  settlementCount: number;
  biggestPayer: PayerStat | null;
  smallestPayer: PayerStat | null;
  outstandingDebits: number;
  outstandingCredits: number;
  averageExpense: number;
};

export function groupStats(
  records: readonly LedgerRecord[],
  groupId: string,
  members: readonly GroupMember[],
): Validation<GroupStats> {
  const total = projectExpenseTotal(records, groupId);
  if (!total.success) return total;
  const balances = projectExpenseBalances(records, groupId, members);
  if (!balances.success) return balances;

  const names = new Map(members.map(({ id, name }) => [id, name]));
  const corrected = new Set(
    records
      .filter((record) => record.type === "expense-corrected")
      .map(({ reversesExpenseId }) => reversesExpenseId),
  );
  const paid = new Map<string, number>();
  let expenseCount = 0;
  let settlementTotal = 0;
  let settlementCount = 0;
  for (const record of records) {
    if (record.type === "expense-posted") {
      if (corrected.has(record.id)) continue;
      expenseCount += 1;
      for (const { memberId, amount } of expensePayerContributions(record)) {
        paid.set(memberId, (paid.get(memberId) ?? 0) + amount);
      }
    } else if (record.type === "settlement-posted") {
      settlementCount += 1;
      settlementTotal += record.amount;
    }
  }

  const payers = [...paid]
    .map(([memberId, amount]) => ({
      memberId,
      name: names.get(memberId) ?? memberId,
      amount,
    }))
    .sort(byPayer(1));
  const biggestPayer = toPayerStat([...payers].sort(byPayer(-1))[0]);
  const smallestPayer = toPayerStat(payers[0]);

  let outstandingDebits = 0;
  let outstandingCredits = 0;
  for (const { balance } of balances.value) {
    if (balance < 0) outstandingDebits -= balance;
    else outstandingCredits += balance;
  }

  return {
    success: true,
    value: {
      expenseTotal: total.value,
      expenseCount,
      settlementTotal,
      settlementCount,
      biggestPayer,
      smallestPayer,
      outstandingDebits,
      outstandingCredits,
      averageExpense:
        expenseCount === 0 ? 0 : Math.round(total.value / expenseCount),
    },
  };
}

function toPayerStat(entry: PayerStat | undefined): PayerStat | null {
  return entry ? { name: entry.name, amount: entry.amount } : null;
}

function byPayer(direction: 1 | -1) {
  return (
    left: PayerStat & { memberId: string },
    right: PayerStat & { memberId: string },
  ): number =>
    direction * (left.amount - right.amount) ||
    compareText(left.name, right.name) ||
    compareText(left.memberId, right.memberId);
}

function compareText(left: string, right: string): number {
  return left < right ? -1 : left > right ? 1 : 0;
}
