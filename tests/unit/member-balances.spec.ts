import { expect, test } from "vitest";
import { memberBalanceLines } from "../../src/ui/member-balances";

const members = [
  { id: "alex", name: "Alex" },
  { id: "blair", name: "Blair" },
  { id: "casey", name: "Casey", archived: true },
];

test("labels positive, negative, and zero balances", () => {
  expect(
    memberBalanceLines(
      members,
      {
        success: true,
        value: [
          { memberId: "alex", balance: 800 },
          { memberId: "blair", balance: -1250 },
        ],
      },
      2,
      "USD",
    ),
  ).toEqual({
    success: true,
    value: [
      { memberId: "alex", label: expect.stringMatching(/^is owed .*\$8\.00$/) },
      { memberId: "blair", label: expect.stringMatching(/^owes .*\$12\.50$/) },
    ],
  });
});

test("labels a zero balance as settled", () => {
  expect(
    memberBalanceLines(
      [{ id: "alex", name: "Alex" }],
      { success: true, value: [{ memberId: "alex", balance: 0 }] },
      2,
      "USD",
    ),
  ).toEqual({
    success: true,
    value: [{ memberId: "alex", label: "settled" }],
  });
});

test("passes a projection failure through with its errors", () => {
  expect(
    memberBalanceLines(
      members,
      { success: false, errors: ["Group balances do not sum to zero."] },
      2,
      "USD",
    ),
  ).toEqual({
    success: false,
    errors: ["Group balances do not sum to zero."],
  });
});
