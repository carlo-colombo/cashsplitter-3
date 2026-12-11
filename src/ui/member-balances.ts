import { type ExpenseBalance, formatMinorUnits } from "../domain/expenses";
import type { GroupMember, Validation } from "../domain/groups";

export type MemberBalanceLine = {
  memberId: string;
  label: string;
};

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
        return {
          memberId: id,
          label:
            balance > 0
              ? `is owed ${formatMinorUnits(balance, minorUnitDigits, currency)}`
              : balance < 0
                ? `owes ${formatMinorUnits(-balance, minorUnitDigits, currency)}`
                : "settled",
        };
      }),
  };
}
