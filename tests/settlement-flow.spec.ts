import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

test("posts partial and full repayments without changing expense history", async ({
  page,
}) => {
  await page.goto("./");
  await page.getByLabel("Group name").fill("Settlement weekend");
  await page.getByLabel("Currency code (ISO 4217)").fill("USD");
  await page.getByLabel("People, one name per line").fill("Alex\nBlair");
  await page.getByRole("button", { name: "Create group" }).click();
  await expect(
    page.getByRole("heading", { name: "Settlement weekend" }),
  ).toBeVisible();

  await page.getByLabel("Description").fill("Dinner");
  await page.getByLabel("Amount (USD)").fill("10.00");
  await page.getByLabel("Paid by").selectOption({ label: "Alex" });
  await page.getByRole("button", { name: "Post expense" }).click();

  const balances = page.getByRole("region", { name: "People" });
  await expect(balances.getByText("Alex is owed $5.00")).toBeVisible();
  await expect(balances.getByText("Blair owes $5.00")).toBeVisible();

  await page.getByRole("button", { name: "Settle up" }).click();
  await expect(page.getByRole("heading", { name: "Settle up" })).toBeFocused();
  await page.getByLabel("Debtor").selectOption({
    label: "Blair owes $5.00",
  });
  await page.getByLabel("Creditor").selectOption({ label: "Alex" });
  await expect(page.getByLabel("Settlement amount (USD)")).toHaveValue("5.00");
  await page.getByLabel("Settlement amount (USD)").fill("2.00");
  await page.getByRole("button", { name: "Post settlement" }).click();

  await expect(
    page.getByRole("heading", { name: "Settlement weekend" }),
  ).toBeVisible();
  await expect(balances.getByText("Alex is owed $3.00")).toBeVisible();
  await expect(balances.getByText("Blair owes $3.00")).toBeVisible();

  const history = page.getByRole("region", { name: "Ledger history" });
  await expect(history.locator(".expense-history > li")).toHaveCount(2);
  await expect(history.getByText("Blair paid Alex")).toBeVisible();

  const today = todayIso();
  const settlementEntry = history
    .getByRole("listitem")
    .filter({ hasText: "Settlement" });
  await expect(settlementEntry.locator("strong")).toHaveText("Settlement");
  await expect(settlementEntry).toContainText("Blair paid Alex");
  await expect(settlementEntry.locator("img.avatar")).toHaveCount(2);
  await expect(settlementEntry.locator("time")).toHaveText(today);
  await expect(settlementEntry.locator(".history-amount")).toHaveText("$2.00");
  const dinnerEntry = history
    .getByRole("listitem")
    .filter({ hasText: "Dinner" });
  await expect(dinnerEntry.locator("time")).toHaveText(today);
  await expect(dinnerEntry.locator(".history-amount")).toHaveText("$10.00");
  await expect(dinnerEntry).toContainText("Alex $5.00");
  await expect(dinnerEntry).toContainText("Blair $5.00");

  await page.getByRole("button", { name: "Settle up" }).click();
  await page.getByLabel("Settlement amount (USD)").fill("3.01");
  await page.getByRole("button", { name: "Post settlement" }).click();
  await expect(page.getByRole("alert")).toContainText(
    "The settlement cannot exceed the debtor's outstanding balance.",
  );
  await expect(page.getByLabel("Settlement amount (USD)")).toHaveValue("3.01");

  await page.getByRole("button", { name: "Back to group" }).click();
  await expect(history.locator(".expense-history > li")).toHaveCount(2);
  await expect(balances.getByText("Blair owes $3.00")).toBeVisible();

  await page.getByRole("button", { name: "Settle up" }).click();
  await page.getByLabel("Settlement amount (USD)").fill("3.00");
  await page.getByRole("button", { name: "Post settlement" }).click();
  await expect(balances.getByText("Alex settled")).toBeVisible();
  await expect(balances.getByText("Blair settled")).toBeVisible();
  await expect(history.locator(".expense-history > li")).toHaveCount(3);
  await expect(history.getByText("Dinner")).toBeVisible();
  await expect(history.getByText("Blair paid Alex")).toHaveCount(2);
  await expect(history.getByText("$3.00")).toBeVisible();
  await expect(
    page.getByText("No outstanding balances to settle."),
  ).toBeVisible();
});

