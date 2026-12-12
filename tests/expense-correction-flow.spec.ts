import { expect, type Page, test } from "@playwright/test";
import {
  createEqualExpenseRecord,
  createExpenseCorrection,
} from "../src/domain/expenses";
import type { GroupRecord, GroupSummary } from "../src/domain/groups";
import {
  createGroupBundle,
  serializeGroupBundle,
} from "../src/share/group-bundle";

test("corrects an expense from its ledger entry while keeping the original in history", async ({
  page,
}) => {
  await page.goto("./");
  await createGroup(page, "Correction weekend", "USD", "Alex\nBlair\nCasey");
  await postExpense(page, "Dinner", "USD", "10.00", "Alex");

  const history = page.getByRole("region", { name: "Ledger history" });
  const balances = page.getByRole("region", { name: "People" });
  await expect(history.locator(".expense-history > li")).toHaveCount(1);
  await expect(balances.getByText("Alex is owed")).toBeVisible();
  await expect(
    page.getByRole("region", { name: "Correct an expense" }),
  ).toHaveCount(0);

  const correctDinner = history.getByRole("button", { name: "Correct Dinner" });
  await correctDinner.focus();
  await page.keyboard.press("Enter");

  await expect(
    page.getByRole("heading", { name: "Correct expense" }),
  ).toBeFocused();
  await expect(page).toHaveURL(/#\/group\/[^/]+\/correct\/[^/]+$/);
  const correctionDetails = page.getByRole("region", {
    name: "Expense to correct",
  });
  await expect(correctionDetails).toContainText("Dinner");
  await expect(correctionDetails).toContainText("$10.00");
  const correctionUrl = page.url();

  const correctionConfirm = page.getByRole("region", {
    name: "Confirm correction",
  });
  await expect(correctionConfirm).toContainText("Reverse $10.00");
  await expect(correctionConfirm).toContainText(
    "The original stays in history",
  );

  await correctionConfirm.getByRole("button", { name: "Cancel" }).click();
  await expect(
    page.getByRole("heading", { name: "Correction weekend" }),
  ).toBeFocused();
  await expect(history.locator(".expense-history > li")).toHaveCount(1);

  await history.getByRole("button", { name: "Correct Dinner" }).click();
  await page
    .getByRole("region", { name: "Confirm correction" })
    .getByRole("button", { name: "Confirm correction" })
    .click();

  await expect(history.locator(".expense-history > li")).toHaveCount(2);
  await expect(history.getByText("Dinner (corrected)")).toBeVisible();
  const correctionEntry = history
    .getByRole("listitem")
    .filter({ hasText: "Correction" });
  await expect(correctionEntry.locator("strong")).toHaveText("Correction");
  await expect(correctionEntry).toContainText("Reversed “Dinner”");
  await expect(correctionEntry.locator("time")).toHaveText(todayIso());
  await expect(correctionEntry.locator(".history-amount")).toHaveText(
    "−$10.00",
  );
  const dinnerEntry = history
    .getByRole("listitem")
    .filter({ hasText: "Dinner (corrected)" });
  await expect(dinnerEntry.locator("time")).toHaveText(todayIso());
  await expect(dinnerEntry.locator(".history-amount")).toHaveText("$10.00");
  await expect(history.getByRole("button", { name: /^Correct / })).toHaveCount(
    0,
  );
  await expect(balances.getByText("Alex settled")).toBeVisible();
  await expect(balances.getByText("Blair settled")).toBeVisible();
  await expect(balances.getByText("Casey settled")).toBeVisible();

  await page.goto(correctionUrl);
  await expect(page.getByRole("alert")).toHaveText(
    "This expense is already corrected.",
  );
  await expect(
    page.getByRole("region", { name: "Confirm correction" }),
  ).toHaveCount(0);
  await page.getByRole("button", { name: "Back to group" }).click();
  await expect(history.locator(".expense-history > li")).toHaveCount(2);
});

test("hides Correct for corrected and replacement entries and rejects direct correction visits", async ({
  page,
}) => {
  await page.goto("./");
  const bundle = correctionBundle();
  await page.getByRole("button", { name: "Menu" }).click();
  await page
    .getByRole("navigation", { name: "App menu" })
    .getByRole("button", { name: "Import a group" })
    .click();
  await page.getByLabel("Group bundle file").setInputFiles({
    name: "corrected.json",
    mimeType: "application/json",
    buffer: Buffer.from(bundle.source),
  });
  await page.getByRole("button", { name: "Confirm import" }).click();
  await expect(
    page.getByRole("heading", { name: "Corrected group" }),
  ).toBeVisible();

  const importedGroupId = groupIdFromUrl(page.url());
  const history = page.getByRole("region", { name: "Ledger history" });
  await expect(history.locator(".expense-history > li")).toHaveCount(3);
  await expect(history.getByText("Dinner (corrected)")).toBeVisible();
  await expect(history.getByText("Dinner fixed (replacement)")).toBeVisible();
  const correctionEntry = history
    .getByRole("listitem")
    .filter({ hasText: "Correction" });
  await expect(correctionEntry.locator("time")).toHaveText("2026-03-22");
  await expect(correctionEntry).toContainText("Reversed “Dinner”");
  await expect(correctionEntry).toContainText("replacement posted");
  await expect(correctionEntry.locator(".history-amount")).toHaveText(
    "−$10.00",
  );
  await expect(history.getByRole("button", { name: /^Correct / })).toHaveCount(
    0,
  );

  await page.goto(`./#/group/${importedGroupId}/correct/${bundle.expenseId}`);
  await expect(page.getByRole("alert")).toHaveText(
    "This expense is already corrected.",
  );
  await expect(
    page.getByRole("region", { name: "Confirm correction" }),
  ).toHaveCount(0);

  await page.goto(
    `./#/group/${importedGroupId}/correct/${bundle.replacementId}`,
  );
  await expect(page.getByRole("alert")).toHaveText(
    "This entry was created as a replacement and cannot be corrected.",
  );
  await expect(
    page.getByRole("region", { name: "Confirm correction" }),
  ).toHaveCount(0);

  await page.getByRole("button", { name: "Back to group" }).click();
  await page.getByRole("button", { name: "Back to groups" }).click();
  await createGroup(page, "Other group", "USD", "Alex");
  const otherGroupId = groupIdFromUrl(page.url());
  await page.goto(`./#/group/${otherGroupId}/correct/${bundle.expenseId}`);
  await expect(page.getByRole("alert")).toHaveText(
    "That expense is not available in this group.",
  );
  await expect(
    page.getByRole("region", { name: "Confirm correction" }),
  ).toHaveCount(0);

  await page.goto(`./#/group/${importedGroupId}`);
  await expect(history.locator(".expense-history > li")).toHaveCount(3);
});

async function createGroup(
  page: Page,
  name: string,
  currency: string,
  members: string,
) {
  await page.getByLabel("Group name").fill(name);
  await page.getByLabel("Currency code (ISO 4217)").fill(currency);
  await page.getByLabel("People, one name per line").fill(members);
  await page.getByRole("button", { name: "Create group" }).click();
  await expect(page.getByRole("heading", { name })).toBeVisible();
}

async function postExpense(
  page: Page,
  description: string,
  currency: string,
  amount: string,
  payer: string,
) {
  await page.getByLabel("Description").fill(description);
  await page.getByLabel(`Amount (${currency})`, { exact: true }).fill(amount);
  await page.getByLabel("Paid by").selectOption({ label: payer });
  await page.getByRole("button", { name: "Post expense" }).click();
}

function groupIdFromUrl(url: string): string {
  const match = new URL(url).hash.match(/^#\/group\/([^/]+)/);
  if (!match) throw new Error(`No group id in ${url}`);
  return decodeURIComponent(match[1]);
}

function todayIso(): string {
  const date = new Date();
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

function correctionBundle(): {
  source: string;
  expenseId: string;
  replacementId: string;
} {
  const group: GroupSummary = {
    id: "corrected-group-id",
    name: "Corrected group",
    currency: "USD",
    minorUnitDigits: 2,
    members: [
      { id: "corrected-alex-id", name: "Alex" },
      { id: "corrected-blair-id", name: "Blair" },
    ],
  };
  const records: GroupRecord[] = [
    {
      id: "corrected-group-event",
      groupId: group.id,
      type: "group-created",
      schemaVersion: 1,
      recordedAt: "2026-03-22T00:00:00.000Z",
      name: group.name,
      currency: group.currency,
      minorUnitDigits: group.minorUnitDigits,
    },
    ...group.members.map((member, index) => ({
      id: `corrected-member-event-${index + 1}`,
      groupId: group.id,
      type: "member-added" as const,
      schemaVersion: 1 as const,
      recordedAt: "2026-03-22T00:00:00.000Z",
      member,
    })),
  ];
  const expense = createEqualExpenseRecord(
    {
      description: "Dinner",
      amount: "10.00",
      date: "2026-03-22",
      payerId: group.members[0].id,
    },
    group,
    {
      createId: () => "corrected-dinner-id",
      now: () => "2026-03-22T00:00:00.000Z",
    },
  );
  if (!expense.success) throw new Error(expense.errors.join(" "));
  let nextId = 0;
  const correction = createExpenseCorrection(
    {
      expenseId: expense.value.id,
      replacement: {
        description: "Dinner fixed",
        amount: "12.00",
        date: "2026-03-22",
        payerId: group.members[0].id,
        beneficiaryIds: group.members.map(({ id }) => id),
      },
    },
    group,
    [expense.value],
    {
      createId: () => `corrected-record-${nextId++}`,
      now: () => "2026-03-22T01:00:00.000Z",
    },
  );
  if (!correction.success) throw new Error(correction.errors.join(" "));
  if (!correction.value.replacement) throw new Error("Missing replacement");
  const bundle = createGroupBundle(
    group,
    [
      ...records,
      expense.value,
      correction.value.correction,
      correction.value.replacement,
    ],
    "2026-03-22T12:00:00.000Z",
  );
  if (!bundle.success) throw new Error(bundle.errors.join(" "));
  return {
    source: serializeGroupBundle(bundle.value),
    expenseId: expense.value.id,
    replacementId: correction.value.replacement.id,
  };
}
