import { type ExpenseBalance, formatMinorUnits } from "../domain/expenses";
import type { GroupMember, Validation } from "../domain/groups";

export type BalanceKind = "debit" | "credit" | "settled";

export type MemberBalanceLine = {
  memberId: string;
  label: string;
};

export function balanceKind(balance: number): BalanceKind {
  return balance > 0 ? "credit" : balance < 0 ? "debit" : "settled";
}

export function memberBalanceLines(
  members: readonly GroupMember[],
  balances: Validation<ExpenseBalance[]>,
  minorUnitDigits: number,
  currency: string,
): Validation<MemberBalanceLine[]> {
  if (!balances.success) {
    return balances;
  }
  return {
    success: true,
    value: members
      .filter(({ archived }) => !archived)
      .map(({ id }) => {
        const balance =
          balances.value.find((entry) => entry.memberId === id)?.balance ?? 0;
        const kind = balanceKind(balance);
        return {
          memberId: id,
          label:
            kind === "credit"
              ? `is owed ${formatMinorUnits(balance, minorUnitDigits, currency)}`
              : kind === "debit"
                ? `owes ${formatMinorUnits(-balance, minorUnitDigits, currency)}`
                : "settled",
        };
      }),
  };
}