test("does not allow paying a creditor more than their positive balance", async ({
  page,
}) => {
  await page.goto("./");
  await page.getByLabel("Group name").fill("Creditor balance");
  await page.getByLabel("People, one name per line").fill("Alex\nBlair\nCasey");
  await page.getByRole("button", { name: "Create group" }).click();

  await page.getByLabel("Description").fill("Taxi");
  await page.getByLabel("Amount (EUR)", { exact: true }).fill("10.00");
  await page.getByLabel("Paid by").selectOption({ label: "Casey" });
  await page.getByRole("button", { name: "Post expense" }).click();
  await expect(
    page
      .getByRole("region", { name: "Ledger history" })
      .locator(".expense-history > li"),
  ).toHaveCount(1);
  await page.getByLabel("Description").fill("Snacks");
  await page.getByLabel("Amount (EUR)", { exact: true }).fill("10.00");
  await page.getByLabel("Paid by").selectOption({ label: "Alex" });
  await page.getByRole("button", { name: "Post expense" }).click();
  const ledger = page.getByRole("region", { name: "Ledger history" });
  await expect(ledger.locator(".expense-history > li")).toHaveCount(2);

  await page.getByRole("button", { name: "Settle up" }).click();
  const debtor = page.getByLabel("Debtor", { exact: true });
  const blairOption = debtor
    .locator("option")
    .filter({ hasText: "Blair owes" });
  const debtorId = await blairOption.getAttribute("value");
  if (!debtorId) throw new Error("Blair is not listed as a debtor.");
  await debtor.selectOption(debtorId);
  await page
    .getByLabel("Creditor", { exact: true })
    .selectOption({ label: "Casey" });
  await page.getByLabel("Settlement amount (EUR)").fill("4.00");
  await page.getByRole("button", { name: "Post settlement" }).click();
  await expect(page.getByRole("alert")).toContainText(
    "The settlement cannot exceed the creditor's outstanding balance.",
  );

  await page.getByRole("button", { name: "Back to group" }).click();
  await expect(
    page
      .getByRole("region", { name: "Ledger history" })
      .locator(".expense-history > li"),
  ).toHaveCount(2);
});

test("reverses a settlement from its ledger row while keeping both entries", async ({
  page,
}) => {
  await page.goto("./");
  await page.getByLabel("Group name").fill("Reversal weekend");
  await page.getByLabel("People, one name per line").fill("Alex\nBlair");
  await page.getByRole("button", { name: "Create group" }).click();

  await page.getByLabel("Description").fill("Dinner");
  await page.getByLabel("Amount (EUR)", { exact: true }).fill("10.00");
  await page.getByLabel("Paid by").selectOption({ label: "Alex" });
  await page.getByRole("button", { name: "Post expense" }).click();
  await page.getByRole("button", { name: "Settle up" }).click();
  await page.getByLabel("Settlement amount (EUR)").fill("2.00");
  await page.getByRole("button", { name: "Post settlement" }).click();

  const history = page.getByRole("region", { name: "Ledger history" });
  const balances = page.getByRole("region", { name: "People" });
  await expect(history.locator(".expense-history > li")).toHaveCount(2);
  await expect(balances.getByText("Alex is owed €3.00")).toBeVisible();
  await expect(balances.getByText("Blair owes €3.00")).toBeVisible();

  const reverseButton = history.getByRole("button", {
    name: "Reverse Blair paid Alex",
  });
  await reverseButton.focus();
  await page.keyboard.press("Enter");
  const confirmation = page.getByRole("region", {
    name: "Confirm settlement reversal",
  });
  await expect(confirmation).toContainText("Reverse €2.00");
  await expect(confirmation).toContainText(
    "The original settlement stays in history",
  );
  const accessibility = await new AxeBuilder({ page }).analyze();
  expect(accessibility.violations).toEqual([]);

  await confirmation.getByRole("button", { name: "Cancel" }).click();
  await expect(confirmation).toHaveCount(0);
  await expect(history.locator(".expense-history > li")).toHaveCount(2);
  await expect(balances.getByText("Alex is owed €3.00")).toBeVisible();

  await history
    .getByRole("button", { name: "Reverse Blair paid Alex" })
    .click();
  await page
    .getByRole("region", { name: "Confirm settlement reversal" })
    .getByRole("button", { name: "Reverse settlement" })
    .click();

  await expect(history.locator(".expense-history > li")).toHaveCount(3);
  await expect(history.getByText("Settlement (reversed)")).toBeVisible();
  await expect(history.getByText("Settlement reversal")).toBeVisible();
  await expect(
    history.getByRole("button", { name: "Reverse Blair paid Alex" }),
  ).toHaveCount(0);
  await expect(history.getByText("Dinner")).toBeVisible();
  await expect(balances.getByText("Alex is owed €5.00")).toBeVisible();
  await expect(balances.getByText("Blair owes €5.00")).toBeVisible();
});

function todayIso(): string {
  const date = new Date();
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}
